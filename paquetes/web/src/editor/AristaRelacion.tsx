import type { Marca, Motor, TipoRelacion } from '@esquemia/nucleo';
import { BaseEdge, type Edge, type EdgeProps, type Position } from '@xyflow/react';
import { burbuja, CORTADA, camino, diseno, etiqueta, flecha, type Punta, salida } from './trazo.ts';

export type AristaTipo = Edge<
  {
    motor: Motor;
    tipo: TipoRelacion;
    unica: boolean;
    obligatoria: boolean;
    resaltada: boolean;
    marca: Marca | undefined;
  },
  'relacion'
>;

function Burbuja(props: { x: number; y: number; lado: Position; texto: string }) {
  const { x, y, ancho, alto } = burbuja(props.x, props.y, props.lado, props.texto);
  return (
    <g className="burbuja" data-muchos={props.texto === 'N' || undefined}>
      <rect x={x - ancho / 2} y={y - alto / 2} width={ancho} height={alto} rx={alto / 2} />
      <text x={x} y={y + 4} textAnchor="middle">
        {props.texto}
      </text>
    </g>
  );
}

export function AristaRelacion(props: EdgeProps<AristaTipo>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props;
  const a: Punta = { x: sourceX, y: sourceY, lado: sourcePosition };
  const b: Punta = { x: targetX, y: targetY, lado: targetPosition };
  const { linea, x, y } = camino(a, b);
  const tipo = data?.tipo ?? 'uno-muchos';
  const motor = data?.motor ?? 'mysql';
  const { color, texto } = diseno(motor, tipo);
  const { ancho, alto } = etiqueta(texto);
  return (
    <g
      className="relacion"
      data-tipo={tipo}
      data-color={color}
      data-elegida={props.selected || undefined}
      data-marca={data?.marca}
      data-resaltada={data?.resaltada || undefined}
    >
      <BaseEdge
        id={props.id}
        path={linea}
        interactionWidth={24}
        style={data?.obligatoria ? undefined : { strokeDasharray: CORTADA }}
      />
      {tipo === 'muchos-muchos' && <path className="relacion-hueco" d={linea} />}
      <g className="relacion-tipo">
        <rect x={x - ancho / 2} y={y - alto / 2} width={ancho} height={alto} rx={5} />
        <text x={x} y={y + 4} textAnchor="middle">
          {texto}
        </text>
      </g>
      {motor === 'mongodb' ? (
        <g className="referencia">
          <circle {...salida(a)} />
          <path d={flecha(b)} />
        </g>
      ) : (
        <>
          <Burbuja {...a} texto={data?.unica ? '1' : 'N'} />
          <Burbuja {...b} texto={data?.obligatoria ? '1' : '0..1'} />
        </>
      )}
    </g>
  );
}
