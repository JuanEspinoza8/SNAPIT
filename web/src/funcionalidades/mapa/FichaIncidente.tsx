import { Link } from 'react-router-dom';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { apiUrl } from '../../config/entorno.js';
import { AvisoYaPaso } from './AvisoYaPaso.js';
import { useFicha } from './consultas.js';
import { DerivadoA } from './DerivadoA.js';
import { EtiquetaEstado } from './EtiquetaEstado.js';
import { useTraerALaVista } from './useTraerALaVista.js';

const fecha = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'long',
  timeZone: 'America/Argentina/Buenos_Aires',
});

interface Props {
  id: number;
  alCerrar: () => void;
}

/** Lo que se abre al tocar un punto del mapa. */
export function FichaIncidente({ id, alCerrar }: Props) {
  const { data: ficha, isPending, isError, error, refetch, isFetching } = useFicha(id);
  const panel = useTraerALaVista(id);

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Ficha del incidente"
      className="tarjeta flex flex-col gap-3 p-4 outline-none"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-xl font-semibold text-texto">{ficha?.categoria.nombre ?? 'Incidente'}</h2>
        <button
          type="button"
          onClick={alCerrar}
          aria-label="Cerrar la ficha"
          className="rounded-md px-2 py-1 text-sm text-texto-secundario hover:bg-superficie-alterna"
        >
          Cerrar
        </button>
      </div>

      {isPending && (
        <div role="status" aria-label="Cargando la ficha" className="flex flex-col gap-2">
          <div className="h-5 w-24 animate-pulse rounded-md bg-superficie-alterna" />
          <div className="h-4 w-full animate-pulse rounded-md bg-superficie-alterna" />
          <div className="h-4 w-2/3 animate-pulse rounded-md bg-superficie-alterna" />
          <div className="aspect-square w-1/2 animate-pulse rounded-md bg-superficie-alterna" />
        </div>
      )}

      {isError && (
        <AvisoError error={aErrorApi(error)} alReintentar={() => void refetch()} reintentando={isFetching} />
      )}

      {ficha && (
        <>
          {ficha.vigente === false && <AvisoYaPaso />}
          {/* Las fotos arriba: la primera grande, el resto chicas debajo. */}
          {ficha.fotos.length > 0 && (
            <ul className="grid grid-cols-3 gap-2">
              {ficha.fotos.map((foto, indice) => (
                <li key={foto.id} className={indice === 0 ? 'col-span-3' : ''}>
                  <img
                    src={`${apiUrl}/fotos/${foto.id}`}
                    alt={`Foto ${indice + 1} de ${ficha.fotos.length} de ${ficha.categoria.nombre}`}
                    loading="lazy"
                    className={`w-full rounded-md border border-borde object-cover ${
                      indice === 0 ? 'aspect-video' : 'aspect-square'
                    }`}
                  />
                </li>
              ))}
            </ul>
          )}
          <div>
            <EtiquetaEstado estado={ficha.estado} />
          </div>
          <DerivadoA area={ficha.derivadoA} />
          {ficha.enRevision && (
            <p className="text-sm text-texto-secundario">
              Todavía no se verificó: puede cambiar de categoría o descartarse.
            </p>
          )}
          {/* El panel es un resumen: la ficha completa es el detalle, la misma que se abre desde el inicio. */}
          <Link
            to={`/incidente/${ficha.id}`}
            className="self-start rounded-md border border-borde px-3 py-2 text-sm font-semibold text-primario hover:bg-superficie-alterna"
          >
            Ver detalle
          </Link>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-texto-secundario">Primer reporte</dt>
            <dd>{fecha.format(new Date(ficha.primerReporteEn))}</dd>
            <dt className="text-texto-secundario">Vecinos que lo reportaron</dt>
            <dd>{ficha.cantidadVecinos}</dd>
            {ficha.direccion && (
              <>
                <dt className="text-texto-secundario">Dirección</dt>
                <dd>{ficha.direccion}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </aside>
  );
}
