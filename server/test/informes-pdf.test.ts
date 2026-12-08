import { describe, expect, it } from 'vitest';
import { aWinAnsi, generarPdf, type InformeParaPdf, nombreDelPdf } from '../src/modulos/informes/pdf.js';

const informe = (datos: Partial<InformeParaPdf> = {}): InformeParaPdf => ({
  id: 4,
  desde: '2026-10-01',
  hasta: '2026-10-31',
  area: null,
  barrio: null,
  creadoEn: new Date('2026-11-23T17:05:00Z'),
  contenido: '## Estado general\n\nAñadí señalización.',
  metricas: {},
  ...datos,
});

/** Cómo queda un texto dentro del PDF sin comprimir: en WinAnsi (Latin-1 para el castellano), en hexadecimal. */
const enElPdf = (texto: string) => Buffer.from(texto, 'latin1').toString('hex');
const sinComprimir = async (datos: Partial<InformeParaPdf> = {}) =>
  (await generarPdf(informe(datos), { comprimir: false })).toString('latin1');

describe('aWinAnsi', () => {
  it('deja el castellano como está: acentos, eñes, diéresis, signos de apertura, comillas y rayas', () => {
    const texto = 'Ñandú, pingüino: ¿qué? ¡Sí! «citas» “comillas” — raya – guion… 15 % · 3 €';
    expect(aWinAnsi(texto)).toBe(texto);
  });

  it('cambia lo que tiene un equivalente y saca el resto, sin dejar espacios sueltos', () => {
    expect(aWinAnsi('crece → hay ≥ 3 obras 🚧.')).toBe('crece -> hay >= 3 obras.');
    expect(aWinAnsi('a b')).toBe('a b');
    expect(aWinAnsi('漢字 calle')).toBe(' calle');
  });

  it('una tilde escrita como carácter aparte se junta con su letra', () => {
    expect(aWinAnsi('Neuquén')).toBe('Neuquén');
  });
});

describe('nombreDelPdf', () => {
  it('lleva el período', () => {
    expect(nombreDelPdf({ desde: '2026-10-01', hasta: '2026-10-31' })).toBe(
      'informe-2026-10-01-al-2026-10-31.pdf',
    );
  });
});

describe('generarPdf', () => {
  it('es un PDF completo', async () => {
    const pdf = await generarPdf(informe());

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('escribe los acentos y las eñes en la codificación de la fuente', async () => {
    const pdf = await sinComprimir({ barrio: 'Ñandú' });

    expect(pdf).toContain(enElPdf('Añadí señalización.'));
    expect(pdf).toContain(enElPdf('Ñandú'));
  });

  it('el encabezado lleva el período, el área, el barrio, la fecha en hora de Argentina y el organismo', async () => {
    const pdf = await sinComprimir({
      area: { nombre: 'Bacheo' },
      barrio: 'Centro',
      metricas: { filtros: { organismo: 'Organismo' } },
    });

    // El texto puede venir partido por el interletrado: se buscan pedazos sin pares que lo partan.
    expect(pdf).toContain(enElPdf(' del 01/10/2026 al 31/10/2026'));
    expect(pdf).toContain(enElPdf('Bacheo'));
    expect(pdf).toContain(enElPdf('Centro'));
    expect(pdf).toContain(enElPdf('23/11/2026, 14:05'));
    expect(pdf).toContain(enElPdf('Organismo'));
  });

  it('un informe largo ocupa varias páginas', async () => {
    const parrafo = 'Los pozos de la calzada siguen siendo el problema más reportado del período. '.repeat(
      20,
    );
    const pdf = await sinComprimir({ contenido: `## Estado general\n\n${`${parrafo}\n\n`.repeat(12)}` });

    expect(pdf.match(/\/Type \/Page\b/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it('cada página lleva su número y de cuántas es', async () => {
    const pdf = await sinComprimir();

    // Una página de contenido y la del anexo.
    expect(pdf).toContain(enElPdf('1 de 2'));
    expect(pdf).toContain(enElPdf('2 de 2'));
  });

  it('con las métricas como las guarda el servidor, dibuja los números clave y los gráficos', async () => {
    const pdf = await sinComprimir({ contenido: CONTENIDO, metricas: METRICAS });

    // Las tarjetas: el porcentaje de reportes desestimados.
    expect(pdf).toContain(enElPdf('11,5 %'));
    // Las referencias del gráfico por estado, con su cantidad.
    expect(pdf).toContain(enElPdf('(18)'));
    // Por barrio, la mediana viene en `barrio` y no en `nombre`.
    expect(pdf).toContain(enElPdf('Villa Florencia'));
  });

  it('el orden de intervención va en fichas, con los datos del incidente y la justificación', async () => {
    const pdf = await sinComprimir({ contenido: CONTENIDO, metricas: METRICAS });

    // Pedazos que el interletrado no parte.
    expect(pdf).toContain(enElPdf('adre Mascardi 10'));
    expect(pdf).toContain(enElPdf('12 repor'));
    expect(pdf).toContain(enElPdf('lo de inmediato'));
  });

  it('un renglón del orden que no es de un incidente de las métricas va como texto', async () => {
    const pdf = await sinComprimir({
      contenido: '## Orden de intervención\n\nNo hay incidentes abiertos para ordenar.',
      metricas: METRICAS,
    });

    expect(pdf).toContain(enElPdf('y incidentes abier'));
  });
});

// Con la forma con que las guarda informes/servicio.ts.
const METRICAS = {
  filtros: { organismo: 'Organismo' },
  abiertosPorEstado: [
    { estado: 'REGISTRADO', cantidad: 4 },
    { estado: 'DERIVADO', cantidad: 18 },
  ],
  nuevosYResueltosPorSemana: [
    { semana: '2026-10-26', nuevos: 6, resueltos: 2 },
    { semana: '2026-11-02', nuevos: 11, resueltos: 5 },
  ],
  tiempoDeResolucion: {
    porCategoria: [{ id: 1, nombre: 'Pozo', cantidad: 3, medianaDias: 18.5, promedioDias: 20 }],
    porArea: [{ id: 2, nombre: 'Bacheo', cantidad: 3, medianaDias: 18.5, promedioDias: 20 }],
    porBarrio: [{ barrio: 'Villa Florencia', cantidad: 2, medianaDias: 9, promedioDias: 10 }],
  },
  barriosConMasAbiertos: [{ barrio: 'Centro', cantidad: 11 }],
  categoriasFrecuentes: [{ id: 1, nombre: 'Pozo', nuevos: 14, abiertos: 9 }],
  reportesDesestimados: { total: 96, desestimados: 11, porcentaje: 11.5 },
  masPrioritarios: [
    {
      id: 132,
      categoria: 'Incendio',
      area: 'Defensa Civil',
      estado: 'DERIVADO',
      prioridad: 118.4,
      direccion: 'Padre Mascardi 10',
      barrio: 'Centro',
      diasAbierto: 0.1,
      reportes: 12,
    },
  ],
};

// Como lo arma informes/calculo.ts.
const CONTENIDO = [
  '## Estado general',
  'Quedan 22 abiertos.',
  '## Zonas críticas',
  'El Centro.',
  '## Categorías frecuentes',
  'Los pozos.',
  '## Demoras',
  'Los pozos tardan.',
  '## Orden de intervención',
  '1. Incidente #132: Incendio, Padre Mascardi 10 (prioridad 118,4, 0,1 días abierto). Hay que atenderlo de inmediato.',
].join('\n\n');
