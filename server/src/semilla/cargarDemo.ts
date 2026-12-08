import { readFile } from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { z } from 'zod';
import { almacenFotos } from '../compartido/almacenFotos.js';
import { analizarFoto } from '../compartido/analisisFoto.js';
import { prisma } from '../compartido/prisma.js';
import { caducarIncidentes } from '../modulos/incidentes/caducidad.js';
import { unirIncidentes } from '../modulos/incidentes/union.js';
import { crearReporte } from '../modulos/reportes/servicio.js';
import { revisarReporte } from '../modulos/verificacion/revision.js';
import { CLAVE_USUARIOS_PRUEBA, USUARIOS_PRUEBA } from './datos.js';

const MINUTOS_SEMANA = 7 * 24 * 60;

/**
 * Cada reporte de la demo: la foto (dentro de la carpeta), qué eligió el vecino y, si se quiere, quién y dónde.
 * Sin punto se usa el que trae la foto en su EXIF, como hacen la web y la app; si tampoco trae, uno de Neuquén.
 */
const esquemaReporte = z
  .object({
    foto: z.string().min(1),
    categoria: z.string().min(1),
    gravedad: z.enum(['LEVE', 'MODERADA', 'GRAVE']),
    descripcion: z.string().max(1000).optional(),
    vecino: z.email().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
    // Cuándo pasó: hace cuántos días (0 = hoy, hasta 7, lo que se puede consultar en el mapa) y a qué hora de
    // Argentina. Sin esto, ahora. Sirve para mostrar un hecho de días anteriores que ya caducó.
    haceDias: z.int().min(0).max(7).optional(),
    hora: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'La hora va como HH:MM' })
      .optional(),
    // O hace cuántos minutos, contados desde que se carga: un hecho que «está pasando» cuando se carga un rato
    // antes de la exposición, sea la hora que sea.
    haceMinutos: z.int().min(0).max(MINUTOS_SEMANA).optional(),
    // Publicado: lo verifica un administrador al cargarlo, sin pasar por la IA. Para lo que tiene que verse ya
    // publicado (un hecho de días anteriores); lo que se quiere procesar en vivo se deja sin esto.
    publicado: z.boolean().optional(),
    // Reescribe el EXIF de la foto con la fecha y el punto del reporte, como si la hubiera sacado ahí y en ese
    // momento: los controles la dan por reciente y en el lugar. Para fotos sin EXIF o de otro día.
    exifDelReporte: z.boolean().optional(),
    // Lo que hicieron otros vecinos con la publicación: comentarios (a cuántos minutos del reporte) y me gusta.
    comentarios: z
      .array(
        z.object({
          vecino: z.email(),
          texto: z.string().min(1).max(1000),
          despuesMin: z.int().min(0).max(MINUTOS_SEMANA),
        }),
      )
      .optional(),
    meGusta: z.array(z.email()).optional(),
    // La foto (de este mismo demo.json y día) de cuyo incidente es el mismo problema: si quedó en otro incidente
    // (sacada de lejos, fuera del radio de agrupación), un administrador los une, como desde la bandeja.
    unirA: z.string().min(1).optional(),
    // Cuánto dura su incidente, por encima de lo que dice la categoría: «fija», no vence nunca (sigue en el mapa
    // de hoy hasta que se quite la demo); «vencida», venció al terminar su día y solo se ve eligiendo ese día.
    vigencia: z.enum(['fija', 'vencida']).optional(),
  })
  .refine((r) => r.haceMinutos === undefined || (r.haceDias === undefined && r.hora === undefined), {
    error: 'haceMinutos no se combina con haceDias ni con hora',
  });

/** Un vecino de la demo: se crea si no existe, con la clave de los usuarios de la demo. */
const esquemaVecino = z.object({ email: z.email(), nombre: z.string().min(1).max(120) });

/** Una lista de reportes o, para sumar vecinos propios, `{ vecinos, reportes }`. */
const esquemaManifiesto = z
  .union([
    z.array(esquemaReporte),
    z.object({ vecinos: z.array(esquemaVecino).default([]), reportes: z.array(esquemaReporte) }),
  ])
  .transform((m) => (Array.isArray(m) ? { vecinos: [], reportes: m } : m));

export type ReporteDemo = z.infer<typeof esquemaReporte>;

// Centro de Neuquén: los reportes sin ubicación se reparten alrededor, uno por cuadra, para que no se agrupen.
const CENTRO = { lat: -38.9516, lon: -68.0591 };
const CUADRA_GRADOS = 0.0012;

/**
 * Carga como reportes de vecinos las fotos de una carpeta, según su `demo.json`: sirve para preparar la
 * exposición con casos variados (una foto en el lugar, una sin GPS del mismo problema, una mascota, una categoría
 * equivocada) y procesarlos con la IA en vivo. Los reportes entran como cualquier otro: pendientes, con sus
 * controles y agrupados. Devuelve qué pasó con cada uno.
 */
export async function cargarDemo(carpeta: string) {
  const { vecinos, reportes: manifiesto } = esquemaManifiesto.parse(
    JSON.parse(await readFile(path.join(carpeta, 'demo.json'), 'utf8')),
  );
  await asegurarVecinos(vecinos);
  // Lo más viejo primero, de a un día por vez: los reportes de un mismo día se agrupan entre sí (el agrupador no
  // suma a un incidente vencido) y recién después se llevan a su fecha, para que lo de hoy no se sume a lo que ya
  // caducó.
  const diaDe = (r: ReporteDemo) => r.haceDias ?? Math.floor((r.haceMinutos ?? 0) / (24 * 60));
  const dias = [...new Set(manifiesto.map(diaDe))].sort((a, b) => b - a);
  const resultados = [];
  for (const dia of dias) {
    const delDia = manifiesto
      .map((reporte, indice) => ({ reporte, indice }))
      .filter(({ reporte }) => diaDe(reporte) === dia);
    resultados.push(...(await cargarDia(carpeta, delDia)));
  }
  return resultados;
}

/**
 * Saca de la base lo que cargó un `demo.json`: los reportes de sus `vecinos` (con sus fotos), sus comentarios y me
 * gusta, y los incidentes que quedan sin reportes. Los vecinos quedan, para volver a cargarla. Sirve para recargar
 * un hecho con `haceMinutos` antes de la exposición, así vuelve a estar pasando. Los reportes sin `vecino` propio
 * son de los usuarios de prueba, que comparten otros datos: esos no se tocan.
 */
export async function quitarDemo(carpeta: string) {
  const { vecinos } = esquemaManifiesto.parse(
    JSON.parse(await readFile(path.join(carpeta, 'demo.json'), 'utf8')),
  );
  const usuarios = await prisma.usuario.findMany({
    where: { email: { in: vecinos.map((v) => v.email) } },
    select: { id: true },
  });
  const ids = usuarios.map((u) => u.id);
  const reportes = await prisma.reporte.findMany({
    where: { usuarioId: { in: ids } },
    select: { id: true, incidenteId: true, fotografias: { select: { rutaArchivo: true } } },
  });
  const incidentes = [...new Set(reportes.flatMap((r) => (r.incidenteId === null ? [] : [r.incidenteId])))];

  const quitados = await prisma.$transaction(async (tx) => {
    const comentarios = await tx.comentario.deleteMany({ where: { usuarioId: { in: ids } } });
    const meGusta = await tx.meGustaReporte.deleteMany({ where: { usuarioId: { in: ids } } });
    await tx.reporte.deleteMany({ where: { id: { in: reportes.map((r) => r.id) } } });
    const vacios = await tx.incidente.deleteMany({
      where: { id: { in: incidentes }, reportes: { none: {} } },
    });
    return {
      reportes: reportes.length,
      incidentes: vacios.count,
      comentarios: comentarios.count,
      meGusta: meGusta.count,
    };
  });
  // Los archivos, después: si la base fallaba, las fotos seguían haciendo falta.
  await Promise.all(
    reportes.flatMap((r) => r.fotografias.map((f) => almacenFotos.borrar(f.rutaArchivo).catch(() => {}))),
  );
  return quitados;
}

/**
 * Crea los vecinos de la demo que falten, con el correo ya confirmado. La clave es la de CLAVE_USUARIOS_DEMO; en
 * desarrollo, sin ella, la de los usuarios de prueba. En producción nunca esa: está en el repo, que es público.
 */
async function asegurarVecinos(vecinos: z.infer<typeof esquemaVecino>[]) {
  if (vecinos.length === 0) return;
  const clave =
    process.env.CLAVE_USUARIOS_DEMO ||
    (process.env.NODE_ENV === 'production' ? undefined : CLAVE_USUARIOS_PRUEBA);
  if (!clave) {
    throw new Error(
      'Los vecinos de la demo necesitan CLAVE_USUARIOS_DEMO: en producción no se usa la de prueba',
    );
  }
  const passwordHash = await bcrypt.hash(clave, 10);
  for (const { email, nombre } of vecinos) {
    await prisma.usuario.upsert({
      where: { email },
      create: { email, nombre, rol: 'VECINO', passwordHash, emailVerificadoEn: new Date() },
      update: { nombre },
    });
  }
}

async function cargarDia(carpeta: string, delDia: { reporte: ReporteDemo; indice: number }[]) {
  const categorias = await prisma.categoria.findMany({
    where: { activa: true },
    select: { id: true, nombre: true },
  });
  const vecinosDeLaSemilla = USUARIOS_PRUEBA.filter((u) => u.rol === 'VECINO').map((u) => u.email);

  const resultados: (Awaited<ReturnType<typeof crearReporte>> & {
    foto: string;
    vecino: string;
    punto: string;
  })[] = [];
  for (const { reporte, indice } of delDia) {
    const categoria = categorias.find((c) => c.nombre.toLowerCase() === reporte.categoria.toLowerCase());
    if (!categoria) {
      throw new Error(
        `${reporte.foto}: no existe la categoría «${reporte.categoria}». Hay: ${categorias.map((c) => c.nombre).join(', ')}`,
      );
    }
    const email = reporte.vecino ?? vecinosDeLaSemilla[indice % vecinosDeLaSemilla.length]!;
    const vecino = await prisma.usuario.findFirst({ where: { email, rol: 'VECINO', eliminadoEn: null } });
    if (!vecino) throw new Error(`${reporte.foto}: no existe el vecino ${email}. ¿Corriste npm run semilla?`);

    const original = await readFile(path.join(carpeta, reporte.foto));
    const punto = await puntoDe(reporte, original, indice);
    const fecha = fechaDe(reporte);
    const foto = reporte.exifDelReporte
      ? await conExifDelReporte(original, fecha ?? new Date(), punto)
      : original;
    // Desde acá, lo que deje la publicación (movimientos, el agradecimiento de SnapIt) se lleva a la fecha.
    const desde = new Date();
    const creado = await crearReporte(
      vecino.id,
      {
        categoriaId: String(categoria.id),
        severidadDeclarada: reporte.gravedad,
        descripcion: reporte.descripcion,
        lat: String(punto.lat),
        lon: String(punto.lon),
        origen: 'APP_MOVIL',
      },
      foto,
    );
    if (reporte.publicado) await publicar(creado.id);
    if (fecha) await llevarAFecha(creado.id, fecha, desde);
    await sumarInteracciones(creado.id, vecino.id, fecha ?? new Date(), reporte);
    resultados.push({ foto: reporte.foto, vecino: email, punto: punto.de, ...creado });
  }
  // Con todos los reportes del día en su fecha, cada incidente toma la suya y vence cuando le habría tocado.
  const incidentes = [
    ...new Set(resultados.map((r) => r.incidenteId).filter((id): id is number => id !== null)),
  ];
  // Los que tienen una vigencia pedida no se caducan acá: se unen activos y la vigencia se fija al final.
  const conVigencia = new Set(
    delDia
      .filter(({ reporte }) => reporte.vigencia)
      .map(({ reporte }) => resultados.find((r) => r.foto === reporte.foto)!.incidenteId),
  );
  if (delDia.some(({ reporte }) => fechaDe(reporte))) await fecharIncidentes(incidentes, conVigencia);
  // Las uniones al final, con cada incidente ya en su fecha: el principal toma el primer reporte de todos.
  for (const { reporte } of delDia) {
    if (!reporte.unirA) continue;
    const duplicado = resultados.find((r) => r.foto === reporte.foto)!;
    const principal = resultados.find((r) => r.foto === reporte.unirA);
    if (!principal) throw new Error(`${reporte.foto}: unirA «${reporte.unirA}» no es una foto de ese día`);
    if (!duplicado.incidenteId || !principal.incidenteId || duplicado.incidenteId === principal.incidenteId) {
      continue;
    }
    // Otra foto del mismo incidente ya lo unió.
    const yaUnido = await prisma.incidente.findUnique({
      where: { id: duplicado.incidenteId },
      select: { incidentePrincipalId: true },
    });
    if (yaUnido?.incidentePrincipalId === principal.incidenteId) continue;
    await unirIncidentes(
      await sesionAdministrador(duplicado.id),
      { id: String(duplicado.incidenteId) },
      { principalId: principal.incidenteId, comentario: 'Es el mismo problema, visto desde otro lugar' },
    );
  }
  // Por último, la vigencia pedida: después de las uniones, que solo se hacen entre incidentes activos.
  for (const { reporte } of delDia) {
    const { incidenteId } = resultados.find((r) => r.foto === reporte.foto)!;
    if (reporte.vigencia && incidenteId !== null) {
      await fijarVigencia(incidenteId, reporte.vigencia, fechaDe(reporte) ?? new Date());
    }
  }
  return resultados;
}

/**
 * «fija»: el incidente pasa a permanente y la tarea diaria nunca lo caduca. «vencida»: vence al terminar el día
 * del reporte (en hora de Argentina; si ese día no terminó, ahora) y se caduca: sale del mapa de hoy y queda en el
 * de ese día.
 */
async function fijarVigencia(incidenteId: number, vigencia: 'fija' | 'vencida', fecha: Date) {
  if (vigencia === 'fija') {
    await prisma.incidente.update({
      where: { id: incidenteId },
      data: { tipoVigencia: 'PERMANENTE', vigenteHasta: null, caducadoEn: null },
    });
    return;
  }
  const dia = new Date(fecha.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const finDelDia = new Date(new Date(`${dia}T00:00:00-03:00`).getTime() + 86_400_000);
  await prisma.incidente.update({
    where: { id: incidenteId },
    data: { tipoVigencia: 'TEMPORAL', vigenteHasta: new Date(Math.min(finDelDia.getTime(), Date.now())) },
  });
  await caducarIncidentes([incidenteId]);
}

/** La fecha del reporte en hora de Argentina, o null si es de ahora. */
function fechaDe(reporte: ReporteDemo): Date | null {
  if (reporte.haceMinutos !== undefined) return new Date(Date.now() - reporte.haceMinutos * 60_000);
  if (reporte.haceDias === undefined && reporte.hora === undefined) return null;
  // El día de hoy en Argentina (UTC−3), menos los días pedidos, a la hora pedida (o a las 12).
  const hoy = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const base = new Date(`${hoy}T${reporte.hora ?? '12:00'}:00-03:00`);
  const fecha = new Date(base.getTime() - (reporte.haceDias ?? 0) * 86_400_000);
  // Nada en el futuro: un «hoy a las 23:00» cargado a la tarde queda en este momento.
  return fecha > new Date() ? new Date() : fecha;
}

/** Lo verifica un administrador, como desde /revision: queda publicado, con su prioridad y sus avisos. */
async function publicar(reporteId: number) {
  await revisarReporte(
    await sesionAdministrador(reporteId),
    { id: String(reporteId) },
    { decision: 'VERIFICADO' },
  );
}

/** Un administrador del organismo que atiende el reporte, como si hubiera ingresado. */
async function sesionAdministrador(reporteId: number) {
  const [fila] = await prisma.$queryRaw<{ organismoId: number }[]>`
    SELECT a.organismo_id AS "organismoId"
    FROM reporte r JOIN categoria c ON c.id = r.categoria_id JOIN area a ON a.id = c.area_id
    WHERE r.id = ${reporteId}`;
  const admin = await prisma.usuario.findFirst({ where: { rol: 'ADMINISTRADOR', eliminadoEn: null } });
  if (!admin || !fila)
    throw new Error('No hay un administrador para publicar los reportes. ¿Corriste npm run semilla?');
  return { id: admin.id, rol: admin.rol, organismoId: fila.organismoId, areaId: null };
}

/**
 * El reporte pasa a su fecha. Lo que dejó al cargarse (los movimientos del incidente y el agradecimiento de
 * SnapIt) queda un par de minutos después: si no, la historia diría que se verificó horas antes de este momento.
 */
async function llevarAFecha(reporteId: number, fecha: Date, desde: Date) {
  const publicadoEn = new Date(Math.min(fecha.getTime() + 2 * 60_000, Date.now()));
  await prisma.$executeRaw`
    UPDATE reporte SET registrado_en = ${fecha}, creado_en = ${fecha} WHERE id = ${reporteId}`;
  await prisma.$executeRaw`
    UPDATE comentario SET creado_en = ${publicadoEn} WHERE reporte_id = ${reporteId} AND creado_en >= ${desde}`;
  await prisma.$executeRaw`
    UPDATE movimiento_incidente SET creado_en = ${publicadoEn}
    WHERE creado_en >= ${desde} AND incidente_id = (SELECT incidente_id FROM reporte WHERE id = ${reporteId})`;
}

/** Los comentarios y me gusta de otros vecinos: después del reporte, nunca en el futuro. */
async function sumarInteracciones(reporteId: number, autorId: number, fecha: Date, reporte: ReporteDemo) {
  const comentarios = reporte.comentarios ?? [];
  const meGusta = reporte.meGusta ?? [];
  const emails = [...new Set([...comentarios.map((c) => c.vecino), ...meGusta])];
  if (emails.length === 0) return;
  const usuarios = await prisma.usuario.findMany({
    where: { email: { in: emails }, eliminadoEn: null },
    select: { id: true, email: true },
  });
  const idDe = new Map(usuarios.map((u) => [u.email, u.id]));
  const falta = emails.find((e) => !idDe.has(e));
  if (falta) throw new Error(`${reporte.foto}: no existe el usuario ${falta}`);

  const ahora = Date.now();
  const aLos = (minutos: number) => new Date(Math.min(fecha.getTime() + minutos * 60_000, ahora));
  if (comentarios.length > 0) {
    await prisma.comentario.createMany({
      data: comentarios.map((c) => ({
        reporteId,
        usuarioId: idDe.get(c.vecino)!,
        texto: c.texto,
        creadoEn: aLos(c.despuesMin),
      })),
    });
  }
  // El autor no se da me gusta a sí mismo.
  const conMeGusta = meGusta.map((e) => idDe.get(e)!).filter((id) => id !== autorId);
  await prisma.meGustaReporte.createMany({
    data: conMeGusta.map((usuarioId, i) => ({ reporteId, usuarioId, creadoEn: aLos(3 + i * 4) })),
    skipDuplicates: true,
  });
}

/**
 * La foto como la habría guardado el celular en ese momento y lugar: JPEG, derecha y con la fecha (hora de
 * Argentina) y el GPS en el EXIF. Lo que traía antes se descarta.
 */
async function conExifDelReporte(foto: Buffer, fecha: Date, punto: { lat: number; lon: number }) {
  const local = new Date(fecha.getTime() - 3 * 3_600_000).toISOString();
  const exifFecha = `${local.slice(0, 10).replaceAll('-', ':')} ${local.slice(11, 19)}`;
  return sharp(foto)
    .rotate()
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { DateTime: exifFecha },
      IFD2: { DateTimeOriginal: exifFecha, OffsetTimeOriginal: '-03:00' },
      IFD3: {
        GPSLatitudeRef: punto.lat < 0 ? 'S' : 'N',
        GPSLatitude: gradosMinutosSegundos(punto.lat),
        GPSLongitudeRef: punto.lon < 0 ? 'W' : 'E',
        GPSLongitude: gradosMinutosSegundos(punto.lon),
      },
    })
    .toBuffer();
}

/** Una coordenada como la guarda el EXIF: grados, minutos y segundos, como fracciones. */
function gradosMinutosSegundos(valor: number) {
  const absoluto = Math.abs(valor);
  const grados = Math.floor(absoluto);
  const minutos = Math.floor((absoluto - grados) * 60);
  const segundos = Math.round(((absoluto - grados) * 60 - minutos) * 60 * 10_000);
  return `${grados}/1 ${minutos}/1 ${segundos}/10000`;
}

/**
 * Cada incidente toma la fecha de su primer reporte y, si es temporal, vence a los días de su categoría contados
 * desde ahí. Lo que ya venció se caduca como lo haría la tarea diaria: sale del mapa de hoy y queda para consultar.
 */
async function fecharIncidentes(ids: number[], sinCaducar: Set<number | null>) {
  if (ids.length === 0) return;
  // Los de vigencia pedida siguen activos hasta el final (las uniones piden incidentes vigentes).
  const excluidos = [...sinCaducar].filter((id): id is number => id !== null);
  await prisma.$executeRaw`
    WITH primero AS (
      SELECT incidente_id AS id, min(registrado_en) AS fecha
      FROM reporte WHERE incidente_id = ANY(${ids}) GROUP BY incidente_id
    )
    UPDATE incidente i
    SET primer_reporte_en = primero.fecha,
        creado_en = primero.fecha,
        vigente_hasta = CASE WHEN i.id = ANY(${excluidos}::int[]) THEN i.vigente_hasta
                             WHEN i.tipo_vigencia = 'TEMPORAL' AND c.dias_caducidad_default IS NOT NULL
                             THEN primero.fecha + make_interval(days => c.dias_caducidad_default)
                             ELSE i.vigente_hasta END
    FROM primero, categoria c
    WHERE i.id = primero.id AND c.id = i.categoria_id`;
  const vencidos = await prisma.incidente.findMany({
    where: { id: { in: ids }, vigenteHasta: { lte: new Date() }, caducadoEn: null },
    select: { id: true },
  });
  await caducarIncidentes(vencidos.map((i) => i.id).filter((id) => !excluidos.includes(id)));
}

async function puntoDe(reporte: ReporteDemo, foto: Buffer, indice: number) {
  if (reporte.lat !== undefined && reporte.lon !== undefined) {
    return { lat: reporte.lat, lon: reporte.lon, de: 'demo.json' };
  }
  const { latitud, longitud } = (await analizarFoto(foto))?.exif ?? { latitud: null, longitud: null };
  if (latitud !== null && longitud !== null) return { lat: latitud, lon: longitud, de: 'la foto' };
  return { lat: CENTRO.lat - indice * CUADRA_GRADOS, lon: CENTRO.lon, de: 'el centro de Neuquén' };
}
