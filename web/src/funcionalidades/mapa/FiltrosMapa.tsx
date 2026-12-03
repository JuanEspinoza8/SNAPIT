import type { ReactNode } from 'react';
import type { Categoria } from '../../compartido/catalogo/categorias.js';
import { diasAnteriores } from './dias.js';
import { ESTADOS, ORDEN_ESTADOS } from './estados.js';
import type { FiltrosMapa as Filtros } from './tipos.js';

interface Props {
  filtros: Filtros;
  categorias: Categoria[];
  alCambiar: (filtros: Filtros) => void;
  /** Lo que va a la derecha de la barra: cuántos incidentes hay en la zona. */
  resumen: ReactNode;
}

const campo =
  'rounded-md border border-borde bg-superficie px-2 py-1.5 text-sm text-texto disabled:cursor-not-allowed disabled:opacity-50';

const chip = (elegido: boolean) =>
  `rounded-full border px-3 py-1 text-sm transition-colors ${
    elegido
      ? 'border-acento bg-acento font-semibold text-sobre-acento'
      : 'border-borde-tarjeta text-texto-secundario hover:bg-superficie hover:text-texto'
  }`;

/**
 * La barra de filtros del mapa, en una tarjeta. Los estados son botones con el color de su marcador: filtran al
 * tocarlos (otra vez, se quita el filtro) y sirven también de referencia de qué color es cada estado.
 */
export function FiltrosMapa({ filtros, categorias, alCambiar, resumen }: Props) {
  const hayFiltros = Object.values(filtros).some((valor) => valor !== undefined);
  const dias = diasAnteriores();
  // Volver a un día deja afuera el rango de fechas: son dos formas de mirar el tiempo.
  const elegirDia = (dia: string | undefined) =>
    alCambiar({ ...filtros, dia, desde: undefined, hasta: undefined });

  return (
    <form
      aria-label="Filtros del mapa"
      className="tarjeta flex flex-col gap-3 p-3"
      onSubmit={(evento) => evento.preventDefault()}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-texto-secundario">
          Categoría
          <select
            className={campo}
            value={filtros.categoriaId ?? ''}
            onChange={(evento) =>
              alCambiar({
                ...filtros,
                categoriaId: evento.target.value ? Number(evento.target.value) : undefined,
              })
            }
          >
            <option value="">Todas</option>
            {categorias.map((categoria) => (
              <option key={categoria.id} value={categoria.id}>
                {categoria.nombre}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-texto-secundario">
          Desde
          <input
            type="date"
            className={campo}
            value={filtros.desde ?? ''}
            max={filtros.hasta}
            disabled={filtros.dia !== undefined}
            onChange={(evento) => alCambiar({ ...filtros, desde: evento.target.value || undefined })}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-texto-secundario">
          Hasta
          <input
            type="date"
            className={campo}
            value={filtros.hasta ?? ''}
            min={filtros.desde}
            disabled={filtros.dia !== undefined}
            onChange={(evento) => alCambiar({ ...filtros, hasta: evento.target.value || undefined })}
          />
        </label>

        <div className="ml-auto flex items-center gap-2 self-center">
          {resumen}
          {hayFiltros && (
            <button
              type="button"
              onClick={() => alCambiar({})}
              className="rounded-md px-3 py-1.5 text-sm font-semibold text-primario hover:bg-superficie"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Cuándo</legend>
        <span aria-hidden="true" className="text-sm text-texto-secundario">
          Cuándo
        </span>
        <button
          type="button"
          aria-pressed={filtros.dia === undefined}
          onClick={() => elegirDia(undefined)}
          className={chip(filtros.dia === undefined)}
        >
          Ahora
        </button>
        {dias.map((dia) => (
          <button
            key={dia.texto}
            type="button"
            aria-pressed={filtros.dia === dia.texto}
            onClick={() => elegirDia(dia.texto)}
            className={chip(filtros.dia === dia.texto)}
          >
            {dia.etiqueta}
          </button>
        ))}
      </fieldset>

      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Estado</legend>
        <span aria-hidden="true" className="text-sm text-texto-secundario">
          Estado
        </span>
        {ORDEN_ESTADOS.map((estado) => {
          const elegido = filtros.estado === estado;
          return (
            <button
              key={estado}
              type="button"
              aria-pressed={elegido}
              onClick={() => alCambiar({ ...filtros, estado: elegido ? undefined : estado })}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors ${
                elegido
                  ? 'border-primario bg-superficie font-semibold text-texto'
                  : 'border-borde-tarjeta text-texto-secundario hover:bg-superficie hover:text-texto'
              }`}
            >
              <span
                aria-hidden="true"
                className={`marcador-punto marcador-punto--chico ${ESTADOS[estado].clase}${
                  estado === 'REGISTRADO' ? ' marcador-punto--revision' : ''
                }`}
              />
              {ESTADOS[estado].etiqueta}
            </button>
          );
        })}
      </fieldset>
    </form>
  );
}
