import {
  analizar,
  borrarObjeto,
  type Campo,
  cambiarObjeto,
  escenaEn,
  escribirObjeto,
  nombreClase,
  nombreEscrito,
  type Objeto,
  type Problema,
  pistasDe,
  renombrarObjeto,
  rutaCampo,
  soltarArmado,
  sqlDe,
  type Tabla,
  tablasDeVista,
  textoArmado,
  tr,
  USUALES,
} from '@esquemia/nucleo';
import { ArrowLeft, CircleAlert, CircleCheck, FlaskConical, Lightbulb, Trash2 } from 'lucide-react';
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CamposArmados } from './ArmarVista.tsx';
import { ICONO_OBJETO } from './clases.ts';
import { useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import type { ManejoCodigo, MarcaCodigo } from './EditorCodigo.tsx';
import { LateralObjeto } from './LateralObjeto.tsx';
import { Probar } from './Probar.tsx';

// Pesa más que el resto del editor, y solo hace falta aquí.
const EditorCodigo = lazy(() => import('./EditorCodigo.tsx'));

interface Props {
  objeto: Objeto;
  /** La línea a la que llevar. */
  destino: { linea?: number };
  problemas: Problema[];
  /** Con la estructura y los datos del objeto a la izquierda. */
  conPanel: boolean;
  cerrar: () => void;
  crear: () => void;
}

interface Aviso {
  nivel: Problema['nivel'];
  mensaje: string;
  ayuda?: string;
  linea?: number | undefined;
  arreglo?: Problema['arreglo'];
}

/** Cuánto tiene que pasar sin escribir para decir qué está mal. */
const REPOSO = 500;

/** El valor, cuando deja de cambiar. */
function useReposo<T>(valor: T): T {
  const [quieto, setQuieto] = useState(valor);
  useEffect(() => {
    const espera = setTimeout(() => setQuieto(valor), REPOSO);
    return () => clearTimeout(espera);
  }, [valor]);
  return quieto;
}

/** El aviso sin el nombre del objeto ni la línea: aquí ya se ven. */
function sinRepetir({ mensaje, linea }: Problema, nombre: string): string {
  const corto = mensaje.startsWith(`${nombre}: `) ? mensaje.slice(nombre.length + 2) : mensaje;
  return linea
    ? corto.replace(tr('{mensaje}, en la línea {linea}', { mensaje: '', linea }), '')
    : corto;
}

const NINGUNA: ReadonlySet<string> = new Set();

/** Un objeto abierto: a la izquierda la base y sus datos, y en el resto su código y su prueba. */
export function EditorObjeto({ objeto: o, destino, problemas, conPanel, cerrar, crear }: Props) {
  const { motor, contenido, soloVer, aplicar, terminarFusion } = useEditor();
  const { armado } = o;
  const clase = nombreClase(o.clase);
  const Icono = ICONO_OBJETO[o.clase];
  const [probando, setProbando] = useState(false);
  const [todos, setTodos] = useState(false);
  const [posicion, setPosicion] = useState<number | null>(null);
  /** La línea en la que falló la prueba, mientras el código sea el mismo. */
  const [falla, setFalla] = useState<{ sql: string; marca: MarcaCodigo } | null>(null);
  const codigo = useRef<ManejoCodigo>(null);

  const texto = armado
    ? motor === 'mongodb'
      ? textoArmado(motor, contenido, armado)
      : sqlDe(motor, contenido, o)
    : o.sql;

  const estado = useMemo(() => ({ contenido, objeto: o }), [contenido, o]);
  const quieto = useReposo(estado);
  const pistas = useMemo(() => pistasDe(motor, quieto.contenido, quieto.objeto), [motor, quieto]);
  const dinamico = useMemo(
    () => (armado ? null : analizar(motor, quieto.contenido, quieto.objeto).dinamico),
    [motor, armado, quieto],
  );
  const alDia = quieto.objeto.sql === o.sql;
  const errores = problemas.some((p) => p.nivel === 'error');
  const avisos: Aviso[] = [
    ...problemas.map((p) => ({ ...p, mensaje: sinRepetir(p, o.nombre) })),
    ...pistas
      // El revisor ya dijo lo mismo de esa línea.
      .filter((p) => !problemas.some((x) => x.linea === p.linea && x.arreglo && p.arreglo))
      .map((p) => ({ nivel: 'aviso' as const, ...p })),
  ].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'error' ? -1 : 1));

  const marcas = useMemo(
    () => [
      ...(alDia && !o.sql.includes('\r') ? pistas : []),
      ...(falla && falla.sql === texto ? [falla.marca] : []),
    ],
    [alDia, pistas, falla, texto, o.sql],
  );

  const diferida = useDeferredValue(posicion);
  const enUso = useMemo((): ReadonlySet<string> => {
    if (armado) return new Set(tablasDeVista(contenido, armado).map((t) => t.id));
    if (motor === 'mongodb') {
      return new Set([
        o.coleccion ?? '',
        ...analizar(motor, contenido, o).usos.map((u) => u.tabla),
      ]);
    }
    if (diferida === null) return NINGUNA;
    const { fuentes, filas } = escenaEn(motor, contenido, o, diferida);
    return new Set([...fuentes, ...filas].flatMap((f) => f.tabla ?? []));
  }, [motor, contenido, o, armado, diferida]);

  const insertar = (t: Tabla, x: Campo) => {
    const editor = codigo.current;
    if (!editor) return;
    if (motor === 'mongodb') return editor.insertar(rutaCampo(t.campos, x));
    const nombre = nombreEscrito(motor, x.nombre);
    // Después de `tabla.` ya se sabe de cuál es.
    const antes = editor.antes();
    if (/\.\s*$/.test(antes)) return editor.insertar(nombre);
    const { fuentes } = escenaEn(motor, contenido, o, posicion ?? o.sql.length);
    const suya = fuentes.find((f) => f.tabla === t.id);
    // Uno tras otro quedan como una lista: `total, estado`.
    const pegado = /[\p{L}\p{N}_"`\])]$/u.test(antes);
    const palabra = /\w+$/.exec(antes)?.[0].toLowerCase() ?? '';
    const separa = !pegado ? '' : USUALES.has(palabra) ? ' ' : ', ';
    editor.insertar(
      separa +
        (suya && fuentes.length > 1 ? `${nombreEscrito(motor, suya.alias)}.${nombre}` : nombre),
    );
  };

  const escribir = (sql: string) => {
    if (soloVer) return;
    // Quien escribe sobre una vista armada con el ratón sigue desde esa consulta.
    aplicar(
      (c) => escribirObjeto(motor, armado ? soltarArmado(motor, c, o.id) : c, o.id, sql),
      `${o.id}:sql`,
    );
  };

  const aLaVista = todos ? avisos : avisos.slice(0, 1);
  return (
    <>
      {conPanel && (
        <LateralObjeto
          objeto={o}
          enUso={enUso}
          insertar={armado ? undefined : insertar}
          crear={crear}
        />
      )}
      <section className="editor-objeto" aria-label={`${clase} ${o.nombre}`}>
        <header className="objeto-cabeza">
          <button type="button" className="boton boton-suave" onClick={cerrar}>
            <ArrowLeft />
            {tr('Diagrama')}
          </button>
          <span className="objeto-clase">
            <Icono />
            {clase}
          </span>
          <Texto
            etiqueta={tr('Nombre')}
            compacto
            valor={o.nombre}
            clave={`${o.id}:nombre`}
            cambio={(nombre) => (c) => renombrarObjeto(motor, c, o.id, nombre)}
          />
          <Texto
            etiqueta={tr('Para qué sirve')}
            marcador={tr('Para qué sirve. Va en la documentación')}
            compacto
            valor={o.descripcion ?? ''}
            clave={`${o.id}:descripcion`}
            maximo={2000}
            cambio={(descripcion) => (c) => cambiarObjeto(c, o.id, (x) => ({ ...x, descripcion }))}
          />
          {!soloVer && (
            <>
              <button
                type="button"
                className="boton"
                aria-pressed={probando}
                title={tr('Ejecutarlo en una base de prueba, con filas de ejemplo')}
                onClick={() => setProbando(!probando)}
              >
                <FlaskConical />
                {tr('Probar')}
              </button>
              <button
                type="button"
                className="boton-icono boton-borrar"
                aria-label={tr('Borrar {una}', { una: clase.toLowerCase() })}
                title={tr('Borrar {una}', { una: clase.toLowerCase() })}
                onClick={() => aplicar((c) => borrarObjeto(c, o.id))}
              >
                <Trash2 />
              </button>
            </>
          )}
        </header>
        <div className="objeto-cuerpo" data-armado={!!armado || undefined}>
          {armado && <CamposArmados key="campos" vista={o} armado={armado} />}
          <Suspense key="codigo" fallback={<p className="nota">{tr('Cargando…')}</p>}>
            <EditorCodigo
              motor={motor}
              contenido={contenido}
              objeto={o}
              etiqueta={tr('Código')}
              valor={texto}
              destino={destino}
              marcas={marcas}
              soloVer={soloVer}
              cambiar={escribir}
              alSalir={terminarFusion}
              alMover={setPosicion}
              manejo={codigo}
            />
          </Suspense>
        </div>
        <div className="objeto-avisos" data-todos={todos || undefined}>
          {avisos.length > 0 ? (
            <ul className="objeto-problemas">
              {aLaVista.map((p) => (
                <li key={`${p.linea}:${p.mensaje}`} data-nivel={p.nivel}>
                  {p.nivel === 'error' ? <CircleAlert /> : <Lightbulb />}
                  <span>
                    {p.linea ? `${tr('Línea {n}', { n: p.linea })}: ` : ''}
                    {p.mensaje}
                    {p.ayuda && <small>{p.ayuda}</small>}
                  </span>
                  {p.linea && (
                    <button
                      type="button"
                      className="enlace"
                      onClick={() => p.linea && codigo.current?.irA(p.linea)}
                    >
                      {tr('Ir')}
                    </button>
                  )}
                  {p.arreglo && !soloVer && (
                    <button
                      type="button"
                      className="enlace"
                      onClick={() => p.arreglo && aplicar(p.arreglo.aplicar)}
                    >
                      {p.arreglo.etiqueta}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="nota">
              {armado ? (
                tr('Si escribes en la consulta, la vista sigue a mano desde ahí.')
              ) : dinamico !== null ? (
                tr(
                  'En la línea {linea} arma una consulta al ejecutarse: no se puede saber qué tablas usa ahí.',
                  { linea: dinamico },
                )
              ) : (
                <>
                  <CircleCheck />
                  {soloVer
                    ? tr('Sin problemas a la vista.')
                    : tr('Sin problemas a la vista. Ctrl+Espacio abre las sugerencias.')}
                </>
              )}
            </p>
          )}
          {avisos.length > 1 && (
            <button type="button" className="enlace" onClick={() => setTodos(!todos)}>
              {todos ? tr('Ver menos') : tr('Ver los {n}', { n: avisos.length })}
            </button>
          )}
        </div>
        {probando && !soloVer && (
          <Probar
            objeto={o}
            errores={errores}
            irA={(linea) => codigo.current?.irA(linea)}
            alFallar={(marca) => setFalla(marca && { sql: texto, marca })}
          />
        )}
      </section>
    </>
  );
}
