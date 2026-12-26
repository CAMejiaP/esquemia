import { ALTO_TITULO, type Miniatura as Datos } from '@esquemia/nucleo';
import { Table2 } from 'lucide-react';

/** Dibujo reducido de un diagrama. Es decorativo: el nombre está al lado. */
export function Miniatura({ datos }: { datos: Datos | null }) {
  if (!datos) {
    return (
      <div className="miniatura" aria-hidden="true">
        <Table2 size={28} strokeWidth={1.5} />
      </div>
    );
  }
  const { marco, areas, tablas, lineas } = datos;
  return (
    <div className="miniatura" aria-hidden="true">
      <svg viewBox={`${marco.x} ${marco.y} ${marco.ancho} ${marco.alto}`} role="presentation">
        {areas.map((a) => (
          <rect
            key={`${a.x}:${a.y}`}
            className="miniatura-area"
            data-color={a.color}
            x={a.x}
            y={a.y}
            width={a.ancho}
            height={a.alto}
            rx={14}
          />
        ))}
        {lineas.map(([x1, y1, x2, y2]) => {
          const medio = (x1 + x2) / 2;
          return (
            <path
              key={`${x1}:${y1}:${x2}:${y2}`}
              className="miniatura-linea"
              d={`M${x1} ${y1}H${medio}V${y2}H${x2}`}
            />
          );
        })}
        {tablas.map((t) => (
          <g key={`${t.x}:${t.y}`} data-color={t.color}>
            <rect
              className="miniatura-tabla"
              x={t.x}
              y={t.y}
              width={t.ancho}
              height={t.alto}
              rx={10}
            />
            <path
              className="miniatura-titulo"
              d={`M${t.x} ${t.y + ALTO_TITULO}v-${ALTO_TITULO - 10}a10 10 0 0 1 10-10h${t.ancho - 20}a10 10 0 0 1 10 10v${ALTO_TITULO - 10}z`}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
