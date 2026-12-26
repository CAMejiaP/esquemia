import {
  analizar,
  type Campo,
  type ContenidoDiagrama,
  cambiarObjeto,
  Documentos,
  Ejemplos,
  explicarFallo,
  type FalloExplicado,
  type Fila,
  idiomaActual,
  llamadaInicial,
  type Motor,
  necesarios,
  nombreMotor,
  type Objeto,
  type PlanPrueba,
  type Prueba,
  planDe,
  type Resultado,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import {
  CircleAlert,
  CircleCheck,
  Lightbulb,
  Play,
  Plus,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EN_DEMO, pedir } from '../api.ts';
import { CODIGO } from '../componentes/Marco.tsx';
import { enNavegador, probarAqui } from '../probar/probar.ts';
import { useSesion } from '../sesion.tsx';
import { useEditor } from './contexto.ts';
import type { MarcaCodigo } from './EditorCodigo.tsx';

type Estado =
  | { tipo: 'quieto' }
  | { tipo: 'corriendo'; cancelar: AbortController }
  | { tipo: 'listo'; resultado: Resultado; explicado: FalloExplicado | null; sql: string }
  | { tipo: 'error'; mensaje: string };

/** Un motor en el que se prueba sin salir de la página. */
const VERSION: Partial<Record<Motor, string>> = { postgresql: 'PostgreSQL 19' };

interface Props {
  objeto: Objeto;
  errores: boolean;
  irA: (linea: number) => void;
  /** Marca en el código la línea que falló, o quita la marca. */
  alFallar: (marca: MarcaCodigo | null) => void;
}

/** Prueba un objeto en una base de usar y tirar, con filas inventadas. */
export function Probar({ objeto: o, errores, irA, alFallar }: Props) {
  const { id: diagrama, motor, contenido, aplicar, terminarFusion, abrirObjeto } = useEditor();
  const { motoresDePrueba } = useSesion();
  const aqui = enNavegador(motor);
  const id = useId();
  const [estado, setEstado] = useState<Estado>({ tipo: 'quieto' });
  const salida = useRef<HTMLDivElement>(null);
  const inicial = useMemo(() => llamadaInicial(motor, contenido, o), [motor, contenido, o]);
  const tablas = useMemo(() => necesarios(motor, contenido, o).tablas, [motor, contenido, o]);
  const usadas = useMemo(
    () => new Set(analizar(motor, contenido, o).usos.map((u) => u.tabla)),
    [motor, contenido, o],
  );

  // Al cerrar el panel no queda nada corriendo.
  const corriendo = useRef<AbortController>(null);
  useEffect(() => () => corriendo.current?.abort(), []);

  const guardar = (cambio: (p: Prueba) => Prueba, fusion: string) =>
    aplicar((c) => {
      const nuevo = cambiarObjeto(c, o.id, (x) => {
        const prueba = cambio(x.prueba ?? { datos: [], llamada: '' });
        const { prueba: _, ...resto } = x;
        return prueba.llamada || prueba.datos.length ? { ...resto, prueba } : resto;
      });
      return nuevo;
    }, `${o.id}:${fusion}`);

  const ejecutar = async () => {
    if (estado.tipo === 'corriendo' || errores) return;
    terminarFusion();
    const cancelar = new AbortController();
    corriendo.current = cancelar;
    setEstado({ tipo: 'corriendo', cancelar });
    alFallar(null);
    try {
      const plan = planDe(motor, contenido, o);
      const resultado = aqui
        ? await probarAqui(plan as PlanPrueba, cancelar.signal)
        : await pedir<Resultado>('POST', `/diagramas/${diagrama}/probar`, plan, cancelar.signal);
      if (cancelar.signal.aborted) return setEstado({ tipo: 'quieto' });
      const { fallo } = resultado;
      const explicado = fallo ? explicarFallo(motor, contenido, o, fallo) : null;
      const linea = explicado?.linea ?? fallo?.linea;
      const suyo = !fallo?.objeto || fallo.objeto === o.id;
      alFallar(fallo && linea && suyo ? { linea, mensaje: explicado?.que ?? fallo.mensaje } : null);
      setEstado({ tipo: 'listo', resultado, explicado, sql: o.sql });
    } catch (e) {
      if (cancelar.signal.aborted) return setEstado({ tipo: 'quieto' });
      setEstado({ tipo: 'error', mensaje: (e as Error).message });
    }
  };
  useEffect(() => {
    if (estado.tipo === 'listo' || estado.tipo === 'error') {
      salida.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [estado]);

  const conSalida = estado.tipo === 'listo' || estado.tipo === 'error';

  if (!aqui && !motoresDePrueba.includes(motor)) {
    return (
      <section className="probar" aria-label={tr('Probar')}>
        <SinMotor motor={motor} />
      </section>
    );
  }
  return (
    <section className="probar" aria-label={tr('Probar')} data-listo={conSalida || undefined}>
      <div className="probar-entrada">
        {motor !== 'mongodb' && (
          <div className="campo">
            <label htmlFor={id}>{tr('Qué se ejecuta')}</label>
            <textarea
              id={id}
              className="probar-llamada"
              rows={Math.min(Math.max((o.prueba?.llamada || inicial).split('\n').length, 2), 8)}
              spellCheck={false}
              maxLength={20_000}
              value={o.prueba?.llamada || inicial}
              onChange={(e) => {
                const llamada = e.target.value === inicial ? '' : e.target.value;
                guardar((p) => ({ ...p, llamada }), 'llamada');
              }}
              onBlur={terminarFusion}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ejecutar();
              }}
            />
          </div>
        )}
        <div className="acciones">
          {estado.tipo === 'corriendo' ? (
            <button type="button" className="boton" onClick={() => estado.cancelar.abort()}>
              <Square />
              {tr('Detener')}
            </button>
          ) : (
            <button
              type="button"
              className="boton boton-principal"
              disabled={errores}
              title={errores ? tr('Primero corrige los errores del código') : tr('Ctrl+Enter')}
              onClick={ejecutar}
            >
              <Play />
              {tr('Ejecutar')}
            </button>
          )}
          {o.prueba?.llamada && (
            <button
              type="button"
              className="enlace"
              onClick={() => guardar((p) => ({ ...p, llamada: '' }), 'llamada')}
            >
              {tr('Volver a la sugerida')}
            </button>
          )}
          <span className="nota" role="status">
            {estado.tipo === 'corriendo' && tr('Probando…')}
          </span>
        </div>
        {tablas.length > 0 && (
          <div className="probar-datos">
            <h3>{tr('Datos de ejemplo')}</h3>
            {tablas.map((t) =>
              motor === 'mongodb' ? (
                <DocumentosDe
                  key={t.id}
                  tabla={t}
                  objeto={o}
                  abierta={tablas.length === 1}
                  guardar={guardar}
                />
              ) : (
                <DatosDe
                  key={t.id}
                  tabla={t}
                  objeto={o}
                  abierta={usadas.has(t.id) && usadas.size === 1}
                  guardar={guardar}
                />
              ),
            )}
          </div>
        )}
        <p className="nota">
          {tr(
            aqui
              ? 'Se prueba en una base vacía de {motor} que se crea en tu navegador y se borra al terminar, con filas inventadas. Nunca toca tu base real.'
              : 'Se prueba en una base vacía de {motor} que se crea en el servidor de Esquemia y se borra al terminar, con datos inventados. Nunca toca tu base real.',
            { motor: VERSION[motor] ?? nombreMotor(motor) },
          )}
        </p>
      </div>
      {conSalida && (
        <div ref={salida} className="probar-resultado">
          {estado.tipo === 'error' && (
            <p className="probar-fallo" role="alert">
              <CircleAlert />
              <span>{estado.mensaje}</span>
            </p>
          )}
          {estado.tipo === 'listo' && (
            <Salida
              resultado={estado.resultado}
              explicado={estado.explicado}
              vigente={estado.sql === o.sql}
              objeto={o}
              ir={(cual, linea) => (cual === o.id ? irA(linea) : abrirObjeto(cual, linea))}
              alArreglar={() => {
                alFallar(null);
                setEstado({ tipo: 'quieto' });
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}

const GUIA = {
  es: `${CODIGO}/blob/main/docs/instalacion.md#probar-en-otros-motores`,
  en: `${CODIGO}/blob/main/docs/installation.md#testing-on-other-engines`,
};

/** Lo que falta para probar en los motores que no corren en el navegador. */
function SinMotor({ motor }: { motor: Motor }) {
  const nombre = nombreMotor(motor);
  return (
    <>
      <p className="probar-aviso">
        <Lightbulb />
        <span>
          {EN_DEMO
            ? tr(
                'Aquí se prueban PostgreSQL y SQLite, que corren en tu navegador. Con {motor} se prueba en tu propia instalación de Esquemia.',
                { motor: nombre },
              )
            : tr(
                'Para probar aquí hace falta un {motor} aparte, que solo sirve para eso. Quien administra Esquemia puede encenderlo.',
                { motor: nombre },
              )}
        </span>
      </p>
      {!EN_DEMO && (
        <p className="nota">
          <a href={GUIA[idiomaActual()]} target="_blank" rel="noreferrer">
            {tr('Cómo encenderlo')}
          </a>
        </p>
      )}
    </>
  );
}

interface PropsDatos {
  tabla: Tabla;
  objeto: Objeto;
  abierta: boolean;
  guardar: (cambio: (p: Prueba) => Prueba, fusion: string) => void;
}

function DatosDe({ tabla: t, objeto: o, abierta, guardar }: PropsDatos) {
  const { motor, contenido, terminarFusion } = useEditor();
  const ejemplos = useMemo(
    () => new Ejemplos(motor, contenido, o.prueba),
    [motor, contenido, o.prueba],
  );
  const filas = ejemplos.filas(t);
  const cambiar = (cambio: (filas: Fila[]) => Fila[], fusion = 'filas') =>
    guardar(
      (p) => ({
        ...p,
        datos: [...p.datos.filter((d) => d.tabla !== t.id), { tabla: t.id, filas: cambio(filas) }],
      }),
      `${t.id}:${fusion}`,
    );
  const escribir = (i: number, c: Campo, texto: string) =>
    cambiar(
      (todas) =>
        todas.map((fila, j) => {
          if (i !== j) return fila;
          const { [c.id]: _, ...resto } = fila;
          if (texto !== '') return { ...resto, [c.id]: texto };
          // Vacío: lo pone la base si sabe, y si no, es NULL.
          return c.autoincremento || c.porDefecto !== null ? resto : { ...resto, [c.id]: null };
        }),
      `${i}:${c.id}`,
    );
  return (
    <details open={abierta}>
      <summary>
        <code>{t.nombre}</code>{' '}
        <small>{filas.length === 1 ? tr('1 fila') : tr('{n} filas', { n: filas.length })}</small>
      </summary>
      <div className="probar-tabla">
        <table>
          <thead>
            <tr>
              {t.campos.map((c) => (
                <th key={c.id} title={c.tipo}>
                  {c.nombre}
                </th>
              ))}
              <th>
                <span className="oculto">{tr('Quitar')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((fila, i) => (
              <tr key={i}>
                {t.campos.map((c) => (
                  <td key={c.id}>
                    <input
                      type="text"
                      aria-label={tr('{campo} de la fila {n}', { campo: c.nombre, n: i + 1 })}
                      value={fila[c.id] ?? ''}
                      placeholder={c.id in fila ? 'NULL' : tr('automático')}
                      maxLength={10_000}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => escribir(i, c, e.target.value)}
                      onBlur={terminarFusion}
                    />
                  </td>
                ))}
                <td>
                  <button
                    type="button"
                    className="boton-icono boton-borrar"
                    aria-label={tr('Quitar la fila {n}', { n: i + 1 })}
                    onClick={() => cambiar((todas) => todas.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="acciones">
        <button
          type="button"
          className="boton boton-suave"
          disabled={filas.length >= 50}
          onClick={() => cambiar((todas) => [...todas, ejemplos.inventada(t, todas.length + 1)])}
        >
          <Plus />
          {tr('Agregar fila')}
        </button>
        {ejemplos.propias(t) && (
          <button
            type="button"
            className="enlace"
            onClick={() =>
              guardar(
                (p) => ({ ...p, datos: p.datos.filter((d) => d.tabla !== t.id) }),
                `${t.id}:volver`,
              )
            }
          >
            {tr('Volver a las inventadas')}
          </button>
        )}
      </div>
    </details>
  );
}

const escritos = (c: ContenidoDiagrama, t: Tabla) => new Documentos(c).escritos(t);

/** Los documentos de ejemplo de una colección, escritos como en mongosh. */
function DocumentosDe({ tabla: t, objeto: o, abierta, guardar }: PropsDatos) {
  const { contenido, terminarFusion } = useEditor();
  const inventados = useMemo(() => escritos(contenido, t), [contenido, t]);
  const suyos = o.prueba?.datos.find((d) => d.tabla === t.id)?.documentos;
  const cambiar = (documentos: string | undefined) =>
    guardar(
      (p) => ({
        ...p,
        datos: [
          ...p.datos.filter((d) => d.tabla !== t.id),
          ...(documentos === undefined ? [] : [{ tabla: t.id, filas: [], documentos }]),
        ],
      }),
      `${t.id}:documentos`,
    );
  return (
    <details open={abierta}>
      <summary>
        <code>{t.nombre}</code>
      </summary>
      <textarea
        className="probar-llamada"
        aria-label={tr('Documentos de {tabla}', { tabla: t.nombre })}
        rows={10}
        spellCheck={false}
        maxLength={100_000}
        value={suyos ?? inventados}
        onChange={(e) => cambiar(e.target.value === inventados ? undefined : e.target.value)}
        onBlur={terminarFusion}
      />
      {suyos !== undefined && (
        <button type="button" className="enlace" onClick={() => cambiar(undefined)}>
          {tr('Volver a los inventados')}
        </button>
      )}
    </details>
  );
}

interface PropsSalida {
  resultado: Resultado;
  explicado: FalloExplicado | null;
  /** El código es el mismo que se probó. */
  vigente: boolean;
  objeto: Objeto;
  ir: (objeto: string, linea: number) => void;
  alArreglar: () => void;
}

function Salida({ resultado: r, explicado, vigente, objeto: o, ir, alArreglar }: PropsSalida) {
  const { motor, aplicar } = useEditor();
  const { fallo } = r;
  const linea = explicado?.linea ?? fallo?.linea;
  const arreglo = vigente ? explicado?.arreglo : undefined;
  const enOtro = fallo?.objeto && fallo.objeto !== o.id ? fallo.nombre : null;
  return (
    <div className="probar-salida">
      {fallo ? (
        <div className="probar-fallo" role="alert">
          <CircleAlert />
          <div>
            <p className="probar-donde">
              {fallo.fase === 'tablas'
                ? tr('No se pudieron crear las tablas')
                : fallo.fase === 'objeto'
                  ? tr('No se pudo crear')
                  : tr('Falló al ejecutarlo')}
              {enOtro && ` · ${enOtro}`}
              {linea !== undefined && ` · ${tr('línea {n}', { n: linea })}`}
            </p>
            {explicado && (
              <>
                <strong>{explicado.que}</strong>
                <p>{explicado.como}</p>
              </>
            )}
            <p className="probar-original">
              {explicado && <span>{tr('{motor} dijo:', { motor: nombreMotor(motor) })} </span>}
              <code>{fallo.mensaje}</code>
            </p>
            {(arreglo || linea !== undefined) && (
              <div className="acciones">
                {arreglo && (
                  <button
                    type="button"
                    className="boton"
                    onClick={() => {
                      aplicar(arreglo.aplicar);
                      alArreglar();
                    }}
                  >
                    <Wrench />
                    {arreglo.etiqueta}
                  </button>
                )}
                {linea !== undefined && (
                  <button
                    type="button"
                    className="enlace"
                    onClick={() => ir(fallo.objeto ?? o.id, linea)}
                  >
                    {tr('Ir a la línea')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="todo-bien">
          <CircleCheck />
          {tr('Funcionó, en {n} ms.', { n: r.milisegundos })}
        </p>
      )}
      {r.avisos.map((x, i) => (
        <p key={i} className="probar-aviso">
          <Lightbulb />
          <span>{x}</span>
        </p>
      ))}
      {r.mensajes.length > 0 && (
        <div>
          <h3>{tr('Mensajes')}</h3>
          <pre className="probar-mensajes">{r.mensajes.join('\n')}</pre>
        </div>
      )}
      {r.tablas.map((t, i) => (
        <div key={i}>
          <h3>
            {tr('Lo que devolvió')}
            {r.tablas.length > 1 && ` (${i + 1})`}
          </h3>
          <Filas columnas={t.columnas} filas={t.filas.map((celdas) => ({ celdas }))} />
          <p className="nota">
            {t.total > t.filas.length
              ? tr('Las primeras {n} de {total} filas.', { n: t.filas.length, total: t.total })
              : t.total === 1
                ? tr(motor === 'mongodb' ? '1 documento' : '1 fila')
                : tr(motor === 'mongodb' ? '{n} documentos' : '{n} filas', { n: t.total })}
          </p>
        </div>
      ))}
      {r.cambios.map((x) => (
        <div key={x.tabla}>
          <h3>
            {tr('Lo que cambió en')} <code>{x.tabla}</code>
          </h3>
          <Filas
            columnas={x.columnas}
            conMarca
            filas={[
              ...x.nuevas.map((celdas) => ({ celdas, marca: 'nueva' as const })),
              ...x.cambiadas.map(({ antes, despues }) => ({
                celdas: despues,
                antes,
                marca: 'cambiada' as const,
              })),
              ...x.borradas.map((celdas) => ({ celdas, marca: 'borrada' as const })),
            ]}
          />
        </div>
      ))}
      {!fallo && !r.tablas.length && !r.cambios.length && (
        <p className="nota">{tr('No devolvió filas ni cambió ninguna.')}</p>
      )}
    </div>
  );
}

interface PropsFilas {
  columnas: string[];
  conMarca?: boolean;
  filas: {
    celdas: (string | null)[];
    antes?: (string | null)[];
    marca?: 'nueva' | 'cambiada' | 'borrada';
  }[];
}

const Celda = ({ valor }: { valor: string | null | undefined }) =>
  valor === null || valor === undefined ? <span className="nulo">NULL</span> : valor;

function Filas({ columnas, filas, conMarca }: PropsFilas) {
  const MARCAS = {
    nueva: tr('nueva'),
    cambiada: tr('cambiada'),
    borrada: tr('borrada'),
  };
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado.
    <div className="probar-tabla" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {conMarca && <th />}
            {columnas.map((x, i) => (
              <th key={i}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map(({ celdas, antes, marca }, i) => (
            <tr key={i} data-marca={marca}>
              {marca && <td>{MARCAS[marca]}</td>}
              {celdas.map((x, j) => (
                <td key={j}>
                  {antes && antes[j] !== x && (
                    <>
                      <del>
                        <Celda valor={antes[j]} />
                      </del>{' '}
                    </>
                  )}
                  <Celda valor={x} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
