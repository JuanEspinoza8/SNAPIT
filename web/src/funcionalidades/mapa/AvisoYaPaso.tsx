import { IconoCalendario } from '../../compartido/componentes/Iconos.js';

/**
 * Un incidente que ya no está en el mapa de hoy (caducó o se le venció la vigencia), abierto desde un día
 * anterior: se lee una semana más, pero ya no se confirma, se sigue ni se comenta.
 */
export function AvisoYaPaso() {
  return (
    <p className="flex items-start gap-2 rounded-md border border-borde bg-superficie-alterna px-3 py-2 text-sm text-texto">
      <IconoCalendario className="mt-0.5 h-4 w-4 shrink-0 text-texto-secundario" />
      <span>
        <strong>Esto ya pasó.</strong> Dejó de estar en el mapa de hoy: lo ves porque volviste a ese día. Ya
        no se puede confirmar, seguir ni comentar.
      </span>
    </p>
  );
}
