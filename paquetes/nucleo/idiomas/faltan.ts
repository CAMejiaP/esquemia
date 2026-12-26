import { readdirSync, readFileSync } from 'node:fs';
import { en } from '../src/en/index.ts';

/** Dice qué frases le faltan o le sobran a cada idioma. Mientras tanto, se ven en inglés. */
const frases = Object.entries(en);
let mal = false;
for (const archivo of readdirSync(import.meta.dirname).filter((x) => x.endsWith('.json'))) {
  const suyas = JSON.parse(readFileSync(`${import.meta.dirname}/${archivo}`, 'utf8'));
  const faltan = frases.filter(([frase]) => !(frase in suyas));
  const sobran = Object.keys(suyas).filter((frase) => !(frase in en));
  mal ||= faltan.length + sobran.length > 0;
  console.log(`${archivo}: faltan ${faltan.length}, sobran ${sobran.length}`);
  // Con el inglés al lado, listo para copiar y traducir.
  for (const [frase, enIngles] of faltan) {
    console.log(`  ${JSON.stringify(frase)}: ${JSON.stringify(enIngles)},`);
  }
  for (const frase of sobran) console.log(`  sobra ${JSON.stringify(frase)}`);
}
if (mal) process.exitCode = 1;
