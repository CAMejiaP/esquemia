import {
  agregarCampo,
  borrarNodos,
  type ContenidoDiagrama,
  cambiarCampo,
  crearTabla,
  diagramaVacio,
  diferencia,
  fotoDe,
  generarScript,
  moverNodos,
  type Propuesta,
} from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeEach(() => {
  e = crearEntorno({ conCorreo: true });
});
afterEach(() => e.cerrar());

type Quien = Awaited<ReturnType<Entorno['registrar']>>;

/** Ana es dueña; Beto edita, Caro edita y aprueba, Dani solo ve y Eva no está en el proyecto. */
async function preparar() {
  const conCuenta = async (nombre: string) => {
    const correo = `${nombre.toLowerCase()}@x.com`;
    const pedir = await e.registrar(nombre, correo);
    if (pedir.registro.datos.porConfirmar) {
      await pedir('POST', '/api/cuenta/confirmar', { token: e.tokenPara(correo) });
      await pedir('POST', '/api/sesion', { correo, contrasena: CLAVE });
    }
    return pedir;
  };
  const ana = await conCuenta('Ana');
  const beto = await conCuenta('Beto');
  const caro = await conCuenta('Caro');
  const dani = await conCuenta('Dani');
  const eva = await conCuenta('Eva');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos.id;
  const miembros = `/api/proyectos/${proyecto}/miembros`;
  for (const [correo, rol] of [
    ['beto@x.com', 'editor'],
    ['caro@x.com', 'editor'],
    ['dani@x.com', 'lector'],
  ]) {
    await ana('POST', miembros, { correo, rol });
  }
  const gente: { id: number; nombre: string }[] = (await ana('GET', miembros)).datos;
  const miembro = (nombre: string) => gente.find((m) => m.nombre === nombre)?.id;
  const permiso = await ana('PATCH', `${miembros}/${miembro('Caro')}`, {
    rol: 'editor',
    aprueba: true,
  });
  expect(permiso.estado).toBe(204);
  const diagrama: number = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'Ventas', motor: 'mysql' })
  ).datos.id;
  await cambiar(ana, diagrama, (c) => crearTabla(c, 0, 0, 'cli'));
  e.correos.length = 0;
  return { ana, beto, caro, dani, eva, proyecto, diagrama, miembros, miembro };
}

const contenido = async (quien: Quien, id: number): Promise<ContenidoDiagrama> =>
  (await quien('GET', `/api/diagramas/${id}`)).datos.contenido;
async function cambiar(
  quien: Quien,
  id: number,
  hacer: (c: ContenidoDiagrama) => ContenidoDiagrama,
) {
  const d = (await quien('GET', `/api/diagramas/${id}`)).datos;
  return quien('POST', `/api/diagramas/${id}/cambios`, {
    desde: d.revision,
    envio: crypto.randomUUID(),
    parche: diferencia(d.contenido, hacer(d.contenido)),
  });
}
const campo = (nombre: string) => (c: ContenidoDiagrama) =>
  agregarCampo(c, 'cli', { id: nombre, nombre, tipo: 'VARCHAR', parametros: '40' });
const ver = async (quien: Quien, id: number): Promise<Propuesta> =>
  (await quien('GET', `/api/propuestas/${id}`)).datos;
const proponer = async (quien: Quien, diagrama: number, nombre = 'nit') => {
  const { datos } = await quien('POST', `/api/diagramas/${diagrama}/propuestas`, {});
  await cambiar(quien, datos.id, campo(nombre));
  return datos.id as number;
};
/** Con lo que ve en ese momento. */
const decidir = async (quien: Quien, id: number, paso: string, datos: object = {}) => {
  const { revision, revisionDestino } = await ver(quien, id);
  return quien('POST', `/api/propuestas/${id}/${paso}`, { revision, revisionDestino, ...datos });
};
const tieneCampo = async (quien: Quien, id: number, nombre: string) =>
  (await contenido(quien, id)).tablas[0]?.campos.some((c) => c.nombre === nombre);

test('se propone, se corrige, se aprueba y llega al diagrama', async () => {
  const { ana, beto, caro, proyecto, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  expect(await tieneCampo(ana, diagrama, 'nit')).toBe(false);
  // La copia no sale entre los diagramas, pero sí se cuenta.
  const p = (await ana('GET', `/api/proyectos/${proyecto}`)).datos;
  expect(p.diagramas).toHaveLength(1);
  expect(p.propuestas).toEqual({ abiertas: 1, teTocan: 0 });

  const { posibles } = await ver(beto, id);
  expect(posibles.map((x) => x.nombre)).toEqual(['Ana', 'Caro']);
  const [deAna, deCaro] = posibles.map((x) => x.id);
  const pedir = { titulo: 'NIT\r\nBcc: x', motivo: 'Lo pide la SAT', revisores: [deCaro] };
  expect((await beto('POST', `/api/propuestas/${id}/pedir`, pedir)).estado).toBe(204);
  expect(e.correos).toHaveLength(1);
  expect(e.correos[0]).toMatchObject({ para: 'caro@x.com' });
  expect(e.correos[0]?.asunto).not.toMatch(/[\r\n]/);
  expect(e.correos[0]?.texto).toContain(`http://esquemia.test/propuestas/${id}`);
  // Cambiar el título no vuelve a escribir a quien ya lo sabe; a quien se suma, sí.
  await beto('POST', `/api/propuestas/${id}/pedir`, {
    ...pedir,
    titulo: 'Agregar NIT',
    revisores: [deCaro, deAna],
  });
  expect(e.correos.map((c) => c.para)).toEqual(['caro@x.com', 'ana@x.com']);

  const toca = async (q: Quien) => (await q('GET', '/api/proyectos')).datos[0].propuestas.teTocan;
  expect([await toca(ana), await toca(beto), await toca(caro)]).toEqual([1, 0, 1]);

  expect((await caro('POST', `/api/propuestas/${id}/cambios`, { texto: ' ' })).estado).toBe(400);
  const correccion = { texto: 'Que sea único' };
  expect((await caro('POST', `/api/propuestas/${id}/cambios`, correccion)).estado).toBe(204);
  expect(e.correos.at(-1)).toMatchObject({ para: 'beto@x.com' });
  expect([await toca(ana), await toca(beto), await toca(caro)]).toEqual([0, 1, 0]);
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(409);

  await beto('POST', `/api/propuestas/${id}/pedir`, {
    titulo: 'Agregar NIT',
    revisores: [deCaro],
  });
  const vista = await ver(caro, id);
  expect(vista).toMatchObject({ estado: 'revision', puedeAprobar: true, teToca: true });
  // Lo que se aprueba es lo que se vio.
  await cambiar(beto, id, campo('dpi'));
  const visto = { revision: vista.revision, revisionDestino: vista.revisionDestino };
  const tarde = await caro('POST', `/api/propuestas/${id}/aprobar`, visto);
  expect(tarde).toMatchObject({ estado: 409, datos: { campo: 'visto' } });
  expect(await tieneCampo(ana, diagrama, 'nit')).toBe(false);

  expect((await decidir(caro, id, 'aprobar', { texto: 'Listo' })).estado).toBe(204);
  expect(await tieneCampo(ana, diagrama, 'nit')).toBe(true);
  const fin = await ver(beto, id);
  expect(fin).toMatchObject({
    estado: 'aprobada',
    aprobadaPor: { nombre: 'Caro' },
    puedeAprobar: false,
    puedeCerrar: false,
    enBase: null,
  });
  expect(fin.comentarios.map((c) => c.clase)).toEqual(['pide', 'corregir', 'pide', 'aprueba']);
  // Se sigue viendo qué cambió, aunque el diagrama siga cambiando.
  await cambiar(ana, diagrama, (c) => borrarNodos(c, ['cli']));
  const despues = await ver(beto, id);
  expect(despues.antes.tablas[0]?.campos.some((c) => c.nombre === 'nit')).toBe(false);
  expect(despues.despues.tablas[0]?.campos.some((c) => c.nombre === 'nit')).toBe(true);
  // Y ya no se puede cambiar.
  expect((await cambiar(beto, id, campo('otro'))).estado).toBe(403);
  const versiones = (await ana('GET', `/api/diagramas/${diagrama}/versiones`)).datos;
  expect(JSON.stringify(versiones)).toContain('Agregar NIT');
});

test('cada quien puede lo suyo, también pidiéndolo sin la pantalla', async () => {
  const { ana, beto, caro, dani, eva, proyecto, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  const ruta = `/api/propuestas/${id}`;
  const anonimo = e.navegador();
  const estados = async (metodo: 'GET' | 'POST' | 'PUT', url: string, datos?: object) => {
    const r: number[] = [];
    for (const q of [caro, dani, eva, anonimo]) r.push((await q(metodo, url, datos)).estado);
    return r;
  };
  const visto = { revision: 1, revisionDestino: 1 };
  expect(await estados('GET', ruta)).toEqual([200, 200, 404, 401]);
  expect(await estados('GET', `/api/proyectos/${proyecto}/propuestas`)).toEqual([
    200, 200, 404, 401,
  ]);
  expect(await estados('POST', `${ruta}/pedir`, { titulo: 'x' })).toEqual([403, 403, 404, 401]);
  expect(await estados('POST', `${ruta}/cerrar`)).toEqual([403, 403, 404, 401]);
  expect(await estados('POST', `${ruta}/traer`, { ...visto, elegidas: {} })).toEqual([
    403, 403, 404, 401,
  ]);
  expect(await estados('POST', `${ruta}/comentarios`, { texto: 'x' })).toEqual([
    201, 201, 404, 401,
  ]);
  const proteger = { protegido: true };
  expect(await estados('PUT', `/api/diagramas/${diagrama}/proteccion`, proteger)).toEqual([
    403, 403, 404, 401,
  ]);
  expect((await dani('POST', `/api/diagramas/${diagrama}/propuestas`, {})).estado).toBe(403);
  // La copia solo la cambia quien la hizo, ni siquiera el dueño.
  expect((await cambiar(ana, id, campo('x'))).estado).toBe(403);
  expect((await cambiar(caro, id, campo('x'))).estado).toBe(403);

  const { posibles } = await ver(beto, id);
  const deCaro = posibles.find((x) => x.nombre === 'Caro')?.id;
  const pedir = (revisores: unknown[]) =>
    beto('POST', `${ruta}/pedir`, { titulo: 'x', revisores }).then((r) => r.estado);
  // Hace falta alguien que apruebe: ni nadie, ni uno mismo, ni quien solo ve.
  const deDani = await e.base
    .selectFrom('usuario')
    .select('id')
    .where('nombre', 'in', ['Beto', 'Dani'])
    .execute();
  expect(await pedir([])).toBe(400);
  for (const u of deDani) expect(await pedir([u.id])).toBe(400);
  expect(await pedir([deCaro])).toBe(204);

  // Quien propone no se aprueba solo, y quien no tiene permiso tampoco aprueba.
  expect((await decidir(beto, id, 'aprobar')).estado).toBe(403);
  expect((await beto('POST', `${ruta}/cambios`, { texto: 'x' })).estado).toBe(403);
  expect((await decidir(dani, id, 'aprobar')).estado).toBe(403);
  expect(await estados('POST', `${ruta}/aprobar`, visto)).toEqual([409, 403, 404, 401]);

  // Una copia no se trata como un diagrama.
  expect((await beto('POST', `/api/diagramas/${id}/propuestas`, {})).estado).toBe(409);
  expect((await ana('PUT', `/api/diagramas/${id}`, { nombre: 'x' })).estado).toBe(409);
  expect((await ana('DELETE', `/api/diagramas/${id}`)).estado).toBe(409);
  expect((await ana('PUT', `/api/diagramas/${id}/proteccion`, proteger)).estado).toBe(409);
  // Ni un diagrama como una propuesta.
  expect((await ana('GET', `/api/propuestas/${diagrama}`)).estado).toBe(404);
});

test('perder el permiso cuenta desde ese momento', async () => {
  const { ana, beto, caro, diagrama, miembros, miembro } = await preparar();
  const id = await proponer(beto, diagrama);
  const { posibles } = await ver(beto, id);
  const deCaro = posibles.find((x) => x.nombre === 'Caro')?.id;
  await beto('POST', `/api/propuestas/${id}/pedir`, { titulo: 'x', revisores: [deCaro] });
  await ana('PATCH', `${miembros}/${miembro('Caro')}`, { rol: 'lector' });
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(403);
  expect((await caro('GET', '/api/proyectos')).datos[0].propuestas.teTocan).toBe(0);
  // Al volver a editar, el permiso no regresa solo.
  await ana('PATCH', `${miembros}/${miembro('Caro')}`, { rol: 'editor' });
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(403);
  // Quien propuso y ahora solo ve, tampoco puede seguir.
  await ana('PATCH', `${miembros}/${miembro('Beto')}`, { rol: 'lector' });
  expect((await cambiar(beto, id, campo('x'))).estado).toBe(403);
  expect((await beto('POST', `/api/propuestas/${id}/cerrar`)).estado).toBe(403);
  // El dueño la puede cerrar.
  expect((await ana('POST', `/api/propuestas/${id}/cerrar`)).estado).toBe(204);
  expect((await ana('POST', `/api/propuestas/${id}/cerrar`)).estado).toBe(409);
  expect(await ver(ana, id)).toMatchObject({ estado: 'cerrada', puedeCerrar: false });
  expect(await tieneCampo(ana, diagrama, 'nit')).toBe(false);
});

test('el dueño aprueba lo suyo sin revisores', async () => {
  const { ana, diagrama } = await preparar();
  const vacia = (await ana('POST', `/api/diagramas/${diagrama}/propuestas`, {})).datos.id;
  const pedir = { titulo: 'x' };
  expect((await ana('POST', `/api/propuestas/${vacia}/pedir`, pedir)).estado).toBe(409);
  const id = await proponer(ana, diagrama);
  expect((await decidir(ana, id, 'aprobar')).estado).toBe(409);
  expect((await ana('POST', `/api/propuestas/${id}/pedir`, pedir)).estado).toBe(204);
  expect((await decidir(ana, id, 'aprobar')).estado).toBe(204);
  expect((await ver(ana, id)).aprobadaPor).toEqual((await ver(ana, id)).autor);
  // Dos a la vez: solo una llega.
  const otra = await proponer(ana, diagrama, 'dpi');
  await ana('POST', `/api/propuestas/${otra}/pedir`, pedir);
  const { revision, revisionDestino } = await ver(ana, otra);
  const dos = await Promise.all(
    [1, 2].map(() => ana('POST', `/api/propuestas/${otra}/aprobar`, { revision, revisionDestino })),
  );
  expect(dos.map((r) => r.estado).sort()).toEqual([204, 409]);
});

test('un diagrama protegido solo cambia con una propuesta', async () => {
  const { ana, beto, diagrama } = await preparar();
  const url = `/api/diagramas/${diagrama}`;
  expect((await ana('PUT', `${url}/proteccion`, { protegido: true })).estado).toBe(204);
  expect((await beto('GET', url)).datos.protegido).toBe(true);
  for (const q of [ana, beto]) expect((await cambiar(q, diagrama, campo('nit'))).estado).toBe(422);
  const mover = (c: ContenidoDiagrama) => moverNodos(c, { cli: { x: 50, y: 60 } });
  expect((await cambiar(beto, diagrama, mover)).estado).toBe(200);
  // Lo que no se pudo guardar sirve para empezar la propuesta.
  const antes = await contenido(beto, diagrama);
  const parche = diferencia(antes, campo('nit')(antes));
  const { estado, datos } = await beto('POST', `${url}/propuestas`, { parche });
  expect(estado).toBe(201);
  expect(await tieneCampo(beto, datos.id, 'nit')).toBe(true);
  expect(await tieneCampo(beto, diagrama, 'nit')).toBe(false);
  const roto = { parche: { tablas: { cambios: 'x' } } };
  expect((await beto('POST', `${url}/propuestas`, roto)).estado).toBe(400);
  await ana('PUT', `${url}/proteccion`, { protegido: false });
  expect((await cambiar(beto, diagrama, campo('dpi'))).estado).toBe(200);
});

test('dos propuestas sobre lo mismo chocan, y quien la hizo elige', async () => {
  const { ana, beto, caro, diagrama } = await preparar();
  await cambiar(ana, diagrama, campo('nit'));
  const tamano = (t: string) => (c: ContenidoDiagrama) =>
    cambiarCampo(c, 'cli', 'nit', { parametros: t });
  const nueva = async () =>
    (await beto('POST', `/api/diagramas/${diagrama}/propuestas`, {})).datos.id as number;
  const id = await nueva();
  await cambiar(beto, id, (c) => campo('dpi')(tamano('90')(c)));
  const { posibles } = await ver(beto, id);
  const pedir = { titulo: 'x', revisores: [posibles[0]?.id] };
  await beto('POST', `/api/propuestas/${id}/pedir`, pedir);
  await cambiar(ana, diagrama, (c) => campo('fax')(tamano('60')(c)));

  const p = await ver(caro, id);
  expect(p.atrasada).toBe(true);
  expect(p.choques.map((d) => d.id)).toEqual(['campo:nit']);
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(409);
  expect((await decidir(beto, id, 'traer', { elegidas: {} })).estado).toBe(400);
  expect((await decidir(beto, id, 'traer', { elegidas: { 'campo:nit': 'x' } })).estado).toBe(400);
  // Lo que se elige de más no hace nada.
  const elegidas = { 'campo:nit': 'propuesta', 'campo:fax': 'propuesta', __proto__: 'diagrama' };
  expect((await decidir(beto, id, 'traer', { elegidas })).estado).toBe(204);
  const lista = await ver(caro, id);
  expect(lista).toMatchObject({ atrasada: false, choques: [], estado: 'revision' });
  expect(await tieneCampo(beto, id, 'fax')).toBe(true);
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(204);
  const campos = (await contenido(ana, diagrama)).tablas[0]?.campos ?? [];
  expect(campos.find((c) => c.id === 'nit')?.parametros).toBe('90');
  expect(campos.map((c) => c.nombre)).toEqual(expect.arrayContaining(['fax', 'dpi']));
});

test('los comentarios se pueden hacer sobre un cambio', async () => {
  const { beto, dani, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  const comentar = (elemento: string | null) =>
    dani('POST', `/api/propuestas/${id}/comentarios`, { texto: '<b>hola</b>', elemento });
  expect((await comentar('campo:nit')).estado).toBe(201);
  expect((await comentar(null)).estado).toBe(201);
  expect((await comentar('campo:nada')).estado).toBe(409);
  const { comentarios } = await ver(beto, id);
  expect(comentarios).toMatchObject([
    { persona: { nombre: 'Dani' }, elemento: 'campo:nit', texto: '<b>hola</b>' },
    { elemento: null, sobre: '' },
  ]);
  expect(comentarios[0]?.sobre).toMatch(/\.nit$/);
});

test('se nota cuando lo aprobado ya está en la base', async () => {
  const { ana, proyecto, diagrama } = await preparar();
  const id = await proponer(ana, diagrama);
  await ana('POST', `/api/propuestas/${id}/pedir`, { titulo: 'x' });
  const previo = await contenido(ana, diagrama);
  await decidir(ana, id, 'aprobar');
  const enBase = async () =>
    (await ana('GET', `/api/proyectos/${proyecto}/propuestas`)).datos[0].enBase;
  expect(await enBase()).toBe(null);
  const actual = await contenido(ana, diagrama);
  const leer = async (c: ContenidoDiagrama, fecha: string) => {
    const script = generarScript('mysql', c);
    const foto = fotoDe('mysql', { script, base: 'b', esquema: '' }, 'x', actual, null);
    await e.base.deleteFrom('foto_base').execute();
    await e.base
      .insertInto('foto_base')
      .values({ diagrama_id: diagrama, contenido: JSON.stringify({ ...foto, fecha }) } as never)
      .execute();
  };
  await leer(previo, '2020-01-01T00:00:00.000Z');
  expect(await enBase()).toBe(false);
  await leer(previo, '2999-01-01T00:00:00.000Z');
  expect(await enBase()).toBe(false);
  // De una base sin esa tabla tampoco se puede decir que ya tiene el campo.
  await leer(diagramaVacio('mysql'), '2999-01-01T00:00:00.000Z');
  expect(await enBase()).toBe(false);
  await leer(actual, '2999-01-01T00:00:00.000Z');
  expect(await enBase()).toBe(true);
  // Lo que cambie después ya no es de esta propuesta.
  await leer(diagramaVacio('mysql'), '2999-01-01T00:00:00.000Z');
  expect(await enBase()).toBe(true);
});

test('borrar el diagrama o la cuenta no deja nada roto', async () => {
  const { ana, beto, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  await e.base.deleteFrom('usuario').where('nombre', '=', 'Beto').execute();
  expect(await ver(ana, id)).toMatchObject({ autor: null, puedeCerrar: true });
  expect((await ana('DELETE', `/api/diagramas/${diagrama}`)).estado).toBe(204);
  expect((await ana('GET', `/api/propuestas/${id}`)).estado).toBe(404);
  expect(await e.base.selectFrom('propuesta').selectAll().execute()).toEqual([]);
});

test('la propuesta toma el nombre nuevo de su diagrama', async () => {
  const { ana, beto, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  const ruta = `/api/diagramas/${diagrama}`;
  expect((await ana('PUT', ruta, { nombre: 'Compras' })).estado).toBe(204);
  expect((await beto('GET', `/api/diagramas/${id}`)).datos.nombre).toBe('Compras');
});
