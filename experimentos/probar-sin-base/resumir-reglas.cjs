// node resumir-reglas.cjs <archivos...>: qué ven los analizadores y las reglas, contra el motor real. VER=1 los lista.
const fs = require('node:fs');
const f = process.argv.slice(2).flatMap((x) => JSON.parse(fs.readFileSync(x)));
const esSintaxis = (m) =>
  /PLS-00103|ORA-00(9(0[0-3]|0[5-9]|1[0-7]|2\d|3[0-36])|907)|ORA-0(3048|3049|3405|2000|1756|0911)|Incorrect syntax|Unclosed quotation|expecting/i.test(
    m,
  );
const cuenta = { sintaxis: [0, 0, 0], otros: [0, 0, 0] };
let [buenos, falsas] = [0, 0];
const dichos = (x) => [...x.sintaxis, ...x.reglas];
const corto = (x) => (x ?? '').replace(/\s+/g, ' ').slice(0, 110);
for (const x of f) {
  const d = dichos(x);
  if (!x.real) {
    buenos++;
    if (d.length) {
      falsas++;
      if (process.env.VER)
        console.log('FALSA', x.caso, '|', x.como, '|', d[0].linea, corto(d[0].mensaje));
    }
    continue;
  }
  const g = cuenta[esSintaxis(x.real.mensaje) ? 'sintaxis' : 'otros'];
  g[0]++;
  if (d.length) g[1]++;
  if (d.some((y) => y.linea === x.real.linea)) g[2]++;
  if (!d.length && process.env.VER)
    console.log(
      'SIN VER',
      x.caso,
      '|',
      x.como,
      '|',
      x.real.linea,
      corto(x.real.mensaje),
      '| fuera:',
      x.fuera.join(','),
    );
}
for (const [n, [t, v, l]] of Object.entries(cuenta))
  console.log(n, 'vistos', v, 'de', t, '| en la misma línea', l);
console.log('correctos', buenos, '| con aviso', falsas);
