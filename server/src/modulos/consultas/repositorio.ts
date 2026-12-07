import { Prisma, type TipoPuntoInteres } from '@prisma/client';
import { prisma } from '../../compartido/prisma.js';
import { NOMBRE_GENERICO } from '../red/puntosInteres.js';

export interface Coordenadas {
  lat: number;
  lon: number;
}

export interface LugarConocido extends Coordenadas {
  nombre: string;
  tipo: TipoPuntoInteres;
  enZona: boolean;
}

// ST_MakePoint recibe primero la longitud y después la latitud.
const comoGeography = ({ lat, lon }: Coordenadas) =>
  Prisma.sql`ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography`;

const EN_ZONA = (lugar: Prisma.Sql) =>
  Prisma.sql`EXISTS (SELECT 1 FROM zona_piloto z WHERE z.activa AND ST_Covers(z.geometria, ${lugar}))`;

const COLUMNAS = Prisma.sql`
  p.nombre, p.tipo, ST_Y(p.ubicacion::geometry) AS lat, ST_X(p.ubicacion::geometry) AS lon,
  ${EN_ZONA(Prisma.sql`p.ubicacion`)} AS "enZona"`;

// Los que no tienen nombre en OSM se guardaron con el de su tipo: no sirven para buscarlos por nombre.
const GENERICOS = Object.values(NOMBRE_GENERICO);

/**
 * Los puntos de interés con nombre propio, primero los de la zona piloto. Las paradas solo si están en la zona:
 * en la ciudad son cientos y casi ninguna se busca por nombre.
 */
export function lugaresConNombre() {
  return prisma.$queryRaw<LugarConocido[]>`
    SELECT * FROM (
      SELECT ${COLUMNAS} FROM punto_interes p WHERE p.nombre <> ALL(${GENERICOS}::text[])
    ) l
    WHERE l.tipo <> 'PARADA_TRANSPORTE' OR l."enZona"
    ORDER BY l."enZona" DESC, l.nombre`;
}

/** El punto de interés de esa clase más cercano a la referencia; sin referencia, uno de la zona piloto. */
export async function masCercano(clase: TipoPuntoInteres, referencia: Coordenadas | null) {
  const orden = referencia
    ? Prisma.sql`p.ubicacion <-> ${comoGeography(referencia)}`
    : Prisma.sql`"enZona" DESC`;
  const [lugar] = await prisma.$queryRaw<LugarConocido[]>`
    SELECT ${COLUMNAS} FROM punto_interes p
    WHERE p.tipo = ${clase}::tipo_punto_interes
    ORDER BY ${orden}, p.id
    LIMIT 1`;
  return lugar;
}

/** Si el punto queda dentro de alguna zona piloto activa. */
export async function enZona(punto: Coordenadas) {
  const [fila] = await prisma.$queryRaw<[{ enZona: boolean }]>`
    SELECT ${EN_ZONA(comoGeography(punto))} AS "enZona"`;
  return fila.enZona;
}

export async function perfilDelUsuario(usuarioId: number) {
  const usuario = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    select: { perfilMovilidadId: true },
  });
  return usuario?.perfilMovilidadId ?? null;
}
