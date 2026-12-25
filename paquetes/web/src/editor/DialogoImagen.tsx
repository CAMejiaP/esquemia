import { tr } from '@esquemia/nucleo';
import { FileImage, PenTool } from 'lucide-react';
import { useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { useEditor } from './contexto.ts';
import { descargar } from './descargar.ts';
import { dibujarPng, dibujarSvg } from './imagen.ts';

export function DialogoImagen({ nombre, cerrar }: { nombre: string; cerrar: () => void }) {
  const { contenido } = useEditor();
  const [error, setError] = useState('');

  const guardar = async (extension: 'png' | 'svg') => {
    try {
      const imagen =
        extension === 'png'
          ? await dibujarPng(contenido)
          : new Blob([dibujarSvg(contenido).svg], { type: 'image/svg+xml' });
      descargar(imagen, nombre, extension);
      cerrar();
    } catch {
      setError(tr('No se pudo crear la imagen. Prueba con el otro formato.'));
    }
  };

  return (
    <Dialogo titulo={tr('Descargar imagen')} cerrar={cerrar}>
      <div className="opciones-imagen">
        <button type="button" onClick={() => guardar('png')}>
          <FileImage />
          <strong>PNG</strong>
          <small>{tr('Para documentos, chats y presentaciones')}</small>
        </button>
        <button type="button" onClick={() => guardar('svg')}>
          <PenTool />
          <strong>SVG</strong>
          <small>{tr('Se amplía o imprime sin perder calidad')}</small>
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialogo>
  );
}
