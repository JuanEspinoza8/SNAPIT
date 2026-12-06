import { useEffect, useRef } from 'react';

interface Props {
  valor: number;
  /** Cómo se escribe el número: «15 %», «4,5 días». Por defecto, el número tal cual. */
  formato?: (valor: number) => string;
  /** Cuánto tarda en llegar, en milisegundos. */
  duracion?: number;
}

const sinMovimiento = () =>
  typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Un número que cuenta desde cero hasta su valor al aparecer. Se dibuja ya con el valor final (lo que lee el lector
 * de pantalla y lo que ve quien pidió menos movimiento); la cuenta cambia solo el texto en pantalla, sin volver a
 * dibujar el componente.
 */
export function NumeroAnimado({ valor, formato = String, duracion = 900 }: Props) {
  const elemento = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const span = elemento.current;
    if (!span || sinMovimiento() || valor === 0) return;
    const inicio = performance.now();
    let cuadro = 0;
    const paso = (ahora: number) => {
      const avance = Math.min((ahora - inicio) / duracion, 1);
      // Arranca rápido y frena al llegar.
      const suave = 1 - (1 - avance) ** 3;
      const actual = valor * suave;
      span.textContent = formato(Number.isInteger(valor) ? Math.round(actual) : Math.round(actual * 10) / 10);
      if (avance < 1) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);
    return () => {
      cancelAnimationFrame(cuadro);
      span.textContent = formato(valor);
    };
  }, [valor, formato, duracion]);

  return <span ref={elemento}>{formato(valor)}</span>;
}
