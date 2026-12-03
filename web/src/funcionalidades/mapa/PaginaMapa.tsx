import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { EncabezadoPagina } from '../../compartido/componentes/EncabezadoPagina.js';
import { IconoMapa } from '../../compartido/componentes/Iconos.js';
import { useCategorias } from '../../compartido/catalogo/categorias.js';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { BotonReportar } from '../../compartido/componentes/BotonReportar.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { useIncidentes } from './consultas.js';
import { nombreDelDia } from './dias.js';
import { ESTADOS } from './estados.js';
import { FichaIncidente } from './FichaIncidente.js';
import { FiltrosMapa } from './FiltrosMapa.js';
import { ListaIncidentes } from './ListaIncidentes.js';
import { MapaIncidentes, type Vista } from './MapaIncidentes.js';
import type { EstadoNavegacionMapa, FiltrosMapa as Filtros, PuntoMapa, Rectangulo } from './tipos.js';

/** Lo que se abre a la derecha del mapa: la ficha de un incidente o la lista de varios superpuestos. */
type Seleccion = { tipo: 'ficha'; id: number } | { tipo: 'lista'; puntos: PuntoMapa[] } | null;

/** Mapa público (F03): se ve sin iniciar sesión. */
export function PaginaMapa() {
  const [filtros, setFiltros] = useState<Filtros>({});
  const [rectangulo, setRectangulo] = useState<Rectangulo | null>(null);
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  // «Ver en el mapa» después de reportar: el mapa arranca en el punto del reporte.
  const foco = (useLocation().state as EstadoNavegacionMapa | null)?.foco ?? null;

  const categorias = useCategorias();
  const incidentes = useIncidentes(filtros, rectangulo);

  const alCambiarVista = useCallback((vista: Vista) => setRectangulo(vista.rectangulo), []);
  const abrirFicha = useCallback((id: number) => setSeleccion({ tipo: 'ficha', id }), []);
  const abrirLista = useCallback((puntos: PuntoMapa[]) => setSeleccion({ tipo: 'lista', puntos }), []);

  return (
    <section className="flex flex-col gap-4">
      <EncabezadoPagina
        icono={<IconoMapa className="h-6 w-6" />}
        titulo="Mapa"
        descripcion={
          filtros.dia
            ? `Lo que se reportó el ${nombreDelDia(filtros.dia)}, aunque ya haya pasado. Lo que ya no está, más tenue.`
            : 'Lo que está pasando en la ciudad, por estado. Tocá un punto para ver su ficha.'
        }
        acciones={<BotonReportar />}
      />

      <FiltrosMapa
        filtros={filtros}
        categorias={categorias.data ?? []}
        alCambiar={setFiltros}
        resumen={
          <p
            className="rounded-full bg-superficie px-3 py-1 text-sm font-semibold text-texto"
            aria-live="polite"
          >
            {incidentes.data
              ? `${incidentes.data.length} ${incidentes.data.length === 1 ? 'incidente' : 'incidentes'} en esta zona`
              : 'Cargando…'}
          </p>
        }
      />

      {incidentes.isError && (
        <AvisoError
          error={aErrorApi(incidentes.error)}
          alReintentar={() => void incidentes.refetch()}
          reintentando={incidentes.isFetching}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        {/* El mapa ocupa casi toda la altura de la pantalla; el panel de la derecha queda fijo al bajar. */}
        <div className="tarjeta h-[calc(100dvh-16rem)] min-h-96 overflow-hidden">
          <MapaIncidentes
            puntos={incidentes.data ?? []}
            foco={foco}
            alCambiarVista={alCambiarVista}
            alElegir={abrirFicha}
            alElegirVarios={abrirLista}
          />
        </div>
        <div className="flex flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
          {seleccion === null && (
            <p className="tarjeta p-4 text-sm text-texto-secundario">
              Tocá un punto del mapa para ver qué problema es, en qué estado está y sus fotos.
            </p>
          )}
          {seleccion?.tipo === 'ficha' && (
            <FichaIncidente id={seleccion.id} alCerrar={() => setSeleccion(null)} />
          )}
          {seleccion?.tipo === 'lista' && (
            <ListaIncidentes
              puntos={seleccion.puntos}
              alElegir={abrirFicha}
              alCerrar={() => setSeleccion(null)}
            />
          )}
          <section aria-label="Referencias" className="tarjeta p-4 text-sm">
            <h2 className="mb-2 font-semibold text-texto">Referencias</h2>
            {/* Los colores de cada estado están en los botones de los filtros. */}
            <ul className="flex flex-col gap-1.5">
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`marcador-punto marcador-punto--chico ${ESTADOS.REGISTRADO.clase} marcador-punto--revision`}
                />
                Borde punteado: todavía en revisión
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`marcador-punto marcador-punto--chico ${ESTADOS.VERIFICADO.clase} marcador-punto--zona`}
                />
                Zona roja: muchos vecinos reportaron lo mismo
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden="true" className="pin-foto pin-foto--chico" />
                Acercá el mapa para ver la foto de cada vecino, en el lugar donde la sacó
              </li>
              <li className="flex items-center gap-2">
                <span aria-hidden="true" className="marcador-grupo marcador-grupo--chico">
                  3
                </span>
                Varios incidentes juntos: tocalo para acercar el mapa o, si están en el mismo lugar, para ver
                la lista
              </li>
            </ul>
          </section>
        </div>
      </div>
    </section>
  );
}
