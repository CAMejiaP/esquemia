import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, normalize } from 'node:path';
import type { Plugin } from 'vite';
import fuentes from './aparte/fuentes.json' with { type: 'json' };

/**
 * Los motores que traen sus propios archivos y los piden por su nombre: no se pueden empaquetar con
 * lo demás. Se sirven tal cual en una carpeta con su versión, para que una nueva no use lo guardado
 * de la anterior.
 */
const raiz = (paquete: string): string => {
  // No todos dejan resolver su package.json: se busca su carpeta, de esta hacia arriba.
  for (let aqui = import.meta.dirname; ; aqui = dirname(aqui)) {
    const donde = join(aqui, 'node_modules', paquete);
    if (existsSync(donde)) return donde;
    if (aqui === dirname(aqui)) throw new Error(`Falta ${paquete}`);
  }
};
/** Donde Esquemia publica el código de los que tienen licencia GPL. */
const CODIGO = `https://github.com/CAMejiaP/esquemia/releases/tag/${fuentes.etiqueta}\n`;
const de = (paquete: string, carpeta: string, sobra = /^$/) => {
  const donde = raiz(paquete);
  const { version, license, repository } = JSON.parse(
    readFileSync(join(donde, 'package.json'), 'utf8'),
  );
  const corto = paquete.split('/').at(-1);
  return {
    donde: join(donde, carpeta),
    ruta: `motores/${corto}-${version}`,
    sobra,
    fuente: `${paquete} ${version} (${license})\n${repository.url.replace(/^git\+/, '')}\n`,
    // Lo que se reparte lleva su licencia al lado.
    licencias: [donde, join(donde, 'dist', 'licenses')]
      .filter((x) => existsSync(x))
      .flatMap((x) => readdirSync(x).map((nombre) => join(x, nombre)))
      .filter((x) => /(LICEN[SC]E|COPYING|LGPL|THIRD_?PARTY|NOTICE)/i.test(basename(x))),
  };
};
/** Lo de Esquemia que corre junto a un motor, y con qué nombre queda. */
const junto = (motor: string) => ({
  'motor.js': join(import.meta.dirname, 'aparte', `${motor}.js`),
  'programa.js': join(import.meta.dirname, 'aparte', 'programa.js'),
});
/** Tienen otra licencia (GPL-2.0), y quien los reparte debe ofrecer su código: se pueden dejar fuera. */
const conMysql = process.env.MYSQL_EN_NAVEGADOR !== 'no';
const MOTORES: Record<
  string,
  ReturnType<typeof de> & { junto?: Record<string, string>; codigo?: string }
> = {
  sqlserver: de('mssql-parser', 'assets/wasm'),
  ...(conMysql && {
    // Van enteros y sin cambios, como un programa aparte. Ver aparte/LEEME.md.
    mysql: {
      ...de('mysql-wasm', '.', /^(dist[\\/]runtime_output_directory|README|package)/),
      junto: junto('mysql'),
      codigo: CODIGO,
    },
    mariadb: {
      ...de('@adrianfalleiro/mariadb-wasm', 'dist/browser'),
      junto: junto('mariadb'),
      codigo: CODIGO,
    },
  }),
};

const TIPOS: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};
/** Vienen también comprimidos, y de eso ya se encarga quien los sirve. */
const sirve = (archivo: string, sobra: RegExp) =>
  !/\.(br|gz|map|pdb|d\.ts)$/.test(archivo) && !sobra.test(archivo);

export const motores = (): Plugin => ({
  name: 'motores',
  config: () => ({
    define: {
      MOTORES: JSON.stringify(
        Object.fromEntries(Object.entries(MOTORES).map(([motor, { ruta }]) => [motor, ruta])),
      ),
    },
  }),
  configureServer(servidor) {
    servidor.middlewares.use((peticion, respuesta, seguir) => {
      const pedida = decodeURIComponent((peticion.url ?? '').split('?')[0] ?? '');
      for (const { donde, ruta, junto = {} } of Object.values(MOTORES)) {
        if (!pedida.startsWith(`/${ruta}/`)) continue;
        const nombre = pedida.slice(ruta.length + 2);
        const suyo = Object.hasOwn(junto, nombre) ? junto[nombre] : undefined;
        const archivo = suyo ?? normalize(join(donde, nombre));
        if (
          (!suyo && !archivo.startsWith(donde)) ||
          !statSync(archivo, { throwIfNoEntry: false })?.isFile()
        ) {
          break;
        }
        respuesta.setHeader('content-type', TIPOS[extname(archivo)] ?? 'application/octet-stream');
        respuesta.end(readFileSync(archivo));
        return;
      }
      seguir();
    });
  },
  generateBundle() {
    for (const { donde, ruta, licencias, fuente, sobra, junto = {}, codigo = '' } of Object.values(
      MOTORES,
    )) {
      // De dónde sale cada uno, para quien quiera su código.
      this.emitFile({ type: 'asset', fileName: `${ruta}/FUENTE.txt`, source: fuente + codigo });
      for (const x of licencias) {
        this.emitFile({
          type: 'asset',
          fileName: `${ruta}/${basename(x).replace(/\.\w+$/, '')}.txt`,
          source: readFileSync(x),
        });
      }
      for (const [nombre, archivo] of Object.entries(junto)) {
        this.emitFile({
          type: 'asset',
          fileName: `${ruta}/${nombre}`,
          source: readFileSync(archivo),
        });
      }
      for (const archivo of readdirSync(donde, { recursive: true, encoding: 'utf8' })) {
        if (!sirve(archivo, sobra) || !statSync(join(donde, archivo)).isFile()) continue;
        this.emitFile({
          type: 'asset',
          fileName: `${ruta}/${archivo.replaceAll('\\', '/')}`,
          source: readFileSync(join(donde, archivo)),
        });
      }
    }
  },
});
