import type { ReactNode } from 'react';

interface Props {
  /** El ícono de la sección, el mismo del menú (Iconos.tsx). */
  icono: ReactNode;
  titulo: string;
  /** Qué se hace en esta pantalla, en una o dos líneas. */
  descripcion?: ReactNode;
  /** Lo que va a la derecha: el botón principal de la pantalla. */
  acciones?: ReactNode;
}

/**
 * El encabezado de cada pantalla principal: el ícono de la sección en un cuadro con el acento de la marca, el
 * título y qué se hace ahí. Así todas arrancan igual y se reconoce enseguida en qué módulo se está.
 */
export function EncabezadoPagina({ icono, titulo, descripcion, acciones }: Props) {
  return (
    <header className="entra flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span
          aria-hidden="true"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-acento-suave text-sobre-acento-suave shadow-sm ring-1 ring-acento/60"
        >
          {icono}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-texto">{titulo}</h1>
          {descripcion && <p className="text-sm text-texto-secundario">{descripcion}</p>}
        </div>
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </header>
  );
}
