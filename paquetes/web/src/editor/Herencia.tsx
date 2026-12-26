import {
  agregarMadre,
  buscarTabla,
  campoQueImpide,
  madresDe,
  madresPosibles,
  quitarMadre,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { X } from 'lucide-react';
import { useEditor } from './contexto.ts';

/** Las tablas de las que una recibe sus campos, en PostgreSQL. */
export function HeredaDe({ tabla: t }: { tabla: Tabla }) {
  const { contenido, soloVer, aplicar, avisar } = useEditor();
  const madres = madresDe(t).flatMap((id) => buscarTabla(contenido, id) ?? []);
  const posibles = madresPosibles(contenido, t.id);
  if (!madres.length && (soloVer || !posibles.length)) return null;
  const agregar = (id: string) => {
    const madre = buscarTabla(contenido, id);
    if (!madre) return;
    const impide = campoQueImpide(t, madre);
    if (impide) {
      avisar(
        tr('{campo} tiene otro tipo en {madre}. Para heredar de ella, tiene que ser el mismo.', {
          campo: impide.nombre,
          madre: madre.nombre,
        }),
      );
      return;
    }
    aplicar((c) => agregarMadre(c, t.id, id));
  };
  return (
    <section>
      <h4>{tr('Hereda de')}</h4>
      <div className="hereda-de">
        {madres.map((m) => (
          <span key={m.id} className="madre">
            {m.nombre || tr('Sin nombre')}
            {!soloVer && (
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Dejar de heredar de {nombre}', { nombre: m.nombre })}
                title={tr('Dejar de heredar de {nombre}', { nombre: m.nombre })}
                onClick={() => aplicar((c) => quitarMadre(c, t.id, m.id))}
              >
                <X />
              </button>
            )}
          </span>
        ))}
        {!soloVer && posibles.length > 0 && (
          <select aria-label={tr('Hereda de')} value="" onChange={(e) => agregar(e.target.value)}>
            <option value="">{madres.length ? tr('Otra tabla…') : tr('Ninguna')}</option>
            {posibles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre || tr('Sin nombre')}
              </option>
            ))}
          </select>
        )}
      </div>
    </section>
  );
}
