import type { ContenidoDiagrama } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { comparar } from './comparar.ts';
import type { FotoBase } from './foto.ts';
import { cambiosMysql } from './mysql.ts';
import type { ScriptCambios } from './plan.ts';
import { cambiosPostgres } from './postgres.ts';

/** El script que deja la base de la foto como el diagrama. Vacío si ya son iguales. */
export function generarCambios(
  motor: Motor,
  foto: FotoBase,
  contenido: ContenidoDiagrama,
): ScriptCambios {
  const cmp = comparar(motor, foto, contenido);
  return motor === 'postgresql' ? cambiosPostgres(cmp) : cambiosMysql(cmp);
}
