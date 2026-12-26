import { AsyncLocalStorage } from 'node:async_hooks';
import {
  cargarIdioma,
  esIdioma,
  IDIOMAS,
  type Idioma,
  idiomaPreferido,
  usarIdioma,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const dePeticion = new AsyncLocalStorage<Idioma>();
let delProceso: Idioma = 'es';

await Promise.all(IDIOMAS.map((i) => cargarIdioma(i.id)));

usarIdioma(() => dePeticion.getStore() ?? delProceso);

/** Idioma de los comandos y de lo que se escribe en el registro. */
export function idiomaDelProceso(valor: string | undefined) {
  const idioma = valor?.trim().toLowerCase();
  if (esIdioma(idioma)) delProceso = idioma;
}

/** Hace algo en el idioma de quien hizo la petición, que la interfaz manda en `Accept-Language`. */
export function enIdiomaDe<T>(peticion: FastifyRequest, hacer: () => T): T {
  const preferidos = peticion.headers['accept-language'];
  return dePeticion.run(preferidos ? idiomaPreferido(preferidos) : delProceso, hacer);
}

export function idiomaPorPeticion(app: FastifyInstance) {
  app.addHook('onRequest', (peticion, _, seguir) => enIdiomaDe(peticion, seguir));
  // Al terminar de leer el cuerpo de la petición se pierde el contexto: se vuelve a poner.
  app.addHook('preValidation', (peticion, _, seguir) => enIdiomaDe(peticion, seguir));
}
