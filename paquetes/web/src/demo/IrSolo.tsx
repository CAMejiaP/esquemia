import { tr } from '@esquemia/nucleo';
import { Cloud, RotateCw } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { AQUI, DE_AQUI } from '../puente.ts';
import { CUENTAS, haySesion, irACuenta } from './cuentas.ts';
import { avisarAntesDeIr } from './llevar.ts';

const CLAVE = 'esquemia-aqui';
/** Mientras se abre sola no se hace esperar más que esto: aquí también se puede diseñar. */
const ESPERA = 4000;

/** En esta pestaña se eligió seguir sin cuenta. */
const quedarse = () => {
  try {
    sessionStorage.setItem(CLAVE, 'si');
  } catch {
    // Sin almacenamiento, vale hasta que se abra de nuevo.
  }
};
const seQueda = () => {
  try {
    return sessionStorage.getItem(CLAVE) !== null;
  } catch {
    return false;
  }
};
if (location.hash === AQUI) quedarse();

/** Solo al abrir la dirección sola: nunca a mitad de un diagrama, ni al volver a la lista. */
let porIr = !!CUENTAS && ['', '#/'].includes(location.hash) && haySesion() && !seQueda();

/** Con la sesión iniciada, la versión sin cuenta lleva a la cuenta. Si no contesta, se queda aquí. */
export function IrSolo({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<'aqui' | 'yendo' | 'caida'>(porIr ? 'yendo' : 'aqui');

  useEffect(() => {
    porIr = false;
    if (estado !== 'yendo') return;
    const seguir = new AbortController();
    (async () => {
      await avisarAntesDeIr();
      const fue = await irACuenta(`/${DE_AQUI}`, { seguir: seguir.signal, espera: ESPERA });
      if (!fue && !seguir.signal.aborted) setEstado('caida');
    })();
    return () => seguir.abort();
  }, [estado]);

  if (estado === 'yendo') {
    return (
      <main className="yendo">
        <Cloud aria-hidden="true" />
        <h1>{tr('Abriendo tu cuenta')}</h1>
        <p role="status">{tr('Ya iniciaste sesión en este navegador.')}</p>
        <button
          type="button"
          className="boton"
          onClick={() => {
            quedarse();
            setEstado('aqui');
          }}
        >
          {tr('Quedarme sin cuenta')}
        </button>
      </main>
    );
  }
  return (
    <>
      {estado === 'caida' && (
        <div className="aviso-copia aviso-caida">
          <p role="status">
            <strong>{tr('Tu cuenta no responde ahora.')}</strong>{' '}
            {tr('Puedes diseñar aquí mientras tanto, y llevarlo cuando vuelva.')}
          </p>
          <button type="button" className="boton" onClick={() => setEstado('yendo')}>
            <RotateCw />
            {tr('Reintentar')}
          </button>
        </div>
      )}
      {children}
    </>
  );
}
