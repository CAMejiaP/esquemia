import { analizar, nombreClase, type Tabla, tr } from '@esquemia/nucleo';
import { useDeferredValue, useMemo } from 'react';
import { useEditor } from './contexto.ts';

/** Las vistas, funciones, procedimientos y triggers que usan una tabla. Lleva a la línea. */
export function UsadaEn({ tabla: t }: { tabla: Tabla }) {
  const { motor, contenido, abrirObjeto } = useEditor();
  const diferido = useDeferredValue(contenido);
  const usan = useMemo(
    () =>
      (diferido.objetos ?? []).flatMap((o) => {
        const suyos = analizar(motor, diferido, o).usos.filter((u) => u.tabla === t.id);
        const [primero] = suyos;
        if (!primero) return [];
        const campos = t.campos.filter((x) => suyos.some((u) => u.campo === x.id));
        return [{ o, linea: primero.linea, campos: campos.map((x) => x.nombre).join(', ') }];
      }),
    [motor, diferido, t],
  );
  if (!usan.length) return null;
  return (
    <details open>
      <summary>
        {tr('Usada en')} ({usan.length})
      </summary>
      <ul className="indice usada-en">
        {usan.map(({ o, linea, campos }) => (
          <li key={o.id}>
            <button type="button" onClick={() => abrirObjeto(o.id, linea)}>
              <code>{o.nombre}</code>
              <span>
                {nombreClase(o.clase)}
                {campos && `: ${campos}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
