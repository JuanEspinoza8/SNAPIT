import { Link } from 'react-router-dom';
import { useSesion } from '../sesion/sesionContexto.js';
import { esVecino } from '../sesion/usuario.js';
import { IconoCamara } from './Iconos.js';

/**
 * El acceso a reportar un problema, en el inicio, el mapa y el perfil. Siempre va al formulario: sin sesión,
 * RutaProtegida lo manda a ingresar y después vuelve. Un operador o un administrador no reportan: no lo ven.
 */
export function BotonReportar() {
  const { estado, usuario } = useSesion();
  if (estado === 'cargando' || (usuario && !esVecino(usuario))) return null;

  return (
    <Link
      to="/reportar"
      title={usuario ? undefined : 'Ingresá para reportar un problema'}
      // El botón principal de la web: el amarillo de la marca, que sube apenas al pasar el mouse.
      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-acento px-4 py-2 text-sm font-semibold text-sobre-acento shadow-sm ring-1 ring-black/5 transition duration-200 hover:shadow-md motion-safe:hover:-translate-y-px"
    >
      <IconoCamara />
      Reportar
    </Link>
  );
}
