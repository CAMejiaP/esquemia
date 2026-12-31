import { tr } from '@esquemia/nucleo';
import { useState } from 'react';
import { descargar } from '../editor/descargar.ts';
import { momento } from '../fecha.ts';
import { type Copia, leerCopia } from '../leerCopia.ts';
import { Dialogo } from './Dialogo.tsx';

const cuantos = (n: number) => (n === 1 ? tr('1 diagrama') : tr('{n} diagramas', { n }));
const proyectos = (n: number) => (n === 1 ? tr('1 proyecto') : tr('{n} proyectos', { n }));

export function descargarCopia(copia: Blob) {
  const hoy = new Date();
  const dia = [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()]
    .map((x) => String(x).padStart(2, '0'))
    .join('-');
  descargar(copia, `Esquemia ${dia}`, 'json');
}

export const abrirArchivo = (archivo: File): Promise<Copia | { error: string }> =>
  archivo.text().then(leerCopia, () => ({ error: tr('No se pudo leer ese archivo.') }));

interface Props {
  copia: Copia;
  cerrar: () => void;
  cancelar: () => void;
  /** Dice cuántos proyectos agregó. */
  agregar: (copia: Copia) => Promise<number>;
  alTerminar: (aviso: string) => void;
}

/** Lo que trae una copia, antes de agregarlo. */
export function AbrirCopia({ copia, cerrar, cancelar, agregar, alTerminar }: Props) {
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const n = copia.proyectos.reduce((s, p) => s + p.diagramas.length, 0);

  const alAgregar = async () => {
    setError('');
    setOcupado(true);
    try {
      const nuevos = await agregar(copia);
      alTerminar(
        !nuevos
          ? tr('Ya tenías todo lo de esa copia.')
          : nuevos === 1
            ? tr('Se agregó 1 proyecto.')
            : tr('Se agregaron {n} proyectos.', { n: nuevos }),
      );
    } catch (e) {
      setError((e as Error).message);
      setOcupado(false);
    }
  };

  return (
    <Dialogo titulo={tr('Abrir esta copia')} cerrar={cerrar}>
      <p>
        {[proyectos(copia.proyectos.length), cuantos(n)].join(', ')}
        {copia.fecha && ` · ${momento(copia.fecha)}`}
      </p>
      <ul className="copia-lista">
        {copia.proyectos.map((p, i) => (
          <li key={i}>
            {p.nombre} <small>{cuantos(p.diagramas.length)}</small>
          </li>
        ))}
      </ul>
      {copia.malos.length > 0 && (
        <p className="error" role="alert">
          {tr(
            'No se pueden abrir, porque están dañados o son de una versión más nueva: {nombres}.',
            {
              nombres: copia.malos.join(', '),
            },
          )}
        </p>
      )}
      <p className="tenue">{tr('Se agrega a lo que ya tienes. No se borra ni se cambia nada.')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="acciones">
        <button type="button" className="boton" onClick={cancelar} disabled={ocupado}>
          {tr('Cancelar')}
        </button>
        <button
          type="button"
          className="boton boton-principal"
          onClick={alAgregar}
          disabled={ocupado}
          aria-busy={ocupado}
        >
          {tr('Agregar')}
        </button>
      </div>
    </Dialogo>
  );
}
