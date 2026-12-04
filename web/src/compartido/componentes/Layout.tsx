import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useSesionPerdida } from '../red/clienteContexto.js';
import { useSesion } from '../sesion/sesionContexto.js';
import { esAdministrador, esOperador, esVecino } from '../sesion/usuario.js';
import type { Usuario } from '../sesion/usuario.js';
import { useTema } from '../tema/tema.js';
import { AvisoFlotante } from './AvisoFlotante.js';
import {
  IconoPanel,
  IconoAdministracion,
  IconoBandeja,
  IconoIncidentes,
  IconoIndicadores,
  IconoInicio,
  IconoMapa,
  IconoPerfil,
  IconoRevision,
} from './Iconos.js';
import logoClaro from '../../assets/logo-claro.png';
import logo from '../../assets/logo.png';
import { useCortina } from './Cortina.js';

// El inicio (el feed) y el mapa son públicos: están en el menú de todos los roles y también sin sesión.
const FEED = { ruta: '/feed', texto: 'Feed', icono: <IconoInicio /> };
const MAPA = { ruta: '/mapa', texto: 'Mapa', icono: <IconoMapa /> };
// Las secciones de gestión, con el mismo ícono que el encabezado de cada pantalla.
const BANDEJA = { ruta: '/bandeja', texto: 'Bandeja', icono: <IconoBandeja /> };
const REVISION = { ruta: '/revision', texto: 'Revisión', icono: <IconoRevision /> };
const INCIDENTES = { ruta: '/incidentes', texto: 'Incidentes', icono: <IconoIncidentes /> };
const INDICADORES = { ruta: '/indicadores', texto: 'Indicadores', icono: <IconoIndicadores /> };
const ADMINISTRACION = { ruta: '/administracion', texto: 'Administración', icono: <IconoAdministracion /> };

interface Seccion {
  ruta: string;
  texto: string;
  icono: ReactNode;
  /** Para el lector de pantalla y el cartel del mouse, cuando el texto solo no dice adónde lleva. */
  etiqueta?: string;
}

// El perfil propio, con el nombre del usuario: todos los roles con sesión. Para el vecino reemplaza a «Mis reportes»
// (sus reportes están ahí), y la etiqueta lo dice.
const perfil = (usuario: Usuario): Seccion => ({
  ruta: '/perfil',
  texto: usuario.nombre,
  icono: <IconoPerfil />,
  etiqueta: `${usuario.nombre}: tu perfil${esVecino(usuario) ? ' y tus reportes' : ''}`,
});

function seccionesDe(usuario: Usuario): Seccion[] {
  if (esVecino(usuario)) {
    // Reportar no va en el menú: está el botón «Reportar» en el mapa y en el feed.
    return [MAPA, FEED, perfil(usuario)];
  }
  if (esOperador(usuario)) {
    return [MAPA, FEED, BANDEJA, REVISION, INCIDENTES, INDICADORES, perfil(usuario)];
  }
  // Arriba, lo mismo que los demás: lo suyo va en la barra lateral (BarraAdministrador).
  if (esAdministrador(usuario)) return [MAPA, FEED, perfil(usuario)];
  return [MAPA, FEED];
}

/**
 * Los enlaces del menú, cada uno con su ícono: al pasar el mouse, el texto se oscurece y aparece una línea debajo,
 * que crece desde el centro. La sección activa la tiene fija, en el amarillo de la marca. Sin movimiento si el
 * sistema pide reducirlo.
 */
const ENLACE_MENU =
  'relative inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors duration-200 ' +
  'after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0.5 after:h-[3px] after:rounded-full ' +
  'after:bg-acento after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none';
const ENLACE_INACTIVO =
  'text-texto-secundario after:scale-x-0 hover:bg-superficie-alterna hover:text-texto hover:after:scale-x-100';
const ENLACE_ACTIVO = 'font-semibold text-texto after:scale-x-100';

/** Pasa del tema oscuro al claro y al revés. Dice a cuál lleva, no en cuál está. Al pasar el mouse, gira. */
function BotonTema() {
  const { tema, alternar } = useTema();
  const otro = tema === 'oscuro' ? 'claro' : 'oscuro';
  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={`Usar el tema ${otro}`}
      title={`Usar el tema ${otro}`}
      className="group rounded-md px-3 py-2 text-sm text-texto-secundario transition-colors duration-200 hover:bg-superficie-alterna hover:text-texto"
    >
      <span
        aria-hidden="true"
        className="inline-block transition-transform duration-300 ease-out motion-safe:group-hover:rotate-45"
      >
        {tema === 'oscuro' ? '☀' : '☾'}
      </span>
    </button>
  );
}

// Todo el ancho de la pantalla, hasta 1536 px. Los formularios de la cuenta tienen su propio límite (max-w-md).
const ANCHO = 'max-w-screen-2xl';

export function Layout() {
  const sesionPerdida = useSesionPerdida();
  const { estado, usuario, salir } = useSesion();
  const { correr } = useCortina();
  const navegar = useNavigate();
  // Al salir, detrás de la cortina, se va al ingreso.
  const cerrarSesion = () =>
    correr('Hasta pronto', async () => {
      await salir();
      void navegar('/ingreso', { replace: true });
    });
  const secciones = usuario ? seccionesDe(usuario) : [];

  return (
    <div className="flex min-h-dvh flex-col bg-superficie text-texto">
      {/* Una franja fina con el amarillo del sol del logo: la firma de la marca arriba de todo. */}
      <div aria-hidden="true" className="h-1 bg-acento" />
      <header className="barra border-b border-borde">
        <div
          className={`mx-auto flex w-full ${ANCHO} flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3`}
        >
          <Link
            to="/"
            aria-label="SnapIt, ir al inicio"
            className="logo-sacude rounded-md focus-visible:outline-2 focus-visible:outline-primario"
          >
            {/* Un logo por tema: en el claro, el de fondo blanco; en el oscuro, el del recuadro negro. */}
            <img src={logoClaro} alt="" className="logo-solo-claro h-9 w-auto" />
            <img src={logo} alt="" className="logo-solo-oscuro h-9 w-auto" />
          </Link>

          {estado === 'conSesion' ? (
            <nav className="flex flex-wrap items-center gap-1">
              {secciones.map((seccion) => (
                <NavLink
                  key={seccion.ruta}
                  to={seccion.ruta}
                  aria-label={seccion.etiqueta}
                  title={seccion.etiqueta}
                  // El nombre puede tener hasta 120 caracteres: se recorta para no salirse del ancho de un
                  // celular. Los demás textos del menú entran sobrados.
                  className={({ isActive }) =>
                    `${ENLACE_MENU} max-w-40 sm:max-w-64 ${isActive ? ENLACE_ACTIVO : ENLACE_INACTIVO}`
                  }
                >
                  {seccion.icono}
                  <span className="truncate">{seccion.texto}</span>
                </NavLink>
              ))}
              <BotonTema />
              <button
                type="button"
                onClick={() => void cerrarSesion()}
                className="whitespace-nowrap rounded-md px-3 py-2 text-sm text-peligro transition-colors duration-200 hover:bg-peligro/10"
              >
                Salir
              </button>
            </nav>
          ) : (
            estado === 'sinSesion' && (
              <nav className="flex flex-wrap items-center gap-1">
                <Link to={MAPA.ruta} className={`${ENLACE_MENU} ${ENLACE_INACTIVO} whitespace-nowrap`}>
                  {MAPA.icono}
                  {MAPA.texto}
                </Link>
                <Link to={FEED.ruta} className={`${ENLACE_MENU} ${ENLACE_INACTIVO} whitespace-nowrap`}>
                  {FEED.icono}
                  {FEED.texto}
                </Link>
                <BotonTema />
                <Link to="/ingreso" className={`${ENLACE_MENU} ${ENLACE_INACTIVO} whitespace-nowrap`}>
                  Ingresar
                </Link>
                <Link
                  to="/registro"
                  className="whitespace-nowrap rounded-md bg-acento px-3 py-2 text-sm font-semibold text-sobre-acento transition duration-200 hover:shadow-md motion-safe:hover:-translate-y-px"
                >
                  Registrarse
                </Link>
              </nav>
            )
          )}
        </div>
      </header>

      {sesionPerdida && (
        <div
          role="alert"
          className="border-b border-peligro bg-superficie-alterna px-4 py-3 text-sm text-peligro"
        >
          Tu sesión venció. Volvé a ingresar.
        </div>
      )}

      <AvisoFlotante />

      {usuario && esAdministrador(usuario) ? (
        <div className={`mx-auto flex w-full ${ANCHO} flex-1 flex-col gap-6 px-4 py-6 lg:flex-row`}>
          <BarraAdministrador />
          <main className="min-w-0 flex-1">
            <Outlet />
          </main>
        </div>
      ) : (
        <main className={`mx-auto w-full ${ANCHO} flex-1 px-4 py-6`}>
          <Outlet />
        </main>
      )}

      <footer className="barra border-t border-borde">
        <div className={`mx-auto w-full ${ANCHO} px-4 py-3 text-sm text-texto-secundario`}>SnapIt</div>
      </footer>
    </div>
  );
}

/** Lo que solo hace el administrador, en la barra lateral: la gestión de los incidentes y la administración. */
const GRUPOS_ADMINISTRADOR: { titulo: string; enlaces: (Seccion & { exacta?: boolean })[] }[] = [
  { titulo: 'Gestión', enlaces: [BANDEJA, REVISION, INCIDENTES, INDICADORES] },
  {
    titulo: 'Administración',
    enlaces: [
      { ...ADMINISTRACION, texto: 'Usuarios', exacta: true },
      { ruta: '/administracion/organismos', texto: 'Organismos y áreas', icono: null },
      { ruta: '/administracion/categorias', texto: 'Categorías', icono: null },
      { ruta: '/administracion/perfiles', texto: 'Perfiles de movilidad', icono: null },
      { ruta: '/administracion/matriz', texto: 'Matriz de accesibilidad', icono: null },
      { ruta: '/administracion/parametros', texto: 'Parámetros', icono: null },
    ],
  },
];

const ENLACE_LATERAL =
  'flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors duration-200';

// Si el administrador la colapsó, se recuerda en este navegador.
const CLAVE_COLAPSADA = 'snapit:barraAdministradorColapsada';

/**
 * La barra lateral del administrador: todo lo suyo, agrupado. Se puede colapsar a un riel con solo los íconos
 * (para darle lugar al mapa); se recuerda en el navegador. En pantallas grandes queda fija a la izquierda al
 * bajar; en las chicas va arriba del contenido, en una fila que se desliza.
 */
function BarraAdministrador() {
  const [colapsada, setColapsada] = useState(() => localStorage.getItem(CLAVE_COLAPSADA) === '1');

  function alternar() {
    const nueva = !colapsada;
    localStorage.setItem(CLAVE_COLAPSADA, nueva ? '1' : '0');
    setColapsada(nueva);
  }

  return (
    <nav
      aria-label="Administrador"
      className={`tarjeta shrink-0 overflow-x-auto p-2 transition-[width] duration-200 lg:sticky lg:top-4 lg:self-start lg:overflow-visible ${
        colapsada ? 'lg:w-14' : 'lg:w-60'
      }`}
    >
      <div className="flex gap-4 lg:flex-col">
        <button
          type="button"
          onClick={alternar}
          aria-expanded={!colapsada}
          aria-label={colapsada ? 'Mostrar el menú del administrador' : 'Ocultar el menú del administrador'}
          title={colapsada ? 'Mostrar el menú' : 'Ocultar el menú'}
          className={`hidden items-center gap-2 rounded-md px-3 py-2 text-sm text-texto-secundario hover:bg-superficie-alterna hover:text-texto lg:flex ${
            colapsada ? 'justify-center px-0' : ''
          }`}
        >
          <IconoPanel abierto={!colapsada} className="h-5 w-5" />
          {!colapsada && <span>Ocultar menú</span>}
        </button>
        {GRUPOS_ADMINISTRADOR.map((grupo) => (
          <div key={grupo.titulo} className="flex gap-1 lg:flex-col">
            <h2
              className={`hidden px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-texto-secundario ${
                colapsada ? 'sr-only' : 'lg:block'
              }`}
            >
              {grupo.titulo}
            </h2>
            {grupo.enlaces
              // Colapsada, solo lo que tiene ícono: las subsecciones de Administración se abren desde Usuarios.
              .filter((enlace) => !colapsada || enlace.icono)
              .map((enlace) => (
                <NavLink
                  key={enlace.ruta}
                  to={enlace.ruta}
                  end={enlace.exacta}
                  title={colapsada ? enlace.texto : undefined}
                  aria-label={colapsada ? enlace.texto : undefined}
                  className={({ isActive }) =>
                    `${ENLACE_LATERAL} ${colapsada ? 'lg:justify-center lg:px-0' : ''} ${
                      isActive
                        ? 'bg-acento-suave font-semibold text-sobre-acento-suave'
                        : 'text-texto-secundario hover:bg-superficie-alterna hover:text-texto'
                    }`
                  }
                >
                  {enlace.icono ?? <span aria-hidden="true" className="inline-block h-4 w-4" />}
                  <span className={colapsada ? 'lg:sr-only' : ''}>{enlace.texto}</span>
                </NavLink>
              ))}
          </div>
        ))}
      </div>
    </nav>
  );
}
