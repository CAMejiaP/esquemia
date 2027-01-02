import {
  type Comparacion,
  type ContenidoDiagrama,
  comparar,
  contenidoDiagrama,
  cuentaDeLectura,
  defectoCanonico,
  defectoDe,
  diagramaVacio,
  type FotoBase,
  fotoDe,
  generarCambios,
  generarScript,
  type Motor,
  type MotorConConexion,
  type MotorSql,
  nombreOracle,
  nombreSqlite,
  scriptPropuesta,
  sinCambios,
  type Tabla,
  tipoCanonico,
  versionesMinimas,
} from '@esquemia/nucleo';
import { describe, expect, test } from 'vitest';
import { type Cambio, filaDe } from '../../nucleo/test/casos-cambios.ts';
import { crearEntorno } from './ayuda.ts';
import {
  type BaseDePaso,
  comoSistema,
  consultarComo,
  crearDiagrama,
  enBaseDePaso,
  leerFoto,
  sinCrearBase,
} from './bases-reales.ts';

/** Las bases donde probar. Si no hay, el archivo queda con una prueba omitida que dice por qué. */
export function direccionesDe(variable: string): string[] {
  const direcciones = process.env[variable]?.split(',').filter(Boolean) ?? [];
  if (!direcciones.length) test.skip(`falta ${variable}`, () => {});
  return direcciones;
}

/** Lo que cambia, en pocas letras: así se entiende por qué falla una prueba. */
export function resumir({
  motor,
  nuevas,
  borradas,
  cambiadas,
  objetos,
  tipos,
}: Comparacion): string[] {
  return [
    ...tipos.nuevos.map((t) => `+ tipo ${t.nombre}`),
    ...tipos.sobran.map((t) => `- tipo ${t.nombre}`),
    ...tipos.cambian.map(({ antes, despues, contenido, nombre, comentario }) => {
      const siguen = new Set(despues.campos.map((p) => p.id));
      const sobran = antes.campos.filter((p) => !siguen.has(p.id));
      const demas = antes.campos.length - sobran.length === despues.campos.length;
      return contenido && sobran.length && demas && !nombre && !comentario
        ? `tipo ${despues.nombre} - ${sobran.map((p) => p.nombre)}`
        : `tipo ${JSON.stringify({ antes, despues })}`;
    }),
    ...objetos.nuevos.map((o) => `+ ${o.clase} ${o.nombre}`),
    ...objetos.sobran.map((o) => `- ${o.clase} ${o.nombre}`),
    ...objetos.ilegibles.map((o) => `? ${o.clase} ${o.nombre}`),
    ...objetos.cambian.map(
      ({ antes, despues }) => `${antes.clase} ${antes.nombre}:\n${antes.sql}\n=>\n${despues.sql}`,
    ),
    ...nuevas.map((t) => `+ ${t.nombre}`),
    ...borradas.map((t) => `- ${t.nombre}`),
    ...cambiadas.flatMap((t) => [
      ...(t.nombre ? [`${t.antes.nombre} => ${t.despues.nombre}`] : []),
      ...(t.madres.quitar.length || t.madres.poner.length
        ? [`${t.antes.nombre} hereda ${JSON.stringify(t.madres)}`]
        : []),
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
    test.for(Object.entries(casos))('queda igual al diagrama: %s', async ([, c], { skip }) => {
      await enBaseDePaso(motor, direccion, async (base) => {
        await crearDiagrama(motor, base, c).catch((e: Error) => {
          // Solo se omite lo que Esquemia ya avisa que pide una versión más nueva.
          const pide = versionesMinimas(motor, c).filter((v) => !v.enSilencio);
          // La imagen oficial no trae pgvector: para probarlo está la de pgvector.
          if (/extension "vector" is not available/.test(e.message)) skip(e.message);
          if (!pide.length) throw e;
          skip(`pide ${pide.map((v) => v.version).join(', ')}: ${e.message}`);
        });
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
        const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' }))
          .datos.id;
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
          const { id } = (
            await ana('POST', `/api/proyectos/${proyecto}/conexiones`, { ...datos, ...cambios })
          ).datos;
          return ana('POST', `/api/conexiones/${id}/leer`, { contrasena: null });
        };
        const bien = await leer({});
        expect(bien.estado, JSON.stringify(bien.datos)).toBe(200);
        expect(bien.datos).toHaveProperty(motor === 'mongodb' ? 'colecciones' : 'script');

        // El diagrama la recuerda, y al revisarla otra vez nadie ha cambiado nada.
        const { id: diagrama } = (
          await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'D', motor })
        ).datos;
        const [{ id: conexion }] = (await ana('GET', `/api/proyectos/${proyecto}/conexiones`)).datos
          .conexiones;
        const foto = fotoDe(motor, bien.datos, 'Prueba', diagramaVacio(motor));
        await ana('PUT', `/api/diagramas/${diagrama}/foto?conexion=${conexion}`, foto);
        const ruta = `/api/diagramas/${diagrama}/revision`;
        expect((await ana('PUT', ruta, { diaria: true })).estado).toBe(204);
        const revisada = await ana('POST', ruta, { contrasena: null });
        expect(revisada.datos).toMatchObject({
          revision: { conexion: { id: conexion }, diaria: true, enBase: 0, fallo: null },
        });
        expect(revisada.datos.revision.fecha > foto.fecha).toBe(true);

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
        if (motor === 'sqlserver' || motor === 'mysql') {
          // Con un certificado propio también se lee, si la persona lo acepta.
          expect((await leer({ cifrado: 'sin verificar' })).estado).toBe(200);
        }
        const cerrado = await leer({ puerto: 1 });
        expect(cerrado.datos.error).toContain(':1 no responde');
      } finally {
        await e.cerrar();
      }
    });
  });
}

const QUITAR_CUENTA: Record<MotorConConexion, (usuario: string, rol: string) => string> = {
  mysql: (x) => `DROP USER '${x}'@'%';`,
  mariadb: (x) => `DROP USER '${x}'@'%';`,
  postgresql: (x) => `DROP ROLE ${x};`,
  sqlserver: (x) => `DROP USER ${x}; DROP LOGIN ${x};`,
  oracle: (x) => `DROP USER ${x};`,
  mongodb: (x, rol) => `db.dropUser("${x}"); db.dropRole("${rol}");`,
};

/** La cuenta que Esquemia propone crear ve toda la estructura, y nada de lo que guardan las tablas. */
export function probarCuenta(motor: MotorConConexion, direcciones: string[], c: ContenidoDiagrama) {
  describe.each(direcciones)(
    `una cuenta que solo ve la estructura en ${motor}: %s`,
    (direccion) => {
      test('lee lo mismo que quien administra, y no lee datos', { timeout: 60_000 }, async () => {
        const diagrama = sinCrearBase(c);
        const usuario = `lectora_${Date.now()}`;
        const rol = `rol_${Date.now()}`;
        const contrasena = `Una'clave_"1`.replace(motor === 'oracle' ? /["']/g : '', '');
        await enBaseDePaso(motor, direccion, async (base) => {
          await crearDiagrama(motor, base, diagrama);
          const completa = await base.leer();
          const suya = cuentaDeLectura(motor, completa.base, contrasena)
            // El nombre de la base también empieza así.
            .replace(/(?<!`)\besquemia\b/g, usuario)
            .replace(/\bver_estructura\b/g, rol);
          const raiz = motor === 'oracle' ? await comoSistema(direccion) : base;
          await raiz.ejecutar(suya);
          const datos = {
            usuario,
            contrasena,
            esquema: motor === 'mongodb' ? completa.base : completa.esquema,
            // MySQL 8.4 no recibe una contraseña sin cifrar.
            cifrado: motor === 'mysql' ? ('sin verificar' as const) : ('no' as const),
          };
          try {
            const suyas = await base.leer(datos);
            const deMysql = /^(mysql|mariadb)$/.test(motor);
            if (c.objetos?.length && deMysql) {
              // Sin permiso para ver cómo están hechos, de los objetos queda el nombre y se avisa.
              const [toda, parcial] = [completa, suyas].map((x) =>
                fotoDe(motor, x, '', diagramaVacio(motor)),
              );
              const nombres = (f: typeof toda) => f?.contenido.tablas.map((t) => t.nombre);
              expect(nombres(parcial)).toEqual(nombres(toda));
              const avisos = parcial?.avisos.map((x) => x.mensaje).join('\n');
              const leidos = parcial?.contenido.objetos?.map((o) => o.nombre) ?? [];
              for (const o of c.objetos.filter((x) => !leidos.includes(x.nombre))) {
                // De las vistas dice cuántas son; de lo demás, que no se sabe.
                expect(avisos).toMatch(
                  o.clase === 'vista' ? /\d+ vistas?/ : /no se sabe si la base tiene funciones/,
                );
              }
            } else expect(suyas).toEqual({ ...completa, ...(deMysql && { sinRutinas: true }) });
            const [tabla] = diagrama.tablas;
            if (motor !== 'mongodb' && tabla) {
              const sql = `SELECT * FROM ${NOMBRAR[motor](tabla.nombre)}`;
              await expect(consultarComo(motor, direccion, completa, datos, sql)).rejects.toThrow(
                /denied|denegado|does not exist|insufficient|ORA-/i,
              );
            }
          } finally {
            await raiz.ejecutar(QUITAR_CUENTA[motor](usuario, rol));
            if (raiz !== base) await raiz.cerrar();
          }
        });
      });
    },
  );
}

const NOMBRAR: Record<MotorSql, (x: string) => string> = {
  mysql: (x) => `\`${x.replaceAll('`', '``')}\``,
  mariadb: (x) => `\`${x.replaceAll('`', '``')}\``,
  postgresql: (x) => `"${x.replaceAll('"', '""')}"`,
  sqlite: nombreSqlite,
  sqlserver: (x) => `[${x.replaceAll(']', ']]')}]`,
  oracle: nombreOracle,
};

/** Dos filas por tabla. Una tabla cuyas condiciones no lo dejen se queda sin ellas. */
async function llenar(motor: MotorSql, base: BaseDePaso, c: ContenidoDiagrama) {
  let faltan = c.tablas;
  for (let vuelta = 0; faltan.length && vuelta < 5; vuelta++) {
    const quedan: typeof faltan = [];
    for (const t of faltan) {
      try {
        for (const n of [1, 2]) await base.ejecutar(`${filaDe(motor, t, n, NOMBRAR[motor])};`);
      } catch {
        quedan.push(t);
      }
    }
    faltan = quedan;
  }
}

/** Las filas de una tabla con sus valores por id de campo. */
async function filasDe(motor: MotorSql, base: BaseDePaso, t: Tabla) {
  const filas = await base.consultar(
    // Una tabla de PostgreSQL también enseña las filas de las que heredan de ella.
    `SELECT * FROM ${motor === 'postgresql' ? 'ONLY ' : ''}${NOMBRAR[motor](t.nombre)}`,
  );
  // Solo PostgreSQL devuelve los nombres como son; lo demás llega en minúsculas.
  const clave = (nombre: string) => (motor === 'postgresql' ? nombre : nombre.toLowerCase());
  return filas.map((f) =>
    Object.fromEntries(t.campos.map((c) => [c.id, JSON.stringify(f[clave(c.nombre)])])),
  );
}

/** Un script vacío quiere decir que no hay nada que cambiar. */
const correr = async (base: BaseDePaso, script: string) => {
  if (script.replace(/^\s*--.*$/gm, '').trim()) await base.ejecutar(script);
};

/** Quita el `-- ` de lo que borra, como haría quien está seguro. */
export const activar = (script: string, marca = '--') => {
  const [, borrar = ''] = script.split(`${marca} Esto borra datos y no se puede deshacer:\n`);
  return borrar.replace(new RegExp(`^${marca} ?`, 'gm'), '');
};

/** Lo que el script de MySQL le pide hacer a quien usa una versión que no guarda las condiciones. */
const sinQuitarCondiciones = (script: string) =>
  script.replace(/ALTER TABLE `.+`\n( {2}DROP CHECK `.+`[,;]\n)+/g, '');

/**
 * Una base con filas tiene que quedar como el diagrama sin perder ninguna. Solo se admite que el
 * script falle por las filas si antes lo avisó.
 */
async function comprobarCambios(
  motor: MotorSql,
  direccion: string,
  crear: (base: BaseDePaso) => Promise<void>,
  antes: ContenidoDiagrama | null,
  cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama,
  /** Si está, los nombres salen de este script y no de la base. */
  desdeScript?: string,
) {
  await enBaseDePaso(motor, direccion, async (base) => {
    await crear(base);
    const primera = await leerFoto(motor, base, antes ?? diagramaVacio(motor));
    const partida = antes ?? primera.contenido;
    const despues = cambiar(partida);
    if (!antes) expect(sinCambios(comparar(motor, primera, despues))).toBe(false);
    await llenar(motor, base, partida);
    const foto = desdeScript
      ? fotoDe(motor, { script: desdeScript, base: '', esquema: '' }, 'script', partida)
      : await leerFoto(motor, base, despues, primera);
    const filas = new Map<string, Record<string, string>[]>();
    for (const t of foto.contenido.tablas) filas.set(t.id, await filasDe(motor, base, t));

    const { script: escrito, advertencias } = generarCambios(motor, foto, despues);
    const sinGuardar =
      motor === 'mysql' && (await leerFoto(motor, base, partida)).sinCondiciones && desdeScript;
    const script = sinGuardar ? sinQuitarCondiciones(escrito) : escrito;
    try {
      await correr(base, script);
    } catch (e) {
      if (!advertencias.length) throw new Error(`${(e as Error).message}\n${script}`);
      // Era por las filas: sin ellas tiene que funcionar.
      await enBaseDePaso(motor, direccion, async (vacia) => {
        await crear(vacia);
        const suya = desdeScript ? foto : await leerFoto(motor, vacia, despues, primera);
        const otro = desdeScript ? script : generarCambios(motor, suya, despues).script;
        await correr(vacia, otro).catch((e) => {
          throw new Error(`Sin filas: ${e.message}\n${otro}`);
        });
        await comprobar(vacia, suya, otro);
      });
      return;
    }
    await comprobar(base, foto, script);

    async function comprobar(donde: BaseDePaso, inicial: FotoBase, script: string) {
      const nueva = await leerFoto(motor, donde, despues, { ...inicial, contenido: despues });
      // Lo que se avisa que el script no puede cambiar se queda como estaba.
      const fijo = advertencias.some((a) => /empieza a numerarse solo/.test(a.mensaje));
      const cambiable = (x: string) => !fijo || !/ \(autoincremento\) /.test(x);
      const falta = resumir(comparar(motor, nueva, despues))
        .filter((x) => !/^- |^.+ - \w/.test(x))
        .filter(cambiable);
      expect(falta, script).toEqual([]);
      if (donde === base) {
        for (const t of nueva.contenido.tablas) {
          const suyas = filas.get(t.id);
          if (!suyas) continue;
          const ahora = await filasDe(motor, donde, t);
          expect(ahora.length, `${t.nombre}\n${script}`).toBe(suyas.length);
          const viejos = foto.contenido.tablas.find((x) => x.id === t.id)?.campos ?? [];
          for (const c of viejos) {
            const otro = t.campos.find((x) => x.id === c.id);
            if (!otro) continue;
            const valores = (x: typeof ahora) => x.map((f) => f[c.id]).sort();
            const canonico = tipoCanonico(motor, otro);
            if (canonico !== tipoCanonico(motor, c) || c.tipo === 'compuesto') {
              // Escritos de otra forma, pero ninguno se pierde.
              const llenos = (x: typeof ahora) => valores(x).filter((v) => v !== 'null').length;
              expect(llenos(ahora), `${t.nombre}.${c.nombre}\n${script}`).toBe(llenos(suyas));
              continue;
            }
            expect(valores(ahora), `${t.nombre}.${c.nombre}\n${script}`).toEqual(valores(suyas));
          }
        }
      }
      await correr(donde, activar(script)).catch((e) => {
        throw new Error(`Al borrar: ${e.message}\n${script}`);
      });
      const final = await leerFoto(motor, donde, despues, nueva);
      expect(resumir(comparar(motor, final, despues)).filter(cambiable), script).toEqual([]);
      expect(generarCambios(motor, final, despues).script).toBe('');
    }
  });
}

/** De un diagrama a otro. */
export function probarCambios(
  motor: MotorSql,
  direcciones: string[],
  casos: Record<string, Cambio>,
  { desdeScript = false } = {},
) {
  const titulo = desdeScript ? 'cambiar desde su script una base' : 'cambiar una base';
  describe.each(direcciones)(`${titulo} de ${motor}: %s`, (direccion) => {
    test.for(Object.entries(casos))('%s', { timeout: 60_000 }, async ([, [a, b]], { skip }) => {
      const [antes, despues] = [sinCrearBase(a), sinCrearBase(b)];
      const crear = async (base: BaseDePaso) => {
        if (antes.tablas.length) await crearDiagrama(motor, base, antes);
      };
      const script = desdeScript ? generarScript(motor, antes) || ' ' : undefined;
      await comprobarCambios(motor, direccion, crear, antes, () => despues, script).catch(
        async (e) => {
          // Algunas versiones no tienen algún tipo o función: ahí tampoco se podría crear de cero.
          for (const c of [antes, despues].filter((c) => c.tablas.length)) {
            await enBaseDePaso(motor, direccion, (base) => crearDiagrama(motor, base, c)).catch(
              (e: Error) => skip(e.message),
            );
          }
          throw e;
        },
      );
    });
  });
}

/** De una base que no creó Esquemia a su diagrama con algún cambio. */
export function probarCambiosDesde(
  motor: MotorSql,
  direcciones: string[],
  casos: Record<string, [script: string, cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama]>,
) {
  describe.each(direcciones)(`cambiar una base ajena de ${motor}: %s`, (direccion) => {
    test.for(Object.entries(casos))(
      '%s',
      { timeout: 60_000 },
      async ([, [script, cambiar]], { skip }) => {
        const crear = (b: BaseDePaso) =>
          b.ejecutar(script).catch((e: Error) => {
            // Una versión que todavía no tiene ese tipo, como MariaDB 10.6 con UUID.
            if (/^Unknown data type/.test(e.message)) skip(e.message);
            throw e;
          });
        await comprobarCambios(motor, direccion, crear, null, cambiar);
      },
    );
  });
}

/** El script que se revisa en una propuesta, sin haber leído la base: lo que falta sale del diagrama. */
export function probarPropuestas(
  motor: Motor,
  direcciones: string[],
  casos: Record<string, Cambio>,
) {
  describe.each(direcciones)(`aplicar una propuesta en ${motor}: %s`, (direccion) => {
    test.for(Object.entries(casos))('%s', { timeout: 60_000 }, async ([, [a, b]], { skip }) => {
      const [antes, despues] = [sinCrearBase(a), sinCrearBase(b)];
      const { script: escrito } = scriptPropuesta(
        { motor, nombre: 'Tienda' },
        null,
        antes,
        despues,
        false,
      );
      if (!escrito) return skip('no cambia nada en la base');
      await enBaseDePaso(motor, direccion, async (base) => {
        if (antes.tablas.length) await crearDiagrama(motor, base, antes);
        const sinGuardar = motor === 'mysql' && (await leerFoto(motor, base, antes)).sinCondiciones;
        const script = sinGuardar ? sinQuitarCondiciones(escrito) : escrito;
        const marca = motor === 'mongodb' ? '//' : '--';
        await base.ejecutar(script).catch(async (e: Error) => {
          // Lo que esa base tampoco acepta al crearla de cero no es culpa del script.
          await enBaseDePaso(motor, direccion, (b) => crearDiagrama(motor, b, despues)).catch(
            (e: Error) => skip(e.message),
          );
          throw new Error(`${e.message}\n${script}`);
        });
        const borrar = activar(script, marca);
        if (borrar.trim()) await base.ejecutar(borrar);
        const foto = await leerFoto(motor, base, despues);
        expect(resumir(comparar(motor, foto, despues)), script).toEqual([]);
      });
    });
  });
}
