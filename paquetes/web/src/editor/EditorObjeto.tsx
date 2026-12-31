import {
  analizar,
  type Campo,
  escenaEn,
  escribirObjeto,
  nombreClase,
  nombreEscrito,
  type Objeto,
  type Problema,
  pistasDe,
  rutaCampo,
  soltarArmado,
  sqlDe,
  type Tabla,
  tablasDeVista,
  textoArmado,
  tr,
  USUALES,
} from '@esquemia/nucleo';
import { CircleAlert, CircleCheck, FlaskConical, Lightbulb, SlidersHorizontal } from 'lucide-react';
import {
  type Dispatch,
  lazy,
  type SetStateAction,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDescartados } from '../revisar/descartados.ts';
import { EstadoRevision } from '../revisar/EstadoRevision.tsx';
import { useRevisar } from '../revisar/useRevisar.ts';
import { useSesion } from '../sesion.tsx';
import { CamposArmados } from './ArmarVista.tsx';
import { useEditor } from './contexto.ts';
import type { ManejoCodigo, MarcaCodigo } from './EditorCodigo.tsx';
import type { EnCodigo } from './Estructura.tsx';
import { Probar } from './Probar.tsx';

// Pesa más que el resto del editor, y solo hace falta aquí.
const EditorCodigo = lazy(() => import('./EditorCodigo.tsx'));

interface Props {
  objeto: Objeto;
  /** La línea a la que llevar. */
  destino: { linea?: number };
  problemas: Problema[];
  /** Lo que la lista de la izquierda necesita saber de este código. Nulo al salir de él. */
  alUsar: Dispatch<SetStateAction<EnCodigo | null>>;
  /** No están al revisar una propuesta. */
  conDetalles?: boolean;
  verDetalles?: () => void;
}

interface Aviso {
  nivel: Problema['nivel'];
  mensaje: string;
  ayuda?: string;
  linea?: number | undefined;
  arreglo?: Problema['arreglo'];
  /** Con las palabras del analizador. */
  dijo?: string | undefined;
  /** De lo revisado sin ejecutar, que puede equivocarse. */
  descartar?: () => void;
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

const iguales = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((x) => b.has(x));

/** Un objeto abierto: su código y su prueba, en el sitio del lienzo. */
export function EditorObjeto({
  objeto: o,
  destino,
  problemas,
  alUsar,
  conDetalles,
  verDetalles,
}: Props) {
  const { id: diagrama, motor, contenido, soloVer, aplicar, terminarFusion } = useEditor();
  const { armado } = o;
  const clase = nombreClase(o.clase);
  const conMotor = useSesion().motoresDePrueba.includes(motor);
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
  const revision = useRevisar(motor, quieto.contenido, quieto.objeto);
  const { descartado, descartar, recuperar } = useDescartados(diagrama, o.id, o.sql);
  const revisados = alDia && revision.tipo === 'listo' ? revision.revision.errores : [];
  const leido = revision.tipo !== 'listo' || revision.revision.sintaxis !== 'mal';
  const quedan = revisados.filter((x) => !descartado(x));
  const deProblemas = problemas.map((p) => ({ ...p, mensaje: sinRepetir(p, o.nombre) }));
  const yaDichos = new Set([...deProblemas, ...pistas].map((x) => `${x.linea}:${x.mensaje}`));
  const avisos: Aviso[] = [
    ...deProblemas,
    ...quedan
      // Lo que no se puede leer ya lo dijo el revisor, con sus palabras.
      .filter(
        (x) => !yaDichos.has(`${x.linea}:${x.que}`) && !(motor === 'mongodb' && errores && !leido),
      )
      .map((x) => ({
        nivel: 'error' as const,
        mensaje: x.que,
        ayuda: x.como,
        linea: x.linea,
        dijo: x.dijo,
        ...(x.arreglo && { arreglo: x.arreglo }),
        descartar: () => descartar(x),
      })),
    ...pistas
      // El revisor ya dijo lo mismo de esa línea.
      .filter((p) => !problemas.some((x) => x.linea === p.linea && x.arreglo && p.arreglo))
      .map((p) => ({ nivel: 'aviso' as const, ...p })),
  ].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'error' ? -1 : 1));

  const marcas = useMemo(
    () => [
      ...(alDia && !o.sql.includes('\r') ? pistas : []),
      ...(falla && falla.sql === texto ? [falla.marca] : []),
      ...quedan.map((x) => ({ linea: x.linea, mensaje: x.que })),
    ],
    [alDia, pistas, falla, texto, o.sql, quedan.map((x) => `${x.linea}:${x.que}`).join('\n')],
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

  // La lista está fuera, y sigue ahí al cambiar de objeto.
  const alInsertar = useRef(insertar);
  alInsertar.current = insertar;
  const inserta = !armado;
  useEffect(() => {
    alUsar((antes) =>
      antes && !!antes.insertar === inserta && iguales(antes.usadas, enUso)
        ? antes
        : { usadas: enUso, ...(inserta && { insertar: (t, x) => alInsertar.current(t, x) }) },
    );
  }, [alUsar, enUso, inserta]);
  useEffect(() => () => alUsar(null), [alUsar]);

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
    <section className="editor-objeto" aria-label={`${clase} ${o.nombre}`}>
      <header className="objeto-cabeza">
        <span>{clase}</span>
        <h2>{o.nombre || tr('Sin nombre')}</h2>
        <div className="al-final">
          {verDetalles && (
            <button
              type="button"
              className="boton boton-suave"
              aria-pressed={conDetalles}
              onClick={verDetalles}
            >
              <SlidersHorizontal />
              {tr('Detalles')}
            </button>
          )}
          {!soloVer && (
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
          )}
        </div>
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
                  {p.dijo && (
                    <small>
                      {tr('El analizador dijo:')} <code>{p.dijo}</code>
                    </small>
                  )}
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
                {p.descartar && (
                  <button type="button" className="enlace" onClick={p.descartar}>
                    {tr('No es un error')}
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
      <EstadoRevision
        motor={motor}
        estado={revision.tipo === 'listo' && !alDia ? { tipo: 'cargando' } : revision}
        quedan={quedan.length}
        descartados={revisados.length - quedan.length}
        recuperar={recuperar}
        verPendiente={soloVer || conMotor ? undefined : () => setProbando(true)}
      />
      {probando && !soloVer && (
        <Probar
          objeto={o}
          errores={errores}
          revision={revision}
          irA={(linea) => codigo.current?.irA(linea)}
          alFallar={(marca) => setFalla(marca && { sql: texto, marca })}
        />
      )}
    </section>
  );
}
