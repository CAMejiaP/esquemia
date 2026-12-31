import {
  adivinarMotor,
  crearMiniatura,
  diagramar,
  esVacio,
  MAXIMO_ARCHIVO_MB,
  MOTORES,
  type Motor,
  nombreMotor,
  reconocerArchivo,
  reconocerTexto,
  resumir,
  type Traido,
  tr,
} from '@esquemia/nucleo';
import { FileCheck2, FileUp } from 'lucide-react';
import { type DragEvent, useDeferredValue, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { colocarNuevas } from '../editor/ordenar.ts';

const MAXIMO_MB = 100;
const MAXIMO_AVISOS = 200;

type Leido = { traido: Traido } | { error: string };

/** El nombre de un archivo sin su terminación, para proponerlo. */
const sinTerminacion = (nombre: string) => nombre.replace(/\.[a-z\d]{1,8}$/i, '').slice(0, 100);

function leerTexto(texto: string): Leido | null {
  if (!texto.trim()) return null;
  try {
    return { traido: reconocerTexto(texto) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const adivinar = (traido: Traido | null): Motor | null =>
  !traido
    ? null
    : traido.clase === 'esquemia'
      ? traido.archivo.motor
      : traido.clase === 'sqlite'
        ? 'sqlite'
        : adivinarMotor(traido.texto);

/** Un script raro no debe tirar la página: si algo falla, se dice. */
function intentarDibujar(traido: Traido, motor: Motor, origen: string) {
  try {
    return dibujar(traido, motor, origen);
  } catch (e) {
    console.error(e);
    return null;
  }
}

/** Lo que se va a dibujar, ya acomodado. */
function dibujar(traido: Traido, motor: Motor, origen: string) {
  if (traido.clase === 'esquemia') {
    return { contenido: traido.archivo.contenido, avisos: [], foto: null };
  }
  const { contenido, avisos, foto } = diagramar(motor, traido, origen);
  return {
    contenido: colocarNuevas(
      contenido,
      contenido.tablas.map((t) => t.id),
    ),
    avisos,
    foto,
  };
}

interface Props {
  proyecto: number;
  cerrar: () => void;
}

/** Hace un diagrama nuevo con un script o un archivo, y lo enseña antes de crearlo. */
export function ImportarDiagrama({ proyecto, cerrar }: Props) {
  const [texto, setTexto] = useState('');
  // Un archivo puede ser enorme: se lee, pero no se muestra.
  const [archivo, setArchivo] = useState<{ nombre: string; leido: Leido } | null>(null);
  const [elegido, setElegido] = useState<Motor | null>(null);
  const [nombre, setNombre] = useState('');
  const [propuesto, setPropuesto] = useState('');
  const [esLaReal, setEsLaReal] = useState(false);
  const [encima, setEncima] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  /** Ya creado, si lo que falló fue guardar cómo está la base. */
  const creado = useRef<{ id: number; de: object } | null>(null);
  /** Si se abre otro archivo mientras se lee uno, vale el último. */
  const turno = useRef(0);
  const navegar = useNavigate();

  const diferido = useDeferredValue(texto);
  const escrito = useMemo(() => leerTexto(diferido), [diferido]);
  const leido = archivo ? archivo.leido : escrito;
  const traido = leido && 'traido' in leido ? leido.traido : null;
  const adivinado = useMemo(() => adivinar(traido), [traido]);
  const esScript = traido?.clase === 'script';
  const motor = (esScript && elegido) || adivinado;
  const origen = archivo?.nombre || tr('el script');
  const dibujo = useMemo(
    () => (traido && motor ? intentarDibujar(traido, motor, origen) : null),
    [traido, motor, origen],
  );
  const hayAlgo = !!dibujo && !esVacio(dibujo.contenido);

  const abrir = async (nuevo: File | undefined) => {
    if (!nuevo) return;
    const mio = ++turno.current;
    const leido: Leido =
      nuevo.size > MAXIMO_MB * 1024 * 1024
        ? {
            error: tr(
              'Ese archivo pasa de {maximo} MB. Exporta solo la estructura, sin los datos, y prueba de nuevo.',
              { maximo: MAXIMO_MB },
            ),
          }
        : await reconocerArchivo(nuevo, nuevo.name).then(
            (traido) =>
              traido.clase === 'esquemia' && nuevo.size > MAXIMO_ARCHIVO_MB * 1024 * 1024
                ? { error: tr('Ese archivo pasa de {maximo} MB.', { maximo: MAXIMO_ARCHIVO_MB }) }
                : { traido },
            (e: unknown) => ({ error: (e as Error).message || tr('No se pudo leer ese archivo.') }),
          );
    if (mio !== turno.current) return;
    setElegido(null);
    setArchivo({ nombre: nuevo.name, leido });
    const suyo =
      'traido' in leido && leido.traido.clase === 'esquemia' ? leido.traido.archivo.nombre : '';
    const propuesta = (suyo || sinTerminacion(nuevo.name)).slice(0, 100);
    // Lo que escribió la persona no se cambia.
    if (!nombre.trim() || nombre === propuesto) setNombre(propuesta);
    setPropuesto(propuesta);
  };

  const soltar = (evento: DragEvent) => {
    setEncima(false);
    if (!evento.dataTransfer.files.length) return;
    evento.preventDefault();
    abrir(evento.dataTransfer.files[0]);
  };

  return (
    <Dialogo titulo={tr('Importar diagrama')} ancho="fijo" cerrar={cerrar}>
      <Formulario
        boton={tr('Crear diagrama')}
        bloqueado={!hayAlgo || (!archivo && diferido !== texto)}
        cancelar={cerrar}
        enviar={async (campos) => {
          if (!dibujo || !motor) return;
          if (creado.current?.de !== dibujo) {
            const { id } = await pedir<{ id: number }>('POST', `/proyectos/${proyecto}/diagramas`, {
              nombre: campos.nombre,
              motor,
              contenido: dibujo.contenido,
            });
            creado.current = { id, de: dibujo };
          }
          const { id } = creado.current;
          if (esLaReal && dibujo.foto) {
            await pedir('PUT', `/diagramas/${id}/foto`, dibujo.foto(dibujo.contenido));
          }
          navegar(`/diagramas/${id}`);
        }}
      >
        <Campo
          name="nombre"
          etiqueta={tr('Nombre')}
          placeholder={tr('Ventas')}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={100}
        />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: soltar un archivo es un atajo del botón. */}
        <div
          className="traer"
          data-encima={encima || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setEncima(true);
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={soltar}
        >
          <section aria-label={tr('Script o archivo')}>
            <div className="traer-lado">
              {archivo ? (
                <div className="traer-archivo">
                  <FileCheck2 size={28} strokeWidth={1.5} aria-hidden="true" />
                  <strong>{archivo.nombre}</strong>
                  <button
                    type="button"
                    className="boton"
                    onClick={() => {
                      setArchivo(null);
                      setElegido(null);
                    }}
                  >
                    {tr('Quitar el archivo')}
                  </button>
                </div>
              ) : (
                <textarea
                  aria-label={tr('Script')}
                  placeholder={tr('Pega un script, o suelta aquí un archivo')}
                  spellCheck={false}
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    if (!e.target.value.trim()) setElegido(null);
                  }}
                />
              )}
              <button type="button" className="boton" onClick={() => selector.current?.click()}>
                <FileUp />
                {tr('Abrir archivo')}
              </button>
              <input
                ref={selector}
                type="file"
                hidden
                aria-label={tr('Archivo para importar')}
                onChange={(e) => {
                  abrir(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </section>
          <section aria-label={tr('Vista previa')}>
            <div className="traer-lado traer-vista">
              {!leido ? (
                <p className="traer-vacia">
                  {tr('Aquí verás el diagrama antes de crearlo.')}{' '}
                  {tr(
                    'Sirve un script .sql, uno de mongosh, un archivo de SQLite o el .json que descargaste con Exportar.',
                  )}
                </p>
              ) : 'error' in leido ? (
                <p className="error" role="alert">
                  {leido.error}
                </p>
              ) : (
                <>
                  {esScript && (
                    <label className="traer-motor">
                      {motor ? <IconoMotor motor={motor} /> : null}
                      <span className="oculto">{tr('Motor')}</span>
                      <select
                        value={motor ?? ''}
                        onChange={(e) => setElegido(e.target.value as Motor)}
                      >
                        {!motor && <option value="">{tr('Elige el motor')}</option>}
                        {MOTORES.map((m) => (
                          <option key={m.id} value={m.id}>
                            {marcaMotor(m.id)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {hayAlgo && <Miniatura datos={crearMiniatura(dibujo.contenido)} />}
                  <p role="status">
                    {!motor
                      ? tr('Este script puede ser de varios motores. Elige cuál es.')
                      : hayAlgo && dibujo
                        ? resumir(motor, dibujo.contenido)
                        : dibujo?.avisos.length
                          ? tr('No hay nada que dibujar.')
                          : tr('No encontré nada que dibujar. ¿Es de {motor}?', {
                              motor: nombreMotor(motor),
                            })}
                  </p>
                  {!!dibujo?.avisos.length && (
                    <ul className="traer-avisos" aria-label={tr('Lo que cambia o no se importa')}>
                      {dibujo.avisos.slice(0, MAXIMO_AVISOS).map((a) => (
                        <li key={`${a.linea}:${a.mensaje}`}>
                          {a.linea && <small>{tr('Línea {linea}.', { linea: a.linea })} </small>}
                          {a.mensaje}
                        </li>
                      ))}
                      {dibujo.avisos.length > MAXIMO_AVISOS && (
                        <li>
                          {tr('Y {resto} avisos más.', {
                            resto: dibujo.avisos.length - MAXIMO_AVISOS,
                          })}
                        </li>
                      )}
                    </ul>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
        <label className="opcion opcion-con-nota">
          <input
            type="checkbox"
            checked={esLaReal && traido?.clase !== 'esquemia'}
            disabled={traido?.clase === 'esquemia'}
            onChange={(e) => setEsLaReal(e.target.checked)}
          />
          <span>
            {tr('Es la base que ya tengo')}
            <small>
              {tr('Así, lo que cambies después en el diagrama sale en un script de cambios.')}
            </small>
          </span>
        </label>
      </Formulario>
    </Dialogo>
  );
}
