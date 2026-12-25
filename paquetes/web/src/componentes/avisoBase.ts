import { type AvisoBase, type Detenida, type Frase, tr } from '@esquemia/nucleo';
import { haceDias } from '../fecha.ts';

const DETENIDA: Record<Detenida, Frase> = {
  conexion: 'Ya no se revisa cada día: se borró la conexión.',
  contrasena: 'Ya no se revisa cada día: la conexión no tiene contraseña guardada.',
  fallo: 'No se pudo revisar la base. Se intenta otra vez mañana.',
};

/** Lo que cabe en la tarjeta de un diagrama. */
export function avisoCorto(aviso: AvisoBase): string {
  switch (aviso.clase) {
    case 'base':
      return tr('La base cambió');
    case 'script':
      return tr('Falta ejecutar el script');
    case 'detenida':
      return tr('Sin revisar');
    case 'diferencias':
      return tr('Hay diferencias');
  }
}

export function avisoLargo(aviso: AvisoBase): string {
  switch (aviso.clase) {
    case 'base':
      return aviso.n === 1
        ? tr('Alguien cambió la base: hay una diferencia.')
        : tr('Alguien cambió la base: hay {n} diferencias.', { n: aviso.n });
    case 'script':
      return tr('El diagrama cambió {cuando} y la base sigue igual. Falta ejecutar tu script.', {
        cuando: haceDias(aviso.desde),
      });
    case 'detenida':
      return tr(DETENIDA[aviso.por]);
    case 'diferencias':
      return tr('La base real y el diagrama ya no son iguales.');
  }
}
