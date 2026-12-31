import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, normalize } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Los motores que traen sus propios archivos y los piden por su nombre: no se pueden empaquetar con
 * lo demás. Se sirven tal cual en una carpeta con su versión, para que una nueva no use lo guardado
 * de la anterior.
 */
const raiz = (paquete: string) => {
  const { resolve } = createRequire(import.meta.url);
  let carpeta = dirname(resolve(paquete));
  while (!carpeta.endsWith(join('node_modules', paquete))) carpeta = dirname(carpeta);
  return carpeta;
};
const de = (paquete: string, carpeta: string) => {
  const donde = raiz(paquete);
  const { version } = JSON.parse(readFileSync(join(donde, 'package.json'), 'utf8'));
  const corto = paquete.split('/').at(-1);
  return {
    donde: join(donde, carpeta),
    ruta: `motores/${corto}-${version}`,
    // Lo que se reparte lleva su licencia al lado.
    licencias: readdirSync(donde)
      .filter((x) => /^(LICEN[SC]E|THIRD_PARTY|NOTICE)/i.test(x))
      .map((x) => join(donde, x)),
  };
};
const MOTORES = {
  sqlserver: de('mssql-parser', 'assets/wasm'),
};

const TIPOS: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};
/** Vienen también comprimidos, y de eso ya se encarga quien los sirve. */
const sirve = (archivo: string) => !/\.(br|gz|map|pdb)$/.test(archivo);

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
      for (const { donde, ruta } of Object.values(MOTORES)) {
        if (!pedida.startsWith(`/${ruta}/`)) continue;
        const archivo = normalize(join(donde, pedida.slice(ruta.length + 2)));
        if (!archivo.startsWith(donde) || !statSync(archivo, { throwIfNoEntry: false })?.isFile()) {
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
    for (const { donde, ruta, licencias } of Object.values(MOTORES)) {
      for (const x of licencias) {
        this.emitFile({
          type: 'asset',
          fileName: `${ruta}/${basename(x).replace(/\.\w+$/, '')}.txt`,
          source: readFileSync(x),
        });
      }
      for (const archivo of readdirSync(donde, { recursive: true, encoding: 'utf8' })) {
        if (!sirve(archivo) || !statSync(join(donde, archivo)).isFile()) continue;
        this.emitFile({
          type: 'asset',
          fileName: `${ruta}/${archivo.replaceAll('\\', '/')}`,
          source: readFileSync(join(donde, archivo)),
        });
      }
    }
  },
});
