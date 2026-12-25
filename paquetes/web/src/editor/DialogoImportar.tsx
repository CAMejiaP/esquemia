import { diagramaVacio, importarSql, MOTORES } from '@esquemia/nucleo';
import { FileUp, X } from 'lucide-react';
import { type DragEvent, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { useEditor } from './contexto.ts';
import { colocarNuevas } from './ordenar.ts';

const MAXIMO_MB = 100;
const MAXIMO_AVISOS = 200;

/** Las copias hechas desde PowerShell quedan en UTF-16. */
async function leerArchivo(archivo: File): Promise<string> {
  const datos = await archivo.arrayBuffer();
  const [a, b] = new Uint8Array(datos, 0, Math.min(2, datos.byteLength));
  const utf16 = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : '';
  return new TextDecoder(utf16 || 'utf-8').decode(datos);
}

const contar = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

interface Props {
  cerrar: () => void;
  /** Recibe las tablas nuevas. */
  alImportar: (nuevas: string[]) => void;
}

/** Pegar o abrir un script, ver qué se va a dibujar y dibujarlo. */
export function DialogoImportar({ cerrar, alImportar }: Props) {
  const { motor, contenido, aplicar } = useEditor();
  const nombreMotor = MOTORES.find((m) => m.id === motor)?.nombre;
  const [script, setScript] = useState('');
  // Un archivo puede ser enorme: se lee, pero no se muestra.
  const [archivo, setArchivo] = useState('');
  const [error, setError] = useState('');
  const [reemplazar, setReemplazar] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  const diferido = useDeferredValue(script);
  const leido = useMemo(
    () =>
      diferido.trim()
        ? importarSql(motor, diferido, reemplazar ? diagramaVacio(motor) : contenido)
        : null,
    [diferido, motor, contenido, reemplazar],
  );
  const hayAlgo = !!(leido?.nuevas.length || leido?.cambiadas || leido?.relaciones);
  const conContenido =
    !!contenido.tablas.length || !!contenido.areas?.length || !!contenido.notas?.length;

  const abrir = async (elegido: File | undefined) => {
    if (!elegido) return;
    setError('');
    if (elegido.size > MAXIMO_MB * 1024 * 1024) {
      setError(
        `Ese archivo pasa de ${MAXIMO_MB} MB. Exporta solo la estructura, sin los datos, y prueba de nuevo.`,
      );
      return;
    }
    try {
      setScript(await leerArchivo(elegido));
      setArchivo(elegido.name);
    } catch {
      setError('No se pudo leer ese archivo.');
    }
  };

  const soltar = (evento: DragEvent) => {
    if (!evento.dataTransfer.files.length) return;
    evento.preventDefault();
    abrir(evento.dataTransfer.files[0]);
  };

  const importar = () => {
    if (!leido || !hayAlgo) return;
    aplicar(() => colocarNuevas(leido.contenido, leido.nuevas));
    alImportar(leido.nuevas);
    cerrar();
  };

  const resumen = leido && [
    leido.nuevas.length && contar(leido.nuevas.length, 'tabla nueva', 'tablas nuevas'),
    leido.cambiadas && contar(leido.cambiadas, 'tabla cambiada', 'tablas cambiadas'),
    leido.relaciones && contar(leido.relaciones, 'relación', 'relaciones'),
  ];

  return (
    <Dialogo titulo="Importar un script SQL" ancho cerrar={cerrar}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: soltar un archivo es un atajo del botón. */}
      <div className="importar" onDragOver={(e) => e.preventDefault()} onDrop={soltar}>
        <div className="importar-archivo">
          <span>{archivo || `Pega un script de ${nombreMotor}, o abre un archivo .sql`}</span>
          {archivo && (
            <button
              type="button"
              className="boton-icono"
              aria-label="Quitar el archivo"
              title="Quitar el archivo"
              onClick={() => {
                setArchivo('');
                setScript('');
              }}
            >
              <X />
            </button>
          )}
          <button type="button" className="boton" onClick={() => selector.current?.click()}>
            <FileUp />
            Abrir archivo
          </button>
          <input
            ref={selector}
            type="file"
            accept=".sql,.txt,text/plain,application/sql"
            hidden
            aria-label="Archivo del script"
            onChange={(e) => {
              abrir(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {!archivo && (
          <textarea
            aria-label="Script SQL"
            placeholder={'CREATE TABLE cliente (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  …'}
            spellCheck={false}
            value={script}
            onChange={(e) => setScript(e.target.value)}
          />
        )}
        {conContenido && (
          <fieldset className="importar-modo">
            <label>
              <input type="radio" checked={!reemplazar} onChange={() => setReemplazar(false)} />{' '}
              Agregar a lo que ya hay
            </label>
            <label>
              <input type="radio" checked={reemplazar} onChange={() => setReemplazar(true)} />{' '}
              Reemplazar todo el diagrama
            </label>
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p role="status">
          {resumen &&
            (hayAlgo ? (
              <strong>{resumen.filter(Boolean).join(', ')}</strong>
            ) : leido.avisos.length ? (
              'No hay nada que dibujar.'
            ) : (
              'No encontré ningún CREATE TABLE en este script.'
            ))}
        </p>
        {!!leido?.avisos.length && (
          <ul className="importar-avisos" aria-label="Lo que cambia o no se importa">
            {leido.avisos.slice(0, MAXIMO_AVISOS).map((a) => (
              <li key={`${a.linea}:${a.mensaje}`}>
                {a.linea && <small>Línea {a.linea}. </small>}
                {a.mensaje}
              </li>
            ))}
            {leido.avisos.length > MAXIMO_AVISOS && (
              <li>Y {leido.avisos.length - MAXIMO_AVISOS} avisos más.</li>
            )}
          </ul>
        )}
        <div className="acciones">
          <button
            type="button"
            className="boton boton-principal"
            disabled={!hayAlgo || diferido !== script}
            onClick={importar}
          >
            Importar
          </button>
          <button type="button" className="boton" onClick={cerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
