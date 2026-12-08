import { readFile } from 'node:fs/promises';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { asegurarUsuarioSistema } from '../compartido/usuarioSistema.js';
import { claveRegla, type ReglaTramo } from '../modulos/recorridos/calculo.js';
import { leerZonasPiloto } from '../modulos/red/zonaPiloto.js';
import {
  AREAS,
  ARCHIVO_ZONAS_PILOTO,
  ATRIBUTOS_TRAMO_PERFIL,
  CATEGORIAS,
  CLAVE_USUARIOS_PRUEBA,
  MATRIZ_CATEGORIA_PERFIL,
  ORGANISMO,
  PARAMETROS,
  PARAMETROS_RETIRADOS,
  PERFILES,
  USUARIOS_PRUEBA,
  USUARIOS_PRUEBA_RETIRADOS,
} from './datos.js';

async function leerArchivoZonas(archivo: string) {
  try {
    return leerZonasPiloto(await readFile(archivo, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`No se encontró el archivo de zonas piloto: ${archivo}`, { cause: error });
    }
    throw error;
  }
}

/**
 * Carga el catálogo, los parámetros, las zonas piloto y, si se pide, los usuarios de prueba. Se puede correr
 * las veces que haga falta: cada dato se busca por su nombre o clave, así que nunca se duplica.
 *
 * Lo que administra el administrador (organismo, áreas, categorías, perfiles, la matriz y los valores de los
 * parámetros, #167) **solo se agrega si falta**: lo que ya existe no se toca, así no se pierde lo que ajustó. Las
 * zonas piloto, los usuarios de prueba y el usuario de SnapIt sí vuelven a como están acá. Las zonas salen de
 * `db/datos/zona-piloto.geojson` (o del archivo que se pase).
 */
export async function cargarSemilla(
  prisma: PrismaClient,
  {
    usuariosPrueba,
    claveUsuarios = CLAVE_USUARIOS_PRUEBA,
    archivoZonasPiloto = ARCHIVO_ZONAS_PILOTO,
  }: { usuariosPrueba: boolean; claveUsuarios?: string; archivoZonasPiloto?: string },
) {
  // Fuera de la transacción: bcrypt tarda y la transacción tiene un tiempo máximo.
  const hashClavePrueba = await bcrypt.hash(claveUsuarios, 10);
  const zonasPiloto = await leerArchivoZonas(archivoZonasPiloto);

  // Son unas 200 consultas seguidas: se amplían los tiempos por defecto de Prisma (2 s para empezar, 5 s en total).
  // Contra la base de producción desde una PC cada consulta viaja por internet: 60 s no alcanzaban.
  return prisma.$transaction(
    async (tx) => {
      // organismo y area no tienen nombre único en el modelo: se busca primero y después se crea o actualiza.
      const existente = await tx.organismo.findFirst({ where: { nombre: ORGANISMO.nombre } });
      const organismo = existente ?? (await tx.organismo.create({ data: ORGANISMO }));

      const areas = new Map<string, number>();
      for (const area of AREAS) {
        const encontrada = await tx.area.findFirst({
          where: { organismoId: organismo.id, nombre: area.nombre },
        });
        const guardada =
          encontrada ?? (await tx.area.create({ data: { ...area, organismoId: organismo.id } }));
        areas.set(area.nombre, guardada.id);
      }

      const categorias = new Map<string, number>();
      for (const { nombre, descripcion, area, tipoVigencia, diasCaducidad, peso } of CATEGORIAS) {
        const datos = {
          descripcion,
          areaId: areas.get(area)!,
          tipoVigenciaDefault: tipoVigencia,
          diasCaducidadDefault: diasCaducidad,
          pesoSeveridadBase: peso,
        };
        const categoria = await tx.categoria.upsert({
          where: { nombre },
          create: { nombre, ...datos },
          update: {},
        });
        categorias.set(nombre, categoria.id);
      }

      const perfiles = new Map<string, number>();
      for (const { nombre, descripcion } of PERFILES) {
        const perfil = await tx.perfilMovilidad.upsert({
          where: { nombre },
          create: { nombre, descripcion },
          update: {},
        });
        perfiles.set(nombre, perfil.id);
      }

      for (const [categoria, efectos] of Object.entries(MATRIZ_CATEGORIA_PERFIL)) {
        for (const [perfil, efecto] of Object.entries(efectos)) {
          const categoriaId = categorias.get(categoria)!;
          const perfilMovilidadId = perfiles.get(perfil)!;
          const datos =
            efecto === 'intransitable'
              ? { intransitable: true, factorPenalizacion: '1.00' }
              : { intransitable: false, factorPenalizacion: efecto.toFixed(2) };
          await tx.categoriaPerfil.upsert({
            where: { categoriaId_perfilMovilidadId: { categoriaId, perfilMovilidadId } },
            create: { categoriaId, perfilMovilidadId, ...datos },
            update: {},
          });
        }
      }

      // El tipo y la descripción son del código y se actualizan; el valor, una vez cargado, es del administrador.
      for (const { clave, valor, tipo, descripcion } of PARAMETROS) {
        await tx.parametroSistema.upsert({
          where: { clave },
          create: { clave, valor, tipo, descripcion },
          update: { tipo, descripcion },
        });
      }
      await tx.parametroSistema.deleteMany({ where: { clave: { in: PARAMETROS_RETIRADOS } } });

      // La clave lleva el id del perfil y no su nombre: así sigue valiendo si el administrador lo renombra.
      let atributosTramo = 0;
      for (const [regla, { describe, efectos }] of Object.entries(ATRIBUTOS_TRAMO_PERFIL)) {
        for (const [perfil, efecto] of Object.entries(efectos)) {
          const clave = claveRegla(regla as ReglaTramo, perfiles.get(perfil)!);
          const datos = {
            tipo: 'factor',
            descripcion: `Cuánto le cuesta a ${perfil} pasar por ${describe}: un número que multiplica el costo del tramo (1 no lo cambia) o «intransitable» para que el recorrido lo evite`,
          };
          const valor = efecto === 'intransitable' ? efecto : efecto.toFixed(1);
          await tx.parametroSistema.upsert({
            where: { clave },
            create: { clave, valor, ...datos },
            update: datos,
          });
          atributosTramo++;
        }
      }

      // zona_piloto no tiene nombre único en el modelo y la geometría no la escribe Prisma: SQL a mano.
      for (const { nombre, geometria } of zonasPiloto) {
        const geojson = JSON.stringify(geometria);
        const [{ valido, motivo }] = await tx.$queryRaw<[{ valido: boolean; motivo: string }]>`
          SELECT ST_IsValid(g) AS valido, ST_IsValidReason(g) AS motivo FROM ST_GeomFromGeoJSON(${geojson}) AS g`;
        if (!valido) throw new Error(`El polígono de la zona piloto «${nombre}» no es válido: ${motivo}`);

        const actualizadas = await tx.$executeRaw`
          UPDATE zona_piloto SET geometria = ST_GeomFromGeoJSON(${geojson})::geography, activa = true
          WHERE nombre = ${nombre}`;
        if (actualizadas === 0) {
          await tx.$executeRaw`
            INSERT INTO zona_piloto (nombre, geometria) VALUES (${nombre}, ST_GeomFromGeoJSON(${geojson})::geography)`;
        }
      }

      // También en producción: con él firma SnapIt sus comentarios (compartido/usuarioSistema.ts).
      await asegurarUsuarioSistema(tx);

      if (usuariosPrueba) {
        // Baja lógica, no borrado: pueden tener reportes, revisiones o movimientos a su nombre.
        await tx.usuario.updateMany({
          where: { email: { in: USUARIOS_PRUEBA_RETIRADOS }, eliminadoEn: null },
          data: { eliminadoEn: new Date() },
        });
        for (const { email, nombre, rol, area } of USUARIOS_PRUEBA) {
          const datos = {
            nombre,
            rol,
            organismoId: rol === 'VECINO' ? null : organismo.id,
            areaId: area ? areas.get(area)! : null,
            eliminadoEn: null,
          };
          const usuario = await tx.usuario.findUnique({ where: { email } });
          if (!usuario) {
            await tx.usuario.create({
              data: { email, passwordHash: hashClavePrueba, emailVerificadoEn: new Date(), ...datos },
            });
            continue;
          }
          // El hash cambia en cada corrida (bcrypt usa una sal nueva): solo se reemplaza si la clave cambió.
          const claveIgual = await bcrypt.compare(claveUsuarios, usuario.passwordHash);
          await tx.usuario.update({
            where: { email },
            data: {
              ...datos,
              ...(claveIgual ? {} : { passwordHash: hashClavePrueba }),
              emailVerificadoEn: usuario.emailVerificadoEn ?? new Date(),
            },
          });
        }
      }

      return {
        areas: areas.size,
        categorias: categorias.size,
        perfiles: perfiles.size,
        matriz: categorias.size * perfiles.size,
        parametros: PARAMETROS.length,
        atributosTramo,
        zonasPiloto: zonasPiloto.length,
        usuarios: usuariosPrueba ? USUARIOS_PRUEBA.length : 0,
      };
    },
    { maxWait: 15_000, timeout: 600_000 },
  );
}
