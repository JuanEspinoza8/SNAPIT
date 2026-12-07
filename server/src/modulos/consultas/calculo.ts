import { ZONA_HORARIA } from '../../compartido/zonaHoraria.js';
import { ESTADOS_VISIBLES } from '../incidentes/esquemas.js';

// Las funciones puras de la consulta en lenguaje natural (F15): validar lo que propuso la IA contra las listas
// que se le pasaron y explicar en palabras qué se va a buscar.

export type EstadoVisible = (typeof ESTADOS_VISIBLES)[number];

/** Lo que propone la IA, todavía sin validar. Las fechas vienen como AAAA-MM-DD. */
export interface Propuesta {
  categoria: string | null;
  estado: string | null;
  barrio: string | null;
  desde: string | null;
  hasta: string | null;
}

/** Las listas que se le pasaron a la IA: lo único que se acepta. */
export interface Listas {
  categorias: { id: number; nombre: string }[];
  barrios: string[];
}

/** Los filtros de GET /api/incidentes. El que no aplica va en null. */
export interface Filtros {
  categoriaId: number | null;
  estado: EstadoVisible | null;
  desde: string | null;
  hasta: string | null;
  barrio: string | null;
}

export interface Interpretacion {
  filtros: Filtros;
  /** Para la descripción: el nombre de la categoría elegida. */
  categoriaNombre: string | null;
  /** Lo que se descartó, explicado. */
  avisos: string[];
}

/** Para comparar lo que escribió la IA con las listas: sin mayúsculas, tildes ni espacios de más. */
export function normalizar(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Un texto vacío es lo mismo que no haber propuesto nada.
const pedido = (texto: string | null) => (texto?.trim() ? texto.trim() : null);

// Lo que la IA devolvió y no está en las listas se copia en el aviso: se acota para que no meta un texto largo.
const LARGO_MAXIMO_AVISO = 60;
const enAviso = (texto: string) =>
  texto.length > LARGO_MAXIMO_AVISO ? `${texto.slice(0, LARGO_MAXIMO_AVISO)}…` : texto;

/** Un estado se reconoce por su código (EN_EJECUCION) o por cómo se lo llama en el mapa (en ejecución). */
function buscarEstado(pedido: string | null) {
  if (!pedido) return undefined;
  const buscado = normalizar(pedido.replaceAll('_', ' '));
  return ESTADOS_VISIBLES.find(
    (opcion) =>
      buscado === normalizar(opcion.replaceAll('_', ' ')) || buscado === normalizar(ETIQUETAS_ESTADO[opcion]),
  );
}

/**
 * Se queda con lo que propuso la IA que está en las listas. Lo demás se descarta y se avisa, para que la
 * búsqueda no use algo que no existe. Las fechas ya vienen con el formato validado.
 */
export function validarPropuesta(propuesta: Propuesta, listas: Listas): Interpretacion {
  const avisos: string[] = [];

  const categoriaPedida = pedido(propuesta.categoria);
  const categoria = categoriaPedida
    ? listas.categorias.find((opcion) => normalizar(opcion.nombre) === normalizar(categoriaPedida))
    : undefined;
  if (categoriaPedida && !categoria) {
    avisos.push(`No hay una categoría «${enAviso(categoriaPedida)}»: no se filtra por categoría.`);
  }

  const barrioPedido = pedido(propuesta.barrio);
  const barrio = barrioPedido
    ? listas.barrios.find((opcion) => normalizar(opcion) === normalizar(barrioPedido))
    : undefined;
  if (barrioPedido && !barrio) {
    avisos.push(
      `No hay un barrio «${enAviso(barrioPedido)}» con problemas en el mapa: no se filtra por barrio.`,
    );
  }

  const estadoPedido = pedido(propuesta.estado);
  const estado = buscarEstado(estadoPedido);
  if (estadoPedido && !estado) {
    avisos.push(`El estado «${enAviso(estadoPedido)}» no se muestra en el mapa: no se filtra por estado.`);
  }

  let { desde, hasta } = propuesta;
  // El mapa respondería 400. El formato AAAA-MM-DD se puede comparar como texto.
  if (desde && hasta && desde > hasta) {
    avisos.push('El período termina antes de empezar: no se filtra por fecha.');
    desde = null;
    hasta = null;
  }

  return {
    filtros: {
      categoriaId: categoria?.id ?? null,
      estado: estado ?? null,
      desde,
      hasta,
      barrio: barrio ?? null,
    },
    categoriaNombre: categoria?.nombre ?? null,
    avisos,
  };
}

const ETIQUETAS_ESTADO: Record<EstadoVisible, string> = {
  REGISTRADO: 'en revisión',
  VERIFICADO: 'verificado',
  DERIVADO: 'derivado',
  EN_EJECUCION: 'en ejecución',
  RESUELTO: 'resuelto',
};

// 2026-11-01 → 01/11/2026
const fechaLegible = (fecha: string) => fecha.split('-').reverse().join('/');

function describirPeriodo(desde: string | null, hasta: string | null) {
  if (desde && hasta) {
    return desde === hasta
      ? `reportados el ${fechaLegible(desde)}`
      : `reportados del ${fechaLegible(desde)} al ${fechaLegible(hasta)}`;
  }
  if (desde) return `reportados desde el ${fechaLegible(desde)}`;
  if (hasta) return `reportados hasta el ${fechaLegible(hasta)}`;
  return null;
}

/**
 * Cómo se entendió la pregunta, con los filtros ya validados, seguido de lo que se descartó. `cercaDe` es el
 * lugar donde se centra el mapa, ya ubicado.
 */
export function describir(
  { filtros, categoriaNombre, avisos }: Interpretacion,
  cercaDe: string | null = null,
) {
  const partes = [
    categoriaNombre && `categoría ${categoriaNombre}`,
    filtros.estado && `estado ${ETIQUETAS_ESTADO[filtros.estado]}`,
    filtros.barrio && `barrio ${filtros.barrio}`,
    cercaDe && `cerca de ${cercaDe}`,
    describirPeriodo(filtros.desde, filtros.hasta),
  ].filter(Boolean);

  const entendido =
    partes.length > 0 ? `Entendí: ${partes.join(', ')}.` : 'Entendí: todos los problemas del mapa.';
  return [entendido, ...avisos].join(' ');
}

// Artículos y marcas de número: «la Escuela N° 132» y «escuela 132» son el mismo lugar.
const RELLENO = new Set([
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'al',
  'a',
  'y',
  'en',
  'n',
  'nro',
  'numero',
  'num',
]);

/** Las palabras que identifican un lugar: sin tildes, signos, artículos ni marcas de número. */
export function palabrasDelLugar(texto: string) {
  return normalizar(texto)
    .split(/[^a-z0-9]+/)
    .filter((palabra) => palabra !== '' && !RELLENO.has(palabra));
}

/** Si el nombre tiene todas las palabras que se pidieron, en cualquier orden. */
export function coincideLugar(pedido: string, nombre: string) {
  const pedidas = palabrasDelLugar(pedido);
  if (pedidas.length === 0) return false;
  const delNombre = new Set(palabrasDelLugar(nombre));
  return pedidas.every((palabra) => delNombre.has(palabra));
}

/**
 * De los lugares conocidos, ya ordenados por preferencia, el que corresponde a lo que se pidió: primero uno con
 * el mismo nombre y, si no hay, el primero que tiene todas las palabras pedidas.
 */
export function elegirLugarConocido<T extends { nombre: string }>(pedido: string, lugares: T[]) {
  const buscado = normalizar(pedido);
  return (
    lugares.find((lugar) => normalizar(lugar.nombre) === buscado) ??
    lugares.find((lugar) => coincideLugar(pedido, lugar.nombre))
  );
}

/** Cómo se muestra un punto de interés. En OSM las paradas suelen llamarse como la calle («Anaya»). */
export function nombreDelLugar({ nombre, tipo }: { nombre: string; tipo: string }) {
  if (tipo !== 'PARADA_TRANSPORTE' || normalizar(nombre).includes('parada')) return nombre;
  return `Parada ${nombre}`;
}

/** El de la lista con ese nombre, sin mirar mayúsculas ni tildes. */
export function buscarPorNombre<T extends { nombre: string }>(lista: T[], pedido: string | null) {
  const texto = pedido?.trim();
  if (!texto) return undefined;
  return lista.find((opcion) => normalizar(opcion.nombre) === normalizar(texto));
}

/** Un punto del recorrido ya ubicado. Sin coordenadas solo si es la ubicación actual y la app no la mandó. */
export interface PuntoRecorrido {
  nombre: string;
  lat: number | null;
  lon: number | null;
  ubicacionActual: boolean;
  /** Si queda dentro de una zona piloto activa; null si todavía no se sabe dónde está. */
  enZona: boolean | null;
}

const nombreDelPunto = (punto: PuntoRecorrido) => (punto.ubicacionActual ? 'tu ubicación' : punto.nombre);

/** Si los dos puntos están en el mismo lugar (a menos de un metro, más o menos). */
export function mismoLugar(a: PuntoRecorrido | null, b: PuntoRecorrido | null) {
  if (a?.lat == null || a.lon == null || b?.lat == null || b.lon == null) return false;
  return Math.abs(a.lat - b.lat) < 0.00001 && Math.abs(a.lon - b.lon) < 0.00001;
}

/** Lo que no se va a poder calcular tal como está, para que la persona lo corrija en la pantalla. */
export function avisosDelRecorrido(origen: PuntoRecorrido | null, destino: PuntoRecorrido | null) {
  const avisos: string[] = [];
  for (const punto of [origen, destino]) {
    if (punto?.enZona === false) {
      avisos.push(
        `${punto.ubicacionActual ? 'Tu ubicación' : punto.nombre} queda fuera de la zona piloto: los recorridos se calculan solo dentro de ella.`,
      );
    }
  }
  if (mismoLugar(origen, destino)) avisos.push('El origen y el destino son el mismo lugar.');
  return avisos;
}

/** Cómo se entendió el pedido de recorrido, seguido de los avisos. */
export function describirRecorrido({
  origen,
  destino,
  perfil,
  perfilDelUsuario,
  avisos,
}: {
  origen: PuntoRecorrido | null;
  destino: PuntoRecorrido | null;
  perfil: { nombre: string } | null;
  perfilDelUsuario: boolean;
  avisos: string[];
}) {
  const partes = [
    'Entendí: un recorrido a pie',
    origen && ` desde ${nombreDelPunto(origen)}`,
    destino && ` hasta ${nombreDelPunto(destino)}`,
    perfil &&
      (perfilDelUsuario
        ? `, con tu perfil de movilidad (${perfil.nombre.toLowerCase()})`
        : `, para ${perfil.nombre.toLowerCase()}`),
    '.',
  ].filter(Boolean);
  return [partes.join(''), ...avisos].join(' ');
}

/** La fecha de hoy en Argentina (AAAA-MM-DD) y el día de la semana, para que la IA calcule los períodos. */
export function hoyEnArgentina(ahora: Date) {
  return {
    // en-CA escribe las fechas como AAAA-MM-DD.
    fecha: new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA }).format(ahora),
    dia: new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_HORARIA, weekday: 'long' }).format(ahora),
  };
}
