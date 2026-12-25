import { buscarTabla, puedeAnidarse, type Tabla, tr } from '@esquemia/nucleo';
import { ArrowRight } from 'lucide-react';
import { palabras, useEditor } from './contexto.ts';

/** Relaciones de una tabla, o referencias de una colección, y cómo agregar otra sin arrastrar. */
export function RelacionesDe({ tabla: t }: { tabla: Tabla }) {
  const { motor, contenido, ir, relacionar, embeber } = useEditor();
  const { una, Uniones } = palabras(motor);
  const esMongo = motor === 'mongodb';
  const relaciones = contenido.relaciones.filter((r) => r.origen === t.id || r.destino === t.id);
  const elegir = (
    etiqueta: string,
    texto: string,
    tablas: Tabla[],
    hacer: (id: string) => void,
  ) => (
    <select aria-label={etiqueta} value="" onChange={(e) => hacer(e.target.value)}>
      <option value="" disabled>
        {texto}
      </option>
      {tablas.map((x) => (
        <option key={x.id} value={x.id}>
          {x.id === t.id ? tr('{nombre} (ella misma)', { nombre: x.nombre }) : x.nombre}
        </option>
      ))}
    </select>
  );
  const embebibles = esMongo
    ? contenido.tablas.filter((x) => puedeAnidarse(contenido, x.id, t.id))
    : [];
  return (
    <details open>
      <summary>
        {Uniones} ({relaciones.length})
      </summary>
      {relaciones.length > 0 && (
        <ul className="indice">
          {relaciones.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => ir({ nodos: [], relacion: r.id })}>
                <code>{buscarTabla(contenido, r.origen)?.nombre}</code>
                <ArrowRight aria-label={tr('a')} />
                <code>{buscarTabla(contenido, r.destino)?.nombre}</code>
              </button>
            </li>
          ))}
        </ul>
      )}
      {esMongo
        ? elegir(
            tr('Guardar el _id de'),
            tr('Guardar aquí el _id de otra colección…'),
            contenido.tablas,
            (id) => relacionar(t.id, id),
          )
        : elegir(
            tr('Relacionar con'),
            tr('Relacionar con otra {una}…', { una }),
            contenido.tablas,
            (id) => relacionar(t.id, id),
          )}
      {embebibles.length > 0 &&
        elegir(tr('Embeber'), tr('Embeber aquí otra colección…'), embebibles, (id) =>
          embeber(id, t.id),
        )}
    </details>
  );
}
