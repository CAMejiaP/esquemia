import { tr } from '@esquemia/nucleo';
import { useState } from 'react';
import { Link } from 'react-router';
import { EN_DEMO, ErrorPeticion, pedir } from '../api.ts';
import { trNodos } from '../idioma.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';

/** El servidor contesta lo mismo si no existe que si no es para esa cuenta, y aquí tampoco se distingue. */
export const esSinAcceso = (error: Error) =>
  !EN_DEMO && error instanceof ErrorPeticion && [403, 404].includes(error.estado);

/** Lo que ve quien abre un enlace que su cuenta no puede abrir. */
export function SinAcceso() {
  const { correo } = useUsuario();
  const { actualizar } = useSesion();
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState('');

  const usarOtra = async () => {
    try {
      await pedir('DELETE', '/sesion');
      // Al quedarse sin sesión se anota esta dirección, y con la otra cuenta se vuelve a ella.
      await actualizar();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="sin-acceso">
      <h1>{tr('Este enlace no se puede abrir con tu cuenta')}</h1>
      <p>
        {trNodos(
          'Entraste como {correo}. Puede que lo compartieran con otro correo, que aún no lo compartan contigo o que ya no exista.',
          { correo: <strong>{correo}</strong> },
        )}
      </p>
      <p>
        {tr(
          'Pide a quien te lo envió que comparta el proyecto con tu correo, y vuelve a abrir el enlace.',
        )}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="acciones">
        {/* Sin HTTPS el navegador no deja copiar. */}
        {navigator.clipboard && (
          <button
            type="button"
            className="boton"
            onClick={() =>
              navigator.clipboard.writeText(correo).then(
                () => setCopiado(true),
                () => setError(tr('No se pudo copiar. Selecciona el texto y cópialo.')),
              )
            }
          >
            {copiado ? tr('Copiado') : tr('Copiar mi correo')}
          </button>
        )}
        <button type="button" className="boton" onClick={usarOtra}>
          {tr('Usar otra cuenta')}
        </button>
        <Link to="/" className="boton boton-principal">
          {tr('Ir a mis proyectos')}
        </Link>
      </div>
    </section>
  );
}
