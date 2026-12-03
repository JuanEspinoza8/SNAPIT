import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FotoConSesion } from '../../compartido/componentes/FotoConSesion.js';
import { IconoEliminar } from '../../compartido/componentes/Iconos.js';
import { useFocoConfirmacion } from '../../compartido/componentes/useFocoConfirmacion.js';
import { formatearFecha } from '../../compartido/formato/fechas.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { EtiquetaReporte } from './EtiquetaReporte.js';
import { caducoEl, estadoParaElVecino, estaPublicado, tieneFicha } from './tipos.js';
import type { ReporteMio } from './tipos.js';
import { useEliminarReporte } from './useMisReportes.js';

const fecha = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium',
  timeZone: 'America/Argentina/Buenos_Aires',
});

interface Props {
  reporte: ReporteMio;
  /** Abre la ficha del incidente (solo se usa si el reporte la tiene). */
  alAbrirFicha: (id: number) => void;
}

/**
 * Un reporte del vecino en su perfil, como una foto de Instagram: cuadrada, pegada a las demás, con el estado
 * chiquito arriba (o cuándo caducó). Al pasar el mouse, o con el foco del teclado, aparecen la categoría, la fecha
 * y el tacho para eliminarlo, con confirmación (#151). Si está publicado, la foto lleva a su publicación, con el
 * agradecimiento de SnapIt y los comentarios; si no, pero el problema tiene ficha, la abre.
 */
export function FilaReporte({ reporte, alAbrirFicha }: Props) {
  const incidenteId = reporte.incidente?.id;
  const publicado = estaPublicado(reporte);
  // Un problema caducado ya no está en el mapa: no se dice en qué estado quedó, sino desde cuándo no sigue.
  const caducado = caducoEl(reporte);
  const cuando = fecha.format(new Date(reporte.registradoEn));
  const nombre = `${reporte.categoria.nombre}, ${cuando}`;

  const clases = 'absolute inset-0 block h-full w-full text-left focus-visible:outline-none';

  return (
    <li className="entra group relative aspect-square overflow-hidden bg-superficie-alterna">
      {publicado ? (
        <Link to={`/reporte/${reporte.id}`} aria-label={`Ver la publicación: ${nombre}`} className={clases}>
          <Foto fotoId={reporte.fotos[0]?.id} />
        </Link>
      ) : tieneFicha(reporte) && incidenteId !== undefined ? (
        <button
          type="button"
          onClick={() => alAbrirFicha(incidenteId)}
          aria-label={`Ver el problema: ${nombre}`}
          className={clases}
        >
          <Foto fotoId={reporte.fotos[0]?.id} />
        </button>
      ) : (
        <div className={clases}>
          <Foto fotoId={reporte.fotos[0]?.id} />
        </div>
      )}

      {/* El estado, siempre a la vista, chiquito arriba a la derecha. */}
      <span className="pointer-events-none absolute right-1.5 top-1.5">
        {caducado ? (
          <span className="rounded-md bg-velo px-2 py-0.5 text-xs font-semibold text-sobre-velo">
            Caducó el {formatearFecha(caducado)}
          </span>
        ) : (
          <EtiquetaReporte estado={estadoParaElVecino(reporte)} />
        )}
      </span>

      {/* Al pasar el mouse: un velo abajo con qué es, cuándo y el tacho. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-velo to-transparent p-2 pt-8 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
        <div className="min-w-0 text-sobre-velo">
          <p className="truncate text-sm font-semibold">{reporte.categoria.nombre}</p>
          <p className="text-xs opacity-90">{cuando}</p>
        </div>
        <EliminarReporte reporte={reporte} />
      </div>
    </li>
  );
}

/**
 * El tacho y su confirmación, que tapa la foto mientras pregunta. Si el servidor no deja (por ejemplo, es el único
 * reporte de su problema: 409 UNICO_REPORTE), se muestra su explicación y el reporte queda.
 */
function EliminarReporte({ reporte }: { reporte: ReporteMio }) {
  const eliminar = useEliminarReporte();
  const [confirmando, setConfirmando] = useState(false);
  const { botonAbrir, botonConfirmar } = useFocoConfirmacion(confirmando);
  const nombre = `tu reporte de ${reporte.categoria.nombre}`;

  return (
    <>
      <button
        ref={botonAbrir}
        type="button"
        aria-label={`Eliminar ${nombre}`}
        title="Eliminar"
        onClick={() => {
          eliminar.reset();
          setConfirmando(true);
        }}
        className="pointer-events-auto shrink-0 rounded-full bg-velo p-1.5 text-sobre-velo transition-colors hover:text-peligro"
      >
        <IconoEliminar />
      </button>
      {(confirmando || eliminar.isError) && (
        <div
          role={confirmando ? 'alertdialog' : undefined}
          aria-label={confirmando ? `Eliminar ${nombre}` : undefined}
          className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-2 bg-velo p-3 text-center text-sobre-velo"
        >
          {confirmando && (
            <>
              <span className="text-sm font-semibold">¿Eliminarlo? No se puede deshacer.</span>
              <span className="flex gap-2">
                <button
                  ref={botonConfirmar}
                  type="button"
                  onClick={() => eliminar.mutate(reporte.id, { onSettled: () => setConfirmando(false) })}
                  disabled={eliminar.isPending}
                  className="rounded-md bg-peligro px-3 py-1 text-xs font-semibold text-sobre-peligro disabled:opacity-50"
                >
                  Sí, eliminar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmando(false)}
                  className="rounded-md px-3 py-1 text-xs font-semibold ring-1 ring-sobre-velo/50"
                >
                  No
                </button>
              </span>
            </>
          )}
          {!confirmando && eliminar.isError && (
            <>
              <p role="alert" className="text-sm">
                {aErrorApi(eliminar.error).mensaje}
              </p>
              <button
                type="button"
                onClick={() => eliminar.reset()}
                className="rounded-md px-3 py-1 text-xs font-semibold ring-1 ring-sobre-velo/50"
              >
                Entendido
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

/**
 * La foto del reporte, a todo el cuadrado. Se pide con la sesión: así el vecino ve también la de un reporte
 * desestimado o la de un incidente que ya no está en el mapa. Si falta o no carga, queda el cuadrado con un aviso.
 */
function Foto({ fotoId }: { fotoId: number | undefined }) {
  const noDisponible = (
    <span className="flex h-full w-full items-center justify-center p-2 text-center text-sm text-texto-secundario">
      Foto no disponible
    </span>
  );

  if (fotoId === undefined) return noDisponible;
  return (
    <FotoConSesion
      fotoId={fotoId}
      className="h-full w-full object-cover transition-transform duration-300 ease-out motion-safe:group-hover:scale-105"
      siFalla={noDisponible}
    />
  );
}
