import { tr } from '@esquemia/nucleo';
import { Download, FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { descargar } from '../editor/descargar.ts';
import { haceCuanto, momento } from '../fecha.ts';
import { abrirCopia, type Copia, hacerCopia, leerCopia, useCopia } from './copia.ts';

const cuantos = (n: number) => (n === 1 ? tr('1 diagrama') : tr('{n} diagramas', { n }));
const proyectos = (n: number) => (n === 1 ? tr('1 proyecto') : tr('{n} proyectos', { n }));

export async function guardarCopia() {
  const hoy = new Date();
  const dia = [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()]
    .map((x) => String(x).padStart(2, '0'))
    .join('-');
  descargar(await hacerCopia(), `Esquemia ${dia}`, 'json');
}

interface Props {
  cerrar: () => void;
  /** Se trajeron proyectos de una copia. */
  alAgregar?: () => void;
}

/** Dónde está lo que se diseña, y cómo llevárselo o traerlo. */
export function DialogoCopia({ cerrar, alAgregar }: Props) {
  const estado = useCopia();
  const [leida, setLeida] = useState<Copia>();
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');
  const selector = useRef<HTMLInputElement>(null);

  const probar = async (hacer: () => Promise<string>) => {
    setError('');
    setAviso('');
    try {
      setAviso(await hacer());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const abrir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setAviso('');
    const r = await archivo
      .text()
      .then(leerCopia, () => ({ error: tr('No se pudo leer ese archivo.') }));
    setError('error' in r ? r.error : '');
    setLeida('error' in r ? undefined : r);
  };

  if (leida) {
    const n = leida.proyectos.reduce((s, p) => s + p.diagramas.length, 0);
    return (
      <Dialogo titulo={tr('Abrir esta copia')} cerrar={cerrar}>
        <p>
          {[proyectos(leida.proyectos.length), cuantos(n)].join(', ')}
          {leida.fecha && ` · ${momento(leida.fecha)}`}
        </p>
        <ul className="copia-lista">
          {leida.proyectos.map((p, i) => (
            <li key={i}>
              {p.nombre} <small>{cuantos(p.diagramas.length)}</small>
            </li>
          ))}
        </ul>
        {leida.malos.length > 0 && (
          <p className="error" role="alert">
            {tr(
              'No se pueden abrir, porque están dañados o son de una versión más nueva: {nombres}.',
              { nombres: leida.malos.join(', ') },
            )}
          </p>
        )}
        <p className="tenue">
          {tr('Se agrega a lo que ya tienes. No se borra ni se cambia nada.')}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="acciones">
          <button type="button" className="boton" onClick={() => setLeida(undefined)}>
            {tr('Cancelar')}
          </button>
          <button
            type="button"
            className="boton boton-principal"
            onClick={() =>
              probar(async () => {
                const nuevos = await abrirCopia(leida);
                setLeida(undefined);
                alAgregar?.();
                if (!nuevos) return tr('Ya tenías todo lo de esa copia.');
                return nuevos === 1
                  ? tr('Se agregó 1 proyecto.')
                  : tr('Se agregaron {n} proyectos.', { n: nuevos });
              })
            }
          >
            {tr('Agregar')}
          </button>
        </div>
      </Dialogo>
    );
  }

  return (
    <Dialogo titulo={tr('Tus diagramas están en este navegador')} ancho cerrar={cerrar}>
      <p>
        {tr(
          'No se envían a ningún servidor, así que nadie más puede verlos. Pero si borras los datos del navegador o cambias de computadora, solo los recuperas con una copia.',
        )}{' '}
        {tr('La copia no lleva el historial de versiones.')}
      </p>
      <p className="copia-estado" data-falta={estado?.sinCopia ? '' : undefined}>
        <strong>
          {estado?.ultima
            ? tr('Última copia: {cuando}', { cuando: haceCuanto(estado.ultima) })
            : tr('Todavía no has guardado una copia')}
        </strong>
        <small>
          {!estado
            ? ''
            : estado.sinCopia === 0
              ? estado.ultima
                ? tr('No has cambiado nada desde entonces.')
                : tr('Aún no has cambiado nada.')
              : estado.sinCopia === 1
                ? tr('1 diagrama con cambios sin copia.')
                : tr('{n} diagramas con cambios sin copia.', { n: estado.sinCopia })}
        </small>
      </p>
      {aviso && (
        <p className="copia-hecho" role="status">
          {aviso}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="acciones copia-acciones">
        <button type="button" className="boton" onClick={() => selector.current?.click()}>
          <FileUp />
          {tr('Abrir una copia')}
        </button>
        <button
          type="button"
          className="boton boton-principal"
          onClick={() =>
            probar(async () => {
              await guardarCopia();
              return tr('Copia descargada. Guárdala donde no se te pierda.');
            })
          }
        >
          <Download />
          {tr('Guardar todo en un archivo')}
        </button>
      </div>
      <input
        ref={selector}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label={tr('Abrir una copia')}
        onChange={(e) => {
          abrir(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </Dialogo>
  );
}
