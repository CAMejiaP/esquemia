import {
  type ClaveCreada,
  type ClavesMcp,
  claveNueva,
  idiomaActual,
  MAXIMO_CLAVES,
  tr,
} from '@esquemia/nucleo';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { alAlcance, rolDe } from '../acceso.ts';
import { leerAjustes } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { enIdioma } from '../idioma.ts';
import { crearServidorMcp } from '../mcp.ts';
import { crearToken, DIA, dentroDe, hashToken, Limitador, MINUTO, red } from '../seguridad.ts';

/** Así se reconoce si alguien la deja en un repositorio. */
const PREFIJO = 'esq_';
const POR_MINUTO = 120;

export function rutasMcp(app: FastifyInstance, contexto: Contexto) {
  const { base, sesiones, urlPublica } = contexto;
  const limitador = new Limitador();

  const proyectosDe = async (usuarioId: number) => {
    const filas = await alAlcance(base, usuarioId)
      .select(['proyecto.id', 'proyecto.nombre', 'proyecto.mcp', 'miembro.rol'])
      .orderBy('proyecto.nombre')
      .execute();
    return filas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      abierto: !!p.mcp,
      edita: rolDe(p.rol) !== 'lector',
    }));
  };

  app.get('/api/mcp/claves', async (peticion): Promise<ClavesMcp> => {
    const usuario = await sesiones.exigir(peticion);
    const claves = await base
      .selectFrom('clave_mcp')
      .select(['id', 'nombre', 'propone', 'fecha_expiracion', 'ultimo_uso'])
      .where('usuario_id', '=', usuario.id)
      .orderBy('id', 'desc')
      .execute();
    const elegidos = await base
      .selectFrom('clave_mcp_proyecto as p')
      .innerJoin('clave_mcp', 'clave_mcp.id', 'p.clave_id')
      .select(['p.clave_id', 'p.proyecto_id'])
      .where('clave_mcp.usuario_id', '=', usuario.id)
      .execute();
    const proyectos = await proyectosDe(usuario.id);
    return {
      claves: claves.map((c) => ({
        id: c.id,
        nombre: c.nombre,
        propone: !!c.propone,
        // Los que ya no comparten con esta persona, o que se cerraron, no se nombran.
        proyectos: proyectos
          .filter(
            (p) => p.abierto && elegidos.some((e) => e.clave_id === c.id && e.proyecto_id === p.id),
          )
          .map(({ id, nombre }) => ({ id, nombre })),
        fechaExpiracion: c.fecha_expiracion,
        ultimoUso: c.ultimo_uso,
      })),
      proyectos,
    };
  });

  app.post('/api/mcp/claves', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(claveNueva, peticion.body);
    if (!(await leerAjustes(base)).mcp) {
      throw new ErrorApi(409, tr('Quien administra Esquemia tiene apagado MCP.'));
    }
    const abiertos = (await proyectosDe(usuario.id)).filter((p) => p.abierto);
    const elegidos = abiertos.filter((p) => datos.proyectos.includes(p.id));
    if (elegidos.length < new Set(datos.proyectos).size) {
      throw new ErrorApi(400, tr('Alguno de esos proyectos ya no se puede elegir.'), 'proyectos');
    }
    const clave = PREFIJO + crearToken();
    const id = await base.transaction().execute(async (tx) => {
      const { cuantas } = await tx
        .selectFrom('clave_mcp')
        .select((e) => e.fn.countAll<number>().as('cuantas'))
        .where('usuario_id', '=', usuario.id)
        .executeTakeFirstOrThrow();
      if (cuantas >= MAXIMO_CLAVES) {
        throw new ErrorApi(409, tr('Ya tienes demasiadas claves. Borra alguna que no uses.'));
      }
      const creada = await tx
        .insertInto('clave_mcp')
        .values({
          usuario_id: usuario.id,
          nombre: datos.nombre,
          hash_token: hashToken(clave),
          propone: Number(datos.propone),
          idioma: idiomaActual(),
          fecha_creacion: new Date().toISOString(),
          fecha_expiracion: dentroDe(datos.dias * DIA),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx
        .insertInto('clave_mcp_proyecto')
        .values(elegidos.map((p) => ({ clave_id: creada.id, proyecto_id: p.id })))
        .execute();
      return creada.id;
    });
    const hecha: ClaveCreada = { id, clave };
    return respuesta.code(201).send(hecha);
  });

  app.delete('/api/mcp/claves/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { numDeletedRows } = await base
      .deleteFrom('clave_mcp')
      .where('id', '=', idDe(peticion))
      .where('usuario_id', '=', usuario.id)
      .executeTakeFirst();
    if (!numDeletedRows) throw noEncontrado();
    return respuesta.code(204).send();
  });

  /** Quién llama. Solo por su clave: la sesión del navegador aquí no cuenta. */
  const identificar = async (peticion: FastifyRequest, respuesta: FastifyReply) => {
    const [, clave] = /^Bearer +(\S+)$/i.exec(peticion.headers.authorization ?? '') ?? [];
    const ahora = new Date().toISOString();
    const fila = clave?.startsWith(PREFIJO)
      ? await base
          .selectFrom('clave_mcp')
          .select(['id', 'nombre', 'propone', 'idioma', 'usuario_id', 'ultimo_uso'])
          .where('hash_token', '=', hashToken(clave))
          .where('fecha_expiracion', '>', ahora)
          .executeTakeFirst()
      : undefined;
    const quien = fila ? `clave:${fila.id}` : `sin:${red(peticion.ip)}`;
    if (!limitador.intentar(quien, POR_MINUTO, MINUTO)) {
      respuesta.header('retry-after', '60');
      throw new ErrorApi(429, tr('Demasiados intentos. Espera un rato y vuelve a probar.'));
    }
    if (!fila) {
      respuesta.header('www-authenticate', 'Bearer');
      throw new ErrorApi(
        401,
        tr('Esa clave no existe, venció o se borró. Crea otra en tu cuenta.'),
      );
    }
    // Al minuto alcanza, y así no se escribe en cada llamada.
    if (!fila.ultimo_uso || Date.parse(ahora) - Date.parse(fila.ultimo_uso) > MINUTO) {
      await base
        .updateTable('clave_mcp')
        .set({ ultimo_uso: ahora })
        .where('id', '=', fila.id)
        .execute();
    }
    return fila;
  };

  app.post('/mcp', async (peticion, respuesta) => {
    if (!(await leerAjustes(base)).mcp) throw noEncontrado();
    const fila = await identificar(peticion, respuesta);
    // El estándar ya no manda varias llamadas juntas, y contarían como una sola.
    if (Array.isArray(peticion.body)) throw new ErrorApi(400, tr('Petición no válida.'));
    const alFallar = (error: unknown) => peticion.log.error(error);
    const entrada = {
      clave: { id: fila.id, nombre: fila.nombre, propone: !!fila.propone },
      usuarioId: fila.usuario_id,
      url: urlPublica ?? `${peticion.protocol}://${peticion.host}`,
    };
    const { fetch } = createMcpHandler(() => crearServidorMcp(contexto, entrada, alFallar), {
      onerror: (error) => peticion.log.warn(error),
      // Nada cambia solo: no hay a qué suscribirse, y una conexión abierta no se deja.
      maxSubscriptions: 0,
    });
    const cabeceras = Object.entries(peticion.headers).flatMap(([nombre, valor]) =>
      typeof valor === 'string' && /^(accept|content-type|mcp-.+)$/.test(nombre)
        ? [[nombre, valor] as [string, string]]
        : [],
    );
    // Se contesta en el idioma que tenía la persona al crear la clave.
    const { estado, tipo, texto } = await enIdioma(fila.idioma, async () => {
      const dicho = await fetch(
        new Request('http://esquemia/mcp', { method: 'POST', headers: cabeceras }),
        { parsedBody: peticion.body },
      );
      return {
        estado: dicho.status,
        tipo: dicho.headers.get('content-type'),
        texto: await dicho.text(),
      };
    });
    if (tipo) respuesta.header('content-type', tipo);
    return respuesta.code(estado).send(texto);
  });

  // Sin sesiones no hay nada que pedir con GET ni que borrar.
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    handler: (_, respuesta) => {
      respuesta.header('allow', 'POST');
      throw new ErrorApi(405, tr('Aquí se conectan otros programas por MCP, con una clave.'));
    },
  });
}
