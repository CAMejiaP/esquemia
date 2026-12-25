import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarBase,
  contenidoDiagrama,
  crearTabla,
  diagramaVacio,
  generarScript,
  importarSql,
  relacionarCampos,
  revisar,
  seTocan,
  versionesMinimas,
} from '../src/index.ts';
import { INVALIDOS_MARIADB, SOLO_MARIADB, VALIDOS_MARIADB } from './casos-mariadb.ts';
import { INVALIDOS } from './casos-mysql.ts';
import { plantillasDe } from './plantillas-prueba.ts';
import { alcanza, consultar, ejecutar, version } from './servidor-mysql.ts';

const errores = (c: ContenidoDiagrama) => revisar('mariadb', c).filter((p) => p.nivel === 'error');
const nuevo = () => crearTabla(diagramaVacio('mariadb'), 0, 0, 't');
const versiones = (c: ContenidoDiagrama) => versionesMinimas('mariadb', c).map((v) => v.version);

test('el script dice cómo comparar textos, porque cada versión de MariaDB trae una distinta', () => {
  expect(generarScript('mariadb', nuevo())).toBe(
    `CREATE TABLE \`tabla\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`.replace('COLLATE=', 'COLLATE '),
  );
});

test.each(Object.entries(VALIDOS_MARIADB))('sin errores: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
});

test.each(Object.entries(INVALIDOS_MARIADB))('con errores: %s', (_, c) => {
  const antes = errores(c);
  expect(antes.length).toBeGreaterThan(0);
  for (const p of antes) {
    expect(p.mensaje).not.toContain('MySQL');
    if (p.arreglo) expect(errores(p.arreglo.aplicar(c)).length).toBeLessThan(antes.length);
  }
});

test('los casos que solo admite MariaDB existen', () => {
  for (const nombre of SOLO_MARIADB) expect(INVALIDOS).toHaveProperty([nombre]);
});

test('un único que MariaDB resume no puede recibir una relación', () => {
  let c = crearTabla(nuevo(), 400, 0, 'u');
  const largo = { nombre: 'x', tipo: 'VARCHAR', parametros: '1000' };
  c = agregarCampo(c, 't', { ...largo, unico: true });
  expect(errores(c)).toEqual([]);
  c = agregarCampo(c, 'u', largo);
  const campo = (i: number) => c.tablas[i]?.campos[1]?.id ?? '';
  const relacionada = relacionarCampos(
    c,
    { tabla: 'u', campo: campo(1) },
    { tabla: 't', campo: campo(0) },
  ) as ContenidoDiagrama;
  expect(errores(relacionada)).toHaveLength(2);
});

test('dice qué versión necesita, solo si el diagrama usa algo que la pide', () => {
  const con = (datos: Parameters<typeof agregarCampo>[2]) => agregarCampo(nuevo(), 't', datos);
  expect(versiones(nuevo())).toEqual([]);
  expect(versiones(con({ tipo: 'UUID' }))).toEqual(['10.7']);
  expect(versiones(con({ tipo: 'TIMESTAMP', parametros: '', nulo: false }))).toEqual(['10.10']);
  expect(versiones(con({ tipo: 'TIMESTAMP', nulo: false, porDefecto: 'now()' }))).toEqual([]);
  expect(versiones(con({ tipo: 'TIMESTAMP' }))).toEqual([]);
  expect(versiones(cambiarBase(nuevo(), { intercalacion: 'utf8mb4_uca1400_ai_ci' }))).toEqual([
    '10.10',
  ]);
});

const plantillas = plantillasDe('mariadb');

test.each(plantillas)('la plantilla %s no tiene problemas ni tablas encimadas', (_, c) => {
  expect(revisar('mariadb', c)).toEqual([]);
  for (const a of c.tablas) {
    expect(c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)))).toEqual([]);
  }
});

const comparable = (script: string) =>
  script
    .split('\n')
    .map((x) => x.replace(/ DEFAULT NULL|,$/g, '').replace(/(KEY|CONSTRAINT) `[^`]*`/, '$1'))
    .sort();

test.each([...Object.entries(VALIDOS_MARIADB), ...plantillas])(
  'un script de Esquemia se importa y vuelve a salir igual: %s',
  (_, c) => {
    const script = generarScript('mariadb', c);
    const { contenido, avisos } = importarSql('mariadb', script, diagramaVacio('mariadb'));
    expect(comparable(generarScript('mariadb', contenido))).toEqual(comparable(script));
    expect(avisos).toEqual([]);
  },
);

test('lee una copia de mariadb-dump', () => {
  const { contenido, avisos } = importarSql(
    'mariadb',
    `/*M!999999\\- enable the sandbox mode */
/*M!100616 SET @OLD_NOTE_VERBOSITY=@@NOTE_VERBOSITY, NOTE_VERBOSITY=0 */;
DROP SEQUENCE IF EXISTS \`s1\`;
CREATE SEQUENCE \`s1\` start with 1 minvalue 1 increment by 1 cache 1000 nocycle ENGINE=InnoDB;
CREATE TABLE \`a\` (
  \`id\` uuid NOT NULL DEFAULT uuid(),
  \`ip\` inet6 DEFAULT NULL,
  \`datos\` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(\`datos\`)),
  \`dia\` date DEFAULT curdate(),
  \`cuando\` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  \`n\` int(11) DEFAULT 0,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`CONSTRAINT_1\` CHECK (\`n\` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci WITH SYSTEM VERSIONING;
CREATE TABLE \`b\` (
  \`n\` int(11) DEFAULT 0,
  CONSTRAINT \`CONSTRAINT_1\` CHECK (\`n\` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;`,
    diagramaVacio('mariadb'),
  );
  expect(contenido.base?.intercalacion).toBe('utf8mb4_uca1400_ai_ci');
  expect(contenido.tablas[0]?.campos.map((c) => [c.tipo, c.porDefecto])).toEqual([
    ['UUID', '(uuid())'],
    ['INET6', null],
    ['JSON', null],
    ['DATE', 'CURDATE'],
    ['TIMESTAMP', 'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'],
    ['INT', '0'],
  ]);
  expect(errores(contenido)).toEqual([]);
  expect(contenido.tablas.map((t) => t.restricciones.map((r) => r.nombre))).toEqual([[''], ['']]);
  expect(avisos.map((a) => a.mensaje)).toEqual([
    'El script usa utf8mb4_bin. En el diagrama todo queda con utf8mb4_uca1400_ai_ci, que puedes cambiar en Script, Opciones de la base.',
    'a: no se importa que guarde su historial.',
    'El diagrama solo guarda tablas. No se importa: 1 secuencia.',
  ]);
});

/** Lo que MariaDB acepta aunque no convenga, o solo en algunas versiones. */
const ACEPTADO_DESDE: Record<string, string> = {
  'relación a media clave': '0',
  'TIMESTAMP fuera de rango': '11.5',
};

// Direcciones separadas por comas, por ejemplo mysql://root@localhost:3306.
const direcciones = process.env.MARIADB_URLS?.split(',') ?? [];

describe.each(direcciones)('en MariaDB, %s', (direccion: string) => {
  test.each([...Object.entries(VALIDOS_MARIADB), ...plantillas])('crea: %s', async (_, c) => {
    const actual = await version(direccion);
    const falta = versionesMinimas('mariadb', c).some(
      (v) => !v.enSilencio && !alcanza(actual, v.version),
    );
    if (falta) await expect(ejecutar(direccion, c)).rejects.toThrow();
    else expect(await ejecutar(direccion, c)).toBe(c.tablas.length);
  });

  test.each(Object.entries(INVALIDOS_MARIADB))('rechaza: %s', async (caso, c) => {
    if (alcanza(await version(direccion), ACEPTADO_DESDE[caso] ?? '999')) return;
    await expect(ejecutar(direccion, c)).rejects.toThrow();
  });

  test('un TIMESTAMP que acepta NULL se queda así', async () => {
    const c = agregarCampo(nuevo(), 't', { nombre: 'x', tipo: 'TIMESTAMP', parametros: '' });
    const [fila] = await consultar(direccion, c, "SHOW COLUMNS FROM tabla LIKE 'x'");
    expect(fila).toMatchObject({ Null: 'YES', Default: null, Extra: '' });
  });
});
