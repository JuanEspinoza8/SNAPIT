import { useState } from 'react';
import type { ChangeEvent, Dispatch, FormEvent, SetStateAction } from 'react';
import { EncabezadoPagina } from '../../compartido/componentes/EncabezadoPagina.js';
import { IconoPerfil } from '../../compartido/componentes/Iconos.js';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { Campo } from '../../compartido/componentes/Campo.js';
import { CampoSelecto } from '../../compartido/componentes/CampoSelecto.js';
import { Cargando } from '../../compartido/componentes/Cargando.js';
import { Modal } from '../../compartido/componentes/Modal.js';
import { useFocoConfirmacion } from '../../compartido/componentes/useFocoConfirmacion.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { repartirErrores } from '../../compartido/red/erroresPorCampo.js';
import { validarClaveNueva, validarCorreo, validarNombre } from '../cuenta/validaciones.js';
import type { Organismo, RolDeAlta } from './tipos.js';
import { useSesion } from '../../compartido/sesion/sesionContexto.js';
import type { Usuario } from '../../compartido/sesion/usuario.js';
import { EditarUsuario } from './EditarUsuario.js';
import { useAdministracion } from './useAdministracion.js';

type Errores = {
  nombre: string | null;
  email: string | null;
  clave: string | null;
  organismo: string | null;
  area: string | null;
};

const ERRORES_VACIOS: Errores = {
  nombre: null,
  email: null,
  clave: null,
  organismo: null,
  area: null,
};

// Nombre del campo en la API → nombre del campo en el formulario.
const CAMPOS_API: Record<string, keyof Errores> = {
  nombre: 'nombre',
  email: 'email',
  clave: 'clave',
  organismoId: 'organismo',
  areaId: 'area',
};

const TEXTO_ROL: Record<Usuario['rol'], string> = {
  VECINO: 'Vecino',
  OPERADOR: 'Operador',
  ADMINISTRADOR: 'Administrador',
};

export function PaginaAltaOperador() {
  const {
    organismos: consultaOrganismos,
    usuarios: consultaUsuarios,
    crearUsuario,
    modificarUsuario,
    darDeBaja,
  } = useAdministracion();
  const { usuario: yo } = useSesion();
  const [editando, setEditando] = useState<Usuario | null>(null);
  // El usuario cuya baja se está confirmando: dar de baja no se deshace desde acá.
  const [confirmandoBaja, setConfirmandoBaja] = useState<number | null>(null);

  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [rol, setRol] = useState<RolDeAlta>('OPERADOR');
  const [organismoId, setOrganismoId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [errores, setErrores] = useState<Errores>(ERRORES_VACIOS);
  const [aviso, setAviso] = useState(false);

  const todosLosOrganismos: Organismo[] = consultaOrganismos.data?.organismos ?? [];
  const organismoElegido = todosLosOrganismos.find((o) => o.id === Number(organismoId)) ?? null;
  const areas = organismoElegido?.areas ?? [];

  function marcar(campo: keyof Errores, error: string | null) {
    setErrores((previos) => ({ ...previos, [campo]: error }));
  }

  // Al empezar a cargar otro usuario, el aviso del alta anterior ya no corresponde.
  function empezarEdicion() {
    if (crearUsuario.isSuccess) crearUsuario.reset();
  }

  // Cada campo limpia su error al editar, sin tocar el resto de lo cargado.
  function alCambiar(campo: keyof Errores, fijar: Dispatch<SetStateAction<string>>) {
    return (evento: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      fijar(evento.target.value);
      marcar(campo, null);
      empezarEdicion();
    };
  }

  const rolCreado = crearUsuario.data?.usuario.rol;

  return (
    <section className="space-y-8">
      <EncabezadoPagina
        icono={<IconoPerfil className="h-6 w-6" />}
        titulo="Usuarios"
        descripcion="Creá la cuenta de un operador o administrador con una clave inicial, y editá o da de baja a los usuarios desde la lista."
      />

      {rolCreado && (
        <div
          role="status"
          className="rounded-md border border-primario bg-superficie-alterna p-3 text-sm text-primario"
        >
          {rolCreado === 'ADMINISTRADOR' ? 'Administrador dado de alta' : 'Operador dado de alta'}. Ya puede
          ingresar con la clave inicial.
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <form onSubmit={(evento) => enviar(evento)} className="tarjeta space-y-4 p-4" noValidate>
          <Campo
            id="nombre"
            etiqueta="Nombre"
            autoComplete="off"
            placeholder="Nombre del operador"
            value={nombre}
            onChange={alCambiar('nombre', setNombre)}
            onBlur={() => {
              if (nombre) marcar('nombre', validarNombre(nombre));
            }}
            error={errores.nombre}
          />
          <Campo
            id="email"
            etiqueta="Correo"
            type="email"
            autoComplete="off"
            placeholder="operador@ejemplo.com"
            value={email}
            onChange={alCambiar('email', setEmail)}
            onBlur={() => {
              if (email) marcar('email', validarCorreo(email));
            }}
            error={errores.email}
          />
          <Campo
            id="clave"
            etiqueta="Clave inicial"
            type="password"
            autoComplete="new-password"
            value={clave}
            onChange={alCambiar('clave', setClave)}
            onBlur={() => {
              if (clave) marcar('clave', validarClaveNueva(clave));
            }}
            error={errores.clave}
          />
          <CampoSelecto
            id="rol"
            etiqueta="Rol"
            value={rol}
            onChange={(evento) => {
              const elegido = evento.target.value as RolDeAlta;
              setRol(elegido);
              marcar('area', null);
              empezarEdicion();
              if (elegido === 'ADMINISTRADOR') setAreaId('');
            }}
          >
            <option value="OPERADOR">Operador</option>
            <option value="ADMINISTRADOR">Administrador</option>
          </CampoSelecto>
          <CampoSelecto
            id="organismo"
            etiqueta={rol === 'OPERADOR' ? 'Organismo' : 'Organismo (opcional)'}
            value={organismoId}
            onChange={(evento) => {
              setOrganismoId(evento.target.value);
              // Las áreas son de cada organismo: la elegida antes ya no corresponde.
              setAreaId('');
              setErrores((previos) => ({ ...previos, organismo: null, area: null }));
              empezarEdicion();
            }}
            error={errores.organismo}
            disabled={consultaOrganismos.isPending}
          >
            {consultaOrganismos.isPending ? (
              <option value="">Cargando organismos…</option>
            ) : (
              <>
                <option value="">{rol === 'OPERADOR' ? 'Elegí un organismo' : 'Sin organismo'}</option>
                {todosLosOrganismos.map((organismo) => (
                  <option key={organismo.id} value={organismo.id}>
                    {organismo.nombre}
                  </option>
                ))}
              </>
            )}
          </CampoSelecto>

          {rol === 'OPERADOR' && (
            <CampoSelecto
              id="area"
              etiqueta="Área (opcional)"
              value={areaId}
              onChange={alCambiar('area', setAreaId)}
              error={errores.area}
              disabled={!organismoElegido}
            >
              {!organismoElegido ? (
                <option value="">Primero elegí un organismo</option>
              ) : (
                <>
                  <option value="">Sin área: ve todo el organismo</option>
                  {areas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.nombre}
                    </option>
                  ))}
                </>
              )}
            </CampoSelecto>
          )}

          {consultaOrganismos.isError && (
            <AvisoError
              error={aErrorApi(consultaOrganismos.error)}
              alReintentar={() => void consultaOrganismos.refetch()}
              reintentando={consultaOrganismos.isFetching}
            />
          )}

          {crearUsuario.isError && aviso && <AvisoError error={aErrorApi(crearUsuario.error)} />}

          <button
            type="submit"
            disabled={crearUsuario.isPending}
            className="w-full rounded-md bg-primario px-4 py-2 text-sm font-semibold text-sobre-primario hover:opacity-90 disabled:opacity-50"
          >
            {crearUsuario.isPending ? 'Dando de alta…' : 'Dar de alta'}
          </button>
        </form>

        <div className="space-y-3">
          <h2 className="text-xl font-semibold text-texto">Todos los usuarios</h2>
          {consultaUsuarios.isError && (
            <AvisoError
              error={aErrorApi(consultaUsuarios.error)}
              alReintentar={() => void consultaUsuarios.refetch()}
              reintentando={consultaUsuarios.isFetching}
            />
          )}
          {consultaUsuarios.isPending && <Cargando filas={4} />}
          {consultaUsuarios.data && (
            <ul className="lista-filas">
              {consultaUsuarios.data.usuarios.map((usuario) => (
                <li key={usuario.id} className="flex flex-col gap-2 p-3 text-sm">
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-texto">{usuario.nombre}</p>
                      <p className="truncate text-texto-secundario">{usuario.email}</p>
                    </div>
                    <div className="shrink-0 text-right text-texto-secundario">
                      <p>{TEXTO_ROL[usuario.rol]}</p>
                      <p className="text-xs">
                        {textoOrganismo(usuario, consultaOrganismos.data?.organismos)}
                      </p>
                    </div>
                  </div>
                  <AccionesUsuario
                    usuario={usuario}
                    confirmando={confirmandoBaja === usuario.id}
                    // Nadie se da de baja a sí mismo desde acá.
                    puedeDarDeBaja={usuario.id !== yo?.id}
                    dandoDeBaja={darDeBaja.isPending}
                    alEditar={() => {
                      modificarUsuario.reset();
                      setEditando(usuario);
                    }}
                    alPedirBaja={() => {
                      darDeBaja.reset();
                      setConfirmandoBaja(usuario.id);
                    }}
                    alCancelar={() => setConfirmandoBaja(null)}
                    alConfirmar={() =>
                      darDeBaja.mutate(usuario.id, { onSuccess: () => setConfirmandoBaja(null) })
                    }
                  />
                  {confirmandoBaja === usuario.id && darDeBaja.isError && (
                    <AvisoError error={aErrorApi(darDeBaja.error)} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editando && (
        <Modal titulo={`Editar a ${editando.nombre}`} ancho="max-w-lg" alCerrar={() => setEditando(null)}>
          <EditarUsuario
            usuario={editando}
            organismos={todosLosOrganismos}
            modificar={modificarUsuario}
            alTerminar={() => setEditando(null)}
          />
        </Modal>
      )}
    </section>
  );

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const organismo = Number(organismoId) || null;
    const area = Number(areaId) || null;
    const validados: Errores = {
      nombre: validarNombre(nombre),
      email: validarCorreo(email),
      clave: validarClaveNueva(clave),
      organismo: rol === 'OPERADOR' && organismo === null ? 'Es obligatorio' : null,
      area: null,
    };
    setErrores(validados);
    setAviso(false);
    if (validados.nombre || validados.email || validados.clave || validados.organismo || validados.area) {
      return;
    }

    const base = { email: email.trim(), clave, nombre: nombre.trim() };
    crearUsuario.mutate(
      rol === 'OPERADOR'
        ? { ...base, rol, organismoId: organismo as number, areaId: area }
        : { ...base, rol, organismoId: organismo, areaId: null },
      {
        onSuccess: () => {
          setNombre('');
          setEmail('');
          setClave('');
          setAreaId('');
          setErrores(ERRORES_VACIOS);
        },
        onError: (error) => {
          const { porCampo, sinCampo } = repartirErrores(aErrorApi(error), CAMPOS_API);
          setErrores({ ...ERRORES_VACIOS, ...porCampo });
          setAviso(sinCampo);
        },
      },
    );
  }
}

/** Editar y dar de baja a un usuario de la lista. La baja se confirma ahí mismo, porque no se deshace desde acá. */
function AccionesUsuario({
  usuario,
  confirmando,
  puedeDarDeBaja,
  dandoDeBaja,
  alEditar,
  alPedirBaja,
  alCancelar,
  alConfirmar,
}: {
  usuario: Usuario;
  confirmando: boolean;
  puedeDarDeBaja: boolean;
  dandoDeBaja: boolean;
  alEditar: () => void;
  alPedirBaja: () => void;
  alCancelar: () => void;
  alConfirmar: () => void;
}) {
  const { botonAbrir, botonConfirmar } = useFocoConfirmacion(confirmando);

  if (confirmando) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-peligro">¿Dar de baja a {usuario.nombre}? No va a poder ingresar.</p>
        <button
          type="button"
          onClick={alCancelar}
          className="rounded-md border border-borde px-3 py-1 font-semibold text-texto hover:bg-superficie-alterna"
        >
          Cancelar
        </button>
        <button
          ref={botonConfirmar}
          type="button"
          disabled={dandoDeBaja}
          onClick={alConfirmar}
          className="rounded-md bg-peligro px-3 py-1 font-semibold text-sobre-peligro hover:opacity-90 disabled:opacity-50"
        >
          {dandoDeBaja ? 'Dando de baja…' : 'Sí, dar de baja'}
        </button>
      </div>
    );
  }
  return (
    <div className="flex justify-end gap-3">
      <button
        type="button"
        onClick={alEditar}
        className="font-semibold text-primario hover:opacity-80"
        aria-label={`Editar a ${usuario.nombre}`}
      >
        Editar
      </button>
      {puedeDarDeBaja && (
        <button
          ref={botonAbrir}
          type="button"
          onClick={alPedirBaja}
          className="font-semibold text-peligro hover:opacity-80"
          aria-label={`Dar de baja a ${usuario.nombre}`}
        >
          Dar de baja
        </button>
      )}
    </div>
  );
}

// La lista de organismos trae solo los activos: si el del usuario no está,
// es porque se desactivó después de darlo de alta.
function textoOrganismo(usuario: Usuario, organismos: Organismo[] | undefined): string {
  if (usuario.organismoId === null) return 'Sin organismo';
  if (!organismos) return '';
  const organismo = organismos.find((o) => o.id === usuario.organismoId);
  if (!organismo) return 'Organismo inactivo';
  if (usuario.areaId === null) return organismo.nombre;
  const area = organismo.areas.find((a) => a.id === usuario.areaId);
  return `${organismo.nombre} · ${area?.nombre ?? 'área inactiva'}`;
}
