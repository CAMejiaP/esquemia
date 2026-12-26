import {
  type cambiosMenores,
  type Diferencia,
  type Frase,
  type ResumenPropuesta,
  tr,
} from '@esquemia/nucleo';

const TEXTOS: Record<ResumenPropuesta['estado'], Frase> = {
  borrador: 'Solo tú la ves',
  revision: 'En revisión',
  cambios: 'Por corregir',
  aprobada: 'Aprobada',
  cerrada: 'Cerrada',
};

export const tituloPropuesta = (p: Pick<ResumenPropuesta, 'titulo'>) =>
  p.titulo || tr('Propuesta sin título');

/** En qué va una propuesta, y si lo aprobado ya llegó a la base real. */
export function Estado({
  estado,
  enBase = null,
}: Pick<ResumenPropuesta, 'estado'> & { enBase?: boolean | null }) {
  return (
    <span className="insignia estado-propuesta" data-estado={enBase === false ? 'falta' : estado}>
      {enBase === true
        ? tr('Ya está en la base')
        : enBase === false
          ? tr('Falta ejecutar el script')
          : tr(TEXTOS[estado])}
    </span>
  );
}

/** Lo que también cambia y no sale en la lista, o nada. */
export function tambienCambia({ en, opciones }: ReturnType<typeof cambiosMenores>) {
  const partes = [
    ...(en.length
      ? [tr('También cambia el orden o los comentarios en {tablas}.', { tablas: en.join(', ') })]
      : []),
    ...(opciones ? [tr('También cambian las opciones de la base.')] : []),
  ];
  return partes.join(' ');
}

/** «6 cambios: 4 nuevos, 1 distinto y 1 que se quita». */
export function resumirCambios(cambios: Diferencia[]) {
  const n = (estado: Diferencia['estado']) => cambios.filter((d) => d.estado === estado).length;
  const partes = [
    [n('diagrama'), tr('nuevos'), tr('nuevo')] as const,
    [n('distinta'), tr('distintos'), tr('distinto')] as const,
    [n('base'), tr('que se quitan'), tr('que se quita')] as const,
  ].flatMap(([n, varios, uno]) => (n ? [`${n} ${n === 1 ? uno : varios}`] : []));
  const total = cambios.length === 1 ? tr('1 cambio') : tr('{n} cambios', { n: cambios.length });
  return `${total}: ${partes.join(', ')}.`;
}
