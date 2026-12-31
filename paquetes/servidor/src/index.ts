import { once } from 'node:events';
import { createServer } from 'node:net';
import { tr } from '@esquemia/nucleo';
import { sacarListaVieja } from './ajustes.ts';
import { crearApp } from './app.ts';
import { abrirBase, borrarVencidos } from './base.ts';
import { leerConfig } from './config.ts';
import { crearEnvio } from './correo.ts';
import { repasarCuentas } from './cuentas-directorio.ts';
import { Cupos } from './cupos.ts';
import { crearDirectorio } from './directorio.ts';
import { idiomaDelProceso } from './idioma.ts';
import { Llavero } from './llavero.ts';
import { Laboratorio } from './pruebas/laboratorio.ts';
import { DIA, HORA, MINUTO } from './seguridad.ts';
import { Servicios } from './servicios.ts';

// La base lleva correos y sesiones: solo la lee quien ejecuta el servidor.
process.umask(0o077);
idiomaDelProceso(process.env.IDIOMA);
const config = leerConfig(process.env);
const { puertoAdministracion } = config;
const base = abrirBase(config.carpetaDatos);
const cupos = new Cupos(base, config.publica);
const llavero = new Llavero(config.carpetaDatos);
const servicios = new Servicios({
  base,
  llavero,
  directorio: config.ldap && crearDirectorio(config.ldap),
  enviar: config.smtp && crearEnvio(config.smtp),
  urlPublica: config.urlPublica,
});
const app = crearApp({
  base,
  llavero,
  servicios,
  urlPublica: config.urlPublica,
  servidoresPermitidos: config.servidoresPermitidos,
  publica: config.publica,
  ...(puertoAdministracion !== null && {
    esPublica: (peticion) => peticion.raw.socket.localPort !== puertoAdministracion,
  }),
  laboratorio: new Laboratorio(config.pruebas, {
    alFallar: (error) => app.log.warn(error, tr('Falló un motor de pruebas')),
  }),
  fastify: {
    logger: true,
    // Solo se cree la última dirección de X-Forwarded-For, que es la que agrega el proxy: las
    // anteriores las puede inventar quien hace la petición.
    trustProxy: config.confiarProxy && ((_: string, salto: number) => salto === 0),
    requestTimeout: MINUTO,
  },
});

const listaVieja = await sacarListaVieja(base);
if (listaVieja.length && !config.servidoresPermitidos.length) {
  app.log.warn(
    tr(
      'La lista de servidores de Administración ya no se usa: ahora elige quien puede crear conexiones. Para seguir limitándolos, pon SERVIDORES_PERMITIDOS={lista}',
      { lista: listaVieja.join(',') },
    ),
  );
}
const limpiar = async () => {
  await borrarVencidos(base);
  if (await servicios.seVerifica()) await cupos.borrarSinConfirmar();
};
await limpiar();
const limpieza = setInterval(() => {
  limpiar().catch((error) => app.log.error(error, tr('No se pudo limpiar la base')));
}, DIA);
const repaso = setInterval(() => {
  const { directorio } = servicios;
  if (!directorio) return;
  repasarCuentas(base, directorio).catch((error) =>
    app.log.error(error, tr('No se pudo consultar el directorio')),
  );
}, HORA);

// Las conexiones las atiende el mismo servidor: solo cambia por dónde entraron.
const aparte =
  puertoAdministracion === null
    ? null
    : createServer({ noDelay: true }, (socket) => app.server.emit('connection', socket));

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(senal, async () => {
    clearInterval(limpieza);
    clearInterval(repaso);
    aparte?.close();
    await app.close();
    await base.destroy();
  });
}

await app.listen({ port: config.puerto, host: '0.0.0.0' });
if (aparte && puertoAdministracion !== null) {
  aparte.listen(puertoAdministracion, '0.0.0.0');
  await once(aparte, 'listening');
}
