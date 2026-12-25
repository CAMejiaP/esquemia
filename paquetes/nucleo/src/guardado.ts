import { type ContenidoDiagrama, contenidoDiagrama, formaDiagrama } from './diagrama.ts';
import { tr } from './idioma.ts';
import { normalizar } from './operaciones.ts';
import { aplicarParche, type Parche } from './parche.ts';

/** Aplica un cambio sobre lo último guardado. Si no se puede, dice por qué. */
export function aplicarCambio(
  actual: ContenidoDiagrama,
  parche: Parche,
): { contenido: ContenidoDiagrama } | { motivo: string } {
  // La forma se comprueba antes de reparar nada: el cambio puede traer cualquier cosa.
  const forma = formaDiagrama.safeParse(aplicarParche(actual, parche));
  const mezclado = forma.success ? contenidoDiagrama.safeParse(normalizar(forma.data)) : forma;
  if (!mezclado.success) {
    return { motivo: mezclado.error.issues[0]?.message ?? tr('Ese cambio no se puede aplicar.') };
  }
  if (mezclado.data.motor !== actual.motor) {
    return { motivo: tr('El motor de un diagrama no se puede cambiar.') };
  }
  return { contenido: mezclado.data };
}

/** Los guardados seguidos se juntan en una versión que dura esto. */
const JUNTAR = 5 * 60_000;

/** Dice si lo recién guardado reemplaza a la última versión del historial, en vez de sumar otra. */
export function seJuntaCon(
  ultima: { nombre: string | null; inicio: string; contenido: ContenidoDiagrama },
  contenido: ContenidoDiagrama,
  fecha: string,
): boolean {
  return (
    ultima.nombre === null &&
    Date.parse(fecha) - Date.parse(ultima.inicio) < JUNTAR &&
    // Borrar más de la mitad de las tablas suele ser justo lo que después se quiere recuperar.
    contenido.tablas.length * 2 >= ultima.contenido.tablas.length
  );
}
