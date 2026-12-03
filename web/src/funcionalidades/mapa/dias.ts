/**
 * Los días a los que se puede volver en el mapa (`GET /api/incidentes?dia=`): de ayer hasta 7 días atrás, en hora
 * de Argentina. «Ahora» (sin día) es el mapa de siempre: lo que sigue vigente.
 */

const ZONA = 'America/Argentina/Buenos_Aires';
const DIA_MS = 86_400_000;
export const DIAS_DE_HISTORIAL = 7;

// en-CA escribe la fecha como AAAA-MM-DD, que es lo que pide la API.
const aTexto = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const corto = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, weekday: 'short', day: 'numeric' });
const largo = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export interface DiaAnterior {
  /** AAAA-MM-DD, para la API. */
  texto: string;
  /** Para el botón: «Ayer», «jue 26». */
  etiqueta: string;
}

export function diasAnteriores(ahora = new Date()): DiaAnterior[] {
  return Array.from({ length: DIAS_DE_HISTORIAL }, (_, i) => {
    const dia = new Date(ahora.getTime() - (i + 1) * DIA_MS);
    return { texto: aTexto.format(dia), etiqueta: i === 0 ? 'Ayer' : corto.format(dia).replace('.', '') };
  });
}

/** «jueves 26 de noviembre», para decir de qué día es el mapa. Se toma el mediodía para no cambiar de día. */
export const nombreDelDia = (texto: string) => largo.format(new Date(`${texto}T12:00:00-03:00`));
