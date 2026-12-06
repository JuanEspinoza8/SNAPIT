import { useState } from 'react';
import { Link } from 'react-router-dom';
import { iniciales } from '../../compartido/componentes/AvatarIniciales.js';
import { NumeroAnimado } from '../../compartido/componentes/NumeroAnimado.js';
import { useRango } from '../../compartido/rango/Rango.js';
import { useSesion } from '../../compartido/sesion/sesionContexto.js';
import { esVecino, type Rol } from '../../compartido/sesion/usuario.js';
import { ListaMisReportes } from '../misReportes/ListaMisReportes.js';
import { useMisReportes } from '../misReportes/useMisReportes.js';
import { EditarPerfil } from './EditarPerfil.js';

const ROLES: Record<Rol, string> = {
  VECINO: 'Vecino',
  OPERADOR: 'Operador',
  ADMINISTRADOR: 'Administrador',
};

const mesYAnio = new Intl.DateTimeFormat('es-AR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Argentina/Buenos_Aires',
});

const BOTON =
  'rounded-lg bg-superficie-alterna px-4 py-2 text-center text-sm font-semibold text-texto ring-1 ring-borde ' +
  'transition-colors hover:bg-fila-resaltada';

/**
 * El perfil de quien inició sesión, como un perfil de Instagram: el avatar con la cantidad de reportes al lado, el
 * nombre y los datos debajo, los botones «Editar perfil» y «Reportar», y sus reportes en una grilla de fotos
 * cuadradas. Solo el propio: en el feed los autores se muestran como «Vecino N», sin nada que los identifique.
 */
export function PaginaPerfil() {
  const { usuario } = useSesion();
  const [editando, setEditando] = useState(false);
  // La ruta está protegida: sin sesión no se llega acá.
  if (!usuario) return null;
  const vecino = esVecino(usuario);

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div className="entra flex items-center gap-6 sm:gap-12">
        {/* La foto del perfil: las iniciales en un círculo, con el aro amarillo de la marca. */}
        <span
          aria-hidden="true"
          className="inline-flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-primario text-3xl font-semibold text-sobre-primario ring-4 ring-acento ring-offset-4 ring-offset-superficie sm:h-32 sm:w-32 sm:text-4xl"
        >
          {iniciales(usuario.nombre)}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="break-words text-xl font-semibold text-texto sm:text-2xl">{usuario.nombre}</h1>
          {vecino ? (
            <CantidadReportes />
          ) : (
            <p className="text-sm text-texto-secundario">
              Desde tu rol gestionás los reportes de tu organismo.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-0.5 text-sm">
        <p className="break-all text-texto-secundario">{`${usuario.email} · ${ROLES[usuario.rol]}`}</p>
        {usuario.creadoEn && (
          <p className="text-texto-secundario">
            Miembro desde <span className="text-texto">{mesYAnio.format(new Date(usuario.creadoEn))}</span>
          </p>
        )}
      </div>

      <div className={`grid gap-2 ${vecino ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <button type="button" onClick={() => setEditando(true)} className={BOTON}>
          Editar perfil
        </button>
        {vecino && (
          <Link to="/reportar" className={BOTON}>
            Reportar un problema
          </Link>
        )}
      </div>

      {vecino && <MiRango />}

      {vecino && <SeccionMisReportes />}

      {editando && <EditarPerfil usuario={usuario} alCerrar={() => setEditando(false)} />}
    </section>
  );
}

/** «12 reportes», como los números de un perfil: el número arriba, en negrita, y qué cuenta debajo. */
function CantidadReportes() {
  const { data } = useMisReportes();
  if (data === undefined) return null;
  return (
    <dl className="flex gap-8">
      <div className="flex flex-col">
        <dd className="order-1 text-xl font-semibold tabular-nums text-texto">
          <NumeroAnimado valor={data.length} />
        </dd>
        <dt className="order-2 text-sm text-texto-secundario">
          {data.length === 1 ? 'reporte' : 'reportes'}
        </dt>
      </div>
    </dl>
  );
}

/** «Mis reportes» (F02): una pestaña con el ícono de grilla, como en Instagram, y las fotos debajo. */
function SeccionMisReportes() {
  return (
    <section aria-labelledby="titulo-reportes" className="flex flex-col">
      <div className="flex justify-center border-t border-borde">
        <h2
          id="titulo-reportes"
          className="-mt-px flex items-center gap-2 border-t-2 border-texto px-2 py-3 text-xs font-semibold uppercase tracking-widest text-texto"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            className="h-4 w-4"
          >
            <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
            <path d="M3.5 9.5h17M3.5 14.5h17M9.5 3.5v17M14.5 3.5v17" />
          </svg>
          <span className="sr-only">Mis reportes</span>
          <span aria-hidden="true">Reportes</span>
        </h2>
      </div>
      <ListaMisReportes />
    </section>
  );
}

/** El rango del vecino: hasta qué distancia ve lo que pasa en el mapa y el feed, con el botón para cambiarlo. */
function MiRango() {
  const { rango, configurar } = useRango();
  return (
    <div className="tarjeta flex items-center justify-between gap-3 p-4 text-sm">
      <p className="text-texto-secundario">
        Tu rango:{' '}
        <span className="font-semibold text-texto">
          {rango
            ? `${Math.round(rango.radioMetros / 1000)} km a tu alrededor`
            : 'sin configurar (ves toda la ciudad)'}
        </span>
      </p>
      <button type="button" onClick={configurar} className="font-semibold text-primario hover:underline">
        {rango ? 'Cambiar' : 'Configurar'}
      </button>
    </div>
  );
}
