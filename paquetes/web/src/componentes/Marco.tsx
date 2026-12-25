import { tr } from '@esquemia/nucleo';
import { LayoutGrid, LogOut, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import paquete from '../../package.json' with { type: 'json' };
import { pedir } from '../api.ts';
import { SelectorIdioma } from '../idioma.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';
import { Ilustracion } from './Ilustracion.tsx';
import { Inicial } from './Inicial.tsx';
import { Marca } from './Marca.tsx';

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
          <NavLink to="/" end>
            <LayoutGrid />
            <span>{tr('Proyectos')}</span>
          </NavLink>
          {usuario.esAdministrador && (
            <NavLink to="/administracion">
              <ShieldCheck />
              <span>{tr('Administración')}</span>
            </NavLink>
          )}
          <NavLink
            to="/perfil"
            title={tr('Tu cuenta: {correo}', { correo: usuario.correo })}
            className="barra-cuenta"
          >
            <Inicial nombre={usuario.nombre} />
            <span>{usuario.nombre}</span>
          </NavLink>
          <button
            type="button"
            className="boton-icono"
            aria-label={tr('Salir')}
            title={tr('Salir')}
            onClick={salir}
          >
            <LogOut />
          </button>
        </nav>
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
