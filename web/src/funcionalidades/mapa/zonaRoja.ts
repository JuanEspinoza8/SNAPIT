/** Desde cuántos reportes un incidente es zona roja: muchos vecinos vieron lo mismo. */
export const REPORTES_ZONA_ROJA = 3;

/** En el mapa late en rojo y, al tocarlo, abre el carrusel con las publicaciones de todos. */
export const esZonaRoja = (punto: { cantidadReportes: number }) =>
  punto.cantidadReportes >= REPORTES_ZONA_ROJA;
