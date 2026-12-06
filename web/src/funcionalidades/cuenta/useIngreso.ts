import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCortina } from '../../compartido/componentes/Cortina.js';
import { useAlmacen, useCliente } from '../../compartido/red/clienteContexto.js';
import { crearRepositorioAuth } from '../../compartido/red/repositorioAuth.js';
import { destinoTrasIngreso } from '../../compartido/sesion/usuario.js';
import { useSesion } from '../../compartido/sesion/sesionContexto.js';

export interface DatosIngreso {
  email: string;
  clave: string;
}

export function useIngreso() {
  const cliente = useCliente();
  const almacen = useAlmacen();
  const navegar = useNavigate();
  const { state } = useLocation();
  const { guardarSesion } = useSesion();
  const { correr } = useCortina();
  const repositorio = useMemo(() => crearRepositorioAuth(cliente), [cliente]);

  return useMutation({
    mutationFn: ({ email, clave }: DatosIngreso) => repositorio.ingreso(email, clave),
    onSuccess: (ingreso) => {
      // Queda guardada en localStorage: al recargar o volver a abrir el
      // navegador la sesión sigue (docs/api.md).
      almacen.guardar({
        tokenAcceso: ingreso.tokenAcceso,
        tokenRenovacion: ingreso.tokenRenovacion,
      });
      // La entrada pasa detrás de la cortina, con el saludo por su nombre.
      const nombre = ingreso.usuario.nombre.trim().split(/\s+/)[0];
      return correr(nombre ? `¡Hola, ${nombre}!` : '¡Hola!', () => {
        guardarSesion(ingreso.usuario);
        navegar(destinoTrasIngreso(state, ingreso.usuario), { replace: true });
      });
    },
  });
}
