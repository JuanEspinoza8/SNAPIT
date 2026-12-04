import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, useSearchParams, type RouteObject } from 'react-router-dom';
import { Cargando } from './Cargando.js';
import { Layout } from './Layout.js';
import { PaginaSalud } from '../../funcionalidades/salud/paginaSalud.js';
import { PaginaIngreso } from '../../funcionalidades/cuenta/paginaIngreso.js';
import { PaginaRegistro } from '../../funcionalidades/cuenta/paginaRegistro.js';
import { PaginaConfirmarCorreo } from '../../funcionalidades/cuenta/paginaConfirmarCorreo.js';
import { PaginaRecuperarClave } from '../../funcionalidades/cuenta/paginaRecuperarClave.js';
import { PaginaRestablecerClave } from '../../funcionalidades/cuenta/paginaRestablecerClave.js';
import { PaginaAltaOperador } from '../../funcionalidades/administracion/paginaAltaOperador.js';
import { PaginaCategorias } from '../../funcionalidades/administracion/catalogo/paginaCategorias.js';
import { PaginaMatriz } from '../../funcionalidades/administracion/catalogo/paginaMatriz.js';
import { PaginaParametros } from '../../funcionalidades/administracion/catalogo/paginaParametros.js';
import { PaginaPerfiles } from '../../funcionalidades/administracion/catalogo/paginaPerfiles.js';
import { PaginaOrganismos } from '../../funcionalidades/administracion/paginaOrganismos.js';
import { SeccionAdministracion } from '../../funcionalidades/administracion/SeccionAdministracion.js';
import { PaginaIncidente } from '../../funcionalidades/feed/PaginaIncidente.js';
import { PaginaPerfil } from '../../funcionalidades/perfil/PaginaPerfil.js';
import { PaginaInicio } from '../../funcionalidades/feed/PaginaInicio.js';
import { PaginaReporte } from '../../funcionalidades/feed/PaginaReporte.js';
import { RutaProtegida, RutaSoloSinSesion } from './RutaProtegida.js';

/** /informes?id=4 → /indicadores?informe=4: los informes se mudaron al panel de indicadores. */
function RedirigirInforme() {
  const [parametros] = useSearchParams();
  const id = parametros.get('id');
  return <Navigate to={id ? `/indicadores?informe=${encodeURIComponent(id)}` : '/indicadores'} replace />;
}

// El mapa trae Leaflet, que es pesado: se baja recién cuando alguien abre /mapa.
const PaginaMapa = lazy(() =>
  import('../../funcionalidades/mapa/PaginaMapa.js').then((modulo) => ({ default: modulo.PaginaMapa })),
);

// Reportar también trae Leaflet (el mapa para marcar el punto): se baja al abrir /reportar.
const PaginaReportar = lazy(() =>
  import('../../funcionalidades/reportar/paginaReportar.js').then((modulo) => ({
    default: modulo.PaginaReportar,
  })),
);

const PaginaBandeja = lazy(() =>
  import('../../funcionalidades/bandeja/paginaBandeja.js').then((modulo) => ({
    default: modulo.PaginaBandeja,
  })),
);
const PaginaFicha = lazy(() =>
  import('../../funcionalidades/bandeja/paginaFicha.js').then((modulo) => ({ default: modulo.PaginaFicha })),
);
const PaginaIncidentes = lazy(() =>
  import('../../funcionalidades/incidentes/paginaIncidentes.js').then((modulo) => ({
    default: modulo.PaginaIncidentes,
  })),
);
// Los indicadores traen Recharts y el mapa de calor: se bajan recién cuando alguien abre /indicadores.
const PaginaIndicadores = lazy(() =>
  import('../../funcionalidades/indicadores/PaginaIndicadores.js').then((modulo) => ({
    default: modulo.PaginaIndicadores,
  })),
);
// La revisión trae Leaflet (el mapa chico): se baja recién cuando un operador abre /revision.
const PaginaRevision = lazy(() =>
  import('../../funcionalidades/revision/paginaRevision.js').then((modulo) => ({
    default: modulo.PaginaRevision,
  })),
);

// Se exportan aparte del router para poder probarlas con un router en memoria.
export const rutas: RouteObject[] = [
  {
    path: '/',
    element: <Layout />,
    children: [
      // La pantalla principal es el mapa: entrar al sitio (o tocar el logo) lleva ahí. El feed, público como el
      // mapa, está en /feed; el detalle de cada incidente y de cada foto también es público. Leaflet (el mapa
      // chico) se baja recién cuando hace falta.
      { index: true, element: <Navigate to="/mapa" replace /> },
      { path: 'feed', element: <PaginaInicio /> },
      { path: 'incidente/:id', element: <PaginaIncidente /> },
      { path: 'reporte/:id', element: <PaginaReporte /> },
      { path: 'salud', element: <PaginaSalud /> },
      {
        path: 'ingreso',
        element: (
          <RutaSoloSinSesion>
            <PaginaIngreso />
          </RutaSoloSinSesion>
        ),
      },
      {
        path: 'registro',
        element: (
          <RutaSoloSinSesion>
            <PaginaRegistro />
          </RutaSoloSinSesion>
        ),
      },
      {
        path: 'confirmar-correo',
        element: (
          <RutaSoloSinSesion>
            <PaginaConfirmarCorreo />
          </RutaSoloSinSesion>
        ),
      },
      {
        path: 'recuperar-clave',
        element: (
          <RutaSoloSinSesion>
            <PaginaRecuperarClave />
          </RutaSoloSinSesion>
        ),
      },
      {
        path: 'restablecer-clave',
        element: (
          <RutaSoloSinSesion>
            <PaginaRestablecerClave />
          </RutaSoloSinSesion>
        ),
      },
      // El mapa es público (F03): lo ve cualquiera, con o sin sesión y de cualquier rol.
      {
        path: 'mapa',
        element: (
          <Suspense fallback={<Cargando />}>
            <PaginaMapa />
          </Suspense>
        ),
      },
      {
        path: 'reportar',
        element: (
          <RutaProtegida roles={['VECINO']}>
            <Suspense fallback={<Cargando />}>
              <PaginaReportar />
            </Suspense>
          </RutaProtegida>
        ),
      },
      // El perfil propio (cualquier rol con sesión): sus datos y, si es vecino, sus reportes.
      {
        path: 'perfil',
        element: (
          <RutaProtegida>
            <PaginaPerfil />
          </RutaProtegida>
        ),
      },
      // «Mis reportes» quedó dentro del perfil: un link viejo lleva ahí.
      { path: 'mis-reportes', element: <Navigate to="/perfil" replace /> },
      // Los incidentes del organismo por prioridad (#67) y la ficha de cada uno con sus acciones (#68). El
      // administrador también entra, como deja el servidor (#64).
      {
        path: 'bandeja',
        element: (
          <RutaProtegida roles={['OPERADOR', 'ADMINISTRADOR']}>
            <Suspense fallback={<Cargando />}>
              <PaginaBandeja />
            </Suspense>
          </RutaProtegida>
        ),
      },
      {
        path: 'bandeja/:id',
        element: (
          <RutaProtegida roles={['OPERADOR', 'ADMINISTRADOR']}>
            <Suspense fallback={<Cargando />}>
              <PaginaFicha />
            </Suspense>
          </RutaProtegida>
        ),
      },
      // Revisión de los reportes (#52): el administrador ve todo lo del operador.
      {
        path: 'revision',
        element: (
          <RutaProtegida roles={['OPERADOR', 'ADMINISTRADOR']}>
            <Suspense fallback={<Cargando />}>
              <PaginaRevision />
            </Suspense>
          </RutaProtegida>
        ),
      },
      // Corregir la agrupación: separar reportes y unir incidentes (#69).
      {
        path: 'incidentes',
        element: (
          <RutaProtegida roles={['OPERADOR', 'ADMINISTRADOR']}>
            <Suspense fallback={<Cargando />}>
              <PaginaIncidentes />
            </Suspense>
          </RutaProtegida>
        ),
      },
      // El panel de indicadores (#159) con el informe escrito por la IA (#162) abajo.
      {
        path: 'indicadores',
        element: (
          <RutaProtegida roles={['OPERADOR', 'ADMINISTRADOR']}>
            <Suspense fallback={<Cargando />}>
              <PaginaIndicadores />
            </Suspense>
          </RutaProtegida>
        ),
      },
      // Los informes ahora están en el panel: un link viejo a un informe abre el mismo.
      { path: 'informes', element: <RedirigirInforme /> },
      {
        path: 'administracion',
        element: (
          <RutaProtegida roles={['ADMINISTRADOR']}>
            <SeccionAdministracion />
          </RutaProtegida>
        ),
        children: [
          { index: true, element: <PaginaAltaOperador /> },
          { path: 'organismos', element: <PaginaOrganismos /> },
          { path: 'categorias', element: <PaginaCategorias /> },
          { path: 'perfiles', element: <PaginaPerfiles /> },
          { path: 'matriz', element: <PaginaMatriz /> },
          { path: 'parametros', element: <PaginaParametros /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(rutas);
