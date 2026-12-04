import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProveedorCortina, useCortina } from '../src/compartido/componentes/Cortina.js';

afterEach(() => {
  vi.useRealTimers();
});

function Disparador({ accion }: { accion: () => void }) {
  const { correr } = useCortina();
  return (
    <button type="button" onClick={() => void correr('¡Hola, Ana!', accion)}>
      Ingresar
    </button>
  );
}

describe('la cortina de ingreso y salida', () => {
  it('cierra, hace el cambio con la pantalla tapada, saluda y vuelve a abrir', async () => {
    vi.useFakeTimers();
    const accion = vi.fn();
    const { container } = render(
      <ProveedorCortina>
        <Disparador accion={accion} />
      </ProveedorCortina>,
    );
    const cortina = container.querySelector('.cortina')!;
    expect(cortina).toHaveClass('cortina--oculta');

    act(() => screen.getByRole('button', { name: 'Ingresar' }).click());
    expect(cortina).toHaveClass('cortina--adentro');
    // Mientras se cierra todavía no cambió nada.
    expect(accion).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(accion).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent('¡Hola, Ana!');

    await act(() => vi.advanceTimersByTimeAsync(550));
    expect(cortina).not.toHaveClass('cortina--adentro');

    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(cortina).toHaveClass('cortina--oculta');
  });

  it('sin la cortina montada hace la acción directo', async () => {
    const accion = vi.fn();
    const { result } = renderHook(() => useCortina());

    await result.current.correr('Hasta pronto', accion);

    expect(accion).toHaveBeenCalledOnce();
  });
});
