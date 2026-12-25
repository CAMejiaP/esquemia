import {
  buscarTabla,
  type ContenidoDiagrama,
  cambiarBase,
  type Frase,
  generarScript,
  type Intercalacion,
  intercalacionesDe,
  type Motor,
  nombreMotor,
  opcionesBase,
  type Problema,
  sinAcentos,
  tr,
  versionesMinimas,
} from '@esquemia/nucleo';
import { CircleAlert, CircleCheck, Copy, Download, Lightbulb, X } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { trNodos } from '../idioma.tsx';
import { palabras, useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { descargar } from './descargar.ts';
import { resaltar } from './resaltar.tsx';

export type Vista = 'script' | 'problemas';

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
  ver: (vista: Vista | null) => void;
}

/** Panel inferior con el script o la lista de problemas. */
export function Salida({ nombre, vista, problemas, ver }: Props) {
  const { motor } = useEditor();
  return (
    <section className="salida" aria-label={vista === 'script' ? titulo(motor) : tr('Problemas')}>
      {vista === 'script' ? (
        <Script nombre={nombre} problemas={problemas} ver={ver} />
      ) : (
        <Problemas problemas={problemas} ver={ver} />
      )}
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

function Script({ nombre, problemas, ver }: Omit<Props, 'vista'>) {
  const { motor, contenido, soloVer, aplicar } = useEditor();
  const { extension, tipo } = archivoDe(motor);
  const crear = CREAR[motor];
  const diferido = useDeferredValue<ContenidoDiagrama>(contenido);
  const script = useMemo(() => generarScript(motor, diferido), [motor, diferido]);
  const pintado = useMemo(() => resaltar(script, motor), [script, motor]);
  const [resultado, setResultado] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const base = opcionesBase(contenido);
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const bloqueado = errores > 0 || !script;

  return (
    <>
      <header>
        <h2>{titulo(motor)}</h2>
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
                await copiar(generarScript(motor, contenido), codigo.current);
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
              const archivo = new Blob([generarScript(motor, contenido)], { type: tipo });
              descargar(archivo, nombre, extension);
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
      {crear && (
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
      {motor === 'mongodb' && script && (
        <p className="nota">
          {trNodos('Ejecútalo con {codigo}', {
            codigo: <code>{tr('mongosh "mongodb://servidor/base" archivo.js')}</code>,
          })}
        </p>
      )}
      {motor === 'postgresql' && script && (
        <p className="nota">
          {trNodos(
            'Ejecútalo con {codigo}. Se crea todo o nada: si algo falla, la base queda como estaba.',
            { codigo: <code>{tr('psql -d base -f archivo.sql')}</code> },
          )}
        </p>
      )}
      {motor === 'sqlite' && script && (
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
      {motor === 'oracle' && script && (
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

function Problemas({ problemas, ver }: Pick<Props, 'problemas' | 'ver'>) {
  const { contenido, soloVer, aplicar, ir } = useEditor();

  const llevar = (p: Problema) =>
    ir({
      nodos: p.tabla ? [p.tabla] : [],
      relacion: p.relacion ?? null,
      campo: p.campo ?? null,
    });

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
            <li key={`${p.tabla ?? p.relacion}:${p.mensaje}`}>
              <span className="nivel" data-nivel={p.nivel}>
                {p.nivel === 'error' ? <CircleAlert /> : <Lightbulb />}
                {p.nivel === 'error' ? tr('Error') : tr('Consejo')}
              </span>
              <span>{p.mensaje}</span>
              <span className="acciones">
                {(p.relacion || (p.tabla && buscarTabla(contenido, p.tabla))) && (
                  <button type="button" className="boton" onClick={() => llevar(p)}>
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
              </span>
            </li>
          ))}
        </ul>
      )}
      <Versiones />
    </>
  );
}
