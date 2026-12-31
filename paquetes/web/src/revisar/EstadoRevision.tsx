import { type Motor, tr } from '@esquemia/nucleo';
import { LoaderCircle } from 'lucide-react';
import type { EstadoRevision as Estado } from './useRevisar.ts';

/** Quién lo leyó: con esto la persona sabe cuánto fiarse. */
const quien = (motor: Motor) =>
  motor === 'sqlserver'
    ? tr('Se leyó con el analizador que publica Microsoft.')
    : motor === 'oracle'
      ? tr('Se leyó con una gramática abierta de PL/SQL.')
      : tr('Se comparó con la lista de operadores que publica MongoDB.');

interface Props {
  motor: Motor;
  estado: Estado;
  /** Los que la persona dijo que no son un error no cuentan. */
  quedan: number;
  descartados: number;
  recuperar: () => void;
  /** El panel que dice qué falta comprobar. No está si solo se mira. */
  verPendiente?: (() => void) | undefined;
}

/** Qué se comprobó sin ejecutar, y que eso no es haberlo ejecutado. */
export function EstadoRevision({
  motor,
  estado,
  quedan,
  descartados,
  recuperar,
  verPendiente,
}: Props) {
  if (estado.tipo === 'no') return null;
  return (
    <div className="objeto-revision" role="status">
      {estado.tipo === 'cargando' && (
        <span data-como="espera">
          <LoaderCircle />
          {tr('Revisando el código…')}
        </span>
      )}
      {estado.tipo === 'error' && (
        <span data-como="mal">
          {tr('No se pudo cargar el analizador.')}{' '}
          <button type="button" className="enlace" onClick={estado.reintentar}>
            {tr('Intentar otra vez')}
          </button>
        </span>
      )}
      {estado.tipo === 'listo' && <Partes motor={motor} estado={estado} quedan={quedan} />}
      {descartados > 0 && (
        <button type="button" className="enlace" onClick={recuperar}>
          {tr('Volver a mostrar los que quitaste ({n})', { n: descartados })}
        </button>
      )}
      <span className="al-final" title={quien(motor)}>
        {verPendiente ? (
          <button type="button" className="enlace" onClick={verPendiente}>
            {tr('Revisado sin ejecutar: qué falta comprobar')}
          </button>
        ) : (
          tr('Revisado sin ejecutar')
        )}
      </span>
    </div>
  );
}

function Partes({
  motor,
  estado: { revision: r },
  quedan,
}: {
  motor: Motor;
  estado: Extract<Estado, { tipo: 'listo' }>;
  quedan: number;
}) {
  const sinSintaxis = r.sintaxis === 'mal' && quedan > 0;
  const nombres = motor === 'mongodb' ? tr('Pasos y operadores') : tr('Nombres y tipos');
  return (
    <>
      <span data-como={sinSintaxis ? 'mal' : r.sintaxis === 'pendiente' ? 'espera' : 'bien'}>
        {tr('Sintaxis')}:{' '}
        {sinSintaxis
          ? tr('por corregir')
          : r.sintaxis === 'pendiente'
            ? tr('sin revisar')
            : tr('bien')}
      </span>
      <span data-como={r.nombres === 'pendiente' ? 'espera' : quedan ? 'mal' : 'bien'}>
        {nombres}:{' '}
        {r.nombres === 'pendiente'
          ? r.sintaxis === 'mal'
            ? tr('al corregir la sintaxis')
            : tr('sin revisar')
          : quedan
            ? tr('{n} por corregir', { n: quedan })
            : tr('bien')}
      </span>
    </>
  );
}
