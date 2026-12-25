import {
  buscarTabla,
  type Consejo,
  type ContenidoDiagrama,
  callar,
  cambiarBase,
  claveDeRegla,
  dejarDeCallar,
  estaCallado,
  type Frase,
  generarCambios,
  generarScript,
  type Intercalacion,
  intercalacionesDe,
  type Motor,
  nombreMotor,
  opcionesBase,
  type Problema,
  REGLAS,
  sinAcentos,
  TEXTO_REGLA,
  tr,
  versionesMinimas,
} from '@esquemia/nucleo';
import {
  BellOff,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  Lightbulb,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { momento } from '../fecha.ts';
import { trNodos } from '../idioma.tsx';
import { palabras, useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { descargar } from './descargar.ts';
import { resaltar } from './resaltar.tsx';
import type { Lectura } from './useFoto.ts';

/** Una base heredada puede tener miles de lo mismo. */
const MAXIMO_CONSEJOS = 100;

export type Vista = 'script' | 'problemas';
/** Crear la base entera, o cambiar la que ya se leyó. */
export type ModoScript = 'todo' | 'cambios';

const DESCRIPCION: Record<Intercalacion, Frase> = {
  utf8mb4_0900_ai_ci: 'No distingue mayúsculas ni acentos',
  utf8mb4_es_0900_ai_ci: 'Español: tampoco, pero la ñ es otra letra',
  utf8mb4_0900_as_cs: 'Distingue mayúsculas y acentos',
  utf8mb4_unicode_ci: 'No distingue mayúsculas ni acentos',
  utf8mb4_spanish_ci: 'Español: tampoco, pero la ñ es otra letra',
  utf8mb4_general_ci: 'Igual que la primera, con reglas más antiguas',
  utf8mb4_uca1400_ai_ci: 'Igual que la primera, con reglas más nuevas',
  utf8mb4_bin: 'Compara exactamente, byte a byte',
};

const archivoDe = (motor: Motor) =>
  motor === 'mongodb'
    ? { extension: 'js', tipo: 'text/javascript' }
    : { extension: 'sql', tipo: 'application/sql' };

/** En SQLite la base es un archivo, y en Oracle ya existe: se elige al ejecutar el script. */
const CREAR: Partial<Record<Motor, Frase>> = {
  mysql: 'Crear también la base de datos',
  mariadb: 'Crear también la base de datos',
  sqlserver: 'Crear también la base de datos',
  postgresql: 'Crear las tablas en su propio esquema',
  mongodb: 'Elegir la base en el script',
};

/** En PostgreSQL, un nombre con mayúsculas o espacios obliga a escribirlo siempre con comillas. */
const nombreInicial = (motor: Motor, nombre: string) =>
  motor === 'postgresql'
    ? sinAcentos(nombre.trim())
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '')
    : nombre.trim();

const titulo = (motor: Motor) => tr('Script {nombre}', { nombre: nombreMotor(motor) });

interface Props {
  nombre: string;
  vista: Vista;
  problemas: Problema[];
  /** También los callados. */
  consejos: Consejo[];
  ver: (vista: Vista | null) => void;
  lectura: Lectura;
  modo: ModoScript;
  elegirModo: (modo: ModoScript) => void;
}

/** Panel inferior con el script o la lista de problemas. */
export function Salida({ vista, ...props }: Props) {
  const { motor } = useEditor();
  return (
    <section className="salida" aria-label={vista === 'script' ? titulo(motor) : tr('Problemas')}>
      {vista === 'script' ? <Script {...props} /> : <Problemas {...props} />}
    </section>
  );
}

const Cerrar = ({ ver }: Pick<Props, 'ver'>) => (
  <button
    type="button"
    className="boton-icono"
    aria-label={tr('Cerrar')}
    title={tr('Cerrar')}
    onClick={() => ver(null)}
  >
    <X />
  </button>
);

/** Copia también sin HTTPS, donde el navegador no ofrece el portapapeles. */
async function copiar(texto: string, elemento: HTMLElement | null) {
  if (navigator.clipboard) return navigator.clipboard.writeText(texto);
  if (!elemento) return;
  getSelection()?.selectAllChildren(elemento);
  if (!document.execCommand('copy')) throw new Error('El navegador no dejó copiar.');
  getSelection()?.removeAllRanges();
}

function Script({
  nombre,
  problemas,
  ver,
  lectura,
  modo,
  elegirModo,
}: Omit<Props, 'vista' | 'consejos'>) {
  const { motor, contenido, soloVer, aplicar } = useEditor();
  const { extension, tipo } = archivoDe(motor);
  const crear = CREAR[motor];
  const diferido = useDeferredValue<ContenidoDiagrama>(contenido);
  const { foto, cargar } = lectura;
  useEffect(() => {
    cargar().catch(() => {});
  }, [cargar]);
  const deCambios = modo === 'cambios' && !!foto;
  const generar = (c: ContenidoDiagrama) =>
    deCambios
      ? generarCambios(motor, foto, c)
      : { script: generarScript(motor, c), advertencias: [] };
  const { script, advertencias } = useMemo(
    () => generar(diferido),
    [motor, diferido, foto, deCambios],
  );
  const pintado = useMemo(() => resaltar(script, motor), [script, motor]);
  const [resultado, setResultado] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const base = opcionesBase(contenido);
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const bloqueado = errores > 0 || !script;

  return (
    <>
      <header>
        <h2 className="con-logo">
          <IconoMotor motor={motor} />
          {titulo(motor)}
        </h2>
        {foto && (
          <fieldset className="modos">
            <legend className="oculto">{tr('Qué hace el script')}</legend>
            {(['todo', 'cambios'] as const).map((x) => (
              <label key={x}>
                <input
                  type="radio"
                  name="modo-script"
                  checked={modo === x}
                  onChange={() => elegirModo(x)}
                />
                {x === 'todo' ? tr('Crear todo') : tr('Solo los cambios')}
              </label>
            ))}
          </fieldset>
        )}
        <span role="status" className="exito">
          {resultado}
        </span>
        <div className="acciones">
          <button
            type="button"
            className="boton"
            disabled={bloqueado}
            onClick={async () => {
              try {
                await copiar(generar(contenido).script, codigo.current);
                setResultado(tr('Copiado'));
              } catch {
                setResultado(tr('No se pudo copiar. Selecciona el texto y cópialo.'));
              }
              setTimeout(() => setResultado(''), 4000);
            }}
          >
            <Copy />
            {tr('Copiar')}
          </button>
          <button
            type="button"
            className="boton boton-principal"
            disabled={bloqueado}
            onClick={() => {
              const archivo = new Blob([generar(contenido).script], { type: tipo });
              descargar(archivo, deCambios ? `${nombre} ${tr('cambios')}` : nombre, extension);
            }}
          >
            <Download />
            {tr('Descargar .{extension}', { extension })}
          </button>
          <Cerrar ver={ver} />
        </div>
      </header>
      {errores > 0 && (
        <p className="error">
          {errores === 1
            ? tr('Un error haría fallar este script.')
            : tr('{errores} errores harían fallar este script.', { errores })}{' '}
          <button type="button" className="enlace" onClick={() => ver('problemas')}>
            {tr('Ver qué corregir')}
          </button>
        </p>
      )}
      {deCambios && (
        <p className="nota">
          {tr(
            'Lleva {origen}, leída el {fecha}, a como está el diagrama. Esquemia no lo ejecuta: revísalo y ejecútalo tú.',
            { origen: foto.origen, fecha: momento(foto.fecha) },
          )}
        </p>
      )}
      {advertencias.length > 0 && (
        <details>
          <summary>
            {advertencias.length === 1
              ? tr('Una cosa que revisar antes de ejecutarlo')
              : tr('{n} cosas que revisar antes de ejecutarlo', { n: advertencias.length })}
          </summary>
          <ul className="advertencias">
            {advertencias.map((a) => (
              <li key={a.mensaje}>
                {a.mensaje}
                {a.consulta && <code>{a.consulta}</code>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {crear && !deCambios && (
        <details>
          <summary>{tr('Opciones de la base')}</summary>
          <div className="salida-opciones">
            <Casilla
              etiqueta={tr(crear)}
              valor={base.crear}
              cambio={(crear) => (c) => {
                const actual = opcionesBase(c).nombre;
                return cambiarBase(c, { crear, nombre: actual || nombreInicial(motor, nombre) });
              }}
            />
            {base.crear && (
              <Texto
                etiqueta={
                  motor === 'postgresql' ? tr('Nombre del esquema') : tr('Nombre de la base')
                }
                valor={base.nombre}
                clave="base:nombre"
                cambio={(v) => (c) => cambiarBase(c, { nombre: v })}
              />
            )}
            {(motor === 'mysql' || motor === 'mariadb') && (
              <label className="campo">
                <strong>{tr('Al comparar textos')}</strong>
                <select
                  value={base.intercalacion}
                  disabled={soloVer}
                  onChange={(e) => {
                    const intercalacion = e.target.value as Intercalacion;
                    aplicar((c) => cambiarBase(c, { intercalacion }));
                  }}
                >
                  {intercalacionesDe(contenido.motor).map((x) => (
                    <option key={x} value={x}>
                      {tr(DESCRIPCION[x])} ({x})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {motor === 'postgresql' && !base.crear && (
              <p className="nota">{tr('Sin un esquema propio, las tablas quedan en public.')}</p>
            )}
            {motor === 'mongodb' && (
              <p className="nota">
                {base.crear
                  ? tr('MongoDB crea la base sola, con la primera colección.')
                  : tr('Sin elegirla, se usa la de la dirección con la que te conectes.')}
              </p>
            )}
          </div>
        </details>
      )}
      {motor === 'mongodb' && script && !deCambios && (
        <p className="nota">
          {trNodos('Ejecútalo con {codigo}', {
            codigo: <code>{tr('mongosh "mongodb://servidor/base" archivo.js')}</code>,
          })}
        </p>
      )}
      {motor === 'postgresql' && script && !deCambios && (
        <p className="nota">
          {trNodos(
            'Ejecútalo con {codigo}. Se crea todo o nada: si algo falla, la base queda como estaba.',
            { codigo: <code>{tr('psql -d base -f archivo.sql')}</code> },
          )}
        </p>
      )}
      {motor === 'sqlite' && script && !deCambios && (
        <p className="nota">
          {trNodos(
            'Ejecútalo con {codigo}. SQLite solo cumple las relaciones si cada conexión empieza con {pragma}, y no comprueba el tipo ni el largo de lo que guardas.',
            {
              codigo: <code>{tr('sqlite3 base.db ".read archivo.sql"')}</code>,
              pragma: <code>PRAGMA foreign_keys = ON;</code>,
            },
          )}
        </p>
      )}
      {motor === 'oracle' && script && !deCambios && (
        <p className="nota">
          {trNodos(
            'Ejecútalo con {codigo}, conectado con el usuario que tendrá las tablas. Si algo falla, Oracle no deshace las que ya creó.',
            { codigo: <code>{tr('sqlplus usuario@servidor/base @archivo.sql')}</code> },
          )}
        </p>
      )}
      <Versiones />
      {script ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado.
        <pre tabIndex={0}>
          <code ref={codigo}>{pintado}</code>
        </pre>
      ) : deCambios ? (
        !errores && (
          <p className="todo-bien">
            <CircleCheck />
            {tr('La base ya es igual al diagrama: no hay nada que cambiar.')}
          </p>
        )
      ) : (
        <p className="nota">
          {tr('Crea una {una} y aquí verás su script.', { una: palabras(motor).una })}
        </p>
      )}
    </>
  );
}

/** Lo que no funciona en todas las versiones del motor. Solo aparece si el diagrama lo usa. */
function Versiones() {
  const { motor, contenido } = useEditor();
  const diferido = useDeferredValue<ContenidoDiagrama>(contenido);
  const minimas = useMemo(() => versionesMinimas(motor, diferido), [motor, diferido]);
  return minimas.map((v) => (
    <p key={v.mensaje} className="nota">
      {v.mensaje}
    </p>
  ));
}

function Problemas({
  problemas,
  consejos,
  ver,
  lectura,
}: Pick<Props, 'problemas' | 'consejos' | 'ver' | 'lectura'>) {
  // Algunos consejos salen de comparar con la base, si ya se leyó.
  const { cargar } = lectura;
  useEffect(() => {
    cargar().catch(() => {});
  }, [cargar]);

  return (
    <>
      <header>
        <h2>{tr('Problemas')}</h2>
        <div className="acciones">
          <Cerrar ver={ver} />
        </div>
      </header>
      {problemas.length === 0 ? (
        <p className="todo-bien">
          <CircleCheck />
          {tr('No hay problemas: el script está listo para ejecutarse.')}
        </p>
      ) : (
        <ul className="problemas">
          {problemas.map((p) => (
            <li key={`${p.tabla ?? p.relacion ?? p.objeto}:${p.mensaje}`}>
              <span className="nivel" data-nivel={p.nivel}>
                {p.nivel === 'error' ? <CircleAlert /> : <TriangleAlert />}
                {p.nivel === 'error' ? tr('Error') : tr('Aviso')}
              </span>
              <span>{p.mensaje}</span>
              <Atender problema={p} />
            </li>
          ))}
        </ul>
      )}
      {consejos.length > 0 && <Consejos consejos={consejos} />}
      <Versiones />
    </>
  );
}

/** Ir a donde está, y arreglarlo si se puede solo. */
function Atender({ problema: p, children }: { problema: Problema; children?: ReactNode }) {
  const { contenido, soloVer, aplicar, ir, abrirObjeto } = useEditor();
  const llevar = () => {
    if (p.objeto) return abrirObjeto(p.objeto, p.linea);
    ir({
      nodos: p.tabla ? [p.tabla] : [],
      relacion: p.relacion ?? null,
      campo: p.campo ?? null,
    });
  };
  return (
    <span className="acciones">
      {(p.relacion || p.objeto || (p.tabla && buscarTabla(contenido, p.tabla))) && (
        <button type="button" className="boton" onClick={llevar}>
          {tr('Ir')}
        </button>
      )}
      {p.arreglo && !soloVer && (
        <button
          type="button"
          className="boton"
          onClick={() => p.arreglo && aplicar(p.arreglo.aplicar)}
        >
          {p.arreglo.etiqueta}
        </button>
      )}
      {children}
    </span>
  );
}

/** Se juntan por regla: así el porqué se lee una vez, y una base grande no llena la lista. */
function Consejos({ consejos }: { consejos: Consejo[] }) {
  const { contenido, soloVer, aplicar } = useEditor();
  const vivos = consejos.filter((x) => !estaCallado(contenido, x));
  const callados = consejos.length - vivos.length;

  return (
    <section className="consejos" aria-labelledby="consejos">
      <h3 id="consejos">{tr('Consejos de diseño')}</h3>
      {vivos.length > 0 && (
        <p className="nota">{tr('No hacen fallar el script. Cada quien decide si le sirven.')}</p>
      )}
      {REGLAS.map((regla) => {
        const suyos = vivos.filter((x) => x.regla === regla);
        if (!suyos.length) return null;
        const { titulo, porque } = TEXTO_REGLA[regla];
        return (
          <details key={regla} className="desplegable" open={suyos.length <= 5}>
            <summary>
              <Lightbulb aria-hidden="true" />
              {tr(titulo)} <small>{suyos.length}</small>
            </summary>
            <div className="consejos-porque">
              <p className="nota">{tr(porque)}</p>
              {!soloVer && suyos.length > 1 && (
                <button
                  type="button"
                  className="enlace"
                  onClick={() => aplicar((c) => callar(c, [claveDeRegla(regla)]))}
                >
                  {tr('No avisar de ninguno')}
                </button>
              )}
            </div>
            <ul className="problemas">
              {suyos.slice(0, MAXIMO_CONSEJOS).map((x) => (
                <li key={x.clave}>
                  <span>{x.mensaje}</span>
                  <Atender problema={x}>
                    {!soloVer && (
                      <button
                        type="button"
                        className="boton-icono"
                        aria-label={tr('No avisar más: {mensaje}', { mensaje: x.mensaje })}
                        title={tr('No avisar más')}
                        onClick={() => aplicar((c) => callar(c, [x.clave]))}
                      >
                        <BellOff />
                      </button>
                    )}
                  </Atender>
                </li>
              ))}
            </ul>
            {suyos.length > MAXIMO_CONSEJOS && (
              <p className="nota">
                {tr('Y {resto} avisos más.', { resto: suyos.length - MAXIMO_CONSEJOS })}
              </p>
            )}
          </details>
        );
      })}
      {callados > 0 && (
        <p className="nota">
          {callados === 1
            ? tr('Un consejo callado.')
            : tr('{n} consejos callados.', { n: callados })}{' '}
          {!soloVer && (
            <button type="button" className="enlace" onClick={() => aplicar(dejarDeCallar)}>
              {tr('Volver a mostrar')}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
