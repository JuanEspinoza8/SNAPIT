import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/compartido/prisma.js';
import { cargarDemo } from '../src/semilla/cargarDemo.js';
import { borrarReportesDe, crearOrganismoDePrueba, crearUsuario } from './apoyo.js';
import { EXIF_DE_PRUEBA, fotoUnica, jpegConExif, jpegSinExif } from './imagenes.js';

vi.mock('../src/modulos/geocodificacion/servicio.js', () => ({ completarDireccionSinEsperar: vi.fn() }));

let carpeta: string;
const vecinos: number[] = [];
// Una categoría y vecinos propios: así los reportes no se agrupan ni se cruzan con los de otros tests.
let categoria: string;
let ana: string;
let bruno: string;

beforeAll(async () => {
  categoria = (await crearOrganismoDePrueba()).categoria.nombre;
  const [a, b] = await Promise.all([crearUsuario(), crearUsuario()]);
  vecinos.push(a.id, b.id);
  [ana, bruno] = [a.email, b.email];
  carpeta = await mkdtemp(path.join(os.tmpdir(), 'snapit-demo-'));
  await writeFile(path.join(carpeta, 'en-el-lugar.jpg'), await fotoUnica(jpegConExif()));
  await writeFile(path.join(carpeta, 'sin-gps.jpg'), await fotoUnica(jpegSinExif()));
});

afterAll(async () => {
  await borrarReportesDe(vecinos);
  await rm(carpeta, { recursive: true, force: true });
});

const manifiesto = (contenido: unknown) =>
  writeFile(path.join(carpeta, 'demo.json'), JSON.stringify(contenido));

describe('reportes para la demo', () => {
  it('carga cada foto como un reporte pendiente, con el punto de su EXIF o del manifiesto', async () => {
    await manifiesto([
      // La categoría, sin importar mayúsculas.
      { foto: 'en-el-lugar.jpg', categoria: categoria.toUpperCase(), gravedad: 'GRAVE', vecino: ana },
      { foto: 'sin-gps.jpg', categoria, gravedad: 'LEVE', vecino: bruno, lat: -38.96, lon: -68.07 },
    ]);

    const resultados = await cargarDemo(carpeta);

    expect(resultados.map((r) => [r.vecino, r.punto, r.estadoVerificacion])).toEqual([
      [ana, 'la foto', 'PENDIENTE_REVISION'],
      [bruno, 'demo.json', 'PENDIENTE_REVISION'],
    ]);
    const guardados = await prisma.reporte.findMany({
      where: { id: { in: resultados.map((r) => r.id) } },
      orderBy: { id: 'asc' },
    });
    expect(guardados.map((r) => r.severidadDeclarada)).toEqual(['GRAVE', 'LEVE']);
    // La foto con GPS queda en su punto: el control de ubicación se cumple.
    const ubicacion = await prisma.senalVerificacion.findFirstOrThrow({
      where: { reporteId: resultados[0]!.id, tipo: 'EXIF_COINCIDE' },
    });
    expect(Number(ubicacion.valor)).toBe(1);
    const [punto] = await prisma.$queryRaw<{ lat: number }[]>`
      SELECT ST_Y(ubicacion::geometry) AS lat FROM reporte WHERE id = ${resultados[0]!.id}`;
    expect(punto!.lat).toBeCloseTo(EXIF_DE_PRUEBA.latitud, 5);
  });

  it('un hecho de días anteriores: queda publicado, en su fecha, agrupado y ya caducado', async () => {
    // Un incendio: dura un día.
    const { categoria: incendio } = await crearOrganismoDePrueba();
    await prisma.categoria.update({
      where: { id: incendio.id },
      data: { tipoVigenciaDefault: 'TEMPORAL', diasCaducidadDefault: 1 },
    });
    vecinos.push((await crearUsuario({ rol: 'ADMINISTRADOR' })).id);
    await writeFile(path.join(carpeta, 'humo.jpg'), await fotoUnica(jpegSinExif()));
    const lugar = { lat: -38.9705, lon: -68.0802 };
    await manifiesto([
      {
        foto: 'sin-gps.jpg',
        categoria: incendio.nombre,
        gravedad: 'GRAVE',
        vecino: ana,
        ...lugar,
        haceDias: 2,
        hora: '18:30',
        publicado: true,
      },
      {
        foto: 'humo.jpg',
        categoria: incendio.nombre,
        gravedad: 'GRAVE',
        vecino: bruno,
        ...lugar,
        haceDias: 2,
        hora: '18:45',
        publicado: true,
      },
    ]);

    const resultados = await cargarDemo(carpeta);

    // Las dos fotos son del mismo incendio.
    expect(resultados[0]!.incidenteId).not.toBeNull();
    expect(resultados[1]!.incidenteId).toBe(resultados[0]!.incidenteId);
    const reportes = await prisma.reporte.findMany({
      where: { id: { in: resultados.map((r) => r.id) } },
      orderBy: { id: 'asc' },
    });
    expect(reportes.map((r) => r.estadoVerificacion)).toEqual(['VERIFICADO', 'VERIFICADO']);
    const haceDosDias = new Date(Date.now() - 3 * 3_600_000 - 2 * 86_400_000).toISOString().slice(0, 10);
    expect(reportes[0]!.registradoEn).toEqual(new Date(`${haceDosDias}T18:30:00-03:00`));

    const incidente = await prisma.incidente.findUniqueOrThrow({
      where: { id: resultados[0]!.incidenteId! },
    });
    expect(incidente.primerReporteEn).toEqual(new Date(`${haceDosDias}T18:30:00-03:00`));
    expect(incidente.vigenteHasta!.getTime()).toBe(
      new Date(`${haceDosDias}T18:30:00-03:00`).getTime() + 86_400_000,
    );
    // Ya venció: salió del mapa de hoy y queda para consultar ese día.
    expect(incidente.caducadoEn).not.toBeNull();
    // Al publicarlo se derivó solo al área de su categoría.
    expect(incidente.estado).toBe('DERIVADO');
  });

  it('un hecho que está pasando: vecinos propios, la foto con el EXIF del reporte, comentarios y me gusta', async () => {
    const sufijo = Date.now();
    const lucia = `lucia.${sufijo}@snapit.test`;
    const marcos = `marcos.${sufijo}@snapit.test`;
    // Una foto sin EXIF: el seeder le escribe la fecha y el punto del reporte.
    await writeFile(path.join(carpeta, 'humo-ahora.jpg'), await fotoUnica(jpegSinExif()));
    const lugar = { lat: -38.954577, lon: -68.095498 };
    await manifiesto({
      vecinos: [
        { email: lucia, nombre: 'Lucía Ferreyra' },
        { email: marcos, nombre: 'Marcos Paredes' },
      ],
      reportes: [
        {
          foto: 'humo-ahora.jpg',
          categoria,
          gravedad: 'GRAVE',
          vecino: lucia,
          ...lugar,
          haceMinutos: 90,
          publicado: true,
          exifDelReporte: true,
          comentarios: [{ vecino: marcos, texto: 'Se ve desde la ruta', despuesMin: 10 }],
          meGusta: [marcos, lucia],
        },
      ],
    });
    const antes = Date.now();
    const [resultado] = await cargarDemo(carpeta);

    const nueva = await prisma.usuario.findUniqueOrThrow({ where: { email: lucia } });
    expect(nueva).toMatchObject({ nombre: 'Lucía Ferreyra', rol: 'VECINO' });
    expect(nueva.emailVerificadoEn).not.toBeNull();
    vecinos.push(nueva.id, (await prisma.usuario.findUniqueOrThrow({ where: { email: marcos } })).id);

    // Pasó hace 90 minutos.
    const reporte = await prisma.reporte.findUniqueOrThrow({ where: { id: resultado!.id } });
    expect(Math.round((antes - reporte.registradoEn.getTime()) / 60_000)).toBe(90);
    // La foto quedó reciente y en el lugar: los dos controles dan positivo.
    const senales = await prisma.senalVerificacion.findMany({
      where: { reporteId: reporte.id, tipo: { in: ['EXIF_COINCIDE', 'FECHA_ANTIGUA'] } },
    });
    expect(senales.map((s) => Number(s.valor))).toEqual([1, 1]);

    // El comentario de Marcos 10 minutos después; el agradecimiento de SnapIt, enseguida del reporte.
    const comentarios = await prisma.comentario.findMany({
      where: { reporteId: reporte.id },
      orderBy: { creadoEn: 'asc' },
      include: { usuario: { select: { email: true } } },
    });
    expect(comentarios.map((c) => c.usuario.email)).toEqual(['sistema@snapit.invalid', marcos]);
    const minutosDesdeElReporte = comentarios.map((c) =>
      Math.round((c.creadoEn.getTime() - reporte.registradoEn.getTime()) / 60_000),
    );
    expect(minutosDesdeElReporte).toEqual([2, 10]);
    // Lucía no se da me gusta a sí misma.
    const meGusta = await prisma.meGustaReporte.findMany({ where: { reporteId: reporte.id } });
    expect(meGusta.map((m) => m.usuarioId)).toEqual([vecinos.at(-1)]);
  });

  it('una foto sacada de lejos queda en su lugar y se une al incidente del problema', async () => {
    await writeFile(path.join(carpeta, 'de-cerca.jpg'), await fotoUnica(jpegSinExif()));
    await writeFile(path.join(carpeta, 'de-lejos.jpg'), await fotoUnica(jpegSinExif()));
    const comun = { categoria, gravedad: 'GRAVE', publicado: true, exifDelReporte: true } as const;
    await manifiesto([
      { ...comun, foto: 'de-cerca.jpg', vecino: ana, lat: -38.9615, lon: -68.1015, haceMinutos: 30 },
      // Un lugar propio, para no agruparse con los otros tests; la de lejos a unos 250 m, fuera del radio.
      {
        ...comun,
        foto: 'de-lejos.jpg',
        vecino: bruno,
        lat: -38.9592,
        lon: -68.1015,
        haceMinutos: 20,
        unirA: 'de-cerca.jpg',
      },
    ]);

    const [cerca, lejos] = await cargarDemo(carpeta);

    expect(lejos!.incidenteId).not.toBe(cerca!.incidenteId);
    const unido = await prisma.incidente.findUniqueOrThrow({ where: { id: lejos!.incidenteId! } });
    expect(unido.incidentePrincipalId).toBe(cerca!.incidenteId);
    const principal = await prisma.incidente.findUniqueOrThrow({ where: { id: cerca!.incidenteId! } });
    expect(principal.cantidadReportes).toBe(2);
    // La foto de lejos sigue donde se sacó.
    const [punto] = await prisma.$queryRaw<{ lat: number }[]>`
      SELECT ST_Y(ubicacion::geometry) AS lat FROM reporte WHERE id = ${lejos!.id}`;
    expect(punto!.lat).toBeCloseTo(-38.9592, 5);
  });

  it('la vigencia pedida le gana a la de la categoría: «fija» no vence, «vencida» solo queda en su día', async () => {
    // Un incendio: por su categoría dura un día.
    const { categoria: incendio } = await crearOrganismoDePrueba();
    await prisma.categoria.update({
      where: { id: incendio.id },
      data: { tipoVigenciaDefault: 'TEMPORAL', diasCaducidadDefault: 1 },
    });
    await writeFile(path.join(carpeta, 'fijo.jpg'), await fotoUnica(jpegSinExif()));
    await writeFile(path.join(carpeta, 'de-ayer.jpg'), await fotoUnica(jpegSinExif()));
    const comun = { categoria: incendio.nombre, gravedad: 'GRAVE', publicado: true } as const;
    await manifiesto([
      {
        ...comun,
        foto: 'fijo.jpg',
        vecino: ana,
        lat: -38.975,
        lon: -68.11,
        haceMinutos: 30,
        vigencia: 'fija',
      },
      // Ayer a las 23:30: por su categoría seguiría hasta hoy a las 23:30.
      {
        ...comun,
        foto: 'de-ayer.jpg',
        vecino: bruno,
        lat: -38.98,
        lon: -68.12,
        haceDias: 1,
        hora: '23:30',
        vigencia: 'vencida',
      },
    ]);

    // Se cargan de a un día, lo más viejo primero: el de ayer va antes.
    const [deAyer, fijo] = await cargarDemo(carpeta);

    const permanente = await prisma.incidente.findUniqueOrThrow({ where: { id: fijo!.incidenteId! } });
    expect(permanente).toMatchObject({ tipoVigencia: 'PERMANENTE', vigenteHasta: null, caducadoEn: null });
    // Venció a la medianoche de hoy, en hora de Argentina: sale del mapa de hoy y queda en el de ayer.
    const hoy = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const vencido = await prisma.incidente.findUniqueOrThrow({ where: { id: deAyer!.incidenteId! } });
    expect(vencido.vigenteHasta).toEqual(new Date(`${hoy}T00:00:00-03:00`));
    expect(vencido.caducadoEn).toEqual(new Date(`${hoy}T00:00:00-03:00`));
  });

  it('avisa qué está mal: una categoría que no existe o un vecino que no está', async () => {
    await manifiesto([{ foto: 'sin-gps.jpg', categoria: 'No existe', gravedad: 'LEVE' }]);
    await expect(cargarDemo(carpeta)).rejects.toThrow(/no existe la categoría «No existe»/);

    await manifiesto([{ foto: 'sin-gps.jpg', categoria, gravedad: 'LEVE', vecino: 'nadie@snapit.test' }]);
    await expect(cargarDemo(carpeta)).rejects.toThrow(/no existe el vecino nadie@snapit.test/);
  });
});
