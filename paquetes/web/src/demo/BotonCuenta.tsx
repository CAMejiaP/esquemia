import { tr } from '@esquemia/nucleo';
import {
  ArrowRight,
  Cloud,
  CloudCheck,
  CloudUpload,
  LogIn,
  Monitor,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { type MouseEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Menu } from '../componentes/Menu.tsx';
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

/** En la barra: iniciar sesión y crear una cuenta, o volver a ella si ya se entró. */
export function BotonEntrar() {
  const cuenta = useIr('/');
  const entrar = useIr('/entrar');
  const crear = useIr('/registro');
  if (!CUENTAS) return null;
  if (haySesion()) {
    return (
      <>
        <button
          type="button"
          className="boton boton-principal boton-entrar"
          title={tr('Abrir lo que guardaste en tu cuenta')}
          onClick={cuenta.ir}
          disabled={cuenta.ocupado}
          aria-busy={cuenta.ocupado}
        >
          <Cloud />
          <span>{tr('Mi cuenta')}</span>
        </button>
        {cuenta.caida}
      </>
    );
  }
  const ocupado = entrar.ocupado || crear.ocupado;
  return (
    <>
      <button
        type="button"
        className="boton boton-suave en-ancho"
        onClick={entrar.ir}
        disabled={ocupado}
        aria-busy={entrar.ocupado}
      >
        {tr('Iniciar sesión')}
      </button>
      <button
        type="button"
        className="boton boton-principal en-ancho"
        title={tr('Guarda tus diagramas en línea y ábrelos desde cualquier equipo')}
        onClick={crear.ir}
        disabled={ocupado}
        aria-busy={crear.ocupado}
      >
        {tr('Crear cuenta')}
      </button>
      {/* En un teléfono no caben los dos. */}
      <div className="en-angosto">
        <Menu
          etiqueta={tr('Iniciar sesión o crear cuenta')}
          clase="boton boton-principal boton-entrar"
          boton={
            <>
              <UserRound />
              <span>{tr('Cuenta')}</span>
            </>
          }
        >
          <button type="button" onClick={entrar.ir} disabled={ocupado}>
            <LogIn />
            {tr('Iniciar sesión')}
          </button>
          <button type="button" onClick={crear.ir} disabled={ocupado}>
            <UserPlus />
            {tr('Crear cuenta')}
          </button>
        </Menu>
      </div>
      {entrar.caida}
      {crear.caida}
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
