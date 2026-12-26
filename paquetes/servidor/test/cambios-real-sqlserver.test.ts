import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import {
  direccionesDe,
  probarCambios,
  probarCambiosDesde,
  probarPropuestas,
} from './probar-base-real.ts';

const direcciones = direccionesDe('SQLSERVER_URLS');

probarCambios('sqlserver', direcciones, {
  ...cambiosDe('sqlserver'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('sqlserver')) }),
});

const TODO = `SET QUOTED_IDENTIFIER ON;
GO
CREATE TABLE a (
  id int IDENTITY(1, 1) CONSTRAINT mi_clave PRIMARY KEY,
  n int NOT NULL CONSTRAINT mi_defecto DEFAULT 3,
  t nvarchar(20) COLLATE Latin1_General_BIN2 NULL,
  d date NULL, h datetime2 NULL, u uniqueidentifier NULL,
  e nvarchar(6) NOT NULL DEFAULT N'uno' CHECK (e IN (N'uno', N'dos')),
  CONSTRAINT rango CHECK (n > 0 AND n < 100)
);
CREATE INDEX con_mas ON a (n DESC) INCLUDE (t);
CREATE UNIQUE INDEX algunos ON a (t) WHERE t IS NOT NULL;
CREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a (id));
GO
CREATE VIEW v AS SELECT id FROM a;
GO`;

probarCambiosDesde('sqlserver', direcciones, {
  'nombres propios que se conservan': [
    TODO,
    cambiando({
      'a.id': { tipo: 'bigint' },
      'b.a_id': { tipo: 'bigint' },
      'a.n': { tipo: 'bigint' },
    }),
  ],
  'nombres nuevos en lo que otros usan': [
    TODO,
    (c) => {
      const d = cambiando({ 'a.t': { nombre: 'mi texto' }, 'a.n': { nombre: 'num' } })(c);
      return {
        ...d,
        tablas: d.tablas.map((t) => ({
          ...t,
          restricciones: t.restricciones.map((r) => ({ ...r, expresion: 'num > 0 AND num < 100' })),
        })),
      };
    },
  ],
  'tipos que no se convierten solos': [
    TODO,
    cambiando({
      'a.t': { tipo: 'varbinary', parametros: '50' },
      'a.d': { tipo: 'int' },
      'a.h': { tipo: 'uniqueidentifier' },
      'a.u': { tipo: 'date' },
    }),
  ],
  // Una lista escrita con CHECK se lee como un texto y su condición.
  'lista con otros valores': [
    TODO,
    (c) => ({
      ...c,
      tablas: c.tablas.map((t) => ({
        ...t,
        restricciones: t.restricciones.map((r) =>
          r.expresion.includes("'dos'")
            ? { ...r, expresion: "e IN (N'uno', N'dos', N'cuatro')" }
            : r,
        ),
      })),
    }),
  ],
  'lista que pasa a texto': [
    TODO,
    cambiando({ 'a.e': { tipo: 'nvarchar', parametros: '30', valores: [] } }),
  ],
  'deja de numerarse, y le apuntan': [TODO, cambiando({ 'a.id': { autoincremento: false } })],
  'texto con índice que pasa a obligatorio': [TODO, cambiando({ 'a.t': { nulo: false } })],
});

probarCambios('sqlserver', direcciones, cambiosDe('sqlserver'), { desdeScript: true });

probarPropuestas('sqlserver', direcciones, cambiosDe('sqlserver'));
