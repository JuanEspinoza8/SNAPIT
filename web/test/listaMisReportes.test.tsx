import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { ProveedorCliente } from '../src/compartido/red/clienteContexto.js';
import { ProveedorSesion, useSesion } from '../src/compartido/sesion/sesionContexto.js';
import type { Usuario } from '../src/compartido/sesion/usuario.js';
import { PaginaIngreso } from '../src/funcionalidades/cuenta/paginaIngreso.js';
import { ListaMisReportes } from '../src/funcionalidades/misReportes/ListaMisReportes.js';
import type { ReporteMio } from '../src/funcionalidades/misReportes/tipos.js';
import { renderRuta } from './apoyo.js';

const reporte = (parcial: Partial<ReporteMio>): ReporteMio => ({
  id: 1,
  registradoEn: '2026-10-01T12:00:00.000Z',
  categoria: { id: 3, nombre: 'Cordón sin rampa' },
  severidadDeclarada: 'GRAVE',
  descripcion: null,
  fotos: [],
  estadoVerificacion: 'PENDIENTE_REVISION',
  incidente: null,
  ...parcial,
});

const ficha = {
  id: 2,
  lat: -38.9516,
  lon: -68.0591,
  categoria: { id: 3, nombre: 'Cordón sin rampa' },
  estado: 'RESUELTO',
  enRevision: false,
  primerReporteEn: '2026-09-15T10:00:00.000Z',
  cantidadReportes: 3,
  cantidadVecinos: 2,
  direccion: null,
  fotos: [],
};

// Fotos que bajó la miniatura, con el token que llevaba cada pedido.
let fotosPedidas: { id: string; autorizacion: string | null }[] = [];

const servidor = setupServer(
  http.get('*/api/reportes/mios', () => HttpResponse.json({ reportes: [] })),
  http.get('*/api/incidentes/2', () => HttpResponse.json(ficha)),
  http.get('*/api/fotos/:id', ({ params, request }) => {
    fotosPedidas.push({ id: String(params.id), autorizacion: request.headers.get('Authorization') });
    return new HttpResponse('foto', { headers: { 'Content-Type': 'image/jpeg' } });
  }),
);

// La miniatura muestra la foto desde una URL local, que jsdom no sabe crear.
const crearUrl = vi.fn(() => 'blob:foto-local');
const liberarUrl = vi.fn();
const urlsOriginales = { crear: URL.createObjectURL, liberar: URL.revokeObjectURL };

beforeAll(() => {
  servidor.listen();
  URL.createObjectURL = crearUrl;
  URL.revokeObjectURL = liberarUrl;
});
afterAll(() => {
  servidor.close();
  URL.createObjectURL = urlsOriginales.crear;
  URL.revokeObjectURL = urlsOriginales.liberar;
});
afterEach(() => {
  servidor.resetHandlers();
  fotosPedidas = [];
  vi.clearAllMocks();
});

const conReportes = (...reportes: ReporteMio[]) =>
  servidor.use(http.get('*/api/reportes/mios', () => HttpResponse.json({ reportes })));

describe('ver mis reportes', () => {
  beforeEach(() => {
    localStorage.setItem('snapit:tokenAcceso', 'acceso-del-vecino');
    localStorage.setItem('snapit:tokenRenovacion', 'renovacion-del-vecino');
  });

  it('muestra categoría, fecha, estado con texto y la foto de cada reporte', async () => {
    conReportes(
      reporte({
        categoria: { id: 3, nombre: 'Cordón sin rampa' },
        registradoEn: '2026-10-01T12:00:00.000Z',
        incidente: { id: 2, estado: 'REGISTRADO', enRevision: true },
        fotos: [{ id: 7, url: '/api/fotos/7' }],
      }),
    );
    const { container } = renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Cordón sin rampa')).toBeInTheDocument();
    expect(screen.getByText('1 oct 2026')).toBeInTheDocument();
    expect(screen.getByText('En revisión')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:foto-local'));
  });

  it('pide la foto con la sesión y libera la URL local al salir', async () => {
    conReportes(reporte({ fotos: [{ id: 7, url: '/api/fotos/7' }] }));
    const { container, unmount } = renderRuta('/mis-reportes', <ListaMisReportes />);

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    expect(fotosPedidas).toEqual([{ id: '7', autorizacion: 'Bearer acceso-del-vecino' }]);

    unmount();
    expect(liberarUrl).toHaveBeenCalledWith('blob:foto-local');
  });

  it('el reporte desestimado se muestra como «Desestimado», con su foto, y no abre ficha', async () => {
    conReportes(
      reporte({
        categoria: { id: 2, nombre: 'Vereda rota' },
        estadoVerificacion: 'DESESTIMADO',
        incidente: { id: 5, estado: 'DESESTIMADO', enRevision: false },
        fotos: [{ id: 8, url: '/api/fotos/8' }],
      }),
    );
    const { container } = renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Desestimado')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:foto-local'));
    expect(screen.queryByText('Foto no disponible')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(?!Eliminar).*Vereda rota/ })).not.toBeInTheDocument();
  });

  it('un reporte sin fotos muestra el recuadro', async () => {
    conReportes(reporte({ fotos: [] }));
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Foto no disponible')).toBeInTheDocument();
    expect(fotosPedidas).toEqual([]);
  });

  it('si la foto no se puede bajar (404), queda el recuadro y no un error', async () => {
    conReportes(reporte({ fotos: [{ id: 7, url: '/api/fotos/7' }] }));
    servidor.use(
      http.get('*/api/fotos/7', () =>
        HttpResponse.json(
          { error: { codigo: 'FOTO_NO_ENCONTRADA', mensaje: 'La foto no existe' } },
          { status: 404 },
        ),
      ),
    );
    const { container } = renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Foto no disponible')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si la foto llega pero no se puede mostrar, queda el recuadro', async () => {
    conReportes(reporte({ fotos: [{ id: 7, url: '/api/fotos/7' }] }));
    const { container } = renderRuta('/mis-reportes', <ListaMisReportes />);

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    fireEvent.error(container.querySelector('img')!);

    expect(screen.getByText('Foto no disponible')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('si no hay reportes, lo dice y ofrece reportar', async () => {
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Todavía no hiciste reportes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reportar un problema' })).toHaveAttribute('href', '/reportar');
  });

  it('un reporte publicado lleva a su publicación, con el agradecimiento y los comentarios', async () => {
    conReportes(
      reporte({
        id: 15,
        categoria: { id: 3, nombre: 'Cordón sin rampa' },
        estadoVerificacion: 'VERIFICADO',
        incidente: { id: 2, estado: 'VERIFICADO', enRevision: false, caducadoEn: null },
      }),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByRole('link', { name: /Cordón sin rampa/ })).toHaveAttribute(
      'href',
      '/reporte/15',
    );
    expect(screen.queryByRole('button', { name: /^(?!Eliminar).*Cordón sin rampa/ })).not.toBeInTheDocument();
  });

  it('uno publicado de un problema que caducó no lleva a ningún lado', async () => {
    conReportes(
      reporte({
        estadoVerificacion: 'VERIFICADO',
        incidente: { id: 2, estado: 'VERIFICADO', enRevision: false, caducadoEn: '2026-11-01T03:00:00.000Z' },
      }),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Cordón sin rampa')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Cordón sin rampa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(?!Eliminar).*Cordón sin rampa/ })).not.toBeInTheDocument();
    // En lugar del estado en que quedó, desde cuándo no sigue (en hora de Argentina).
    expect(screen.getByText('Caducó el 1 de noviembre de 2026')).toBeInTheDocument();
    expect(screen.queryByText('Verificado')).not.toBeInTheDocument();
  });

  it('si el reporte se desestimó, dice eso aunque su problema haya caducado', async () => {
    conReportes(
      reporte({
        estadoVerificacion: 'DESESTIMADO',
        incidente: { id: 2, estado: 'VERIFICADO', enRevision: false, caducadoEn: '2026-11-01T03:00:00.000Z' },
      }),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByText('Desestimado')).toBeInTheDocument();
    expect(screen.queryByText(/Caducó/)).not.toBeInTheDocument();
  });

  it('al tocar uno que espera revisión, abre la ficha de su problema en la misma página', async () => {
    conReportes(
      reporte({
        categoria: { id: 3, nombre: 'Cordón sin rampa' },
        incidente: { id: 2, estado: 'REGISTRADO', enRevision: true },
      }),
    );
    const usuario = userEvent.setup();
    renderRuta('/mis-reportes', <ListaMisReportes />);

    await usuario.click(await screen.findByRole('button', { name: /^(?!Eliminar).*Cordón sin rampa/ }));

    const panel = await screen.findByRole('complementary', { name: 'Ficha del incidente' });
    expect(within(panel).getByRole('heading', { name: 'Cordón sin rampa' })).toBeInTheDocument();
    expect(within(panel).getByText('Resuelto')).toBeInTheDocument();
  });

  it('si el servidor falla, muestra el error y deja reintentar', async () => {
    servidor.use(
      http.get('*/api/reportes/mios', () =>
        HttpResponse.json(
          { error: { codigo: 'ERROR', mensaje: 'No se pudieron traer tus reportes' } },
          { status: 500 },
        ),
      ),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron traer tus reportes');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});

describe('al cambiar de sesión en la misma pestaña', () => {
  const vecino = (id: number, email: string): Usuario => ({
    id,
    email,
    nombre: email,
    rol: 'VECINO',
    organismoId: null,
    areaId: null,
  });

  /** «Mis reportes» con un botón para salir, como el del encabezado. */
  function MisReportesConSalir() {
    const { salir } = useSesion();
    const navegar = useNavigate();
    return (
      <>
        <button type="button" onClick={() => void salir().then(() => navegar('/ingreso'))}>
          Salir
        </button>
        <ListaMisReportes />
      </>
    );
  }

  it('quien ingresa después no ve los reportes de la sesión anterior', async () => {
    localStorage.setItem('snapit:tokenAcceso', 'acceso-a');
    localStorage.setItem('snapit:tokenRenovacion', 'renovacion-a');
    let responderB = () => {};
    const respuestaB = new Promise<void>((resolver) => (responderB = resolver));
    servidor.use(
      http.get('*/api/auth/yo', () => HttpResponse.json({ usuario: vecino(1, 'a@ejemplo.com') })),
      http.post('*/api/auth/salir', () => new HttpResponse(null, { status: 204 })),
      http.post('*/api/auth/ingreso', () =>
        HttpResponse.json({
          tokenAcceso: 'acceso-b',
          tokenRenovacion: 'renovacion-b',
          usuario: vecino(2, 'b@ejemplo.com'),
        }),
      ),
      http.get('*/api/reportes/mios', async ({ request }) => {
        if (request.headers.get('Authorization') === 'Bearer acceso-a') {
          return HttpResponse.json({ reportes: [reporte({ categoria: { id: 1, nombre: 'Reporte de A' } })] });
        }
        await respuestaB;
        return HttpResponse.json({ reportes: [reporte({ categoria: { id: 2, nombre: 'Reporte de B' } })] });
      }),
    );
    const usuario = userEvent.setup();
    const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={consulta}>
        <ProveedorCliente>
          <ProveedorSesion>
            <MemoryRouter initialEntries={['/mis-reportes']}>
              <Routes>
                <Route path="/mis-reportes" element={<MisReportesConSalir />} />
                <Route path="/ingreso" element={<PaginaIngreso />} />
                <Route path="/mapa" element={<Link to="/mis-reportes">Mis reportes</Link>} />
              </Routes>
            </MemoryRouter>
          </ProveedorSesion>
        </ProveedorCliente>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Reporte de A')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Salir' }));

    await usuario.type(await screen.findByLabelText('Correo'), 'b@ejemplo.com');
    await usuario.type(screen.getByLabelText('Clave'), 'clave-de-b');
    await usuario.click(screen.getByRole('button', { name: 'Ingresar' }));
    await usuario.click(await screen.findByRole('link', { name: 'Mis reportes' }));

    // Mientras llega la lista de B, no se ve nada de A.
    expect(await screen.findByRole('button', { name: 'Salir' })).toBeInTheDocument();
    expect(screen.queryByText('Reporte de A')).not.toBeInTheDocument();

    responderB();
    expect(await screen.findByText('Reporte de B')).toBeInTheDocument();
  });
});

describe('eliminar un reporte propio', () => {
  beforeEach(() => {
    localStorage.setItem('snapit:tokenAcceso', 'acceso-del-vecino');
    localStorage.setItem('snapit:tokenRenovacion', 'renovacion-del-vecino');
  });

  it('al pedir confirmación el foco va a «Sí, eliminar», y con «No» vuelve a «Eliminar»', async () => {
    conReportes(reporte({ id: 1 }));
    renderRuta('/mis-reportes', <ListaMisReportes />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Eliminar tu reporte de Cordón sin rampa' }),
    );
    expect(screen.getByRole('button', { name: 'Sí, eliminar' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'No' }));

    expect(screen.getByRole('button', { name: 'Eliminar tu reporte de Cordón sin rampa' })).toHaveFocus();
  });

  it('pide confirmación, lo elimina y deja de verse en la lista', async () => {
    let reportes = [reporte({ id: 1 }), reporte({ id: 2, categoria: { id: 4, nombre: 'Vereda rota' } })];
    const eliminados: string[] = [];
    servidor.use(
      http.get('*/api/reportes/mios', () => HttpResponse.json({ reportes })),
      http.delete('*/api/reportes/:id', ({ params }) => {
        eliminados.push(String(params.id));
        reportes = reportes.filter((r) => r.id !== Number(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    await userEvent.click(await screen.findByRole('button', { name: 'Eliminar tu reporte de Vereda rota' }));
    const confirmacion = screen.getByRole('alertdialog', { name: 'Eliminar tu reporte de Vereda rota' });
    expect(confirmacion).toHaveTextContent('No se puede deshacer');
    expect(eliminados).toEqual([]);
    await userEvent.click(within(confirmacion).getByRole('button', { name: 'Sí, eliminar' }));

    await waitFor(() => expect(screen.queryByText('Vereda rota')).not.toBeInTheDocument());
    expect(eliminados).toEqual(['2']);
    expect(screen.getByText('Cordón sin rampa')).toBeInTheDocument();
  });

  it('si es el único reporte de su problema, explica por qué no se puede y el reporte queda', async () => {
    conReportes(reporte({ id: 1 }));
    servidor.use(
      http.delete('*/api/reportes/:id', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'UNICO_REPORTE',
              mensaje: 'Es el único reporte de este problema: no se puede eliminar sin dejarlo vacío',
            },
          },
          { status: 409 },
        ),
      ),
    );
    renderRuta('/mis-reportes', <ListaMisReportes />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Eliminar tu reporte de Cordón sin rampa' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Es el único reporte de este problema');
    expect(screen.getByText('Cordón sin rampa')).toBeInTheDocument();
  });
});
