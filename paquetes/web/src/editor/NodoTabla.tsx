import { antepasados, type Campo, campoPostgres, type Tabla } from '@esquemia/nucleo';
import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { KeyRound, Link2, Spline } from 'lucide-react';
import { memo } from 'react';

export const CONECTOR_TABLA = 'tabla';

export type NodoTablaTipo = Node<{ tabla: Tabla; foraneas: Map<string, string> }, 'tabla'>;

/** Cuánto entra un campo por estar dentro de otros objetos. Hay un tope para que el nombre quepa. */
export const sangria = (t: Tabla, c: Campo) =>
  c.mongo?.padre ? Math.min(antepasados(t.campos, c).length, 5) * 12 : 0;

export function textoTipo(c: Campo): string {
  if (c.mongo) return c.mongo.lista ? `[${c.tipo}]` : c.tipo;
  const parametros = c.valores.length ? c.valores.filter(Boolean).join(', ') : c.parametros;
  return `${c.tipo}${parametros ? `(${parametros})` : ''}${c.sinSigno ? ' UNSIGNED' : ''}${campoPostgres(c).lista ? '[]' : ''}`;
}

export const NodoTabla = memo(
  ({ data: { tabla, foraneas }, selected }: NodeProps<NodoTablaTipo>) => (
    <div className="nodo" data-color={tabla.color} data-elegida={selected || undefined}>
      <div className="nodo-titulo">
        <strong>{tabla.nombre || 'Sin nombre'}</strong>
        <Handle
          id={CONECTOR_TABLA}
          type="source"
          position={Position.Right}
          className="conector-tabla"
          title={
            tabla.campos.some((c) => c.mongo)
              ? 'Arrastra hasta otra para guardar su _id aquí'
              : 'Arrastra hasta otra para relacionarlas'
          }
        >
          <Spline />
        </Handle>
      </div>
      <ul>
        {tabla.campos.map((c) => (
          <li key={c.id} data-campo={c.id}>
            <Handle id={`${c.id}:izq`} type="source" position={Position.Left} />
            <span className="nodo-clave">
              {c.pk && (
                <abbr
                  title={c.mongo ? 'Identifica cada documento' : 'Clave primaria'}
                  data-clave="pk"
                >
                  <KeyRound aria-label={c.mongo ? 'Identificador' : 'Clave primaria'} />
                </abbr>
              )}
              {foraneas.has(c.id) && (
                <abbr
                  title={`${c.mongo ? 'Referencia' : 'Clave foránea'} a ${foraneas.get(c.id)}`}
                  data-clave="fk"
                >
                  <Link2 aria-label={c.mongo ? 'Referencia' : 'Clave foránea'} />
                </abbr>
              )}
            </span>
            <span className="nodo-campo" style={{ paddingLeft: sangria(tabla, c) }}>
              {c.nombre || 'sin nombre'}
            </span>
            <span className="nodo-tipo" title={textoTipo(c)}>
              {textoTipo(c)}
            </span>
            {c.nulo && (
              <abbr
                className="nodo-nulo"
                title={c.mongo ? 'Puede faltar' : 'Acepta NULL: puede quedar vacío'}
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
    a.data.tabla.campos.every((c) => a.data.foraneas.get(c.id) === b.data.foraneas.get(c.id)),
);
