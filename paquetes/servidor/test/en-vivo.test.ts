import {
  cambiarTabla,
  crearTabla,
  diagramaVacio,
  diferencia,
  type MensajeEnVivo,
} from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeEach(() => {
  e = crearEntorno();
});
afterEach(() => e.cerrar());

type Pedir = Awaited<ReturnType<Entorno['registrar']>>;

/** Abre el diagrama en vivo con la sesión de esa cuenta, y anota lo que recibe. */
async function abrir(pedir: Pedir, ruta: string, headers: Record<string, string> = {}) {
  const mensajes: MensajeEnVivo[] = [];
  let cerrado = false;
  const socket: WebSocket = await e.app.injectWS(
    `${ruta}/en-vivo`,
    { headers: { cookie: pedir.cookie(), ...headers } },
    {
      onInit: (s) => {
        s.on('message', (m) => mensajes.push(JSON.parse(m.toString())));
        s.on('close', () => {
          cerrado = true;
        });
      },
    },
  );
  const recibir = <T extends MensajeEnVivo['tipo']>(tipo: T) =>
    vi.waitFor(() => {
      const i = mensajes.findIndex((m) => m.tipo === tipo);
      expect(i, `mensaje ${tipo}`).toBeGreaterThanOrEqual(0);
      return mensajes.splice(i, 1)[0] as Extract<MensajeEnVivo, { tipo: T }>;
    });
  return { socket, mensajes, recibir, cerrado: () => cerrado };
}

async function preparar() {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const beto = await e.registrar('Beto', 'beto@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const proyecto = `/api/proyectos/${id}`;
  const nuevo = { nombre: 'Ventas', motor: 'mysql' };
  const diagrama = (await ana('POST', `${proyecto}/diagramas`, nuevo)).datos.id;
  const { datos } = await ana('POST', `${proyecto}/miembros`, {
    correo: 'beto@x.com',
    rol: 'editor',
  });
  return {
    ana,
    beto,
    ruta: `/api/diagramas/${diagrama}`,
    miembro: `${proyecto}/miembros/${datos.id}`,
  };
}

test('los cambios y los cursores llegan a los demás', async () => {
  const { ana, beto, ruta } = await preparar();
  const deAna = await abrir(ana, ruta);
  expect(await deAna.recibir('entrada')).toMatchObject({ revision: 1, gente: [] });
  const deBeto = await abrir(beto, ruta);
  const { gente } = await deBeto.recibir('entrada');
  expect(gente).toMatchObject([{ nombre: 'Ana' }]);
  const { persona } = await deAna.recibir('llega');
  expect(persona.nombre).toBe('Beto');
  expect(persona.color).not.toBe(gente[0]?.color);

  const vacio = diagramaVacio();
  const una = crearTabla(vacio, 0, 0, 'una');
  await ana('POST', `${ruta}/cambios`, { desde: 1, envio: 'a', parche: diferencia(vacio, una) });
  const cambio = { revision: 2, envio: 'a', parche: diferencia(vacio, una) };
  expect(await deBeto.recibir('cambio')).toEqual({ tipo: 'cambio', ...cambio });
  // Repetir un envío, por si se perdió la respuesta, no lo aplica otra vez.
  const parche = diferencia(una, cambiarTabla(una, 'una', { nombre: 'venta' }));
  await beto('POST', `${ruta}/cambios`, { desde: 2, envio: 'b', parche });
  const repetido = await ana('POST', `${ruta}/cambios`, {
    desde: 1,
    envio: 'a',
    parche: cambio.parche,
  });
  expect(repetido.datos.cambios.map((c: { revision: number }) => c.revision)).toEqual([2, 3]);
  expect((await ana('GET', ruta)).datos.contenido.tablas[0].nombre).toBe('venta');

  deBeto.socket.send(
    JSON.stringify({
      cursor: { x: 5, y: 6 },
      elegidos: ['una'],
      arrastre: { una: { x: 1, y: 2 } },
    }),
  );
  expect(await deAna.recibir('presencia')).toEqual({
    tipo: 'presencia',
    conexion: persona.conexion,
    cursor: { x: 5, y: 6 },
    elegidos: ['una'],
    arrastre: { una: { x: 1, y: 2 } },
  });
  deBeto.socket.send('{"cursor":"x"}');
  deBeto.socket.send('no es JSON');
  deBeto.socket.terminate();
  expect((await deAna.recibir('sale')).conexion).toBe(persona.conexion);
  expect(deAna.mensajes.filter((m) => m.tipo === 'presencia')).toEqual([]);
});

test('perder el acceso o la sesión saca del diagrama al momento', async () => {
  const { ana, beto, ruta, miembro } = await preparar();
  const deBeto = await abrir(beto, ruta);
  const deAna = await abrir(ana, ruta);
  await deAna.recibir('entrada');
  await ana('PATCH', miembro, { rol: 'lector' });
  await deBeto.recibir('acceso');
  expect(deBeto.cerrado()).toBe(false);
  // Un lector no hace ver a los demás que mueve algo.
  deBeto.socket.send(
    JSON.stringify({ cursor: null, elegidos: [], arrastre: { a: { x: 1, y: 1 } } }),
  );
  expect((await deAna.recibir('presencia')).arrastre).toEqual({});

  await ana('DELETE', miembro);
  await deBeto.recibir('acceso');
  await vi.waitFor(() => expect(deBeto.cerrado()).toBe(true));
  await ana('DELETE', '/api/sesion');
  await vi.waitFor(() => expect(deAna.cerrado()).toBe(true));
});

test('solo entra quien puede ver el diagrama, y desde la misma dirección', async () => {
  const { ana, beto, ruta, miembro } = await preparar();
  await ana('DELETE', miembro);
  await expect(abrir(beto, ruta)).rejects.toThrow('404');
  await expect(abrir(e.navegador() as Pedir, ruta)).rejects.toThrow('401');
  await expect(abrir(ana, ruta, { origin: 'http://otra.test' })).rejects.toThrow('403');
  const dentro = await abrir(ana, ruta, { origin: 'http://esquemia.test' });
  await dentro.recibir('entrada');
});

test('una cuenta no abre conexiones sin límite', async () => {
  const { ana, beto, ruta } = await preparar();
  for (let i = 0; i < 50; i++) await (await abrir(ana, ruta)).recibir('entrada');
  const sobra = await abrir(ana, ruta);
  await vi.waitFor(() => expect(sobra.cerrado()).toBe(true));
  await (await abrir(beto, ruta)).recibir('entrada');
});

test('borrar el diagrama, cambiar la contraseña o borrar la cuenta corta la conexión', async () => {
  const { ana, beto, ruta } = await preparar();
  const deBeto = await abrir(beto, ruta);
  const nueva = { actual: CLAVE, nueva: 'otra clave larga' };
  const otraPestana = e.navegador() as Pedir;
  await otraPestana('POST', '/api/sesion', { correo: 'beto@x.com', contrasena: CLAVE });
  await otraPestana('POST', '/api/cuenta/contrasena', nueva);
  await vi.waitFor(() => expect(deBeto.cerrado()).toBe(true));

  const otra = await abrir(Object.assign(otraPestana, beto, { cookie: otraPestana.cookie }), ruta);
  await otra.recibir('entrada');
  await otraPestana('POST', '/api/cuenta/borrar', { contrasena: nueva.nueva });
  await vi.waitFor(() => expect(otra.cerrado()).toBe(true));

  const deAna = await abrir(ana, ruta);
  await deAna.recibir('entrada');
  await ana('DELETE', ruta);
  await vi.waitFor(() => expect(deAna.cerrado()).toBe(true));
});

test('un cambio con otra forma se rechaza, y uno enorme no detiene el servidor', async () => {
  const { ana, ruta } = await preparar();
  const enviar = (parche: object) =>
    ana('POST', `${ruta}/cambios`, { desde: 1, envio: `e${Math.random()}`, parche });
  const malos = [
    { poner: { tablas: 'hola' } },
    { poner: { tablas: [null] } },
    { quitar: ['tablas'] },
    { quitar: ['relaciones'] },
    { poner: { motor: 'postgresql' } },
    { listas: { tablas: { poner: [{ valor: { id: 'a' }, tras: null }] } } },
  ];
  for (const malo of malos) {
    expect((await enviar(malo)).estado, JSON.stringify(malo)).toBe(422);
  }
  const muchas = Array.from({ length: 100_000 }, (_, i) => ({ valor: { id: `t${i}` }, tras: 'x' }));
  const antes = performance.now();
  expect((await enviar({ listas: { tablas: { poner: muchas } } })).estado).toBe(422);
  expect(performance.now() - antes).toBeLessThan(5000);
  expect((await ana('GET', ruta)).datos).toMatchObject({ revision: 1, contenido: { tablas: [] } });
});

test('una propuesta retirada deja de verse también en vivo', async () => {
  const { ana, beto, ruta } = await preparar();
  const { datos } = await ana('GET', ruta);
  const copia = (await beto('POST', `${ruta}/propuestas`, {})).datos.id;
  const url = `/api/diagramas/${copia}`;
  await expect(abrir(ana, url)).rejects.toThrow('404');
  await beto('POST', `${url}/cambios`, {
    desde: (await beto('GET', url)).datos.revision,
    envio: 'a',
    parche: diferencia(datos.contenido, crearTabla(datos.contenido, 0, 0, 'una')),
  });
  const revisores = (await beto('GET', `/api/propuestas/${copia}`)).datos.posibles.map(
    (x: { id: number }) => x.id,
  );
  await beto('POST', `/api/propuestas/${copia}/pedir`, { titulo: 'x', revisores });
  const deAna = await abrir(ana, url);
  const deBeto = await abrir(beto, url);
  await deAna.recibir('entrada');
  await beto('POST', `/api/propuestas/${copia}/retirar`);
  await vi.waitFor(() => expect(deAna.cerrado()).toBe(true));
  expect(deBeto.cerrado()).toBe(false);
});
