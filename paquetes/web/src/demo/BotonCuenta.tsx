import { tr } from '@esquemia/nucleo';
import { ArrowRight, Cloud, CloudCheck, CloudUpload, LogIn, Monitor } from 'lucide-react';
import { type MouseEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { CUENTAS, haySesion, irACuenta } from './cuentas.ts';

/** Lleva a la cuenta. Si no contesta, lo dice y deja seguir aquí. */
function useIr(ruta: string) {
  const [estado, setEstado] = useState<'quieto' | 'yendo' | 'caida'>('quieto');
  const ir = async () => {
    setEstado('yendo');
    // Al irse, el botón se queda ocupado hasta que cambia la página; al volver atrás, no.
    addEventListener('pageshow', () => setEstado('quieto'), { once: true });
    if (!(await irACuenta(ruta))) setEstado('caida');
  };
  const caida =
    estado === 'caida' &&
    createPortal(
      <Dialogo titulo={tr('Las cuentas no responden ahora')} cerrar={() => setEstado('quieto')}>
        <p>
          {tr(
            'Puedes seguir diseñando aquí. Lo que hagas se guarda en este navegador, y lo llevas a tu cuenta cuando vuelva.',
          )}
        </p>
        <div className="acciones">
          <button type="button" className="boton" onClick={ir}>
            {tr('Reintentar')}
          </button>
          <button
            type="button"
            className="boton boton-principal"
            onClick={() => setEstado('quieto')}
          >
            {tr('Seguir aquí')}
          </button>
        </div>
      </Dialogo>,
      document.body,
    );
  return { ir, caida, ocupado: estado === 'yendo' };
}

/** En la barra: entrar, o volver a la cuenta si ya se entró. */
export function BotonEntrar() {
  const dentro = haySesion();
  const { ir, caida, ocupado } = useIr('/');
  if (!CUENTAS) return null;
  const Icono = dentro ? Cloud : LogIn;
  return (
    <>
      <button
        type="button"
        className="boton boton-principal boton-entrar"
        title={
          dentro
            ? tr('Abrir lo que guardaste en tu cuenta')
            : tr('Guarda tus diagramas en línea y ábrelos desde cualquier equipo')
        }
        onClick={ir}
        disabled={ocupado}
        aria-busy={ocupado}
      >
        <Icono />
        <span>{dentro ? tr('Mi cuenta') : tr('Entrar')}</span>
      </button>
      {caida}
    </>
  );
}

export function GuardarEnCuenta() {
  const { ir, caida, ocupado } = useIr(haySesion() ? '/traer' : '/registro#traer');
  if (!CUENTAS) return null;
  return (
    <>
      <button
        type="button"
        className="boton boton-principal"
        onClick={ir}
        disabled={ocupado}
        aria-busy={ocupado}
      >
        <CloudUpload />
        {tr('Guardar en mi cuenta')}
      </button>
      {caida}
    </>
  );
}

/** La otra forma de no perder lo hecho, además del archivo. */
export const OfrecerCuenta = () =>
  CUENTAS && (
    <div className="ofrecer-cuenta">
      <p>
        <strong>{tr('¿Los quieres en todos tus equipos?')}</strong>
        <small>{tr('Con una cuenta gratis se guardan en línea y puedes compartirlos.')}</small>
      </p>
      <GuardarEnCuenta />
    </div>
  );

const rutaDe = (id: number | null) => (id === null ? '/' : `/proyectos/${id}`);

interface PropsEnlace {
  id: number | null;
  titulo?: string | undefined;
  children: React.ReactNode;
}

/** Un enlace de verdad: también se abre en otra pestaña. */
export function EnlaceCuenta({ id, titulo, children }: PropsEnlace) {
  const { ir, caida } = useIr(rutaDe(id));
  const alPulsar = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    ir();
  };
  return (
    <>
      <a href={`${CUENTAS}${rutaDe(id)}`} title={titulo} onClick={alPulsar}>
        {children}
      </a>
      {caida}
    </>
  );
}

export const EnTuCuenta = () => (
  <span className="en-tu-cuenta">
    <CloudCheck aria-hidden="true" />
    {tr('En tu cuenta: ábrelo allá')}
  </span>
);

/** Lo que se agrega al menú de un proyecto que ya está en la cuenta. */
export const OpcionesEnCuenta = ({ aqui, alla }: { aqui: number; alla: number | null }) => (
  <>
    <a href={`${CUENTAS}${rutaDe(alla)}`}>
      <ArrowRight />
      {tr('Abrir en mi cuenta')}
    </a>
    <Link to={`/proyectos/${aqui}`}>
      <Monitor />
      {tr('Abrir la copia de aquí')}
    </Link>
    <hr />
  </>
);
