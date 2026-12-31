import {
  agregarCampo,
  aplicarCambio,
  type ContenidoDiagrama,
  cambiarCampo,
  contar,
  crearTabla,
  diagramaVacio,
  diferencia,
  type FotoBase,
  fotoDe,
  type Lectura,
} from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { SIN_LIMITES } from '../src/config.ts';
import { Cupos } from '../src/cupos.ts';
import { ErrorApi } from '../src/errores.ts';
import { Lecturas } from '../src/lecturas.ts';
import { Llavero } from '../src/llavero.ts';
import { Revisor, siguiente } from '../src/revisor.ts';
import { DIA } from '../src/seguridad.ts';
import { crearEntorno, type Entorno } from './ayuda.ts';

const SECRETO = 'clave-de-la-base';
const lectura = (script: string): Lectura => ({ base: 'tienda', esquema: 'public', script });
const CLIENTE = 'CREATE TABLE cliente (id integer PRIMARY KEY, nombre text);';
const CON_TELEFONO = 'CREATE TABLE cliente (id integer PRIMARY KEY, nombre text, telefono text);';

let e: Entorno;
type Persona = Awaited<ReturnType<Entorno['registrar']>>;
/** Administra y es dueña. */
let ana: Persona;
/** Edita, y no conecta bases. */
let caro: Persona;
/** Solo puede ver. */
let dani: Persona;
let eva: Persona;
let proyecto: number;
let diagrama: number;
let conexion: number;
/** Lo que contesta la base la próxima vez que se lee. */
let base: () => Promise<Lectura>;
let leidas: string[];
let revisor: Revisor;

const crearConexion = async (cambios: object = {}, en = proyecto) =>
  (
    await ana('POST', `/api/proyectos/${en}/conexiones`, {
      nombre: 'Producción',
      motor: 'postgresql',
      servidor: '127.0.0.1',
      puerto: 1,
      base: 'tienda',
      esquema: '',
      usuario: 'lector',
      cifrado: 'no',
      ca: '',
      contrasena: SECRETO,
      ...cambios,
    })
  ).datos.id as number;

const contenido = async (id = diagrama): Promise<ContenidoDiagrama> =>
  (await ana('GET', `/api/diagramas/${id}`)).datos.contenido;
/** Con la base ya leída, los cambios van en una propuesta, que aquí aplica quien la hace. */
const dibujar = async (nuevo: ContenidoDiagrama) => {
  const { protegido, contenido: actual } = (await ana('GET', `/api/diagramas/${diagrama}`)).datos;
  if (!protegido || !actual.tablas.length) return cambiar(nuevo, diagrama);
  const { id } = (await ana('POST', `/api/diagramas/${diagrama}/propuestas`, {})).datos;
  await cambiar(nuevo, id);
  const { revision, revisionDestino } = (await ana('GET', `/api/propuestas/${id}`)).datos;
  const r = await ana('POST', `/api/propuestas/${id}/aplicar`, { revision, revisionDestino });
  expect(r.estado).toBe(204);
};
const cambiar = async (nuevo: ContenidoDiagrama, id: number) => {
  const { revision, contenido: actual } = (await ana('GET', `/api/diagramas/${id}`)).datos;
  const parche = diferencia(actual, nuevo);
  expect(aplicarCambio(actual, parche)).not.toHaveProperty('motivo');
  const r = await ana('POST', `/api/diagramas/${id}/cambios`, {
    desde: revision,
    envio: crypto.randomUUID(),
    parche,
    aparte: false,
  });
  expect(r.estado).toBe(200);
};
const guardarFoto = (foto: FotoBase, id = diagrama, de: number | string = conexion) =>
  ana('PUT', `/api/diagramas/${id}/foto?conexion=${de}`, foto);
const estado = async (quien = ana) =>
  (await quien('GET', `/api/diagramas/${diagrama}/revision`)).datos;
const cadaDia = (quien: Persona, diaria = true) =>
  quien('PUT', `/api/diagramas/${diagrama}/revision`, { diaria });
const manana =
  (dias = 1) =>
  () =>
    Date.now() + dias * DIA + 1000;
const fila = () => e.base.selectFrom('revision_base').selectAll().executeTakeFirstOrThrow();
const agregar = (nombre: string) => async () => {
  const c = await contenido();
  const t = c.tablas[0]?.id ?? '';
  await dibujar(agregarCampo(c, t, { nombre, tipo: 'text', parametros: '', nulo: true }));
};

beforeEach(async () => {
  e = crearEntorno();
  ana = await e.registrar('Ana', 'ana@x.com');
  caro = await e.registrar('Caro', 'caro@x.com');
  dani = await e.registrar('Dani', 'dani@x.com');
  eva = await e.registrar('Eva', 'eva@x.com');
  proyecto = (await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' })).datos.id;
  diagrama = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'D', motor: 'postgresql' })
  ).datos.id;
  for (const [correo, rol] of [
    ['caro@x.com', 'editor'],
    ['dani@x.com', 'lector'],
  ]) {
    await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo, rol });
  }
  conexion = await crearConexion();
  const foto = fotoDe('postgresql', lectura(CLIENTE), 'Producción', diagramaVacio('postgresql'));
  await dibujar(foto.contenido);
  expect((await guardarFoto(foto)).estado).toBe(204);

  const lecturas = new Lecturas(new Llavero(e.carpeta), []);
  leidas = [];
  base = async () => lectura(CLIENTE);
  const leer: Lecturas['leer'] = async (c, contrasena) => {
    leidas.push(`${c.nombre} ${contrasena}`);
    return base();
  };
  const cupos = new Cupos(e.base, SIN_LIMITES);
  revisor = new Revisor(e.base, { abrir: (c) => lecturas.abrir(c), leer }, cupos);
});
afterEach(() => e.cerrar());

test('el diagrama recuerda de qué conexión salió', async () => {
  expect(await estado()).toMatchObject({
    revision: {
      conexion: { id: conexion, nombre: 'Producción', guardada: true },
      diaria: false,
      enBase: 0,
      pendientes: 0,
      pendientesDesde: null,
      fallo: null,
    },
    aviso: null,
  });
  // Una de otro proyecto o de otro motor no cuenta, ni un valor inventado.
  const otro = (await ana('POST', '/api/proyectos', { nombre: 'O', descripcion: '' })).datos.id;
  const foto = (await ana('GET', `/api/diagramas/${diagrama}/foto`)).datos.foto;
  const ajenas = [await crearConexion({}, otro), await crearConexion({ motor: 'mysql' }), 'x', 1.5];
  for (const de of ajenas) {
    expect((await guardarFoto(foto, diagrama, de)).estado).toBe(204);
    expect((await fila()).conexion_id).toBe(conexion);
  }
  expect((await guardarFoto({ ...foto, fecha: 'ayer' })).estado).toBe(400);
});

test('separa lo que cambió en la base de lo que falta ejecutar', async () => {
  await agregar('correo')();
  expect(await estado()).toMatchObject({ revision: { enBase: 0, pendientes: 1 }, aviso: null });

  await cadaDia(ana);
  base = async () => lectura(CON_TELEFONO);
  await revisor.revisarPendientes();
  expect(leidas).toEqual([]);
  await revisor.revisarPendientes(manana());
  expect(leidas).toEqual([`Producción ${SECRETO}`]);
  expect(await estado(caro)).toMatchObject({
    revision: { enBase: 1, pendientes: 1 },
    aviso: { clase: 'base', n: 1 },
  });
  const tarjeta = async (quien: Persona) =>
    (await quien('GET', `/api/proyectos/${proyecto}`)).datos.diagramas[0].aviso;
  expect(await tarjeta(caro)).toEqual({ clase: 'base', n: 1 });
  expect(await tarjeta(dani)).toEqual({ clase: 'diferencias' });
  // Quien solo mira no sabe de qué base salió ni qué cambió.
  expect(await estado(dani)).toEqual({ revision: null, aviso: { clase: 'diferencias' } });

  // Al comparar, lo que se dejó como estaba pasa a ser algo que falta ejecutar.
  const { foto } = (await caro('GET', `/api/diagramas/${diagrama}/revision/foto`)).datos;
  expect(foto.contenido.tablas[0].campos.map((c: { nombre: string }) => c.nombre)).toContain(
    'telefono',
  );
  await guardarFoto(foto);
  expect(await estado()).toMatchObject({ revision: { enBase: 0, pendientes: 2 }, aviso: null });
  // Se dice cuando ya pasó un día.
  const hace = new Date(Date.now() - 5 * DIA).toISOString();
  await e.base.updateTable('revision_base').set({ pendientes_desde: hace }).execute();
  expect((await estado()).aviso).toEqual({ clase: 'script', n: 2, desde: hace });
  // Y no vuelve a empezar la cuenta porque el diagrama siga cambiando.
  await agregar('nota')();
  expect((await estado()).aviso).toEqual({ clase: 'script', n: 3, desde: hace });
});

test('al quedar iguales se empieza a contar desde ahí', async () => {
  await cadaDia(ana);
  await agregar('telefono')();
  expect(await estado()).toMatchObject({ revision: { pendientes: 1 } });
  // Alguien ejecutó el script.
  base = async () => lectura(CON_TELEFONO);
  await revisor.revisarPendientes(manana());
  expect(await estado()).toMatchObject({ revision: { enBase: 0, pendientes: 0 }, aviso: null });
  // Lo que cambia ahora en el diagrama no se confunde con algo que cambió en la base.
  const c = await contenido();
  const [t] = c.tablas;
  const campo = t?.campos.find((x) => x.nombre === 'telefono');
  await dibujar(cambiarCampo(c, t?.id ?? '', campo?.id ?? '', { nulo: false }));
  expect(await estado()).toMatchObject({
    revision: { enBase: 0, pendientes: 1, conexion: { id: conexion }, diaria: true },
  });
});

test('solo la activa quien puede conectar bases, y la apaga cualquiera que edite', async () => {
  expect((await cadaDia(caro)).estado).toBe(403);
  expect((await cadaDia(dani)).estado).toBe(403);
  expect((await cadaDia(eva)).estado).toBe(404);
  expect((await cadaDia(ana)).estado).toBe(204);
  expect((await estado(caro)).revision.diaria).toBe(true);
  expect((await cadaDia(dani, false)).estado).toBe(403);
  expect((await cadaDia(caro, false)).estado).toBe(204);
  await revisor.revisarPendientes(manana());
  expect(leidas).toEqual([]);

  await ana('DELETE', `/api/conexiones/${conexion}/contrasena`);
  expect((await cadaDia(ana)).estado).toBe(409);
  await ana('DELETE', `/api/conexiones/${conexion}`);
  expect((await cadaDia(ana)).estado).toBe(409);

  const ruta = `/api/diagramas/${diagrama}/revision`;
  const pedir = { contrasena: 'x' };
  expect((await dani('POST', ruta, pedir)).estado).toBe(403);
  expect((await eva('POST', ruta, pedir)).estado).toBe(404);
  expect((await caro('POST', ruta, pedir)).estado).toBe(409);
  expect((await eva('GET', ruta)).estado).toBe(404);
  expect((await dani('GET', `${ruta}/foto`)).estado).toBe(403);
  expect((await eva('GET', `${ruta}/foto`)).estado).toBe(404);
  const anonimo = e.navegador();
  expect((await anonimo('GET', ruta)).estado).toBe(401);
  expect((await anonimo('GET', `${ruta}/foto`)).estado).toBe(401);
  expect((await anonimo('POST', ruta, pedir)).estado).toBe(401);
  expect((await anonimo('PUT', ruta, { diaria: false })).estado).toBe(401);
});

test('sin conexión o sin contraseña se detiene, y lo dice', async () => {
  await cadaDia(ana);
  await ana('DELETE', `/api/conexiones/${conexion}/contrasena`);
  await revisor.revisarPendientes(manana());
  expect(leidas).toEqual([]);
  expect((await estado(caro)).aviso).toEqual({ clase: 'detenida', por: 'contrasena' });
  expect((await estado(dani)).aviso).toBeNull();
  await ana('DELETE', `/api/conexiones/${conexion}`);
  await revisor.revisarPendientes(manana(3));
  expect(leidas).toEqual([]);
  expect(await estado()).toMatchObject({
    revision: { conexion: null, diaria: true },
    aviso: { clase: 'detenida', por: 'conexion' },
  });
  // Con otra conexión sigue donde estaba.
  conexion = await crearConexion({ nombre: 'Nueva' });
  await guardarFoto((await ana('GET', `/api/diagramas/${diagrama}/foto`)).datos.foto);
  expect((await estado()).aviso).toBeNull();
  await revisor.revisarPendientes(manana(5));
  expect(leidas).toEqual([`Nueva ${SECRETO}`]);
});

test('si la base no contesta lo dice y prueba otra vez al día siguiente', async () => {
  await cadaDia(ana);
  base = async () => {
    throw new ErrorApi(422, 'La base no responde.');
  };
  await revisor.revisarPendientes(manana());
  await revisor.revisarPendientes(manana());
  expect(leidas).toHaveLength(1);
  expect(await estado()).toMatchObject({
    revision: { fallo: { motivo: 'La base no responde.' }, enBase: 0 },
    aviso: { clase: 'detenida', por: 'fallo' },
  });
  // Lo inesperado no se le cuenta a nadie, y sale en el registro.
  base = async () => {
    throw new Error('secreto interno');
  };
  await expect(revisor.revisarPendientes(manana(2))).rejects.toThrow('secreto interno');
  expect(JSON.stringify(await estado())).not.toContain('secreto');
  // Una base que ya no cabe en un diagrama no es una base vacía.
  const muchas = Array.from({ length: 1001 }, (_, i) => `CREATE TABLE t${i} (id integer);`);
  base = async () => lectura(muchas.join(''));
  await revisor.revisarPendientes(manana(3));
  expect(await estado()).toMatchObject({
    revision: { enBase: 0, fallo: { motivo: expect.stringContaining('1000 tablas') } },
  });
  base = async () => lectura(CLIENTE);
  await revisor.revisarPendientes(manana(4));
  expect(leidas).toHaveLength(4);
  expect(await estado()).toMatchObject({ revision: { fallo: null }, aviso: null });
});

test('las revisa de una en una, y al apagar no empieza otra', async () => {
  await cadaDia(ana);
  const otro = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'B', motor: 'postgresql' })
  ).datos.id;
  await guardarFoto((await ana('GET', `/api/diagramas/${diagrama}/foto`)).datos.foto, otro);
  await ana('PUT', `/api/diagramas/${otro}/revision`, { diaria: true });
  const abierta = Promise.withResolvers<Lectura>();
  base = () => abierta.promise;
  const vuelta = revisor.revisarPendientes(manana());
  await revisor.revisarPendientes(manana());
  await expect.poll(() => leidas).toHaveLength(1);
  const apagado = revisor.detener();
  abierta.resolve(lectura(CLIENTE));
  await Promise.all([vuelta, apagado]);
  await revisor.revisarPendientes(manana(9));
  expect(leidas).toHaveLength(1);
});

test('cada una conserva su hora aunque Esquemia estuviera apagado', () => {
  const tocaba = '2026-12-20T14:30:00.000Z';
  const a = (ahora: string) => siguiente(tocaba, Date.parse(ahora));
  expect(a('2026-12-20T14:30:20Z')).toBe('2026-12-21T14:30:00.000Z');
  expect(a('2026-12-21T14:29:00Z')).toBe('2026-12-21T14:30:00.000Z');
  expect(a('2026-12-25T20:00:00Z')).toBe('2026-12-26T14:30:00.000Z');
});

test('revisar ahora pide la contraseña si no está guardada, y la usa el servidor', async () => {
  const revisar = (contrasena: string | null) =>
    caro('POST', `/api/diagramas/${diagrama}/revision`, { contrasena });
  const r = await revisar(null);
  expect(r.estado).toBe(422);
  expect(r.datos.error).toContain('127.0.0.1:1 no responde');
  expect(r.datos.error).not.toContain(SECRETO);
  // Falló quien la pidió, no la revisión de cada día.
  expect((await estado()).revision.fallo).toBeNull();
  await ana('DELETE', `/api/conexiones/${conexion}/contrasena`);
  expect(await revisar(null)).toMatchObject({ estado: 400, datos: { campo: 'contrasena' } });
});

test('olvidar la lectura no olvida la conexión, y borrar el diagrama se lleva todo', async () => {
  await agregar('correo')();
  await estado();
  expect((await caro('DELETE', `/api/diagramas/${diagrama}/foto`)).estado).toBe(204);
  expect(await estado()).toMatchObject({
    revision: { conexion: { id: conexion }, fecha: null, pendientes: 0 },
    aviso: null,
  });
  expect((await ana('GET', `/api/diagramas/${diagrama}/revision/foto`)).estado).toBe(404);
  await ana('DELETE', `/api/diagramas/${diagrama}`);
  expect(await e.base.selectFrom('revision_base').selectAll().execute()).toEqual([]);
});

test('un diagrama con otra tabla se dibuja sin perder la cuenta', async () => {
  await dibujar(crearTabla(await contenido(), 0, 0, 'nueva'));
  expect((await estado()).revision.pendientes).toBe(1);
});

test('lo que la cuenta no puede ver no se cuenta como algo que falta', () => {
  const tabla = 'CREATE TABLE a (id INT PRIMARY KEY, x INT);';
  const conTrigger = `${tabla}
    DELIMITER //
    CREATE TRIGGER tr BEFORE INSERT ON a FOR EACH ROW SET NEW.x = 1//
    DELIMITER ;`;
  const leida = (script: string, sinRutinas: boolean): Lectura => ({
    base: 'b',
    esquema: '',
    script,
    ...(sinRutinas && { sinRutinas }),
  });
  const completa = fotoDe('mysql', leida(conTrigger, false), 'x', diagramaVacio('mysql'));
  const { contenido: c } = completa;
  expect(c.objetos).toHaveLength(1);
  const contarla = (sinRutinas: boolean) =>
    contar('mysql', fotoDe('mysql', leida(tabla, sinRutinas), 'x', c, completa), c, completa);
  expect(contarla(true)).toEqual({ enBase: 0, pendientes: 0 });
  // Si la cuenta sí puede verlo, es que alguien lo quitó.
  expect(contarla(false)).toEqual({ enBase: 1, pendientes: 0 });
});
