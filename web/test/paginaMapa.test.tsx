import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { diasAnteriores } from '../src/funcionalidades/mapa/dias.js';
import { PaginaMapa } from '../src/funcionalidades/mapa/PaginaMapa.js';
import type { PuntoMapa } from '../src/funcionalidades/mapa/tipos.js';
import { renderRuta } from './apoyo.js';

// Leaflet necesita medir la pantalla y jsdom no la dibuja: se reemplaza el mapa por una lista de
// botones, uno por punto. La agrupación tiene sus propios tests (agrupar.test.ts).
vi.mock('../src/funcionalidades/mapa/MapaIncidentes.js', () => ({
  MapaIncidentes: ({
    puntos,
    foco,
    alCambiarVista,
    alElegir,
    alElegirVarios,
    alElegirReporte,
  }: {
    puntos: PuntoMapa[];
    foco: { lat: number; lon: number } | null;
    alCambiarVista: (vista: unknown) => void;
    alElegir: (id: number) => void;
    alElegirVarios: (puntos: PuntoMapa[]) => void;
    alElegirReporte: (incidenteId: number, reporteId: number) => void;
  }) => {
    useEffect(() => {
      alCambiarVista({ rectangulo: { oeste: -68.1, sur: -38.97, este: -68.03, norte: -38.93 }, zoom: 14 });
    }, [alCambiarVista]);
    return (
      <ul aria-label="Mapa simulado">
        <li>Arranca en {foco ? `${foco.lat}, ${foco.lon}` : 'el centro de Neuquén'}</li>
        {puntos.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => alElegir(p.id)}>
              Punto {p.id}
            </button>
          </li>
        ))}
        {/* El pin de la foto del vecino 2 en el incidente 3, como al acercar el mapa. */}
        <li>
          <button type="button" onClick={() => alElegirReporte(3, 2)}>
            Pin de una foto
          </button>
        </li>
        {/* Como si todos estuvieran en el mismo lugar. */}
        <li>
          <button type="button" onClick={() => alElegirVarios(puntos)}>
            Grupo superpuesto
          </button>
        </li>
      </ul>
    );
  },
}));

const punto = (id: number, estado: PuntoMapa['estado']): PuntoMapa => ({
  id,
  lat: -38.95,
  lon: -68.06,
  categoriaId: 3,
  categoriaNombre: 'Cordón sin rampa',
  estado,
  enRevision: estado === 'REGISTRADO',
  primerReporteEn: '2026-10-01T12:00:00.000Z',
  cantidadReportes: 1,
});

const pedidos: URL[] = [];
const servidor = setupServer(
  http.get('*/api/categorias', () =>
    HttpResponse.json({
      categorias: [
        { id: 3, nombre: 'Cordón sin rampa' },
        { id: 4, nombre: 'Luminaria apagada' },
      ],
    }),
  ),
  // Las publicaciones de cualquier incidente: una sola foto, de un vecino.
  http.get('*/api/social/incidentes/:id/reportes', ({ params }) =>
    HttpResponse.json({
      reportes: [
        {
          id: Number(params.id) * 100,
          incidenteId: Number(params.id),
          descripcion: 'La rampa está tapada',
          creadoEn: '2026-10-01T12:00:00.000Z',
          autor: { numero: 1, nombre: 'Vecino 1' },
          fotos: [{ id: 7, url: '/api/fotos/7' }],
          cantidadMeGusta: 0,
          cantidadComentarios: 0,
        },
      ],
    }),
  ),
  http.get('*/api/incidentes', ({ request }) => {
    const url = new URL(request.url);
    pedidos.push(url);
    // Simula el filtro del servidor: con categoría 4 no hay nada.
    if (url.searchParams.get('categoriaId') === '4') return HttpResponse.json({ incidentes: [] });
    return HttpResponse.json({ incidentes: [punto(1, 'REGISTRADO'), punto(2, 'RESUELTO')] });
  }),
  http.get('*/api/incidentes/1', () =>
    HttpResponse.json({
      ...punto(1, 'REGISTRADO'),
      categoria: { id: 3, nombre: 'Cordón sin rampa' },
      cantidadVecinos: 2,
      direccion: null,
      fotos: [
        { id: 7, url: '/api/fotos/7' },
        { id: 8, url: '/api/fotos/8' },
      ],
    }),
  ),
  http.get('*/api/incidentes/2', () =>
    HttpResponse.json({
      ...punto(2, 'RESUELTO'),
      categoria: { id: 3, nombre: 'Cordón sin rampa' },
      cantidadVecinos: 1,
      direccion: null,
      fotos: [{ id: 7, url: '/api/fotos/7' }],
    }),
  ),
);

beforeAll(() => servidor.listen());
afterAll(() => servidor.close());
afterEach(() => {
  servidor.resetHandlers();
  pedidos.length = 0;
});

describe('mapa público', () => {
  it('pide los incidentes del rectángulo visible, sin iniciar sesión', async () => {
    renderRuta('/mapa', <PaginaMapa />);

    expect(await screen.findByText('2 incidentes en esta zona')).toBeInTheDocument();
    expect(pedidos[0]?.searchParams.get('bbox')).toBe('-68.1000,-38.9700,-68.0300,-38.9300');
  });

  it('ofrece reportar un problema, también sin sesión', async () => {
    renderRuta('/mapa', <PaginaMapa />);

    expect(await screen.findByRole('link', { name: 'Reportar' })).toHaveAttribute('href', '/reportar');
  });

  it('los filtros actualizan el mapa sin recargar la página', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);
    await screen.findByText('2 incidentes en esta zona');

    await usuario.selectOptions(screen.getByLabelText('Categoría'), 'Luminaria apagada');
    expect(await screen.findByText('0 incidentes en esta zona')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Punto 1' })).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Resuelto' }));
    expect(screen.getByRole('button', { name: 'Resuelto' })).toHaveAttribute('aria-pressed', 'true');
    await usuario.type(screen.getByLabelText('Desde'), '2026-10-01');
    await usuario.type(screen.getByLabelText('Hasta'), '2026-10-05');

    await waitFor(() => {
      const ultimo = pedidos.at(-1)!.searchParams;
      expect(Object.fromEntries(ultimo)).toEqual({
        bbox: '-68.1000,-38.9700,-68.0300,-38.9300',
        categoriaId: '4',
        estado: 'RESUELTO',
        desde: '2026-10-01',
        hasta: '2026-10-05',
      });
    });
  });

  it('vuelve a un día anterior: pide ese día, sin el rango de fechas, y «Ahora» vuelve al mapa de hoy', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);
    await screen.findByText('2 incidentes en esta zona');
    const [ayer, anteayer] = diasAnteriores();

    expect(screen.getByRole('button', { name: 'Ahora' })).toHaveAttribute('aria-pressed', 'true');
    // Los 7 días anteriores, de ayer para atrás.
    expect(screen.getByRole('group', { name: 'Cuándo' }).querySelectorAll('button')).toHaveLength(8);

    await usuario.type(screen.getByLabelText('Desde'), '2026-10-01');
    await usuario.click(screen.getByRole('button', { name: anteayer!.etiqueta }));

    await waitFor(() =>
      expect(Object.fromEntries(pedidos.at(-1)!.searchParams)).toEqual({
        bbox: '-68.1000,-38.9700,-68.0300,-38.9300',
        dia: anteayer!.texto,
      }),
    );
    expect(screen.getByLabelText('Desde')).toBeDisabled();
    expect(screen.getByText(/^Lo que se reportó el /)).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Ayer' }));
    await waitFor(() => expect(pedidos.at(-1)!.searchParams.get('dia')).toBe(ayer!.texto));

    await usuario.click(screen.getByRole('button', { name: 'Ahora' }));
    await waitFor(() => expect(pedidos.at(-1)!.searchParams.has('dia')).toBe(false));
    expect(screen.getByLabelText('Desde')).toBeEnabled();
  });

  it('lo que ya pasó lo avisa', async () => {
    servidor.use(
      http.get('*/api/incidentes/2', () =>
        HttpResponse.json({
          ...punto(2, 'RESUELTO'),
          vigente: false,
          categoria: { id: 3, nombre: 'Cordón sin rampa' },
          cantidadVecinos: 1,
          direccion: null,
          fotos: [],
        }),
      ),
    );
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Punto 2' }));

    const modal = await screen.findByRole('dialog', { name: 'Cordón sin rampa' });
    expect(await within(modal).findByText('Esto ya pasó.')).toBeInTheDocument();
  });

  it('limpiar los filtros vuelve a mostrar todo', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);
    await screen.findByText('2 incidentes en esta zona');

    await usuario.selectOptions(screen.getByLabelText('Categoría'), 'Luminaria apagada');
    await screen.findByText('0 incidentes en esta zona');
    await usuario.click(screen.getByRole('button', { name: 'Limpiar filtros' }));

    expect(await screen.findByText('2 incidentes en esta zona')).toBeInTheDocument();
  });

  it('al tocar un punto en revisión abre la ficha con el estado escrito, los vecinos y las fotos', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Punto 1' }));

    // Todavía no tiene publicaciones verificadas: no hay carrusel que mostrar.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const ficha = await screen.findByRole('complementary', { name: 'Ficha del incidente' });
    expect(await within(ficha).findByRole('heading', { name: 'Cordón sin rampa' })).toBeInTheDocument();
    expect(within(ficha).getByText('En revisión')).toBeInTheDocument();
    expect(within(ficha).getByText('2')).toBeInTheDocument();
    expect(within(ficha).getByText('1 de octubre de 2026')).toBeInTheDocument();
    expect(within(ficha).getByRole('link', { name: 'Ver detalle' })).toHaveAttribute('href', '/incidente/1');
    expect(
      within(ficha)
        .getAllByRole('img')
        .map((foto) => foto.getAttribute('src')),
    ).toEqual(['http://localhost:3000/api/fotos/7', 'http://localhost:3000/api/fotos/8']);

    await usuario.click(within(ficha).getByRole('button', { name: 'Cerrar la ficha' }));
    expect(screen.queryByRole('complementary', { name: 'Ficha del incidente' })).not.toBeInTheDocument();
  });

  it('si el problema no tiene ninguna publicación con foto, abre la ficha en lugar del modal', async () => {
    servidor.use(http.get('*/api/social/incidentes/2/reportes', () => HttpResponse.json({ reportes: [] })));
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Punto 2' }));

    const ficha = await screen.findByRole('complementary', { name: 'Ficha del incidente' });
    expect(await within(ficha).findByText('Resuelto')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('al tocar un punto con publicaciones abre el modal con la foto del vecino, que lleva a su publicación', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Punto 2' }));

    // La ventana se llama como el problema; adentro, solo la foto con su descripción.
    const modal = await screen.findByRole('dialog', { name: 'Cordón sin rampa' });
    const publicacion = await within(modal).findByRole('link', { name: /Ver la publicación de Vecino 1/ });
    expect(publicacion).toHaveAttribute('href', '/reporte/200');
    expect(within(modal).getByText('La rampa está tapada')).toBeInTheDocument();
    // En los tests la API es http://localhost:3000/api (vite.config.ts); en el navegador, /api.
    expect(publicacion.querySelector('img')).toHaveAttribute('src', 'http://localhost:3000/api/fotos/7');

    await usuario.click(within(modal).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('en una zona roja el modal muestra las publicaciones de cada vecino, y desde un pin arranca en la suya', async () => {
    const usuario = userEvent.setup();
    const incendio = { ...punto(3, 'DERIVADO'), categoriaNombre: 'Incendio', cantidadReportes: 3 };
    const reporte = (id: number, minuto: string) => ({
      id,
      incidenteId: 3,
      descripcion: `Humo visto por el vecino ${id}`,
      creadoEn: `2026-10-01T12:${minuto}:00.000Z`,
      autor: { numero: id, nombre: `Vecino ${id}` },
      fotos: [{ id: id * 10, url: `/api/fotos/${id * 10}` }],
      cantidadMeGusta: 2,
      cantidadComentarios: 1,
    });
    servidor.use(
      http.get('*/api/incidentes', () =>
        HttpResponse.json({ incidentes: [punto(1, 'REGISTRADO'), incendio] }),
      ),
      http.get('*/api/incidentes/3', () =>
        HttpResponse.json({
          ...incendio,
          categoria: { id: 9, nombre: 'Incendio' },
          cantidadVecinos: 3,
          direccion: 'Padre Mascardi 51',
          fotos: [],
          derivadoA: { id: 5, nombre: 'Defensa Civil' },
        }),
      ),
      http.get('*/api/social/incidentes/3/reportes', () =>
        HttpResponse.json({ reportes: [reporte(1, '00'), reporte(2, '10'), reporte(3, '20')] }),
      ),
    );
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Punto 3' }));

    // Minimalista: solo las fotos con su descripción. La ventana se llama como el problema.
    const modal = await screen.findByRole('dialog', { name: 'Incendio' });
    const publicaciones = await within(modal).findAllByRole('link', { name: /Ver la publicación de Vecino/ });
    expect(publicaciones.map((p) => p.getAttribute('href'))).toEqual([
      '/reporte/1',
      '/reporte/2',
      '/reporte/3',
    ]);
    expect(within(modal).getByText('Humo visto por el vecino 1')).toBeInTheDocument();
    expect(within(modal).queryByText('Defensa Civil')).not.toBeInTheDocument();
    // Arranca en la primera: es la única que se puede abrir; las de los costados primero vienen al centro.
    expect(publicaciones.map((p) => p.tabIndex)).toEqual([0, -1, -1]);

    await usuario.click(within(modal).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog', { name: 'Incendio' })).not.toBeInTheDocument();

    // Desde el pin de la foto del vecino 2, el carrusel arranca en la suya.
    await usuario.click(screen.getByRole('button', { name: 'Pin de una foto' }));
    const desdeElPin = await screen.findByRole('dialog', { name: 'Incendio' });
    const enOrden = await within(desdeElPin).findAllByRole('link', { name: /Ver la publicación de Vecino/ });
    expect(enOrden.map((p) => p.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('si varios incidentes están en el mismo lugar, muestra la lista y deja abrir cada uno', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);

    await usuario.click(await screen.findByRole('button', { name: 'Grupo superpuesto' }));

    const lista = screen.getByRole('complementary', { name: 'Incidentes en el mismo lugar' });
    expect(
      within(lista).getByRole('heading', { name: '2 incidentes en el mismo lugar' }),
    ).toBeInTheDocument();
    const opciones = within(lista).getAllByRole('button', { name: /Cordón sin rampa/ });
    expect(opciones).toHaveLength(2);
    expect(within(opciones[0]!).getByText('En revisión')).toBeInTheDocument();
    expect(within(opciones[1]!).getByText('Resuelto')).toBeInTheDocument();

    await usuario.click(opciones[0]!);

    // El primero está en revisión: abre su ficha en el lugar de la lista.
    const ficha = await screen.findByRole('complementary', { name: 'Ficha del incidente' });
    expect(await within(ficha).findByText('2')).toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Incidentes en el mismo lugar' }),
    ).not.toBeInTheDocument();
  });

  it('cada estado es un botón con su color y su nombre, que también sirve de referencia', async () => {
    renderRuta('/mapa', <PaginaMapa />);

    const estados = screen.getByRole('group', { name: 'Estado' });
    for (const texto of ['En revisión', 'Verificado', 'Derivado al área', 'En ejecución', 'Resuelto']) {
      expect(within(estados).getByRole('button', { name: texto })).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.getByRole('region', { name: 'Referencias' })).toHaveTextContent('todavía en revisión');
  });

  it('tocar el estado elegido otra vez quita el filtro', async () => {
    const usuario = userEvent.setup();
    renderRuta('/mapa', <PaginaMapa />);
    await screen.findByText('2 incidentes en esta zona');

    await usuario.click(screen.getByRole('button', { name: 'Verificado' }));
    await waitFor(() => expect(pedidos.at(-1)!.searchParams.get('estado')).toBe('VERIFICADO'));
    await usuario.click(screen.getByRole('button', { name: 'Verificado' }));

    await waitFor(() => expect(pedidos.at(-1)!.searchParams.get('estado')).toBeNull());
    expect(screen.getByRole('button', { name: 'Verificado' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('sin nada elegido, el panel explica qué hacer', () => {
    renderRuta('/mapa', <PaginaMapa />);

    expect(screen.getByText(/Tocá un punto del mapa/)).toBeInTheDocument();
  });

  it('sin foco arranca en el centro de Neuquén', async () => {
    renderRuta('/mapa', <PaginaMapa />);

    expect(await screen.findByText('Arranca en el centro de Neuquén')).toBeInTheDocument();
  });

  it('al llegar desde «Ver en el mapa», arranca en el punto del reporte', async () => {
    renderRuta('/mapa', <PaginaMapa />, { foco: { lat: -38.94, lon: -68.07 } });

    expect(await screen.findByText('Arranca en -38.94, -68.07')).toBeInTheDocument();
  });

  it('si el servidor falla, muestra el error y deja reintentar', async () => {
    servidor.use(
      http.get('*/api/incidentes', () =>
        HttpResponse.json(
          { error: { codigo: 'DATOS_INVALIDOS', mensaje: 'Hay datos inválidos' } },
          { status: 400 },
        ),
      ),
    );
    renderRuta('/mapa', <PaginaMapa />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Hay datos inválidos');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});
