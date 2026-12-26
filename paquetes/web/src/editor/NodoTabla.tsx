import {
  antepasados,
  type Campo,
  type ContenidoDiagrama,
  campoPostgres,
  esHeredado,
  nombreConParametros,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { Spline } from 'lucide-react';
import { memo } from 'react';
import type { Marcas } from './contexto.ts';

export const CONECTOR_TABLA = 'tabla';

export type NodoTablaTipo = Node<
  {
    tabla: Tabla;
    foraneas: Map<string, string>;
    marcas: Marcas | undefined;
    /** Cómo se llama cada tipo propio. */
    nombres: ReadonlyMap<string, string>;
    /** El tipo propio que se está viendo: se marcan los campos que lo usan. */
    tipoAbierto: string | null;
  },
  'tabla'
>;

/** Cuánto entra un campo por estar dentro de otros objetos. Hay un tope para que el nombre quepa. */
export const sangria = (t: Tabla, c: Campo) =>
  c.mongo?.padre ? Math.min(antepasados(t.campos, c).length, 5) * 12 : 0;

export function textoTipo(c: Campo, nombres?: ReadonlyMap<string, string>): string {
  if (c.mongo) return c.mongo.lista ? `[${c.tipo}]` : c.tipo;
  const propio = nombres?.get(c.postgres?.propio ?? '');
  if (propio !== undefined) return `${propio}${campoPostgres(c).lista ? '[]' : ''}`;
  const parametros = c.valores.length ? c.valores.filter(Boolean).join(', ') : c.parametros;
  return `${c.tipo}${parametros ? `(${parametros})` : ''}${c.sinSigno ? ' UNSIGNED' : ''}${campoPostgres(c).lista ? '[]' : ''}`;
}

export const NodoTabla = memo(
  ({
    data: { tabla, foraneas, marcas, nombres, tipoAbierto },
    selected,
  }: NodeProps<NodoTablaTipo>) => (
    <div
      className="nodo"
      data-color={tabla.color}
      data-marca={marcas?.get(`tabla:${tabla.id}`)?.marca}
      data-elegida={selected || undefined}
    >
      <div className="nodo-titulo">
        <strong>{tabla.nombre || tr('Sin nombre')}</strong>
        <Handle
          id={CONECTOR_TABLA}
          type="source"
          position={Position.Right}
          className="conector-tabla"
          title={
            tabla.campos.some((c) => c.mongo)
              ? tr('Arrastra hasta otra para guardar su _id aquí')
              : tr('Arrastra hasta otra para relacionarlas')
          }
        >
          <Spline />
        </Handle>
      </div>
      <ul>
        {tabla.campos.map((c) => (
          <li
            key={c.id}
            data-campo={c.id}
            data-marca={marcas?.get(`campo:${c.id}`)?.marca}
            data-heredado={esHeredado(c) || undefined}
            data-usa={(tipoAbierto && c.postgres?.propio === tipoAbierto) || undefined}
          >
            <Handle id={`${c.id}:izq`} type="source" position={Position.Left} />
            <span className="nodo-clave">
              {c.pk && (
                <abbr
                  title={c.mongo ? tr('Identifica cada documento') : tr('Clave primaria')}
                  data-clave="pk"
                >
                  {c.mongo ? 'ID' : 'PK'}
                </abbr>
              )}
              {foraneas.has(c.id) && (
                <abbr
                  title={tr('{resto} a {foraneas}', {
                    resto: c.mongo ? tr('Referencia') : tr('Clave foránea'),
                    foraneas: foraneas.get(c.id),
                  })}
                  data-clave="fk"
                >
                  {c.mongo ? 'REF' : 'FK'}
                </abbr>
              )}
            </span>
            <span className="nodo-campo" style={{ paddingLeft: sangria(tabla, c) }}>
              {c.nombre || tr('sin nombre')}
            </span>
            <span className="nodo-tipo" title={textoTipo(c, nombres)}>
              {marcas?.get(`campo:${c.id}`)?.antes && (
                <del>{marcas.get(`campo:${c.id}`)?.antes}</del>
              )}
              {textoTipo(c, nombres)}
            </span>
            {c.nulo && (
              <abbr
                className="nodo-nulo"
                title={c.mongo ? tr('Puede faltar') : tr('Acepta NULL: puede quedar vacío')}
              >
                ?
              </abbr>
            )}
            <Handle id={`${c.id}:der`} type="source" position={Position.Right} />
          </li>
        ))}
      </ul>
    </div>
  ),
  // `foraneas` es del diagrama entero: solo importa lo que dice de esta tabla.
  (a, b) =>
    a.selected === b.selected &&
    a.data.tabla === b.data.tabla &&
    a.data.marcas === b.data.marcas &&
    a.data.nombres === b.data.nombres &&
    a.data.tipoAbierto === b.data.tipoAbierto &&
    a.data.tabla.campos.every((c) => a.data.foraneas.get(c.id) === b.data.foraneas.get(c.id)),
);

/** Los nombres de los tipos propios, por su id. */
export const nombresTipos = (c: ContenidoDiagrama): ReadonlyMap<string, string> =>
  new Map(c.tipos?.map((t) => [t.id, nombreConParametros(t)]));
