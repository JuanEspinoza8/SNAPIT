import type { ReactNode } from 'react';

/**
 * Íconos chicos de trazo, dibujados a mano para no sumar una librería: toman el color del texto (currentColor) y
 * van siempre junto a un texto, así que se ocultan al lector de pantalla.
 */
interface Props {
  className?: string;
}

function Icono({ className = 'h-4 w-4', children }: Props & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

/** Un pin de mapa: dónde está el problema. */
export function IconoUbicacion(props: Props) {
  return (
    <Icono {...props}>
      <path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </Icono>
  );
}

/** Un globo de diálogo: los comentarios. */
export function IconoComentario(props: Props) {
  return (
    <Icono {...props}>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z" />
    </Icono>
  );
}

/** Un edificio: el área del municipio que lo atiende. */
export function IconoArea(props: Props) {
  return (
    <Icono {...props}>
      <path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16" />
      <path d="M15 9h4a1 1 0 0 1 1 1v11" />
      <path d="M3 21h18M8 8h3M8 12h3M8 16h3" />
    </Icono>
  );
}

/** Dos personas: cuántos vecinos lo reportaron. */
export function IconoVecinos(props: Props) {
  return (
    <Icono {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" />
    </Icono>
  );
}

/** Una casa: el inicio. */
export function IconoInicio(props: Props) {
  return (
    <Icono {...props}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9" />
    </Icono>
  );
}

/** Un mapa plegado: el mapa de incidentes. */
export function IconoMapa(props: Props) {
  return (
    <Icono {...props}>
      <path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5V4l-6 2.5L9 4z" />
      <path d="M9 4v13M15 6.5v13" />
    </Icono>
  );
}

/** Una bandeja de entrada: lo que tiene que atender el organismo. */
export function IconoBandeja(props: Props) {
  return (
    <Icono {...props}>
      <path d="M3 13h5l1.5 3h5L16 13h5" />
      <path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6l2.5-8z" />
    </Icono>
  );
}

/** Un escudo con una tilde: la revisión de los reportes. */
export function IconoRevision(props: Props) {
  return (
    <Icono {...props}>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3z" />
      <path d="m8.8 12 2.3 2.3 4.2-4.6" />
    </Icono>
  );
}

/** Capas apiladas: los incidentes, que agrupan reportes. */
export function IconoIncidentes(props: Props) {
  return (
    <Icono {...props}>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </Icono>
  );
}

/** Barras: los indicadores. */
export function IconoIndicadores(props: Props) {
  return (
    <Icono {...props}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </Icono>
  );
}

/** Un engranaje: la administración. */
export function IconoAdministracion(props: Props) {
  return (
    <Icono {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
      <circle cx="12" cy="12" r="6.5" />
    </Icono>
  );
}

/** Una persona: el perfil. */
export function IconoPerfil(props: Props) {
  return (
    <Icono {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </Icono>
  );
}

/** Una cámara: reportar un problema con su foto. */
export function IconoCamara(props: Props) {
  return (
    <Icono {...props}>
      <path d="M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </Icono>
  );
}

/** Destellos: lo que hace la inteligencia artificial. */
export function IconoIa(props: Props) {
  return (
    <Icono {...props}>
      <path d="M10 3.5 11.6 8 16 9.5l-4.4 1.6L10 15.5l-1.6-4.4L4 9.5 8.4 8 10 3.5z" />
      <path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8L18 14z" />
    </Icono>
  );
}

/** Un documento: el informe. */
export function IconoInforme(props: Props) {
  return (
    <Icono {...props}>
      <path d="M14 3H6.5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V7.5L14 3z" />
      <path d="M14 3v4.5h4.5M9 12h6M9 16h6" />
    </Icono>
  );
}

/** Un tacho: eliminar. */
export function IconoEliminar(props: Props) {
  return (
    <Icono {...props}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3" />
    </Icono>
  );
}

/** Un calendario: desde cuándo. */
export function IconoCalendario(props: Props) {
  return (
    <Icono {...props}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </Icono>
  );
}

/** Una tilde en un círculo: publicado. */
export function IconoPublicado(props: Props) {
  return (
    <Icono {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.7 2.7L16.5 9.5" />
    </Icono>
  );
}

/** Un panel lateral con una flecha: abrir o cerrar la barra lateral. */
export function IconoPanel({ abierto, ...props }: Props & { abierto: boolean }) {
  return (
    <Icono {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d={abierto ? 'm16 10-2 2 2 2' : 'm14 10 2 2-2 2'} />
    </Icono>
  );
}
