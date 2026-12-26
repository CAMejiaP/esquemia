import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { revisarObjetos } from '../revision-objetos.ts';
import { type Comparacion, comparar } from './comparar.ts';
import { sinCrudosPeligrosos } from './crudos.ts';
import type { FotoBase } from './foto.ts';
import { cambiosMongo } from './mongo.ts';
import { cambiosMysql } from './mysql.ts';
import { cambiosOracle } from './oracle.ts';
import { comentar, type ScriptCambios } from './plan.ts';
import { cambiosPostgres } from './postgres.ts';
import { cambiosSqlite } from './sqlite.ts';
import { cambiosSqlserver } from './sqlserver.ts';

const GENERADORES: Record<Motor, (cmp: Comparacion) => ScriptCambios> = {
  mysql: cambiosMysql,
  mariadb: cambiosMysql,
  postgresql: cambiosPostgres,
  sqlserver: cambiosSqlserver,
  oracle: cambiosOracle,
  sqlite: cambiosSqlite,
  mongodb: cambiosMongo,
};

/** El diagrama sin las vistas y rutinas que no pueden ir en un script, y cuáles eran. */
function sinErrores(motor: Motor, c: ContenidoDiagrama): [ContenidoDiagrama, Objeto[]] {
  const conError = new Set(
    revisarObjetos(motor, c).flatMap((p) => (p.nivel === 'error' && p.objeto) || []),
  );
  if (!conError.size) return [c, []];
  const objetos = c.objetos ?? [];
  return [
    { ...c, objetos: objetos.filter((o) => !conError.has(o.id)) },
    objetos.filter((o) => conError.has(o.id)),
  ];
}

/** El script que deja la base de la foto como el diagrama. Vacío si ya son iguales. */
export function generarCambios(
  motor: Motor,
  foto: FotoBase,
  contenido: ContenidoDiagrama,
): ScriptCambios {
  const [limpia, habia] = sinCrudosPeligrosos(motor, foto);
  // Lo mismo con las vistas y las rutinas: su texto va entero al script, así que no puede traer
  // órdenes del programa que lo ejecuta ni otras sentencias. Las de la lectura quedan como si no se
  // hubieran podido leer.
  const [enBase] = sinErrores(motor, limpia.contenido);
  const [propio, malos] = sinErrores(motor, contenido);
  const cmp = comparar(motor, { ...limpia, contenido: enBase }, propio);
  // Uno con errores no se crea, pero tampoco se borra el que ya está en la base.
  const deMalos = new Set(malos.map((o) => o.id));
  cmp.objetos.sobran = cmp.objetos.sobran.filter((o) => !deMalos.has(o.id));
  const cambios = GENERADORES[motor](cmp);
  if (malos.length && cambios.script) {
    const mensaje = tr('Tienen algo que corregir, y no van en el script: {nombres}.', {
      nombres: malos.map((o) => o.nombre).join(', '),
    });
    cambios.script = `${comentar(mensaje, motor === 'mongodb' ? '//' : '--')}\n${cambios.script}`;
    cambios.advertencias = [{ mensaje }, ...cambios.advertencias];
  }
  if (!habia || !cambios.script) return cambios;
  const mensaje = tr(
    'La última lectura de la base trae algo que no debe ir en un script, y se dejó fuera. Vuelve a leerla antes de usarlo.',
  );
  return {
    ...cambios,
    script: `${comentar(mensaje)}\n${cambios.script}`,
    advertencias: [{ mensaje }, ...cambios.advertencias],
  };
}
