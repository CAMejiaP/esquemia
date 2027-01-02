import { borrarCampo, type ContenidoDiagrama, cambiarTabla, type Tabla } from '@esquemia/nucleo';
import { cambiando } from '../../nucleo/test/casos-cambios.ts';
import { direccionesDe, probarCambiosDesde } from './probar-base-real.ts';

/** Fallos de la cuarta búsqueda, hallados con diagramas al azar contra los siete motores reales. */

type Caso = [script: string, cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama];

const tabla = (c: ContenidoDiagrama, nombre: string) =>
  c.tablas.find((t) => t.nombre === nombre) as Tabla;
const sinCampo = (c: ContenidoDiagrama, de: string, nombre: string) => {
  const t = tabla(c, de);
  return borrarCampo(c, t.id, t.campos.find((x) => x.nombre === nombre)?.id ?? '');
};
const DOS_MADRES = `CREATE TABLE m (a integer, k int); CREATE TABLE n (a integer, j int);
CREATE TABLE h (x integer) INHERITS (m, n); CREATE TABLE g (y int) INHERITS (h);`;
const CON_CLAVE = `CREATE TABLE m (a integer NOT NULL, b text, CONSTRAINT ck CHECK (a > 0));
CREATE TABLE h (x integer, PRIMARY KEY (a)) INHERITS (m);
CREATE TABLE r (i int PRIMARY KEY, ha int REFERENCES h (a));
INSERT INTO h VALUES (1, 'b', 2); INSERT INTO r VALUES (1, 1);`;
const CONDICION = `CREATE TABLE m (a integer, CONSTRAINT ck CHECK (a > 0));
CREATE TABLE h (x integer, CONSTRAINT ck CHECK (a > 0)) INHERITS (m);`;

const POSTGRES: Record<string, Caso> = {
  'otro tipo en la madre, y es la clave de la hija': [
    CON_CLAVE,
    cambiando({ 'm.a': { tipo: 'bigint' } }),
  ],
  'otro nombre en dos madres': [
    DOS_MADRES,
    (c) => cambiando({ 'n.a': { nombre: 'z' } })(cambiando({ 'm.a': { nombre: 'z' } })(c)),
  ],
  'otro tipo en dos madres': [
    DOS_MADRES,
    cambiando({ 'm.a': { tipo: 'bigint' }, 'n.a': { tipo: 'bigint' } }),
  ],
  'otro nombre en una de dos madres': [DOS_MADRES, cambiando({ 'm.a': { nombre: 'z' } })],
  'una de dos madres pierde el campo': [DOS_MADRES, (c) => sinCampo(c, 'm', 'a')],
  'madre e hija con la misma condición': [CONDICION, cambiando({ 'm.a': { nombre: 'z' } })],
  'la madre pierde la condición que también tenía la hija': [
    CONDICION,
    (c) => cambiarTabla(c, tabla(c, 'm').id, { restricciones: [] }),
  ],
  'hereda de una tabla con una lista de valores': [
    `CREATE TABLE m (v varchar(10), CONSTRAINT ck CHECK (v IN ('a', 'b')));
CREATE TABLE o () INHERITS (m); CREATE TABLE h (w int); INSERT INTO o VALUES ('b'); INSERT INTO h VALUES (1);`,
    (c) => cambiarTabla(c, tabla(c, 'h').id, { postgres: { hereda: [tabla(c, 'm').id] } }),
  ],
};
probarCambiosDesde('postgresql', direccionesDe('POSTGRES_URLS'), POSTGRES);

// MariaDB 10.6 no tiene UUID: en todas se prueba lo mismo con INET6, y con UUID en las que lo tienen.
const entreTipos = (tipo: string): Caso => [
  `CREATE TABLE t (id INT NOT NULL PRIMARY KEY, u ${tipo} NOT NULL, f TIMESTAMP NULL, p POINT NULL, n INT, KEY k (u, f));`,
  cambiando({
    't.u': { tipo: 'BIGINT' },
    't.f': { tipo: 'INET6', nombre: 'ff' },
    't.p': { tipo: 'INT' },
    't.n': { tipo: 'POINT' },
  }),
];
probarCambiosDesde('mariadb', direccionesDe('MARIADB_URLS'), {
  'entre tipos que no se convierten, con INET6': entreTipos('INET6'),
  'entre tipos que no se convierten, con UUID': entreTipos('UUID'),
});
