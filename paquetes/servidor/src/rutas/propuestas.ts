import { randomUUID } from 'node:crypto';
import {
  aplicacion,
  aprobacion,
  type ClaseComentario,
  type ContenidoDiagrama,
  cambiosEntre,
  cierre,
  comentarioNuevo,
  contenidoDiagrama,
  type EnsayoPropuesta,
  eleccionChoques,
  ensayoHecho,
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
import { type Kysely, sql, type Transaction } from 'kysely';
import {
  aLaVista,
  alAlcance,
  exigirOriginal,
  exigirProyecto,
  puedeAprobar,
  rolDe,
} from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import type { Tablas } from '../base.ts';
import type { Guardado } from '../documentos.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { leToca, llegoALaBase, miAbierta, type Vistos, yaEstabaEnLaBase } from '../propuestas.ts';
import { HORA, Limitador } from '../seguridad.ts';
import { anotarVersion } from '../versiones.ts';

/** De cada persona en un diagrama: las que otra todavía no envía no se ven, y no deben estorbar. */
const MAXIMO_ABIERTAS = 50;
const MAXIMO_COMENTARIOS = 1000;

export function rutasPropuestas(
  app: FastifyInstance,
  { base, sesiones, documentos, servicios, cupos }: Contexto,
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
      .where(aLaVista(usuarioId))
      .select(['proyecto.id as proyecto_id', 'proyecto.nombre as proyecto_nombre'])
      .select(['proyecto.usuario_id as dueno_id', 'miembro.rol as rol_miembro', 'miembro.aprueba'])
      .select(['diagrama.propuesta_de', 'destino.nombre', 'destino.motor'])
      .select(['propuesta.diagrama_id', 'propuesta.autor_id', 'propuesta.titulo'])
      .select(['propuesta.estado', 'propuesta.en_base', 'propuesta.elementos'])
      .select(['propuesta.fecha_fin', 'propuesta.fecha_modificacion', 'propuesta.motivo'])
      .select(['propuesta.ensayo_por', 'propuesta.ensayo_fecha', 'propuesta.ensayo_bien'])
      .select(['propuesta.ensayo_revision', 'propuesta.ensayo_revision_destino'])
      .select(['propuesta.ensayo_foto'])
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
      // También lo suyo: queda anotado que nadie más lo revisó.
      puede: puedeAprobar(rol, fila.aprueba),
      cierra: rol === 'dueno' || (esMia && rol !== 'lector'),
    };
  };
  type Fila = Awaited<ReturnType<typeof exigir>>;

  /** Lo que ocupa va a la cuenta del dueño del proyecto. */
  const conCupo = <T>(proyecto: number, cambiar: (tx: Transaction<Tablas>) => Promise<T>) =>
    base.transaction().execute((tx) => cupos.cuidar(tx, proyecto, () => cambiar(tx)));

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

  /** Cuándo se leyó la base de un diagrama. */
  const fechaDeFoto = async (diagrama: number) => {
    const fila = await base
      .selectFrom('foto_base')
      .select(sql<string | null>`json_extract(contenido, '$.fecha')`.as('fecha'))
      .where('diagrama_id', '=', diagrama)
      .executeTakeFirst();
    return fila?.fecha ?? null;
  };

  /** Si el script de ahora es el que se ensayó. */
  const sigueEnsayada = async (p: Fila, revision: number, revisionDestino: number) =>
    p.ensayo_revision === revision &&
    // Lo aprobado ya no cambia, aunque el diagrama siga cambiando.
    (!estaAbierta(p.estado) || p.ensayo_revision_destino === revisionDestino) &&
    p.ensayo_foto === (await fechaDeFoto(p.destino));

  const ensayoDe = async (p: Fila, revision: number, revisionDestino: number) => {
    if (!p.ensayo_fecha) return null;
    const quien =
      p.ensayo_por === null
        ? undefined
        : await base
            .selectFrom('usuario')
            .select(['id', 'nombre'])
            .where('id', '=', p.ensayo_por)
            .executeTakeFirst();
    return {
      persona: quien ?? null,
      fecha: p.ensayo_fecha,
      bien: !!p.ensayo_bien,
      vigente: await sigueEnsayada(p, revision, revisionDestino),
    };
  };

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
    const { enviar, direccion } = servicios;
    for (const correo of para) {
      enviar?.({
        para: correo,
        asunto,
        texto: [
          ...parrafos.filter(Boolean),
          tr('Ábrela aquí: {urlPublica}/propuestas/{id}', { urlPublica: direccion, id: p.id }),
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

  app.post('/api/diagramas/:id/propuestas', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { seguir } = leer(propuestaNueva, peticion.body);
    const { id: original } = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    // En su turno: dos pestañas que empiezan a la vez siguen en la misma.
    return salas.enTurno(original, async () => {
      const d = await exigirOriginal(base, original, usuario.id, 'editor');
      const abierta = seguir ? await miAbierta(base, d.id, usuario.id) : null;
      if (abierta !== null) return { id: abierta, nueva: false };
      const { cuantas } = await base
        .selectFrom('propuesta')
        .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
        .select((e) => e.fn.countAll<number>().as('cuantas'))
        .where('diagrama.propuesta_de', '=', d.id)
        .where('propuesta.autor_id', '=', usuario.id)
        .where('propuesta.estado', 'in', ['borrador', 'revision', 'cambios'])
        .executeTakeFirstOrThrow();
      if (cuantas >= MAXIMO_ABIERTAS) {
        throw new ErrorApi(
          409,
          tr('Ya tienes demasiadas propuestas abiertas en este diagrama. Cierra alguna.'),
        );
      }
      const { contenido: partida } = await documentos.leer(d.id);
      const ahora = new Date().toISOString();
      const id = await conCupo(d.proyecto_id, async (tx) => {
        const copia = await tx
          .insertInto('diagrama')
          .values({
            proyecto_id: d.proyecto_id,
            nombre: d.nombre,
            motor: d.motor,
            contenido: JSON.stringify(partida),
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
        return copia.id;
      });
      respuesta.code(201);
      return { id, nueva: true };
    });
  });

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
      ensayo: await ensayoDe(p, copia.revision, destino.revision),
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
    await conCupo(p.proyecto_id, async (tx) => {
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

  /**
   * Anota quién ensayó el script y cómo salió. Se ensaya en el navegador o en el laboratorio, y esto lo
   * dice quien lo hizo: informa a los demás, pero no da ni quita ningún permiso.
   */
  app.post('/api/propuestas/:id/ensayo', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const { revision, revisionDestino, foto, bien } = leer(ensayoHecho, peticion.body);
    if (p.rol === 'lector') throw new ErrorApi(403, tr('No puedes ensayar en este proyecto.'));
    if (!limitador.intentar(`ensayo:${usuario.id}`, 200, HORA)) throw demasiadas();
    const [destino, copia] = [await documentos.leer(p.destino), await documentos.leer(p.id)];
    if (
      copia.revision !== revision ||
      (estaAbierta(p.estado) && destino.revision !== revisionDestino) ||
      (await fechaDeFoto(p.destino)) !== foto
    ) {
      throw cambio();
    }
    const fecha = new Date().toISOString();
    await base
      .updateTable('propuesta')
      .set({
        ensayo_por: usuario.id,
        ensayo_fecha: fecha,
        ensayo_bien: Number(bien),
        ensayo_revision: revision,
        ensayo_revision_destino: revisionDestino,
        ensayo_foto: foto,
      })
      .where('diagrama_id', '=', p.id)
      .execute();
    salas.avisar(p.id);
    const persona = { id: usuario.id, nombre: usuario.nombre };
    const hecho: EnsayoPropuesta = { persona, fecha, bien, vigente: true };
    return respuesta.code(201).send(hecho);
  });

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
    await conCupo(p.proyecto_id, (tx) => anotar(tx, p.id, usuario.id, 'comenta', texto, sobre));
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
    salas.avisar(p.id);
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

  /** Pasa la propuesta al diagrama. Solo lo que se vio: si algo cambió, hay que verlo antes. */
  const llevar = async (
    vista: Fila,
    usuario: { id: number; nombre: string },
    { revision, revisionDestino }: { revision: number; revisionDestino: number },
    texto: string,
    permitir: (p: Fila) => void,
  ) => {
    await enTurnos(vista, async () => {
      // Pudo perder el permiso, o terminar la propuesta, mientras esperaba su turno.
      const p = await exigir(vista.id, usuario.id);
      permitir(p);
      const titulo = p.titulo || tr('Cambios de {nombre}', { nombre: usuario.nombre });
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
      const elementos = cambiosEntre(p.motor, destino.contenido, final).map((d) => d.id);
      const ensayada = await sigueEnsayada(p, copia.revision, destino.revision);
      await documentos.guardar(p.destino, p.proyecto_id, destino, final, {
        envio: randomUUID(),
        aparte: true,
        nombre: titulo.slice(0, 120),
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
              titulo,
              aprobada_por: usuario.id,
              fecha_fin: ahora,
              partida: JSON.stringify(destino.contenido),
              elementos: JSON.stringify(elementos),
              ensayo_revision: ensayada ? copia.revision + 1 : null,
            })
            .where('diagrama_id', '=', p.id)
            .execute();
          await anotar(tx, p.id, usuario.id, 'aprueba', texto);
        },
      });
      if (await yaEstabaEnLaBase(base, p.destino, elementos)) {
        await base
          .updateTable('propuesta')
          .set({ en_base: 1 })
          .where('diagrama_id', '=', p.id)
          .execute();
      }
      salas.avisar(p.id);
      await ponerAlDia(p.destino);
    });
  };

  /**
   * El diagrama cambió: las demás copias reciben lo nuevo sin perder lo suyo. Las que chocan esperan a
   * que quien las hizo elija. Se llama en el turno del diagrama.
   */
  const ponerAlDia = async (destino: number) => {
    const copias = await base
      .selectFrom('propuesta')
      .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
      .select(['diagrama.id', 'diagrama.motor', 'diagrama.proyecto_id'])
      .where('diagrama.propuesta_de', '=', destino)
      .where('propuesta.estado', 'in', ['borrador', 'revision', 'cambios'])
      .execute();
    const actual = (await documentos.leer(destino)).contenido;
    for (const c of copias) {
      try {
        await salas.enTurno(c.id, async () => {
          const copia = await documentos.leer(c.id);
          const partida = await partidaDe(c.id);
          if (mismaEstructura(partida, actual)) return;
          const { contenido, choques } = juntar(c.motor, partida, actual, copia.contenido);
          if (choques.length) return;
          await cambiarPartida(c, copia, comprobar(c.motor, contenido), actual);
        });
      } catch (error) {
        // Lo aprobado ya está hecho: esa copia se puede poner al día a mano.
        app.log.error(error, tr('No se pudo poner al día una propuesta'));
      }
      salas.avisar(c.id);
    }
  };

  /** Guarda una copia que ahora parte de otro diagrama. */
  const cambiarPartida = async (
    { id, proyecto_id }: { id: number; proyecto_id: number },
    copia: Guardado,
    contenido: ContenidoDiagrama,
    partida: ContenidoDiagrama,
  ) => {
    const alDia = async (tx: Kysely<Tablas>) => {
      await tx
        .updateTable('propuesta')
        .set({ partida: JSON.stringify(partida) })
        .where('diagrama_id', '=', id)
        .execute();
    };
    const guardado = await documentos.guardar(id, proyecto_id, copia, contenido, {
      envio: randomUUID(),
      aparte: true,
      ademas: alDia,
    });
    if (!guardado) await conCupo(proyecto_id, alDia);
  };

  app.post('/api/propuestas/:id/aprobar', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const { texto, ...visto } = leer(aprobacion, peticion.body);
    await llevar(p, usuario, visto, texto, exigirRevision);
    return respuesta.code(204).send();
  });

  /** Quien puede aprobar aplica lo suyo sin enviárselo a nadie. Queda anotado. */
  app.post('/api/propuestas/:id/aplicar', async (peticion, respuesta) => {
    const { usuario, p } = await abrir(peticion);
    const visto = leer(aplicacion, peticion.body);
    await llevar(p, usuario, visto, '', (p) => {
      exigirAutor(p);
      exigirAbierta(p);
      if (!p.puede) throw new ErrorApi(403, tr('No puedes aprobar en este proyecto.'));
    });
    return respuesta.code(204).send();
  });

  /** Vuelve a ser un borrador, que solo ve quien la hizo. */
  app.post('/api/propuestas/:id/retirar', async (peticion, respuesta) => {
    const { usuario, p: vista } = await abrir(peticion);
    await enTurnos(vista, async () => {
      const p = await exigir(vista.id, usuario.id);
      exigirAutor(p);
      if (p.estado !== 'revision') {
        throw new ErrorApi(409, tr('Esta propuesta no está en revisión.'));
      }
      await base.transaction().execute(async (tx) => {
        await tx
          .updateTable('propuesta')
          .set({ estado: 'borrador', fecha_modificacion: new Date().toISOString() })
          .where('diagrama_id', '=', p.id)
          .execute();
        await tx.deleteFrom('propuesta_revisor').where('propuesta_id', '=', p.id).execute();
      });
    });
    salas.avisar(vista.id);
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
      await cambiarPartida(p, copia, final, destino.contenido);
    });
    salas.avisar(vista.id);
    return respuesta.code(204).send();
  });

  /** La que nunca se envió se borra: nadie más supo de ella. */
  app.post('/api/propuestas/:id/cerrar', async (peticion): Promise<{ borrada: boolean }> => {
    const { usuario, p: vista } = await abrir(peticion);
    const { vacia } = leer(cierre, peticion.body);
    return enTurnos(vista, async () => {
      const p = await exigir(vista.id, usuario.id);
      if (!p.cierra) {
        throw new ErrorApi(403, tr('Solo la cierra quien la hizo o quien es dueño del proyecto.'));
      }
      exigirAbierta(p);
      const { destino, copia, partida, contenido, choques } = await calcular(p);
      if (vacia && (choques.length || !mismaEstructura(destino.contenido, contenido))) {
        throw new ErrorApi(409, tr('Esta propuesta sí cambia algo.'));
      }
      const enviada = await base
        .selectFrom('propuesta_comentario')
        .select('id')
        .where('propuesta_id', '=', p.id)
        .where('clase', '=', 'pide')
        .limit(1)
        .executeTakeFirst();
      if (!enviada) {
        await base.deleteFrom('diagrama').where('id', '=', p.id).execute();
        salas.avisar(p.id);
        return { borrada: true };
      }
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
      return { borrada: false };
    });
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
