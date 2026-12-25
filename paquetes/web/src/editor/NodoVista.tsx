import { type Columna, type Marca, type Resumen, tr } from '@esquemia/nucleo';
import type { Node, NodeProps } from '@xyflow/react';
import { Eye } from 'lucide-react';
import { memo } from 'react';

/** Las columnas son nulas si la vista está escrita a mano. */
export type NodoVistaTipo = Node<
  { nombre: string; columnas: Columna[] | null; marca: Marca | undefined },
  'vista'
>;

export const textoResumen = (r: Resumen) =>
  ({
    contar: tr('Contar'),
    sumar: tr('Sumar'),
    promedio: tr('Promedio'),
    minimo: tr('Mínimo'),
    maximo: tr('Máximo'),
  })[r];

const mismas = (a: Columna[] | null, b: Columna[] | null) =>
  a === b ||
  (a?.length === b?.length &&
    !!a?.every((x, i) => {
      const y = b?.[i];
      return x.nombre === y?.nombre && x.resumen === y.resumen && x.tabla.nombre === y.tabla.nombre;
    }));

export const NodoVista = memo(
  ({ data: { nombre, columnas, marca }, selected }: NodeProps<NodoVistaTipo>) => (
    <div
      className="nodo nodo-vista"
      data-color="gris"
      data-marca={marca}
      data-elegida={selected || undefined}
    >
      <div className="nodo-titulo" title={tr('Vista')}>
        <strong>{nombre || tr('Sin nombre')}</strong>
        <Eye aria-hidden="true" />
      </div>
      <ul>
        {columnas?.map((x) => (
          <li key={x.id}>
            <span className="nodo-campo">{x.nombre}</span>
            <span className="nodo-tipo" title={`${x.tabla.nombre}.${x.campo.nombre}`}>
              {x.resumen ? textoResumen(x.resumen) : x.tabla.nombre}
            </span>
          </li>
        ))}
        {!columnas?.length && (
          <li>
            <span className="nodo-tipo">{columnas ? tr('Sin campos') : tr('Escrita a mano')}</span>
          </li>
        )}
      </ul>
    </div>
  ),
  (a, b) =>
    a.selected === b.selected &&
    a.data.nombre === b.data.nombre &&
    a.data.marca === b.data.marca &&
    mismas(a.data.columnas, b.data.columnas),
);
