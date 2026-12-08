import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useQueries } from '@tanstack/react-query';
import { apiUrl } from '../../config/entorno.js';
import type { RangoActivo } from '../../compartido/rango/Rango.js';
import { useCliente } from '../../compartido/red/clienteContexto.js';
import type { ReportePublico } from '../feed/tipos.js';
import { crearAgrupador, ZOOM_MAXIMO } from './agrupar.js';
import { ESTADOS } from './estados.js';
import { svgDeCategoria } from './iconosCategoria.js';
import type { EstadoNavegacionMapa, PuntoMapa, Rectangulo } from './tipos.js';
import { esZonaRoja } from './zonaRoja.js';

/** Centro de Neuquén capital. */
const CENTRO_INICIAL: [number, number] = [-38.9516, -68.0591];
const ZOOM_INICIAL = 14;
// Cerca, como la app al volver de reportar: se ve la cuadra.
const ZOOM_FOCO = 17;
/** Desde este zoom (la cuadra) cada reporte se ve en su lugar, con su foto. */
export const ZOOM_PINES = 16;
// Para no pedir los reportes de media ciudad: a lo sumo los de estos incidentes a la vista.
const MAXIMO_CON_PINES = 8;

export interface Vista {
  rectangulo: Rectangulo;
  zoom: number;
}

interface Props {
  puntos: PuntoMapa[];
  /** Dónde arranca el mapa. Sin foco, en el centro de Neuquén. */
  foco?: EstadoNavegacionMapa['foco'] | null;
  /** El rango del vecino: se dibuja y, la primera vez que se conoce, el mapa se centra ahí. */
  rango?: RangoActivo | null;
  alCambiarVista: (vista: Vista) => void;
  alElegir: (id: number) => void;
  /** Varios incidentes tan juntos que acercando no se separan: se muestran en una lista. */
  alElegirVarios: (puntos: PuntoMapa[]) => void;
  /** El pin de la foto de un vecino: abre las publicaciones de su incidente, en esa. */
  alElegirReporte: (incidenteId: number, reporteId: number) => void;
}

function leerVista(mapa: L.Map): Vista {
  const limites = mapa.getBounds();
  return {
    rectangulo: {
      oeste: limites.getWest(),
      sur: limites.getSouth(),
      este: limites.getEast(),
      norte: limites.getNorth(),
    },
    zoom: mapa.getZoom(),
  };
}

/** Avisa la vista al cargar el mapa y cada vez que se termina de mover o hacer zoom. */
function SeguirVista({ alCambiar }: { alCambiar: (vista: Vista) => void }) {
  const mapa = useMapEvents({ moveend: () => alCambiar(leerVista(mapa)) });
  useEffect(() => {
    alCambiar(leerVista(mapa));
  }, [mapa, alCambiar]);
  return null;
}

/** Los marcadores son HTML (divIcon): se arman con clases de estilos.css, sin imágenes. */
function iconoGrupo(cantidad: number) {
  const tamano = cantidad < 10 ? 34 : cantidad < 100 ? 42 : 50;
  return L.divIcon({
    className: '',
    html: `<div class="marcador-grupo" style="width:${tamano}px;height:${tamano}px">${cantidad}</div>`,
    iconSize: [tamano, tamano],
  });
}

function iconoPunto(punto: PuntoMapa) {
  // En revisión además se dibuja con borde punteado: no depende solo del color. Adentro, el ícono de la
  // categoría: qué pasó (un fuego, un choque, un árbol), de un vistazo.
  const revision = punto.enRevision ? ' marcador-punto--revision' : '';
  // Muchos reportes de lo mismo: late en rojo. Lo de un día anterior que ya pasó, más tenue.
  const zona = esZonaRoja(punto) ? ' marcador-punto--zona' : '';
  const paso = punto.vigente === false ? ' marcador-punto--paso' : '';
  return L.divIcon({
    className: '',
    html: `<div class="marcador-punto ${ESTADOS[punto.estado].clase}${revision}${zona}${paso}">${svgDeCategoria(punto.categoriaNombre)}</div>`,
    iconSize: [32, 32],
  });
}

/** El pin de un reporte: la foto del vecino, con la punta donde la sacó. */
function iconoFoto(fotoId: number) {
  return L.divIcon({
    className: '',
    html: `<div class="pin-foto"><img src="${apiUrl}/fotos/${fotoId}" alt="" loading="lazy" /></div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

/**
 * Al acercarse (la cuadra), los reportes de cada incidente a la vista, cada uno en su lugar con su foto: el mismo
 * incendio visto desde varios lados. Tocar uno abre esa publicación.
 */
function PinesDeReportes({
  puntos,
  alElegirReporte,
}: {
  puntos: PuntoMapa[];
  alElegirReporte: Props['alElegirReporte'];
}) {
  const cliente = useCliente();
  const consultas = useQueries({
    queries: puntos.map((punto) => ({
      queryKey: ['incidente', punto.id, 'reportes', 'mapa'],
      queryFn: async () =>
        (
          await cliente.pedir<{ reportes: ReportePublico[] }>(`social/incidentes/${punto.id}/reportes`, {
            sinSesion: true,
          })
        ).reportes,
    })),
  });

  return consultas.flatMap((consulta, i) =>
    (consulta.data ?? [])
      .filter((reporte) => reporte.lat !== undefined && reporte.lon !== undefined && reporte.fotos.length > 0)
      .map((reporte) => (
        <Marker
          key={`reporte-${reporte.id}`}
          position={[reporte.lat!, reporte.lon!]}
          icon={iconoFoto(reporte.fotos[0]!.id)}
          // Debajo del punto del incidente, que sigue abriendo la ficha.
          zIndexOffset={-500}
          title={`Foto de un vecino: ${puntos[i]!.categoriaNombre}. Ver la publicación`}
          eventHandlers={{ click: () => alElegirReporte(puntos[i]!.id, reporte.id) }}
        />
      )),
  );
}

/** La zona roja: un círculo que respira alrededor de lo que reportaron muchos. Crece con los reportes. */
function ZonasRojas({ puntos }: { puntos: PuntoMapa[] }) {
  return puntos
    .filter(esZonaRoja)
    .map((punto) => (
      <Circle
        key={`zona-${punto.id}`}
        center={[punto.lat, punto.lon]}
        radius={Math.min(80 + 25 * punto.cantidadReportes, 300)}
        pathOptions={{ className: 'zona-roja', weight: 1, fillOpacity: 0.18, interactive: false }}
      />
    ));
}

/**
 * El rango del vecino: un círculo punteado con el amarillo de la marca y un punto donde está. La primera vez que
 * se conoce (y si no se llegó con un foco) el mapa lo encuadra.
 */
function Rango({ rango, conFoco }: { rango: RangoActivo; conFoco: boolean }) {
  const mapa = useMap();
  const encuadrado = useRef(conFoco);
  useEffect(() => {
    if (encuadrado.current) return;
    encuadrado.current = true;
    mapa.fitBounds(L.latLng(rango.lat, rango.lon).toBounds(rango.radioMetros * 2), { padding: [16, 16] });
  }, [mapa, rango]);
  return (
    <>
      <Circle
        center={[rango.lat, rango.lon]}
        radius={rango.radioMetros}
        pathOptions={{
          className: 'rango-vecino',
          fill: false,
          weight: 2,
          dashArray: '6 8',
          interactive: false,
        }}
      />
      <Circle
        center={[rango.lat, rango.lon]}
        radius={25}
        pathOptions={{ className: 'rango-vecino-centro', weight: 3, fillOpacity: 1, interactive: false }}
      />
    </>
  );
}

function Marcadores({
  puntos,
  alElegir,
  alElegirVarios,
  alElegirReporte,
}: Omit<Props, 'alCambiarVista' | 'foco' | 'rango'>) {
  const mapa = useMap();
  const [vista, setVista] = useState<Vista>(() => leerVista(mapa));
  useMapEvents({ moveend: () => setVista(leerVista(mapa)) });

  const agrupar = useMemo(() => crearAgrupador(puntos), [puntos]);
  const elementos = agrupar(vista.rectangulo, vista.zoom);
  const conPines =
    vista.zoom >= ZOOM_PINES
      ? elementos
          .flatMap((elemento) => (elemento.tipo === 'punto' ? [elemento.punto] : []))
          .filter((punto) => punto.cantidadReportes > 1)
          .slice(0, MAXIMO_CON_PINES)
      : [];

  return [
    <ZonasRojas key="zonas" puntos={puntos} />,
    <PinesDeReportes key="pines" puntos={conPines} alElegirReporte={alElegirReporte} />,
    ...elementos.map((elemento) => {
      if (elemento.tipo === 'grupo') {
        return (
          <Marker
            key={elemento.clave}
            position={[elemento.lat, elemento.lon]}
            icon={iconoGrupo(elemento.cantidad)}
            title={`${elemento.cantidad} incidentes. Acercar para verlos`}
            eventHandlers={{
              click: () => mapa.setView([elemento.lat, elemento.lon], elemento.zoomParaAbrir),
            }}
          />
        );
      }
      if (elemento.tipo === 'superpuestos') {
        return (
          <Marker
            key={elemento.clave}
            position={[elemento.lat, elemento.lon]}
            icon={iconoGrupo(elemento.puntos.length)}
            title={`${elemento.puntos.length} incidentes en el mismo lugar. Ver la lista`}
            eventHandlers={{ click: () => alElegirVarios(elemento.puntos) }}
          />
        );
      }
      return (
        <Marker
          key={elemento.clave}
          position={[elemento.punto.lat, elemento.punto.lon]}
          icon={iconoPunto(elemento.punto)}
          // El título lleva el estado en texto: lo leen el lector de pantalla y el cartel al pasar el mouse.
          title={`${elemento.punto.categoriaNombre}: ${ESTADOS[elemento.punto.estado].etiqueta}`}
          eventHandlers={{ click: () => alElegir(elemento.punto.id) }}
        />
      );
    }),
  ];
}

export function MapaIncidentes({
  puntos,
  foco,
  rango,
  alCambiarVista,
  alElegir,
  alElegirVarios,
  alElegirReporte,
}: Props) {
  return (
    <MapContainer
      center={foco ? [foco.lat, foco.lon] : CENTRO_INICIAL}
      zoom={foco ? ZOOM_FOCO : ZOOM_INICIAL}
      maxZoom={ZOOM_MAXIMO}
      className="h-full w-full"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={ZOOM_MAXIMO}
      />
      <SeguirVista alCambiar={alCambiarVista} />
      {rango && <Rango rango={rango} conFoco={Boolean(foco)} />}
      <Marcadores
        puntos={puntos}
        alElegir={alElegir}
        alElegirVarios={alElegirVarios}
        alElegirReporte={alElegirReporte}
      />
    </MapContainer>
  );
}
