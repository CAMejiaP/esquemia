import { type Espacio, tr } from '@esquemia/nucleo';
import { type Kysely, sql } from 'kysely';
import type { Base, Tablas } from './base.ts';
import type { ConfigPublica } from './config.ts';
import { ErrorApi } from './errores.ts';
import { DIA } from './seguridad.ts';

/** Lo que cuesta guardar una fila, aunque esté vacía. Sin esto, crear miles saldría gratis. */
const FILA = 1024;

type Limites = Pick<ConfigPublica, 'espacioPorCuenta' | 'maximoCuentas'>;

/** Cuánto ocupa cada cuenta y cuántas caben. Lo de un proyecto lo paga siempre su dueño. */
export class Cupos {
  readonly #base: Base;
  readonly #limites: Limites;

  constructor(base: Base, limites: Limites) {
    this.#base = base;
    this.#limites = limites;
  }

  async espacio(usuarioId: number): Promise<Espacio> {
    return {
      usado: await usadoPor(this.#base, usuarioId),
      maximo: this.#limites.espacioPorCuenta,
    };
  }

  /**
   * Hace un cambio en un proyecto y comprueba que quepa en la cuenta de su dueño. Si no cabe, primero
   * cede el historial más viejo; si ni así, falla. Va dentro de una transacción, que se deshace.
   */
  async cuidar<T>(tx: Kysely<Tablas>, proyectoId: number, cambiar: () => Promise<T>): Promise<T> {
    if (this.#limites.espacioPorCuenta === null) return cambiar();
    const { usuario_id } = await tx
      .selectFrom('proyecto')
      .select('usuario_id')
      .where('id', '=', proyectoId)
      .executeTakeFirstOrThrow();
    return this.cuidarCuenta(tx, usuario_id, cambiar);
  }

  async cuidarCuenta<T>(
    tx: Kysely<Tablas>,
    usuarioId: number,
    cambiar: () => Promise<T>,
    /** Falso cuando el cambio lo hace otra persona: no le puede costar su historial. */
    cede = true,
  ): Promise<T> {
    const maximo = this.#limites.espacioPorCuenta;
    if (maximo === null) return cambiar();
    const antes = await usadoPor(tx, usuarioId);
    const hecho = await cambiar();
    const ahora = await usadoPor(tx, usuarioId);
    // Quien ya estaba pasado puede seguir quitando cosas.
    const permitido = Math.max(maximo, antes);
    if (ahora <= permitido) return hecho;
    const librado = cede ? await aligerar(tx, usuarioId, ahora - maximo) : 0;
    if (ahora - librado > permitido) {
      throw new ErrorApi(
        413,
        tr(
          'Esto no cabe: cada cuenta tiene {maximo} MB. Borra diagramas o proyectos que no uses.',
          {
            maximo: maximo / 1024 / 1024,
          },
        ),
      );
    }
    return hecho;
  }

  /** `verificar`: si se confirman los correos, solo ocupan lugar las cuentas confirmadas. */
  async hayLugar(verificar: boolean, en: Kysely<Tablas> = this.#base): Promise<boolean> {
    const maximo = this.#limites.maximoCuentas;
    if (maximo === null) return true;
    const { cuantas } = await en
      .selectFrom('usuario')
      .select((e) => e.fn.countAll<number>().as('cuantas'))
      .$if(verificar, (q) =>
        q.where((e) => e.or([e('correo_verificado', '=', 1), e('es_administrador', '=', 1)])),
      )
      .executeTakeFirstOrThrow();
    return cuantas < maximo;
  }

  async exigirLugar(en: Kysely<Tablas>, verificar: boolean) {
    if (!(await this.hayLugar(verificar, en))) {
      throw new ErrorApi(403, tr('Por ahora no caben más cuentas.'));
    }
  }

  /** Los registros que nadie confirmó ni usó. Solo donde las cuentas tienen un tope. */
  async borrarSinConfirmar() {
    if (this.#limites.maximoCuentas === null) return;
    const ahora = new Date().toISOString();
    await this.#base
      .deleteFrom('usuario')
      .where('correo_verificado', '=', 0)
      .where('es_administrador', '=', 0)
      .where('conecta_bases', '=', 0)
      .where('ldap_id', 'is', null)
      .where('fecha_creacion', '<', new Date(Date.now() - 2 * DIA).toISOString())
      .where((e) =>
        e.not(
          e.or([
            e('id', 'in', e.selectFrom('proyecto').select('usuario_id')),
            e('id', 'in', e.selectFrom('miembro').select('usuario_id')),
            // Todavía puede abrir el enlace, si volvió a registrarse.
            e(
              'id',
              'in',
              e
                .selectFrom('token_correo')
                .select('usuario_id')
                .where('fecha_expiracion', '>', ahora),
            ),
          ]),
        ),
      )
      .execute();
  }
}

/** `octet_length` no lee el texto, solo cuánto mide: se puede preguntar en cada cambio. */
async function usadoPor(en: Kysely<Tablas>, usuarioId: number): Promise<number> {
  const { rows } = await sql<{ usado: number }>`
    WITH suyos AS MATERIALIZED (
      SELECT d.id FROM diagrama AS d JOIN proyecto AS p ON p.id = d.proyecto_id
      WHERE p.usuario_id = ${usuarioId}
    )
    SELECT coalesce(sum(bytes + ${FILA}), 0) AS usado FROM (
      SELECT octet_length(nombre) + coalesce(octet_length(descripcion), 0) AS bytes
        FROM proyecto WHERE usuario_id = ${usuarioId}
      UNION ALL SELECT octet_length(contenido) FROM diagrama WHERE id IN suyos
      UNION ALL SELECT octet_length(contenido) FROM version_diagrama WHERE diagrama_id IN suyos
      UNION ALL SELECT octet_length(contenido) FROM foto_base WHERE diagrama_id IN suyos
      UNION ALL SELECT coalesce(octet_length(foto), 0) FROM revision_base WHERE diagrama_id IN suyos
      UNION ALL SELECT octet_length(partida) + octet_length(elementos) + octet_length(motivo)
        FROM propuesta WHERE diagrama_id IN suyos
      UNION ALL SELECT octet_length(texto) FROM propuesta_comentario WHERE propuesta_id IN suyos
    )`.execute(en);
  return rows[0]?.usado ?? 0;
}

/**
 * Borra versiones viejas hasta librar esos bytes, o hasta donde se pueda. Quedan las que tienen nombre
 * y la última de cada diagrama, que es como está ahora.
 */
async function aligerar(tx: Kysely<Tablas>, usuarioId: number, sobra: number): Promise<number> {
  const { rows } = await sql<{ id: number; bytes: number }>`
    SELECT v.id, octet_length(v.contenido) + ${FILA} AS bytes
    FROM version_diagrama AS v
    JOIN diagrama AS d ON d.id = v.diagrama_id JOIN proyecto AS p ON p.id = d.proyecto_id
    WHERE p.usuario_id = ${usuarioId} AND v.nombre IS NULL
      AND EXISTS (SELECT 1 FROM version_diagrama AS w
        WHERE w.diagrama_id = v.diagrama_id AND w.id > v.id)
    ORDER BY v.id`.execute(tx);
  let librados = 0;
  for (const { id, bytes } of rows) {
    if (librados >= sobra) break;
    await tx.deleteFrom('version_diagrama').where('id', '=', id).execute();
    librados += bytes;
  }
  return librados;
}
