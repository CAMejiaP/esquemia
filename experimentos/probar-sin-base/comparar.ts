// node comparar.ts <motor> <navegador.json> [real.json]. Sin real, los errores se comparan con los grabados.
import { existsSync, readFileSync } from 'node:fs';
import type { Resultado } from '../../paquetes/nucleo/src/index.ts';
import { casosDeError } from '../../paquetes/nucleo/test/casos-errores.ts';
import type { Motor } from './casos.ts';

type Dado = Resultado & { cayo?: string };
const [motor = '', uno = '', real = ''] = process.argv.slice(2);
const leer = (x: string) => JSON.parse(readFileSync(x, 'utf8')).dado as Record<string, Dado>;
const A = leer(uno);
const grabados = new URL(
  '../../paquetes/nucleo/test/errores/sqlserver-2022.jsonl',
  import.meta.url,
);
const R: Record<string, Dado> = {};
if (real) Object.assign(R, leer(real));
else if (existsSync(grabados)) {
  const g = new Map(
    readFileSync(grabados, 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
      .map((x) => [x.nombre, x.fallo]),
  );
  for (const [n] of casosDeError(motor as Motor))
    R[`error|${n}`] = { ...(g.has(n) && { fallo: g.get(n) }) } as Dado;
}
const limpio = (x: Dado) =>
  JSON.stringify([
    x.tablas,
    x.cambios,
    (x.mensajes ?? []).filter((m) => !/Zerofilling/.test(m)),
    x.avisos,
  ])
    .replace(/caso_\d+/g, 'caso_N')
    .replace(/20\d\d-\d\d-\d\d \d\d:\d\d:\d\d/g, 'AHORA');
const mensaje = (x?: string) => (x ?? '').replace(/caso_\d+/g, 'caso_N').trim();
const cuenta: Record<string, Record<string, number>> = {};
for (const [k, a] of Object.entries(A)) {
  const r = R[k];
  const grupo = k.split('|')[0] ?? '';
  let que: string;
  if (a.cayo) que = 'SE CAYÓ';
  else if (/^Emulator:/.test(a.fallo?.mensaje ?? '')) que = 'dice que no lo admite';
  else if (!r) que = a.fallo ? 'falla (sin real)' : 'corre (sin real)';
  else if (!!a.fallo !== !!r.fallo) que = a.fallo ? 'FALLA Y EL REAL NO' : 'PASA Y EL REAL FALLA';
  else if (a.fallo && r.fallo) {
    que =
      a.fallo.linea !== r.fallo.linea
        ? 'falla igual, otra línea'
        : mensaje(a.fallo.mensaje) === mensaje(r.fallo.mensaje)
          ? 'mismo error'
          : 'falla igual, otro mensaje';
  } else que = !real || limpio(a) === limpio(r) ? 'igual' : 'RESULTADO DISTINTO';
  cuenta[grupo] ??= {};
  cuenta[grupo][que] = (cuenta[grupo][que] ?? 0) + 1;
  if (/igual, otr/.test(que) || !/igual|mismo|corre/.test(que)) {
    console.log(
      `${que}: ${k}\n   navegador: ${a.cayo ?? a.fallo?.mensaje ?? limpio(a).slice(0, 300)} (${a.fallo?.linea})\n   real: ${r?.fallo?.mensaje ?? (r && real ? limpio(r).slice(0, 300) : r ? 'pasa' : '?')} (${r?.fallo?.linea})`,
    );
  }
}
console.log(cuenta);
