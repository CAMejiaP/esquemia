import { tr } from '@esquemia/nucleo';
import { tieneProyectos } from './acceso.ts';
import type { Base } from './base.ts';
import type { Directorio, Persona } from './directorio.ts';
import { ErrorApi } from './errores.ts';
import { dejarFuera } from './sesiones.ts';

/**
 * Los grupos dan su nivel y solo quitan el que dieron: quien lo recibió en Esquemia lo conserva
 * aunque no esté en el grupo.
 */
async function aplicarNivel(
  base: Base,
  usuarioId: number,
  { administra, conecta }: Pick<Persona, 'administra' | 'conecta'>,
) {
  await base
    .updateTable('usuario')
    .set({ es_administrador: administra ? 1 : 0, ldap_administra: administra ? 1 : 0 })
    .where('id', '=', usuarioId)
    .where(administra ? 'es_administrador' : 'ldap_administra', '=', administra ? 0 : 1)
    .execute();
  await base
    .updateTable('usuario')
    .set({ conecta_bases: conecta ? 1 : 0, ldap_conecta: conecta ? 1 : 0 })
    .where('id', '=', usuarioId)
    .where(conecta ? 'conecta_bases' : 'ldap_conecta', '=', conecta ? 0 : 1)
    .execute();
}

const NINGUNO = { administra: false, conecta: false };

/** Devuelve la cuenta de quien ya demostró ser esa persona, y la crea la primera vez. */
export function entrarConDirectorio(base: Base, persona: Persona, seVerifica: boolean) {
  return base.transaction().execute(async (tx) => {
    const delCorreo = persona.correo
      ? await tx
          .selectFrom('usuario')
          .selectAll()
          .where('correo', '=', persona.correo)
          .executeTakeFirst()
      : undefined;
    const suya = await tx
      .selectFrom('usuario')
      .selectAll()
      .where('ldap_id', '=', persona.id)
      .executeTakeFirst();

    let id = suya?.id;
    if (suya) {
      if (suya.hash_contrasena === null && persona.correo && !delCorreo) {
        await tx
          .updateTable('usuario')
          .set({ correo: persona.correo })
          .where('id', '=', suya.id)
          .execute();
      }
    } else {
      if (!(await tx.selectFrom('usuario').select('id').limit(1).executeTakeFirst())) {
        throw new ErrorApi(
          409,
          tr(
            'Esta instalación está vacía. Crea primero la cuenta administradora, con su propia contraseña.',
          ),
        );
      }
      if (!persona.correo) {
        throw new ErrorApi(
          403,
          tr(
            'Tu usuario no tiene un correo en el directorio de tu organización. Pide que se lo agreguen.',
          ),
        );
      }
      if (delCorreo) {
        // Igual que al registrarse: un registro sin confirmar ni usar no reserva el correo.
        const enUso =
          delCorreo.correo_verificado ||
          delCorreo.es_administrador ||
          delCorreo.conecta_bases ||
          delCorreo.ldap_id !== null ||
          (await tieneProyectos(tx, delCorreo.id));
        if (!seVerifica || enUso) {
          // No se une sola: bastaría poner el correo de otra persona para entrar en su cuenta.
          throw new ErrorApi(
            409,
            delCorreo.hash_contrasena === null
              ? tr(
                  'Otro usuario del directorio ya usa tu correo en Esquemia. Avisa a quien administra Esquemia.',
                )
              : tr(
                  'Ya hay una cuenta de Esquemia con tu correo. Entra con la contraseña de esa cuenta y únela a tu usuario en Tu cuenta.',
                ),
          );
        }
        await tx.deleteFrom('usuario').where('id', '=', delCorreo.id).execute();
      }
      const nueva = await tx
        .insertInto('usuario')
        .values({
          nombre: persona.nombre || persona.correo,
          correo: persona.correo,
          hash_contrasena: null,
          correo_verificado: 1,
          ldap_id: persona.id,
          fecha_creacion: new Date().toISOString(),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      id = nueva.id;
    }

    await aplicarNivel(tx, id as number, persona);
    return tx
      .selectFrom('usuario')
      .selectAll()
      .where('id', '=', id as number)
      .executeTakeFirstOrThrow();
  });
}

/** Permite entrar con el directorio a una cuenta que ya tiene contraseña. */
export function unirADirectorio(base: Base, usuarioId: number, persona: Persona) {
  return base.transaction().execute(async (tx) => {
    const otra = await tx
      .selectFrom('usuario')
      .select('id')
      .where('ldap_id', '=', persona.id)
      .where('id', '!=', usuarioId)
      .executeTakeFirst();
    if (otra) {
      throw new ErrorApi(409, tr('Ese usuario ya entra en otra cuenta de Esquemia.'), 'usuario');
    }
    await tx
      .updateTable('usuario')
      .set({ ldap_id: persona.id })
      .where('id', '=', usuarioId)
      .execute();
    await aplicarNivel(tx, usuarioId, persona);
  });
}

/**
 * Pone al día a quienes tienen una sesión abierta o una clave: a quien ya no está activo en el
 * directorio se le quitan, salvo que su cuenta tenga contraseña propia.
 */
export async function repasarCuentas(base: Base, directorio: Directorio) {
  const cuentas = await base
    .selectFrom('usuario')
    .select(['id', 'ldap_id', 'hash_contrasena'])
    .where((e) =>
      e.or([
        e('id', 'in', e.selectFrom('sesion').select('usuario_id')),
        e('id', 'in', e.selectFrom('clave_mcp').select('usuario_id')),
      ]),
    )
    .where('ldap_id', 'is not', null)
    .execute();
  for (const { id, ldap_id, hash_contrasena } of cuentas) {
    const persona = await directorio.buscarPorId(ldap_id as string);
    await aplicarNivel(base, id, persona ?? NINGUNO);
    if (!persona && hash_contrasena === null) {
      await dejarFuera(base, id);
    }
  }
}
