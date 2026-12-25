import { planDePrueba, type Resultado, tr } from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { exigirDiagrama } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer } from '../errores.ts';
import { Limitador, MINUTO } from '../seguridad.ts';

const MAXIMO_PLAN = 10 * 1024 * 1024;

export function rutasPruebas(app: FastifyInstance, { base, sesiones, laboratorio }: Contexto) {
  const limitador = new Limitador();
  const probando = new Set<number>();

  /**
   * Prueba un objeto en una base de usar y tirar. El plan lo arma el navegador con lo que está en la
   * pantalla: aquí no se confía en él, porque corre con una cuenta que no llega a nada más.
   */
  app.post(
    '/api/diagramas/:id/probar',
    { bodyLimit: MAXIMO_PLAN },
    async (peticion, respuesta): Promise<Resultado> => {
      const usuario = await sesiones.exigir(peticion);
      const { motor } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
      const plan = leer(planDePrueba, peticion.body);
      if (plan.motor !== motor) throw new ErrorApi(400, tr('Petición no válida.'));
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
        return await laboratorio.probar(plan, ido.signal);
      } finally {
        probando.delete(usuario.id);
      }
    },
  );
}
