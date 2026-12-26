import {
  type Motor,
  pedidoEnsayo,
  planDePrueba,
  type Resultado,
  type ResultadoEnsayo,
  tr,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { exigirDiagrama } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer } from '../errores.ts';
import { Limitador, MINUTO } from '../seguridad.ts';

const MAXIMO_PLAN = 10 * 1024 * 1024;
/** Lleva el diagrama, y la última lectura de la base. */
const MAXIMO_ENSAYO = 30 * 1024 * 1024;

export function rutasPruebas(app: FastifyInstance, { base, sesiones, laboratorio }: Contexto) {
  const limitador = new Limitador();
  const probando = new Set<number>();

  /** Una cosa a la vez por persona, y se corta si quien la pidió se va. */
  const unaVez = async <T>(
    peticion: FastifyRequest,
    respuesta: FastifyReply,
    hacer: (motor: Motor, señal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    const usuario = await sesiones.exigir(peticion);
    const { motor } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
    if (!limitador.intentar(`probar|${usuario.id}`, 100, 10 * MINUTO)) {
      throw new ErrorApi(429, tr('Demasiados intentos. Espera unos minutos y vuelve a probar.'));
    }
    if (probando.has(usuario.id)) {
      throw new ErrorApi(409, tr('Ya estás probando algo. Espera a que termine o detenlo.'));
    }
    const ido = new AbortController();
    respuesta.raw.once('close', () => ido.abort());
    probando.add(usuario.id);
    try {
      return await hacer(motor, ido.signal);
    } finally {
      probando.delete(usuario.id);
    }
  };

  /**
   * Prueba un objeto en una base de usar y tirar. El plan lo arma el navegador con lo que está en la
   * pantalla: aquí no se confía en él, porque corre con una cuenta que no llega a nada más.
   */
  app.post(
    '/api/diagramas/:id/probar',
    { bodyLimit: MAXIMO_PLAN },
    (peticion, respuesta): Promise<Resultado> =>
      unaVez(peticion, respuesta, (motor, señal) => {
        const plan = leer(planDePrueba, peticion.body);
        if (plan.motor !== motor) throw new ErrorApi(400, tr('Petición no válida.'));
        return laboratorio.probar(plan, señal);
      }),
  );

  /**
   * Ensaya los cambios en una copia de la estructura y los deshace. El script se arma aquí, con el
   * diagrama y la última lectura que manda el navegador: a la base real no se llega.
   */
  app.post(
    '/api/diagramas/:id/ensayar',
    { bodyLimit: MAXIMO_ENSAYO },
    (peticion, respuesta): Promise<ResultadoEnsayo> =>
      unaVez(peticion, respuesta, (motor, señal) => {
        const pedido = leer(pedidoEnsayo, peticion.body);
        if (pedido.motor !== motor) throw new ErrorApi(400, tr('Petición no válida.'));
        return laboratorio.ensayar(pedido, señal);
      }),
  );
}
