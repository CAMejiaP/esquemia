import { diagramaVacio, type Parche } from '@esquemia/nucleo';
import { expect, test, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { type Conexion, Salas } from '../src/salas.ts';

function entrar(salas: Salas, diagrama: number, usuario = 1, bufferedAmount = 0) {
  const socket = { bufferedAmount, send: vi.fn(), terminate: vi.fn(), close: vi.fn() };
  const comprobar = vi.fn<Conexion['comprobar']>(async () => 'editor');
  salas.entrar(diagrama, 1, {
    usuario,
    nombre: `u${usuario}`,
    rol: 'editor',
    socket: socket as unknown as WebSocket,
    comprobar,
  });
  return { socket, comprobar };
}

const anotar = (salas: Salas, diagrama: number, revision: number, letras: number, guardado = 0) => {
  const parche = { poner: { relleno: 'x'.repeat(letras) } } as unknown as Parche;
  const cambio = { revision, envio: `e${revision}`, parche };
  salas.anotar(diagrama, cambio, diagramaVacio(), guardado);
};

test('los cambios grandes no se recuerdan sin límite, pero sí que ya llegaron', () => {
  const salas = new Salas();
  entrar(salas, 1);
  for (let r = 2; r <= 8; r++) anotar(salas, 1, r, 500_000);
  expect(salas.faltan(1, 1, 8)).toBeNull();
  expect(salas.faltan(1, 7, 8)).toMatchObject({ cambios: [{ revision: 8 }] });
  expect(salas.yaLlego(1, 'e2')).toBe(true);
  anotar(salas, 1, 9, 3_000_000);
  expect(salas.faltan(1, 8, 9)).toBeNull();
  anotar(salas, 1, 10, 10);
  expect(salas.faltan(1, 9, 10)).toMatchObject({ cambios: [{ revision: 10 }] });
});

test('muchos diagramas abiertos tampoco llenan la memoria', () => {
  const salas = new Salas();
  for (let d = 1; d <= 3; d++) {
    entrar(salas, d);
    anotar(salas, d, 2, 10, 20_000_000);
  }
  expect(salas.contenido(1, 2)).toBeNull();
  expect(salas.faltan(1, 1, 2)).toBeNull();
  expect(salas.contenido(3, 2)).not.toBeNull();
});

test('las conexiones lentas de una cuenta cuentan juntas', () => {
  const salas = new Salas();
  const MB = 1024 * 1024;
  const lentas = Array.from({ length: 3 }, () => entrar(salas, 1, 1, 6 * MB));
  const sola = entrar(salas, 1, 2, 6 * MB);
  anotar(salas, 1, 2, 10);
  for (const { socket } of lentas) expect(socket.terminate).toHaveBeenCalled();
  expect(sola.socket.terminate).not.toHaveBeenCalled();
});

test('pedir muchas revisiones a la vez hace pocas', async () => {
  const salas = new Salas();
  const { comprobar } = entrar(salas, 1);
  await salas.revisar();
  expect(comprobar).toHaveBeenCalledTimes(1);
  await Promise.all(Array.from({ length: 100 }, () => salas.revisar()));
  expect(comprobar).toHaveBeenCalledTimes(2);
  // Una que falla no detiene las siguientes.
  comprobar.mockRejectedValueOnce(new Error('base'));
  await expect(salas.revisar()).rejects.toThrow('base');
  await salas.revisar();
  expect(comprobar).toHaveBeenCalledTimes(4);
});
