// node correr.ts <motor> <fuente> <salida.json>
import { writeFileSync } from 'node:fs';
import {
  correr,
  type PlanPrueba,
  planDe,
  type Resultado,
} from '../../paquetes/nucleo/src/index.ts';
import { casos, type Motor } from './casos.ts';
import {
  bitsql,
  type Fuente,
  mariadbWasm,
  mysqlReal,
  mysqlWasm,
  sqlserverReal,
} from './sesiones.ts';

const [motor = '', cual = '', salida = '', parte = '1/1'] = process.argv.slice(2);
const [suya = 1, partes = 1] = parte.split('/').map(Number);
const DE: Record<string, () => Promise<Fuente>> = {
  'mysql-wasm': mysqlWasm,
  'mariadb-wasm': mariadbWasm,
  bitsql,
};
// Las reales toman su dirección de una variable, para no escribir la contraseña en la orden.
const abrir = () =>
  DE[cual]?.() ?? (motor === 'sqlserver' ? sqlserverReal : mysqlReal)(process.env[cual] ?? '');
const limite = <T>(p: Promise<T>) =>
  Promise.race([
    p,
    new Promise<never>((_, no) => {
      setTimeout(() => no(new Error('tardó demasiado')), 20_000).unref();
    }),
  ]);
const inicio = performance.now();
let fuente = await limite(abrir());
const arranque = Math.round(performance.now() - inicio);
const dado: Record<string, Resultado | { cayo: string }> = {};
for (const { grupo, nombre, c, o } of casos(motor as Motor).filter(
  (_, i) => i % partes === suya - 1,
)) {
  try {
    dado[`${grupo}|${nombre}`] = await limite(
      (async () => {
        const s = await fuente.abrir();
        const r = await correr(planDe(motor as Motor, c, o) as PlanPrueba, s);
        await s.cerrar();
        return r;
      })(),
    );
  } catch (e) {
    dado[`${grupo}|${nombre}`] = { cayo: (e as Error).message };
    // Un motor que se cae no debe arrastrar a los casos que siguen.
    fuente = await limite(abrir());
  }
}
const total = Math.round(performance.now() - inicio);
writeFileSync(salida, JSON.stringify({ arranque, total, dado }, null, 1));
console.log(cual, 'arranque', arranque, 'ms;', Object.keys(dado).length, 'casos en', total, 'ms');
process.exit(0);
