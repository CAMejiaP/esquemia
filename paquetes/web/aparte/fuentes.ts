import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import fuentes from './fuentes.json' with { type: 'json' };

/**
 * Junta el código fuente completo de los motores GPL-2.0 que se reparten, uno por archivo:
 * `node paquetes/web/aparte/fuentes.ts carpeta`. Lo publica `.github/workflows/pagina.yml`.
 */
const [salida = '.'] = process.argv.slice(2).map((x) => resolve(x));
mkdirSync(salida, { recursive: true });
const { etiqueta, ...motores } = fuentes;

const juntar = async (motor: keyof typeof motores) => {
  const { version, repositorios, archivos } = motores[motor];
  const nombre = `${motor}-wasm-${version}-fuente`;
  const trabajo = mkdtempSync(join(tmpdir(), 'fuentes-'));
  const raiz = join(trabajo, nombre);
  for (const [donde, [url = '', revision = '']] of Object.entries(repositorios)) {
    const destino = join(raiz, donde);
    const git = join(trabajo, 'git');
    mkdirSync(destino, { recursive: true });
    execFileSync('git', ['init', '-q', '--bare', git]);
    execFileSync('git', ['-C', git, 'fetch', '-q', '--depth', '1', url, revision]);
    execFileSync(
      'sh',
      ['-c', 'git -C "$1" archive FETCH_HEAD | tar -x -C "$2"', '-', git, destino],
      { stdio: 'inherit' },
    );
    rmSync(git, { recursive: true });
  }
  for (const [donde, [url = '', md5]] of Object.entries(archivos)) {
    const datos = Buffer.from(await (await fetch(url)).arrayBuffer());
    // El mismo que comprueba MariaDB al compilar.
    if (createHash('md5').update(datos).digest('hex') !== md5) throw new Error(`No es ${url}`);
    mkdirSync(dirname(join(raiz, donde)), { recursive: true });
    writeFileSync(join(raiz, donde), datos);
  }
  // Lo que Esquemia le pone al lado para usarlo.
  const aparte = join(raiz, 'esquemia');
  mkdirSync(aparte);
  for (const x of ['LEEME.md', 'programa.js', `${motor}.js`]) {
    cpSync(join(import.meta.dirname, x), join(aparte, x));
  }
  writeFileSync(
    join(raiz, 'DE-DONDE-SALE.txt'),
    `${[...Object.entries(repositorios), ...Object.entries(archivos)]
      .map(([donde, [url, revision]]) => `${donde}: ${url} ${revision}`)
      .join('\n')}\n
Todo está ya en su sitio: al compilar, salta los pasos de los guiones que lo clonan o lo bajan. En
terceros/ va lo que MariaDB baja mientras compila. El compilador es Emscripten, en la versión que dice
el README del paquete.\n`,
  );
  execFileSync('tar', ['-cJf', join(salida, `${nombre}.tar.xz`), '-C', trabajo, nombre], {
    env: { ...process.env, XZ_OPT: '-T0 -3' },
    stdio: 'inherit',
  });
  rmSync(trabajo, { recursive: true });
};

for (const motor of ['mysql', 'mariadb'] as const) {
  // Lo que se reparte y su código tienen que ser de la misma versión.
  const { devDependencies } = JSON.parse(
    readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
  );
  const paquete = motor === 'mysql' ? 'mysql-wasm' : '@adrianfalleiro/mariadb-wasm';
  if (devDependencies[paquete] !== motores[motor].version) {
    throw new Error(`fuentes.json no está al día con ${paquete}`);
  }
}
await Promise.all([juntar('mysql'), juntar('mariadb')]);
console.log(etiqueta);
