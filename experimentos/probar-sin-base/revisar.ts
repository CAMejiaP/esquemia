// node revisar.ts <sqlserver|oracle> [salida.json]: qué se detecta SIN ejecutar, contra lo que dijo el motor real.
import { readFileSync, writeFileSync } from 'node:fs';
import { analizar, pistasDe } from '../../paquetes/nucleo/src/index.ts';
import { ANALIZADORES, type Error1 } from './analizadores.ts';
import { casos, type Motor } from './casos.ts';

const [motor = 'sqlserver', salida] = process.argv.slice(2);
const real = new Map<string, { fase: string; mensaje: string; linea?: number }>();
const grabado = { sqlserver: 'sqlserver-2022', oracle: 'oracle-23' }[motor];
for (const l of readFileSync(
  new URL(`../../paquetes/nucleo/test/errores/${grabado}.jsonl`, import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')) {
  const x = JSON.parse(l);
  real.set(x.nombre, { ...x.fallo, cierta: x.linea });
}
const analizador = await ANALIZADORES[motor]?.();
const filas = [];
for (const { grupo, nombre, c, o } of casos(motor as Motor)) {
  const sintaxis: Error1[] = (await analizador?.(o.sql)) ?? [];
  const pistas = pistasDe(motor as Motor, c, o).map((p) => ({ linea: p.linea, que: p.que }));
  const rotos = analizar(motor as Motor, c, o).rotos;
  const ajenas = analizar(motor as Motor, c, o).ajenas;
  filas.push({
    grupo,
    nombre,
    sql: o.sql,
    real: real.get(nombre),
    sintaxis,
    pistas,
    rotos,
    ajenas,
  });
}
if (salida) writeFileSync(salida, JSON.stringify(filas, null, 1));
const malos = filas.filter((f) => f.grupo === 'error' && f.real);
const buenos = filas.filter((f) => f.grupo !== 'error');
const cuenta = (n: string, f: (x: (typeof filas)[0]) => boolean) =>
  console.log(
    n,
    malos.filter(f).length,
    'de',
    malos.length,
    '| falsas alarmas:',
    buenos.filter(f).length,
    'de',
    buenos.length,
  );
cuenta('sintaxis', (f) => f.sintaxis.length > 0);
cuenta('Esquemia', (f) => f.pistas.length + f.rotos.length + f.ajenas.length > 0);
cuenta(
  'los dos',
  (f) => f.sintaxis.length + f.pistas.length + f.rotos.length + f.ajenas.length > 0,
);
for (const f of malos.filter(
  (f) => !(f.sintaxis.length + f.pistas.length + f.rotos.length + f.ajenas.length),
))
  console.log('SIN VER', f.nombre, '|', f.real?.fase, '|', f.real?.mensaje.slice(0, 110));
for (const f of buenos.filter(
  (f) => f.sintaxis.length + f.pistas.length + f.rotos.length + f.ajenas.length,
))
  console.log(
    'FALSA',
    f.grupo,
    f.nombre,
    JSON.stringify([f.sintaxis[0], f.pistas[0], f.rotos[0], f.ajenas[0]]).slice(0, 220),
  );
