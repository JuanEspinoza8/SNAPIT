import type { TipoTramo } from '@prisma/client';

/**
 * Cuánto le estorba algo a un perfil: un factor que multiplica el costo del tramo, o 'intransitable' si el
 * recorrido no puede pasar por ahí. Es lo mismo que guarda categoria_perfil para los incidentes.
 */
export type Efecto = number | 'intransitable';

/** Los atributos del tramo que pesan según el perfil («Atributos del tramo por perfil», docs/calculos.md). */
export const REGLAS_TRAMO = [
  'escalera',
  'sin_rampa',
  'pendiente',
  'sin_pavimentar',
  'angosto',
  'cruce_sin_senal',
] as const;

export type ReglaTramo = (typeof REGLAS_TRAMO)[number];

/** Cómo afecta cada regla a un perfil. Una regla que no está no le cambia el costo. */
export type ReglasPerfil = Partial<Record<ReglaTramo, Efecto>>;

/** La clave de parametro_sistema de una regla para un perfil, por ejemplo ruteo.escalera.perfil_1. */
export const claveRegla = (regla: ReglaTramo, perfilId: number) => `ruteo.${regla}.perfil_${perfilId}`;

/** Parámetros ruteo.* (parametro_sistema) que usa el recorrido. Los valores están en docs/calculos.md. */
export interface ParametrosRecorrido {
  /** Hasta dónde se busca el nodo de la red más cercano al origen y al destino. */
  distanciaMaxAlNodoM: number;
  velocidadMPorMin: number;
  /** Una pendiente de más de este porcentaje, subiendo o bajando, activa la regla `pendiente`. */
  pendienteMaxPorcentaje: number;
  /** Un ancho de menos de estos metros activa la regla `angosto`. */
  anchoMinM: number;
}

type Umbrales = Pick<ParametrosRecorrido, 'pendienteMaxPorcentaje' | 'anchoMinM'>;

// El vocabulario de surface en OSM. El relevamiento usa dirt, gravel, grass y unpaved.
export const SUPERFICIES_SIN_PAVIMENTAR = new Set([
  'unpaved',
  'dirt',
  'earth',
  'ground',
  'gravel',
  'fine_gravel',
  'grass',
  'sand',
  'mud',
]);

/** Un incidente vigente que obstruye el tramo y cómo le afecta al perfil (categoria_perfil). */
export interface IncidenteEnTramo {
  id: number;
  efecto: Efecto;
}

/** Lo que se sabe de un tramo para calcular cuánto cuesta recorrerlo con un perfil. */
export interface TramoParaCosto {
  costoBase: number;
  tipo: TipoTramo;
  tieneRampa: boolean;
  pendientePorcentaje: number | null;
  anchoEstimado: number | null;
  superficie: string | null;
  /** Si alguno de sus dos extremos tiene semáforo sonoro o piso podotáctil. */
  extremoConSenal: boolean;
  incidentes: IncidenteEnTramo[];
}

/** Por qué un tramo le cuesta más a un perfil: un atributo propio o un incidente que lo obstruye. */
export type Causa = { tipo: 'ATRIBUTO'; regla: ReglaTramo } | { tipo: 'INCIDENTE'; incidenteId: number };

export interface EfectoEnTramo {
  causa: Causa;
  efecto: Efecto;
}

/** Las reglas de atributos que se activan en el tramo. Un dato que falta (null) no activa ninguna. */
export function reglasDelTramo(tramo: TramoParaCosto, umbrales: Umbrales): ReglaTramo[] {
  const reglas: ReglaTramo[] = [];
  if (tramo.tipo === 'ESCALERA') reglas.push('escalera');
  // tiene_rampa es NOT NULL: false junta "no tiene" con "nadie lo relevó". Por eso encarece y no bloquea.
  if (!tramo.tieneRampa) reglas.push('sin_rampa');
  if (
    tramo.pendientePorcentaje !== null &&
    Math.abs(tramo.pendientePorcentaje) > umbrales.pendienteMaxPorcentaje
  ) {
    reglas.push('pendiente');
  }
  if (tramo.superficie !== null && SUPERFICIES_SIN_PAVIMENTAR.has(tramo.superficie)) {
    reglas.push('sin_pavimentar');
  }
  if (tramo.anchoEstimado !== null && tramo.anchoEstimado < umbrales.anchoMinM) reglas.push('angosto');
  if (tramo.tipo === 'CRUCE' && !tramo.extremoConSenal) reglas.push('cruce_sin_senal');
  return reglas;
}

/**
 * Todo lo que pesa sobre el tramo para el perfil: cada regla de atributos que se activa y cada incidente vigente,
 * con su efecto. Es la misma lista con la que se calcula el costo y con la que se le explica a quien camina qué
 * va a encontrar: las dos cosas no pueden contradecirse.
 */
export function efectosDelTramo(
  tramo: TramoParaCosto,
  reglas: ReglasPerfil,
  umbrales: Umbrales,
): EfectoEnTramo[] {
  return [
    ...reglasDelTramo(tramo, umbrales).map((regla) => ({
      causa: { tipo: 'ATRIBUTO' as const, regla },
      efecto: reglas[regla] ?? 1,
    })),
    ...tramo.incidentes.map(({ id, efecto }) => ({
      causa: { tipo: 'INCIDENTE' as const, incidenteId: id },
      efecto,
    })),
  ];
}

/**
 * Lo que cuesta recorrer el tramo con un perfil:
 * costo_base × (factores de sus atributos) × (factor_penalizacion de sus incidentes vigentes).
 * Devuelve null si un atributo o un incidente lo vuelve intransitable para ese perfil.
 */
export function costoDelTramo(
  tramo: TramoParaCosto,
  reglas: ReglasPerfil,
  umbrales: Umbrales,
): number | null {
  let costo = tramo.costoBase;
  for (const { efecto } of efectosDelTramo(tramo, reglas, umbrales)) {
    if (efecto === 'intransitable') return null;
    costo *= efecto;
  }
  return costo;
}

/**
 * Lo que se le suma a un tramo intransitable cuando ningún camino es transitable: 1.000 km, más que cualquier
 * vuelta posible dentro de una zona piloto. Así el camino que se elige es el que pasa por menos tramos
 * bloqueados y, entre los que pasan por la misma cantidad, el más conveniente.
 */
export const COSTO_BLOQUEO_M = 1_000_000;

/**
 * El costo del tramo para el perfil cuando hay que pasar igual por lo que lo bloquea: como `costoDelTramo`, pero
 * cada bloqueo suma `COSTO_BLOQUEO_M` en vez de excluirlo. Los factores que solo encarecen se aplican igual.
 */
export function costoAunqueBloquee(tramo: TramoParaCosto, reglas: ReglasPerfil, umbrales: Umbrales) {
  let costo = tramo.costoBase;
  let bloqueos = 0;
  for (const { efecto } of efectosDelTramo(tramo, reglas, umbrales)) {
    if (efecto === 'intransitable') bloqueos += 1;
    else costo *= efecto;
  }
  return costo + bloqueos * COSTO_BLOQUEO_M;
}

/** Un tramo del camino, en el orden en que se camina, con lo que le pesa al perfil. */
export interface PasoDelCamino {
  tramoId: string;
  metros: number;
  efectos: EfectoEnTramo[];
}

export interface CaminoParaComparar {
  distanciaMetros: number;
  pasos: PasoDelCamino[];
}

/** Un problema que el camino tiene para el perfil, juntando todos los tramos donde aparece. */
export interface ProblemaDelCamino {
  causa: Causa;
  efecto: 'INTRANSITABLE' | 'ENCARECE';
  /** Cuántos tramos del camino toca. Un incidente en una esquina toca los que llegan a ella. */
  cuadras: number;
  metros: number;
  tramoIds: string[];
}

const claveCausa = (causa: Causa) =>
  causa.tipo === 'INCIDENTE' ? `incidente:${causa.incidenteId}` : `atributo:${causa.regla}`;

/**
 * Lo que el camino tiene para el perfil, en el orden en que aparece al caminarlo. Cuenta solo lo que lo bloquea o
 * lo encarece: un factor 1 (o menor) no le estorba. Un incidente que obstruye varios tramos aparece una sola vez.
 */
export function problemasDelCamino(pasos: PasoDelCamino[]): ProblemaDelCamino[] {
  const problemas = new Map<string, ProblemaDelCamino>();
  for (const paso of pasos) {
    for (const { causa, efecto } of paso.efectos) {
      if (efecto !== 'intransitable' && efecto <= 1) continue;
      const clave = claveCausa(causa);
      const problema = problemas.get(clave) ?? {
        causa,
        efecto: 'ENCARECE' as const,
        cuadras: 0,
        metros: 0,
        tramoIds: [],
      };
      if (efecto === 'intransitable') problema.efecto = 'INTRANSITABLE';
      problema.cuadras += 1;
      problema.metros += paso.metros;
      problema.tramoIds.push(paso.tramoId);
      problemas.set(clave, problema);
    }
  }
  return [...problemas.values()];
}

/** Los problemas del más corto que el recomendado no tiene: lo que el recomendado evita al dar la vuelta. */
export function problemasEvitados(masCorto: ProblemaDelCamino[], recomendado: ProblemaDelCamino[]) {
  const enRecomendado = new Set(recomendado.map(({ causa }) => claveCausa(causa)));
  return masCorto.filter(({ causa }) => !enRecomendado.has(claveCausa(causa)));
}

/** Lo que cuesta el camino para el perfil: la suma de sus tramos, o null si alguno es intransitable. */
export function costoDelCamino(camino: CaminoParaComparar, costos: ReadonlyMap<string, number | null>) {
  let total = 0;
  for (const { tramoId } of camino.pasos) {
    const costo = costos.get(tramoId);
    if (costo === null || costo === undefined) return null;
    total += costo;
  }
  return total;
}

/**
 * Si vale la pena mostrar el camino más corto al lado del recomendado. No, si en metros enteros no es más corto
 * (es el mismo camino, u otro igual de largo). Y si para el perfil cuesta lo mismo que el recomendado (pgRouting
 * eligió uno entre dos empatados), el más corto pasa a ser el recomendado: es igual de bueno y se camina menos.
 */
export function compararCaminos<C extends CaminoParaComparar>(
  recomendado: C,
  masCorto: C | null,
  costos: ReadonlyMap<string, number | null>,
): { recomendado: C; masCorto: C | null } {
  if (!masCorto || Math.round(masCorto.distanciaMetros) >= Math.round(recomendado.distanciaMetros)) {
    return { recomendado, masCorto: null };
  }
  const costoCorto = costoDelCamino(masCorto, costos);
  const costoRecomendado = costoDelCamino(recomendado, costos);
  // Con un margen chico: los costos son sumas de decimales.
  if (costoCorto !== null && costoRecomendado !== null && costoCorto <= costoRecomendado * (1 + 1e-9)) {
    return { recomendado: masCorto, masCorto: null };
  }
  return { recomendado, masCorto };
}

/**
 * El valor de una regla tal como está en parametro_sistema: un número mayor que 0 o "intransitable".
 * Devuelve null si no es ninguna de las dos cosas.
 */
export function leerEfecto(valor: string): Efecto | null {
  const texto = valor.trim();
  if (texto === 'intransitable') return 'intransitable';
  const factor = Number(texto);
  return texto !== '' && Number.isFinite(factor) && factor > 0 ? factor : null;
}

/** Los minutos que se tarda en caminar esa distancia, redondeados hacia arriba. */
export function minutosCaminando(distanciaMetros: number, velocidadMPorMin: number) {
  return Math.ceil(distanciaMetros / velocidadMPorMin);
}
