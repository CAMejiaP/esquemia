import { tr } from '@esquemia/nucleo';
import { Download, FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { AbrirCopia, abrirArchivo, descargarCopia } from '../componentes/AbrirCopia.tsx';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { haceCuanto } from '../fecha.ts';
import type { Copia } from '../leerCopia.ts';
import { OfrecerCuenta } from './BotonCuenta.tsx';
import { abrirCopia, hacerCopia, useCopia } from './copia.ts';
import { CUENTAS } from './cuentas.ts';

export const guardarCopia = async () => descargarCopia(await hacerCopia());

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
    const r = await abrirArchivo(archivo);
    setError('error' in r ? r.error : '');
    setLeida('error' in r ? undefined : r);
  };

  if (leida) {
    return (
      <AbrirCopia
        copia={leida}
        cerrar={cerrar}
        cancelar={() => setLeida(undefined)}
        agregar={abrirCopia}
        alTerminar={(texto) => {
          setLeida(undefined);
          alAgregar?.();
          setAviso(texto);
        }}
      />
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
      <OfrecerCuenta />
      <div className="acciones copia-acciones">
        <button type="button" className="boton" onClick={() => selector.current?.click()}>
          <FileUp />
          {tr('Abrir una copia')}
        </button>
        <button
          type="button"
          className={CUENTAS ? 'boton' : 'boton boton-principal'}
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
