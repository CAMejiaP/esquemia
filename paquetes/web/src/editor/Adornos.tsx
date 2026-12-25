import { type Area, cambiarAdorno, type Nota, tr } from '@esquemia/nucleo';
import { type Node, type NodeProps, NodeResizer } from '@xyflow/react';
import { memo } from 'react';
import { useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';

export type NodoAreaTipo = Node<{ area: Area }, 'area'>;
export type NodoNotaTipo = Node<{ nota: Nota }, 'nota'>;

function Bordes({ id, visible, minimo }: { id: string; visible: boolean; minimo: number }) {
  const { aplicar, terminarFusion, soloVer } = useEditor();
  return (
    <NodeResizer
      isVisible={visible && !soloVer}
      minWidth={minimo}
      minHeight={minimo / 2}
      color="var(--acento)"
      // Todo el arrastre cuenta como un solo cambio al deshacer.
      onResize={(_, { x, y, width, height }) =>
        aplicar(
          (c) =>
            cambiarAdorno(c, id, {
              x: Math.round(x),
              y: Math.round(y),
              ancho: Math.round(width),
              alto: Math.round(height),
            }),
          `${id}:medidas`,
        )
      }
      onResizeEnd={terminarFusion}
    />
  );
}

export const NodoArea = memo(({ id, data: { area }, selected }: NodeProps<NodoAreaTipo>) => (
  <div className="area" data-color={area.color} data-elegida={selected || undefined}>
    <Bordes id={id} visible={selected} minimo={160} />
    <strong className="area-nombre">{area.nombre || tr('Sin nombre')}</strong>
  </div>
));

export const NodoNota = memo(({ id, data: { nota }, selected }: NodeProps<NodoNotaTipo>) => {
  const { nueva, seleccionar } = useEditor();
  return (
    <div className="nota-lienzo" data-color={nota.color} data-elegida={selected || undefined}>
      <Bordes id={id} visible={selected} minimo={100} />
      {selected && nueva === id ? (
        <div className="nodrag nopan nowheel nota-texto">
          <Texto
            etiqueta={tr('Nota')}
            compacto
            varias
            enfocar
            valor={nota.texto}
            clave={`${id}:texto`}
            maximo={5000}
            cambio={(texto) => (c) => cambiarAdorno(c, id, { texto })}
            // Elegir otra vez lo mismo termina la escritura.
            alSalir={() => seleccionar((s) => s)}
          />
        </div>
      ) : (
        <p>{nota.texto || <em>{tr('Nota vacía')}</em>}</p>
      )}
    </div>
  );
});
