import type { Marca, Motor, TipoRelacion } from '@esquemia/nucleo';
import { BaseEdge, type Edge, type EdgeProps, Position } from '@xyflow/react';
import {
  CORTADA,
  type Cuantos,
  camino,
  etiqueta,
  flecha,
  type Punta,
  pata,
  salida,
  textoDeTipo,
} from './trazo.ts';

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

/** El conector sobresale la mitad de lo que mide: la línea llega hasta la tabla. */
const SOBRESALE = 5.5;

const enLaTabla = (x: number, y: number, lado: Position): Punta => ({
  x: lado === Position.Left ? x + SOBRESALE : x - SOBRESALE,
  y,
  lado,
});

function Pata({ punta, cuantos }: { punta: Punta; cuantos: Cuantos }) {
  const { rayas, circulo } = pata(punta, cuantos);
  const x = punta.lado === Position.Left ? punta.x - 24 : punta.x;
  return (
    <g className="pata" data-cuantos={cuantos}>
      <rect x={x} y={punta.y - 11} width={24} height={22} />
      <path d={rayas} />
      {circulo && <circle {...circulo} />}
    </g>
  );
}

export function AristaRelacion(props: EdgeProps<AristaTipo>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props;
  const a = enLaTabla(sourceX, sourceY, sourcePosition);
  const b = enLaTabla(targetX, targetY, targetPosition);
  const { linea, x, y } = camino(a, b);
  const tipo = data?.tipo ?? 'uno-muchos';
  const motor = data?.motor ?? 'mysql';
  const texto = textoDeTipo(motor, tipo);
  const { ancho, alto } = etiqueta(texto);
  return (
    <g
      className="relacion"
      data-tipo={tipo}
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
      {motor === 'mongodb' ? (
        <g className="referencia">
          <circle {...salida(a)} />
          <path d={flecha(b)} />
        </g>
      ) : (
        <>
          <Pata punta={a} cuantos={data?.unica ? 'uno' : 'muchos'} />
          <Pata punta={b} cuantos={data?.obligatoria ? 'uno' : 'cero-uno'} />
        </>
      )}
      <g className="relacion-tipo">
        <rect x={x - ancho / 2} y={y - alto / 2} width={ancho} height={alto} rx={4} />
        <text x={x} y={y + 4} textAnchor="middle">
          {texto}
        </text>
      </g>
    </g>
  );
}
