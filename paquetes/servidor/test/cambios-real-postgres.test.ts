import { borrarCampo, cambiarTipo } from '@esquemia/nucleo';
import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-postgres.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import {
  direccionesDe,
  probarCambios,
  probarCambiosDesde,
  probarPropuestas,
} from './probar-base-real.ts';

const direcciones = direccionesDe('POSTGRES_URLS');

probarCambios('postgresql', direcciones, {
  ...cambiosDe('postgresql'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('postgresql')) }),
});

const ENUMS = `
CREATE TYPE "Estado" AS ENUM ('a', 'b', 'c');
CREATE TABLE uno (id serial PRIMARY KEY, e "Estado" NOT NULL DEFAULT 'a', f "Estado",
  g "Estado"[] DEFAULT '{a}', CONSTRAINT sin_c CHECK (e <> 'c'));
CREATE TABLE dos (id smallserial, e "Estado" UNIQUE, n numeric(8,2) DEFAULT 1.5);
CREATE INDEX parcial ON uno (id) WHERE e = 'a';`;
const quitarCampo =
  (tabla: string, nombre: string): ReturnType<typeof cambiando> =>
  (c) => {
    const t = c.tablas.find((x) => x.nombre === tabla);
    return borrarCampo(c, t?.id ?? '', t?.campos.find((x) => x.nombre === nombre)?.id ?? '');
  };
/** Lo usan varios campos, así que se lee como un tipo aparte. */
const todos =
  (valores: string[]): ReturnType<typeof cambiando> =>
  (c) =>
    cambiarTipo(c, c.tipos?.[0]?.id ?? '', { valores });
const SUELTO = { lista: false, actualizar: false };

probarCambiosDesde('postgresql', direcciones, {
  'enum con valores nuevos': [ENUMS, todos(['z', 'a', 'x', 'b', 'c', 'd'])],
  'enum con un valor menos': [ENUMS, todos(['a', 'c'])],
  'enum en otro orden': [ENUMS, todos(['c', 'b', 'a'])],
  'enum compartido que cambia en un campo': [
    ENUMS,
    cambiando({ 'uno.f': { valores: ['a', 'x'], postgres: SUELTO } }),
  ],
  'enum que pasa a texto': [
    ENUMS,
    cambiando({
      'dos.e': { tipo: 'varchar', parametros: '9', valores: [], postgres: SUELTO },
    }),
  ],
  'enum que nadie más usa': [
    "CREATE TYPE t AS ENUM ('a'); CREATE TABLE x (id int PRIMARY KEY, e t)",
    cambiando({ 'x.e': { tipo: 'text', valores: [] } }),
  ],
  'enum de un campo borrado': [
    "CREATE TYPE t AS ENUM ('a'); CREATE TABLE x (id int PRIMARY KEY, e t)",
    quitarCampo('x', 'e'),
  ],
  'enum que cambia, y un campo borrado lo usa': [
    ENUMS,
    (c) => quitarCampo('uno', 'f')(todos(['c', 'q', 'a'])(c)),
  ],
  'texto que pasa a enum': [
    "CREATE TABLE x (id int PRIMARY KEY, e text NOT NULL DEFAULT 'a')",
    cambiando({ 'x.e': { tipo: 'enum', parametros: '', valores: ['a', '1valor', '2valor'] } }),
  ],
  'serial más grande, con otro nombre': [
    ENUMS,
    cambiando({ 'uno.id': { tipo: 'bigint', nombre: 'Nro' }, 'dos.id': { tipo: 'integer' } }),
  ],
  'serial que deja de numerarse': [ENUMS, cambiando({ 'uno.id': { autoincremento: false } })],
  'empieza a numerarse': [
    'CREATE TABLE x (id int PRIMARY KEY DEFAULT 4, n text)',
    cambiando({ 'x.id': { autoincremento: true, porDefecto: null } }),
  ],
  'a lista, y de lista': [
    "CREATE TABLE x (id int PRIMARY KEY, a text, b int[] DEFAULT '{1}', c varchar(20)[])",
    cambiando({
      'x.a': { postgres: { lista: true, actualizar: false } },
      'x.b': { postgres: { lista: false, actualizar: false }, porDefecto: '3' },
      'x.c': { tipo: 'uuid', parametros: '' },
    }),
  ],
  'conversiones con filas': [
    `CREATE TABLE x (id int PRIMARY KEY, a int, b boolean, c text COLLATE "C", d date, e json, f text);`,
    cambiando({
      'x.a': { tipo: 'boolean' },
      'x.b': { tipo: 'bigint' },
      'x.c': { tipo: 'varchar', parametros: '30' },
      'x.d': { tipo: 'timestamptz' },
      'x.e': { tipo: 'jsonb' },
      'x.f': { tipo: 'bytea' },
    }),
  ],
  'marca de cambio con otro nombre': [
    `CREATE TABLE x (id int PRIMARY KEY, visto timestamptz);
     CREATE TABLE y (id int PRIMARY KEY, visto timestamptz);
     CREATE FUNCTION tocar() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN NEW.visto := now(); RETURN NEW; END $$;
     CREATE TRIGGER marca BEFORE UPDATE ON x FOR EACH ROW EXECUTE FUNCTION tocar();
     CREATE TRIGGER marca BEFORE UPDATE ON y FOR EACH ROW EXECUTE FUNCTION tocar();`,
    cambiando({ 'x.visto': { nombre: 'cambiado' } }),
  ],
  'vista y función que no se dibujan': [
    `CREATE TABLE x (id int PRIMARY KEY, n int); CREATE VIEW v AS SELECT id FROM x;
     CREATE FUNCTION f() RETURNS int LANGUAGE sql AS 'SELECT 1';`,
    cambiando({ 'x.n': { nombre: 'm', tipo: 'bigint' }, 'x.id': { nombre: 'nro' } }),
  ],
  'campo calculado': [
    'CREATE TABLE x (id int PRIMARY KEY, n int, d int GENERATED ALWAYS AS (n * 2) STORED);',
    cambiando({ 'x.n': { nombre: 'm' }, 'x.d': { nombre: 'doble' } }),
  ],
});

probarCambios('postgresql', direcciones, cambiosDe('postgresql'), { desdeScript: true });

probarPropuestas('postgresql', direcciones, cambiosDe('postgresql'));
