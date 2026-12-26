import { tr } from '@esquemia/nucleo';
import { LogOut, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import paquete from '../../package.json' with { type: 'json' };
import { pedir } from '../api.ts';
import { SelectorIdioma } from '../idioma.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';
import { Ilustracion } from './Ilustracion.tsx';
import { Inicial } from './Inicial.tsx';
import { Marca } from './Marca.tsx';
import { Menu } from './Menu.tsx';

/** La licencia pide ofrecer el código a quien usa Esquemia. Si la modificas, enlaza el tuyo. */
export const CODIGO = 'https://github.com/CAMejiaP/esquemia';

export function PieDePagina() {
  return (
    <footer className="pie-pagina">
      <span>Esquemia {paquete.version}</span>
      <a href={CODIGO} target="_blank" rel="noreferrer">
        {tr('Código abierto, AGPL-3.0')}
      </a>
      <a href={`${CODIGO}#${tr('marcas')}`} target="_blank" rel="noreferrer">
        {tr('Las marcas son de sus dueños')}
      </a>
      <SelectorIdioma />
    </footer>
  );
}

/** Barra superior de las páginas con sesión. */
export function Marco() {
  const { actualizar } = useSesion();
  const usuario = useUsuario();
  const [error, setError] = useState('');
  const enProyecto = useLocation().pathname.startsWith('/proyectos/');

  const salir = async () => {
    try {
      await pedir('DELETE', '/sesion');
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
          {usuario.esAdministrador && (
            <NavLink to="/administracion">{tr('Administración')}</NavLink>
          )}
        </nav>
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
          <Link to="/perfil">
            <UserRound />
            {tr('Tu cuenta')}
          </Link>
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
        <Outlet />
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
        <Link to="/" className="marca">
          <Marca lado={32} />
          Esquemia
        </Link>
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
