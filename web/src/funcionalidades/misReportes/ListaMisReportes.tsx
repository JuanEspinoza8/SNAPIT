import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { Cargando } from '../../compartido/componentes/Cargando.js';
import { Modal } from '../../compartido/componentes/Modal.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { FichaIncidente } from '../mapa/FichaIncidente.js';
import { FilaReporte } from './FilaReporte.js';
import { useMisReportes } from './useMisReportes.js';

/**
 * Los reportes del vecino de la sesión, del más nuevo al más viejo, en una grilla de fotos. Uno publicado lleva a su
 * publicación; uno que todavía no, abre la ficha de su problema en una ventana. Están en su perfil (PaginaPerfil).
 */
export function ListaMisReportes() {
  const { data, isPending, isError, error, refetch, isFetching } = useMisReportes();
  const [seleccion, setSeleccion] = useState<number | null>(null);

  return (
    <>
      {isPending && <Cargando />}

      {isError && (
        <AvisoError error={aErrorApi(error)} alReintentar={() => void refetch()} reintentando={isFetching} />
      )}

      {data && data.length === 0 && <SinReportes />}

      {data && data.length > 0 && (
        // Tres fotos por fila, cuadradas y casi pegadas, como un perfil de Instagram.
        <ul aria-label="Mis reportes" className="grid grid-cols-3 gap-1">
          {data.map((reporte) => (
            <FilaReporte key={reporte.id} reporte={reporte} alAbrirFicha={setSeleccion} />
          ))}
        </ul>
      )}

      {/* La ficha del problema de un reporte que todavía no se publicó, en una ventana. */}
      {seleccion !== null && (
        <Modal ancho="max-w-md" alCerrar={() => setSeleccion(null)}>
          <FichaIncidente id={seleccion} alCerrar={() => setSeleccion(null)} />
        </Modal>
      )}
    </>
  );
}

/** Lo que se ve cuando el vecino todavía no reportó nada. */
function SinReportes() {
  return (
    <div className="tarjeta p-6 text-center">
      <p className="font-semibold text-texto">Todavía no hiciste reportes</p>
      <p className="mt-1 text-sm text-texto-secundario">
        Cuando reportes un problema, acá vas a ver en qué estado está.
      </p>
      <Link
        to="/reportar"
        className="mt-4 inline-block rounded-md bg-primario px-4 py-2 text-sm font-semibold text-sobre-primario hover:opacity-90"
      >
        Reportar un problema
      </Link>
    </div>
  );
}
