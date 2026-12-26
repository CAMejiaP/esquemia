import {
  diagramaVacio,
  esVacio,
  type FotoBase,
  fotoDe,
  importarSql,
  nombreMotor,
  tr,
} from '@esquemia/nucleo';
import { FileUp, X } from 'lucide-react';
import { type DragEvent, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { contarClases } from './clases.ts';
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
  guardarFoto: (foto: FotoBase) => Promise<void>;
  /** Recibe las tablas nuevas. */
  alImportar: (nuevas: string[]) => void;
}

/** Pegar o abrir un script, ver qué se va a dibujar y dibujarlo. */
export function DialogoImportar({ cerrar, guardarFoto, alImportar }: Props) {
  const { motor, contenido, aplicar } = useEditor();
  const [script, setScript] = useState('');
  // Un archivo puede ser enorme: se lee, pero no se muestra.
  const [archivo, setArchivo] = useState('');
  const [error, setError] = useState('');
  const [reemplazar, setReemplazar] = useState(false);
  const [esLaReal, setEsLaReal] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  const diferido = useDeferredValue(script);
  const leido = useMemo(
    () =>
      diferido.trim()
        ? importarSql(motor, diferido, reemplazar ? diagramaVacio(motor) : contenido)
        : null,
    [diferido, motor, contenido, reemplazar],
  );
  const hayAlgo = !!(
    leido?.nuevas.length ||
    leido?.cambiadas ||
    leido?.relaciones ||
    leido?.objetos.length ||
    leido?.tipos.length
  );
  const conContenido = !esVacio(contenido);

  const abrir = async (elegido: File | undefined) => {
    if (!elegido) return;
    setError('');
    if (elegido.size > MAXIMO_MB * 1024 * 1024) {
      setError(
        tr(
          'Ese archivo pasa de {maximo} MB. Exporta solo la estructura, sin los datos, y prueba de nuevo.',
          { maximo: MAXIMO_MB },
        ),
      );
      return;
    }
    try {
      setScript(await leerArchivo(elegido));
      setArchivo(elegido.name);
    } catch {
      setError(tr('No se pudo leer ese archivo.'));
    }
  };

  const soltar = (evento: DragEvent) => {
    if (!evento.dataTransfer.files.length) return;
    evento.preventDefault();
    abrir(evento.dataTransfer.files[0]);
  };

  const importar = async () => {
    if (!leido || !hayAlgo) return;
    const nuevo = colocarNuevas(leido.contenido, leido.nuevas);
    if (esLaReal) {
      try {
        await guardarFoto(
          fotoDe(motor, { script, base: '', esquema: '' }, archivo || tr('el script'), nuevo),
        );
      } catch (e) {
        setError((e as Error).message);
        return;
      }
    }
    aplicar(() => nuevo);
    alImportar(leido.nuevas);
    cerrar();
  };

  const resumen = leido && [
    leido.nuevas.length && contar(leido.nuevas.length, tr('tabla nueva'), tr('tablas nuevas')),
    leido.cambiadas && contar(leido.cambiadas, tr('tabla cambiada'), tr('tablas cambiadas')),
    leido.relaciones && contar(leido.relaciones, tr('relación'), tr('relaciones')),
    leido.tipos.length && contar(leido.tipos.length, tr('tipo'), tr('tipos')),
    ...contarClases((leido.contenido.objetos ?? []).filter((o) => leido.objetos.includes(o.id))),
  ];

  return (
    <Dialogo titulo={tr('Importar un script SQL')} ancho cerrar={cerrar}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: soltar un archivo es un atajo del botón. */}
      <div className="importar" onDragOver={(e) => e.preventDefault()} onDrop={soltar}>
        <div className="importar-archivo">
          <span>
            {archivo ||
              tr('Pega un script de {nombreMotor}, o abre un archivo .sql', {
                nombreMotor: nombreMotor(motor),
              })}
          </span>
          {archivo && (
            <button
              type="button"
              className="boton-icono"
              aria-label={tr('Quitar el archivo')}
              title={tr('Quitar el archivo')}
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
            {tr('Abrir archivo')}
          </button>
          <input
            ref={selector}
            type="file"
            accept=".sql,.txt,text/plain,application/sql"
            hidden
            aria-label={tr('Archivo del script')}
            onChange={(e) => {
              abrir(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {!archivo && (
          <textarea
            aria-label={tr('Script SQL')}
            placeholder={tr('CREATE TABLE cliente (\n  id INTEGER PRIMARY KEY,\n  …')}
            spellCheck={false}
            value={script}
            onChange={(e) => setScript(e.target.value)}
          />
        )}
        {conContenido && (
          <fieldset className="importar-modo">
            <label>
              <input type="radio" checked={!reemplazar} onChange={() => setReemplazar(false)} />{' '}
              {tr('Agregar a lo que ya hay')}
            </label>
            <label>
              <input type="radio" checked={reemplazar} onChange={() => setReemplazar(true)} />{' '}
              {tr('Reemplazar todo el diagrama')}
            </label>
          </fieldset>
        )}
        <label className="opcion opcion-con-nota">
          <input
            type="checkbox"
            checked={esLaReal}
            onChange={(e) => setEsLaReal(e.target.checked)}
          />
          <span>
            {tr('Es la base que ya tengo')}
            <small>
              {tr('Así, lo que cambies después en el diagrama sale en un script de cambios.')}
            </small>
          </span>
        </label>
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
              tr('No hay nada que dibujar.')
            ) : (
              tr('No encontré nada que dibujar en este script.')
            ))}
        </p>
        {!!leido?.avisos.length && (
          <ul className="importar-avisos" aria-label={tr('Lo que cambia o no se importa')}>
            {leido.avisos.slice(0, MAXIMO_AVISOS).map((a) => (
              <li key={`${a.linea}:${a.mensaje}`}>
                {a.linea && <small>{tr('Línea {linea}.', { linea: a.linea })} </small>}
                {a.mensaje}
              </li>
            ))}
            {leido.avisos.length > MAXIMO_AVISOS && (
              <li>{tr('Y {resto} avisos más.', { resto: leido.avisos.length - MAXIMO_AVISOS })}</li>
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
            {tr('Importar')}
          </button>
          <button type="button" className="boton" onClick={cerrar}>
            {tr('Cancelar')}
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
