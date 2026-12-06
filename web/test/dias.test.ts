import { describe, expect, it } from 'vitest';
import { diasAnteriores, nombreDelDia } from '../src/funcionalidades/mapa/dias.js';

describe('los días a los que se vuelve en el mapa', () => {
  it('son los 7 anteriores, de ayer para atrás, en hora de Argentina', () => {
    // 3 de diciembre a la 1 de la madrugada en UTC: en Argentina todavía es el 2 a la noche.
    const dias = diasAnteriores(new Date('2026-12-03T01:00:00Z'));

    expect(dias.map((dia) => dia.texto)).toEqual([
      '2026-12-01',
      '2026-11-30',
      '2026-11-29',
      '2026-11-28',
      '2026-11-27',
      '2026-11-26',
      '2026-11-25',
    ]);
    expect(dias[0]!.etiqueta).toBe('Ayer');
    expect(dias[1]!.etiqueta).toMatch(/^lun 30$/i);
  });

  it('el nombre del día, para decir de cuándo es el mapa', () => {
    expect(nombreDelDia('2026-11-26')).toMatch(/jueves,? 26 de noviembre/);
  });
});
