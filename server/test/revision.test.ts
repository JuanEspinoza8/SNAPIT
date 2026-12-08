import { randomUUID } from 'node:crypto';
import type { Area, Categoria, Severidad, Usuario } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/compartido/prisma.js';
import { crearTokenAcceso } from '../src/modulos/auth/tokens.js';
import { caducarIncidentes } from '../src/modulos/incidentes/caducidad.js';
import { alCambiarIncidente } from '../src/modulos/incidentes/eventos.js';
import { transaccion } from '../src/modulos/reportes/repositorio.js';
import { calcularReputacion } from '../src/modulos/verificacion/calculo.js';
import { bloquearIncidente, sumarAlHistorial } from '../src/modulos/verificacion/repositorio.js';
import { borrarReportesDe, crearIncidente, crearUsuario, verificarReporte } from './apoyo.js';
import { EXIF_DE_PRUEBA, fotoUnica, jpegConExif, jpegSinExif } from './imagenes.js';

// La dirección no se consulta: no hace falta para la revisión.
vi.mock('../src/modulos/geocodificacion/servicio.js', () => ({ completarDireccionSinEsperar: vi.fn() }));

const vecinos: number[] = [];
afterAll(() => borrarReportesDe(vecinos));

async function crearVecino() {
  const vecino = await crearUsuario({ rol: 'VECINO' });
  vecinos.push(vecino.id);
  return vecino;
}

/** Un organismo con un área y una categoría propias, para que los tests no se crucen. */
async function crearOrganismo() {
  const organismo = await prisma.organismo.create({ data: { nombre: `Organismo ${randomUUID()}` } });
  const area = await prisma.area.create({ data: { organismoId: organismo.id, nombre: 'Área de prueba' } });
  const categoria = await prisma.categoria.create({
    data: { nombre: `Categoría ${randomUUID()}`, areaId: area.id },
  });
  return { area, categoria };
}

async function crearOperador(area: Area) {
  const usuario = await crearUsuario({ rol: 'OPERADOR' });
  const operador = await prisma.usuario.update({
    where: { id: usuario.id },
    data: { organismoId: area.organismoId, areaId: area.id },
  });
  return { operador, token: crearTokenAcceso(operador) };
}

let area: Area;
let categoria: Categoria;
let operador: Usuario;
let token: string;

beforeEach(async () => {
  ({ area, categoria } = await crearOrganismo());
  ({ operador, token } = await crearOperador(area));
});

/**
 * Manda un reporte en el punto del EXIF de la foto de prueba. Todo reporte llega pendiente; con `verificado`
 * (foto con GPS) se verifica enseguida, como lo haría la IA (verificarReporte). Sin, queda pendiente.
 */
async function reportar(
  vecino: Usuario,
  opciones: { verificado: boolean; severidad?: Severidad; categoriaId?: number },
) {
  const res = await request(app)
    .post('/api/reportes')
    .set('Authorization', `Bearer ${crearTokenAcceso(vecino)}`)
    .field('categoriaId', String(opciones.categoriaId ?? categoria.id))
    .field('severidadDeclarada', opciones.severidad ?? 'MODERADA')
    .field('lat', String(EXIF_DE_PRUEBA.latitud))
    .field('lon', String(EXIF_DE_PRUEBA.longitud))
    .field('origen', 'APP_MOVIL')
    .field('tomadaConCamaraApp', String(opciones.verificado))
    .attach('foto', await fotoUnica(opciones.verificado ? jpegConExif() : jpegSinExif()), 'foto.jpg');
  expect(res.status).toBe(201);
  expect(res.body.estadoVerificacion).toBe('PENDIENTE_REVISION');
  if (opciones.verificado) await verificarReporte(res.body.id as number);
  return res.body as { id: number; incidenteId: number };
}

const revisar = (id: number, cuerpo: object, conToken = token) =>
  request(app).post(`/api/reportes/${id}/revision`).set('Authorization', `Bearer ${conToken}`).send(cuerpo);

const pendientes = (conToken = token) =>
  request(app).get('/api/reportes/pendientes').set('Authorization', `Bearer ${conToken}`);

const historial = (id: number) =>
  prisma.usuario.findUniqueOrThrow({
    where: { id },
    select: { reputacion: true, reportesConfirmados: true, reportesDesestimados: true },
  });

const movimientos = (incidenteId: number) =>
  prisma.movimientoIncidente.findMany({ where: { incidenteId }, orderBy: { id: 'asc' } });

describe('reputación', () => {
  it('arranca en 50 y sigue la fórmula 100 × (confirmados + 1) / (confirmados + desestimados + 2)', () => {
    expect(calcularReputacion(0, 0)).toBe(50);
    expect(calcularReputacion(1, 0)).toBe(66.67);
    expect(calcularReputacion(0, 1)).toBe(33.33);
    expect(calcularReputacion(3, 1)).toBe(66.67);
    expect(calcularReputacion(9, 0)).toBe(90.91);
    expect(calcularReputacion(0, 9)).toBe(9.09);
  });

  it('un vecino nuevo tiene reputación 50', async () => {
    const vecino = await crearVecino();

    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 0, reportesDesestimados: 0 });
    expect(Number((await historial(vecino.id)).reputacion)).toBe(50);
  });

  it('el aviso de una revisión anterior, que se guarda mientras tanto, no traba la siguiente', async () => {
    const vecino = await crearVecino();
    const incidenteId = await crearIncidente(categoria.id);
    let aviso: Promise<unknown> | undefined;

    // La revisión bloquea primero el incidente y después al vecino. El aviso se guarda fuera de la transacción
    // y sus claves foráneas toman primero al vecino y después al incidente.
    await transaccion(async (tx) => {
      await bloquearIncidente(tx, incidenteId);
      const [conexion] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      // El catch la manda a la base sin esperarla; si falla, el error queda como resultado.
      aviso = prisma.notificacion
        .create({
          data: { usuarioId: vecino.id, incidenteId, tipo: 'VERIFICACION', titulo: 'Aviso', cuerpo: 'Aviso' },
        })
        .catch((error: unknown) => error);
      await esperarBloqueadoPor(conexion!.pid);
      await sumarAlHistorial(tx, vecino.id, 'VERIFICADO');
    });

    await expect(aviso).resolves.toMatchObject({ usuarioId: vecino.id, incidenteId });
    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 1 });
    await prisma.incidente.deleteMany({ where: { id: incidenteId } });
  });
});

/** Espera a que alguna consulta quede esperando a la conexión `pid`. */
async function esperarBloqueadoPor(pid: number) {
  for (let intento = 0; intento < 50; intento++) {
    const [fila] = await prisma.$queryRaw<{ bloqueadas: number }[]>`
      SELECT count(*)::int AS bloqueadas FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
    if (fila!.bloqueadas > 0) return;
    await new Promise((listo) => setTimeout(listo, 20));
  }
  throw new Error('El aviso no llegó a esperar a la revisión');
}

describe('verificación sin un operador de por medio', () => {
  it('un reporte verificado suma a la reputación, verifica el incidente y lo deriva al área de su categoría', async () => {
    const vecino = await crearVecino();

    const reporte = await reportar(vecino, { verificado: true });

    const vecinoDespues = await historial(vecino.id);
    expect(vecinoDespues).toMatchObject({ reportesConfirmados: 1, reportesDesestimados: 0 });
    expect(Number(vecinoDespues.reputacion)).toBe(66.67);
    const incidente = await prisma.incidente.findUniqueOrThrow({ where: { id: reporte.incidenteId } });
    expect(incidente).toMatchObject({ estado: 'DERIVADO', areaId: area.id });
    expect(await movimientos(reporte.incidenteId)).toEqual([
      expect.objectContaining({
        tipo: 'CAMBIO_ESTADO',
        usuarioId: null,
        estadoAnterior: 'REGISTRADO',
        estadoNuevo: 'VERIFICADO',
        comentario: expect.stringMatching(new RegExp(`^Reporte #${reporte.id} verificado automáticamente`)),
      }),
      expect.objectContaining({
        tipo: 'DERIVACION',
        usuarioId: null,
        areaId: area.id,
        estadoAnterior: 'VERIFICADO',
        estadoNuevo: 'DERIVADO',
        comentario: `Derivado a ${area.nombre} automáticamente al verificarse el reporte #${reporte.id}`,
      }),
    ]);
  });

  it('si el área de la categoría está dada de baja, queda VERIFICADO sin derivar', async () => {
    const otro = await crearOrganismo();
    const reporte = await reportar(await crearVecino(), {
      verificado: false,
      categoriaId: otro.categoria.id,
    });
    await prisma.area.update({ where: { id: otro.area.id }, data: { activa: false } });

    await verificarReporte(reporte.id);

    const incidente = await prisma.incidente.findUniqueOrThrow({ where: { id: reporte.incidenteId } });
    expect(incidente).toMatchObject({ estado: 'VERIFICADO', areaId: null });
    expect((await movimientos(reporte.incidenteId)).map((m) => m.tipo)).toEqual(['CAMBIO_ESTADO']);
  });

  it('un reporte pendiente no cambia la reputación ni el incidente', async () => {
    const vecino = await crearVecino();

    const reporte = await reportar(vecino, { verificado: false });

    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 0, reportesDesestimados: 0 });
    const incidente = await prisma.incidente.findUniqueOrThrow({ where: { id: reporte.incidenteId } });
    expect(incidente.estado).toBe('REGISTRADO');
    expect(await movimientos(reporte.incidenteId)).toEqual([]);
  });
});

describe('GET /api/reportes/pendientes', () => {
  it('lista los pendientes del organismo con señales, fotos e historial del vecino', async () => {
    const vecino = await crearVecino();
    const pendiente = await reportar(vecino, { verificado: false });

    const res = await pendientes();

    expect(res.status).toBe(200);
    const fila = res.body.reportes.find((r: { id: number }) => r.id === pendiente.id);
    expect(fila).toMatchObject({
      categoria: { id: categoria.id },
      severidadDeclarada: 'MODERADA',
      origen: 'APP_MOVIL',
      nivelConfianza: 33,
      incidente: { id: pendiente.incidenteId, estado: 'REGISTRADO', cantidadReportes: 1 },
      vecino: { reputacion: 50, reportesConfirmados: 0, reportesDesestimados: 0 },
    });
    expect(fila.senales).toContainEqual(expect.objectContaining({ tipo: 'EXIF_AUSENTE', valor: 0 }));
    expect(fila.fotos).toEqual([
      { id: expect.any(Number), url: expect.stringMatching(/^\/api\/fotos\/\d+$/) },
    ]);
    // El operador puede ver la foto aunque el incidente no esté en el mapa (#49).
    const foto = await request(app).get(fila.fotos[0].url).set('Authorization', `Bearer ${token}`);
    expect(foto.status).toBe(200);
  });

  it('no incluye los verificados ni los de otros organismos', async () => {
    const vecino = await crearVecino();
    const verificado = await reportar(vecino, { verificado: true });
    const pendiente = await reportar(await crearVecino(), { verificado: false });
    const otro = await crearOperador((await crearOrganismo()).area);

    const delOrganismo = (await pendientes()).body.reportes.map((r: { id: number }) => r.id);
    const deOtro = (await pendientes(otro.token)).body.reportes.map((r: { id: number }) => r.id);

    expect(delOrganismo).toContain(pendiente.id);
    expect(delOrganismo).not.toContain(verificado.id);
    expect(deOtro).not.toContain(pendiente.id);
  });

  it('un vecino no puede verla', async () => {
    const res = await pendientes(crearTokenAcceso(await crearVecino()));

    expect(res.status).toBe(403);
  });
});

describe('POST /api/reportes/:id/revision', () => {
  it('verificar un pendiente suma a la reputación, verifica y deriva el incidente y lo deja en la bitácora', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });
    const recalcular = vi.fn(async () => {});
    const darDeBaja = alCambiarIncidente(recalcular);

    const res = await revisar(reporte.id, { decision: 'VERIFICADO', comentario: 'Se ve claro en la foto' });
    darDeBaja();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: reporte.id,
      estadoVerificacion: 'VERIFICADO',
      incidente: { id: reporte.incidenteId, estado: 'DERIVADO' },
      vecino: { reputacion: 66.67 },
    });
    const guardado = await prisma.reporte.findUniqueOrThrow({ where: { id: reporte.id } });
    expect(guardado.estadoVerificacion).toBe('VERIFICADO');
    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 1, reportesDesestimados: 0 });
    expect(await movimientos(reporte.incidenteId)).toEqual([
      expect.objectContaining({
        tipo: 'CAMBIO_ESTADO',
        usuarioId: operador.id,
        estadoAnterior: 'REGISTRADO',
        estadoNuevo: 'VERIFICADO',
        comentario: `Reporte #${reporte.id} verificado por el operador: Se ve claro en la foto`,
      }),
      expect.objectContaining({
        tipo: 'DERIVACION',
        usuarioId: operador.id,
        areaId: area.id,
        estadoAnterior: 'VERIFICADO',
        estadoNuevo: 'DERIVADO',
      }),
    ]);
    // Avisa al módulo de prioridad (#61), dentro de la transacción.
    expect(recalcular).toHaveBeenCalledWith(expect.anything(), reporte.incidenteId);
  });

  it('desestimar el único reporte desestima el incidente y baja la reputación', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });

    const res = await revisar(reporte.id, { decision: 'DESESTIMADO' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estadoVerificacion: 'DESESTIMADO',
      incidente: { id: reporte.incidenteId, estado: 'DESESTIMADO' },
      vecino: { reputacion: 33.33 },
    });
    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 0, reportesDesestimados: 1 });
    expect(await movimientos(reporte.incidenteId)).toEqual([
      expect.objectContaining({
        tipo: 'CAMBIO_ESTADO',
        estadoAnterior: 'REGISTRADO',
        estadoNuevo: 'DESESTIMADO',
        comentario: `Reporte #${reporte.id} desestimado por el operador`,
      }),
    ]);
  });

  it('desestimar un reporte de un incidente con otro verificado no cambia su estado, pero sí su severidad', async () => {
    const verificado = await reportar(await crearVecino(), { verificado: true, severidad: 'MODERADA' });
    const pendiente = await reportar(await crearVecino(), { verificado: false, severidad: 'GRAVE' });
    // Los dos en el mismo lugar y de la misma categoría: quedan en el mismo incidente (#53).
    expect(pendiente.incidenteId).toBe(verificado.incidenteId);
    const antes = await prisma.incidente.findUniqueOrThrow({ where: { id: verificado.incidenteId } });
    // Empate entre MODERADA y GRAVE: la consolidada es la más alta.
    expect(antes).toMatchObject({ estado: 'DERIVADO', severidad: 'GRAVE', cantidadReportes: 2 });

    const res = await revisar(pendiente.id, { decision: 'DESESTIMADO', comentario: 'No es acá' });

    expect(res.status).toBe(200);
    const despues = await prisma.incidente.findUniqueOrThrow({ where: { id: verificado.incidenteId } });
    // El desestimado deja de contar en la cantidad de reportes, que ve el mapa.
    expect(despues).toMatchObject({ estado: 'DERIVADO', severidad: 'MODERADA', cantidadReportes: 1 });
    expect((await movimientos(verificado.incidenteId)).at(-1)).toMatchObject({
      tipo: 'COMENTARIO',
      usuarioId: operador.id,
      comentario: `Reporte #${pendiente.id} desestimado por el operador: No es acá`,
    });
  });

  it('un operador de otro organismo no puede revisar', async () => {
    const reporte = await reportar(await crearVecino(), { verificado: false });
    const otro = await crearOperador((await crearOrganismo()).area);

    const res = await revisar(reporte.id, { decision: 'VERIFICADO' }, otro.token);

    expect(res.status).toBe(403);
    const guardado = await prisma.reporte.findUniqueOrThrow({ where: { id: reporte.id } });
    expect(guardado.estadoVerificacion).toBe('PENDIENTE_REVISION');
  });

  it('un reporte ya revisado no se vuelve a revisar', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });
    await revisar(reporte.id, { decision: 'VERIFICADO' });

    const res = await revisar(reporte.id, { decision: 'DESESTIMADO' });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('REPORTE_YA_REVISADO');
    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 1, reportesDesestimados: 0 });
  });

  it('tampoco uno ya verificado', async () => {
    const reporte = await reportar(await crearVecino(), { verificado: true });

    const res = await revisar(reporte.id, { decision: 'DESESTIMADO' });

    expect(res.status).toBe(409);
  });

  it('dos revisiones a la vez: una se aplica y la otra encuentra el reporte ya revisado', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });

    const respuestas = await Promise.all([
      revisar(reporte.id, { decision: 'VERIFICADO' }),
      revisar(reporte.id, { decision: 'DESESTIMADO' }),
    ]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    const vecinoDespues = await historial(vecino.id);
    expect(vecinoDespues.reportesConfirmados + vecinoDespues.reportesDesestimados).toBe(1);
  });

  it('los pendientes de un incidente desestimado salen de la revisión y revisarlos da 409', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });
    const desestimar = await request(app)
      .post(`/api/incidentes/${reporte.incidenteId}/estado`)
      .set('Authorization', `Bearer ${token}`)
      .send({ estado: 'DESESTIMADO', comentario: 'No es un problema de la vía pública' });
    expect(desestimar.status).toBe(200);

    expect((await pendientes()).body.reportes.map((r: { id: number }) => r.id)).not.toContain(reporte.id);
    for (const decision of ['VERIFICADO', 'DESESTIMADO']) {
      const res = await revisar(reporte.id, { decision });
      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('INCIDENTE_CERRADO');
    }
    // Desestimar el incidente no toca a sus reportes ni la reputación (decisión del 22/10).
    const guardado = await prisma.reporte.findUniqueOrThrow({ where: { id: reporte.id } });
    expect(guardado.estadoVerificacion).toBe('PENDIENTE_REVISION');
    expect(await historial(vecino.id)).toMatchObject({ reportesConfirmados: 0, reportesDesestimados: 0 });
    // En el listado general sigue apareciendo, pendiente.
    const todos = await request(app)
      .get('/api/reportes')
      .query({ estado: 'PENDIENTE_REVISION' })
      .set('Authorization', `Bearer ${token}`);
    expect(todos.body.reportes.map((r: { id: number }) => r.id)).toContain(reporte.id);
  });

  it('un reporte que no existe da 404', async () => {
    const res = await revisar(2_000_000_000, { decision: 'VERIFICADO' });

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('REPORTE_NO_ENCONTRADO');
  });

  it('valida la decisión y el comentario', async () => {
    const reporte = await reportar(await crearVecino(), { verificado: false });

    const sinDecision = await revisar(reporte.id, {});
    const otraDecision = await revisar(reporte.id, { decision: 'PENDIENTE_REVISION' });
    const largo = await revisar(reporte.id, { decision: 'VERIFICADO', comentario: 'x'.repeat(1001) });

    expect([sinDecision.status, otraDecision.status, largo.status]).toEqual([400, 400, 400]);
    expect(otraDecision.body.error.detalles).toContainEqual({
      campo: 'decision',
      mensaje: 'Tiene que ser VERIFICADO o DESESTIMADO',
    });
  });

  it('un vecino no puede revisar', async () => {
    const vecino = await crearVecino();
    const reporte = await reportar(vecino, { verificado: false });

    const res = await revisar(reporte.id, { decision: 'VERIFICADO' }, crearTokenAcceso(vecino));

    expect(res.status).toBe(403);
  });
});

describe('GET /api/reportes', () => {
  const todos = (consulta: Record<string, string> = {}, conToken = token) =>
    request(app).get('/api/reportes').query(consulta).set('Authorization', `Bearer ${conToken}`);

  it('lista los reportes del organismo en cualquier estado, del más nuevo al más viejo', async () => {
    const verificado = await reportar(await crearVecino(), { verificado: true });
    const pendiente = await reportar(await crearVecino(), { verificado: false });
    const desestimado = await reportar(await crearVecino(), { verificado: false });
    await revisar(desestimado.id, { decision: 'DESESTIMADO' });

    const res = await todos();

    expect(res.status).toBe(200);
    const propios = res.body.reportes.filter((r: { id: number }) =>
      [verificado.id, pendiente.id, desestimado.id].includes(r.id),
    );
    expect(
      propios.map((r: { id: number; estadoVerificacion: string }) => [r.id, r.estadoVerificacion]),
    ).toEqual([
      [desestimado.id, 'DESESTIMADO'],
      [pendiente.id, 'PENDIENTE_REVISION'],
      [verificado.id, 'VERIFICADO'],
    ]);
    // Con los mismos datos que un pendiente, y sin publicación de la IA (lo decidieron el sistema y un operador).
    expect(propios[0]).toMatchObject({
      categoria: { id: categoria.id },
      senales: expect.any(Array),
      vecino: expect.objectContaining({ reputacion: expect.any(Number) }),
      propuestaIa: null,
      publicadoPorIaEn: null,
    });
  });

  it('filtra por estado y por categoría', async () => {
    const verificado = await reportar(await crearVecino(), { verificado: true });
    const pendiente = await reportar(await crearVecino(), { verificado: false });

    const verificados = await todos({ estado: 'VERIFICADO' });
    const deOtraCategoria = await todos({ categoriaId: '2000000000' });
    const deEsta = await todos({ categoriaId: String(categoria.id) });

    const ids = (res: request.Response) => res.body.reportes.map((r: { id: number }) => r.id);
    expect(ids(verificados)).toContain(verificado.id);
    expect(ids(verificados)).not.toContain(pendiente.id);
    expect(ids(deOtraCategoria)).toEqual([]);
    expect(ids(deEsta).sort()).toEqual([verificado.id, pendiente.id].sort());
  });

  it('dice cuándo caducó o venció el incidente del reporte, para que «Unir» no lo proponga', async () => {
    const reporte = await reportar(await crearVecino(), { verificado: true });
    const caducadoEn = async () =>
      (await todos()).body.reportes.find((r: { id: number }) => r.id === reporte.id).incidente.caducadoEn;
    expect(await caducadoEn()).toBeNull();

    const vencio = new Date(Date.now() - 60_000);
    await prisma.incidente.update({
      where: { id: reporte.incidenteId },
      data: { tipoVigencia: 'TEMPORAL', vigenteHasta: vencio },
    });
    // Vencido sin marcar, y después marcado por la tarea diaria: la fecha es la misma.
    expect(await caducadoEn()).toBe(vencio.toISOString());
    await caducarIncidentes([reporte.incidenteId]);
    const incidente = await prisma.incidente.findUniqueOrThrow({ where: { id: reporte.incidenteId } });
    expect(incidente.caducadoEn).toEqual(vencio);
    expect(await caducadoEn()).toBe(vencio.toISOString());
  });

  it('no incluye los de otros organismos', async () => {
    const reporte = await reportar(await crearVecino(), { verificado: true });
    const otro = await crearOperador((await crearOrganismo()).area);

    const res = await todos({}, otro.token);

    expect(res.body.reportes.map((r: { id: number }) => r.id)).not.toContain(reporte.id);
  });

  it('valida los filtros', async () => {
    const res = await todos({ estado: 'PUBLICADO' });

    expect(res.status).toBe(400);
    expect(res.body.error.detalles).toContainEqual({
      campo: 'estado',
      mensaje: 'Tiene que ser PENDIENTE_REVISION, VERIFICADO o DESESTIMADO',
    });
  });

  it('un vecino no puede verlo', async () => {
    const res = await todos({}, crearTokenAcceso(await crearVecino()));

    expect(res.status).toBe(403);
  });
});
