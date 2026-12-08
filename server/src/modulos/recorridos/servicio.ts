import { ErrorApp } from '../../compartido/errores.js';
import {
  type CaminoParaComparar,
  compararCaminos,
  costoAunqueBloquee,
  costoDelTramo,
  efectosDelTramo,
  minutosCaminando,
  type ProblemaDelCamino,
  problemasDelCamino,
  problemasEvitados,
  type ReglaTramo,
} from './calculo.js';
import type { ConsultaRecorrido } from './esquemas.js';
import * as repositorio from './repositorio.js';

/** Cuáles de los dos puntos tienen el problema. */
function campos(origen: boolean, destino: boolean) {
  return [...(origen ? ['origen'] : []), ...(destino ? ['destino'] : [])];
}

type CaminoConTrazas = repositorio.Camino & CaminoParaComparar;

/** Un problema del camino como lo recibe la app (docs/api.md, «Recorridos»). */
interface ProblemaRespuesta {
  tipo: 'INCIDENTE' | 'ATRIBUTO';
  efecto: 'INTRANSITABLE' | 'ENCARECE';
  incidente?: repositorio.DatosIncidente;
  regla?: ReglaTramo;
  cuadras: number;
  metros: number;
  geometria: { type: 'MultiLineString'; coordinates: [number, number][][] };
  evitado?: boolean;
}

/**
 * El recorrido peatonal más conveniente entre dos puntos de la zona piloto para un perfil de movilidad (F11):
 * evita los tramos intransitables para ese perfil y encarece los que le cuestan más (docs/calculos.md).
 *
 * Además busca el camino más corto (solo metros, sin mirar el perfil) para mostrar los dos y explicar la
 * diferencia: qué problemas tiene cada uno y cuáles evita el recomendado al dar la vuelta.
 */
export async function calcularRecorrido({ origen, destino, perfilId }: ConsultaRecorrido) {
  if (!(await repositorio.perfilActivo(perfilId))) {
    throw new ErrorApp(400, 'DATOS_INVALIDOS', 'Hay datos inválidos', [
      { campo: 'perfilId', mensaje: 'No hay un perfil de movilidad activo con ese id' },
    ]);
  }

  const enZona = await repositorio.dentroDeZona(origen, destino);
  if (!enZona.origen || !enZona.destino) {
    const afuera = campos(!enZona.origen, !enZona.destino);
    const quien = afuera.length === 2 ? 'El origen y el destino quedan' : `El ${afuera[0]} queda`;
    throw new ErrorApp(
      422,
      'FUERA_DE_ZONA',
      `${quien} fuera de la zona piloto: por ahora los recorridos se calculan solo dentro de ella`,
      afuera.map((campo) => ({ campo, mensaje: 'Está fuera de la zona piloto' })),
    );
  }

  const parametros = await repositorio.leerParametros();
  const [nodoOrigen, nodoDestino] = await Promise.all([
    repositorio.nodoCercano(origen, parametros.distanciaMaxAlNodoM),
    repositorio.nodoCercano(destino, parametros.distanciaMaxAlNodoM),
  ]);
  if (nodoOrigen === null || nodoDestino === null) {
    const lejos = campos(nodoOrigen === null, nodoDestino === null);
    throw new ErrorApp(
      422,
      'SIN_RED_CERCA',
      `No hay ninguna vereda a menos de ${parametros.distanciaMaxAlNodoM} m del ${lejos.join(' ni del ')}: elegí un punto más cerca de una calle`,
      lejos.map((campo) => ({ campo, mensaje: 'No hay ninguna vereda cerca' })),
    );
  }
  if (nodoOrigen === nodoDestino) {
    throw new ErrorApp(
      422,
      'MISMO_PUNTO',
      'El origen y el destino quedan en la misma esquina: no hace falta un recorrido',
    );
  }

  const [reglas, tramos] = await Promise.all([
    repositorio.leerReglasPerfil(perfilId),
    repositorio.tramosDelPerfil(perfilId),
  ]);
  const costos = new Map(tramos.map((tramo) => [String(tramo.id), costoDelTramo(tramo, reglas, parametros)]));
  const efectos = new Map(
    tramos.map((tramo) => [String(tramo.id), efectosDelTramo(tramo, reglas, parametros)]),
  );
  const conEfectos = (camino: repositorio.Camino): CaminoConTrazas => ({
    ...camino,
    pasos: camino.pasos.map((paso) => ({ ...paso, efectos: efectos.get(paso.tramoId) ?? [] })),
  });

  // El recomendado usa el costo del perfil; el más corto, solo los metros (costo_base).
  let recomendado = await repositorio.caminoMasBarato(
    tramos.map((tramo) => ({ ...tramo, costo: costos.get(String(tramo.id)) ?? null })),
    nodoOrigen,
    nodoDestino,
  );
  const masCorto = await repositorio.caminoMasBarato(
    tramos.map((tramo) => ({ ...tramo, costo: tramo.costoBase })),
    nodoOrigen,
    nodoDestino,
  );
  // Si ningún camino es transitable, se muestra igual el que pasa por menos bloqueos, avisando cuáles tiene
  // (`transitable: false`): la persona decide si va con ayuda o por otro lado.
  let costosParaComparar: ReadonlyMap<string, number | null> = costos;
  if (!recomendado && masCorto) {
    costosParaComparar = new Map(
      tramos.map((tramo) => [String(tramo.id), costoAunqueBloquee(tramo, reglas, parametros)]),
    );
    recomendado = await repositorio.caminoMasBarato(
      tramos.map((tramo) => ({ ...tramo, costo: costosParaComparar.get(String(tramo.id))! })),
      nodoOrigen,
      nodoDestino,
    );
  }
  // Sin el más corto, el origen y el destino no están conectados por la red.
  if (!recomendado) throw new ErrorApp(422, 'SIN_RECORRIDO', 'No hay un recorrido transitable');

  const elegidos = compararCaminos(
    conEfectos(recomendado),
    masCorto && conEfectos(masCorto),
    costosParaComparar,
  );
  const [elegido, corto] = await describirCaminos(
    elegidos.masCorto ? [elegidos.recomendado, elegidos.masCorto] : [elegidos.recomendado],
    parametros.velocidadMPorMin,
  );

  return {
    ...elegido!,
    masCorto: corto ?? null,
    // Los incidentes que esquivó, como antes de `masCorto`: lo leen las versiones anteriores de la app.
    evitados: (corto?.problemas ?? []).flatMap(({ evitado, incidente }) =>
      evitado && incidente
        ? [
            {
              id: incidente.id,
              categoria: incidente.categoria,
              direccion: incidente.direccion,
              lat: incidente.lat,
              lon: incidente.lon,
            },
          ]
        : [],
    ),
  };
}

/**
 * Cada camino como lo recibe la app: distancia, tiempo, traza y sus problemas, con la traza de los tramos que
 * tocan y los datos de cada incidente. Si son dos, el segundo es el más corto y marca lo que el primero evita.
 */
async function describirCaminos(caminos: CaminoConTrazas[], velocidadMPorMin: number) {
  const problemas = caminos.map((camino) => problemasDelCamino(camino.pasos));
  const idsIncidentes = [
    ...new Set(
      problemas.flat().flatMap(({ causa }) => (causa.tipo === 'INCIDENTE' ? [causa.incidenteId] : [])),
    ),
  ];
  const incidentes = new Map((await repositorio.datosDeIncidentes(idsIncidentes)).map((i) => [i.id, i]));
  const evitados = new Set(problemas.length === 2 ? problemasEvitados(problemas[1]!, problemas[0]!) : []);

  return caminos.map((camino, i) => {
    const trazas = new Map(camino.pasos.map((paso) => [paso.tramoId, paso.geometria.coordinates]));
    const describir = (problema: ProblemaDelCamino): ProblemaRespuesta[] => {
      const { causa } = problema;
      const incidente = causa.tipo === 'INCIDENTE' ? incidentes.get(causa.incidenteId) : undefined;
      // Un incidente que se borró mientras se calculaba no tiene qué mostrar.
      if (causa.tipo === 'INCIDENTE' && !incidente) return [];
      return [
        {
          tipo: causa.tipo,
          efecto: problema.efecto,
          ...(causa.tipo === 'INCIDENTE' ? { incidente } : { regla: causa.regla }),
          cuadras: problema.cuadras,
          metros: Math.round(problema.metros),
          geometria: { type: 'MultiLineString', coordinates: problema.tramoIds.map((id) => trazas.get(id)!) },
          ...(i === 1 && { evitado: evitados.has(problema) }),
        },
      ];
    };

    // El tiempo sale de los metros que se muestran: 200,1 m no tienen que dar un minuto más que 200 m.
    const distanciaMetros = Math.round(camino.distanciaMetros);
    const lista = problemas[i]!.flatMap(describir);
    return {
      distanciaMetros,
      minutosEstimados: minutosCaminando(distanciaMetros, velocidadMPorMin),
      geometria: camino.geometria,
      transitable: !lista.some((problema) => problema.efecto === 'INTRANSITABLE'),
      problemas: lista,
    };
  });
}
