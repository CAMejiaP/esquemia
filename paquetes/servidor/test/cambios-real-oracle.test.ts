import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-oracle.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import {
  direccionesDe,
  probarCambios,
  probarCambiosDesde,
  probarPropuestas,
} from './probar-base-real.ts';

const direcciones = direccionesDe('ORACLE_URLS');

probarCambios('oracle', direcciones, {
  ...cambiosDe('oracle'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('oracle')) }),
});

probarCambios('oracle', direcciones, cambiosDe('oracle'), { desdeScript: true });

const TODO = `
CREATE TABLE a (
  id NUMBER(9) CONSTRAINT mi_clave PRIMARY KEY,
  n NUMBER(5, 2) DEFAULT 3 NOT NULL,
  t VARCHAR2(20 CHAR), c CHAR(8 CHAR), l CLOB, d DATE, m TIMESTAMP, z TIMESTAMP WITH TIME ZONE,
  r RAW(8), x VARCHAR2(6 CHAR) CONSTRAINT en_x CHECK (x IN ('1valor', '2valor')), b BLOB, v TIMESTAMP,
  CONSTRAINT rango CHECK (n > 0 AND n < 100)
);
CREATE INDEX al_reves ON a (n DESC);
CREATE UNIQUE INDEX suelto ON a (t);
CREATE TABLE b (id NUMBER(9) PRIMARY KEY, a_id NUMBER(9) REFERENCES a (id), a_t VARCHAR2(20 CHAR));
CREATE OR REPLACE TRIGGER marca BEFORE UPDATE ON a FOR EACH ROW
BEGIN
  IF NOT UPDATING('V') THEN
    :NEW.v := SYSTIMESTAMP;
  END IF;
END;
/
`;

probarCambiosDesde('oracle', direcciones, {
  'conversiones que copian': [
    TODO,
    cambiando({
      'a.n': { tipo: 'VARCHAR2', parametros: '20' },
      'a.c': { tipo: 'VARCHAR2', parametros: '6' },
      'a.l': { tipo: 'VARCHAR2', parametros: '100' },
      'a.d': { tipo: 'VARCHAR2', parametros: '40' },
      'a.m': { tipo: 'TIMESTAMP WITH TIME ZONE' },
      'a.z': { tipo: 'TIMESTAMP' },
      'a.r': { tipo: 'CLOB', parametros: '' },
      'a.t': { tipo: 'RAW', parametros: '60' },
      'a.b': { tipo: 'RAW', parametros: '60' },
    }),
  ],
  'empieza a numerarse': [TODO, cambiando({ 'b.id': { autoincremento: true } })],
  'empieza a numerarse, y le apuntan': [TODO, cambiando({ 'a.id': { autoincremento: true } })],
  'marca de cambio con otro nombre': [
    TODO,
    cambiando({ 'a.v': { nombre: 'visto' }, 'a.id': { nombre: 'nro' } }),
  ],
  'lista con otros valores': [
    TODO,
    cambiando({ 'a.x': { valores: ['1valor', '2valor', 'tres'] } }),
  ],
  'texto que solo admite JSON': [TODO, cambiando({ 'a.l': { tipo: 'JSON' } })],
  'número que pasa a lógico': [TODO, cambiando({ 'a.n': { tipo: 'BOOLEAN', parametros: '' } })],
  'relación hacia un índice único': [
    TODO,
    (c) => {
      const [a, b] = ['A', 'B'].map((n) => c.tablas.find((t) => t.nombre.toUpperCase() === n));
      const de = (t: typeof a, n: string) =>
        t?.campos.find((x) => x.nombre.toUpperCase() === n)?.id ?? '';
      const nueva = {
        id: 'rel-nueva',
        origen: b?.id ?? '',
        destino: a?.id ?? '',
        pares: [{ origen: de(b, 'A_T'), destino: de(a, 'T') }],
        alBorrar: 'NO ACTION' as const,
        alActualizar: 'NO ACTION' as const,
      };
      return { ...c, relaciones: [...c.relaciones, nueva] };
    },
  ],
});

probarPropuestas('oracle', direcciones, cambiosDe('oracle'));
