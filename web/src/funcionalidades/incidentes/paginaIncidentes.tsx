import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EncabezadoPagina } from '../../compartido/componentes/EncabezadoPagina.js';
import { IconoIncidentes } from '../../compartido/componentes/Iconos.js';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { Cargando } from '../../compartido/componentes/Cargando.js';
import { FotoConSesion } from '../../compartido/componentes/FotoConSesion.js';
import { Modal } from '../../compartido/componentes/Modal.js';
import { formatearFecha } from '../../compartido/formato/fechas.js';
import { ESTADOS_VERIFICACION } from '../../compartido/formato/verificacion.js';
import { useCliente } from '../../compartido/red/clienteContexto.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { crearRepositorioIncidentes } from '../../compartido/red/repositorioIncidentes.js';
import { crearRepositorioReportes } from '../../compartido/red/repositorioReportes.js';
import { ESTADOS_INCIDENTE } from '../bandeja/EtiquetaEstadoIncidente.js';
import type { EstadoIncidente } from '../bandeja/tipos.js';
import { severidadEnTexto, type ReporteDelOrganismo } from '../revision/tipos.js';

/** Un incidente armado con sus reportes, a partir de GET /api/reportes. */
interface Incidente {
  id: number;
  estado: string;
  principalId: number | null;
  categoria: string;
  direccion: string | null;
  lat: number;
  lon: number;
  /** Cuándo caducó o venció (F12): ya no se puede unir, ni como duplicado ni como principal. */
  caducadoEn: string | null;
  reportes: ReporteDelOrganismo[];
}

const ABIERTOS = new Set(['REGISTRADO', 'VERIFICADO', 'DERIVADO', 'EN_EJECUCION']);

/** Si se puede unir: abierto y vigente, como lo pide el servidor (409 `INCIDENTE_CERRADO`). */
const sePuedeUnir = (incidente: Incidente) => ABIERTOS.has(incidente.estado) && !incidente.caducadoEn;

function agruparPorIncidente(reportes: ReporteDelOrganismo[]) {
  const porId = new Map<number, Incidente>();
  // Del más viejo al más nuevo: el primer reporte da la categoría y el punto del incidente.
  for (const reporte of [...reportes].sort((a, b) => a.registradoEn.localeCompare(b.registradoEn))) {
    if (!reporte.incidente) continue;
    // El servidor pone cada reporte en el principal; propioId dice de qué incidente vino si se unió a otro.
    const propio = reporte.incidente.propioId ?? reporte.incidente.id;
    const actual = porId.get(propio);
    if (actual) {
      actual.reportes.push(reporte);
      continue;
    }
    porId.set(propio, {
      id: propio,
      estado: reporte.incidente.estado,
      principalId: propio === reporte.incidente.id ? null : reporte.incidente.id,
      categoria: reporte.categoria.nombre,
      direccion: reporte.direccion,
      lat: reporte.lat,
      lon: reporte.lon,
      caducadoEn: reporte.incidente.caducadoEn ?? null,
      reportes: [reporte],
    });
  }
  return [...porId.values()].sort((a, b) => b.id - a.id);
}

/** Distancia aproximada en metros (haversine), para ordenar los candidatos a principal. */
function metros(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

const distanciaEnTexto = (m: number) =>
  m < 1000
    ? `${Math.round(m)} m`
    : `${(m / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

/**
 * Se ofrece separar si al incidente le queda otro reporte: cuentan solo los propios no desestimados, sin los de
 * los unidos, igual que el 409 `UNICO_REPORTE` del servidor (D6).
 */
const sePuedeSeparar = (propios: ReporteDelOrganismo[]) =>
  propios.filter((reporte) => reporte.estadoVerificacion !== 'DESESTIMADO').length > 1;

type Accion =
  | { tipo: 'separar'; reporte: ReporteDelOrganismo; incidente: Incidente }
  | { tipo: 'unir'; incidente: Incidente }
  | null;

/** F05: el operador corrige la agrupación automática separando reportes y uniendo incidentes. */
export function PaginaIncidentes() {
  const cliente = useCliente();
  const consulta = useQueryClient();
  const reportes = useMemo(() => crearRepositorioReportes(cliente), [cliente]);
  const incidentes = useMemo(() => crearRepositorioIncidentes(cliente), [cliente]);
  const [accion, setAccion] = useState<Accion>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const todos = useQuery({
    queryKey: ['reportesDelOrganismo'],
    queryFn: () => reportes.delOrganismo().catch((error: unknown) => Promise.reject(aErrorApi(error))),
  });

  const listo = (texto: string) => {
    setAccion(null);
    setAviso(texto);
    void consulta.invalidateQueries({ queryKey: ['reportesDelOrganismo'] });
    void consulta.invalidateQueries({ queryKey: ['reportesPendientes'] });
    void consulta.invalidateQueries({ queryKey: ['incidentes'] });
  };

  const separar = useMutation({
    mutationFn: ({ reporteId, comentario }: { reporteId: number; comentario: string }) =>
      incidentes.separarReporte(reporteId, comentario),
    onSuccess: (r) =>
      listo(
        `El reporte #${r.reporteId} quedó solo en el incidente nuevo #${r.incidenteNuevo.id}. ` +
          `El #${r.incidenteOriginal.id} quedó con ${r.incidenteOriginal.cantidadReportes} reporte(s).`,
      ),
  });
  const unir = useMutation({
    mutationFn: ({ id, principalId, comentario }: { id: number; principalId: number; comentario: string }) =>
      incidentes.unir(id, principalId, comentario),
    onSuccess: (r) =>
      listo(
        `El incidente #${r.id} quedó unido al #${r.principal.id}, que ahora suma ` +
          `${r.principal.cantidadReportes} reportes (severidad ${r.principal.severidad.toLowerCase()}).`,
      ),
  });
  const deshacer = useMutation({
    mutationFn: (id: number) => incidentes.deshacerUnion(id),
    onSuccess: (r) => listo(`Se deshizo la unión: el #${r.id} volvió a ser un incidente aparte.`),
  });

  const lista = useMemo(() => agruparPorIncidente(todos.data ?? []), [todos.data]);
  const principales = lista.filter((incidente) => incidente.principalId === null);
  const unidosA = (id: number) => lista.filter((incidente) => incidente.principalId === id);

  if (todos.isPending) return <Cargando />;
  if (todos.isError) {
    return (
      <AvisoError
        error={aErrorApi(todos.error)}
        alReintentar={() => void todos.refetch()}
        reintentando={todos.isFetching}
      />
    );
  }

  return (
    <section className="space-y-6">
      <EncabezadoPagina
        icono={<IconoIncidentes className="h-6 w-6" />}
        titulo="Incidentes"
        descripcion="El sistema agrupa solo los reportes del mismo problema. Si se equivocó, separá un reporte o uní dos incidentes que son el mismo."
      />

      {aviso && (
        <p
          role="status"
          className="rounded-md border border-primario bg-superficie-alterna px-3 py-2 text-sm text-primario"
        >
          {aviso}
        </p>
      )}
      {deshacer.isError && <AvisoError error={aErrorApi(deshacer.error)} />}

      {principales.length === 0 && <p className="text-texto-secundario">Todavía no hay incidentes.</p>}

      <ul className="lista-filas gap-2">
        {principales.map((incidente) => {
          const unidos = unidosA(incidente.id);
          const reportesTotales =
            incidente.reportes.length + unidos.reduce((n, u) => n + u.reportes.length, 0);
          return (
            <li key={incidente.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-texto">
                    #{incidente.id} · {incidente.categoria}
                  </p>
                  <p className="text-sm text-texto-secundario">
                    {incidente.direccion ?? 'Sin dirección todavía'} · {estadoEnTexto(incidente.estado)} ·{' '}
                    {incidente.caducadoEn && `caducó el ${formatearFecha(incidente.caducadoEn)} · `}
                    <span className="font-semibold">{reportesTotales}</span> reporte(s)
                    {unidos.length > 0 && ' contando los unidos'}
                  </p>
                </div>
                {sePuedeUnir(incidente) && unidos.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      unir.reset();
                      setAccion({ tipo: 'unir', incidente });
                    }}
                    className="rounded-md border border-borde px-3 py-2 text-sm font-semibold text-primario hover:bg-superficie-alterna"
                  >
                    Unir a otro…
                  </button>
                )}
              </div>

              <ListaReportes
                reportes={incidente.reportes}
                puedeSeparar={sePuedeSeparar(incidente.reportes)}
                alSeparar={(reporte) => {
                  separar.reset();
                  setAccion({ tipo: 'separar', reporte, incidente });
                }}
              />

              {/* Los unidos van debajo, separados por una línea: sin otra tarjeta dentro de la del incidente. */}
              {unidos.map((unido) => (
                <div key={unido.id} className="mt-3 border-t border-borde pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-texto">
                      Unido a este: <span className="font-semibold">#{unido.id}</span> · {unido.categoria} ·{' '}
                      {unido.reportes.length} reporte(s)
                    </p>
                    <button
                      type="button"
                      disabled={deshacer.isPending}
                      onClick={() => deshacer.mutate(unido.id)}
                      className="rounded-md border border-borde px-3 py-1 text-sm text-peligro hover:bg-superficie-alterna disabled:opacity-50"
                    >
                      Deshacer unión
                    </button>
                  </div>
                  <ListaReportes reportes={unido.reportes} puedeSeparar={false} alSeparar={() => {}} />
                </div>
              ))}
            </li>
          );
        })}
      </ul>

      {accion?.tipo === 'separar' && (
        <Modal
          titulo={`Separar el reporte #${accion.reporte.id}`}
          ancho="max-w-md"
          alCerrar={() => setAccion(null)}
        >
          <FormularioComentario
            explicacion={`Sale del incidente #${accion.incidente.id} y queda solo en un incidente nuevo, con su categoría y su ubicación.`}
            textoBoton="Separar"
            enviando={separar.isPending}
            error={separar.isError ? separar.error : null}
            alEnviar={(comentario) => separar.mutate({ reporteId: accion.reporte.id, comentario })}
          />
        </Modal>
      )}

      {accion?.tipo === 'unir' && (
        <Modal
          titulo={`Unir el incidente #${accion.incidente.id}`}
          ancho="max-w-3xl"
          alCerrar={() => setAccion(null)}
        >
          <FormularioUnir
            incidente={accion.incidente}
            candidatos={principales.filter((i) => i.id !== accion.incidente.id && sePuedeUnir(i))}
            tieneUnidos={(id) => unidosA(id).length > 0}
            reportesDe={(incidente) =>
              incidente.reportes.length + unidosA(incidente.id).reduce((n, u) => n + u.reportes.length, 0)
            }
            enviando={unir.isPending}
            error={unir.isError ? unir.error : null}
            alEnviar={(duplicadoId, principalId, comentario) =>
              unir.mutate({ id: duplicadoId, principalId, comentario })
            }
          />
        </Modal>
      )}
    </section>
  );
}

function ListaReportes({
  reportes,
  puedeSeparar,
  alSeparar,
}: {
  reportes: ReporteDelOrganismo[];
  puedeSeparar: boolean;
  alSeparar: (reporte: ReporteDelOrganismo) => void;
}) {
  return (
    <ul className="mt-3 grid gap-x-4 sm:grid-cols-2">
      {reportes.map((reporte) => (
        <li key={reporte.id} className="flex gap-3 border-t border-borde py-2">
          {reporte.fotos[0] ? (
            <FotoConSesion
              fotoId={reporte.fotos[0].id}
              className="h-16 w-20 shrink-0 rounded-md object-cover"
              siFalla={<div className="h-16 w-20 shrink-0 rounded-md bg-superficie-alterna" />}
            />
          ) : (
            <div className="h-16 w-20 shrink-0 rounded-md bg-superficie-alterna" />
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold text-texto">
              Reporte #{reporte.id} · {severidadEnTexto[reporte.severidadDeclarada]}
            </p>
            <p className="truncate text-texto-secundario">
              {reporte.descripcion ?? reporte.categoria.nombre}
            </p>
            <p className="text-xs text-texto-secundario">
              {new Date(reporte.registradoEn).toLocaleString('es-AR')} ·{' '}
              {ESTADOS_VERIFICACION[reporte.estadoVerificacion]}
            </p>
          </div>
          {puedeSeparar && reporte.estadoVerificacion !== 'DESESTIMADO' && (
            <button
              type="button"
              onClick={() => alSeparar(reporte)}
              className="self-center rounded-md border border-borde px-2 py-1 text-xs font-semibold text-primario hover:bg-superficie-alterna"
            >
              Separar
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function CampoComentario({ valor, alCambiar }: { valor: string; alCambiar: (texto: string) => void }) {
  return (
    <div className="space-y-1">
      <label htmlFor="comentario" className="block text-sm font-semibold text-texto">
        Comentario (opcional)
      </label>
      <textarea
        id="comentario"
        rows={2}
        maxLength={1000}
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        className="w-full rounded-md border border-borde bg-superficie px-3 py-2 text-texto focus:border-primario focus:outline-none"
      />
    </div>
  );
}

function FormularioComentario(props: {
  explicacion: string;
  textoBoton: string;
  enviando: boolean;
  error: unknown;
  alEnviar: (comentario: string) => void;
}) {
  const [comentario, setComentario] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-texto-secundario">{props.explicacion}</p>
      <CampoComentario valor={comentario} alCambiar={setComentario} />
      {props.error != null && <AvisoError error={aErrorApi(props.error)} />}
      <button
        type="button"
        disabled={props.enviando}
        onClick={() => props.alEnviar(comentario)}
        className="w-full rounded-md bg-primario px-4 py-2 text-sm font-semibold text-sobre-primario hover:opacity-90 disabled:opacity-50"
      >
        {props.enviando ? 'Guardando…' : props.textoBoton}
      </button>
    </div>
  );
}

// El principal no cambia de estado al unir: nunca puede quedar detrás del duplicado (D3, decisión del 21/10).
const AVANCE: Record<string, number> = { REGISTRADO: 0, VERIFICADO: 1, DERIVADO: 2, EN_EJECUCION: 3 };

// Los mismos nombres que en la bandeja y el mapa, también para los cerrados.
const estadoEnTexto = (estado: string) => ESTADOS_INCIDENTE[estado as EstadoIncidente]?.etiqueta ?? estado;

/**
 * Por qué `incidente` no puede quedar como principal si se une con `otro`, o null si puede. Un duplicado no
 * puede ir más adelante que el principal ni tener otros unidos (las mismas reglas que el servidor).
 */
function impedimentoComoPrincipal(incidente: Incidente, otro: Incidente, otroTieneUnidos: boolean) {
  if (otroTieneUnidos)
    return `El #${otro.id} tiene otros incidentes unidos: tiene que quedar como principal.`;
  if (AVANCE[otro.estado]! > AVANCE[incidente.estado]!) {
    return `El #${otro.id} está más avanzado (${estadoEnTexto(otro.estado)}): tiene que quedar como principal.`;
  }
  return null;
}

function FormularioUnir(props: {
  incidente: Incidente;
  candidatos: Incidente[];
  tieneUnidos: (id: number) => boolean;
  reportesDe: (incidente: Incidente) => number;
  enviando: boolean;
  error: unknown;
  alEnviar: (duplicadoId: number, principalId: number, comentario: string) => void;
}) {
  // Los más cercanos primero: lo normal es unir dos incidentes del mismo lugar.
  const candidatos = useMemo(
    () =>
      props.candidatos
        .map((candidato) => ({ candidato, distancia: metros(props.incidente, candidato) }))
        .sort((a, b) => a.distancia - b.distancia),
    [props.candidatos, props.incidente],
  );
  const [otroId, setOtroId] = useState<number | null>(candidatos[0]?.candidato.id ?? null);
  // Null mientras el operador no elija: se propone el más avanzado.
  const [elegido, setElegido] = useState<number | null>(null);
  const [comentario, setComentario] = useState('');

  const este = props.incidente;
  const otro = candidatos.find(({ candidato }) => candidato.id === otroId)?.candidato ?? null;
  // Este incidente no tiene unidos: si los tuviera, no se ofrece unirlo a otro.
  const impedimentos = otro
    ? new Map([
        [este.id, impedimentoComoPrincipal(este, otro, props.tieneUnidos(otro.id))],
        [otro.id, impedimentoComoPrincipal(otro, este, false)],
      ])
    : new Map<number, string | null>();
  const posibles = [este, otro].filter((i): i is Incidente => i !== null && !impedimentos.get(i.id));
  // Si empatan, queda como principal el otro: es lo que dice el botón «Unir a otro…».
  const sugerido = [...posibles].sort(
    (a, b) => AVANCE[b.estado]! - AVANCE[a.estado]! || (a === otro ? -1 : 1),
  )[0];
  const principal = posibles.find((i) => i.id === elegido) ?? sugerido ?? null;
  const duplicado = principal && otro ? (principal.id === este.id ? otro : este) : null;

  return (
    <div className="space-y-4">
      {candidatos.length === 0 ? (
        <p className="text-sm text-texto-secundario">
          No hay otros incidentes abiertos y vigentes para unir.
        </p>
      ) : (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold text-texto">Con cuál es el mismo problema</legend>
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {candidatos.map(({ candidato, distancia }) => (
              <li key={candidato.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-superficie-alterna">
                  <input
                    type="radio"
                    name="otro"
                    checked={otroId === candidato.id}
                    onChange={() => {
                      setOtroId(candidato.id);
                      setElegido(null);
                    }}
                  />
                  <span>
                    <span className="font-semibold">#{candidato.id}</span> · {candidato.categoria} ·{' '}
                    {estadoEnTexto(candidato.estado)} · a {distanciaEnTexto(distancia)}
                    <span className="block text-xs text-texto-secundario">
                      {candidato.direccion ?? 'Sin dirección'}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      {otro && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-texto">Cuál queda como principal</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {[este, otro].map((incidente) => (
              <FichaUnion
                key={incidente.id}
                incidente={incidente}
                reportes={props.reportesDe(incidente)}
                esPrincipal={principal?.id === incidente.id}
                impedimento={impedimentos.get(incidente.id) ?? null}
                alElegir={() => setElegido(incidente.id)}
              />
            ))}
          </div>
          {principal && duplicado ? (
            <p className="text-sm text-texto-secundario">
              El #{duplicado.id} deja de verse en el mapa y sus reportes cuentan en el #{principal.id}. Se
              puede deshacer.
            </p>
          ) : (
            <p className="text-sm text-peligro">
              Estos dos no se pueden unir: el #{este.id} está más avanzado y el #{otro.id} tiene otros unidos.
            </p>
          )}
        </fieldset>
      )}

      <CampoComentario valor={comentario} alCambiar={setComentario} />
      {props.error != null && <AvisoError error={aErrorApi(props.error)} />}
      <button
        type="button"
        disabled={props.enviando || !principal || !duplicado}
        onClick={() => principal && duplicado && props.alEnviar(duplicado.id, principal.id, comentario)}
        className="w-full rounded-md bg-primario px-4 py-2 text-sm font-semibold text-sobre-primario hover:opacity-90 disabled:opacity-50"
      >
        {props.enviando
          ? 'Uniendo…'
          : principal && duplicado
            ? `Unir el #${duplicado.id} al #${principal.id}`
            : 'Unir'}
      </button>
    </div>
  );
}

/** Uno de los dos incidentes, para compararlos lado a lado antes de unir. */
function FichaUnion(props: {
  incidente: Incidente;
  reportes: number;
  esPrincipal: boolean;
  impedimento: string | null;
  alElegir: () => void;
}) {
  const { incidente } = props;
  const foto = incidente.reportes.find((reporte) => reporte.fotos.length > 0)?.fotos[0];
  return (
    <div
      className={`space-y-2 rounded-md border p-3 ${props.esPrincipal ? 'border-primario' : 'border-borde'}`}
    >
      {foto ? (
        <FotoConSesion
          fotoId={foto.id}
          className="h-32 w-full rounded-md object-cover"
          siFalla={<div className="h-32 w-full rounded-md bg-superficie-alterna" />}
        />
      ) : (
        <div className="flex h-32 w-full items-center justify-center rounded-md bg-superficie-alterna text-sm text-texto-secundario">
          Sin foto
        </div>
      )}
      <div className="text-sm">
        <p className="font-semibold text-texto">
          #{incidente.id} · {incidente.categoria}
        </p>
        <p className="text-texto-secundario">
          {estadoEnTexto(incidente.estado)} · {props.reportes} reporte(s)
        </p>
        <p className="text-texto-secundario">{incidente.direccion ?? 'Sin dirección todavía'}</p>
      </div>
      <label
        className={`flex items-center gap-2 text-sm ${props.impedimento ? 'text-texto-secundario' : 'cursor-pointer text-texto'}`}
      >
        <input
          type="radio"
          name="principal"
          aria-label={`El #${incidente.id} queda como principal`}
          checked={props.esPrincipal}
          disabled={props.impedimento !== null}
          onChange={props.alElegir}
        />
        Queda como principal
      </label>
      {props.impedimento && <p className="text-xs text-texto-secundario">{props.impedimento}</p>}
    </div>
  );
}
