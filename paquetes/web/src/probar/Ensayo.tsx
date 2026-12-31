import {
  type ContenidoDiagrama,
  esPorDatos,
  explicarEnsayo,
  explicarFallo,
  type Motor,
  nombreMotor,
  PASOS_COMPLETO,
  PASOS_ENSAYO,
  type PasoEnsayo,
  type ResultadoEnsayo,
  tr,
} from '@esquemia/nucleo';
import {
  Circle,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  Lightbulb,
  ScanSearch,
  Square,
} from 'lucide-react';
import type { CSSProperties, Ref } from 'react';
import type { RevisionTodo } from '../revisar/todo.ts';
import { SinMotor } from './SinMotor.tsx';
import type { EstadoEnsayo } from './useEnsayo.ts';

/** Al ensayar con filas inventadas, algo salió bien si llegó al final. */
export const salioBien = (r: ResultadoEnsayo) =>
  (!r.fallo || r.fallo.paso === 'deshacer') && !r.distintas.length && !r.completo?.alUsar.length;

interface PropsBoton {
  estado: EstadoEnsayo;
  principal?: boolean;
  bloqueado?: boolean;
  /** Qué hace con el script. */
  hace?: 'cambios' | 'todo' | 'revisar';
  ensayar: () => void;
  detener: () => void;
}

export function BotonEnsayar({
  estado,
  principal,
  bloqueado,
  hace = 'cambios',
  ensayar,
  detener,
}: PropsBoton) {
  if (estado.tipo === 'corriendo') {
    return (
      <button type="button" className="boton" onClick={detener}>
        <Square />
        {tr('Detener')}
      </button>
    );
  }
  return (
    <button
      type="button"
      className={principal ? 'boton boton-principal' : 'boton'}
      disabled={bloqueado}
      title={
        hace === 'cambios'
          ? tr('Lo ejecuta en una base que se borra al terminar, y lo deshace')
          : hace === 'todo'
            ? tr('Lo ejecuta entero en una base vacía que se borra al terminar')
            : tr('Lee todo el código y busca errores, sin ejecutarlo')
      }
      onClick={ensayar}
    >
      {hace === 'revisar' ? <ScanSearch /> : <FlaskConical />}
      {hace === 'revisar'
        ? tr('Revisar')
        : estado.tipo === 'listo'
          ? tr('Ensayar otra vez')
          : tr('Ensayar')}
    </button>
  );
}

const nombres = (lista: string[]) =>
  lista.length > 6 ? `${lista.slice(0, 6).join(', ')} (+${lista.length - 6})` : lista.join(', ');

const TITULOS = () => ({
  copiar: tr('Copiar tu estructura'),
  cambiar: tr('Ejecutar los cambios'),
  comparar: tr('Comparar con el diagrama'),
  deshacer: tr('Deshacer los cambios'),
  crear: tr('Ejecutar el script'),
  usar: tr('Usar cada objeto una vez'),
});

function detalleDe(r: ResultadoEnsayo, paso: PasoEnsayo): string {
  switch (paso) {
    case 'copiar':
      return tr('Tablas: {tablas}. Filas inventadas: {filas}', {
        tablas: r.tablas,
        filas: r.filas,
      });
    case 'cambiar':
    case 'crear':
      return r.sentencias === 1 ? tr('1 sentencia') : tr('{n} sentencias', { n: r.sentencias });
    case 'comparar':
      return r.distintas.length
        ? tr('No quedó igual: {nombres}', { nombres: nombres(r.distintas) })
        : tr('Quedó igual');
    case 'deshacer':
      return r.sinVolver.length
        ? tr('No volvió a quedar igual: {nombres}', { nombres: nombres(r.sinVolver) })
        : tr('Quedó como estaba antes');
    case 'usar': {
      const { usados = 0, alUsar = [] } = r.completo ?? {};
      if (!usados) return tr('No hay vistas, funciones, procedimientos ni triggers');
      return alUsar.length
        ? tr('Fallaron: {nombres}', { nombres: nombres(alUsar.map((x) => x.nombre)) })
        : tr('{n} bien, con {filas} filas inventadas', { n: usados, filas: r.filas });
    }
  }
}

function Pasos({ resultado: r, completo }: { resultado?: ResultadoEnsayo; completo: boolean }) {
  const titulos = TITULOS();
  const pasos: readonly PasoEnsayo[] = completo ? PASOS_COMPLETO : PASOS_ENSAYO;
  const hasta = r?.fallo ? pasos.indexOf(r.fallo.paso) : r ? pasos.length : 0;
  return (
    <ol className="ensayo-pasos">
      {pasos.map((paso, i) => {
        const mal =
          !!r &&
          (r.fallo?.paso === paso ||
            (i < hasta && paso === 'comparar' && r.distintas.length > 0) ||
            (i < hasta && paso === 'usar' && !!r.completo?.alUsar.length) ||
            (i < hasta && paso === 'deshacer' && r.sinVolver.length > 0));
        const hecho = i < hasta && !mal;
        const Icono = mal ? CircleAlert : hecho ? CircleCheck : Circle;
        const detalle = !r
          ? ''
          : r.fallo?.paso === paso
            ? r.fallo.linea && (paso === 'cambiar' || paso === 'crear')
              ? tr('Se detuvo en la línea {n}', { n: r.fallo.linea })
              : tr('No se pudo')
            : i < hasta
              ? detalleDe(r, paso)
              : tr('No llegó a hacerse');
        return (
          <li key={paso} className={mal ? 'mal' : hecho ? 'bien' : 'falta'}>
            <Icono />
            <span>
              {titulos[paso]} {detalle && <small>{detalle}</small>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

interface Props {
  motor: Motor;
  estado: EstadoEnsayo;
  /** El script que se ensayó sigue siendo el de ahora. */
  vigente: boolean;
  /** Líneas que van antes de las del ensayo en lo que se ve. */
  antes?: number;
  irA?: () => void;
  /** Con qué se ensayó, si es el script que crea todo. */
  contenido?: ContenidoDiagrama;
  /** Se lee sin ejecutarlo. */
  revisa?: boolean;
  /** El motor en el que se ejecuta, con su versión. */
  version?: string;
  /** Abre un objeto para corregirlo. */
  abrir?: (id: string, linea?: number) => void;
}

/** Marca, dentro de un `<pre>`, la línea donde se detuvo. */
export const LineaMala = ({ linea, ref }: { linea: number; ref: Ref<HTMLSpanElement> }) => (
  <span ref={ref} className="linea-mala" style={{ '--linea': linea } as CSSProperties} />
);

/** Cómo salió un ensayo, al lado del script. */
export function Ensayo({
  motor,
  estado,
  vigente,
  antes = 0,
  irA,
  contenido,
  revisa,
  version,
  abrir,
}: Props) {
  if (estado.tipo === 'quieto') return null;
  return (
    <section className="ensayo" aria-label={tr('Ensayo')} aria-live="polite">
      {estado.tipo === 'corriendo' && (
        <>
          <h3>{revisa ? tr('Revisando el código…') : tr('Ensayando…')}</h3>
          {!revisa && <Pasos completo={!!contenido} />}
        </>
      )}
      {estado.tipo === 'sin motor' && <SinMotor motor={motor} />}
      {estado.tipo === 'error' && (
        <p className="probar-fallo" role="alert">
          <CircleAlert />
          <span>{estado.mensaje}</span>
        </p>
      )}
      {estado.tipo === 'revisado' &&
        (vigente ? (
          <Revisado motor={motor} revision={estado.revision} antes={antes} abrir={abrir} />
        ) : (
          <p className="nota">{tr('El script cambió desde que se revisó. Revísalo otra vez.')}</p>
        ))}
      {estado.tipo === 'listo' &&
        (vigente ? (
          <Resultado
            motor={motor}
            resultado={estado.resultado}
            script={estado.script}
            antes={antes}
            irA={irA}
            contenido={contenido}
            version={version}
            abrir={abrir}
          />
        ) : (
          <p className="nota">{tr('El script cambió desde que se ensayó. Ensáyalo otra vez.')}</p>
        ))}
    </section>
  );
}

function tituloDe(r: ResultadoEnsayo) {
  if (r.fallo?.paso === 'copiar') return tr('No se pudo ensayar');
  if (r.fallo && r.fallo.paso !== 'deshacer') return tr('El script falla');
  if (r.completo?.alUsar.length) return tr('El script se crea, pero algo falla al usarlo');
  if (r.distintas.length) return tr('Funciona, pero no deja todo como en el diagrama');
  if (r.fallo || r.sinVolver.length) return tr('Funciona, pero no se puede deshacer del todo');
  if (r.completo) return tr('El script funciona');
  return tr('Funciona, y se puede deshacer');
}

/** Si algo de antes de esa línea ya quedó guardado: lo que va en una transacción se deshace entero. */
const yaGuardo = (motor: Motor, script: string, linea: number) =>
  !TODO_O_NADA.includes(motor) ||
  script
    .split('\n')
    .slice(0, linea - 1)
    .some((x) => /^COMMIT;?$/.test(x));

/** Con estos, un script que falla a medias no deja nada hecho. */
const TODO_O_NADA: Motor[] = ['postgresql', 'sqlite', 'sqlserver'];

function Resultado({
  motor,
  resultado,
  script,
  antes,
  irA,
  contenido,
  version,
  abrir,
}: {
  motor: Motor;
  resultado: ResultadoEnsayo;
  script: string;
  antes: number;
  irA?: (() => void) | undefined;
  contenido?: ContenidoDiagrama | undefined;
  version?: string | undefined;
  abrir?: Props['abrir'] | undefined;
}) {
  const { fallo } = resultado;
  const enScript = fallo?.paso === 'cambiar' || fallo?.paso === 'crear';
  const linea = enScript && fallo?.linea ? fallo.linea + antes : undefined;
  const r = linea && fallo ? { ...resultado, fallo: { ...fallo, linea } } : resultado;
  const bien = salioBien(r) && !r.fallo && !r.sinVolver.length;
  const Icono = bien ? CircleCheck : CircleAlert;
  const nombre = nombreMotor(motor);
  /** Con un objeto, el error se explica como en «Probar». */
  const explicar = (mensaje: string, objeto?: string) => {
    const o = contenido?.objetos?.find((x) => x.id === objeto);
    const dicho = contenido && o && explicarFallo(motor, contenido, o, { fase: 'objeto', mensaje });
    return dicho || null;
  };
  const suyo = fallo && explicar(fallo.mensaje, fallo.objeto);
  const que = suyo?.que ?? (fallo && explicarEnsayo(fallo.mensaje));
  return (
    <>
      <h3 className={bien ? 'bien' : salioBien(r) ? 'regular' : 'mal'}>
        <Icono />
        {tituloDe(r)}
      </h3>
      {fallo && (
        <div className="probar-fallo" role="alert">
          <div>
            {que && <strong>{que}</strong>}
            {suyo?.como && <p>{suyo.como}</p>}
            {que && fallo.paso === 'cambiar' && esPorDatos(fallo.mensaje) && (
              <p>
                {tr(
                  'Pasó con una fila inventada. Si en tu base hay filas así, fallará igual: revísalas antes, o cambia el diagrama.',
                )}
              </p>
            )}
            <p className="probar-original">
              <span>{tr('{motor} dijo:', { motor: nombre })} </span>
              <code>{fallo.mensaje}</code>
            </p>
            <div className="acciones">
              {linea && irA && (
                <button type="button" className="enlace" onClick={irA}>
                  {tr('Ir a la línea')}
                </button>
              )}
              {fallo.objeto && <Abrir objeto={fallo.objeto} contenido={contenido} abrir={abrir} />}
            </div>
          </div>
        </div>
      )}
      {r.completo?.alUsar.map((x) => {
        const dicho = explicar(x.mensaje, x.objeto);
        const queEs = dicho?.que ?? explicarEnsayo(x.mensaje);
        return (
          <div key={x.objeto} className="probar-fallo" role="alert">
            <div>
              <strong>
                <code>{x.nombre}</code>
                {queEs && `: ${queEs}`}
              </strong>
              {esPorDatos(x.mensaje) && (
                <p>
                  {tr('Puede ser por las filas inventadas: pruébalo con las tuyas en «Probar».')}
                </p>
              )}
              <p className="probar-original">
                <span>{tr('{motor} dijo:', { motor: nombre })} </span>
                <code>{x.mensaje}</code>
              </p>
              <div className="acciones">
                <Abrir objeto={x.objeto} contenido={contenido} abrir={abrir} />
              </div>
            </div>
          </div>
        );
      })}
      <Pasos resultado={r} completo={!!r.completo} />
      {fallo?.paso === 'cambiar' && (
        <p className="nota">
          {!yaGuardo(motor, script, fallo.linea ?? 1)
            ? tr('Al fallar, {motor} deja todo como estaba.', { motor: nombre })
            : tr(
                '{motor} no deshace solo lo que ya se hizo: si falla a la mitad, los pasos de antes quedan hechos.',
                { motor: nombre },
              )}
        </p>
      )}
      {r.quedan.length > 0 && (
        <p className="nota">
          {tr(
            'Sigue pendiente lo que va comentado al final, que borra datos: {nombres}. Esa parte no se ensayó.',
            { nombres: nombres(r.quedan) },
          )}
        </p>
      )}
      {r.avisos.map((x) => (
        <p key={x} className="probar-aviso">
          <Lightbulb />
          <span>{x}</span>
        </p>
      ))}
      <p className="nota">
        {r.completo
          ? tr(
              'Se ejecutó entero en una base vacía de {motor} que ya se borró. Que funcione no dice que haga lo que esperas: mira el resultado de cada objeto en «Probar».',
              { motor: version ?? nombre },
            )
          : tr(
              'Se probó en una base de {motor} que ya se borró, nunca en la tuya. Con filas inventadas no se ve cuánto tardará, ni si algún dato tuyo no cabe.',
              { motor: nombre },
            )}
      </p>
    </>
  );
}

/** Lleva a un objeto, para corregirlo. */
function Abrir({
  objeto,
  contenido,
  linea,
  abrir,
}: {
  objeto: string;
  contenido?: ContenidoDiagrama | undefined;
  linea?: number;
  abrir?: Props['abrir'] | undefined;
}) {
  const o = contenido?.objetos?.find((x) => x.id === objeto);
  if (!o || !abrir) return null;
  return (
    <button type="button" className="enlace" onClick={() => abrir(objeto, linea)}>
      {tr('Abrir {nombre}', { nombre: o.nombre })}
    </button>
  );
}

/** Lo que se encontró en un script sin ejecutarlo, y qué queda por saber. */
function Revisado({
  motor,
  revision: r,
  antes,
  abrir,
}: {
  motor: Motor;
  revision: RevisionTodo;
  antes: number;
  abrir?: Props['abrir'] | undefined;
}) {
  const nombre = nombreMotor(motor);
  const cuantos = r.errores.length + (r.enScript ? 1 : 0);
  const Icono = cuantos ? CircleAlert : CircleCheck;
  return (
    <>
      <h3 className={cuantos ? 'mal' : 'bien'}>
        <Icono />
        {cuantos
          ? cuantos === 1
            ? tr('Hay un error por corregir')
            : tr('Hay {n} errores por corregir', { n: cuantos })
          : tr('No se encontraron errores')}
      </h3>
      <p className="ensayo-sin-ejecutar">
        <strong>{tr('Revisado, no ejecutado.')}</strong>{' '}
        {tr('{motor} no corre aquí: se leyó el código, pero no se creó ninguna base.', {
          motor: nombre,
        })}
      </p>
      {r.errores.map(({ objeto, nombre, error }) => (
        <div key={`${objeto}:${error.linea}:${error.que}`} className="probar-fallo" role="alert">
          <div>
            <strong>{error.que}</strong>
            <p>{error.como}</p>
            {abrir && (
              <div className="acciones">
                <button type="button" className="enlace" onClick={() => abrir(objeto, error.linea)}>
                  {tr('{nombre}, línea {n}', { nombre, n: error.linea })}
                </button>
              </div>
            )}
          </div>
        </div>
      ))}
      {r.enScript && (
        <div className="probar-fallo" role="alert">
          <div>
            <strong>
              {tr('Hay algo que no se entiende en la línea {n} del script', {
                n: r.enScript.linea + antes,
              })}
            </strong>
            <p className="probar-original">
              <code>{r.enScript.mensaje}</code>
            </p>
          </div>
        </div>
      )}
      {r.fuera.length > 0 && (
        <p className="probar-aviso">
          <Lightbulb />
          <span>
            {tr('Tu código usa esto, que no está en el diagrama: {nombres}.', {
              nombres: nombres(r.fuera),
            })}
          </span>
        </p>
      )}
      <h4>{tr('Lo que solo se sabe al ejecutar')}</h4>
      <p className="nota">
        {tr('Antes de usarlo, ejecútalo en un {motor} de prueba. Ahí se ve:', { motor: nombre })}
      </p>
      <ul className="nota">
        {(r.pendiente.length
          ? r.pendiente
          : [tr('Si tu versión de {motor} acepta todo lo que lleva.', { motor: nombre })]
        ).map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <SinMotor motor={motor} />
    </>
  );
}
