import { tr } from '@esquemia/nucleo';
import { Download, HardDriveDownload, Server } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { Marca } from '../componentes/Marca.tsx';
import { PieDePagina } from '../componentes/Marco.tsx';
import { MenuIdioma } from '../idioma.tsx';
import { callar, type EstadoCopia, useCopia } from './copia.ts';
import { DialogoCopia, guardarCopia } from './DialogoCopia.tsx';

/** En la dirección vieja se avisa: lo guardado en el navegador no pasa solo a la nueva. */
const MUDANZA = location.hostname === 'camejiap.github.io' ? 'esquemia.com' : null;

/** Lo que rodea a los proyectos en línea: sin cuenta, con la copia a mano. */
export function MarcoDemo() {
  const estado = useCopia();
  const [abierto, setAbierto] = useState(false);
  /** Cambia al traer proyectos, para que la lista se lea de nuevo. */
  const [lectura, setLectura] = useState(0);
  const pendientes = estado?.sinCopia ?? 0;
  return (
    <>
      <header className="barra barra-en-linea">
        <Link to="/" className="marca">
          <Marca />
          Esquemia
        </Link>
        <MenuIdioma />
        <a className="boton boton-suave" href="../#instalar" title={tr('Instalar en tu servidor')}>
          <Server />
          <span>{tr('Instalar')}</span>
        </a>
        <button
          type="button"
          className="boton"
          title={pendientes ? tr('Hay cambios sin copia') : tr('Tus diagramas y sus copias')}
          onClick={() => setAbierto(true)}
        >
          <HardDriveDownload />
          <span>{tr('Guardar copia')}</span>
          {pendientes > 0 && <i className="punto-pendiente" />}
        </button>
      </header>
      <main className="contenido">
        {MUDANZA ? (
          <Mudanza a={MUDANZA} estado={estado} />
        ) : (
          estado?.recordar && <Recordar estado={estado} />
        )}
        <Outlet key={lectura} />
      </main>
      <PieDePagina />
      {abierto && (
        <DialogoCopia cerrar={() => setAbierto(false)} alAgregar={() => setLectura((n) => n + 1)} />
      )}
    </>
  );
}

function Guardar() {
  const [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="boton boton-principal"
        onClick={() =>
          guardarCopia().then(
            () => setError(''),
            (e: Error) => setError(e.message),
          )
        }
      >
        <Download />
        {tr('Guardar todo en un archivo')}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function Recordar({ estado }: { estado: EstadoCopia }) {
  return (
    <div className="aviso-copia">
      <p>
        <strong>
          {estado.sinCopia === 1
            ? tr('1 diagrama con cambios sin copia.')
            : tr('{n} diagramas con cambios sin copia.', { n: estado.sinCopia })}
        </strong>{' '}
        {tr('Solo están en este navegador.')}
      </p>
      <button type="button" className="boton boton-suave" onClick={callar}>
        {tr('Ahora no')}
      </button>
      <Guardar />
    </div>
  );
}

function Mudanza({ a, estado }: { a: string; estado: EstadoCopia | null }) {
  // Solo con los ejemplos no hay nada que llevarse.
  if (!estado || (!estado.ultima && !estado.sinCopia)) return null;
  const lista = !estado.sinCopia;
  return (
    <div className="aviso-copia">
      <p>
        <strong>{tr('Esquemia se muda a {direccion}.', { direccion: a })}</strong>{' '}
        {lista
          ? tr('Ya tienes tu copia. Allá, ábrela desde Guardar copia.')
          : tr('Lo que diseñaste aquí no se pasa solo: guárdalo en un archivo y ábrelo allá.')}
      </p>
      {!lista && <Guardar />}
    </div>
  );
}
