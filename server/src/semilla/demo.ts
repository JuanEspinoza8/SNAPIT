import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

// Carga los reportes de la demo desde una carpeta con fotos y su demo.json (ver README, «Reportes para la demo»).
// npm run demo:reportes -- <carpeta>
// npm run demo:quitar -- <carpeta>    saca lo que cargó, para volver a cargarlo
config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const quitar = process.argv.includes('--quitar');
const carpeta = process.argv.slice(2).find((arg) => arg !== '--quitar');
if (!carpeta) {
  console.error('Falta la carpeta: npm run demo:reportes -- <carpeta con las fotos y demo.json>');
  process.exit(1);
}

// Después de leer el .env: la configuración del servidor se valida al importarla.
const { cargarDemo, quitarDemo } = await import('./cargarDemo.js');
const { reintentarPendientes } = await import('../modulos/geocodificacion/servicio.js');
const { prisma } = await import('../compartido/prisma.js');
try {
  if (quitar) {
    console.log('Quitado:', await quitarDemo(carpeta));
  } else {
    const resultados = await cargarDemo(carpeta);
    console.table(
      resultados.map((r) => ({
        foto: r.foto,
        vecino: r.vecino,
        reporte: r.id,
        incidente: r.incidenteId,
        'controles (0-100)': r.nivelConfianza,
        punto: r.punto,
      })),
    );
    // Cada reporte pide su dirección sin esperar: antes de salir se completan las que no llegaron.
    const { completados } = await reintentarPendientes();
    if (completados > 0) console.log(`Direcciones completadas: ${completados}`);
    console.log('Listo. Los que quedaron pendientes se procesan con la IA desde /revision.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
