import { describe, expect, it } from 'vitest';
import { iconoDeCategoria, svgDeCategoria } from '../src/funcionalidades/mapa/iconosCategoria.js';

describe('el ícono de cada categoría en el mapa', () => {
  it.each([
    ['Pozo en la calzada', 'pozo'],
    ['Vereda rota', 'vereda'],
    ['Cordón sin rampa', 'rampa'],
    ['Luminaria apagada', 'luminaria'],
    ['Obra que interrumpe el paso', 'obra'],
    ['Tapa de cámara o alcantarilla', 'tapa'],
    ['Desnivel o escalón en la vereda', 'vereda'],
    ['Obstáculo en la vereda', 'obstáculo'],
    ['Poste dañado o cables colgando', 'cables'],
    ['Árbol o rama caída', 'árbol'],
    ['Rama baja sobre la vereda', 'árbol'],
    ['Raíces que levantan la vereda', 'árbol'],
    ['Desagüe tapado o calle anegada', 'agua'],
    ['Pérdida de agua', 'agua'],
    ['Basura o escombros', 'basura'],
    ['Semáforo que no funciona', 'semáforo'],
    ['Señal de tránsito caída o faltante', 'señal'],
    ['Senda peatonal despintada', 'senda peatonal'],
    // Las que crea un administrador para enterarse de lo que pasa en la ciudad.
    ['Incendio', 'fuego'],
    ['Humo en la zona', 'fuego'],
    ['Choque o accidente', 'auto chocado'],
  ])('«%s» lleva el ícono de %s', (categoria, icono) => {
    expect(iconoDeCategoria(categoria).nombre).toBe(icono);
  });

  it('una categoría que no coincide con ninguna lleva el signo de atención', () => {
    expect(iconoDeCategoria('Otro problema en la vía pública').nombre).toBe('atención');
  });

  it('el svg es de trazo, toma el color del marcador y se oculta al lector de pantalla', () => {
    const svg = svgDeCategoria('Incendio');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('viewBox="0 0 24 24"');
  });
});
