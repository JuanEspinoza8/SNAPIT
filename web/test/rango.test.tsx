import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProveedorCliente } from '../src/compartido/red/clienteContexto.js';
import { ProveedorSesion } from '../src/compartido/sesion/sesionContexto.js';
import { ProveedorRango, useRango } from '../src/compartido/rango/Rango.js';

const API = 'http://localhost:3000/api';
const AQUI = { lat: -38.95, lon: -68.06 };

let zonas: Record<string, unknown>[] = [];
const recibidos: unknown[] = [];
const servidor = setupServer(
  http.get(`${API}/auth/yo`, () =>
    HttpResponse.json({
      usuario: {
        id: 7,
        email: 'v@ejemplo.com',
        nombre: 'Vecina',
        rol: 'VECINO',
        organismoId: null,
        areaId: null,
      },
    }),
  ),
  http.get(`${API}/zonas-habituales`, () => HttpResponse.json({ zonas })),
  http.post(`${API}/zonas-habituales`, async ({ request }) => {
    const cuerpo = (await request.json()) as Record<string, unknown>;
    recibidos.push(cuerpo);
    zonas = [{ id: 1, ...cuerpo, creadoEn: '2026-12-04T12:00:00.000Z' }];
    return HttpResponse.json(zonas[0], { status: 201 });
  }),
);

beforeAll(() => servidor.listen());
afterAll(() => servidor.close());
beforeEach(() => {
  localStorage.setItem('snapit:tokenAcceso', 'acceso');
  localStorage.setItem('snapit:tokenRenovacion', 'renovacion');
  sessionStorage.clear();
  zonas = [];
  recibidos.length = 0;
  // El navegador da la ubicación al pedirla.
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: {
      getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
        ok({ coords: { latitude: AQUI.lat, longitude: AQUI.lon } }),
    },
  });
});
afterEach(() => {
  servidor.resetHandlers();
  vi.unstubAllGlobals();
});

function MostrarRango() {
  const { rango } = useRango();
  return <p>{rango ? `Rango: ${rango.radioMetros} m desde ${rango.lat},${rango.lon}` : 'Sin rango'}</p>;
}

function montar() {
  const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={consulta}>
      <ProveedorCliente>
        <ProveedorSesion>
          <ProveedorRango>
            <MostrarRango />
          </ProveedorRango>
        </ProveedorSesion>
      </ProveedorCliente>
    </QueryClientProvider>,
  );
}

describe('el rango del vecino', () => {
  it('la primera vez lo pide, lo guarda como zona habitual con su ubicación y empieza a filtrar', async () => {
    const usuario = userEvent.setup();
    montar();

    const ventana = await screen.findByRole('dialog', { name: 'Tu rango' });
    // Arranca en 20 km.
    expect(within(ventana).getByRole('button', { name: '20 km' })).toHaveAttribute('aria-pressed', 'true');
    await usuario.click(within(ventana).getByRole('button', { name: '10 km' }));
    await usuario.click(within(ventana).getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(recibidos).toEqual([
        { nombre: 'Mi rango', lat: AQUI.lat, lon: AQUI.lon, radioMetros: 10000, activa: true },
      ]),
    );
    expect(await screen.findByText('Rango: 10000 m desde -38.95,-68.06')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Tu rango' })).not.toBeInTheDocument();
  });

  it('con el rango ya guardado no pregunta', async () => {
    zonas = [{ id: 1, nombre: 'Mi rango', ...AQUI, radioMetros: 20000, activa: true }];
    montar();

    expect(await screen.findByText('Rango: 20000 m desde -38.95,-68.06')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Tu rango' })).not.toBeInTheDocument();
  });

  it('«Ahora no» no guarda nada y no vuelve a preguntar en esta visita', async () => {
    const usuario = userEvent.setup();
    const { unmount } = montar();

    await usuario.click(await screen.findByRole('button', { name: 'Ahora no' }));
    expect(screen.queryByRole('dialog', { name: 'Tu rango' })).not.toBeInTheDocument();
    expect(screen.getByText('Sin rango')).toBeInTheDocument();
    unmount();

    montar();
    await screen.findByText('Sin rango');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('dialog', { name: 'Tu rango' })).not.toBeInTheDocument();
    expect(recibidos).toEqual([]);
  });
});
