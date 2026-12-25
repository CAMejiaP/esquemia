import { expect, test } from 'vitest';
import { direccionPermitida, leerEntrada } from '../src/permitidos.ts';

const DNS: Record<string, string[]> = {
  'db.local': ['10.0.0.5'],
  'publica.com': ['93.184.216.34'],
  'mixta.com': ['169.254.169.254', '10.0.0.9'],
  'nube.local': ['169.254.169.254'],
  'mapeada.local': ['::ffff:169.254.169.254'],
  'seis.local': ['fd00::5'],
};
const buscar = async (nombre: string) => {
  const r = DNS[nombre.toLowerCase().replace(/\.$/, '')];
  if (!r) throw new Error('ENOTFOUND');
  return r;
};
const ir = (servidor: string, permitidos: string[], puerto = 5432) =>
  direccionPermitida(servidor, puerto, permitidos, buscar).catch((e) => e.estado);

test('solo se conecta a los servidores de la lista', async () => {
  expect(await ir('db.local', ['db.local'])).toBe('10.0.0.5');
  expect(await ir('DB.local.', ['db.LOCAL'])).toBe('10.0.0.5');
  expect(await ir('db.local', ['otra.local'])).toBe(403);
  expect(await ir('db.local', ['*.local'])).toBe('10.0.0.5');
  expect(await ir('publica.com', ['*.local'])).toBe(403);
  expect(await ir('local', ['*.local'])).toBe(403);
});

test('sin lista se conecta a cualquiera, menos a lo prohibido', async () => {
  expect(await ir('db.local', [])).toBe('10.0.0.5');
  expect(await ir('publica.com', [])).toBe('93.184.216.34');
  expect(await ir('10.0.0.7', [])).toBe('10.0.0.7');
  expect(await ir('mixta.com', [])).toBe('10.0.0.9');
  expect(await ir('no-existe.local', [])).toBe(422);
  for (const s of [
    '169.254.169.254',
    '::ffff:a9fe:a9fe',
    'nube.local',
    'mapeada.local',
    '0.0.0.0',
  ]) {
    expect(await ir(s, []), s).toBe(403);
  }
});

test('se permite por dirección, y por un puerto', async () => {
  expect(await ir('db.local', ['10.0.0.0/24'])).toBe('10.0.0.5');
  expect(await ir('10.0.0.7', ['10.0.0.0/24'])).toBe('10.0.0.7');
  expect(await ir('10.0.1.7', ['10.0.0.0/24'])).toBe(403);
  expect(await ir('10.0.0.7', ['10.0.0.7:5432'])).toBe('10.0.0.7');
  expect(await ir('10.0.0.7', ['10.0.0.7:5432'], 22)).toBe(403);
  expect(await ir('db.local', ['db.local:5432'], 22)).toBe(403);
  expect(await ir('seis.local', ['fd00::/8'])).toBe('fd00::5');
  expect(await ir('fd00:0::5', ['[fd00::5]:5432'])).toBe('fd00::5');
  expect(await ir('::ffff:10.0.0.7', ['10.0.0.0/24'])).toBe('10.0.0.7');
  expect(await ir('::1', ['::1'])).toBe('::1');
  expect(await ir('publica.com', ['10.0.0.0/24'])).toBe(403);
});

test('los datos secretos de una nube nunca se alcanzan, aunque estén en la lista', async () => {
  const todo = ['0.0.0.0/0', '::/0', '*.local', '169.254.169.254', 'mixta.com'];
  for (const s of ['169.254.169.254', '::ffff:a9fe:a9fe', 'nube.local', 'mapeada.local']) {
    expect(await ir(s, todo), s).toBe(403);
  }
  for (const s of [
    '0.0.0.0',
    '::',
    'fe80::1',
    'fd00:ec2::254',
    '64:ff9b::a9fe:a9fe',
    '224.0.0.1',
  ]) {
    expect(await ir(s, todo), s).toBe(403);
  }
  expect(await ir('mixta.com', todo)).toBe('10.0.0.9');
});

test('no cuenta si un nombre que no está permitido existe', async () => {
  expect(await ir('no-existe.local', ['10.0.0.0/8'])).toBe(403);
  expect(await ir('publica.com', ['10.0.0.0/8'])).toBe(403);
  expect(await ir('no-existe.local', ['*.local'])).toBe(422);
});

test('una entrada mal escrita no permite nada', () => {
  for (const x of [
    '',
    '10.0.0.0/33',
    '10.0.0',
    '1.2.3.4:0',
    '1.2.3.4:70000',
    'db.local/8',
    '300.1.1.1',
    'a@b',
    'http://x',
  ]) {
    expect(leerEntrada(x), x).toBeNull();
  }
});
