import { tr } from '@esquemia/nucleo';
import { Download } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { Marca } from '../componentes/Marca.tsx';
import { PieDePagina } from '../componentes/Marco.tsx';
import { MenuIdioma } from '../idioma.tsx';

/** Lo que rodea a los proyectos en la demo: sin cuenta, y con el camino para instalar Esquemia. */
export function MarcoDemo() {
  return (
    <>
      <header className="barra">
        <Link to="/" className="marca">
          <Marca />
          Esquemia
        </Link>
        <MenuIdioma />
        <a className="boton" href="../#instalar">
          <Download />
          {tr('Instalar')}
        </a>
      </header>
      <main className="contenido">
        <p className="demo-aviso">
          <strong>{tr('Versión de prueba.')}</strong>{' '}
          {tr(
            'Tus diagramas se guardan solo en este navegador, que puede borrarlos si pasas días sin entrar. Descarga el script de lo que quieras conservar. Para compartir proyectos y diseñar en equipo, instala Esquemia en tu servidor.',
          )}
        </p>
        <Outlet />
      </main>
      <PieDePagina />
    </>
  );
}
