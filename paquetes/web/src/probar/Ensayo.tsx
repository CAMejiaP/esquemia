import {
  esPorDatos,
  explicarEnsayo,
  type Motor,
  nombreMotor,
  PASOS_ENSAYO,
  type PasoEnsayo,
  type ResultadoEnsayo,
  tr,
} from '@esquemia/nucleo';
import { Circle, CircleAlert, CircleCheck, FlaskConical, Lightbulb, Square } from 'lucide-react';
import type { CSSProperties, Ref } from 'react';
import { SinMotor } from './SinMotor.tsx';
import type { EstadoEnsayo } from './useEnsayo.ts';

/** Al ensayar con filas inventadas, algo salió bien si llegó al final. */
export const salioBien = (r: ResultadoEnsayo) =>
  (!r.fallo || r.fallo.paso === 'deshacer') && !r.distintas.length;

interface PropsBoton {
  estado: EstadoEnsayo;
  principal?: boolean;
  bloqueado?: boolean;
  ensayar: () => void;
  detener: () => void;
}

export function BotonEnsayar({ estado, principal, bloqueado, ensayar, detener }: PropsBoton) {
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
      title={tr('Lo ejecuta en una base que se borra al terminar, y lo deshace')}
      onClick={ensayar}
    >
      <FlaskConical />
      {estado.tipo === 'listo' ? tr('Ensayar otra vez') : tr('Ensayar')}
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
});

function detalleDe(r: ResultadoEnsayo, paso: PasoEnsayo): string {
  switch (paso) {
    case 'copiar':
      return tr('Tablas: {tablas}. Filas inventadas: {filas}', {
        tablas: r.tablas,
        filas: r.filas,
      });
    case 'cambiar':
      return r.sentencias === 1 ? tr('1 sentencia') : tr('{n} sentencias', { n: r.sentencias });
    case 'comparar':
      return r.distintas.length
        ? tr('No quedó igual: {nombres}', { nombres: nombres(r.distintas) })
        : tr('Quedó igual');
    case 'deshacer':
      return r.sinVolver.length
        ? tr('No volvió a quedar igual: {nombres}', { nombres: nombres(r.sinVolver) })
        : tr('Quedó como estaba antes');
  }
}

function Pasos({ resultado: r }: { resultado?: ResultadoEnsayo }) {
  const titulos = TITULOS();
  const hasta = r?.fallo ? PASOS_ENSAYO.indexOf(r.fallo.paso) : r ? PASOS_ENSAYO.length : 0;
  return (
    <ol className="ensayo-pasos">
      {PASOS_ENSAYO.map((paso, i) => {
        const mal =
          !!r &&
          (r.fallo?.paso === paso ||
            (i < hasta && paso === 'comparar' && r.distintas.length > 0) ||
            (i < hasta && paso === 'deshacer' && r.sinVolver.length > 0));
        const hecho = i < hasta && !mal;
        const Icono = mal ? CircleAlert : hecho ? CircleCheck : Circle;
        const detalle = !r
          ? ''
          : r.fallo?.paso === paso
            ? r.fallo.linea && paso === 'cambiar'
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
}

/** Marca, dentro de un `<pre>`, la línea donde se detuvo. */
export const LineaMala = ({ linea, ref }: { linea: number; ref: Ref<HTMLSpanElement> }) => (
  <span ref={ref} className="linea-mala" style={{ '--linea': linea } as CSSProperties} />
);

/** Cómo salió un ensayo, al lado del script. */
export function Ensayo({ motor, estado, vigente, antes = 0, irA }: Props) {
  if (estado.tipo === 'quieto') return null;
  return (
    <section className="ensayo" aria-label={tr('Ensayo')} aria-live="polite">
      {estado.tipo === 'corriendo' && (
        <>
          <h3>{tr('Ensayando…')}</h3>
          <Pasos />
        </>
      )}
      {estado.tipo === 'sin motor' && <SinMotor motor={motor} />}
      {estado.tipo === 'error' && (
        <p className="probar-fallo" role="alert">
          <CircleAlert />
          <span>{estado.mensaje}</span>
        </p>
      )}
      {estado.tipo === 'listo' &&
        (vigente ? (
          <Resultado
            motor={motor}
            resultado={estado.resultado}
            script={estado.script}
            antes={antes}
            irA={irA}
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
  if (r.distintas.length) return tr('Funciona, pero no deja todo como en el diagrama');
  if (r.fallo || r.sinVolver.length) return tr('Funciona, pero no se puede deshacer del todo');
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
}: {
  motor: Motor;
  resultado: ResultadoEnsayo;
  script: string;
  antes: number;
  irA?: (() => void) | undefined;
}) {
  const { fallo } = resultado;
  const linea = fallo?.paso === 'cambiar' && fallo.linea ? fallo.linea + antes : undefined;
  const r = linea && fallo ? { ...resultado, fallo: { ...fallo, linea } } : resultado;
  const bien = salioBien(r) && !r.fallo && !r.sinVolver.length;
  const Icono = bien ? CircleCheck : CircleAlert;
  const nombre = nombreMotor(motor);
  const que = fallo && explicarEnsayo(fallo.mensaje);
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
            {linea && irA && (
              <div className="acciones">
                <button type="button" className="enlace" onClick={irA}>
                  {tr('Ir a la línea')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <Pasos resultado={r} />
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
        {tr(
          'Se probó en una base de {motor} que ya se borró, nunca en la tuya. Con filas inventadas no se ve cuánto tardará, ni si algún dato tuyo no cabe.',
          { motor: nombre },
        )}
      </p>
    </>
  );
}
