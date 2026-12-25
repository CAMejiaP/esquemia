import type { MotorConConexion } from './conexion.ts';
import { tr } from './idioma.ts';
import { escribirTexto } from './mongo.ts';
import { nombreMysql, textoMysql } from './mysql.ts';
import { nombreSqlserver } from './sqlserver.ts';

/**
 * Cómo crear una cuenta que solo puede ver cómo son las tablas, sin leer ni cambiar lo que guardan.
 * Lo ejecuta quien administra la base.
 */
export function cuentaDeLectura(motor: MotorConConexion, base: string, clave = ''): string {
  const contrasena = clave || tr('una-contraseña-larga');
  const usuario = 'esquemia';
  switch (motor) {
    case 'mysql':
    case 'mariadb': {
      // En un GRANT, `_` y `%` valen por cualquier letra.
      const suya = nombreMysql(base || 'base').replace(/[_%\\]/g, '\\$&');
      return [
        `CREATE USER '${usuario}'@'%' IDENTIFIED BY ${textoMysql(contrasena)};`,
        `GRANT REFERENCES ON ${suya}.* TO '${usuario}'@'%';`,
      ].join('\n');
    }
    case 'postgresql':
      return `CREATE ROLE ${usuario} LOGIN PASSWORD '${contrasena.replaceAll("'", "''")}';`;
    case 'sqlserver':
      return [
        `CREATE LOGIN ${usuario} WITH PASSWORD = '${contrasena.replaceAll("'", "''")}';`,
        `USE ${nombreSqlserver(base || 'base')};`,
        `CREATE USER ${usuario} FOR LOGIN ${usuario};`,
        `GRANT VIEW DEFINITION TO ${usuario};`,
      ].join('\n');
    case 'oracle':
      return [
        `CREATE USER ${usuario} IDENTIFIED BY "${contrasena.replaceAll('"', '')}";`,
        `GRANT CREATE SESSION, SELECT_CATALOG_ROLE TO ${usuario};`,
      ].join('\n');
    case 'mongodb':
      return [
        'db = db.getSiblingDB("admin");',
        `db.createRole({ role: "ver_estructura", privileges: [{ resource: { db: ${escribirTexto(base || 'base')}, collection: "" }, actions: ["listCollections", "listIndexes"] }], roles: [] });`,
        `db.createUser({ user: "${usuario}", pwd: ${escribirTexto(contrasena)}, roles: ["ver_estructura"] });`,
      ].join('\n');
  }
}
