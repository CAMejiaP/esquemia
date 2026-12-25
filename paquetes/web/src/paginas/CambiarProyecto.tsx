import { type ResumenProyecto, tr } from '@esquemia/nucleo';
import { ChevronDown, Folder } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Busqueda } from '../componentes/Busqueda.tsx';
import { useDatos } from '../useDatos.ts';
import { buscarProyectos, motoresDe } from './buscarProyectos.ts';
import { Motores } from './Motores.tsx';

const MAXIMO = 6;

/** Salta a otro proyecto sin volver a la lista. */
export function CambiarProyecto({ actual }: { actual: number }) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: solo cierra con Escape o al salir el foco.
    <div
      className="cambiar-proyecto"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setAbierto(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !abierto) return;
        setAbierto(false);
        boton.current?.focus();
      }}
    >
      <button
        ref={boton}
        type="button"
        className="boton-icono"
        aria-label={tr('Ir a otro proyecto')}
        title={tr('Ir a otro proyecto')}
        aria-expanded={abierto}
        onClick={() => setAbierto(!abierto)}
      >
        <ChevronDown />
      </button>
      {abierto && <Otros actual={actual} />}
    </div>
  );
}

function Otros({ actual }: { actual: number }) {
  const { datos, error } = useDatos<ResumenProyecto[]>('/proyectos');
  const [texto, setTexto] = useState('');
  const otros = buscarProyectos(datos?.filter((p) => p.id !== actual) ?? [], {
    texto,
    motor: null,
    de: 'todos',
    orden: 'recientes',
  }).slice(0, MAXIMO);
  return (
    // Con el foco adentro, pulsar entre dos proyectos no cierra el menú.
    <div className="otros-proyectos" tabIndex={-1}>
      <Busqueda etiqueta={tr('Buscar proyecto')} valor={texto} cambiar={setTexto} autoFocus />
      {error && <p className="error">{error.message}</p>}
      {datos && !otros.length && (
        <p className="nota" role="status">
          {tr('No hay otro proyecto con ese nombre.')}
        </p>
      )}
      <ul>
        {otros.map(({ proyecto: p }) => (
          <li key={p.id}>
            <Link to={`/proyectos/${p.id}`}>
              <Folder aria-hidden="true" />
              <span>{p.nombre}</span>
              <Motores motores={motoresDe(p)} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
