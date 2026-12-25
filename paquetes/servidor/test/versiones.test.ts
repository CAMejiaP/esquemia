import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ContenidoDiagrama,
  crearId,
  crearTabla,
  diagramaVacio,
  diferencia,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrar } from '../src/migraciones.ts';
import { crearEntorno, type Entorno } from './ayuda.ts';

const MINUTO = 60_000;
const HORA = 60 * MINUTO;

let e: Entorno;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T10:00:00Z') });
  e = crearEntorno();
});
afterEach(async () => {
  await e.cerrar();
  vi.useRealTimers();
});

const pasar = (ms: number) => vi.setSystemTime(Date.now() + ms);

const conTablas = (cuantas: number): ContenidoDiagrama => {
  let c = diagramaVacio();
  for (let i = 0; i < cuantas; i++) c = crearTabla(c, i * 300, 0);
  return c;
};

async function abrir(plantilla = '') {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const nuevo = { nombre: 'Ventas', motor: 'mysql', plantilla };
  const { id } = (await ana('POST', `/api/proyectos/${proyecto.id}/diagramas`, nuevo)).datos;
  const url = `/api/diagramas/${id}`;
  let actual: ContenidoDiagrama = (await ana('GET', url)).datos.contenido;
  return {
    ana,
    url,
    guardar: async (contenido: ContenidoDiagrama, aparte?: boolean) => {
      const parche = diferencia(actual, contenido);
      const r = await ana('POST', `${url}/cambios`, { desde: 0, envio: crearId(), parche, aparte });
      expect(r.estado).toBe(200);
      actual = r.datos.contenido;
    },
    versiones: async () => (await ana('GET', `${url}/versiones`)).datos,
    /** Cuántas tablas tiene cada versión, de la más reciente a la más antigua. */
    tablas: async () =>
      (await ana('GET', `${url}/versiones`)).datos.map((v: { tablas: number }) => v.tablas),
  };
}

test('los guardados seguidos se juntan, y la primera versión es siempre la actual', async () => {
  const { ana, url, guardar, versiones, tablas } = await abrir();
  expect(await versiones()).toEqual([]);
  await guardar(conTablas(1));
  pasar(2 * MINUTO);
  await guardar(conTablas(2));
  expect(await tablas()).toEqual([2]);
  pasar(3 * MINUTO);
  const actual = conTablas(3);
  await guardar(actual);
  expect(await tablas()).toEqual([3, 2]);

  const [primera, segunda] = await versiones();
  expect(primera).toMatchObject({ nombre: '', fecha: '2026-12-01T10:05:00.000Z' });
  expect((await ana('GET', `${url}/versiones/${primera.id}`)).datos).toEqual(actual);
  expect((await ana('GET', `${url}/versiones/${segunda.id}`)).datos.tablas).toHaveLength(2);
});

test('no se pierde lo que había al vaciar el diagrama, volver a otra versión o nombrarla', async () => {
  const { ana, url, guardar, versiones, tablas } = await abrir();
  await guardar(conTablas(4));
  await guardar(diagramaVacio());
  expect(await tablas()).toEqual([0, 4]);
  await guardar(conTablas(4), true);
  expect(await tablas()).toEqual([4, 0, 4]);

  const [actual] = await versiones();
  const nombrar = (nombre: string) => ana('PUT', `${url}/versiones/${actual.id}`, { nombre });
  expect((await nombrar(' Entrega ')).estado).toBe(204);
  await guardar(conTablas(5));
  expect(await tablas()).toEqual([5, 4, 0, 4]);
  expect((await versiones())[1].nombre).toBe('Entrega');
  await nombrar('');
  expect((await versiones())[1].nombre).toBe('');
});

test('un guardado rechazado no deja versión', async () => {
  const { ana, url, guardar, tablas } = await abrir('blog');
  const antes = await tablas();
  expect(antes).toHaveLength(1);
  await guardar(conTablas(9), true);
  const roto = {
    listas: { tablas: { poner: [{ valor: { id: 'x', campos: [], indices: [] }, tras: null }] } },
  };
  const envio = { desde: 1, envio: 'x', parche: roto, aparte: true };
  expect((await ana('POST', `${url}/cambios`, envio)).estado).toBe(422);
  expect(await tablas()).toEqual([9, ...antes]);
});

test('de los días anteriores queda la última versión y las que tienen nombre', async () => {
  const { ana, url, guardar, versiones, tablas } = await abrir();
  await guardar(conTablas(1));
  const [primera] = await versiones();
  await ana('PUT', `${url}/versiones/${primera.id}`, { nombre: 'Inicio' });
  for (const n of [2, 3, 4]) {
    pasar(HORA);
    await guardar(conTablas(n));
  }
  expect(await tablas()).toEqual([4, 3, 2, 1]);
  pasar(48 * HORA);
  await guardar(conTablas(5));
  expect(await tablas()).toEqual([5, 4, 1]);
});

test('nadie alcanza las versiones de otra cuenta ni las de otro diagrama', async () => {
  const { ana, url, guardar, versiones } = await abrir();
  await guardar(conTablas(1));
  const [{ id }] = await versiones();
  const beto = await e.registrar('Beto', 'beto@x.com');
  const proyecto = (await beto('POST', '/api/proyectos', { nombre: 'Mío' })).datos;
  const nuevo = { nombre: 'Otro', motor: 'mysql' };
  const suyo = (await beto('POST', `/api/proyectos/${proyecto.id}/diagramas`, nuevo)).datos;
  for (const ruta of [url, `/api/diagramas/${suyo.id}`]) {
    expect((await beto('GET', `${ruta}/versiones/${id}`)).estado).toBe(404);
    const r = await beto('PUT', `${ruta}/versiones/${id}`, { nombre: 'Mía' });
    expect(r.estado).toBe(404);
  }
  expect((await beto('GET', `${url}/versiones`)).estado).toBe(404);
  await ana('DELETE', url);
  expect(await e.base.selectFrom('version_diagrama').select('id').execute()).toEqual([]);
});

test('al actualizar, los diagramas que ya había estrenan su historial', () => {
  const origen = join(import.meta.dirname, '..', 'migraciones');
  const carpeta = mkdtempSync(join(tmpdir(), 'esquemia-migraciones-'));
  const db = new Database(':memory:');
  try {
    for (const archivo of readdirSync(origen)) {
      if (archivo < '003') cpSync(join(origen, archivo), join(carpeta, archivo));
    }
    migrar(db, carpeta);
    db.exec(`
      INSERT INTO usuario (id, nombre, correo, hash_contrasena, fecha_creacion)
      VALUES (1, 'Ana', 'ana@x.com', '', '2026-11-01');
      INSERT INTO proyecto (id, usuario_id, nombre, fecha_creacion, fecha_modificacion)
      VALUES (1, 1, 'Tienda', '2026-11-01', '2026-11-01')`);
    const agregar = db.prepare(`
      INSERT INTO diagrama (id, proyecto_id, nombre, motor, contenido, version_formato, fecha_modificacion)
      VALUES (?, 1, 'D', 'mysql', ?, ?, '2026-11-02')`);
    agregar.run(1, JSON.stringify(conTablas(2)), VERSION_FORMATO);
    agregar.run(2, JSON.stringify(diagramaVacio()), VERSION_FORMATO);
    migrar(db);
    expect(db.prepare('SELECT diagrama_id, nombre, fecha FROM version_diagrama').all()).toEqual([
      { diagrama_id: 1, nombre: null, fecha: '2026-11-02' },
    ]);
  } finally {
    db.close();
    rmSync(carpeta, { recursive: true, force: true });
  }
});
