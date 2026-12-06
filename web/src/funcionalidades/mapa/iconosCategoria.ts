/**
 * El ícono de cada categoría en el mapa: qué pasó, de un vistazo (un fuego, un auto chocado, un árbol caído). El
 * color del punto sigue diciendo el estado. Se elige por palabras del nombre de la categoría, así una categoría
 * que crea un administrador (por ejemplo, «Incendio») toma su ícono sin tocar código; la que no coincide con
 * ninguna lleva un signo de atención. Mismas reglas que mobile/lib/funcionalidades/mapa/iconos_categoria.dart.
 *
 * Cada ícono es el contenido de un <svg viewBox="0 0 24 24"> de trazo: va dentro del marcador (HTML de Leaflet).
 */

interface IconoCategoria {
  /** Para el lector de pantalla y los tests: qué representa. */
  nombre: string;
  /** Los trazos, dentro de un viewBox de 24 × 24. */
  trazos: string;
}

const ICONOS = {
  fuego: {
    nombre: 'fuego',
    trazos:
      '<path d="M12 22c4 0 7-2.8 7-6.8 0-3.4-2.2-5.6-3.6-7.2-.3 1.8-1.3 3-2.4 3.4.4-3.6-1.4-6.6-4-8.4.3 3-1.2 5-2.7 6.8C4.9 11.5 5 13.6 5 15.2 5 19.2 8 22 12 22z"/>',
  },
  choque: {
    nombre: 'auto chocado',
    trazos:
      '<path d="M3 15v-3l2.2-4.4A2 2 0 0 1 7 6.5h7l2.5 3.5H19a2 2 0 0 1 2 2v3"/><path d="M3 15h18v2.5H3z"/><circle cx="7.5" cy="18.5" r="1.5"/><circle cx="16.5" cy="18.5" r="1.5"/><path d="M14 3l1 2M18 3.5l-1.5 2M21 6.5l-2 1"/>',
  },
  pozo: {
    nombre: 'pozo',
    trazos:
      '<ellipse cx="12" cy="14" rx="8.5" ry="4.5"/><path d="M8 13.5l2 1.5 2-2 2 1.8 2-1.3"/><path d="M12 4v4"/>',
  },
  vereda: {
    nombre: 'vereda',
    trazos: '<path d="M3 8h18M3 16h18M8 3v18M16 3v18"/><path d="M11 11.5l2 1.5"/>',
  },
  rampa: {
    nombre: 'rampa',
    trazos: '<path d="M3 19h18L3 9z"/><circle cx="16" cy="6" r="1.6"/>',
  },
  luz: {
    nombre: 'luminaria',
    trazos:
      '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  },
  obra: {
    nombre: 'obra',
    trazos: '<path d="M12 3 5 20h14L12 3z"/><path d="M8.2 13h7.6M6.8 16.5h10.4"/><path d="M3 21h18"/>',
  },
  tapa: {
    nombre: 'tapa',
    trazos: '<circle cx="12" cy="12" r="8.5"/><path d="M7 9h10M6 12h12M7 15h10"/>',
  },
  obstaculo: {
    nombre: 'obstáculo',
    trazos:
      '<rect x="3.5" y="8" width="17" height="7" rx="1"/><path d="M7 8l-3.5 7M12 8l-3.5 7M17 8l-3.5 7M6 15v5M18 15v5"/>',
  },
  cables: {
    nombre: 'cables',
    trazos: '<path d="M13 2 5 13.5h6L10 22l9-12h-6l1-8z"/>',
  },
  arbol: {
    nombre: 'árbol',
    trazos:
      '<path d="M12 21v-6"/><path d="M12 15a6 6 0 0 0 5.5-8.4A5 5 0 0 0 7.8 5 5.5 5.5 0 0 0 6.4 14 6 6 0 0 0 12 15z"/>',
  },
  agua: {
    nombre: 'agua',
    trazos: '<path d="M12 3c3.2 4.2 6 7.4 6 11a6 6 0 0 1-12 0c0-3.6 2.8-6.8 6-11z"/>',
  },
  basura: {
    nombre: 'basura',
    trazos: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
  },
  semaforo: {
    nombre: 'semáforo',
    trazos:
      '<rect x="8" y="2.5" width="8" height="15" rx="2.5"/><circle cx="12" cy="6.5" r="1.3"/><circle cx="12" cy="10" r="1.3"/><circle cx="12" cy="13.5" r="1.3"/><path d="M12 17.5V22"/>',
  },
  senal: {
    nombre: 'señal',
    trazos: '<path d="M12 22V10"/><path d="M12 2.5 19.5 10h-15L12 2.5z"/>',
  },
  senda: {
    nombre: 'senda peatonal',
    trazos: '<path d="M5 3v18M9 3v18M13 3v18M17 3v18M21 3v18"/>',
  },
  atencion: {
    nombre: 'atención',
    trazos: '<path d="M12 3 2.5 20h19L12 3z"/><path d="M12 10v4.5M12 17.4v.1"/>',
  },
} satisfies Record<string, IconoCategoria>;

/** De la regla más específica a la más general: «Rama baja» es un árbol, no una señal. */
const REGLAS: [RegExp, IconoCategoria][] = [
  [/incendi|fuego|humo|quema/, ICONOS.fuego],
  [/choque|accidente|siniestro|colisi|vuelco/, ICONOS.choque],
  [/arbol|rama|raices/, ICONOS.arbol],
  [/semaforo/, ICONOS.semaforo],
  [/luminaria|luz|alumbrado|farol/, ICONOS.luz],
  [/cable|poste|electric/, ICONOS.cables],
  [/desague|anegad|inunda|agua|perdida/, ICONOS.agua],
  [/basura|escombro|residuo|microbasural/, ICONOS.basura],
  [/obra/, ICONOS.obra],
  [/tapa|alcantarilla|camara/, ICONOS.tapa],
  [/senda|cebra/, ICONOS.senda],
  [/senal|cartel/, ICONOS.senal],
  [/rampa|cordon/, ICONOS.rampa],
  [/obstaculo|bloque/, ICONOS.obstaculo],
  [/pozo|bache|hundimiento/, ICONOS.pozo],
  [/vereda|baldosa|desnivel|escalon/, ICONOS.vereda],
];

/** Sin tildes ni mayúsculas, para comparar palabras: «Árbol» → «arbol». */
const normalizar = (texto: string) => texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function iconoDeCategoria(nombreCategoria: string): IconoCategoria {
  const nombre = normalizar(nombreCategoria);
  return REGLAS.find(([regla]) => regla.test(nombre))?.[1] ?? ICONOS.atencion;
}

/** El <svg> completo, de trazo, para meter en el HTML de un marcador. */
export function svgDeCategoria(nombreCategoria: string, tamano = 16) {
  const { trazos } = iconoDeCategoria(nombreCategoria);
  return (
    `<svg aria-hidden="true" width="${tamano}" height="${tamano}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${trazos}</svg>`
  );
}
