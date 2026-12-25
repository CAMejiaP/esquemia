import { type Idioma, type Motor, PLANTILLAS, tr, usarIdioma } from '../src/index.ts';

export function enIdioma<T>(idioma: Idioma, hacer: () => T): T {
  usarIdioma(() => idioma);
  try {
    return hacer();
  } finally {
    usarIdioma(() => 'es');
  }
}

/** Las plantillas de un motor en todos los idiomas. */
export const plantillasDe = (motor: Motor) =>
  (['es', 'en'] as const).flatMap((idioma) =>
    PLANTILLAS.filter((p) => p.motor === motor).map((p) =>
      enIdioma(idioma, () => [tr(p.nombre), p.crear()] as const),
    ),
  );
