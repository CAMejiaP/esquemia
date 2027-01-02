import { tr } from '@esquemia/nucleo';
import { LogOut, Settings, UserRound } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import paquete from '../../package.json' with { type: 'json' };
import { EN_DEMO, pedir } from '../api.ts';
import { CUENTAS } from '../demo/cuentas.ts';
import { MenuIdioma } from '../idioma.tsx';
import { OpcionesSinCuenta } from '../paginas/Traer.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';
import { alSalir } from '../volver.ts';
import { Ilustracion } from './Ilustracion.tsx';
import { Inicial } from './Inicial.tsx';
import { Marca } from './Marca.tsx';
import { Menu } from './Menu.tsx';

/** La licencia pide ofrecer el código a quien usa Esquemia. Si la modificas, enlaza el tuyo. */
export const CODIGO = 'https://github.com/CAMejiaP/esquemia';

export function PieDePagina() {
  const { privacidad } = useSesion();
  return (
    <footer className="pie-pagina">
      <span>Esquemia {paquete.version}</span>
      {privacidad && <Link to="/privacidad">{tr('Privacidad')}</Link>}
      {EN_DEMO && CUENTAS && <a href="../#instalar">{tr('Instalar en tu servidor')}</a>}
      <a href={CODIGO} target="_blank" rel="noreferrer">
        {tr('Código abierto, AGPL-3.0')}
      </a>
      <a href={`${CODIGO}#${tr('marcas')}`} target="_blank" rel="noreferrer">
        {tr('Las marcas son de sus dueños')}
      </a>
    </footer>
  );
}

/** Barra superior de las páginas con sesión. */
export function Marco({ children }: { children?: ReactNode }) {
  const { actualizar } = useSesion();
  const usuario = useUsuario();
  const [error, setError] = useState('');
  const enProyecto = useLocation().pathname.startsWith('/proyectos/');

  const salir = async () => {
    try {
      await pedir('DELETE', '/sesion');
      alSalir();
      await actualizar();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <header className="barra">
        <Link to="/" className="marca">
          <Marca />
          Esquemia
        </Link>
        <nav aria-label={tr('Principal')}>
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive || enProyecto ? 'active' : '')}
          >
            {tr('Proyectos')}
          </NavLink>
        </nav>
        <MenuIdioma />
        <Menu
          etiqueta={tr('Tu cuenta: {correo}', { correo: usuario.correo })}
          clase="boton boton-suave barra-cuenta"
          boton={
            <>
              <Inicial nombre={usuario.nombre} />
              <span>{usuario.nombre}</span>
            </>
          }
        >
          <div className="menu-quien">
            <strong>{usuario.nombre}</strong>
            <small>{usuario.correo}</small>
          </div>
          <hr />
          <Link to="/perfil">
            <UserRound />
            {tr('Tu cuenta')}
          </Link>
          <OpcionesSinCuenta />
          {usuario.esAdministrador && (
            <Link to="/administracion">
              <Settings />
              {tr('Administración')}
            </Link>
          )}
          <hr />
          <button type="button" onClick={salir}>
            <LogOut />
            {tr('Salir')}
          </button>
        </Menu>
      </header>
      <main className="contenido">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {children ?? <Outlet />}
      </main>
      <PieDePagina />
    </>
  );
}

/** Páginas sin sesión: el formulario, y al lado lo que se hace con Esquemia. */
export function MarcoAcceso() {
  return (
    <div className="acceso">
      <main className="acceso-hoja">
        <div className="acceso-barra">
          <Link to="/" className="marca">
            <Marca lado={32} />
            Esquemia
          </Link>
          <MenuIdioma />
        </div>
        <div className="acceso-formulario">
          <Outlet />
        </div>
        <PieDePagina />
      </main>
      <aside className="acceso-muestra">
        <Ilustracion />
        <p>{tr('Dibuja tus tablas, únelas y llévate el script.')}</p>
      </aside>
    </div>
  );
}
