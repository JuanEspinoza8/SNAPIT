import PDFDocument from 'pdfkit';
import { ZONA_HORARIA } from '../../compartido/zonaHoraria.js';
import { SECCIONES } from './calculo.js';

/** Lo que el PDF necesita de un informe (la forma de GET /api/informes/:id). */
export interface InformeParaPdf {
  id: number;
  desde: string;
  hasta: string;
  area: { nombre: string } | null;
  barrio: string | null;
  creadoEn: Date;
  contenido: string;
  metricas: unknown;
}

/** Por categoría y por área viene `nombre`; por barrio, `barrio`. */
interface Tiempo {
  nombre?: string;
  barrio?: string;
  cantidad: number;
  medianaDias: number;
  promedioDias: number;
}

interface Prioritario {
  id: number;
  categoria: string;
  direccion: string | null;
  prioridad: number;
  diasAbierto: number;
  reportes: number;
  estado?: string;
  barrio?: string | null;
}

/** Las partes de informe.metricas que se dibujan. Se leen con cuidado: es un JSON guardado. */
interface Metricas {
  filtros?: { organismo?: string };
  abiertosPorEstado?: { estado: string; cantidad: number }[];
  nuevosYResueltosPorSemana?: { semana?: string; nuevos: number; resueltos: number }[];
  tiempoDeResolucion?: { porCategoria?: Tiempo[]; porArea?: Tiempo[]; porBarrio?: Tiempo[] };
  barriosConMasAbiertos?: { barrio: string; cantidad: number }[];
  reportesDesestimados?: { total: number; desestimados: number; porcentaje: number | null };
  categoriasFrecuentes?: { nombre: string; nuevos: number; abiertos: number }[];
  masPrioritarios?: Prioritario[];
}

/** Una lista del JSON guardado, o vacía si no está o no es una lista. */
const lista = <T>(valor: T[] | undefined): T[] => (Array.isArray(valor) ? valor : []);

/*
 * Las fuentes estándar del PDF (Helvetica) usan la codificación WinAnsi: tiene todo el castellano (á, ñ, ü, ¿, «,
 * comillas tipográficas, rayas), pero no cualquier carácter. Lo que la IA escriba fuera de esa tabla se cambia
 * por un equivalente o se saca, para que no salga como un símbolo roto en el visor.
 */
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const EQUIVALENTES: Record<string, string> = {
  '→': '->',
  '←': '<-',
  '≥': '>=',
  '≤': '<=',
  '≠': '!=',
  '≈': '~',
  '−': '-',
  '‐': '-',
  '‑': '-',
  '‒': '-',
  '′': "'",
  '″': '"',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
};

export function aWinAnsi(texto: string) {
  let resultado = '';
  for (const caracter of texto.normalize('NFC')) {
    const codigo = caracter.codePointAt(0)!;
    if (caracter === '\n' || (codigo >= 0x20 && codigo <= 0x7e) || (codigo >= 0xa0 && codigo <= 0xff)) {
      resultado += caracter;
    } else if (WIN_ANSI_EXTRA.includes(caracter)) {
      resultado += caracter;
    } else if (caracter in EQUIVALENTES) {
      resultado += EQUIVALENTES[caracter];
    }
    // El resto (emojis, otros alfabetos, controles) se saca.
  }
  // Sin lo que se sacó no quedan espacios dobles ni un espacio suelto antes de un signo.
  return resultado.replace(/ {2,}/g, ' ').replace(/ ([.,;:!?)])/g, '$1');
}

const dia = (aaaammdd: string) => aaaammdd.split('-').reverse().join('/');
const numero = (valor: number) => valor.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const fechaYHora = (fecha: Date) =>
  new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: ZONA_HORARIA,
  }).format(fecha);
const suma = (valores: number[]) => valores.reduce((total, valor) => total + valor, 0);

/** El nombre del archivo, con el período: informe-2026-10-01-al-2026-10-31.pdf. */
export const nombreDelPdf = (informe: Pick<InformeParaPdf, 'desde' | 'hasta'>) =>
  `informe-${informe.desde}-al-${informe.hasta}.pdf`;

// A4 en puntos. El pie de página va en el margen de abajo, que por eso es más alto.
const ANCHO_PAGINA = 595.28;
const MARGEN = 48;
const PIE = 30;
const ANCHO = ANCHO_PAGINA - 2 * MARGEN;

// Los colores de SnapIt (web/src/compartido/tema/tema.css): negro con el amarillo de acento. Sobre blanco, el
// amarillo de las barras va más oscuro para que se distinga del fondo.
const TINTA = '#171717';
const TEXTO = '#262626';
const GRIS = '#5c5c5c';
const GRIS_CLARO = '#8a8a8a';
const LINEA = '#e5e5e5';
const FONDO = '#f5f5f5';
const ACENTO = '#ffde59';
const ACENTO_BARRA = '#e0b400';
const PELIGRO = '#b42318';
const AVISO = '#c4610a';

// Los abiertos por estado, como se leen en el gráfico y en la tabla, con su color.
const ESTADOS: Record<string, { nombre: string; corto: string; color: string }> = {
  REGISTRADO: { nombre: 'Abiertos en revisión', corto: 'En revisión', color: '#c7c7c7' },
  VERIFICADO: { nombre: 'Verificados, sin derivar', corto: 'Verificado', color: '#8a8a8a' },
  DERIVADO: { nombre: 'Derivados al área', corto: 'Derivado', color: TINTA },
  EN_EJECUCION: { nombre: 'En ejecución', corto: 'En ejecución', color: ACENTO_BARRA },
};

/** El color del borde de cada incidente en el orden de intervención, según su prioridad (de 0 a 100 o más). */
const colorPrioridad = (prioridad: number) =>
  prioridad >= 70 ? PELIGRO : prioridad >= 40 ? AVISO : GRIS_CLARO;

type Documento = InstanceType<typeof PDFDocument>;

/** Si lo que sigue no entra en lo que queda de la página, empieza otra. */
function asegurar(doc: Documento, alto: number) {
  if (doc.y + alto > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.x = MARGEN;
}

/** El rótulo de un gráfico: chico, en mayúsculas y gris. */
function rotulo(doc: Documento, texto: string, y = doc.y) {
  doc
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor(GRIS)
    .text(aWinAnsi(texto.toUpperCase()), MARGEN, y, { characterSpacing: 0.6, lineBreak: false });
  doc.y = y + 14;
}

/** Las referencias de colores de un gráfico, en renglones que no se pasan del ancho. */
function leyenda(doc: Documento, items: { texto: string; color: string }[], y = doc.y) {
  doc.font('Helvetica').fontSize(8);
  let x = MARGEN;
  let renglon = y;
  for (const { texto, color } of items) {
    const ancho = 12 + doc.widthOfString(aWinAnsi(texto)) + 16;
    if (x + ancho > MARGEN + ANCHO) {
      x = MARGEN;
      renglon += 13;
    }
    doc.rect(x, renglon + 1, 8, 8).fill(color);
    doc.fillColor(GRIS).text(aWinAnsi(texto), x + 12, renglon, { lineBreak: false });
    x += ancho;
  }
  doc.y = renglon + 18;
  doc.x = MARGEN;
}

/** La franja de arriba de la primera página: qué es, de qué período y con qué filtros. */
function cabecera(doc: Documento, informe: InformeParaPdf, metricas: Metricas) {
  const alto = 108;
  doc.rect(0, 0, doc.page.width, alto).fill(TINTA);
  doc.rect(0, alto, doc.page.width, 4).fill(ACENTO);

  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor(ACENTO)
    .text('SNAPIT  ·  INFORME CON IA', MARGEN, 30, { characterSpacing: 1.2, lineBreak: false });
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#bdbdbd')
    .text(`Informe #${informe.id}`, MARGEN, 30, { width: ANCHO, align: 'right', lineBreak: false });
  doc
    .font('Helvetica-Bold')
    .fontSize(22)
    .fillColor('white')
    .text('Informe de estado y prioridades', MARGEN, 46, { lineBreak: false });
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor('#d4d4d4')
    .text(aWinAnsi(`Período: del ${dia(informe.desde)} al ${dia(informe.hasta)}`), MARGEN, 77, {
      lineBreak: false,
    });

  const datos: [string, string][] = [
    ['Organismo', metricas.filtros?.organismo ?? '—'],
    ['Área', informe.area?.nombre ?? 'Todas'],
    ['Barrio', informe.barrio ?? 'Todos'],
    ['Generado', fechaYHora(informe.creadoEn)],
  ];
  const y = alto + 20;
  const columna = ANCHO / datos.length;
  let altoValores = 0;
  datos.forEach(([etiqueta, valor], i) => {
    const x = MARGEN + i * columna;
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(GRIS)
      .text(aWinAnsi(etiqueta.toUpperCase()), x, y, { characterSpacing: 0.8, lineBreak: false });
    doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO);
    const texto = aWinAnsi(valor);
    altoValores = Math.max(altoValores, doc.heightOfString(texto, { width: columna - 12 }));
    doc.text(texto, x, y + 11, { width: columna - 12 });
  });
  doc.y = y + 11 + altoValores + 18;
  doc.x = MARGEN;
}

/** Cuatro tarjetas con los números del período, para leer el estado de un vistazo. */
function numerosClave(doc: Documento, metricas: Metricas) {
  const estados = lista(metricas.abiertosPorEstado);
  const semanas = lista(metricas.nuevosYResueltosPorSemana);
  const reportes = metricas.reportesDesestimados;
  if (estados.length === 0 && semanas.length === 0 && !reportes) return;

  const nuevos = suma(semanas.map((s) => s.nuevos));
  const resueltos = suma(semanas.map((s) => s.resueltos));
  const balance = nuevos - resueltos;
  const tarjetas = [
    {
      valor: String(suma(estados.map((e) => e.cantidad))),
      titulo: 'Abiertos',
      nota: 'de los reportados en el período',
    },
    { valor: String(nuevos), titulo: 'Incidentes nuevos', nota: `en ${semanas.length} semanas` },
    {
      valor: String(resueltos),
      titulo: 'Resueltos',
      nota:
        balance > 0
          ? `entraron ${balance} más de los que se resolvieron`
          : balance < 0
            ? `se resolvieron ${-balance} más de los que entraron`
            : 'tantos como los que entraron',
    },
    {
      valor: reportes?.porcentaje == null ? '—' : `${numero(reportes.porcentaje)} %`,
      titulo: 'Reportes desestimados',
      nota: reportes ? `${reportes.desestimados} de ${reportes.total} reportes recibidos` : 'sin datos',
    },
  ];

  const separacion = 10;
  const ancho = (ANCHO - separacion * (tarjetas.length - 1)) / tarjetas.length;
  const alto = 76;
  const y = doc.y;
  tarjetas.forEach(({ valor, titulo, nota }, i) => {
    const x = MARGEN + i * (ancho + separacion);
    doc.save().roundedRect(x, y, ancho, alto, 6).clip();
    doc.rect(x, y, ancho, alto).fill(FONDO);
    doc.rect(x, y, 3, alto).fill(ACENTO_BARRA);
    doc.restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(21)
      .fillColor(TINTA)
      .text(aWinAnsi(valor), x + 12, y + 10, {
        width: ancho - 20,
        lineBreak: false,
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(TEXTO)
      .text(aWinAnsi(titulo), x + 12, y + 37, {
        width: ancho - 20,
        lineBreak: false,
      });
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(GRIS)
      .text(aWinAnsi(nota), x + 12, y + 49, {
        width: ancho - 20,
        height: alto - 52,
        ellipsis: true,
      });
  });
  doc.y = y + alto + 22;
  doc.x = MARGEN;
}

function tituloSeccion(doc: Documento, texto: string) {
  asegurar(doc, 80);
  const y = doc.y + 4;
  doc.rect(MARGEN, y + 1, 4, 15).fill(ACENTO_BARRA);
  doc
    .font('Helvetica-Bold')
    .fontSize(13.5)
    .fillColor(TINTA)
    .text(aWinAnsi(texto), MARGEN + 12, y, {
      lineBreak: false,
    });
  doc.y = y + 26;
  doc.x = MARGEN;
}

function parrafos(doc: Documento, texto: string) {
  for (const parrafo of texto.split(/\n+/)) {
    if (!parrafo.trim()) continue;
    doc.font('Helvetica').fontSize(10).fillColor(TEXTO);
    doc.text(aWinAnsi(parrafo.trim()), MARGEN, doc.y, { width: ANCHO, lineGap: 2.5 });
    doc.moveDown(0.5);
  }
  doc.moveDown(0.3);
}

/** Los abiertos repartidos por estado, en una sola barra, con sus referencias. */
function barraDeEstados(doc: Documento, estados: { estado: string; cantidad: number }[]) {
  const conAlgo = estados.filter((e) => e.cantidad > 0);
  const total = suma(conAlgo.map((e) => e.cantidad));
  if (total === 0) return;
  asegurar(doc, 64);
  rotulo(doc, 'Abiertos según su estado');
  const y = doc.y;
  const alto = 18;
  let x = MARGEN;
  doc.save().roundedRect(MARGEN, y, ANCHO, alto, 4).clip();
  for (const { estado, cantidad } of conAlgo) {
    const ancho = (ANCHO * cantidad) / total;
    const color = ESTADOS[estado]?.color ?? GRIS_CLARO;
    doc.rect(x, y, ancho, alto).fill(color);
    if (ancho > 20) {
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(color === TINTA || color === '#8a8a8a' ? 'white' : TINTA)
        .text(String(cantidad), x, y + 5, { width: ancho, align: 'center', lineBreak: false });
    }
    x += ancho;
  }
  doc.restore();
  leyenda(
    doc,
    conAlgo.map(({ estado, cantidad }) => ({
      texto: `${ESTADOS[estado]?.nombre ?? estado} (${cantidad})`,
      color: ESTADOS[estado]?.color ?? GRIS_CLARO,
    })),
    y + alto + 7,
  );
  doc.moveDown(0.4);
}

/** Nuevos contra resueltos, una pareja de columnas por semana. */
function columnasPorSemana(
  doc: Documento,
  semanas: { semana?: string; nuevos: number; resueltos: number }[],
) {
  if (semanas.length === 0) return;
  const altoGrafico = 96;
  asegurar(doc, altoGrafico + 64);
  rotulo(doc, 'Nuevos y resueltos por semana (desde el lunes)');
  const arriba = doc.y + 10;
  const base = arriba + altoGrafico;
  const maximo = Math.max(1, ...semanas.flatMap((s) => [s.nuevos, s.resueltos]));
  const grupo = ANCHO / semanas.length;
  const ancho = Math.min(16, grupo * 0.32);
  // Con muchas semanas no entran todas las fechas ni los valores: una fecha cada tanto y sin valores.
  const cadaCuantas = Math.ceil(semanas.length / 12);
  const conValores = semanas.length <= 12;

  doc
    .moveTo(MARGEN, base)
    .lineTo(MARGEN + ANCHO, base)
    .strokeColor(LINEA)
    .lineWidth(0.8)
    .stroke();
  semanas.forEach(({ semana, nuevos, resueltos }, i) => {
    const centro = MARGEN + grupo * i + grupo / 2;
    const columnas: [number, number, string][] = [
      [nuevos, centro - ancho - 1, TINTA],
      [resueltos, centro + 1, ACENTO_BARRA],
    ];
    for (const [valor, x, color] of columnas) {
      const alto = (altoGrafico * valor) / maximo;
      if (alto > 0) doc.rect(x, base - alto, ancho, alto).fill(color);
      if (conValores) {
        doc
          .font('Helvetica')
          .fontSize(7)
          .fillColor(GRIS)
          .text(String(valor), x - 6, base - alto - 10, {
            width: ancho + 12,
            align: 'center',
            lineBreak: false,
          });
      }
    }
    if (i % cadaCuantas === 0) {
      const etiqueta = semana ? dia(String(semana).slice(0, 10)).slice(0, 5) : `S${i + 1}`;
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(GRIS)
        .text(etiqueta, centro - grupo / 2, base + 5, { width: grupo, align: 'center', lineBreak: false });
    }
  });
  leyenda(
    doc,
    [
      { texto: 'Nuevos', color: TINTA },
      { texto: 'Resueltos', color: ACENTO_BARRA },
    ],
    base + 20,
  );
  doc.moveDown(0.4);
}

interface FilaBarras {
  etiqueta: string;
  valores: number[];
}

/** Barras horizontales: una fila por elemento y, si hay varias series, una barra de cada una. */
function barras(
  doc: Documento,
  titulo: string,
  filas: FilaBarras[],
  series: { nombre: string; color: string }[],
  sufijo = '',
) {
  if (filas.length === 0) return;
  const anchoEtiqueta = 150;
  const anchoBarras = ANCHO - anchoEtiqueta - 50;
  const altoBarra = 9;
  const altoFila = series.length * altoBarra + (series.length - 1) * 2 + 8;
  const maximo = Math.max(1, ...filas.flatMap((f) => f.valores));

  asegurar(doc, 30 + Math.min(filas.length, 3) * altoFila);
  rotulo(doc, titulo);
  for (const { etiqueta, valores } of filas) {
    asegurar(doc, altoFila);
    const y = doc.y;
    const altoBarras = altoFila - 8;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(TEXTO)
      .text(aWinAnsi(String(etiqueta ?? '')), MARGEN, y + altoBarras / 2 - 4.5, {
        width: anchoEtiqueta - 10,
        height: 11,
        ellipsis: true,
        lineBreak: false,
      });
    series.forEach(({ color }, j) => {
      const valor = valores[j] ?? 0;
      const ancho = (anchoBarras * valor) / maximo;
      const yBarra = y + j * (altoBarra + 2);
      if (valor > 0) doc.rect(MARGEN + anchoEtiqueta, yBarra, Math.max(ancho, 1.5), altoBarra).fill(color);
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(GRIS)
        .text(`${numero(valor)}${sufijo}`, MARGEN + anchoEtiqueta + ancho + 4, yBarra + 1, {
          lineBreak: false,
        });
    });
    doc.y = y + altoFila;
    doc.x = MARGEN;
  }
  if (series.length > 1)
    leyenda(
      doc,
      series.map(({ nombre, color }) => ({ texto: nombre, color })),
      doc.y + 2,
    );
  doc.moveDown(0.6);
}

// Cómo arma cada renglón del orden de intervención informes/calculo.ts (describir): «1. Incidente #12: Pozo en
// la calzada, Lanín 200 (prioridad 80, 3 días abierto). Justificación».
const RENGLON_DEL_ORDEN = /^(\d+)\.\s+Incidente #(\d+):.*?días abierto\)\.\s*(.*)$/;

/** El orden de intervención: una ficha por incidente con sus datos y por qué va en ese lugar. */
function ordenDeIntervencion(doc: Documento, texto: string, prioritarios: Prioritario[]) {
  const porId = new Map(prioritarios.map((incidente) => [incidente.id, incidente]));
  const hayFichas = texto.split('\n').some((renglon) => {
    const partes = renglon.match(RENGLON_DEL_ORDEN);
    return partes && porId.has(Number(partes[2]));
  });
  if (hayFichas) {
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(GRIS)
      .text(
        'El borde indica la prioridad: rojo, 70 o más; naranja, de 40 a 70; gris, menos de 40.',
        MARGEN,
        doc.y,
        {
          width: ANCHO,
        },
      );
    doc.moveDown(0.6);
  }
  for (const renglon of texto.split('\n')) {
    const partes = renglon.match(RENGLON_DEL_ORDEN);
    const incidente = partes ? porId.get(Number(partes[2])) : undefined;
    if (partes && incidente) ficha(doc, Number(partes[1]), incidente, partes[3]!.trim());
    else parrafos(doc, renglon);
  }
  doc.moveDown(0.3);
}

function ficha(doc: Documento, puesto: number, incidente: Prioritario, justificacion: string) {
  const relleno = 11;
  const xTexto = MARGEN + 46;
  const anchoTexto = ANCHO - 46 - relleno;
  const titulo = aWinAnsi(`${incidente.categoria} · ${incidente.direccion ?? 'Sin dirección todavía'}`);
  const datos = aWinAnsi(
    [
      `Prioridad ${numero(incidente.prioridad)}`,
      `${numero(incidente.diasAbierto)} ${incidente.diasAbierto === 1 ? 'día' : 'días'} abierto`,
      `${incidente.reportes} ${incidente.reportes === 1 ? 'reporte' : 'reportes'}`,
      incidente.estado && (ESTADOS[incidente.estado]?.corto ?? incidente.estado),
      incidente.barrio,
    ]
      .filter(Boolean)
      .join('   ·   '),
  );
  const motivo = aWinAnsi(justificacion);

  doc.font('Helvetica-Bold').fontSize(10.5);
  const altoTitulo = doc.heightOfString(titulo, { width: anchoTexto });
  doc.font('Helvetica').fontSize(8.5);
  const altoDatos = doc.heightOfString(datos, { width: anchoTexto });
  doc.font('Helvetica').fontSize(9.5);
  const altoMotivo = motivo ? doc.heightOfString(motivo, { width: anchoTexto, lineGap: 1.5 }) : 0;
  const alto = relleno + altoTitulo + 3 + altoDatos + (motivo ? 6 + altoMotivo : 0) + relleno;

  asegurar(doc, alto + 8);
  const y = doc.y;
  doc.save().roundedRect(MARGEN, y, ANCHO, alto, 6).clip();
  doc.rect(MARGEN, y, ANCHO, alto).fill(FONDO);
  doc.rect(MARGEN, y, 4, alto).fill(colorPrioridad(incidente.prioridad));
  doc.restore();

  doc.circle(MARGEN + 25, y + relleno + 9, 11).fill(TINTA);
  doc
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor(ACENTO)
    .text(String(puesto), MARGEN + 14, y + relleno + 4.5, { width: 22, align: 'center', lineBreak: false });

  let yTexto = y + relleno;
  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor(TINTA)
    .text(titulo, xTexto, yTexto, { width: anchoTexto });
  yTexto += altoTitulo + 3;
  doc.font('Helvetica').fontSize(8.5).fillColor(GRIS).text(datos, xTexto, yTexto, { width: anchoTexto });
  yTexto += altoDatos + 6;
  if (motivo) {
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(TEXTO)
      .text(motivo, xTexto, yTexto, { width: anchoTexto, lineGap: 1.5 });
  }
  doc.y = y + alto + 8;
  doc.x = MARGEN;
}

/** El gráfico que acompaña a cada sección, con los mismos números que leyó la IA. */
function graficosDe(doc: Documento, titulo: string | null, metricas: Metricas) {
  switch (titulo) {
    case SECCIONES.estadoGeneral:
      barraDeEstados(doc, lista(metricas.abiertosPorEstado));
      columnasPorSemana(doc, lista(metricas.nuevosYResueltosPorSemana));
      return;
    case SECCIONES.zonasCriticas:
      barras(
        doc,
        'Abiertos por barrio',
        lista(metricas.barriosConMasAbiertos)
          .slice(0, 8)
          .map((b) => ({ etiqueta: b.barrio, valores: [b.cantidad] })),
        [{ nombre: 'Abiertos', color: TINTA }],
      );
      return;
    case SECCIONES.categoriasFrecuentes:
      barras(
        doc,
        'Incidentes nuevos por categoría',
        lista(metricas.categoriasFrecuentes)
          .slice(0, 8)
          .map((c) => ({ etiqueta: c.nombre, valores: [c.nuevos, c.abiertos] })),
        [
          { nombre: 'Nuevos en el período', color: TINTA },
          { nombre: 'De esos, siguen abiertos', color: ACENTO_BARRA },
        ],
      );
      return;
    case SECCIONES.demoras: {
      const tiempos = metricas.tiempoDeResolucion ?? {};
      const comoFilas = (filas: Tiempo[] | undefined) =>
        lista(filas)
          .slice(0, 6)
          .map((t) => ({ etiqueta: t.nombre ?? t.barrio ?? '', valores: [t.medianaDias] }));
      barras(
        doc,
        'Mediana de días hasta resolverse, por categoría',
        comoFilas(tiempos.porCategoria),
        [{ nombre: 'Mediana', color: TINTA }],
        ' d',
      );
      barras(
        doc,
        'Mediana de días hasta resolverse, por barrio',
        comoFilas(tiempos.porBarrio),
        [{ nombre: 'Mediana', color: ACENTO_BARRA }],
        ' d',
      );
      return;
    }
  }
}

/** El contenido: cada `## Título` es una sección, con su texto y, si tiene, su gráfico. */
function contenido(doc: Documento, texto: string, metricas: Metricas) {
  // El primer pedazo es lo que hay antes del primer «## »: sin título, y vacío si el contenido empieza con uno.
  for (const [i, bloque] of texto.split(/^## /m).entries()) {
    if (!bloque.trim()) continue;
    const [primera, ...resto] = bloque.split('\n');
    const titulo = i > 0 ? primera!.trim() : null;
    const cuerpo = i > 0 ? resto.join('\n').trim() : bloque.trim();

    if (titulo) tituloSeccion(doc, titulo);
    if (titulo === SECCIONES.ordenDeIntervencion) {
      ordenDeIntervencion(doc, cuerpo, lista(metricas.masPrioritarios));
      continue;
    }
    parrafos(doc, cuerpo);
    graficosDe(doc, titulo, metricas);
  }
}

type Columna = { titulo: string; ancho: number; alinear?: 'left' | 'right' };

/** Una tabla simple: encabezado sombreado y una fila por elemento, que salta de página si no entra. */
function tabla(doc: Documento, columnas: Columna[], filas: string[][]) {
  const anchoTotal = suma(columnas.map((c) => c.ancho));
  const fila = (celdas: string[], encabezado: boolean) => {
    doc.font(encabezado ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    const alto = Math.max(
      ...celdas.map((celda, i) => doc.heightOfString(aWinAnsi(celda), { width: columnas[i]!.ancho - 8 })),
    );
    asegurar(doc, alto + 8);
    const y = doc.y;
    if (encabezado) doc.rect(MARGEN, y - 3, anchoTotal, alto + 7).fill(FONDO);
    doc.fillColor(encabezado ? TINTA : TEXTO);
    let x = MARGEN;
    celdas.forEach((celda, i) => {
      const { ancho, alinear = 'left' } = columnas[i]!;
      doc.text(aWinAnsi(celda), x + 4, y, { width: ancho - 8, align: alinear });
      x += ancho;
    });
    doc.x = MARGEN;
    doc.y = y + alto + 5;
    doc
      .moveTo(MARGEN, doc.y - 1)
      .lineTo(MARGEN + anchoTotal, doc.y - 1)
      .strokeColor(LINEA)
      .lineWidth(0.5)
      .stroke();
    doc.y += 2;
  };
  fila(
    columnas.map((c) => c.titulo),
    true,
  );
  for (const celdas of filas) fila(celdas, false);
  doc.moveDown(0.8);
}

function subtitulo(doc: Documento, texto: string) {
  asegurar(doc, 60);
  doc.x = MARGEN;
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(11).fillColor(TINTA).text(aWinAnsi(texto));
  doc.moveDown(0.3);
}

/** Al final, los números tal como se le pasaron a la IA, para controlar lo que escribió. */
function anexo(doc: Documento, metricas: Metricas) {
  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(15).fillColor(TINTA).text('Anexo: métricas del período');
  doc.font('Helvetica').fontSize(9).fillColor(GRIS);
  doc.text(aWinAnsi('Los números que calculó el sistema y se le pasaron a la IA para escribir el informe.'));
  doc.fillColor(TEXTO);

  const semanas = lista(metricas.nuevosYResueltosPorSemana);
  const reportes = metricas.reportesDesestimados;
  const resumen: string[][] = [
    ...lista(metricas.abiertosPorEstado).map(({ estado, cantidad }) => [
      ESTADOS[estado]?.nombre ?? estado,
      String(cantidad),
    ]),
    ['Incidentes nuevos', String(suma(semanas.map((s) => s.nuevos)))],
    ['Incidentes resueltos', String(suma(semanas.map((s) => s.resueltos)))],
  ];
  if (reportes) {
    resumen.push(['Reportes recibidos', String(reportes.total)]);
    resumen.push([
      'Reportes desestimados',
      `${reportes.desestimados}${reportes.porcentaje === null ? '' : ` (${numero(reportes.porcentaje)} %)`}`,
    ]);
  }
  subtitulo(doc, 'Resumen');
  tabla(
    doc,
    [
      { titulo: 'Indicador', ancho: 300 },
      { titulo: 'Valor', ancho: 100, alinear: 'right' },
    ],
    resumen,
  );

  const categorias = lista(metricas.categoriasFrecuentes);
  if (categorias.length > 0) {
    subtitulo(doc, 'Categorías más frecuentes');
    tabla(
      doc,
      [
        { titulo: 'Categoría', ancho: 300 },
        { titulo: 'Nuevos', ancho: 80, alinear: 'right' },
        { titulo: 'Siguen abiertos', ancho: 100, alinear: 'right' },
      ],
      categorias.map((c) => [c.nombre, String(c.nuevos), String(c.abiertos)]),
    );
  }

  const prioritarios = lista(metricas.masPrioritarios);
  if (prioritarios.length > 0) {
    subtitulo(doc, 'Incidentes abiertos más prioritarios');
    tabla(
      doc,
      [
        { titulo: '#', ancho: 40 },
        { titulo: 'Categoría', ancho: 120 },
        { titulo: 'Dirección', ancho: 170 },
        { titulo: 'Prioridad', ancho: 60, alinear: 'right' },
        { titulo: 'Días', ancho: 45, alinear: 'right' },
        { titulo: 'Reportes', ancho: 60, alinear: 'right' },
      ],
      prioritarios.map((p) => [
        String(p.id),
        p.categoria,
        p.direccion ?? 'Sin dirección',
        numero(p.prioridad),
        numero(p.diasAbierto),
        String(p.reportes),
      ]),
    );
  }
}

/** En cada página: de qué informe es, que lo redactó la IA y el número de página. */
function pies(doc: Documento, informe: InformeParaPdf) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    // Se escribe dentro del margen de abajo: sin bajarlo a 0, pdfkit agregaría una página.
    const margen = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGEN + 4;
    doc
      .moveTo(MARGEN, y - 8)
      .lineTo(MARGEN + ANCHO, y - 8)
      .strokeColor(LINEA)
      .lineWidth(0.5)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(GRIS_CLARO)
      .text(
        aWinAnsi(
          `SnapIt · Informe #${informe.id} · ${dia(informe.desde)} al ${dia(informe.hasta)} · Redactado con IA a partir de métricas calculadas por el sistema`,
        ),
        MARGEN,
        y,
        { width: ANCHO - 70, lineBreak: false },
      );
    doc.text(`Página ${i - start + 1} de ${count}`, MARGEN, y, {
      width: ANCHO,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = margen;
  }
}

/**
 * El PDF del informe (F14): la franja con el período y los filtros, los números clave, cada sección con su texto
 * y su gráfico, el orden de intervención en fichas y, al final, el anexo con las métricas. Todas las páginas
 * llevan pie con el número de página.
 */
export function generarPdf(informe: InformeParaPdf, opciones: { comprimir?: boolean } = {}) {
  const metricas = (informe.metricas ?? {}) as Metricas;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGEN, left: MARGEN, right: MARGEN, bottom: MARGEN + PIE },
    bufferPages: true,
    compress: opciones.comprimir ?? true,
    info: {
      Title: aWinAnsi(`Informe de estado y prioridades ${dia(informe.desde)} - ${dia(informe.hasta)}`),
      Author: 'SnapIt',
      CreationDate: informe.creadoEn,
    },
  });

  const partes: Buffer[] = [];
  const listo = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });

  cabecera(doc, informe, metricas);
  numerosClave(doc, metricas);
  contenido(doc, informe.contenido, metricas);
  anexo(doc, metricas);
  pies(doc, informe);
  doc.end();
  return listo;
}
