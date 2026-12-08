import { lazy, Suspense, useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { EncabezadoPagina } from '../../compartido/componentes/EncabezadoPagina.js';
import { IconoMapa } from '../../compartido/componentes/Iconos.js';
import { useCategorias } from '../../compartido/catalogo/categorias.js';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { BotonReportar } from '../../compartido/componentes/BotonReportar.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { parametroCerca, useRango } from '../../compartido/rango/Rango.js';
import { useIncidentes } from './consultas.js';
import { nombreDelDia } from './dias.js';
import { ESTADOS } from './estados.js';
import { FichaIncidente } from './FichaIncidente.js';
import { FiltrosMapa } from './FiltrosMapa.js';
import { ListaIncidentes } from './ListaIncidentes.js';
import { MapaIncidentes, type Vista } from './MapaIncidentes.js';
import type { EstadoNavegacionMapa, FiltrosMapa as Filtros, PuntoMapa, Rectangulo } from './tipos.js';

// El carrusel trae Swiper: se baja recién la primera vez que alguien toca un punto.
const ModalIncidente = lazy(() => import('./ModalIncidente.js').then((m) => ({ default: m.ModalIncidente })));

/**
 * Lo que se abre al tocar el mapa: el modal con las publicaciones del problema (desde el pin de una foto, parado
 * en esa) o, a la derecha, la ficha de uno que todavía no tiene publicaciones o la lista de varios superpuestos.
 */
type Seleccion =
  | { tipo: 'ficha'; id: number }
  | { tipo: 'lista'; puntos: PuntoMapa[] }
  | { tipo: 'modal'; id: number; reporteId?: number }
  | null;

/** Mapa público (F03): se ve sin iniciar sesión. */
export function PaginaMapa() {
  const [filtros, setFiltros] = useState<Filtros>({});
  const [rectangulo, setRectangulo] = useState<Rectangulo | null>(null);
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  // «Ver en el mapa» después de reportar: el mapa arranca en el punto del reporte.
  const foco = (useLocation().state as EstadoNavegacionMapa | null)?.foco ?? null;

  const categorias = useCategorias();
  const { rango } = useRango();
  const incidentes = useIncidentes(filtros, rectangulo, parametroCerca(rango));

  const alCambiarVista = useCallback((vista: Vista) => setRectangulo(vista.rectangulo), []);
  // En revisión todavía no hay publicaciones verificadas: se abre la ficha, con su estado y sus fotos.
  const abrir = useCallback(
    (id: number) => {
      const enRevision = incidentes.data?.find((punto) => punto.id === id)?.enRevision;
      setSeleccion(enRevision ? { tipo: 'ficha', id } : { tipo: 'modal', id });
    },
    [incidentes.data],
  );
  const pasarAFicha = useCallback(
    () => setSeleccion((actual) => (actual?.tipo === 'modal' ? { tipo: 'ficha', id: actual.id } : actual)),
    [],
  );
  const abrirEnReporte = useCallback(
    (id: number, reporteId: number) => setSeleccion({ tipo: 'modal', id, reporteId }),
    [],
  );
  const abrirLista = useCallback((puntos: PuntoMapa[]) => setSeleccion({ tipo: 'lista', puntos }), []);

  return (
    <section className="flex flex-col gap-4">
      <EncabezadoPagina
        icono={<IconoMapa className="h-6 w-6" />}
        titulo="Mapa"
        descripcion={
          filtros.dia
            ? `Lo que se reportó el ${nombreDelDia(filtros.dia)}, aunque ya haya pasado. Lo que ya no está, más tenue.`
            : 'Lo que está pasando en la ciudad, por estado. Tocá un punto para ver sus fotos.'
        }
        acciones={<BotonReportar />}
      />

      {incidentes.isError && (
        <AvisoError
          error={aErrorApi(incidentes.error)}
          alReintentar={() => void incidentes.refetch()}
          reintentando={incidentes.isFetching}
        />
      )}

      {/* A la izquierda, los filtros y las referencias; el resto de la pantalla, para el mapa. */}
      <div className="grid gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <aside
          aria-label="Filtros y referencias"
          className="flex flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto"
        >
          <FiltrosMapa
            filtros={filtros}
            categorias={categorias.data ?? []}
            alCambiar={setFiltros}
            resumen={
              <p
                className="rounded-full bg-superficie px-3 py-1 text-xs font-semibold text-texto"
                aria-live="polite"
              >
                {incidentes.data
                  ? `${incidentes.data.length} ${incidentes.data.length === 1 ? 'incidente' : 'incidentes'} en esta zona`
                  : 'Cargando…'}
              </p>
            }
          />
          <section aria-label="Referencias" className="tarjeta p-4 text-sm">
            <h2 className="mb-1 font-semibold text-texto">Referencias</h2>
            <p className="mb-3 text-texto-secundario">
              Tocá un punto del mapa para ver las fotos de los vecinos; desde cada una, qué problema es y en
              qué estado está.
            </p>
            {/* Los colores de cada estado están en los botones de los filtros. */}
            <ul className="flex flex-col gap-2">
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`marcador-punto marcador-punto--chico shrink-0 ${ESTADOS.REGISTRADO.clase} marcador-punto--revision`}
                />
                Borde punteado: todavía en revisión
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`marcador-punto marcador-punto--chico shrink-0 ${ESTADOS.VERIFICADO.clase} marcador-punto--zona`}
                />
                Zona roja: muchos vecinos reportaron lo mismo
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden="true" className="pin-foto pin-foto--chico" />
                Acercá el mapa para ver la foto de cada vecino, en el lugar donde la sacó
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden="true" className="marcador-grupo marcador-grupo--chico shrink-0">
                  3
                </span>
                Varios incidentes juntos: tocalo para acercar el mapa o, si están en el mismo lugar, para ver
                la lista
              </li>
            </ul>
          </section>
        </aside>

        {/* El mapa ocupa todo el alto disponible. La lista de superpuestos se abre flotando encima, a la derecha
            (en pantallas chicas, debajo); las fotos, en un modal. */}
        <div className="relative flex flex-col gap-4">
          <div className="tarjeta h-[calc(100dvh-12rem)] min-h-[28rem] overflow-hidden">
            <MapaIncidentes
              puntos={incidentes.data ?? []}
              foco={foco}
              rango={rango}
              alCambiarVista={alCambiarVista}
              alElegir={abrir}
              alElegirReporte={abrirEnReporte}
              alElegirVarios={abrirLista}
            />
          </div>
          {seleccion?.tipo === 'modal' && (
            <Suspense fallback={null}>
              <ModalIncidente
                id={seleccion.id}
                reporteInicial={seleccion.reporteId}
                alCerrar={() => setSeleccion(null)}
                alNoHaberPublicaciones={pasarAFicha}
              />
            </Suspense>
          )}
          {(seleccion?.tipo === 'ficha' || seleccion?.tipo === 'lista') && (
            <div className="lg:absolute lg:right-3 lg:top-3 lg:z-[1100] lg:max-h-[calc(100%-1.5rem)] lg:w-80 lg:overflow-y-auto lg:rounded-lg lg:shadow-xl">
              {seleccion.tipo === 'ficha' && (
                <FichaIncidente id={seleccion.id} alCerrar={() => setSeleccion(null)} />
              )}
              {seleccion.tipo === 'lista' && (
                <ListaIncidentes
                  puntos={seleccion.puntos}
                  alElegir={abrir}
                  alCerrar={() => setSeleccion(null)}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
