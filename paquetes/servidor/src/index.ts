import { crearApp } from './app.ts';
import { abrirBase, borrarVencidos } from './base.ts';
import { leerConfig } from './config.ts';
import { crearEnvio } from './correo.ts';
import { DIA, MINUTO } from './seguridad.ts';

// La base lleva correos y sesiones: solo la lee quien ejecuta el servidor.
process.umask(0o077);
const config = leerConfig(process.env);
const base = abrirBase(config.carpetaDatos);
const app = crearApp({
  base,
  enviar: config.smtp ? crearEnvio(config.smtp) : null,
  urlPublica: config.urlPublica,
  fastify: {
    logger: true,
    // Solo se cree la última dirección de X-Forwarded-For, que es la que agrega el proxy: las
    // anteriores las puede inventar quien hace la petición.
    trustProxy: config.confiarProxy && ((_: string, salto: number) => salto === 0),
    requestTimeout: MINUTO,
  },
});

await borrarVencidos(base);
const limpieza = setInterval(() => {
  borrarVencidos(base).catch((error) => app.log.error(error, 'No se pudo limpiar la base'));
}, DIA);

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(senal, async () => {
    clearInterval(limpieza);
    await app.close();
    await base.destroy();
  });
}

await app.listen({ port: config.puerto, host: '0.0.0.0' });
