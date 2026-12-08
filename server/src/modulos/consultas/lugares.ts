import type { TipoPuntoInteres } from '@prisma/client';
import { logger } from '../../config/logger.js';
import { aLugares, NEUQUEN_CAPITAL } from '../geocodificacion/calculo.js';
import { nominatim } from '../geocodificacion/nominatim.js';
import type { LugarPedido } from '../ia/interpretarConsulta.js';
import { elegirLugarConocido, nombreDelLugar, type PuntoRecorrido } from './calculo.js';
import * as repositorio from './repositorio.js';
import type { Coordenadas, LugarConocido } from './repositorio.js';

// Para los avisos: «No hay ninguna escuela cargada».
const CLASE_EN_AVISO: Record<TipoPuntoInteres, string> = {
  ESCUELA: 'ninguna escuela cargada',
  CENTRO_SALUD: 'ningún centro de salud cargado',
  PARADA_TRANSPORTE: 'ninguna parada cargada',
  EDIFICIO_PUBLICO: 'ningún edificio público cargado',
};

export interface Resolucion {
  punto: PuntoRecorrido | null;
  aviso: string | null;
}

export interface ContextoLugar {
  /** La ubicación del teléfono, si la app la mandó. */
  ubicacion: Coordenadas | null;
  /** Para «el más cercano»: cerca de qué. */
  referencia: Coordenadas | null;
  /** Se piden una vez por consulta y se comparten entre los lugares. */
  conocidos: () => Promise<LugarConocido[]>;
}

const delLugar = ({ nombre, tipo, lat, lon, enZona }: LugarConocido): PuntoRecorrido => ({
  nombre: nombreDelLugar({ nombre, tipo }),
  lat,
  lon,
  ubicacionActual: false,
  enZona,
});

/**
 * Ubica un lugar que nombró la persona (F15). La IA solo dice cómo lo nombró; acá se busca: la ubicación del
 * teléfono, el punto de interés más cercano de una clase, uno por su nombre o, si no está, una dirección en
 * Nominatim. Lo que no se encuentra vuelve con un aviso para que la persona lo elija en la pantalla.
 */
export async function resolverLugar(pedido: LugarPedido, contexto: ContextoLugar): Promise<Resolucion> {
  switch (pedido.tipo) {
    case 'UBICACION_ACTUAL': {
      const { ubicacion } = contexto;
      return {
        punto: {
          nombre: 'Tu ubicación',
          lat: ubicacion?.lat ?? null,
          lon: ubicacion?.lon ?? null,
          ubicacionActual: true,
          enZona: ubicacion ? await repositorio.enZona(ubicacion) : null,
        },
        aviso: null,
      };
    }
    case 'CERCANO': {
      if (!pedido.clase) return { punto: null, aviso: 'No entendimos qué lugar buscás.' };
      const lugar = await repositorio.masCercano(pedido.clase, contexto.referencia ?? contexto.ubicacion);
      return lugar
        ? { punto: delLugar(lugar), aviso: null }
        : { punto: null, aviso: `No hay ${CLASE_EN_AVISO[pedido.clase]}.` };
    }
    case 'NOMBRE':
      return buscarPorNombre(pedido.texto?.trim() ?? '', contexto);
  }
}

async function buscarPorNombre(texto: string, contexto: ContextoLugar): Promise<Resolucion> {
  if (texto === '') return { punto: null, aviso: null };

  const conocido = elegirLugarConocido(texto, await contexto.conocidos());
  if (conocido) return { punto: delLugar(conocido), aviso: null };

  let lugares;
  try {
    lugares = aLugares(await nominatim.buscar(texto, NEUQUEN_CAPITAL), 1);
  } catch (error) {
    logger.warn({ err: error }, 'No se pudo buscar el lugar de la consulta en Nominatim');
    return { punto: null, aviso: `No pudimos buscar «${texto}» en el mapa en este momento.` };
  }
  const [lugar] = lugares;
  if (!lugar) return { punto: null, aviso: `No encontramos «${texto}» en Neuquén.` };
  return {
    punto: { ...lugar, ubicacionActual: false, enZona: await repositorio.enZona(lugar) },
    aviso: null,
  };
}

/** Las coordenadas del punto, si ya se sabe dónde está. */
export const coordenadas = (punto: PuntoRecorrido | null): Coordenadas | null =>
  punto?.lat != null && punto.lon != null ? { lat: punto.lat, lon: punto.lon } : null;
