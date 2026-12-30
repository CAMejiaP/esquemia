// node mutar-bitsql.ts <mutar-ms.json> <parte/partes> <salida>: lo que ScriptDom no ve, ¿lo ve bitsql al crear?
import { readFileSync, writeFileSync } from 'node:fs';
import { type PlanPrueba, planDe } from '../../paquetes/nucleo/src/index.ts';
import { casos } from './casos.ts';
import { bitsql } from './sesiones.ts';

const [archivo = '', parte = '1/1', salida = ''] = process.argv.slice(2);
const [n = 1, de = 1] = parte.split('/').map(Number);
const uno = casos('sqlserver').find((x) => x.grupo === 'realista') as ReturnType<typeof casos>[0];
const { estructura } = planDe('sqlserver', uno.c, uno.o) as PlanPrueba;
const fuente = await bitsql();
const filas = JSON.parse(readFileSync(archivo, 'utf8')).filter(
  (x: { sintaxis: unknown[] }) => !x.sintaxis.length,
);
const dado = [];
for (const x of filas.filter((_: unknown, i: number) => i % de === n - 1)) {
  const s = await fuente.abrir();
  for (const e of estructura) await s.ejecutar(e);
  let bit = null;
  try {
    await s.ejecutar(x.sql);
  } catch (e) {
    bit = { mensaje: (e as Error).message, linea: (e as { linea?: number }).linea };
  }
  await s.cerrar();
  dado.push({ ...x, bit });
}
writeFileSync(salida, JSON.stringify(dado));
process.exit(0);
