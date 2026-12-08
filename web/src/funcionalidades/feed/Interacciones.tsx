import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { useFocoConfirmacion } from '../../compartido/componentes/useFocoConfirmacion.js';
import { haceCuanto } from '../../compartido/formato/fechas.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { useSesion } from '../../compartido/sesion/sesionContexto.js';
import type { EstadoIngreso } from '../../compartido/sesion/usuario.js';
import { esVecino } from '../../compartido/sesion/usuario.js';
import { useAccionesSociales, useComentarios, useMeGusta, type Comentable } from './consultas.js';
import { Avatar, NombreAutor } from './piezas.js';
import type { Comentario, ReportePublico } from './tipos.js';

const MAXIMO_COMENTARIO = 1000;

/**
 * Quién puede hacer qué: el vecino da me gusta, comenta y confirma que el problema sigue; el operador y el
 * administrador moderan.
 */
export function usePermisos() {
  const { usuario } = useSesion();
  return {
    conSesion: usuario !== null,
    vecino: usuario !== null && esVecino(usuario),
    modera: usuario !== null && !esVecino(usuario),
  };
}

/** Sin sesión, el me gusta, la caja de comentarios y «Sigue estando» llevan al ingreso; al ingresar se vuelve acá. */
export function useIrAlIngreso() {
  const navegar = useNavigate();
  const { pathname, search } = useLocation();
  const estado: EstadoIngreso = { desde: `${pathname}${search}` };
  return { irAlIngreso: () => void navegar('/ingreso', { state: estado }), estado };
}

/**
 * El corazón con el contador. Lo usa el vecino; el operador y el administrador solo ven el número. Si el servidor
 * lo rechaza, el contador queda como estaba y se dice por qué.
 */
/** Con [cerrado] (lo que ya pasó) solo muestra cuántos me gusta tiene. */
export function BotonMeGusta({ reporte, cerrado = false }: { reporte: ReportePublico; cerrado?: boolean }) {
  const { conSesion, vecino } = usePermisos();
  const { irAlIngreso } = useIrAlIngreso();
  const meGusta = useMeGusta(reporte.id);
  // Optimista: el corazón cambia al tocarlo, sin esperar al servidor. Si falla, vuelve a lo que era.
  const [local, setLocal] = useState<boolean | null>(null);
  // Cada «me gusta» nuevo dispara la animación otra vez (la clave reinicia el elemento).
  const [latidos, setLatidos] = useState(0);
  const servidor = reporte.yaMeGusta ?? false;
  const dado = local ?? servidor;
  const cantidad = reporte.cantidadMeGusta + (local === null || local === servidor ? 0 : local ? 1 : -1);
  const texto = cantidad === 1 ? '1 me gusta' : `${cantidad} me gusta`;

  if ((conSesion && !vecino) || cerrado) {
    return (
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-texto-secundario">
        <span aria-hidden="true">♡</span> {texto}
      </span>
    );
  }

  function tocar() {
    if (!conSesion) {
      irAlIngreso();
      return;
    }
    const dar = !dado;
    setLocal(dar);
    if (dar) setLatidos((n) => n + 1);
    meGusta.mutate(dar, { onSettled: () => setLocal(null) });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={dado}
        aria-label={dado ? `Quitar me gusta (${texto})` : `Me gusta (${texto})`}
        onClick={tocar}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold hover:bg-superficie ${
          dado ? 'text-peligro' : 'text-texto-secundario'
        }`}
      >
        <span aria-hidden="true" className="relative inline-flex h-6 w-6 items-center justify-center">
          <span key={latidos} className={`text-lg leading-none ${latidos > 0 && dado ? 'corazon-late' : ''}`}>
            {dado ? '♥' : '♡'}
          </span>
          {/* Un anillo y unas chispas que salen del corazón, solo al dar el me gusta. */}
          {latidos > 0 && dado && (
            <span key={`estallido-${latidos}`} className="corazon-estallido">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span
                  key={i}
                  className="corazon-chispa"
                  style={{ '--giro': `${i * 60}deg` } as CSSProperties}
                />
              ))}
            </span>
          )}
        </span>
        <span key={`n-${cantidad}`} className="corazon-numero tabular-nums">
          {cantidad}
        </span>
      </button>
      {meGusta.isError && (
        <span role="alert" className="text-sm text-peligro">
          {aErrorApi(meGusta.error).mensaje}
        </span>
      )}
    </span>
  );
}

/**
 * Los comentarios de una publicación (la foto de un vecino) o de la ficha de un problema, del más viejo al más
 * nuevo (en una publicación, el de SnapIt queda primero), con la caja para comentar. Cada uno puede editar o
 * eliminar los suyos; el operador y el administrador eliminan cualquiera.
 */
export function SeccionComentarios({
  sobre,
  cerrado = false,
  enColumna,
}: {
  sobre: Comentable;
  cerrado?: boolean;
  /**
   * Al lado de la foto, como en una red social: arriba [antes] (la descripción) y los comentarios, que se desplazan
   * dentro de la columna; abajo, fijos, las [acciones] (el me gusta) y la caja para comentar.
   */
  enColumna?: { antes?: ReactNode; acciones?: ReactNode };
}) {
  const comentarios = useComentarios(sobre);
  const { conSesion, vecino } = usePermisos();
  const { estado } = useIrAlIngreso();
  const lista = comentarios.data;
  const titulo = lista ? `Comentarios (${lista.length})` : 'Comentarios';

  const contenido = (
    <>
      {comentarios.isPending && (
        <p role="status" className="text-sm text-texto-secundario">
          Cargando los comentarios…
        </p>
      )}
      {comentarios.isError && (
        <AvisoError error={aErrorApi(comentarios.error)} alReintentar={() => void comentarios.refetch()} />
      )}
      {lista?.length === 0 && <p className="text-sm text-texto-secundario">Todavía no hay comentarios.</p>}
      {lista && lista.length > 0 && (
        <ul className="flex flex-col gap-4">
          {lista.map((comentario) => (
            <FilaComentario key={comentario.id} comentario={comentario} sobre={sobre} />
          ))}
        </ul>
      )}
    </>
  );
  const paraComentar = (
    <>
      {cerrado && <p className="text-sm text-texto-secundario">Ya pasó: no se puede comentar.</p>}
      {vecino && !cerrado && <CajaComentario sobre={sobre} compacta={enColumna !== undefined} />}
      {!conSesion && !cerrado && (
        <p className="text-sm text-texto-secundario">
          <Link to="/ingreso" state={estado} className="font-semibold text-primario hover:underline">
            Ingresá
          </Link>{' '}
          para comentar.
        </p>
      )}
    </>
  );

  if (enColumna) {
    return (
      <section aria-label="Comentarios" className="flex min-h-0 flex-1 flex-col">
        <div className="scroll-fino flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          {enColumna.antes}
          <h2 className="text-sm font-semibold text-texto-secundario">{titulo}</h2>
          {contenido}
        </div>
        <div className="flex flex-col gap-3 border-t border-borde p-4">
          {enColumna.acciones}
          {paraComentar}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Comentarios" className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">{titulo}</h2>
      {contenido}
      {paraComentar}
    </section>
  );
}

function CajaComentario({ sobre, compacta = false }: { sobre: Comentable; compacta?: boolean }) {
  const { comentar } = useAccionesSociales(sobre);
  const id = `comentario-${sobre.tipo}-${sobre.id}`;
  const [texto, setTexto] = useState('');
  const limpio = texto.trim();
  const sePuede = limpio.length > 0 && limpio.length <= MAXIMO_COMENTARIO && !comentar.isPending;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!limpio || limpio.length > MAXIMO_COMENTARIO) return;
    comentar.mutate(limpio, { onSuccess: () => setTexto('') });
  }

  // Al lado de la foto: un renglón que crece con el texto y «Publicar» al costado. El contador aparece recién
  // cerca del máximo.
  if (compacta) {
    const largo = limpio.length;
    return (
      <form onSubmit={enviar} className="flex flex-col gap-1">
        <div className="flex items-end gap-2">
          <label htmlFor={id} className="sr-only">
            Escribí un comentario
          </label>
          <textarea
            id={id}
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            rows={1}
            placeholder="Agregá un comentario…"
            aria-invalid={largo > MAXIMO_COMENTARIO}
            aria-describedby={`${id}-largo`}
            className="max-h-28 min-w-0 flex-1 resize-none bg-transparent py-1 text-sm [field-sizing:content] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!sePuede}
            className="py-1 text-sm font-semibold text-primario hover:opacity-80 disabled:opacity-40"
          >
            {comentar.isPending ? 'Publicando…' : 'Publicar'}
          </button>
        </div>
        <p
          id={`${id}-largo`}
          className={`text-right text-xs ${largo > MAXIMO_COMENTARIO ? 'text-peligro' : 'text-texto-secundario'} ${
            largo > MAXIMO_COMENTARIO * 0.9 ? '' : 'sr-only'
          }`}
        >
          {largo}/{MAXIMO_COMENTARIO}
        </p>
        {comentar.isError && <AvisoError error={aErrorApi(comentar.error)} />}
      </form>
    );
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Escribí un comentario
      </label>
      <TextoComentario id={id} valor={texto} alCambiar={setTexto} />
      {comentar.isError && <AvisoError error={aErrorApi(comentar.error)} />}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!limpio || limpio.length > MAXIMO_COMENTARIO || comentar.isPending}
          className="rounded-md bg-primario px-4 py-2 text-sm font-semibold text-sobre-primario hover:opacity-90 disabled:opacity-50"
        >
          {comentar.isPending ? 'Publicando…' : 'Comentar'}
        </button>
      </div>
    </form>
  );
}

/** El campo del comentario, con el contador de caracteres: pasado el máximo no se puede enviar. */
function TextoComentario({
  id,
  valor,
  alCambiar,
}: {
  id: string;
  valor: string;
  alCambiar: (texto: string) => void;
}) {
  const largo = valor.trim().length;
  const pasado = largo > MAXIMO_COMENTARIO;
  return (
    <>
      <textarea
        id={id}
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        rows={2}
        placeholder="Escribí un comentario"
        aria-invalid={pasado}
        aria-describedby={`${id}-largo`}
        className="w-full resize-y rounded-md border border-borde bg-superficie px-3 py-2 text-sm"
      />
      <p
        id={`${id}-largo`}
        className={`text-right text-xs ${pasado ? 'text-peligro' : 'text-texto-secundario'}`}
      >
        {largo}/{MAXIMO_COMENTARIO}
      </p>
    </>
  );
}

type Modo = 'ver' | 'editar' | 'confirmarEliminar';

function FilaComentario({ comentario, sobre }: { comentario: Comentario; sobre: Comentable }) {
  const { modera } = usePermisos();
  const { editar, eliminar } = useAccionesSociales(sobre);
  const [modo, setModo] = useState<Modo>('ver');
  const { botonAbrir, botonConfirmar } = useFocoConfirmacion(modo === 'confirmarEliminar');
  const [texto, setTexto] = useState(comentario.texto);
  const propio = comentario.esMio ?? false;
  const limpio = texto.trim();
  const boton = 'rounded-md px-2 py-1 text-xs font-semibold hover:bg-superficie';

  function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (!limpio || limpio.length > MAXIMO_COMENTARIO) return;
    editar.mutate({ id: comentario.id, texto: limpio }, { onSuccess: () => setModo('ver') });
  }

  return (
    <li className="flex gap-3">
      <Avatar autor={comentario.autor} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <NombreAutor autor={comentario.autor} />{' '}
          <span className="text-xs text-texto-secundario">
            {haceCuanto(comentario.creadoEn)}
            {comentario.editadoEn && ' · editado'}
          </span>
        </p>

        {modo === 'editar' ? (
          <form onSubmit={guardar} className="mt-1 flex flex-col gap-2">
            <label htmlFor={`editar-${comentario.id}`} className="sr-only">
              Editar el comentario
            </label>
            <TextoComentario id={`editar-${comentario.id}`} valor={texto} alCambiar={setTexto} />
            {editar.isError && <AvisoError error={aErrorApi(editar.error)} />}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setTexto(comentario.texto);
                  setModo('ver');
                }}
                className={`${boton} text-texto-secundario`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!limpio || limpio.length > MAXIMO_COMENTARIO || editar.isPending}
                className="rounded-md bg-primario px-3 py-1 text-xs font-semibold text-sobre-primario disabled:opacity-50"
              >
                Guardar
              </button>
            </div>
          </form>
        ) : (
          <p className="break-words">{comentario.texto}</p>
        )}

        {modo === 'confirmarEliminar' && (
          <div
            role="alertdialog"
            aria-label="Eliminar el comentario"
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            <span className="text-sm">¿Eliminar este comentario?</span>
            <button
              ref={botonConfirmar}
              type="button"
              onClick={() => eliminar.mutate(comentario.id)}
              disabled={eliminar.isPending}
              className="rounded-md bg-peligro px-3 py-1 text-xs font-semibold text-sobre-peligro disabled:opacity-50"
            >
              Sí, eliminar
            </button>
            <button type="button" onClick={() => setModo('ver')} className={`${boton} text-texto-secundario`}>
              No
            </button>
          </div>
        )}
        {eliminar.isError && <AvisoError error={aErrorApi(eliminar.error)} />}

        {modo === 'ver' && (propio || modera) && (
          <div className="mt-1 flex gap-1">
            {propio && (
              <button type="button" onClick={() => setModo('editar')} className={`${boton} text-primario`}>
                Editar
              </button>
            )}
            <button
              ref={botonAbrir}
              type="button"
              onClick={() => setModo('confirmarEliminar')}
              className={`${boton} text-peligro`}
            >
              Eliminar
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * Los comentarios en el feed, como en Instagram: los dos más recientes (el nombre en negrita y el texto, hasta dos
 * renglones), «Ver los N comentarios» si hay más, y una caja de una línea para comentar sin salir del feed. Toda
 * la conversación se lee y se edita en la publicación.
 */
export function ComentariosEnFeed({
  reporteId,
  recientes,
  cantidad,
}: {
  reporteId: number;
  recientes: Comentario[];
  cantidad: number;
}) {
  const { vecino } = usePermisos();
  if (cantidad === 0 && !vecino) return null;
  return (
    // Una franja con otro tono, entre el problema y el estado: un nivel más de la tarjeta, sin recuadro encima.
    <div className="flex flex-col gap-3 border-t border-borde-tarjeta bg-superficie px-4 py-3">
      {cantidad > recientes.length && (
        <Link
          to={`/reporte/${reporteId}`}
          className="self-start text-sm font-semibold text-texto-secundario hover:text-texto hover:underline"
        >
          {`Ver los ${cantidad} comentarios`}
        </Link>
      )}
      {recientes.length > 0 && (
        <ul aria-label="Comentarios recientes" className="flex flex-col gap-3">
          {recientes.map((comentario) => (
            <li key={comentario.id} className="flex items-start gap-3">
              <Avatar autor={comentario.autor} chico />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 break-words text-sm text-texto">
                  <span className="font-semibold">{comentario.autor.nombre}</span> {comentario.texto}
                </p>
                <p className="text-xs text-texto-secundario">
                  {haceCuanto(comentario.creadoEn)}
                  {comentario.editadoEn && ' · editado'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {vecino && <ComentarRapido reporteId={reporteId} />}
    </div>
  );
}

/** La caja de una línea del feed: «Agregá un comentario…» y «Publicar», que aparece al escribir. */
function ComentarRapido({ reporteId }: { reporteId: number }) {
  const { comentar } = useAccionesSociales({ tipo: 'reporte', id: reporteId });
  const [texto, setTexto] = useState('');
  const limpio = texto.trim();
  const id = `comentar-feed-${reporteId}`;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!limpio || limpio.length > MAXIMO_COMENTARIO) return;
    comentar.mutate(limpio, { onSuccess: () => setTexto('') });
  }

  return (
    <form
      onSubmit={enviar}
      className="flex items-center gap-2 rounded-full border border-borde bg-superficie-alterna px-4 py-1.5 focus-within:border-texto-secundario"
    >
      <label htmlFor={id} className="sr-only">
        Agregá un comentario
      </label>
      <input
        id={id}
        value={texto}
        maxLength={MAXIMO_COMENTARIO}
        onChange={(evento) => setTexto(evento.target.value)}
        placeholder="Agregá un comentario…"
        className="min-w-0 flex-1 bg-transparent py-1 text-sm text-texto placeholder:text-texto-secundario focus:outline-none"
      />
      {limpio && (
        <button
          type="submit"
          disabled={comentar.isPending}
          className="text-sm font-semibold text-texto hover:underline disabled:opacity-50"
        >
          {comentar.isPending ? 'Publicando…' : 'Publicar'}
        </button>
      )}
      {comentar.isError && (
        <span role="alert" className="text-sm text-peligro">
          {aErrorApi(comentar.error).mensaje}
        </span>
      )}
    </form>
  );
}
