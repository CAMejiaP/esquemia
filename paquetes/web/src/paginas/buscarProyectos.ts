import { MOTORES, type Motor, type ResumenProyecto, sinAcentos } from '@esquemia/nucleo';

export interface Filtros {
  texto: string;
  motor: Motor | null;
  de: 'todos' | 'mios' | 'compartidos';
  orden: 'recientes' | 'nombre';
}

export interface Hallazgo {
  proyecto: ResumenProyecto;
  /** Lo que coincidió, si no fue el proyecto. */
  por?: { diagrama: { id: number; nombre: string } } | { base: string };
}

/** En el mismo orden en todos los proyectos, para reconocerlos de un vistazo. */
export function motoresDe(p: ResumenProyecto): Motor[] {
  const usados = new Set([...p.diagramas, ...p.bases].map((x) => x.motor));
  return MOTORES.map((m) => m.id).filter((m) => usados.has(m));
}

/** Llegan del más reciente al más antiguo. Los que coinciden por su nombre van primero. */
export function buscarProyectos(proyectos: ResumenProyecto[], f: Filtros): Hallazgo[] {
  const buscado = sinAcentos(f.texto.trim());
  const coincide = (x: string) => sinAcentos(x).includes(buscado);
  const visibles = proyectos.filter(
    (p) =>
      (f.de === 'todos' || (f.de === 'mios') === (p.rol === 'dueno')) &&
      (!f.motor || motoresDe(p).includes(f.motor)),
  );
  if (f.orden === 'nombre') visibles.sort((a, b) => a.nombre.localeCompare(b.nombre));
  if (!buscado) return visibles.map((proyecto) => ({ proyecto }));

  const porNombre: Hallazgo[] = [];
  const porDentro: Hallazgo[] = [];
  for (const proyecto of visibles) {
    if (coincide(proyecto.nombre)) {
      porNombre.push({ proyecto });
      continue;
    }
    const diagrama = proyecto.diagramas.find((d) => coincide(d.nombre));
    const base = proyecto.bases.find((b) => coincide(b.nombre));
    if (diagrama) porDentro.push({ proyecto, por: { diagrama } });
    else if (base) porDentro.push({ proyecto, por: { base: base.nombre } });
    else if (coincide(proyecto.descripcion)) porDentro.push({ proyecto });
  }
  return [...porNombre, ...porDentro];
}
