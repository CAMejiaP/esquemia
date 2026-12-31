import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** Contesta a todo, menos a un código que nunca termina. */
class Falso extends EventTarget {
  static abiertos = 0;
  static carga = true;
  #vivo = true;
  constructor() {
    super();
    Falso.abiertos++;
  }
  postMessage(x: { sql?: string }) {
    const data =
      x.sql === undefined
        ? { tipo: Falso.carga ? 'listo' : 'error', mensaje: '' }
        : { tipo: 'leido', lectura: x.sql };
    if (x.sql === 'eterno') return;
    queueMicrotask(() => this.#vivo && this.dispatchEvent(new MessageEvent('message', { data })));
  }
  terminate() {
    this.#vivo = false;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  Falso.abiertos = 0;
  Falso.carga = true;
  vi.stubGlobal('Worker', Falso);
  vi.stubGlobal('MOTORES', { sqlserver: 'motores/x' });
  vi.stubGlobal('document', { baseURI: 'http://x/' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('un código que no termina no se lleva a los que esperaban', async () => {
  const { leerCodigo } = await import('../src/revisar/leer.ts');
  const todos = Promise.allSettled(['a', 'eterno', 'b', 'c'].map((x) => leerCodigo('oracle', x)));
  await vi.advanceTimersByTimeAsync(11_000);
  expect((await todos).map((x) => (x.status === 'fulfilled' ? x.value : 'falló'))).toEqual([
    'a',
    'falló',
    'b',
    'c',
  ]);
  expect(Falso.abiertos).toBe(2);
});

test('si el analizador no carga, se dice y el siguiente lo intenta otra vez', async () => {
  const { leerCodigo } = await import('../src/revisar/leer.ts');
  Falso.carga = false;
  await expect(leerCodigo('oracle', 'a')).rejects.toThrow();
  Falso.carga = true;
  expect(await leerCodigo('oracle', 'a')).toBe('a');
});
