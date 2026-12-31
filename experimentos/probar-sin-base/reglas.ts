// node reglas.ts <sqlserver|oracle>: lo que dicen los analizadores y las reglas de Esquemia, contra lo que dijo el motor.
import { readFileSync } from 'node:fs';
import { revisarModelo } from '../../paquetes/nucleo/src/revisar/index.ts';
import { casos, type Motor } from './casos.ts';
import { lector } from './lector.ts';

const motor = process.argv[2] as 'sqlserver' | 'oracle';
const leer = await lector(motor);
const grabado = { sqlserver: 'sqlserver-2022', oracle: 'oracle-23' }[motor];
const real = new Map(
  readFileSync(
    new URL(`../../paquetes/nucleo/test/errores/${grabado}.jsonl`, import.meta.url),
    'utf8',
  )
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .map((x) => [x.nombre, x]),
);
let [vistos, malos, falsas] = [0, 0, 0];
for (const { grupo, nombre, c, o } of casos(motor as Motor)) {
  const lectura = leer(o.sql);
  const dichos = lectura.errores.map((x) => ({ linea: x.linea, mensaje: x.mensaje, s: true }));
  let fuera: string[] = [];
  if (lectura.modelo) {
    const r = revisarModelo(motor, c, o, lectura.modelo);
    fuera = r.fuera.map((x) => `${x.que} ${x.valor}`);
    dichos.push(
      ...r.hallazgos.map((x) => ({
        linea: o.sql.slice(0, x.desde).split('\n').length,
        mensaje: x.mensaje,
        s: false,
      })),
    );
  } else if (!lectura.errores.length) console.log('SIN MODELO', nombre);
  const suyo = grupo === 'error' ? real.get(nombre) : undefined;
  if (grupo === 'error') {
    if (!suyo) continue;
    malos++;
    if (dichos.length) {
      vistos++;
      if (dichos[0] && !dichos[0].s)
        console.log(
          'ok',
          nombre,
          '|',
          suyo.linea,
          suyo.fallo.mensaje.slice(0, 60),
          '=>',
          dichos[0].linea,
          dichos[0].mensaje.slice(0, 70),
          dichos.length > 1 ? `+${dichos.length - 1} ${dichos[1]?.mensaje.slice(0, 60)}` : '',
        );
    } else console.log('SIN VER', nombre, '|', suyo.fallo.fase, suyo.fallo.mensaje.slice(0, 100));
  } else if (dichos.length) {
    falsas++;
    console.log(
      'FALSA',
      grupo,
      nombre,
      JSON.stringify(dichos).slice(0, 300),
      '\n',
      o.sql.slice(0, 700),
    );
  } else if (fuera.length) console.log('fuera', nombre, fuera.join(', '));
}
console.log(motor, vistos, 'de', malos, 'falsas', falsas);
process.exit();
