import { readFileSync } from 'node:fs';
import { revisarLectura } from '../../paquetes/nucleo/src/revisar/index.ts';
import { conCaso, elCaso } from '../../paquetes/nucleo/test/grabar-errores.ts';
import { casosDeError } from '../../paquetes/nucleo/test/casos-errores.ts';
import { lector } from './lector.ts';
const motor = process.argv[2] as 'sqlserver' | 'oracle';
const leer = await lector(motor);
const real = new Map(readFileSync(new URL(`../../paquetes/nucleo/test/errores/${{ sqlserver: 'sqlserver-2022', oracle: 'oracle-23' }[motor]}.jsonl`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((x) => [x.nombre, x]));
let [n, igual, linea] = [0, 0, 0];
for (const [nombre, clase, sql] of casosDeError(motor)) {
  const suyo = real.get(nombre); if (!suyo) continue;
  const c = conCaso(motor, clase, sql);
  const r = revisarLectura(motor, c, elCaso(c), leer(elCaso(c).sql));
  const e = r.errores[0]; n++;
  if (e?.que === suyo.que) { igual++; if (e?.linea === (suyo.linea ?? e?.linea)) linea++; else console.log('LINEA', nombre, e?.linea, suyo.linea, e?.que); if((e.arreglo?.etiqueta??'')!==(suyo.arreglo??''))console.log('ARREGLO',nombre,e.arreglo?.etiqueta,suyo.arreglo) }
  else console.log('OTRO', nombre, '|', suyo.que, '|', suyo.fallo.mensaje.slice(0, 90), '=>', r.errores.map((x) => `${x.linea} ${x.que} [${x.dijo}]`.slice(0,150)).join(' ; ') || 'nada ' + r.fuera.map((x) => x.valor));
}
console.log(motor, n, igual, linea); process.exit();
