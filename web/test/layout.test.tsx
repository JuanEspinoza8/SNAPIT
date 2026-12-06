import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../src/compartido/componentes/Layout.js';
import { ProveedorCliente } from '../src/compartido/red/clienteContexto.js';
import { ProveedorSesion } from '../src/compartido/sesion/sesionContexto.js';
import type { Rol } from '../src/compartido/sesion/usuario.js';

const servidor = setupServer();

beforeAll(() => servidor.listen());
afterAll(() => servidor.close());
afterEach(() => servidor.resetHandlers());

function montar(ruta: string, conSesion?: Rol) {
  const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  servidor.use(http.post('*/api/auth/salir', () => new HttpResponse(null, { status: 204 })));
  if (conSesion) {
    localStorage.setItem('snapit:tokenAcceso', 'acceso');
    localStorage.setItem('snapit:tokenRenovacion', 'renovacion');
    servidor.use(
      http.get('*/api/auth/yo', () =>
        HttpResponse.json({
          usuario: {
            id: 1,
            email: 'x@ejemplo.com',
            nombre: 'Nombre',
            rol: conSesion,
            organismoId: null,
            areaId: null,
          },
        }),
      ),
    );
  }
  return render(
    <QueryClientProvider client={consulta}>
      <ProveedorCliente>
        <ProveedorSesion>
          <MemoryRouter initialEntries={[ruta]}>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<p>Contenido del inicio</p>} />
                <Route path="/salud" element={<p>Contenido de salud</p>} />
                <Route path="/mapa" element={<p>Mapa</p>} />
                <Route path="/bandeja" element={<p>Bandeja</p>} />
                <Route path="/ingreso" element={<p>Pantalla de ingreso</p>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ProveedorSesion>
      </ProveedorCliente>
    </QueryClientProvider>,
  );
}

describe('layout', () => {
  it('sin sesión muestra el encabezado, el pie, el contenido y el acceso a las cuentas', () => {
    montar('/');

    expect(screen.getByRole('link', { name: 'SnapIt, ir al inicio' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/mapa');
    expect(screen.getByRole('link', { name: 'Ingresar' })).toHaveAttribute('href', '/ingreso');
    expect(screen.getByRole('link', { name: 'Registrarse' })).toHaveAttribute('href', '/registro');
    expect(screen.getByText('Contenido del inicio')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent('SnapIt');
  });

  it('un vecino ve sus secciones y no las del operador', async () => {
    montar('/', 'VECINO');

    expect(await screen.findByText('Nombre')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/mapa');
    // Reportar no está en el menú: es el botón del inicio y del mapa.
    expect(screen.queryByRole('link', { name: 'Reportar' })).not.toBeInTheDocument();
    // El perfil, con el nombre del usuario, en el lugar de «Mis reportes» (que quedó dentro del perfil). La
    // etiqueta dice que sus reportes están ahí.
    const perfil = screen.getByRole('link', { name: 'Nombre: tu perfil y tus reportes' });
    expect(perfil).toHaveAttribute('href', '/perfil');
    expect(perfil).toHaveTextContent('Nombre');
    expect(screen.queryByRole('link', { name: 'Mis reportes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bandeja' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Indicadores' })).not.toBeInTheDocument();
  });

  it('un operador ve su bandeja y no las secciones del vecino', async () => {
    montar('/', 'OPERADOR');

    expect(await screen.findByRole('link', { name: 'Bandeja' })).toHaveAttribute('href', '/bandeja');
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/mapa');
    expect(screen.getByRole('link', { name: 'Nombre: tu perfil' })).toHaveAttribute('href', '/perfil');
    expect(screen.getByRole('link', { name: 'Indicadores' })).toHaveAttribute('href', '/indicadores');
    expect(screen.queryByRole('link', { name: 'Reportar' })).not.toBeInTheDocument();
  });

  it('el administrador tiene arriba lo mismo que los demás y lo suyo en la barra lateral', async () => {
    montar('/', 'ADMINISTRADOR');

    const arriba = await screen.findByRole('banner');
    // El header aparece enseguida; sus enlaces, cuando llega la sesión.
    expect(await within(arriba).findByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/mapa');
    expect(within(arriba).getByRole('link', { name: 'Feed' })).toHaveAttribute('href', '/feed');
    expect(within(arriba).getByRole('link', { name: 'Nombre: tu perfil' })).toHaveAttribute(
      'href',
      '/perfil',
    );
    expect(within(arriba).queryByRole('link', { name: 'Bandeja' })).not.toBeInTheDocument();
    expect(within(arriba).queryByRole('link', { name: 'Reportar' })).not.toBeInTheDocument();

    const lateral = screen.getByRole('navigation', { name: 'Administrador' });
    const enlaces = within(lateral)
      .getAllByRole('link')
      .map((enlace) => [enlace.textContent, enlace.getAttribute('href')]);
    expect(enlaces).toEqual([
      ['Bandeja', '/bandeja'],
      ['Revisión', '/revision'],
      ['Incidentes', '/incidentes'],
      ['Indicadores', '/indicadores'],
      ['Usuarios', '/administracion'],
      ['Organismos y áreas', '/administracion/organismos'],
      ['Categorías', '/administracion/categorias'],
      ['Perfiles de movilidad', '/administracion/perfiles'],
      ['Matriz de accesibilidad', '/administracion/matriz'],
      ['Parámetros', '/administracion/parametros'],
    ]);
  });

  it('el administrador colapsa la barra a solo los íconos, y queda así', async () => {
    montar('/', 'ADMINISTRADOR');
    const lateral = await screen.findByRole('navigation', { name: 'Administrador' });

    await userEvent.click(within(lateral).getByRole('button', { name: 'Ocultar el menú del administrador' }));

    expect(
      within(lateral)
        .getAllByRole('link')
        .map((enlace) => enlace.getAttribute('href')),
    ).toEqual(['/bandeja', '/revision', '/incidentes', '/indicadores', '/administracion']);
    // Cada ícono conserva su nombre para el lector de pantalla.
    expect(within(lateral).getByRole('link', { name: 'Bandeja' })).toBeInTheDocument();
    expect(
      within(lateral).getByRole('button', { name: 'Mostrar el menú del administrador' }),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('snapit:barraAdministradorColapsada')).toBe('1');
  });

  it('el operador no tiene barra lateral', async () => {
    montar('/', 'OPERADOR');

    expect(await screen.findByRole('link', { name: 'Bandeja' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Administrador' })).not.toBeInTheDocument();
  });

  it('salir borra la sesión y lleva a la pantalla de ingreso', async () => {
    montar('/', 'VECINO');
    await userEvent.click(await screen.findByRole('button', { name: 'Salir' }));

    expect(localStorage.getItem('snapit:tokenAcceso')).toBeNull();
    expect(localStorage.getItem('snapit:tokenRenovacion')).toBeNull();
    expect(await screen.findByRole('link', { name: 'Ingresar' })).toBeInTheDocument();
    expect(await screen.findByText('Pantalla de ingreso')).toBeInTheDocument();
  });
});
