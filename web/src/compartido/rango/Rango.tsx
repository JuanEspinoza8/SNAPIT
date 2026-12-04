import { createContext, use, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '../componentes/Modal.js';
import { useCliente } from '../red/clienteContexto.js';
import { aErrorApi } from '../red/error.js';
import { useSesion } from '../sesion/sesionContexto.js';
import { esVecino } from '../sesion/usuario.js';

/**
 * El rango del vecino: el feed y el mapa le muestran solo lo que pasa a menos de esa distancia de donde está.
 * Se guarda como una zona habitual llamada «Mi rango» (radio en metros), así viaja con la cuenta y, de paso,
 * le avisa lo nuevo que aparece ahí. La distancia se mide desde su ubicación actual; si el navegador no la da,
 * desde la última que se guardó. La primera vez que ingresa sin rango, se lo pide.
 */

export const NOMBRE_ZONA = 'Mi rango';
export const OPCIONES_KM = [5, 10, 20, 50] as const;
const KM_POR_DEFECTO = 20;
/** Si no hay ubicación ni una guardada: el centro de Neuquén. */
const CENTRO_NEUQUEN = { lat: -38.9516, lon: -68.0591 };
/** Desde cuántos metros de diferencia vale la pena guardar el centro nuevo. */
const MOVIMIENTO_MINIMO = 500;
// Si lo cierra sin elegir, no se le vuelve a preguntar hasta la próxima vez que abra el sitio.
const CLAVE_POSPUESTO = 'snapit:rangoPospuesto';

interface Zona {
  id: number;
  nombre: string;
  lat: number;
  lon: number;
  radioMetros: number;
  activa: boolean;
}

export interface RangoActivo {
  lat: number;
  lon: number;
  radioMetros: number;
}

interface ValorRango {
  /** El rango con el que se filtra, o null (sin sesión de vecino, o todavía sin configurar). */
  rango: RangoActivo | null;
  /** Abre la ventana para elegir o cambiar el rango. */
  configurar(): void;
}

const Contexto = createContext<ValorRango | null>(null);

/** Distancia aproximada en metros entre dos puntos cercanos (alcanza para decidir si se movió). */
function distancia(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** La ubicación del navegador, o null si no la da (sin permiso, sin GPS o tarda demasiado). */
function pedirUbicacion(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolver) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolver({ lat: coords.latitude, lon: coords.longitude }),
      () => resolver(null),
      { timeout: 10_000, maximumAge: 5 * 60_000 },
    ),
  );
}

export function ProveedorRango({ children }: { children: ReactNode }) {
  const cliente = useCliente();
  const consulta = useQueryClient();
  const { usuario } = useSesion();
  const vecino = usuario !== null && esVecino(usuario);
  const [abierto, setAbierto] = useState(false);
  const [pospuesto, setPospuesto] = useState(() => sessionStorage.getItem(CLAVE_POSPUESTO) === '1');

  const zonas = useQuery({
    queryKey: ['zonas-habituales', usuario?.id],
    queryFn: async () => {
      try {
        return (await cliente.pedir<{ zonas: Zona[] }>('zonas-habituales')).zonas;
      } catch (error) {
        throw aErrorApi(error);
      }
    },
    enabled: vecino,
  });
  const zona = zonas.data?.find((z) => z.nombre === NOMBRE_ZONA) ?? null;

  const ubicacion = useQuery({
    queryKey: ['ubicacion'],
    queryFn: pedirUbicacion,
    enabled: vecino && zona !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const guardar = useMutation({
    mutationFn: (datos: Omit<Zona, 'id'>) =>
      zona
        ? cliente.pedir<Zona>(`zonas-habituales/${zona.id}`, { metodo: 'PUT', cuerpo: datos })
        : cliente.pedir<Zona>('zonas-habituales', { metodo: 'POST', cuerpo: datos }),
    onSuccess: () => consulta.invalidateQueries({ queryKey: ['zonas-habituales'] }),
  });

  // Si se movió lejos del centro guardado, se guarda el nuevo: la próxima vez sin ubicación se parte de ahí.
  const aqui = ubicacion.data ?? null;
  useEffect(() => {
    if (!zona || !aqui || guardar.isPending) return;
    if (distancia(zona, aqui) < MOVIMIENTO_MINIMO) return;
    guardar.mutate({ ...zona, lat: aqui.lat, lon: aqui.lon });
    // Solo cuando cambia la ubicación o la zona.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zona?.id, zona?.lat, zona?.lon, aqui?.lat, aqui?.lon]);

  // Primera vez: un vecino sin rango (la lista llegó y no está) que no lo pospuso en esta visita.
  const pedirloAhora = vecino && zonas.isSuccess && zona === null && !pospuesto;

  const rango = useMemo<RangoActivo | null>(() => {
    if (!vecino || !zona) return null;
    const centro = aqui ?? zona;
    // Redondeado (unos 100 m): pequeños cambios del GPS no vuelven a pedir el feed ni el mapa.
    const redondear = (valor: number) => Math.round(valor * 1000) / 1000;
    return { lat: redondear(centro.lat), lon: redondear(centro.lon), radioMetros: zona.radioMetros };
  }, [vecino, zona, aqui]);

  const valor = useMemo(() => ({ rango, configurar: () => setAbierto(true) }), [rango]);

  function cerrar() {
    setAbierto(false);
    if (!zona) {
      sessionStorage.setItem(CLAVE_POSPUESTO, '1');
      setPospuesto(true);
    }
  }

  async function elegir(km: number) {
    // La ubicación se pide recién acá, al elegir: el navegador pregunta el permiso con el motivo a la vista.
    const punto = (await pedirUbicacion()) ?? aqui ?? zona ?? CENTRO_NEUQUEN;
    consulta.setQueryData(['ubicacion'], punto === CENTRO_NEUQUEN ? null : punto);
    await guardar.mutateAsync({
      nombre: NOMBRE_ZONA,
      lat: punto.lat,
      lon: punto.lon,
      radioMetros: km * 1000,
      activa: zona?.activa ?? true,
    });
    setAbierto(false);
  }

  return (
    <Contexto value={valor}>
      {children}
      {(abierto || pedirloAhora) && (
        <VentanaRango
          actualKm={zona ? Math.round(zona.radioMetros / 1000) : null}
          guardando={guardar.isPending}
          error={guardar.isError ? aErrorApi(guardar.error).mensaje : null}
          alElegir={(km) => void elegir(km)}
          alCerrar={cerrar}
        />
      )}
    </Contexto>
  );
}

function VentanaRango({
  actualKm,
  guardando,
  error,
  alElegir,
  alCerrar,
}: {
  actualKm: number | null;
  guardando: boolean;
  error: string | null;
  alElegir: (km: number) => void;
  alCerrar: () => void;
}) {
  const [km, setKm] = useState<number>(actualKm ?? KM_POR_DEFECTO);
  return (
    <Modal titulo="Tu rango" ancho="max-w-md" alCerrar={alCerrar}>
      <div className="flex flex-col gap-4">
        <p className="text-texto">
          ¿Hasta qué distancia querés enterarte de lo que pasa? En el mapa y en el feed vas a ver solo lo que
          está dentro de ese rango, contado desde donde estés.
        </p>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Distancia</legend>
          {OPCIONES_KM.map((opcion) => (
            <button
              key={opcion}
              type="button"
              aria-pressed={km === opcion}
              onClick={() => setKm(opcion)}
              className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${
                km === opcion
                  ? 'border-acento bg-acento font-semibold text-sobre-acento'
                  : 'border-borde-tarjeta text-texto-secundario hover:bg-superficie-alterna hover:text-texto'
              }`}
            >
              {opcion} km
            </button>
          ))}
        </fieldset>
        <p className="text-sm text-texto-secundario">
          Te vamos a pedir tu ubicación para medir la distancia. Si no la das, usamos el centro de Neuquén.
          Podés cambiarlo cuando quieras desde tu perfil.
        </p>
        {error && (
          <p role="alert" className="text-sm text-peligro">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={alCerrar}
            className="rounded-md px-4 py-2 text-sm font-semibold text-texto-secundario hover:bg-superficie-alterna"
          >
            {actualKm === null ? 'Ahora no' : 'Cancelar'}
          </button>
          <button
            type="button"
            disabled={guardando}
            onClick={() => alElegir(km)}
            className="rounded-md bg-acento px-4 py-2 text-sm font-semibold text-sobre-acento disabled:opacity-60"
          >
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Sin el proveedor montado (los tests), no hay rango: se ve todo, como sin sesión. */
export function useRango(): ValorRango {
  return use(Contexto) ?? { rango: null, configurar: () => {} };
}

/** El rango como lo pide la API (`cerca=lat,lon,radio`), o undefined. */
export const parametroCerca = (rango: RangoActivo | null) =>
  rango ? `${rango.lat},${rango.lon},${rango.radioMetros}` : undefined;
