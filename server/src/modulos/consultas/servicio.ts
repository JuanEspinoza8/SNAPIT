import { ErrorApp } from '../../compartido/errores.js';
import { validar } from '../../compartido/validar.js';
import {
  listarBarriosConIncidentes,
  listarCategoriasActivas,
  listarPerfilesActivos,
} from '../catalogo/repositorio.js';
import { interpretarConsulta, type LugarPedido, type PropuestaIa } from '../ia/interpretarConsulta.js';
import { IaNoDisponible } from '../ia/servicio.js';
import {
  avisosDelRecorrido,
  buscarPorNombre,
  describir,
  describirRecorrido,
  hoyEnArgentina,
  type PuntoRecorrido,
  validarPropuesta,
} from './calculo.js';
import { esquemaConsulta } from './esquemas.js';
import { type ContextoLugar, coordenadas, resolverLugar } from './lugares.js';
import * as repositorio from './repositorio.js';
import type { Coordenadas, LugarConocido } from './repositorio.js';

// En los dos casos la app ofrece los filtros comunes (F15).
const NO_ENTENDIDA = 'No entendimos la pregunta. Probá con otras palabras o usá los filtros.';
const SIN_IA = 'No pudimos interpretar la pregunta en este momento. Usá los filtros.';

const noEntendida = (mensaje: string) => new ErrorApp(422, 'CONSULTA_NO_ENTENDIDA', mensaje);

type Perfil = Awaited<ReturnType<typeof listarPerfilesActivos>>[number];

/**
 * Interpreta un pedido en lenguaje natural (F15). La IA dice qué quiere la persona y con qué datos; acá se
 * valida contra las listas y se ubican los lugares. Hay dos respuestas:
 * - MAPA: los filtros de GET /api/incidentes y, si nombró un lugar, dónde centrar el mapa.
 * - RECORRIDO: origen, destino y perfil para GET /api/recorridos.
 * En los dos casos la app muestra la descripción para confirmar o corregir antes de buscar.
 */
export async function interpretar(usuarioId: number, cuerpo: unknown, ahora = new Date()) {
  const { texto, ubicacion = null } = validar(esquemaConsulta, cuerpo);
  if (texto === '') throw noEntendida(NO_ENTENDIDA);

  const [categorias, barrios, perfiles, conocidos] = await Promise.all([
    listarCategoriasActivas(),
    listarBarriosConIncidentes(),
    listarPerfilesActivos(),
    repositorio.lugaresConNombre(),
  ]);

  let respuesta;
  try {
    respuesta = await interpretarConsulta(usuarioId, texto, {
      hoy: hoyEnArgentina(ahora),
      categorias,
      barrios,
      perfiles,
      // Solo los de la zona piloto: son pocos y es donde se calculan los recorridos.
      lugaresConocidos: conocidos.filter((lugar) => lugar.enZona),
    });
  } catch (error) {
    // El motivo ya quedó en registro_ia y en el log (servicioIa).
    if (error instanceof IaNoDisponible) throw noEntendida(SIN_IA);
    throw error;
  }
  const { propuesta, registroIaId } = respuesta;
  if (propuesta.intencion === 'NO_ENTENDIDA') throw noEntendida(NO_ENTENDIDA);

  const contexto = { ubicacion, conocidos: async () => conocidos };
  if (propuesta.intencion === 'RECORRIDO') {
    return {
      tipo: 'RECORRIDO' as const,
      ...(await armarRecorrido(usuarioId, propuesta, perfiles, contexto)),
      registroIaId,
    };
  }

  const interpretacion = validarPropuesta(propuesta, { categorias, barrios });
  let centro: PuntoRecorrido | null = null;
  if (propuesta.cercaDe) {
    const { punto, aviso } = await resolverLugar(propuesta.cercaDe, { ...contexto, referencia: ubicacion });
    centro = punto;
    if (aviso) interpretacion.avisos.push(`${aviso} No se centra el mapa.`);
  }
  return {
    tipo: 'MAPA' as const,
    filtros: interpretacion.filtros,
    centro,
    descripcion: describir(
      interpretacion,
      centro && (centro.ubicacionActual ? 'tu ubicación' : centro.nombre),
    ),
    registroIaId,
  };
}

/**
 * Ubica el origen y el destino, y elige el perfil. «El más cercano» se busca cerca del otro punto: por eso se
 * ubica primero el que no depende del otro.
 */
async function armarRecorrido(
  usuarioId: number,
  propuesta: PropuestaIa,
  perfiles: Perfil[],
  contexto: { ubicacion: Coordenadas | null; conocidos: () => Promise<LugarConocido[]> },
) {
  const avisos: string[] = [];
  const pedidos: Record<'origen' | 'destino', LugarPedido | null> = {
    // Si no dice de dónde sale, sale de donde está.
    origen: propuesta.origen ?? { tipo: 'UBICACION_ACTUAL', texto: null, clase: null },
    destino: propuesta.destino,
  };
  const puntos: Record<'origen' | 'destino', PuntoRecorrido | null> = { origen: null, destino: null };

  const orden =
    pedidos.origen?.tipo === 'CERCANO' ? (['destino', 'origen'] as const) : (['origen', 'destino'] as const);
  for (const campo of orden) {
    const pedido = pedidos[campo];
    if (!pedido) continue;
    const otro = campo === 'origen' ? puntos.destino : puntos.origen;
    const lugar: ContextoLugar = { ...contexto, referencia: coordenadas(otro) };
    const { punto, aviso } = await resolverLugar(pedido, lugar);
    puntos[campo] = punto;
    if (aviso) avisos.push(`${aviso} Elegí el ${campo} en la pantalla.`);
  }

  let perfil = buscarPorNombre(perfiles, propuesta.perfil) ?? null;
  if (propuesta.perfil?.trim() && !perfil) {
    avisos.push(`No hay un perfil «${propuesta.perfil.trim()}»: elegilo en la pantalla.`);
  }
  let perfilDelUsuario = false;
  if (!perfil) {
    const propio = await repositorio.perfilDelUsuario(usuarioId);
    perfil = perfiles.find(({ id }) => id === propio) ?? null;
    perfilDelUsuario = perfil !== null;
  }

  // Si nombró un destino que no se encontró, el aviso ya está: solo falta decirlo si no nombró ninguno.
  if (!pedidos.destino) avisos.push('Falta a dónde vas: elegilo en la pantalla.');
  avisos.push(...avisosDelRecorrido(puntos.origen, puntos.destino));

  return {
    origen: puntos.origen,
    destino: puntos.destino,
    perfil: perfil && { id: perfil.id, nombre: perfil.nombre },
    descripcion: describirRecorrido({ ...puntos, perfil, perfilDelUsuario, avisos }),
  };
}
