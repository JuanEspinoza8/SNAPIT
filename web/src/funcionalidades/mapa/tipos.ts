/** Formas que devuelve la API (docs/api.md, sección Mapa público). */

export type EstadoVisible = 'REGISTRADO' | 'VERIFICADO' | 'DERIVADO' | 'EN_EJECUCION' | 'RESUELTO';

export interface PuntoMapa {
  id: number;
  lat: number;
  lon: number;
  categoriaId: number;
  categoriaNombre: string;
  estado: EstadoVisible;
  enRevision: boolean;
  primerReporteEn: string;
  cantidadReportes: number;
  /** False en lo que ya no está en el mapa de hoy: solo aparece al volver a un día anterior. */
  vigente?: boolean;
}

export interface FichaIncidente {
  id: number;
  lat: number;
  lon: number;
  categoria: { id: number; nombre: string };
  estado: EstadoVisible;
  enRevision: boolean;
  /** La gravedad consolidada: LEVE, MODERADA o GRAVE. */
  severidad?: 'LEVE' | 'MODERADA' | 'GRAVE';
  primerReporteEn: string;
  cantidadReportes: number;
  cantidadVecinos: number;
  /** Cuántos vecinos confirmaron que sigue (F12), contando los incidentes que se le unieron. */
  cantidadConfirmaciones: number;
  direccion: string | null;
  fotos: { id: number; url: string }[];
  /** El después (F09): la foto que cerró el incidente. Null mientras no esté resuelto. */
  fotoCierre: { id: number; url: string } | null;
  /** Cuándo se resolvió, o null. */
  resueltoEn: string | null;
  /** El área a la que quedó derivado. Null mientras está en revisión. */
  derivadoA?: { id: number; nombre: string } | null;
  /** F12: un temporal vence en `vigenteHasta`; un permanente no vence y `vigenteHasta` es null. */
  tipoVigencia: 'TEMPORAL' | 'PERMANENTE';
  vigenteHasta: string | null;
  /** False si ya caducó: se lee una semana más, pero no se confirma, se sigue ni se comenta. */
  vigente?: boolean;
}

export interface FiltrosMapa {
  categoriaId?: number;
  estado?: EstadoVisible;
  desde?: string;
  hasta?: string;
  /** Un día anterior (AAAA-MM-DD): lo que se reportó ese día, aunque ya haya pasado. Sin él, el mapa de ahora. */
  dia?: string;
}

/** Lo que otra pantalla le pasa a /mapa al navegar (estado del router): el punto donde arrancar. */
export interface EstadoNavegacionMapa {
  foco: { lat: number; lon: number };
}

/** El rectángulo visible del mapa, en grados. */
export interface Rectangulo {
  oeste: number;
  sur: number;
  este: number;
  norte: number;
}
