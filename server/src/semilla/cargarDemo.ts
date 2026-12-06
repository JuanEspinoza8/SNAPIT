import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { analizarFoto } from '../compartido/analisisFoto.js';
import { prisma } from '../compartido/prisma.js';
import { caducarIncidentes } from '../modulos/incidentes/caducidad.js';
import { crearReporte } from '../modulos/reportes/servicio.js';
import { revisarReporte } from '../modulos/verificacion/revision.js';
import { USUARIOS_PRUEBA } from './datos.js';

/**
 * Cada reporte de la demo: la foto (dentro de la carpeta), qué eligió el vecino y, si se quiere, quién y dónde.
 * Sin punto se usa el que trae la foto en su EXIF, como hacen la web y la app; si tampoco trae, uno de Neuquén.
 */
const esquemaManifiesto = z.array(
  z.object({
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
    // Publicado: lo verifica un administrador al cargarlo, sin pasar por la IA. Para lo que tiene que verse ya
    // publicado (un hecho de días anteriores); lo que se quiere procesar en vivo se deja sin esto.
    publicado: z.boolean().optional(),
  }),
);

export type ReporteDemo = z.infer<typeof esquemaManifiesto>[number];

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
  const manifiesto = esquemaManifiesto.parse(
    JSON.parse(await readFile(path.join(carpeta, 'demo.json'), 'utf8')),
  );
  // Lo más viejo primero, de a un día por vez: los reportes de un mismo día se agrupan entre sí (el agrupador no
  // suma a un incidente vencido) y recién después se llevan a su fecha, para que lo de hoy no se sume a lo que ya
  // caducó.
  const dias = [...new Set(manifiesto.map((r) => r.haceDias ?? 0))].sort((a, b) => b - a);
  const resultados = [];
  for (const dia of dias) {
    const delDia = manifiesto
      .map((reporte, indice) => ({ reporte, indice }))
      .filter(({ reporte }) => (reporte.haceDias ?? 0) === dia);
    resultados.push(...(await cargarDia(carpeta, delDia)));
  }
  return resultados;
}

async function cargarDia(carpeta: string, delDia: { reporte: ReporteDemo; indice: number }[]) {
  const categorias = await prisma.categoria.findMany({
    where: { activa: true },
    select: { id: true, nombre: true },
  });
  const vecinosDeLaSemilla = USUARIOS_PRUEBA.filter((u) => u.rol === 'VECINO').map((u) => u.email);

  const resultados = [];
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

    const foto = await readFile(path.join(carpeta, reporte.foto));
    const punto = await puntoDe(reporte, foto, indice);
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
    const fecha = fechaDe(reporte);
    if (fecha) await llevarAFecha(creado.id, fecha);
    resultados.push({ foto: reporte.foto, vecino: email, punto: punto.de, ...creado });
  }
  // Con todos los reportes del día en su fecha, cada incidente toma la suya y vence cuando le habría tocado.
  const incidentes = [
    ...new Set(resultados.map((r) => r.incidenteId).filter((id): id is number => id !== null)),
  ];
  if (delDia.some(({ reporte }) => fechaDe(reporte))) await fecharIncidentes(incidentes);
  return resultados;
}

/** La fecha del reporte en hora de Argentina, o null si es de ahora. */
function fechaDe(reporte: ReporteDemo): Date | null {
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
  const [fila] = await prisma.$queryRaw<{ organismoId: number }[]>`
    SELECT a.organismo_id AS "organismoId"
    FROM reporte r JOIN categoria c ON c.id = r.categoria_id JOIN area a ON a.id = c.area_id
    WHERE r.id = ${reporteId}`;
  const admin = await prisma.usuario.findFirst({ where: { rol: 'ADMINISTRADOR', eliminadoEn: null } });
  if (!admin || !fila)
    throw new Error('No hay un administrador para publicar los reportes. ¿Corriste npm run semilla?');
  const sesion = { id: admin.id, rol: admin.rol, organismoId: fila.organismoId, areaId: null };
  await revisarReporte(sesion, { id: String(reporteId) }, { decision: 'VERIFICADO' });
}

async function llevarAFecha(reporteId: number, fecha: Date) {
  await prisma.$executeRaw`
    UPDATE reporte SET registrado_en = ${fecha}, creado_en = ${fecha} WHERE id = ${reporteId}`;
}

/**
 * Cada incidente toma la fecha de su primer reporte y, si es temporal, vence a los días de su categoría contados
 * desde ahí. Lo que ya venció se caduca como lo haría la tarea diaria: sale del mapa de hoy y queda para consultar.
 */
async function fecharIncidentes(ids: number[]) {
  if (ids.length === 0) return;
  await prisma.$executeRaw`
    WITH primero AS (
      SELECT incidente_id AS id, min(registrado_en) AS fecha
      FROM reporte WHERE incidente_id = ANY(${ids}) GROUP BY incidente_id
    )
    UPDATE incidente i
    SET primer_reporte_en = primero.fecha,
        creado_en = primero.fecha,
        vigente_hasta = CASE WHEN i.tipo_vigencia = 'TEMPORAL' AND c.dias_caducidad_default IS NOT NULL
                             THEN primero.fecha + make_interval(days => c.dias_caducidad_default)
                             ELSE i.vigente_hasta END
    FROM primero, categoria c
    WHERE i.id = primero.id AND c.id = i.categoria_id`;
  const vencidos = await prisma.incidente.findMany({
    where: { id: { in: ids }, vigenteHasta: { lte: new Date() }, caducadoEn: null },
    select: { id: true },
  });
  await caducarIncidentes(vencidos.map((i) => i.id));
}

async function puntoDe(reporte: ReporteDemo, foto: Buffer, indice: number) {
  if (reporte.lat !== undefined && reporte.lon !== undefined) {
    return { lat: reporte.lat, lon: reporte.lon, de: 'demo.json' };
  }
  const { latitud, longitud } = (await analizarFoto(foto))?.exif ?? { latitud: null, longitud: null };
  if (latitud !== null && longitud !== null) return { lat: latitud, lon: longitud, de: 'la foto' };
  return { lat: CENTRO.lat - indice * CUADRA_GRADOS, lon: CENTRO.lon, de: 'el centro de Neuquén' };
}
