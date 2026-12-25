import { buscarTabla, cajaTabla, type Persona, tr } from '@esquemia/nucleo';
import { useViewport, ViewportPortal } from '@xyflow/react';
import { useSyncExternalStore } from 'react';
import { Inicial } from '../componentes/Inicial.tsx';
import { useEditor } from './contexto.ts';
import type { Gente } from './gente.ts';

/** Con más, la barra se llena. */
const A_LA_VISTA = 4;

const useGente = (gente: Gente) => useSyncExternalStore(gente.escuchar, gente.todos);

/** Quién más tiene abierto el diagrama, en la barra de arriba. */
export function AquiAhora({ gente }: { gente: Gente }) {
  // Una cuenta con dos pestañas es una sola persona.
  const personas = [...new Map(useGente(gente).map((p) => [p.usuario, p])).values()];
  if (!personas.length) return null;
  const resto = personas.slice(A_LA_VISTA);
  return (
    <ul className="aqui-ahora" aria-label={tr('Aquí ahora')}>
      {personas.slice(0, A_LA_VISTA).map((p) => (
        <li key={p.usuario} data-color={p.color} title={p.nombre}>
          <Inicial nombre={p.nombre} />
          <span className="oculto">{p.nombre}</span>
        </li>
      ))}
      {resto.length > 0 && (
        <li title={resto.map((p) => p.nombre).join(', ')}>
          <span className="inicial">+{resto.length}</span>
        </li>
      )}
    </ul>
  );
}

/** Los cursores de los demás, y un borde en lo que tienen elegido. */
export function Cursores() {
  const { gente } = useEditor();
  const personas = useGente(gente);
  const { zoom } = useViewport();
  return (
    <ViewportPortal>
      {personas.map((p) => (
        <div key={p.conexion} data-color={p.color} aria-hidden="true">
          <Elegidos persona={p} />
          {p.cursor && (
            <div
              className="cursor-ajeno"
              style={{ transform: `translate(${p.cursor.x}px, ${p.cursor.y}px)` }}
            >
              {/* Del mismo tamaño aunque el lienzo se acerque o se aleje. */}
              <div style={{ transform: `scale(${1 / zoom})` }}>
                <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true">
                  <path d="M2 1.5 16 9.6 9.4 11.3 5.9 17.6Z" strokeLinejoin="round" />
                </svg>
                <span>{p.nombre}</span>
              </div>
            </div>
          )}
        </div>
      ))}
    </ViewportPortal>
  );
}

function Elegidos({ persona: p }: { persona: Persona }) {
  const { contenido, gente } = useEditor();
  const arrastre = useSyncExternalStore(gente.escuchar, gente.arrastre);
  return p.elegidos.map((id) => {
    const tabla = buscarTabla(contenido, id);
    const caja = tabla
      ? cajaTabla(tabla)
      : (contenido.areas?.find((a) => a.id === id) ?? contenido.notas?.find((n) => n.id === id));
    if (!caja) return null;
    const { x, y } = arrastre[id] ?? caja;
    return (
      <div
        key={id}
        className="eleccion-ajena"
        style={{
          transform: `translate(${x - 4}px, ${y - 4}px)`,
          width: caja.ancho + 8,
          height: caja.alto + 8,
        }}
      >
        <span>{p.nombre}</span>
      </div>
    );
  });
}
