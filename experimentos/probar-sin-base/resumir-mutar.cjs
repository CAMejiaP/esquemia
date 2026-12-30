// node resumir-mutar.cjs <archivos...>
const fs = require('node:fs');
const f = process.argv
  .slice(2)
  .flatMap((x) => JSON.parse(fs.readFileSync(x)))
  .filter((x) => x.como !== 'intacto');
const malos = f.filter((x) => x.real),
  buenos = f.filter((x) => !x.real);
// «Sintaxis» es lo que el motor llama así; lo demás son nombres, tipos y reglas.
const esSintaxis = (m) =>
  /PLS-00103|ORA-00(9(0[0-3]|0[5-9]|1[0-7]|2\d|3[0-36])|907)|ORA-0(3048|3049|3405|2000|1756|0911)|Incorrect syntax|Unclosed quotation|expecting/i.test(
    m,
  );
const grupos = {
  sintaxis: malos.filter((x) => esSintaxis(x.real.mensaje)),
  otros: malos.filter((x) => !esSintaxis(x.real.mensaje)),
};
for (const [n, g] of Object.entries(grupos)) {
  const v = g.filter((x) => x.sintaxis.length),
    m = v.filter((x) => x.sintaxis[0].linea === x.real.linea);
  const c = v.filter((x) => Math.abs(x.sintaxis[0].linea - x.real.linea) <= 1);
  const e = g.filter((x) => x.sintaxis.length || x.propias.length);
  console.log(
    n,
    g.length,
    '| los ve el analizador',
    v.length,
    '| misma línea',
    m.length,
    '| a una o menos',
    c.length,
    '| con lo de Esquemia',
    e.length,
  );
}
console.log(
  'siguen siendo válidos',
  buenos.length,
  '| falsas alarmas',
  buenos.filter((x) => x.sintaxis.length).length,
);
if (process.env.VER) {
  for (const x of buenos.filter((x) => x.sintaxis.length))
    console.log('FALSA', x.caso, '|', x.como, '|', JSON.stringify(x.sintaxis[0]).slice(0, 130));
  for (const x of grupos.sintaxis.filter((x) => !x.sintaxis.length))
    console.log(
      'SIN VER',
      x.caso,
      '|',
      x.como,
      '|',
      x.real.mensaje.slice(0, 90).replace(/\n/g, ' '),
    );
  const c = {};
  for (const x of grupos.otros.filter((x) => !x.sintaxis.length)) {
    const k = x.real.mensaje
      .replace(/'[^']*'|"[^"]*"/g, '…')
      .slice(0, 75)
      .replace(/\n/g, ' ');
    c[k] = (c[k] || 0) + 1;
  }
  for (const [k, n] of Object.entries(c)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25))
    console.log(n, k);
}
