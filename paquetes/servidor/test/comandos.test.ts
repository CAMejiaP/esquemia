import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { crearApp } from '../src/app.ts';
import { abrirBase, type Base } from '../src/base.ts';
import { Llavero } from '../src/llavero.ts';
import { CLAVE } from './ayuda.ts';

const COMANDOS = join(import.meta.dirname, '..', 'src', 'comandos.ts');

// Cada comando arranca su propio Node: varios seguidos no caben en 5 segundos si la máquina va cargada.
vi.setConfig({ testTimeout: 30_000 });

let carpeta: string;
let base: Base;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'esquemia-'));
  base = abrirBase(carpeta);
});
afterEach(async () => {
  await base.destroy();
  rmSync(carpeta, { recursive: true, force: true });
});

const entorno = () => ({ ...process.env, CARPETA_DATOS: carpeta, URL_PUBLICA: '', SMTP_URL: '' });
const copiar = () => execFileSync('node', [COMANDOS, 'copiar'], { env: entorno() });
const ejecutar = (argumentos: string[], input: Buffer | string = '') => {
  const r = spawnSync('node', [COMANDOS, ...argumentos], { env: entorno(), input });
  return { codigo: r.status, salida: r.stdout.toString(), error: r.stderr.toString() };
};

const agregar = (correo: string) =>
  base
    .insertInto('usuario')
    .values({ nombre: 'Ana', correo, hash_contrasena: 'x', fecha_creacion: '2026-01-01' })
    .execute();
const correos = async () =>
  (await base.selectFrom('usuario').select('correo').orderBy('id').execute()).map((u) => u.correo);

test('la copia se saca en marcha y al restaurarla vuelve lo de ese momento', async () => {
  await agregar('antes@x.com');
  const copia = copiar();
  await agregar('despues@x.com');

  const enMarcha = ejecutar(['restaurar'], copia);
  expect(enMarcha).toMatchObject({ codigo: 1 });
  expect(enMarcha.error).toContain('Detenla antes de restaurar');
  expect(await correos()).toEqual(['antes@x.com', 'despues@x.com']);

  await base.destroy();
  expect(ejecutar(['restaurar'], copia)).toMatchObject({ codigo: 0, error: '' });
  expect(readdirSync(carpeta).sort()).toEqual(['esquemia-anterior.db', 'esquemia.db']);
  expect(statSync(join(carpeta, 'esquemia.db')).mode & 0o077).toBe(0);

  base = abrirBase(carpeta);
  expect(await correos()).toEqual(['antes@x.com']);
  const anterior = new Database(join(carpeta, 'esquemia-anterior.db'), { readonly: true });
  expect(anterior.prepare('SELECT count(*) FROM usuario').pluck().get()).toBe(2);
  anterior.close();
});

test('restaura en una instalación vacía y sobre una base dañada', async () => {
  await agregar('ana@x.com');
  const copia = copiar();
  await base.destroy();

  rmSync(join(carpeta, 'esquemia.db'));
  expect(ejecutar(['restaurar'], copia).codigo).toBe(0);
  expect(existsSync(join(carpeta, 'esquemia-anterior.db'))).toBe(false);

  writeFileSync(join(carpeta, 'esquemia.db'), 'esto no es una base');
  expect(ejecutar(['restaurar'], copia).codigo).toBe(0);
  base = abrirBase(carpeta);
  expect(await correos()).toEqual(['ana@x.com']);
});

test('sacar una copia donde no hay datos lo dice en una línea y no crea nada', async () => {
  await base.destroy();
  rmSync(join(carpeta, 'esquemia.db'));
  const r = ejecutar(['copiar']);
  expect(r).toMatchObject({ codigo: 1, salida: '' });
  expect(r.error.trim()).toBe(`No hay datos de Esquemia en ${carpeta}.`);
  expect(existsSync(join(carpeta, 'esquemia.db'))).toBe(false);
  base = abrirBase(carpeta);
});

test('sacar una copia limpia las que se cortaron hace días', async () => {
  const vieja = join(carpeta, 'esquemia-copia-vieja');
  mkdirSync(vieja);
  utimesSync(vieja, 0, 0);
  copiar();
  expect(readdirSync(carpeta).filter((x) => x.startsWith('esquemia-copia-'))).toEqual([]);
});

test('una copia que no sirve no toca los datos', async () => {
  await agregar('ana@x.com');
  const copia = copiar();
  const futura = join(carpeta, 'futura.db');
  writeFileSync(futura, copia);
  const db = new Database(futura);
  db.prepare("INSERT INTO migracion VALUES (999, 'futura', '')").run();
  const deOtraVersion = db.serialize();
  db.close();
  rmSync(futura);
  await base.destroy();

  for (const [mala, mensaje] of [
    ['', 'no es una copia de Esquemia'],
    ['hola, no soy una base', 'dañado o no es una copia'],
    [copia.subarray(0, copia.length / 2), 'dañad'],
    [deOtraVersion, 'versión 999'],
  ] as const) {
    const r = ejecutar(['restaurar'], mala);
    expect(r.codigo, mensaje).toBe(1);
    expect(r.error).toContain(mensaje);
    expect(readdirSync(carpeta), mensaje).toEqual(['esquemia.db']);
  }
  base = abrirBase(carpeta);
  expect(await correos()).toEqual(['ana@x.com']);
});

test('sin correo, la única cuenta administradora recupera el acceso desde el servidor', async () => {
  const app = crearApp({ base, llavero: new Llavero(carpeta) });
  const cuenta = { nombre: 'Ana', correo: 'ana@x.com', contrasena: CLAVE };
  await app.inject({ method: 'POST', url: '/api/cuenta', payload: cuenta });

  expect(ejecutar(['enlace', 'otra@x.com'])).toMatchObject({ codigo: 1 });
  const { salida } = ejecutar(['enlace', 'ANA@x.com']);
  const token = salida.match(/\/restablecer#token=([\w-]+)/)?.[1];
  const contrasena = 'otra clave larga';
  const cambio = await app.inject({
    method: 'POST',
    url: '/api/cuenta/restablecer',
    payload: { token, contrasena },
  });
  expect(cambio.statusCode, cambio.body).toBeLessThan(300);
  const entrada = await app.inject({
    method: 'POST',
    url: '/api/sesion',
    payload: { correo: 'ana@x.com', contrasena },
  });
  expect(entrada.statusCode).toBeLessThan(300);
  await app.close();
});

test('un comando desconocido muestra la ayuda', () => {
  const r = ejecutar(['otro']);
  expect(r.codigo).toBe(1);
  expect(r.error).toContain('Uso: esquemia');
});

test('los comandos también se escriben en inglés, y contestan en inglés', () => {
  expect(ejecutar(['otro']).error).toContain('In English: esquemia backup');
  expect(ejecutar(['link', 'nadie@x.com'])).toMatchObject({
    codigo: 1,
    error: 'There is no account with that email.\n',
  });
  const r = spawnSync('node', [COMANDOS, 'otro'], { env: { ...entorno(), IDIOMA: 'en' } });
  expect(r.stderr.toString()).toContain('Usage: esquemia');
});
