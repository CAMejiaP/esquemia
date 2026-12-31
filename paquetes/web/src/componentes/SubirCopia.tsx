import { tr } from '@esquemia/nucleo';
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { subirCopia } from '../copiaCuenta.ts';
import type { Copia } from '../leerCopia.ts';
import { AbrirCopia, abrirArchivo } from './AbrirCopia.tsx';

/** El botón que trae a la cuenta lo que se guardó en un archivo, con cuenta o sin ella. */
export function SubirCopia({ alTerminar }: { alTerminar: (aviso: string) => void }) {
  const [copia, setCopia] = useState<Copia>();
  const [error, setError] = useState('');
  const selector = useRef<HTMLInputElement>(null);
  const cerrar = () => setCopia(undefined);

  const abrir = async (archivo: File | undefined) => {
    if (!archivo) return;
    const r = await abrirArchivo(archivo);
    setError('error' in r ? r.error : '');
    setCopia('error' in r ? undefined : r);
  };

  return (
    <>
      <button
        type="button"
        className="boton"
        title={tr('Trae lo que guardaste en un archivo, con cuenta o sin ella')}
        onClick={() => selector.current?.click()}
      >
        <FileUp />
        {tr('Subir una copia')}
      </button>
      <input
        ref={selector}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label={tr('Subir una copia')}
        onChange={(e) => {
          abrir(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {copia && (
        <AbrirCopia
          copia={copia}
          cerrar={cerrar}
          cancelar={cerrar}
          agregar={subirCopia}
          alTerminar={(aviso) => {
            cerrar();
            alTerminar(aviso);
          }}
        />
      )}
    </>
  );
}
