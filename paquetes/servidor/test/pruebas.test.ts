import {
  crearObjeto,
  fotoDePropuesta,
  type PedidoEnsayo,
  type PlanDePrueba,
  planDe,
} from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tienda } from '../../nucleo/test/casos-objetos.ts';
import { leerConfig } from '../src/config.ts';
import { ErrorApi } from '../src/errores.ts';
import { Laboratorio } from '../src/pruebas/laboratorio.ts';
import { crearEntorno, type Entorno } from './ayuda.ts';

/** Un motor que contesta lo que se le pida, sin salir de aquí. */
class Falso extends Laboratorio {
  pedidos: { plan: PlanDePrueba; señal: AbortSignal }[] = [];
  ensayos: PedidoEnsayo[] = [];
  seguir = Promise.withResolvers<void>();
  override async probar(plan: PlanDePrueba, señal: AbortSignal) {
    this.pedidos.push({ plan, señal });
    await this.seguir.promise;
    return { tablas: [], cambios: [], mensajes: [], avisos: [], milisegundos: 1 };
  }
  override async ensayar(pedido: PedidoEnsayo) {
    this.ensayos.push(pedido);
    await this.seguir.promise;
    return {
      tablas: 1,
      filas: 3,
      sentencias: 1,
      distintas: [],
      quedan: [],
      sinVolver: [],
      deshacer: '',
      advertencias: [],
      alDeshacer: [],
      avisos: [],
      milisegundos: 1,
    };
  }
}

const c = crearObjeto(tienda('mysql'), {
  clase: 'vista',
  nombre: 'v',
  sql: 'CREATE VIEW v AS SELECT 1 AS uno',
  x: 0,
  y: 0,
});
const [vista] = c.objetos ?? [];
if (!vista) throw new Error();
const plan = planDe('mysql', c, vista);
const DESTINO = { servidor: 'x', puerto: 1, usuario: 'x', contrasena: 'secreta-del-motor' };

let e: Entorno;
let falso: Falso;
type Persona = Awaited<ReturnType<Entorno['registrar']>>;
let ana: Persona;
let ruta: string;
beforeEach(async () => {
  falso = new Falso({ mysql: DESTINO });
  e = crearEntorno({ laboratorio: falso });
  ana = await e.registrar('Ana', 'ana@x.com');
  const { id: proyecto } = (await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' }))
    .datos;
  const { id } = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'D', motor: 'mysql' })
  ).datos;
  ruta = `/api/diagramas/${id}/probar`;
  for (const [nombre, rol] of [
    ['Beto', 'editor'],
    ['Caro', 'lector'],
  ] as const) {
    await e.registrar(nombre, `${nombre}@x.com`);
    await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo: `${nombre}@x.com`, rol });
  }
});
afterEach(() => e.cerrar());

const entrar = async (nombre: string) => {
  const pedir = e.navegador();
  await pedir('POST', '/api/sesion', {
    correo: `${nombre}@x.com`.toLowerCase(),
    contrasena: 'una clave larga',
  });
  return pedir;
};

test('prueban el dueño y los editores, y nadie más', async () => {
  falso.seguir.resolve();
  expect((await ana('POST', ruta, plan)).estado).toBe(200);
  expect((await (await entrar('Beto'))('POST', ruta, plan)).estado).toBe(200);
  expect(falso.pedidos).toHaveLength(2);
  expect((await (await entrar('Caro'))('POST', ruta, plan)).estado).toBe(403);
  const eva = await e.registrar('Eva', 'eva@x.com');
  expect((await eva('POST', ruta, plan)).estado).toBe(404);
  expect((await e.navegador()('POST', ruta, plan)).estado).toBe(401);
  expect(falso.pedidos).toHaveLength(2);
});

test('una prueba a la vez por persona, y solo del motor del diagrama', async () => {
  const primera = ana('POST', ruta, plan);
  await vi.waitFor(() => expect(falso.pedidos).toHaveLength(1));
  expect((await ana('POST', ruta, plan)).estado).toBe(409);
  falso.seguir.resolve();
  expect((await primera).estado).toBe(200);
  expect((await ana('POST', ruta, plan)).estado).toBe(200);

  expect((await ana('POST', ruta, { ...plan, motor: 'mariadb' })).estado).toBe(400);
  expect((await ana('POST', ruta, { motor: 'mysql' })).estado).toBe(400);
  expect((await ana('POST', ruta, { ...plan, objetos: 'x' })).estado).toBe(400);
});

test('ensayar pide lo mismo que probar, y no recibe un script', async () => {
  const aqui = ruta.replace('probar', 'ensayar');
  const foto = fotoDePropuesta({ motor: 'mysql', nombre: 'x' }, null, c);
  const pedido = { motor: 'mysql', foto, despues: c };
  falso.seguir.resolve();
  expect((await ana('POST', aqui, pedido)).estado).toBe(200);
  expect((await (await entrar('Beto'))('POST', aqui, pedido)).estado).toBe(200);
  expect((await (await entrar('Caro'))('POST', aqui, pedido)).estado).toBe(403);
  const eva = await e.registrar('Eva', 'eva@x.com');
  expect((await eva('POST', aqui, pedido)).estado).toBe(404);
  expect((await e.navegador()('POST', aqui, pedido)).estado).toBe(401);

  expect((await ana('POST', aqui, { ...pedido, motor: 'mariadb' })).estado).toBe(400);
  expect((await ana('POST', aqui, { ...pedido, foto: null })).estado).toBe(400);
  expect((await ana('POST', aqui, { ...pedido, despues: 'DROP TABLE x' })).estado).toBe(400);
  expect((await ana('POST', aqui, { ...pedido, script: 'DROP TABLE x' })).estado).toBe(200);
  expect(falso.ensayos).toHaveLength(3);
  for (const x of falso.ensayos) expect(x).not.toHaveProperty('script');

  // Cuenta junto con las pruebas: una cosa a la vez.
  falso.seguir = Promise.withResolvers<void>();
  const primera = ana('POST', aqui, pedido);
  await vi.waitFor(() => expect(falso.ensayos).toHaveLength(4));
  expect((await ana('POST', ruta, plan)).estado).toBe(409);
  falso.seguir.resolve();
  expect((await primera).estado).toBe(200);
});

test('dice qué motores hay solo a quien entró, y nunca su contraseña', async () => {
  expect((await e.navegador()('GET', '/api/sesion')).datos.motoresDePrueba).toEqual([]);
  const { datos, respuesta } = await ana('GET', '/api/sesion');
  expect(datos.motoresDePrueba).toEqual(['mysql']);
  expect(respuesta.body).not.toContain('secreta');
});

test('sin motor, o con uno que no contesta, lo dice', async () => {
  const señal = new AbortController().signal;
  await expect(new Laboratorio({}).probar(plan, señal)).rejects.toThrow(
    'Esta instalación no tiene MySQL para probar.',
  );
  const nadie = new Laboratorio({ mysql: { ...DESTINO, servidor: '127.0.0.1' } });
  const error = await nadie.probar(plan, señal).catch((x) => x);
  expect(error).toBeInstanceOf(ErrorApi);
  expect(error.message).toMatch(/^El MySQL de pruebas no contesta/);
  expect(error.message).not.toContain('127.0.0.1');
  await vi.waitFor(() => expect(nadie.corriendo).toBe(0));
});

test('los motores se encienden con COMPOSE_PROFILES, y piden una clave', () => {
  const leer = (MOTORES_DE_PRUEBA: string, CLAVE_DE_PRUEBAS = '') =>
    leerConfig({ MOTORES_DE_PRUEBA, CLAVE_DE_PRUEBAS }).pruebas;
  expect(leer('')).toEqual({});
  expect(leer('otra-cosa')).toEqual({});
  expect(() => leer('mysql')).toThrow(/CLAVE_DE_PRUEBAS/);
  expect(() => leer('mysql', 'corta')).toThrow(/CLAVE_DE_PRUEBAS/);
  const clave = 'una-clave-larga';
  expect(leer('mysql, sqlserver,otra-cosa', clave)).toEqual({
    mysql: { servidor: 'pruebas-mysql', puerto: 3306, usuario: 'root', contrasena: clave },
    sqlserver: {
      servidor: 'pruebas-sqlserver',
      puerto: 1433,
      usuario: 'sa',
      contrasena: `Aa1-${clave}`,
    },
  });
});
