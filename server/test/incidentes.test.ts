import { randomUUID } from 'node:crypto';
import type { EstadoIncidente } from '@prisma/client';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/compartido/prisma.js';
import { extraerBarrio, SIN_BARRIO } from '../src/modulos/geocodificacion/calculo.js';
import { crearUsuario } from './apoyo.js';

/**
 * Cada test trabaja en su propio cuadrado del planeta, lejos de Neuquén y de los otros tests:
 * así puede pedir "todo lo que hay en mi bbox" y saber exactamente qué tiene que volver.
 */
function zonaNueva() {
  const lon = -170 + Math.random() * 300;
  const lat = -60 + Math.random() * 110;
  return {
    punto: (dLon = 0, dLat = 0) => ({ lon: lon + dLon, lat: lat + dLat }),
    bbox: `${lon - 0.5},${lat - 0.5},${lon + 0.5},${lat + 0.5}`,
  };
}

async function crearCategoria() {
  const organismo = await prisma.organismo.create({ data: { nombre: 'Organismo de prueba' } });
  const area = await prisma.area.create({ data: { organismoId: organismo.id, nombre: 'Área de prueba' } });
  return prisma.categoria.create({ data: { nombre: `Categoría ${randomUUID()}`, areaId: area.id } });
}

const creados: number[] = [];

async function crearIncidente(datos: {
  categoriaId: number;
  punto: { lon: number; lat: number };
  estado?: EstadoIncidente;
  primerReporteEn?: Date;
  caducadoEn?: Date | null;
  vigenteHasta?: Date | null;
  principalId?: number | null;
  cantidadReportes?: number;
  direccion?: string | null;
}) {
  const {
    categoriaId,
    punto,
    estado = 'VERIFICADO',
    primerReporteEn = new Date('2026-10-01T12:00:00Z'),
    caducadoEn = null,
    vigenteHasta = null,
    principalId = null,
    cantidadReportes = 1,
    direccion = null,
  } = datos;
  const [{ id }] = (await prisma.$queryRaw<{ id: number }[]>`
    INSERT INTO incidente (categoria_id, estado, ubicacion, primer_reporte_en, caducado_en,
                           tipo_vigencia, vigente_hasta, incidente_principal_id, cantidad_reportes, direccion)
    VALUES (${categoriaId}, ${estado}::estado_incidente,
            ST_SetSRID(ST_MakePoint(${punto.lon}, ${punto.lat}), 4326)::geography,
            ${primerReporteEn}, ${caducadoEn},
            ${vigenteHasta ? 'TEMPORAL' : 'PERMANENTE'}::tipo_vigencia, ${vigenteHasta},
            ${principalId}, ${cantidadReportes}, ${direccion})
    RETURNING id`) as [{ id: number }];
  creados.push(id);
  return id;
}

async function crearReporteConFoto(
  incidenteId: number,
  categoriaId: number,
  usuarioId: number,
  desestimado = false,
  registradoEn = new Date(),
) {
  const [{ id }] = (await prisma.$queryRaw<{ id: number }[]>`
    INSERT INTO reporte (incidente_id, usuario_id, categoria_id, severidad_declarada, ubicacion, origen,
                         estado_verificacion, registrado_en)
    VALUES (${incidenteId}, ${usuarioId}, ${categoriaId}, 'LEVE',
            ST_SetSRID(ST_MakePoint(0, 0), 4326)::geography, 'APP_MOVIL',
            ${desestimado ? 'DESESTIMADO' : 'VERIFICADO'}::estado_verificacion, ${registradoEn})
    RETURNING id`) as [{ id: number }];
  return prisma.fotografia.create({ data: { reporteId: id, rutaArchivo: `${randomUUID()}.jpg` } });
}

const DIA_MS = 86_400_000;
const haceDias = (dias: number) => new Date(Date.now() - dias * DIA_MS);
// La fecha AAAA-MM-DD en Argentina de hace [dias] días, y el mediodía de ese día.
const diaArgentina = (dias: number) =>
  new Date(Date.now() - dias * DIA_MS - 3 * 3_600_000).toISOString().slice(0, 10);
const mediodia = (dia: string) => new Date(`${dia}T12:00:00-03:00`);

const listar = (consulta: Record<string, string>) => request(app).get('/api/incidentes').query(consulta);
const ids = (res: request.Response) => res.body.incidentes.map((i: { id: number }) => i.id).sort();

// Los incidentes de prueba se borran al final: la base de tests se reutiliza entre corridas.
afterAll(async () => {
  await prisma.incidente.updateMany({ where: { id: { in: creados } }, data: { incidentePrincipalId: null } });
  await prisma.reporte.deleteMany({ where: { incidenteId: { in: creados } } });
  await prisma.incidente.deleteMany({ where: { id: { in: creados } } });
});

describe('GET /api/incidentes', () => {
  it('es pública y devuelve cada punto con su forma', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const punto = zona.punto();
    const id = await crearIncidente({ categoriaId: categoria.id, punto, cantidadReportes: 3 });

    const res = await listar({ bbox: zona.bbox });

    expect(res.status).toBe(200);
    expect(res.body.incidentes).toEqual([
      {
        id,
        lat: expect.closeTo(punto.lat, 9),
        lon: expect.closeTo(punto.lon, 9),
        categoriaId: categoria.id,
        categoriaNombre: categoria.nombre,
        estado: 'VERIFICADO',
        enRevision: false,
        primerReporteEn: '2026-10-01T12:00:00.000Z',
        cantidadReportes: 3,
        vigente: true,
      },
    ]);
  });

  it('un incidente REGISTRADO aparece con enRevision: true', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    await crearIncidente({ categoriaId: categoria.id, punto: zona.punto(), estado: 'REGISTRADO' });

    const res = await listar({ bbox: zona.bbox });

    expect(res.body.incidentes[0]).toMatchObject({ estado: 'REGISTRADO', enRevision: true });
  });

  it('no muestra desestimados, caducados, vencidos ni unidos a otro', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const visible = await crearIncidente({ categoriaId, punto: zona.punto() });
    await crearIncidente({ categoriaId, punto: zona.punto(0.01), estado: 'DESESTIMADO' });
    await crearIncidente({ categoriaId, punto: zona.punto(0.02), caducadoEn: new Date() });
    await crearIncidente({ categoriaId, punto: zona.punto(0.03), vigenteHasta: new Date(Date.now() - 1000) });
    await crearIncidente({ categoriaId, punto: zona.punto(0.04), principalId: visible });
    const vigente = await crearIncidente({
      categoriaId,
      punto: zona.punto(0.05),
      vigenteHasta: new Date(Date.now() + 86_400_000),
    });

    const res = await listar({ bbox: zona.bbox });

    expect(ids(res)).toEqual([visible, vigente].sort());
  });

  describe('cada filtro funciona solo', () => {
    it('bbox', async () => {
      const zona = zonaNueva();
      const { id: categoriaId } = await crearCategoria();
      const adentro = await crearIncidente({ categoriaId, punto: zona.punto(0.4, 0.4) });
      await crearIncidente({ categoriaId, punto: zona.punto(0.6, 0) });

      const res = await listar({ bbox: zona.bbox });

      expect(ids(res)).toEqual([adentro]);
    });

    it('bbox deja afuera un punto apenas pasado el borde', async () => {
      // A unos 40 m del borde este. Con solo && sobre geography (cajas en 3D) entraba igual.
      const { id: categoriaId } = await crearCategoria();
      const adentro = await crearIncidente({ categoriaId, punto: { lon: -60, lat: -39 } });
      await crearIncidente({ categoriaId, punto: { lon: -60 + 0.0205, lat: -39 } });

      const res = await listar({ categoriaId: String(categoriaId), bbox: '-60.02,-39.01,-59.98,-38.99' });

      expect(ids(res)).toEqual([adentro]);
    });

    it('categoriaId', async () => {
      const zona = zonaNueva();
      const una = await crearCategoria();
      const otra = await crearCategoria();
      const buscado = await crearIncidente({ categoriaId: una.id, punto: zona.punto() });
      await crearIncidente({ categoriaId: otra.id, punto: zona.punto(0.1) });

      const res = await listar({ categoriaId: String(una.id) });

      expect(ids(res)).toEqual([buscado]);
    });

    it('estado', async () => {
      const zona = zonaNueva();
      const { id: categoriaId } = await crearCategoria();
      const resuelto = await crearIncidente({ categoriaId, punto: zona.punto(), estado: 'RESUELTO' });
      const derivado = await crearIncidente({ categoriaId, punto: zona.punto(0.1), estado: 'DERIVADO' });

      const res = await listar({ estado: 'RESUELTO' });

      expect(res.body.incidentes.every((i: { estado: string }) => i.estado === 'RESUELTO')).toBe(true);
      expect(ids(res)).toContain(resuelto);
      expect(ids(res)).not.toContain(derivado);
    });

    it('desde y hasta, con el día completo en hora de Argentina', async () => {
      const zona = zonaNueva();
      const { id: categoriaId } = await crearCategoria();
      const antes = await crearIncidente({
        categoriaId,
        punto: zona.punto(),
        primerReporteEn: new Date('2026-09-30T23:59:00-03:00'),
      });
      const primeraHora = await crearIncidente({
        categoriaId,
        punto: zona.punto(0.1),
        primerReporteEn: new Date('2026-10-01T00:00:00-03:00'),
      });
      const ultimaHora = await crearIncidente({
        categoriaId,
        punto: zona.punto(0.2),
        primerReporteEn: new Date('2026-10-02T23:59:00-03:00'),
      });
      const despues = await crearIncidente({
        categoriaId,
        punto: zona.punto(0.3),
        primerReporteEn: new Date('2026-10-03T00:00:00-03:00'),
      });

      const soloDesde = ids(await listar({ desde: '2026-10-01' }));
      const soloHasta = ids(await listar({ hasta: '2026-10-02' }));

      expect(soloDesde).toEqual(expect.arrayContaining([primeraHora, ultimaHora, despues]));
      expect(soloDesde).not.toContain(antes);
      expect(soloHasta).toEqual(expect.arrayContaining([antes, primeraHora, ultimaHora]));
      expect(soloHasta).not.toContain(despues);
    });

    it('barrio', async () => {
      const zona = zonaNueva();
      const { id: categoriaId } = await crearCategoria();
      const barrio = `Barrio ${randomUUID()}`;
      const conCalle = await crearIncidente({
        categoriaId,
        punto: zona.punto(),
        direccion: `Lanín 120, ${barrio}`,
      });
      const sinCalle = await crearIncidente({ categoriaId, punto: zona.punto(0.1), direccion: barrio });
      // El nombre del barrio buscado aparece, pero como calle: no cuenta.
      await crearIncidente({ categoriaId, punto: zona.punto(0.2), direccion: `${barrio} 50, Otro barrio` });
      await crearIncidente({ categoriaId, punto: zona.punto(0.3), direccion: null });

      const res = await listar({ barrio });

      expect(ids(res)).toEqual([conCalle, sinCalle].sort());
    });

    it('barrio "Sin barrio": los que Nominatim no ubicó, no los que todavía no tienen dirección', async () => {
      const zona = zonaNueva();
      const { id: categoriaId } = await crearCategoria();
      const conCalle = await crearIncidente({
        categoriaId,
        punto: zona.punto(),
        direccion: 'Ruta 22, Sin barrio',
      });
      const sinNada = await crearIncidente({ categoriaId, punto: zona.punto(0.1), direccion: SIN_BARRIO });
      await crearIncidente({ categoriaId, punto: zona.punto(0.2), direccion: null });
      await crearIncidente({ categoriaId, punto: zona.punto(0.3), direccion: 'Lanín, Villa Ceferino' });

      const res = await listar({ bbox: zona.bbox, barrio: SIN_BARRIO });

      expect(ids(res)).toEqual([conCalle, sinNada].sort());
    });
  });

  it('el filtro barrio usa la misma regla que extraerBarrio()', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const direcciones = [
      'Avenida Argentina 250, Área Centro Este',
      'Lanín, Área Centro Este',
      'Ruta 22 1500, Sin barrio',
      'Bouquet Roldán',
      SIN_BARRIO,
      'Una, dos, Tres',
      'Calle 1,   Espacios  ',
      'Calle 1, ',
    ];
    const incidentes = [];
    for (const [i, direccion] of direcciones.entries()) {
      incidentes.push({
        id: await crearIncidente({ categoriaId, punto: zona.punto(i * 0.01), direccion }),
        direccion,
      });
    }

    for (const barrio of new Set(direcciones.map(extraerBarrio))) {
      const res = await listar({ bbox: zona.bbox, barrio });
      const esperados = incidentes.filter((i) => extraerBarrio(i.direccion) === barrio).map((i) => i.id);
      expect(ids(res), barrio).toEqual(esperados.sort());
    }
  });

  it('todos los filtros combinados', async () => {
    const zona = zonaNueva();
    const una = await crearCategoria();
    const otra = await crearCategoria();
    const fecha = new Date('2026-10-05T10:00:00-03:00');
    const barrio = `Barrio ${randomUUID()}`;
    const enElBarrio = `Lanín 120, ${barrio}`;
    const buscado = await crearIncidente({
      categoriaId: una.id,
      punto: zona.punto(),
      estado: 'EN_EJECUCION',
      primerReporteEn: fecha,
      direccion: enElBarrio,
    });
    // Cada uno falla en un solo filtro.
    await crearIncidente({
      categoriaId: una.id,
      punto: zona.punto(0.1),
      estado: 'EN_EJECUCION',
      primerReporteEn: fecha,
      direccion: 'Lanín 120, Otro barrio',
    });
    await crearIncidente({
      categoriaId: otra.id,
      punto: zona.punto(0.1),
      estado: 'EN_EJECUCION',
      primerReporteEn: fecha,
      direccion: enElBarrio,
    });
    await crearIncidente({
      categoriaId: una.id,
      punto: zona.punto(0.1),
      estado: 'DERIVADO',
      primerReporteEn: fecha,
      direccion: enElBarrio,
    });
    await crearIncidente({
      categoriaId: una.id,
      punto: zona.punto(0.1),
      estado: 'EN_EJECUCION',
      primerReporteEn: new Date('2026-09-01T10:00:00-03:00'),
      direccion: enElBarrio,
    });
    await crearIncidente({
      categoriaId: una.id,
      punto: zona.punto(2),
      estado: 'EN_EJECUCION',
      primerReporteEn: fecha,
      direccion: enElBarrio,
    });

    const res = await listar({
      bbox: zona.bbox,
      categoriaId: String(una.id),
      estado: 'EN_EJECUCION',
      desde: '2026-10-04',
      hasta: '2026-10-05',
      barrio,
    });

    expect(ids(res)).toEqual([buscado]);
  });

  describe('filtros inválidos → 400 con detalle', () => {
    it.each([
      [{ bbox: '1,2,3' }, 'bbox'],
      [{ bbox: '10,0,5,1' }, 'bbox'],
      [{ bbox: 'a,b,c,d' }, 'bbox'],
      [{ estado: 'DESESTIMADO' }, 'estado'],
      [{ categoriaId: 'pozo' }, 'categoriaId'],
      [{ categoriaId: '99999999999' }, 'categoriaId'],
      [{ desde: 'ayer' }, 'desde'],
      [{ desde: '2026-10-05', hasta: '2026-10-01' }, 'hasta'],
      [{ barrio: '' }, 'barrio'],
      [{ barrio: '   ' }, 'barrio'],
      [{ barrio: 'x'.repeat(251) }, 'barrio'],
    ])('%o', async (consulta, campo) => {
      const res = await listar(consulta);

      expect(res.status).toBe(400);
      expect(res.body.error.detalles.map((d: { campo: string }) => d.campo)).toContain(campo);
    });
  });

  it('responde en menos de 1 s con 1000 incidentes', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const { lon, lat } = zona.punto();
    const nuevos = await prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO incidente (categoria_id, estado, ubicacion, primer_reporte_en, cantidad_reportes)
      SELECT ${categoriaId}, 'VERIFICADO',
             ST_SetSRID(ST_MakePoint(${lon} + random() * 0.4 - 0.2, ${lat} + random() * 0.4 - 0.2), 4326)::geography,
             now() - (n || ' minutes')::interval, 1
      FROM generate_series(1, 1000) AS n
      RETURNING id`;
    creados.push(...nuevos.map((n) => n.id));

    const inicio = performance.now();
    const res = await listar({ bbox: zona.bbox });
    const duracion = performance.now() - inicio;

    expect(res.body.incidentes).toHaveLength(1000);
    expect(duracion).toBeLessThan(1000);
  });
});

describe('GET /api/incidentes/:id', () => {
  it('devuelve la ficha con categoría, vecinos y fotos, sin las de reportes desestimados', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const id = await crearIncidente({ categoriaId: categoria.id, punto: zona.punto(), cantidadReportes: 3 });
    const ana = await crearUsuario();
    const bruno = await crearUsuario();
    const foto1 = await crearReporteConFoto(id, categoria.id, ana.id);
    const foto2 = await crearReporteConFoto(id, categoria.id, ana.id);
    const foto3 = await crearReporteConFoto(id, categoria.id, bruno.id);
    await crearReporteConFoto(id, categoria.id, (await crearUsuario()).id, true);

    const res = await request(app).get(`/api/incidentes/${id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id,
      lat: expect.any(Number),
      lon: expect.any(Number),
      categoria: { id: categoria.id, nombre: categoria.nombre },
      estado: 'VERIFICADO',
      enRevision: false,
      severidad: 'MODERADA',
      primerReporteEn: '2026-10-01T12:00:00.000Z',
      cantidadReportes: 3,
      cantidadVecinos: 2,
      cantidadConfirmaciones: 0,
      direccion: null,
      fotos: [foto1, foto2, foto3].map((f) => ({ id: f.id, url: `/api/fotos/${f.id}` })),
      // Sin cierre: no hay foto del después ni fecha de resolución (F09).
      fotoCierre: null,
      resueltoEn: null,
      // Publicado: le corresponde el área de su categoría.
      derivadoA: { id: categoria.areaId, nombre: expect.any(String) },
      // Permanente: no vence (F12).
      tipoVigencia: 'PERMANENTE',
      vigenteHasta: null,
      vigente: true,
    });
  });

  it('la ficha de un temporal dice hasta cuándo está vigente', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const vence = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const id = await crearIncidente({ categoriaId: categoria.id, punto: zona.punto(), vigenteHasta: vence });

    const res = await request(app).get(`/api/incidentes/${id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tipoVigencia: 'TEMPORAL', vigenteHasta: vence.toISOString() });
  });

  it('si se pide un incidente unido, responde con el principal y suma sus fotos', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const principal = await crearIncidente({ categoriaId: categoria.id, punto: zona.punto() });
    const unido = await crearIncidente({
      categoriaId: categoria.id,
      punto: zona.punto(0.001),
      principalId: principal,
    });
    const vecino = await crearUsuario();
    const otroVecino = await crearUsuario();
    await crearReporteConFoto(principal, categoria.id, vecino.id);
    const fotoDelUnido = await crearReporteConFoto(unido, categoria.id, otroVecino.id);

    const res = await request(app).get(`/api/incidentes/${unido}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(principal);
    expect(res.body.cantidadVecinos).toBe(2);
    expect(res.body.fotos.map((f: { id: number }) => f.id)).toContain(fotoDelUnido.id);
  });

  it('un incidente desestimado, caducado hace más de una semana o inexistente responde 404', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const desestimado = await crearIncidente({ categoriaId, punto: zona.punto(), estado: 'DESESTIMADO' });
    const caducado = await crearIncidente({ categoriaId, punto: zona.punto(), caducadoEn: haceDias(8) });

    for (const id of [desestimado, caducado, 999_999_999]) {
      const res = await request(app).get(`/api/incidentes/${id}`);
      expect(res.status).toBe(404);
      expect(res.body.error.codigo).toBe('INCIDENTE_NO_ENCONTRADO');
    }
  });

  it('un incidente que caducó en la última semana se lee con vigente: false, para ver qué pasó', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const caducado = await crearIncidente({ categoriaId, punto: zona.punto(), caducadoEn: haceDias(2) });
    const vigente = await crearIncidente({ categoriaId, punto: zona.punto(0.01) });

    const ficha = await request(app).get(`/api/incidentes/${caducado}`);
    expect(ficha.status).toBe(200);
    expect(ficha.body.vigente).toBe(false);
    expect((await request(app).get(`/api/incidentes/${vigente}`)).body.vigente).toBe(true);
  });

  it('un id que no entra en la base responde 400', async () => {
    const res = await request(app).get('/api/incidentes/99999999999');

    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('un reporte nuevo aparece en el mapa', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const id = await crearIncidente({ categoriaId, punto: zona.punto(), estado: 'REGISTRADO' });

    const lista = await listar({ bbox: zona.bbox });
    const ficha = await request(app).get(`/api/incidentes/${id}`);

    expect(ids(lista)).toEqual([id]);
    expect(ficha.body.enRevision).toBe(true);
  });

  it('la ficha muestra la dirección cuando ya se completó', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const id = await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      direccion: 'Lanín 120, Villa Ceferino',
    });

    const res = await request(app).get(`/api/incidentes/${id}`);

    expect(res.body.direccion).toBe('Lanín 120, Villa Ceferino');
  });
});

describe('GET /api/incidentes/feed', () => {
  // El feed no pide bbox: cada test filtra por su propia categoría para ver solo lo suyo.
  const feed = (consulta: Record<string, string | number>) =>
    request(app).get('/api/incidentes/feed').query(consulta);
  const armarCursor = (valores: unknown[]) => Buffer.from(JSON.stringify(valores)).toString('base64url');

  it('es pública y devuelve cada tarjeta con sus fotos y vecinos, sin las de reportes desestimados', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const id = await crearIncidente({
      categoriaId: categoria.id,
      punto: zona.punto(),
      cantidadReportes: 3,
      direccion: 'Lanín 120, Villa Ceferino',
    });
    const ana = await crearUsuario();
    const foto1 = await crearReporteConFoto(id, categoria.id, ana.id);
    const foto2 = await crearReporteConFoto(id, categoria.id, (await crearUsuario()).id);
    await crearReporteConFoto(id, categoria.id, (await crearUsuario()).id, true);

    const res = await feed({ categoriaId: categoria.id });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      incidentes: [
        {
          id,
          lat: expect.any(Number),
          lon: expect.any(Number),
          categoria: { id: categoria.id, nombre: categoria.nombre },
          estado: 'VERIFICADO',
          enRevision: false,
          severidad: 'MODERADA',
          primerReporteEn: '2026-10-01T12:00:00.000Z',
          cantidadReportes: 3,
          cantidadVecinos: 2,
          direccion: 'Lanín 120, Villa Ceferino',
          resueltoEn: null,
          derivadoA: { id: categoria.areaId, nombre: expect.any(String) },
          fotos: [foto1, foto2].map((f) => ({ id: f.id, url: `/api/fotos/${f.id}` })),
          cantidadFotos: 2,
          cantidadMeGusta: 0,
          cantidadComentarios: 0,
        },
      ],
      siguiente: null,
    });
  });

  it('pagina del más nuevo al más viejo sin repetir ni saltear, aunque haya fechas iguales', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const misma = new Date('2026-10-05T12:00:00Z');
    const viejo = await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      primerReporteEn: new Date('2026-10-01'),
    });
    const empateA = await crearIncidente({ categoriaId, punto: zona.punto(), primerReporteEn: misma });
    const empateB = await crearIncidente({ categoriaId, punto: zona.punto(), primerReporteEn: misma });
    const nuevo = await crearIncidente({ categoriaId, punto: zona.punto() });
    // Con microsegundos: un cursor redondeado a milisegundos repetiría o saltearía este incidente.
    await prisma.$executeRaw`
      UPDATE incidente SET primer_reporte_en = '2026-10-09 12:00:00.000750+00' WHERE id = ${nuevo}`;

    const vistos: number[] = [];
    let siguiente: string | null = null;
    let paginas = 0;
    do {
      const res = await feed({ categoriaId, limite: 1, ...(siguiente ? { cursor: siguiente } : {}) });
      expect(res.status).toBe(200);
      vistos.push(...res.body.incidentes.map((i: { id: number }) => i.id));
      siguiente = res.body.siguiente;
      paginas++;
    } while (siguiente && paginas < 10);

    expect(vistos).toEqual([nuevo, empateB, empateA, viejo]);
  });

  it('trae hasta cinco fotos por tarjeta, contando las de los incidentes unidos, y dice cuántas hay', async () => {
    const zona = zonaNueva();
    const categoria = await crearCategoria();
    const principal = await crearIncidente({ categoriaId: categoria.id, punto: zona.punto() });
    const unido = await crearIncidente({
      categoriaId: categoria.id,
      punto: zona.punto(),
      principalId: principal,
    });
    const vecino = await crearUsuario();
    for (let n = 0; n < 4; n++) await crearReporteConFoto(principal, categoria.id, vecino.id);
    for (let n = 0; n < 3; n++) await crearReporteConFoto(unido, categoria.id, (await crearUsuario()).id);

    const res = await feed({ categoriaId: categoria.id });

    // El unido no aparece: sus fotos y vecinos se ven en la tarjeta del principal.
    expect(res.body.incidentes).toHaveLength(1);
    expect(res.body.incidentes[0]).toMatchObject({ id: principal, cantidadFotos: 7, cantidadVecinos: 4 });
    expect(res.body.incidentes[0].fotos).toHaveLength(5);
  });

  it('no muestra lo que el mapa tampoco muestra', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const visible = await crearIncidente({ categoriaId, punto: zona.punto() });
    await crearIncidente({ categoriaId, punto: zona.punto(), estado: 'DESESTIMADO' });
    await crearIncidente({ categoriaId, punto: zona.punto(), caducadoEn: new Date() });

    const res = await feed({ categoriaId });

    expect(res.body.incidentes.map((i: { id: number }) => i.id)).toEqual([visible]);
  });

  it.each([
    ['un cursor que no se puede leer', { cursor: 'no-es-un-cursor' }, 'cursor'],
    // Armados a mano: antes llegaban a la base y respondían 500.
    ['un cursor con una fecha como texto', { cursor: armarCursor(['1', 5]) }, 'cursor'],
    ['un cursor con microsegundos con coma', { cursor: armarCursor([1.5, 5]) }, 'cursor'],
    ['un cursor con un id fuera de rango', { cursor: armarCursor([0, 3_000_000_000]) }, 'cursor'],
    ['un cursor con un id negativo', { cursor: armarCursor([0, -1]) }, 'cursor'],
    ['un límite de cero', { limite: 0 }, 'limite'],
    ['un límite de más de 50', { limite: 51 }, 'limite'],
    ['un filtro del mapa inválido', { estado: 'DESESTIMADO' }, 'estado'],
  ])('%s responde 400 con detalle', async (_caso, consulta, campo) => {
    const res = await feed(consulta);

    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(res.body.error.detalles.map((d: { campo: string }) => d.campo)).toContain(campo);
  });
});

describe('GET /api/barrios', () => {
  it('es pública y lista los barrios con incidentes en el mapa, sin repetir y en orden alfabético', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    // Un sufijo propio: la base de tests es compartida y puede tener otros barrios.
    const s = randomUUID();
    await crearIncidente({ categoriaId, punto: zona.punto(), direccion: `Lanín 120, Zapala ${s}` });
    await crearIncidente({ categoriaId, punto: zona.punto(0.01), direccion: `Mitre 5, Zapala ${s}` });
    await crearIncidente({ categoriaId, punto: zona.punto(0.02), direccion: `Ruta 7, Área ${s}` });
    await crearIncidente({ categoriaId, punto: zona.punto(0.03), direccion: `Bouquet ${s}` });

    const res = await request(app).get('/api/barrios');

    expect(res.status).toBe(200);
    // En orden castellano, "Área" va antes que "Bouquet" (por código de carácter iría al final).
    expect(res.body.barrios.filter((b: string) => b.endsWith(s))).toEqual([
      `Área ${s}`,
      `Bouquet ${s}`,
      `Zapala ${s}`,
    ]);
  });

  it('no cuenta los incidentes que no están en el mapa ni los que todavía no tienen dirección', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const s = randomUUID();
    const principal = await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      direccion: `Calle, Visible ${s}`,
    });
    await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      estado: 'DESESTIMADO',
      direccion: `C, Desestimado ${s}`,
    });
    await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      caducadoEn: new Date(),
      direccion: `C, Caducado ${s}`,
    });
    await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      vigenteHasta: new Date(Date.now() - 1000),
      direccion: `C, Vencido ${s}`,
    });
    await crearIncidente({
      categoriaId,
      punto: zona.punto(),
      principalId: principal,
      direccion: `C, Unido ${s}`,
    });

    const res = await request(app).get('/api/barrios');

    expect(res.body.barrios.filter((b: string) => b.endsWith(s))).toEqual([`Visible ${s}`]);
  });
});

describe('GET /api/incidentes?dia=', () => {
  it('muestra lo que se reportó ese día, aunque ya haya caducado o se haya resuelto', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const vecino = await crearUsuario();
    const anteayer = diaArgentina(2);
    // Un incendio de anteayer que ya caducó, un pozo de anteayer resuelto y un choque de hoy.
    const incendio = await crearIncidente({ categoriaId, punto: zona.punto(), caducadoEn: haceDias(1) });
    const pozo = await crearIncidente({ categoriaId, punto: zona.punto(0.01), estado: 'RESUELTO' });
    const choque = await crearIncidente({ categoriaId, punto: zona.punto(0.02) });
    await crearReporteConFoto(incendio, categoriaId, vecino.id, false, mediodia(anteayer));
    await crearReporteConFoto(pozo, categoriaId, vecino.id, false, mediodia(anteayer));
    await crearReporteConFoto(choque, categoriaId, vecino.id);

    const deAnteayer = await listar({ bbox: zona.bbox, dia: anteayer });
    expect(deAnteayer.status).toBe(200);
    expect(ids(deAnteayer)).toEqual([incendio, pozo].sort());
    expect(deAnteayer.body.incidentes.find((i: { id: number }) => i.id === incendio).vigente).toBe(false);

    // El mapa de hoy no muestra lo caducado.
    expect(ids(await listar({ bbox: zona.bbox }))).not.toContain(incendio);
  });

  it('no cuenta los reportes desestimados de ese día', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    const vecino = await crearUsuario();
    const ayer = diaArgentina(1);
    const incidente = await crearIncidente({ categoriaId, punto: zona.punto() });
    await crearReporteConFoto(incidente, categoriaId, vecino.id, true, mediodia(ayer));

    expect(ids(await listar({ bbox: zona.bbox, dia: ayer }))).toEqual([]);
  });

  it('solo acepta los últimos 7 días, sin mezclarse con desde o hasta', async () => {
    for (const consulta of [
      { dia: diaArgentina(10) },
      { dia: diaArgentina(-2) },
      { dia: 'ayer' },
      { dia: diaArgentina(1), desde: diaArgentina(3) },
    ]) {
      const res = await listar(consulta);
      expect(res.status, JSON.stringify(consulta)).toBe(400);
      expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
    }
    expect((await listar({ dia: diaArgentina(7) })).status).toBe(200);
  });
});

describe('GET /api/incidentes?cerca=', () => {
  it('trae solo lo que está dentro del rango del vecino', async () => {
    const zona = zonaNueva();
    const { id: categoriaId } = await crearCategoria();
    // Un grado de latitud son unos 111 km: 0,1° ≈ 11 km y 0,3° ≈ 33 km.
    const adentro = await crearIncidente({ categoriaId, punto: zona.punto(0, 0.1) });
    await crearIncidente({ categoriaId, punto: zona.punto(0, 0.3) });
    const centro = zona.punto();

    const res = await listar({ bbox: zona.bbox, cerca: `${centro.lat},${centro.lon},20000` });

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([adentro]);
  });

  it.each(['-38.9,-68', '-38.9,-68,0', '-38.9,-68,100001', '-91,-68,1000', 'a,b,c'])(
    '«%s» no es un rango válido',
    async (cerca) => {
      const res = await listar({ cerca });
      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
    },
  );
});
