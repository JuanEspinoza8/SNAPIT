import { createContext, use, useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import logo from '../../assets/logo-cortina.png';

/**
 * La cortina de ingreso y salida: dos paños negros entran desde los costados, cada uno con su mitad del logo
 * («Snap» y «it»), se juntan en el medio y el logo queda entero, con un saludo. El cambio (guardar la sesión y
 * navegar, o salir) pasa mientras todo está negro, así no se ve el salto de pantalla. Después se vuelven a abrir.
 * Si el sistema pide menos movimiento, en vez de deslizarse aparecen y se van con un fundido.
 */

type Fase = 'oculta' | 'cerrando' | 'cerrada' | 'abriendo';

interface ValorCortina {
  /** Cierra, corre [accion] con la pantalla tapada, muestra [texto] un momento y abre. */
  correr(texto: string, accion: () => void | Promise<void>): Promise<void>;
}

const Contexto = createContext<ValorCortina | null>(null);

// Milisegundos de cada paso. Tienen que coincidir con las duraciones de estilos.css (.cortina-pano).
const TIEMPOS = { cerrar: 400, pausa: 500, abrir: 400 };
const TIEMPOS_QUIETOS = { cerrar: 150, pausa: 450, abrir: 150 };

const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));
const menosMovimiento = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ProveedorCortina({ children }: { children: ReactNode }) {
  const [fase, setFase] = useState<Fase>('oculta');
  const [texto, setTexto] = useState('');
  // Si ya está corriendo (un doble clic en «Salir»), la segunda vez solo hace la acción.
  const corriendo = useRef(false);

  const correr = useCallback(async (nuevoTexto: string, accion: () => void | Promise<void>) => {
    if (corriendo.current) {
      await accion();
      return;
    }
    corriendo.current = true;
    const tiempos = menosMovimiento() ? TIEMPOS_QUIETOS : TIEMPOS;
    try {
      setTexto(nuevoTexto);
      setFase('cerrando');
      await esperar(tiempos.cerrar);
      setFase('cerrada');
      try {
        await accion();
      } finally {
        await esperar(tiempos.pausa);
        setFase('abriendo');
        await esperar(tiempos.abrir);
      }
    } finally {
      setFase('oculta');
      corriendo.current = false;
    }
  }, []);

  const valor = useMemo(() => ({ correr }), [correr]);
  const adentro = fase === 'cerrando' || fase === 'cerrada';

  return (
    <Contexto value={valor}>
      {children}
      <div
        aria-hidden={fase === 'oculta'}
        role={fase === 'oculta' ? undefined : 'status'}
        className={`cortina ${adentro ? 'cortina--adentro' : ''} ${fase === 'oculta' ? 'cortina--oculta' : ''}`}
      >
        <Pano lado="izquierda" texto={texto} />
        <Pano lado="derecha" texto={texto} />
        {/* Para el lector de pantalla, el saludo una sola vez (las mitades se ocultan). */}
        <span className="sr-only">{fase === 'oculta' ? '' : texto}</span>
      </div>
    </Contexto>
  );
}

/**
 * Una mitad. Lleva el logo y el saludo enteros, centrados en su borde de adentro: se ve solo su mitad, y al
 * juntarse con la otra quedan completos.
 */
function Pano({ lado, texto }: { lado: 'izquierda' | 'derecha'; texto: string }) {
  return (
    <div aria-hidden="true" className={`cortina-pano cortina-pano--${lado}`}>
      <div className="cortina-marca">
        {/* Sin recuadro: «Snap» blanco, «it» amarillo y el sol, sobre el negro de los paños. */}
        <img src={logo} alt="" className="h-20 w-auto sm:h-24" />
        <p className="cortina-texto">{texto}</p>
      </div>
    </div>
  );
}

/** Sin la cortina montada (los tests), hace la acción directo. */
export function useCortina(): ValorCortina {
  const valor = use(Contexto);
  return valor ?? { correr: async (_texto, accion) => void (await accion()) };
}
