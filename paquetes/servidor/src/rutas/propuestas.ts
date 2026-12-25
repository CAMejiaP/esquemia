import { randomUUID } from 'node:crypto';
import {
  aplicarCambio,
  aprobacion,
  type ClaseComentario,
  type ContenidoDiagrama,
  cambiosEntre,
  comentarioNuevo,
  contenidoDiagrama,
  eleccionChoques,
  estaAbierta,
  juntar,
  type Motor,
  mismaEstructura,
  type PersonaPropuesta,
  type Propuesta,
  pedidoAprobacion,
  pedidoCambios,
  propuestaNueva,
  proteccion,
  type ResumenPropuesta,
  resolverChoques,
  tr,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Kysely, Transaction } from 'kysely';
import {
  alAlcance,
  exigirOriginal,
  exigirProyecto,
  marcarModificado,
  puedeAprobar,
  rolDe,
} from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import type { Tablas } from '../base.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { leToca, llegoALaBase, type Vistos } from '../propuestas.ts';
import { HORA, Limitador } from '../seguridad.ts';
import { anotarVersion } from '../versiones.ts';

const MAXIMO_ABIERTAS = 100;
const MAXIMO_COMENTARIOS = 1000;

export function rutasPropuestas(
  app: FastifyInstance,
  { base, sesiones, documentos, enviar, urlPublica }: Contexto,
) {
  const { salas } = documentos;
  const limitador = new Limitador();

  const consulta = (usuarioId: number) =>
    alAlcance(base, usuarioId)
      .innerJoin('diagrama', 'diagrama.proyecto_id', 'proyecto.id')
      .innerJoin('propuesta', 'propuesta.diagrama_id', 'diagrama.id')
      .innerJoin('diagrama as destino', 'destino.id', 'diagrama.propuesta_de')
      .leftJoin('usuario as autor', 'autor.id', 'propuesta.autor_id')
      .leftJoin('propuesta_revisor as r', (j) =>
        j.onRef('r.propuesta_id', '=', 'propuesta.diagrama_id').on('r.usuario_id', '=', usuarioId),
      )
      .select(['proyecto.id as proyecto_id', 'proyecto.nombre as proyecto_nombre'])
      .select(['proyecto.usuario_id as dueno_id', 'miembro.rol as rol_miembro', 'miembro.aprueba'])
      .select(['diagrama.propuesta_de', 'destino.nombre', 'destino.motor'])
      .select(['propuesta.diagrama_id', 'propuesta.autor_id', 'propuesta.titulo'])
      .select(['propuesta.estado', 'propuesta.en_base', 'propuesta.elementos'])
      .select(['propuesta.fecha_fin', 'propuesta.fecha_modificacion', 'propuesta.motivo'])
      .select(['propuesta.aprobada_por', 'autor.nombre as autor', 'r.usuario_id as revisor']);

  /** Una propuesta, y lo que puede hacer con ella quien pregunta. */
  const exigir = async (id: number, usuarioId: number) => {
    const fila = await consulta(usuarioId)
      .where('propuesta.diagrama_id', '=', id)
      .executeTakeFirst();
    if (!fila || fila.propuesta_de === null) throw noEncontrado();
    const rol = rolDe(fila.rol_miembro);
    const esMia = fila.autor_id === usuarioId;
    return {
      ...fila,
      id,
      destino: fila.propuesta_de,
      rol,
      esMia,
      edita: esMia && rol !== 'lector',
      // Quien propone no se aprueba solo, salvo el dueño: puede que trabaje sin nadie más.
      puede: puedeAprobar(rol, fila.aprueba) && (!esMia || rol === 'dueno'),
      cierra: rol === 'dueno' || (esMia && rol !== 'lector'),
    };
  };
  type Fila = Awaited<ReturnType<typeof exigir>>;

  const exigirAutor = (p: Fila) => {
    if (!p.edita) throw new ErrorApi(403, tr('Eso solo lo hace quien hizo la propuesta.'));
  };
  const exigirAbierta = (p: Fila) => {
    if (!estaAbierta(p.estado)) throw new ErrorApi(409, tr('Esta propuesta ya terminó.'));
  };
  const exigirRevision = (p: Fila) => {
    if (!p.puede) throw new ErrorApi(403, tr('No puedes aprobar en este proyecto.'));
    if (p.estado !== 'revision') {
      throw new ErrorApi(409, tr('Esta propuesta no está en revisión.'));
    }
  };

  const resumir = async (
    p: Omit<Fila, 'id' | 'destino' | 'rol' | 'esMia' | 'edita' | 'puede' | 'cierra'>,
    usuarioId: number,
    vistos?: Vistos,
  ): Promise<ResumenPropuesta> => {
    const rol = rolDe(p.rol_miembro);
    return {
      id: p.diagrama_id,
      titulo: p.titulo,
      estado: p.estado,
      autor: persona(p.autor_id, p.autor),
      diagrama: { id: p.propuesta_de ?? 0, nombre: p.nombre, motor: p.motor },
      fechaModificacion: p.fecha_modificacion,
      teToca: leToca(
        p,
        usuarioId,
        p.revisor !== null && puedeAprobar(rol, p.aprueba),
        rol !== 'lector',
      ),
      enBase: await llegoALaBase(base, p, vistos),
    };
  };

  const persona = (id: number | null, nombre: string | null): PersonaPropuesta | null =>
    id === null || nombre === null ? null : { id, nombre };

  /** Quiénes pueden aprobar en un proyecto. */
  const quienesAprueban = async (proyecto: number, dueno: number) =>
    base
      .selectFrom('usuario')
      .leftJoin('miembro', (j) =>
        j.onRef('miembro.usuario_id', '=', 'usuario.id').on('miembro.proyecto_id', '=', proyecto),
      )
      .select(['usuario.id', 'usuario.nombre', 'usuario.correo'])
      .where((e) =>
        e.or([
          e('usuario.id', '=', dueno),
          e.and([e('miembro.rol', '=', 'editor'), e('miembro.aprueba', '=', 1)]),
        ]),
      )
      .orderBy('usuario.nombre')
      .execute();

  const partidaDe = async (id: number): Promise<ContenidoDiagrama> => {
    const { partida } = await base
      .selectFrom('propuesta')
      .select('partida')
      .where('diagrama_id', '=', id)
      .executeTakeFirstOrThrow();
    return JSON.parse(partida);
  };

  /** Lo que haría la propuesta con el diagrama de este momento. */
  const calcular = async (p: Fila) => {
    const [destino, copia, partida] = [
      await documentos.leer(p.destino),
      await documentos.leer(p.id),
      await partidaDe(p.id),
    ];
    return {
      destino,
      copia,
      partida,
      ...juntar(p.motor, partida, destino.contenido, copia.contenido),
    };
  };

  const anotar = async (
    en: Kysely<Tablas> | Transaction<Tablas>,
    propuesta: number,
    usuario: number,
    clase: ClaseComentario,
    texto: string,
    sobre: { elemento: string | null; nombre: string } = { elemento: null, nombre: '' },
  ) => {
    const fecha = new Date().toISOString();
    await en
      .insertInto('propuesta_comentario')
      .values({
        propuesta_id: propuesta,
        usuario_id: usuario,
        clase,
        elemento: sobre.elemento,
        sobre: sobre.nombre,
        texto,
        fecha,
      })
      .execute();
    await en
      .updateTable('propuesta')
      .set({ fecha_modificacion: fecha })
      .where('diagrama_id', '=', propuesta)
      .execute();
  };

  const escribir = (p: Fila, para: string[], asunto: string, parrafos: string[]) => {
    for (const correo of para) {
      enviar?.({
        para: correo,
        asunto,
        texto: [
          ...parrafos.filter(Boolean),
          tr('Ábrela aquí: {urlPublica}/propuestas/{id}', { urlPublica, id: p.id }),
        ].join('\n\n'),
      }).catch((error) => app.log.error(error, tr('No se pudo enviar un correo')));
    }
  };

  /** Los que cambian la copia y el diagrama a la vez toman los turnos siempre en este orden. */
  const enTurnos = <T>(p: Fila, trabajo: () => Promise<T>) =>
    salas.enTurno(p.destino, () => salas.enTurno(p.id, trabajo));

  const abrir = async (peticion: FastifyRequest) => {
    const usuario = await sesiones.exigir(peticion);
    return { usuario, p: await exigir(idDe(peticion), usuario.id) };
  };

  const cambio = () =>
    new ErrorApi(409, tr('Algo cambió mientras lo veías. Míralo otra vez.'), 'visto');

  app.get('/api/proyectos/:id/propuestas', async (peticion): Promise<ResumenPropuesta[]> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, 'lector');
    const filas = await consulta(usuario.id)
      .where('proyecto.id', '=', id)
      .orderBy('propuesta.fecha_modificacion', 'desc')
      .execute();
    const lista: ResumenPropuesta[] = [];
    const vistos: Vistos = new Map();
    for (const f of filas) lista.push(await resumir(f, usuario.id, vistos));
    return lista;
  });

  /** Con un parche, la propuesta empieza con ese cambio ya hecho. */
  app.post(
    '/api/diagramas/:id/propuestas',
    { bodyLimit: 10 * 1024 * 1024 },
    async (peticion, respuesta) => {
      const usuario = await sesiones.exigir(peticion);
      const d = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
      const { parche } = leer(propuestaNueva, peticion.body);
      const { cuantas } = await base
        .selectFrom('propuesta')
        .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
        .select((e) => e.fn.countAll<number>().as('cuantas'))
        .where('diagrama.propuesta_de', '=', d.id)
        .where('propuesta.estado', 'in', ['borrador', 'revision', 'cambios'])
        .executeTakeFirstOrThrow();
      if (cuantas >= MAXIMO_ABIERTAS) {
        throw new ErrorApi(
          409,
          tr('Este diagrama ya tiene demasiadas propuestas abiertas. Cierra alguna.'),
        );
      }
      const { contenido: partida } = await documentos.leer(d.id);
      const aplicado = parche ? aplicarCambio(partida, parche) : { contenido: partida };
      if ('motivo' in aplicado) throw new ErrorApi(422, aplicado.motivo);
      const ahora = new Date().toISOString();
      const id = await base.transaction().execute(async (tx) => {
        const copia = await tx
          .insertInto('diagrama')
          .values({
            proyecto_id: d.proyecto_id,
            nombre: d.nombre,
            motor: d.motor,
            contenido: JSON.stringify(aplicado.contenido),
            version_formato: VERSION_FORMATO,
            fecha_modificacion: ahora,
            propuesta_de: d.id,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await tx
          .insertInto('propuesta')
          .values({
            diagrama_id: copia.id,
            autor_id: usuario.id,
            partida: JSON.stringify(partida),
            fecha_modificacion: ahora,
          })
          .execute();
        await anotarVersion(tx, copia.id, partida, ahora);
        await anotarVersion(tx, copia.id, aplicado.contenido, ahora, true);
        await marcarModificado(tx, d.proyecto_id, ahora);
        return copia.id;
      });
      return respuesta.code(201).send({ id });
    },
  );

  app.get('/api/propuestas/:id', async (peticion): Promise<Propuesta> => {
    const { usuario, p } = await abrir(peticion);
    const abierta = estaAbierta(p.estado);
    const { destino, copia, partida, contenido, choques } = await calcular(p);
    const aprueban = await quienesAprueban(p.proyecto_id, p.dueno_id);
    const revisores = await base
      .selectFrom('propuesta_revisor')
      .innerJoin('usuario', 'usuario.id', 'propuesta_revisor.usuario_id')
      .select(['usuario.id', 'usuario.nombre'])
      .where('propuesta_id', '=', p.id)
      .orderBy('usuario.nombre')
      .execute();
    const comentarios = await base
      .selectFrom('propuesta_comentario as c')
      .leftJoin('usuario', 'usuario.id', 'c.usuario_id')
      .select(['c.id', 'c.clase', 'c.usuario_id', 'usuario.nombre', 'c.elemento', 'c.sobre'])
      .select(['c.texto', 'c.fecha'])
      .where('propuesta_id', '=', p.id)
      .orderBy('c.id')
      .execute();
    const quien =
      p.aprobada_por === null
        ? undefined
        : await base
            .selectFrom('usuario')
            .select(['id', 'nombre'])
            .where('id', '=', p.aprobada_por)
            .executeTakeFirst();
    return {
      ...(await resumir(p, usuario.id)),
      motivo: p.motivo,
      proyecto: { id: p.proyecto_id, nombre: p.proyecto_nombre },
      rol: p.rol,
      esMia: p.esMia,
      puedeAprobar: p.puede && p.estado === 'revision',
      puedeCerrar: p.cierra && abierta,
      revisores,
      posibles: aprueban
        .filter((x) => x.id !== p.autor_id)
        .map(({ id, nombre }) => ({ id, nombre })),
      aprobadaPor: quien ?? null,
      // Al terminar se queda como estaba entonces, aunque el diagrama haya seguido cambiando.
      antes: abierta ? destino.contenido : partida,
      despues: abierta ? contenido : copia.contenido,
      choques: abierta ? choques : [],
      atrasada: abierta && !mismaEstructura(partida, destino.contenido),
      revision: copia.revision,
      revisionDestino: destino.revision,
      comentarios: comentarios.map((c) => ({
        id: c.id,
        clase: c.clase,
        persona: persona(c.usuario_id, c.nombre),
        elemento: c.elemento,
        sobre: c.sobre,
        texto: c.texto,
        fecha: c.fecha,
      })),
    };
  });

  /** Pide la revisión. También sirve para corregir el título o cambiar a quién se le pide. */
  app.post('/api/propuestas/:id/pedir', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const datos = leer(pedidoAprobacion, peticion.body);
    exigirAutor(p);
    exigirAbierta(p);
    const aprueban = await quienesAprueban(p.proyecto_id, p.dueno_id);
    const revisores = aprueban.filter((x) => x.id !== usuario.id && datos.revisores.includes(x.id));
    if (revisores.length < new Set(datos.revisores).size) {
      throw new ErrorApi(400, tr('Alguien de los que elegiste ya no puede aprobar.'));
    }
    if (!revisores.length && p.rol !== 'dueno') {
      throw new ErrorApi(400, tr('Elige quién la revisa.'));
    }
    if (!limitador.intentar(`pedir:${usuario.id}`, 60, HORA)) throw demasiadas();
    const { choques, contenido, destino } = await calcular(p);
    if (choques.length) {
      throw new ErrorApi(409, tr('Resuelve primero lo que choca con el diagrama.'));
    }
    if (mismaEstructura(destino.contenido, contenido)) {
      throw new ErrorApi(409, tr('Todavía no cambias nada en esta propuesta.'));
    }
    const antes = await base
      .selectFrom('propuesta_revisor')
      .select('usuario_id')
      .where('propuesta_id', '=', p.id)
      .execute();
    const deNuevo = p.estado !== 'revision';
    await base.transaction().execute(async (tx) => {
      const { numUpdatedRows } = await tx
        .updateTable('propuesta')
        .set({ titulo: datos.titulo, motivo: datos.motivo, estado: 'revision' })
        .where('diagrama_id', '=', p.id)
        .where('estado', '=', p.estado)
        .executeTakeFirst();
      if (!numUpdatedRows) throw cambio();
      await tx.deleteFrom('propuesta_revisor').where('propuesta_id', '=', p.id).execute();
      if (revisores.length) {
        await tx
          .insertInto('propuesta_revisor')
          .values(revisores.map((r) => ({ propuesta_id: p.id, usuario_id: r.id })))
          .execute();
      }
      if (deNuevo) await anotar(tx, p.id, usuario.id, 'pide', '');
    });
    const nuevos = revisores.filter((r) => deNuevo || !antes.some((a) => a.usuario_id === r.id));
    escribir(
      p,
      nuevos.map((r) => r.correo),
      tr('Te piden revisar «{titulo}» en Esquemia', { titulo: datos.titulo }),
      [
        tr('{nombre} propone un cambio en el diagrama «{diagrama}», del proyecto «{proyecto}».', {
          nombre: usuario.nombre,
          diagrama: p.nombre,
          proyecto: p.proyecto_nombre,
        }),
        datos.motivo,
      ],
    );
    return respuesta.code(204).send();
  });

  const demasiadas = () =>
    new ErrorApi(429, tr('Demasiados intentos. Espera un rato y vuelve a probar.'));

  app.post('/api/propuestas/:id/comentarios', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const { texto, elemento } = leer(comentarioNuevo, peticion.body);
    if (!limitador.intentar(`comentar:${usuario.id}`, 200, HORA)) throw demasiadas();
    const { cuantos } = await base
      .selectFrom('propuesta_comentario')
      .select((e) => e.fn.countAll<number>().as('cuantos'))
      .where('propuesta_id', '=', p.id)
      .executeTakeFirstOrThrow();
    if (cuantos >= MAXIMO_COMENTARIOS) {
      throw new ErrorApi(409, tr('Esta propuesta ya tiene demasiados comentarios.'));
    }
    let sobre: { elemento: string | null; nombre: string } | undefined;
    if (elemento) {
      const abierta = estaAbierta(p.estado);
      const { destino, copia, partida, contenido } = await calcular(p);
      const d = cambiosEntre(
        p.motor,
        abierta ? destino.contenido : partida,
        abierta ? contenido : copia.contenido,
      ).find((x) => x.id === elemento);
      if (!d) throw cambio();
      sobre = { elemento, nombre: [d.de, d.nombre].filter(Boolean).join('.').slice(0, 300) };
    }
    await anotar(base, p.id, usuario.id, 'comenta', texto, sobre);
    return respuesta.code(201).send({});
  });

  /** Quien la revisa pide corregir algo antes de aprobarla. */
  app.post('/api/propuestas/:id/cambios', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const { texto } = leer(pedidoCambios, peticion.body);
    exigirRevision(p);
    await base.transaction().execute(async (tx) => {
      const { numUpdatedRows } = await tx
        .updateTable('propuesta')
        .set({ estado: 'cambios' })
        .where('diagrama_id', '=', p.id)
        .where('estado', '=', 'revision')
        .executeTakeFirst();
      if (!numUpdatedRows) throw cambio();
      await anotar(tx, p.id, usuario.id, 'corregir', texto);
    });
    const autor =
      p.autor_id === null || p.esMia
        ? undefined
        : await base
            .selectFrom('usuario')
            .select('correo')
            .where('id', '=', p.autor_id)
            .executeTakeFirst();
    escribir(
      p,
      autor ? [autor.correo] : [],
      tr('Hay algo que corregir en «{titulo}»', { titulo: p.titulo }),
      [
        tr('{nombre} revisó tu propuesta del diagrama «{diagrama}» y pide cambios:', {
          nombre: usuario.nombre,
          diagrama: p.nombre,
        }),
        texto,
      ],
    );
    return respuesta.code(204).send();
  });

  /** Se aprueba lo que se vio: si algo cambió, hay que verlo antes. */
  app.post('/api/propuestas/:id/aprobar', async (peticion, respuesta) => {
    const { usuario, p: vista } = await abrir(peticion);
    const { revision, revisionDestino, texto } = leer(aprobacion, peticion.body);
    await enTurnos(vista, async () => {
      // Pudo perder el permiso, o terminar la propuesta, mientras esperaba su turno.
      const p = await exigir(vista.id, usuario.id);
      exigirRevision(p);
      const { destino, copia, contenido, choques } = await calcular(p);
      if (copia.revision !== revision || destino.revision !== revisionDestino) throw cambio();
      if (choques.length) {
        throw new ErrorApi(
          409,
          tr('Esta propuesta choca con el diagrama. Quien la hizo tiene que resolverlo.'),
        );
      }
      if (mismaEstructura(destino.contenido, contenido)) {
        throw new ErrorApi(409, tr('Esta propuesta ya no cambia nada.'));
      }
      const final = comprobar(p.motor, contenido);
      await documentos.guardar(p.destino, p.proyecto_id, destino, final, {
        envio: randomUUID(),
        aparte: true,
        nombre: p.titulo,
        ademas: async (tx, ahora) => {
          await tx
            .updateTable('diagrama')
            .set({ contenido: JSON.stringify(final), revision: copia.revision + 1 })
            .where('id', '=', p.id)
            .execute();
          // Lo que importa quedó en el historial del diagrama.
          await tx.deleteFrom('version_diagrama').where('diagrama_id', '=', p.id).execute();
          await tx
            .updateTable('propuesta')
            .set({
              estado: 'aprobada',
              aprobada_por: usuario.id,
              fecha_fin: ahora,
              partida: JSON.stringify(destino.contenido),
              elementos: JSON.stringify(
                cambiosEntre(p.motor, destino.contenido, final).map((d) => d.id),
              ),
            })
            .where('diagrama_id', '=', p.id)
            .execute();
          await anotar(tx, p.id, usuario.id, 'aprueba', texto);
        },
      });
      salas.avisar(p.id);
    });
    return respuesta.code(204).send();
  });

  const comprobar = (motor: Motor, c: ContenidoDiagrama) => {
    const leido = contenidoDiagrama.safeParse(c);
    if (!leido.success) {
      throw new ErrorApi(
        422,
        leido.error.issues[0]?.message ?? tr('Ese cambio no se puede aplicar.'),
      );
    }
    if (leido.data.motor && leido.data.motor !== motor) {
      throw new ErrorApi(422, tr('El motor de un diagrama no se puede cambiar.'));
    }
    return leido.data;
  };

  /** Trae a la propuesta lo que cambió en el diagrama, con lo que se eligió en cada choque. */
  app.post('/api/propuestas/:id/traer', async (peticion, respuesta) => {
    const { usuario, p: vista } = await abrir(peticion);
    const { revision, revisionDestino, elegidas } = leer(eleccionChoques, peticion.body);
    await enTurnos(vista, async () => {
      const p = await exigir(vista.id, usuario.id);
      exigirAutor(p);
      exigirAbierta(p);
      const { destino, copia, partida, choques } = await calcular(p);
      if (copia.revision !== revision || destino.revision !== revisionDestino) throw cambio();
      if (!choques.every((d) => Object.hasOwn(elegidas, d.id))) {
        throw new ErrorApi(400, tr('Elige con qué quedarte en cada choque.'));
      }
      const pedidas = Object.fromEntries(
        choques.map((d) => [d.id, elegidas[d.id] ?? 'diagrama'] as const),
      );
      const final = comprobar(
        p.motor,
        resolverChoques(p.motor, partida, destino.contenido, copia.contenido, pedidas),
      );
      const alDia = (tx: Kysely<Tablas>) =>
        tx
          .updateTable('propuesta')
          .set({ partida: JSON.stringify(destino.contenido) })
          .where('diagrama_id', '=', p.id)
          .execute();
      const guardado = await documentos.guardar(p.id, p.proyecto_id, copia, final, {
        envio: randomUUID(),
        aparte: true,
        ademas: async (tx) => {
          await alDia(tx);
        },
      });
      if (!guardado) await alDia(base);
    });
    return respuesta.code(204).send();
  });

  app.post('/api/propuestas/:id/cerrar', async (peticion, respuesta) => {
    const { usuario, p: vista } = await abrir(peticion);
    await enTurnos(vista, async () => {
      const p = await exigir(vista.id, usuario.id);
      if (!p.cierra) {
        throw new ErrorApi(403, tr('Solo la cierra quien la hizo o quien es dueño del proyecto.'));
      }
      exigirAbierta(p);
      const { destino, copia, partida, contenido, choques } = await calcular(p);
      // Se queda lo que se veía al cerrarla. Con choques no hay una sola respuesta: queda la copia.
      const queda = choques.length
        ? { partida, copia: copia.contenido }
        : { partida: destino.contenido, copia: contenido };
      await base.transaction().execute(async (tx) => {
        await tx
          .updateTable('propuesta')
          .set({
            estado: 'cerrada',
            fecha_fin: new Date().toISOString(),
            partida: JSON.stringify(queda.partida),
          })
          .where('diagrama_id', '=', p.id)
          .execute();
        await tx
          .updateTable('diagrama')
          .set({ contenido: JSON.stringify(queda.copia), revision: copia.revision + 1 })
          .where('id', '=', p.id)
          .execute();
        await tx.deleteFrom('version_diagrama').where('diagrama_id', '=', p.id).execute();
        await anotar(tx, p.id, usuario.id, 'cierra', '');
      });
      salas.avisar(p.id);
    });
    return respuesta.code(204).send();
  });

  app.put('/api/diagramas/:id/proteccion', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { protegido } = leer(proteccion, peticion.body);
    const { id } = await exigirOriginal(base, idDe(peticion), usuario.id, 'dueno');
    // En su turno: un cambio que ya iba en camino entra antes o se rechaza después.
    await salas.enTurno(id, () =>
      base
        .updateTable('diagrama')
        .set({ protegido: Number(protegido) })
        .where('id', '=', id)
        .execute(),
    );
    salas.avisar(id);
    return respuesta.code(204).send();
  });
}
