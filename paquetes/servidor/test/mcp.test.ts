import type { ClavesMcp, Propuesta } from '@esquemia/nucleo';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
let direccion: string;
let clientes: Client[] = [];
beforeEach(async () => {
  e = crearEntorno();
  direccion = await e.app.listen({ port: 0, host: '127.0.0.1' });
});
afterEach(async () => {
  for (const c of clientes) await c.close();
  clientes = [];
  await e.cerrar();
});

type Quien = Awaited<ReturnType<Entorno['registrar']>>;
type Operacion = Record<string, unknown> & { hacer: string };

/** Ana es dueña y administra; Beto edita y Dani solo ve. Hay otro proyecto que es solo de Ana. */
async function preparar() {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const beto = await e.registrar('Beto', 'beto@x.com');
  const dani = await e.registrar('Dani', 'dani@x.com');
  await encender(ana, true);
  const crear = async (nombre: string): Promise<number> =>
    (await ana('POST', '/api/proyectos', { nombre })).datos.id;
  const proyecto = await crear('Tienda');
  const aparte = await crear('Secreto');
  await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo: 'beto@x.com', rol: 'editor' });
  await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo: 'dani@x.com', rol: 'lector' });
  const dibujar = async (en: number, plantilla: string): Promise<number> =>
    (
      await ana('POST', `/api/proyectos/${en}/diagramas`, {
        nombre: 'Ventas',
        motor: 'mysql',
        plantilla,
      })
    ).datos.id;
  return {
    ana,
    beto,
    dani,
    proyecto,
    aparte,
    diagrama: await dibujar(proyecto, 'tienda'),
    otro: await dibujar(aparte, ''),
  };
}

const encender = (admin: Quien, mcp: boolean) =>
  admin('PUT', '/api/administracion/ajustes', {
    registroAbierto: true,
    verificarCorreo: true,
    mcp,
  });

async function clavePara(quien: Quien, proyectos: number[], propone = true) {
  const r = await quien('POST', '/api/mcp/claves', {
    nombre: 'Portátil',
    propone,
    dias: 90,
    proyectos,
  });
  expect(r.estado).toBe(201);
  return r.datos as { id: number; clave: string };
}

/** Un cliente de verdad, por la red. El de antes empieza con `initialize`, y el nuevo no. */
async function conectar(clave: string, modo: 'legacy' | 'auto' = 'auto') {
  const cliente = new Client(
    { name: 'prueba', version: '1.0.0' },
    { versionNegotiation: { mode: modo } },
  );
  await cliente.connect(
    new StreamableHTTPClientTransport(new URL(`${direccion}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${clave}` } },
    }),
  );
  clientes.push(cliente);
  const pedir = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await cliente.callTool({ name, arguments: args });
    const [parte] = r.content as { type: string; text: string }[];
    const texto = parte?.text ?? '';
    return { mal: !!r.isError, texto, datos: r.isError ? null : JSON.parse(texto) };
  };
  return Object.assign(pedir, { cliente });
}

const post = (cabeceras: Record<string, string>, cuerpo: object = {}) =>
  fetch(`${direccion}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...cabeceras,
    },
    body: JSON.stringify(cuerpo),
  });

const LEE = [
  'listar_diagramas',
  'ver_diagrama',
  'ver_tablas',
  'ver_script',
  'revisar',
  'ver_propuesta',
];
const CLIENTES: Operacion = {
  hacer: 'crear_tabla',
  tabla: 'cupon',
  campos: [
    { nombre: 'id', tipo: 'BIGINT', pk: true, autoincremento: true },
    { nombre: 'codigo', tipo: 'VARCHAR(20)', unico: true },
  ],
};

test.each(['auto', 'legacy'] as const)('un cliente MCP lee los diagramas (%s)', async (modo) => {
  const { ana, proyecto, diagrama } = await preparar();
  const { clave } = await clavePara(ana, [proyecto], false);
  const pedir = await conectar(clave, modo);
  const { tools } = await pedir.cliente.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual([...LEE].sort());
  expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);

  const { datos } = await pedir('listar_diagramas');
  expect(datos).toEqual([
    {
      proyecto,
      nombre: 'Tienda',
      puedesProponer: false,
      diagramas: [{ diagrama, nombre: 'Ventas', motor: 'mysql' }],
    },
  ]);
  const visto = (await pedir('ver_diagrama', { diagrama })).datos;
  expect(visto.tablas.length).toBeGreaterThan(2);
  const [tabla] = visto.tablas;
  const fondo = (await pedir('ver_tablas', { diagrama, nombres: [tabla.nombre, 'nada'] })).datos;
  expect(fondo.tablas[0]).toMatchObject({ tabla: tabla.nombre });
  expect(fondo.tablas[0].campos.some((c: { pk?: boolean }) => c.pk)).toBe(true);
  expect(fondo.noEstan).toEqual(['nada']);
  expect((await pedir('ver_script', { diagrama })).datos.script).toContain('CREATE TABLE');
  expect((await pedir('revisar', { diagrama })).mal).toBe(false);

  const { claves } = (await ana('GET', '/api/mcp/claves')).datos as ClavesMcp;
  expect(claves[0]?.ultimoUso).not.toBeNull();
});

test('proponer no toca el diagrama, y una persona lo aplica', async () => {
  const { ana, proyecto, diagrama } = await preparar();
  const antes = (await ana('GET', `/api/diagramas/${diagrama}`)).datos;
  const pedir = await conectar((await clavePara(ana, [proyecto])).clave);
  const hecha = await pedir('proponer', {
    diagrama,
    titulo: 'Agregar cupones',
    motivo: 'Para la promoción',
    operaciones: [CLIENTES],
  });
  expect(hecha.mal, hecha.texto).toBe(false);
  const id = hecha.datos.propuesta;
  expect(hecha.datos).toMatchObject({
    estado: 'borrador',
    enlace: `http://esquemia.test/propuestas/${id}`,
    problemasNuevos: [],
  });
  expect(hecha.datos.cambios).toContainEqual(
    expect.objectContaining({ que: 'tabla', nombre: 'cupon' }),
  );

  // Con el id de la propuesta sigue en ella.
  const sigue = await pedir('proponer', {
    diagrama: id,
    operaciones: [
      {
        hacer: 'agregar_campo',
        tabla: 'cupon',
        campo: { nombre: 'vence', tipo: 'DATE', nulo: true },
      },
    ],
  });
  expect(sigue.datos.propuesta).toBe(id);
  expect((await ana('GET', `/api/diagramas/${diagrama}`)).datos.contenido).toEqual(antes.contenido);

  const p: Propuesta = (await ana('GET', `/api/propuestas/${id}`)).datos;
  expect(p).toMatchObject({
    titulo: 'Agregar cupones',
    motivo: 'Para la promoción',
    claveMcp: 'Portátil',
    esMia: true,
  });
  const cupon = p.despues.tablas.find((t) => t.nombre === 'cupon');
  expect(cupon?.campos.map((c) => c.nombre)).toEqual(['id', 'codigo', 'vence']);
  // La tabla nueva no tapa a las que ya estaban.
  expect(p.antes.tablas.every((t) => t.y < (cupon?.y ?? 0))).toBe(true);

  await ana('POST', `/api/propuestas/${id}/comentarios`, { texto: 'Muy bien' });
  const { datos } = await pedir('ver_propuesta', { propuesta: id });
  expect(datos.comentarios).toMatchObject([{ persona: 'Ana', texto: 'Muy bien' }]);
  expect((await pedir('ver_script', { diagrama: id })).datos.script).toMatch(
    /SIN APROBAR|NOT APPROVED/,
  );

  const { revision, revisionDestino } = p;
  const aplicada = await ana('POST', `/api/propuestas/${id}/aplicar`, {
    revision,
    revisionDestino,
  });
  expect(aplicada.estado).toBe(204);
  const despues = (await ana('GET', `/api/diagramas/${diagrama}`)).datos;
  expect(despues.contenido.tablas).toHaveLength(antes.contenido.tablas.length + 1);
  expect((await pedir('proponer', { diagrama: id, operaciones: [CLIENTES] })).mal).toBe(true);
});

test('si una operación no se puede, no se hace ninguna', async () => {
  const { ana, proyecto, diagrama } = await preparar();
  const pedir = await conectar((await clavePara(ana, [proyecto])).clave);
  const r = await pedir('proponer', {
    diagrama,
    operaciones: [CLIENTES, { hacer: 'quitar_tabla', tabla: 'fantasma' }],
  });
  expect(r.mal).toBe(true);
  expect(r.texto).toContain('fantasma');
  expect((await ana('GET', `/api/proyectos/${proyecto}/propuestas`)).datos).toEqual([]);
});

test('una propuesta en revisión ya no se cambia por MCP', async () => {
  const { ana, beto, proyecto, diagrama } = await preparar();
  const pedir = await conectar((await clavePara(beto, [proyecto])).clave);
  const id = (await pedir('proponer', { diagrama, operaciones: [CLIENTES] })).datos.propuesta;
  const { posibles } = (await beto('GET', `/api/propuestas/${id}`)).datos as Propuesta;
  const revisores = posibles.map((p) => p.id);
  expect(
    (await beto('POST', `/api/propuestas/${id}/pedir`, { titulo: 'Cupones', revisores })).estado,
  ).toBe(204);
  const operaciones = [{ hacer: 'quitar_tabla', tabla: 'cupon' }];
  expect((await pedir('proponer', { diagrama: id, operaciones })).mal).toBe(true);
  // Si piden corregir, sí.
  await ana('POST', `/api/propuestas/${id}/cambios`, { texto: 'Falta la fecha' });
  expect((await pedir('ver_propuesta', { propuesta: id })).datos.comentarios.at(-1)).toMatchObject({
    clase: 'corregir',
    texto: 'Falta la fecha',
  });
  const corrige = [
    { hacer: 'agregar_campo', tabla: 'cupon', campo: { nombre: 'vence', tipo: 'DATE' } },
  ];
  expect((await pedir('proponer', { diagrama: id, operaciones: corrige })).mal).toBe(false);
});

test('lo que propone MCP no se mezcla con lo que empieza la persona', async () => {
  const { beto, ana, proyecto, diagrama } = await preparar();
  await ana('PUT', `/api/diagramas/${diagrama}/proteccion`, { protegido: true });
  const pedir = await conectar((await clavePara(beto, [proyecto])).clave);
  const suya = (await pedir('proponer', { diagrama, operaciones: [CLIENTES] })).datos.propuesta;
  const mia = await beto('POST', `/api/diagramas/${diagrama}/propuestas`, { seguir: true });
  expect(mia.datos).toMatchObject({ nueva: true });
  expect(mia.datos.id).not.toBe(suya);
  // Y al revés: por MCP no se ve lo que hizo la persona.
  expect((await pedir('ver_diagrama', { diagrama: mia.datos.id })).mal).toBe(true);
  expect((await pedir('ver_propuesta', { propuesta: mia.datos.id })).mal).toBe(true);
});

test('crear un diagrama con un script o con operaciones', async () => {
  const { ana, proyecto } = await preparar();
  const pedir = await conectar((await clavePara(ana, [proyecto])).clave);
  const script = `CREATE TABLE autor (id integer PRIMARY KEY, nombre text NOT NULL);
    CREATE TABLE libro (id integer PRIMARY KEY, autor_id integer NOT NULL REFERENCES autor (id));`;
  const sql = await pedir('crear_diagrama', {
    proyecto,
    nombre: 'Biblioteca',
    motor: 'postgresql',
    script,
    operaciones: [
      { hacer: 'crear_indice', tabla: 'libro', nombre: 'ix_autor', campos: ['autor_id'] },
    ],
  });
  expect(sql.mal, sql.texto).toBe(false);
  const { contenido } = (await ana('GET', `/api/diagramas/${sql.datos.diagrama}`)).datos;
  expect(contenido.relaciones).toHaveLength(1);
  expect(contenido.tablas[1].indices).toHaveLength(1);
  const sitios = contenido.tablas.map((t: { x: number; y: number }) => `${t.x},${t.y}`);
  expect(new Set(sitios).size).toBe(2);

  const mongo = await pedir('crear_diagrama', {
    proyecto,
    nombre: 'Pedidos',
    motor: 'mongodb',
    operaciones: [
      {
        hacer: 'crear_tabla',
        tabla: 'pedidos',
        campos: [
          { nombre: 'envio', tipo: 'object' },
          { nombre: 'ciudad', tipo: 'string', dentroDe: 'envio' },
          { nombre: 'etiquetas', tipo: 'string[]' },
        ],
      },
    ],
  });
  expect(mongo.mal, mongo.texto).toBe(false);
  const vista = (
    await pedir('ver_tablas', { diagrama: mongo.datos.diagrama, nombres: ['pedidos'] })
  ).datos.tablas[0].campos;
  expect(vista.map((c: { nombre: string }) => c.nombre)).toEqual([
    '_id',
    'envio',
    'envio.ciudad',
    'etiquetas',
  ]);
  for (const malo of [{ script: 'esto no es (SQL' }, { script: "CREATE TABLE 'x" }, {}]) {
    const datos = { proyecto, nombre: 'Nada', motor: 'mysql', ...malo };
    expect((await pedir('crear_diagrama', datos)).mal).toBe(true);
  }
});

test('una clave no llega más lejos que sus proyectos ni que su persona', async () => {
  const { ana, dani, proyecto, aparte, diagrama, otro } = await preparar();
  const deAna = await conectar((await clavePara(ana, [proyecto])).clave);
  expect((await deAna('ver_diagrama', { diagrama: otro })).mal).toBe(true);
  expect((await deAna('proponer', { diagrama: otro, operaciones: [CLIENTES] })).mal).toBe(true);
  const nuevo = { nombre: 'X', motor: 'mysql', operaciones: [CLIENTES] };
  expect((await deAna('crear_diagrama', { proyecto: aparte, ...nuevo })).mal).toBe(true);

  // Quien solo ve, solo ve, aunque su clave diga otra cosa.
  const deDani = await conectar((await clavePara(dani, [proyecto])).clave);
  expect((await deDani('ver_diagrama', { diagrama })).mal).toBe(false);
  expect((await deDani('proponer', { diagrama, operaciones: [CLIENTES] })).mal).toBe(true);
  expect((await deDani('crear_diagrama', { proyecto, ...nuevo })).mal).toBe(true);
  const ajeno = { nombre: 'x', propone: false, dias: 30, proyectos: [aparte] };
  expect((await dani('POST', '/api/mcp/claves', ajeno)).estado).toBe(400);

  // Al dejar de compartir, su clave deja de ver.
  const gente = (await ana('GET', `/api/proyectos/${proyecto}/miembros`)).datos;
  const id = gente.find((m: { nombre: string }) => m.nombre === 'Dani').id;
  await ana('DELETE', `/api/proyectos/${proyecto}/miembros/${id}`);
  expect((await deDani('ver_diagrama', { diagrama })).mal).toBe(true);
  expect((await deDani('listar_diagramas')).datos).toEqual([]);

  // El dueño cierra el proyecto a todas.
  await ana('PUT', `/api/proyectos/${proyecto}`, { nombre: 'Tienda', mcp: false });
  expect((await deAna('ver_diagrama', { diagrama })).mal).toBe(true);
  await ana('PUT', `/api/proyectos/${proyecto}`, { nombre: 'Tienda' });
  expect((await ana('GET', `/api/proyectos/${proyecto}`)).datos.mcp).toBe(false);
});

test('una clave de solo lectura no ofrece ni acepta cambios', async () => {
  const { ana, proyecto, diagrama } = await preparar();
  const pedir = await conectar((await clavePara(ana, [proyecto], false)).clave);
  const intento = await pedir.cliente
    .callTool({ name: 'proponer', arguments: { diagrama, operaciones: [CLIENTES] } })
    .then((r) => !!r.isError)
    .catch(() => true);
  expect(intento).toBe(true);
  expect((await ana('GET', `/api/proyectos/${proyecto}/propuestas`)).datos).toEqual([]);
});

test('sin una clave que sirva no se entra', async () => {
  const { ana, proyecto } = await preparar();
  const { id, clave } = await clavePara(ana, [proyecto]);
  const con = (x: string) => ({ authorization: `Bearer ${x}` });
  const sin = await post({});
  expect(sin.status).toBe(401);
  expect(sin.headers.get('www-authenticate')).toBe('Bearer');
  expect((await post(con('esq_inventada'))).status).toBe(401);
  // La sesión del navegador no sirve aquí, ni la clave en el resto de Esquemia.
  expect((await post({ cookie: ana.cookie() })).status).toBe(401);
  const api = await fetch(`${direccion}/api/proyectos`, { headers: con(clave) });
  expect(api.status).toBe(401);
  // Ni desde otra página.
  expect((await post({ ...con(clave), origin: 'https://otra.test' })).status).toBe(403);
  for (const method of ['GET', 'DELETE']) {
    expect((await fetch(`${direccion}/mcp`, { method, headers: con(clave) })).status).toBe(405);
  }
  const oauth = await fetch(`${direccion}/.well-known/oauth-protected-resource/mcp`);
  expect(oauth.status).toBe(404);
  // En la base no queda la clave.
  const filas = await e.base.selectFrom('clave_mcp').selectAll().execute();
  expect(JSON.stringify(filas)).not.toContain(clave);

  const lista = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
  expect((await post(con(clave), lista)).status).toBe(200);
  // Varias juntas se saltarían el límite por minuto.
  expect((await post(con(clave), [lista, lista])).status).toBe(400);
  await e.base.updateTable('clave_mcp').set({ fecha_expiracion: '2020-01-01' }).execute();
  expect((await post(con(clave), lista)).status).toBe(401);

  const otra = await clavePara(ana, [proyecto]);
  await encender(ana, false);
  expect((await post(con(otra.clave), lista)).status).toBe(404);
  await encender(ana, true);
  expect((await post(con(otra.clave), lista)).status).toBe(200);
  expect((await ana('DELETE', `/api/mcp/claves/${otra.id}`)).estado).toBe(204);
  expect((await post(con(otra.clave), lista)).status).toBe(401);
  expect(id).not.toBe(otra.id);
});

test('nadie borra ni ve las claves de otra persona', async () => {
  const { ana, beto, proyecto } = await preparar();
  const { id } = await clavePara(ana, [proyecto]);
  expect((await beto('GET', '/api/mcp/claves')).datos.claves).toEqual([]);
  expect((await beto('DELETE', `/api/mcp/claves/${id}`)).estado).toBe(404);
});

test('cerrar todas las sesiones y cambiar la contraseña borran las claves', async () => {
  const { ana, beto, proyecto } = await preparar();
  await clavePara(ana, [proyecto]);
  await clavePara(beto, [proyecto]);
  await ana('DELETE', '/api/sesiones');
  expect(await e.base.selectFrom('clave_mcp').selectAll().execute()).toHaveLength(1);
  const cambio = { actual: CLAVE, nueva: 'otra clave larga' };
  expect((await beto('POST', '/api/cuenta/contrasena', cambio)).estado).toBe(204);
  expect(await e.base.selectFrom('clave_mcp').selectAll().execute()).toHaveLength(0);
});

test('con demasiadas llamadas hay que esperar', async () => {
  const { ana, proyecto } = await preparar();
  const { clave } = await clavePara(ana, [proyecto]);
  const estados = await Promise.all(
    Array.from(
      { length: 130 },
      async () => (await post({ authorization: `Bearer ${clave}` })).status,
    ),
  );
  expect(estados.filter((x) => x === 429)).toHaveLength(10);
});

test('no se queda ninguna conexión abierta esperando cambios', async () => {
  const { ana, proyecto } = await preparar();
  const { clave } = await clavePara(ana, [proyecto]);
  const pedir = await conectar(clave);
  const espera = await pedir.cliente.listen({ toolsListChanged: true }).then(
    () => 'abierta',
    () => 'cerrada',
  );
  expect(espera).toBe('cerrada');
});
