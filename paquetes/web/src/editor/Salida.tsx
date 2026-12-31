import {
  type ContenidoDiagrama,
  cambiarBase,
  conAviso,
  type Frase,
  generarCambios,
  generarScript,
  type Intercalacion,
  intercalacionesDe,
  type Motor,
  nombreMotor,
  opcionesBase,
  type Problema,
  sinAcentos,
  tr,
} from '@esquemia/nucleo';
import { CircleCheck, Copy, Download, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { momento } from '../fecha.ts';
import { trNodos } from '../idioma.tsx';
import { BotonEnsayar, Ensayo, LineaMala, salioBien } from '../probar/Ensayo.tsx';
import { enNavegador } from '../probar/probar.ts';
import { useEnsayo } from '../probar/useEnsayo.ts';
import { seRevisa } from '../revisar/leer.ts';
import { palabras, useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { archivoDe, copiar } from './copiar.ts';
import { descargar } from './descargar.ts';
import { resaltar } from './resaltar.tsx';
import type { Lectura } from './useFoto.ts';
import { Versiones } from './Versiones.tsx';

/** Crear la base entera, cambiar la que ya se leyó, o deshacer esos cambios. */
export type ModoScript = 'todo' | 'cambios' | 'deshacer';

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
  problemas: Problema[];
  cerrar: () => void;
  verAvisos: () => void;
  lectura: Lectura;
  modo: ModoScript;
  elegirModo: (modo: ModoScript) => void;
}

/** El script, debajo de lo que se está viendo. */
export function Salida({ nombre, problemas, cerrar, verAvisos, lectura, modo, elegirModo }: Props) {
  const { id, motor, contenido, soloVer, aplicar, sinAprobar, abrirObjeto } = useEditor();
  const { extension, tipo } = archivoDe(motor);
  const crear = CREAR[motor];
  const diferido = useDeferredValue<ContenidoDiagrama>(contenido);
  const { foto, cargar } = lectura;
  useEffect(() => {
    cargar().catch(() => {});
  }, [cargar]);
  const deCambios = modo !== 'todo' && !!foto;
  const generar = (c: ContenidoDiagrama) => {
    const r = deCambios
      ? generarCambios(motor, foto, c)
      : { script: generarScript(motor, c), advertencias: [] };
    return sinAprobar ? { ...r, script: conAviso(motor, r.script) } : r;
  };
  const { script, advertencias } = useMemo(
    () => generar(diferido),
    [motor, diferido, foto, deCambios],
  );
  // Cada script tiene su ensayo: al pasar de uno a otro, los dos siguen ahí.
  const deLosCambios = useEnsayo(id, motor);
  const delCompleto = useEnsayo(id, motor);
  const { estado, ensayar, revisar, detener, version } = deCambios ? deLosCambios : delCompleto;
  // El mismo script, con otra lectura de la base, puede no deshacerse igual.
  const vigente =
    estado.tipo === 'listo'
      ? estado.script === script && (!deCambios || estado.de === foto?.fecha)
      : estado.tipo === 'revisado' && estado.script === script;
  const ensayado = vigente && estado.tipo === 'listo' ? estado.resultado : null;
  const falla = deCambios && !!ensayado?.fallo && ensayado.fallo.paso !== 'deshacer';
  // Si dejó de funcionar mientras se veía, se vuelve al script de cambios.
  const alReves = modo === 'deshacer' && deCambios && !falla;
  const vuelta = ensayado?.deshacer ?? '';
  const visto = !alReves ? script : sinAprobar ? conAviso(motor, vuelta) : vuelta;
  const avisosDeVisto = alReves ? (ensayado?.alDeshacer ?? []) : advertencias;
  const pintado = useMemo(() => resaltar(visto, motor), [visto, motor]);
  const marca = useRef<HTMLSpanElement>(null);
  const lineasAntes = sinAprobar ? 1 : 0;
  const mala =
    !alReves &&
    (ensayado?.fallo?.paso === 'cambiar' || ensayado?.fallo?.paso === 'crear') &&
    ensayado.fallo.linea
      ? ensayado.fallo.linea + lineasAntes
      : 0;
  const irAMala = () => marca.current?.scrollIntoView({ block: 'center' });
  useEffect(() => {
    if (mala) irAMala();
  }, [mala]);
  // Quien solo mira no puede usar el servidor, pero sí su navegador.
  const conAlgo = deCambios || diferido.tablas.length > 0 || !!diferido.objetos?.length;
  const revisa = !deCambios && seRevisa(motor) && (soloVer || delCompleto.soloRevisa);
  const seEnsaya = conAlgo && !!script && (revisa || !soloVer || enNavegador(motor));
  const alEnsayar = async () => {
    if (revisa) return revisar(diferido, script);
    if (!deCambios) return ensayar(undefined, diferido, script);
    const r = await ensayar(foto, diferido, script, foto.fecha);
    if (r && !salioBien(r)) elegirModo('cambios');
  };
  const [resultado, setResultado] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const base = opcionesBase(contenido);
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const bloqueado = errores > 0 || !visto;

  return (
    <section
      className="salida"
      aria-label={titulo(motor)}
      data-ensayo={estado.tipo !== 'quieto' || undefined}
    >
      <header>
        <h2>{titulo(motor)}</h2>
        {foto && (
          <fieldset className="modos">
            <legend className="oculto">{tr('Qué hace el script')}</legend>
            {(['todo', 'cambios', 'deshacer'] as const).map((x) => (
              <label
                key={x}
                title={x === 'deshacer' && falla ? tr('Primero tiene que funcionar') : undefined}
              >
                <input
                  type="radio"
                  name="modo-script"
                  checked={x === (alReves ? 'deshacer' : deCambios ? 'cambios' : 'todo')}
                  disabled={x === 'deshacer' && falla}
                  onChange={() => elegirModo(x)}
                />
                {x === 'todo'
                  ? tr('Crear todo')
                  : x === 'cambios'
                    ? tr('Solo los cambios')
                    : tr('Deshacerlos')}
              </label>
            ))}
          </fieldset>
        )}
        <span role="status" className="exito">
          {resultado}
        </span>
        <div className="acciones">
          {seEnsaya && (
            <BotonEnsayar
              estado={estado}
              principal
              hace={revisa ? 'revisar' : deCambios ? 'cambios' : 'todo'}
              bloqueado={errores > 0 || diferido !== contenido}
              ensayar={alEnsayar}
              detener={detener}
            />
          )}
          <button
            type="button"
            className="boton boton-suave"
            disabled={bloqueado}
            onClick={async () => {
              try {
                await copiar(alReves ? visto : generar(contenido).script, codigo.current);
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
            className="boton boton-suave"
            disabled={bloqueado}
            onClick={() => {
              const texto = alReves ? visto : generar(contenido).script;
              const que = alReves ? tr('deshacer cambios') : tr('cambios');
              descargar(
                new Blob([texto], { type: tipo }),
                deCambios ? `${nombre} ${que}` : nombre,
                extension,
              );
            }}
          >
            <Download />
            {tr('Descargar .{extension}', { extension })}
          </button>
          <button
            type="button"
            className="boton-icono"
            aria-label={tr('Cerrar')}
            title={tr('Cerrar')}
            onClick={cerrar}
          >
            <X />
          </button>
        </div>
      </header>
      <div className="salida-notas">
        {errores > 0 && (
          <p className="error">
            {errores === 1
              ? tr('Un error haría fallar este script.')
              : tr('{errores} errores harían fallar este script.', { errores })}{' '}
            <button type="button" className="enlace" onClick={verAvisos}>
              {tr('Ver qué corregir')}
            </button>
          </p>
        )}
        {alReves && vuelta && (
          <p className="nota">
            {tr(
              'Deja {origen} como estaba antes de los cambios. Quitar lo nuevo borra lo que ya se haya guardado ahí: por eso esa parte va comentada, al final. No sirve si ya ejecutaste la parte comentada de los cambios.',
              { origen: foto.origen },
            )}
          </p>
        )}
        {deCambios && !alReves && (
          <p className="nota">
            {tr(
              'Lleva {origen}, leída el {fecha}, a como está el diagrama. Esquemia no lo ejecuta: revísalo y ejecútalo tú.',
              { origen: foto.origen, fecha: momento(foto.fecha) },
            )}
          </p>
        )}
        {avisosDeVisto.length > 0 && (
          <details>
            <summary>
              {avisosDeVisto.length === 1
                ? tr('Una cosa que revisar antes de ejecutarlo')
                : tr('{n} cosas que revisar antes de ejecutarlo', { n: avisosDeVisto.length })}
            </summary>
            <ul className="advertencias">
              {avisosDeVisto.map((a) => (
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
      </div>
      {script ? (
        <div className="salida-cuerpo">
          {visto || !alReves ? (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado.
            <pre tabIndex={0}>
              {mala > 0 && <LineaMala ref={marca} linea={mala} />}
              <code ref={codigo}>{pintado}</code>
            </pre>
          ) : (
            <p className="nota salida-vacia">
              {estado.tipo === 'corriendo'
                ? tr('Al terminar el ensayo, aquí sale el script para deshacerlos.')
                : ensayado
                  ? tr('No hay nada que deshacer.')
                  : tr(
                      'El script para deshacer los cambios sale del ensayo, ya probado. Toca «Ensayar».',
                    )}
            </p>
          )}
          <Ensayo
            motor={motor}
            estado={estado}
            vigente={vigente}
            antes={lineasAntes}
            irA={irAMala}
            {...(!deCambios && { contenido: diferido, revisa, version, abrir: abrirObjeto })}
          />
        </div>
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
    </section>
  );
}
