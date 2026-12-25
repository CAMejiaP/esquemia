import {
  type Comparacion,
  type ContenidoDiagrama,
  comparar,
  contenidoDiagrama,
  defectoCanonico,
  defectoDe,
  type MotorConConexion,
  sinCambios,
  tipoCanonico,
} from '@esquemia/nucleo';
import { describe, expect, test } from 'vitest';
import { crearEntorno } from './ayuda.ts';
import { crearDiagrama, enBaseDePaso, leerFoto, sinCrearBase } from './bases-reales.ts';

export const direccionesDe = (variable: string) => process.env[variable]?.split(',') ?? [];

/** Lo que cambia, en pocas letras: así se entiende por qué falla una prueba. */
export function resumir({ motor, nuevas, borradas, cambiadas }: Comparacion): string[] {
  return [
    ...nuevas.map((t) => `+ ${t.nombre}`),
    ...borradas.map((t) => `- ${t.nombre}`),
    ...cambiadas.flatMap((t) => [
      ...(t.nombre ? [`${t.antes.nombre} => ${t.despues.nombre}`] : []),
      ...(t.comentario ? [`${t.antes.comentario} => ${t.despues.comentario}`] : []),
      ...t.agregados.map((c) => `${t.antes.nombre} + ${c.nombre}`),
      ...t.quitados.map((c) => `${t.antes.nombre} - ${c.nombre}`),
      ...t.campos.map(({ antes, despues, ...que }) => {
        const cuales = Object.entries(que).flatMap(([k, v]) => (v ? [k] : []));
        const ver = (c: typeof antes) =>
          `${c.nombre} ${motor === 'mongodb' ? JSON.stringify(c.mongo) : `${tipoCanonico(motor, c)} ${defectoDe(motor, c)} [${defectoCanonico(motor, c)}]`} ${c.nulo} ${c.comentario}`;
        return `${t.antes.nombre} (${cuales}) ${ver(antes)} => ${ver(despues)}`;
      }),
      ...t.quitar.map((p) => `${t.antes.nombre} - ${p.llave} ${p.nombre} ${p.firma}`),
      ...t.poner.map((p) => `${t.antes.nombre} + ${p.llave} ${p.nombre} ${p.firma}`),
      ...t.renombrar.map((r) => `${t.antes.nombre} ${r.real} => ${r.nombre}`),
    ]),
  ];
}

/** Lo que se crea en una base tiene que leerse igual a como se dibujó. */
export function probarLectura(
  motor: MotorConConexion,
  direcciones: string[],
  casos: Record<string, ContenidoDiagrama>,
) {
  describe.each(direcciones)(`leer una base de ${motor}: %s`, (direccion) => {
    test.each(Object.entries(casos))('queda igual al diagrama: %s', async (_, c) => {
      await enBaseDePaso(motor, direccion, async (base) => {
        await crearDiagrama(motor, base, c);
        const diagrama = sinCrearBase(c);
        const foto = await leerFoto(motor, base, diagrama);
        expect(contenidoDiagrama.safeParse(foto.contenido).error).toBeUndefined();
        expect(resumir(comparar(motor, foto, diagrama))).toEqual([]);
        expect(sinCambios(comparar(motor, foto, foto.contenido))).toBe(true);
      });
    });
  });
}

/** El mismo camino que sigue una persona: crear la conexión, leer, y equivocarse. */
export function probarConexion(motor: MotorConConexion, direcciones: string[]) {
  describe.each(direcciones)(`conectarse a ${motor}: %s`, (direccion) => {
    test('lee la base, y explica lo que falla sin contar la contraseña', {
      timeout: 60_000,
    }, async () => {
      const { hostname, port, username, password, pathname } = new URL(direccion);
      const suya = decodeURIComponent(password);
      const e = crearEntorno();
      try {
        const ana = await e.registrar('Ana', 'ana@x.com');
        const servidores = [hostname === 'localhost' ? '127.0.0.0/8' : hostname];
        await ana('PUT', '/api/administracion/conexiones', { activas: true, servidores });
        const proyecto = await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' });
        const { id } = (
          await ana('POST', `/api/proyectos/${proyecto.datos.id}/diagramas`, { nombre: 'D', motor })
        ).datos;
        const datos = {
          nombre: 'Prueba',
          motor,
          servidor: hostname,
          puerto: Number(port),
          base:
            { postgresql: 'postgres', sqlserver: 'master', mongodb: 'admin' }[motor as string] ??
            (motor === 'oracle' ? pathname.slice(1) : 'mysql'),
          esquema: '',
          usuario: decodeURIComponent(username),
          cifrado: 'no',
          ca: '',
          contrasena: suya,
        };
        const leer = async (cambios: object) => {
          const conexion = (await ana('POST', '/api/conexiones', { ...datos, ...cambios })).datos
            .id;
          return ana('POST', `/api/diagramas/${id}/leer-base`, { conexion, contrasena: null });
        };
        const bien = await leer({});
        expect(bien.estado, JSON.stringify(bien.datos)).toBe(200);
        expect(bien.datos).toHaveProperty(motor === 'mongodb' ? 'colecciones' : 'script');

        const mala = await leer({
          usuario: suya ? datos.usuario : 'nadie',
          contrasena: 'equivocada-1',
        });
        expect(mala.estado).toBe(422);
        // MySQL 8.4 no recibe una contraseña sin cifrar, así que no llega a comprobarla.
        expect(mala.datos.error).toMatch(/no son correctos|solo acepta conexiones cifradas/);
        expect(mala.datos.error).not.toContain('equivocada-1');
        if (motor !== 'mongodb') {
          const falta = await leer({ base: 'no_existe' });
          expect(falta.datos.error).toMatch(/no tiene la base no_existe|nombre de la base no son/);
        }
        const cifrada = await leer({ cifrado: 'verificar' });
        expect(cifrada.estado).toBe(422);
        expect(cifrada.datos.error).toMatch(/no es de confianza|no acepta conexiones cifradas/);
        const cerrado = await leer({ puerto: 1 });
        expect(cerrado.datos.error).toContain(':1 no responde');
      } finally {
        await e.cerrar();
      }
    });
  });
}
