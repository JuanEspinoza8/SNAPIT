import { useState } from 'react';
import { Modal } from '../../compartido/componentes/Modal.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { useCambiarSeguimiento, useSeguimiento } from './consultas.js';
import { usePermisos } from './Interacciones.js';

/**
 * «Seguir» ⇄ «Dejar de seguir» el problema: quien lo sigue recibe en la app un aviso cada vez que cambia de estado.
 * Antes de seguirlo, una ventana explica qué significa; dejar de seguir no necesita explicación. Solo el vecino.
 */
export function BotonSeguir({ incidenteId }: { incidenteId: number }) {
  const { vecino } = usePermisos();
  const seguimiento = useSeguimiento(incidenteId, vecino);
  const cambiar = useCambiarSeguimiento(incidenteId);
  const [explicando, setExplicando] = useState(false);
  if (!vecino) return null;

  const siguiendo = seguimiento.data?.siguiendo === true;
  const ocupado = seguimiento.isPending || cambiar.isPending;

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={ocupado}
        aria-pressed={siguiendo}
        onClick={() => (siguiendo ? cambiar.mutate(false) : setExplicando(true))}
        className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
          siguiendo
            ? 'border border-borde text-texto-secundario hover:bg-superficie-alterna'
            : 'bg-acento text-sobre-acento shadow-sm hover:shadow-md'
        }`}
      >
        <span aria-hidden="true">{siguiendo ? '🔕' : '🔔'}</span>
        {siguiendo ? 'Dejar de seguir' : 'Seguir'}
      </button>
      {cambiar.isError && (
        <p role="alert" className="text-sm text-peligro">
          {aErrorApi(cambiar.error).mensaje}
        </p>
      )}

      {explicando && (
        <Modal titulo="Seguir este problema" ancho="max-w-md" alCerrar={() => setExplicando(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-texto">
              Te avisamos en la app cada vez que cambie: cuando se verifique, se derive al área que lo
              atiende, se empiece a arreglar o se resuelva. Así te enterás de lo que pasa sin tener que
              buscarlo.
            </p>
            <p className="text-sm text-texto-secundario">Podés dejar de seguirlo cuando quieras.</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExplicando(false)}
                className="rounded-md px-4 py-2 text-sm font-semibold text-texto-secundario hover:bg-superficie-alterna"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setExplicando(false);
                  cambiar.mutate(true);
                }}
                className="rounded-md bg-acento px-4 py-2 text-sm font-semibold text-sobre-acento shadow-sm"
              >
                Seguir
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
