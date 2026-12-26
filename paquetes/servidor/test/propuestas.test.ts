import {
  agregarCampo,
  borrarCampo,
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
/** Se la pide a todos los que pueden aprobar. */
const enviar = async (quien: Quien, id: number, titulo = 'x') => {
  const revisores = (await ver(quien, id)).posibles.map((x) => x.id);
  return quien('POST', `/api/propuestas/${id}/pedir`, { titulo, revisores });
};
/** Lo que hace el editor cuando el diagrama no acepta un cambio. */
const seguir = async (quien: Quien, diagrama: number) =>
  (await quien('POST', `/api/diagramas/${diagrama}/propuestas`, { seguir: true })).datos as {
    id: number;
    nueva: boolean;
  };
const leida = (c: ContenidoDiagrama, fecha = '2026-01-01T00:00:00.000Z') => ({
  ...fotoDe('mysql', { script: generarScript('mysql', c), base: 'b', esquema: '' }, 'x', c, null),
  fecha,
});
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
  // La copia no sale entre los diagramas. Hasta que se envía, solo la cuenta quien la hace.
  const p = async (q: Quien) => (await q('GET', `/api/proyectos/${proyecto}`)).datos;
  expect((await p(ana)).diagramas).toHaveLength(1);
  expect((await p(ana)).propuestas).toEqual({ abiertas: 0, teTocan: 0 });
  expect((await p(beto)).propuestas).toEqual({ abiertas: 1, teTocan: 0 });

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
  // Un borrador no existe para nadie más, ni siquiera para el dueño.
  const nadie = [404, 404, 404, 401];
  for (const url of [ruta, `/api/diagramas/${id}`, `/api/diagramas/${id}/versiones`]) {
    expect(await estados('GET', url)).toEqual(nadie);
    expect((await ana('GET', url)).estado).toBe(404);
  }
  for (const paso of ['pedir', 'cerrar', 'traer', 'aprobar', 'aplicar', 'retirar', 'comentarios']) {
    const datos = { ...visto, titulo: 'x', elegidas: {}, texto: 'x' };
    expect(await estados('POST', `${ruta}/${paso}`, datos)).toEqual(nadie);
    expect((await ana('POST', `${ruta}/${paso}`, datos)).estado).toBe(404);
  }
  const lista = `/api/proyectos/${proyecto}/propuestas`;
  for (const q of [ana, caro, dani]) expect((await q('GET', lista)).datos).toEqual([]);
  expect((await beto('GET', lista)).datos).toHaveLength(1);

  expect((await enviar(beto, id)).estado).toBe(204);
  expect(await estados('GET', ruta)).toEqual([200, 200, 404, 401]);
  expect(await estados('POST', `${ruta}/aplicar`, visto)).toEqual([403, 403, 404, 401]);
  expect(await estados('POST', `${ruta}/retirar`)).toEqual([403, 403, 404, 401]);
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

  // Quien no tiene permiso no aprueba, tampoco lo suyo.
  expect((await decidir(beto, id, 'aplicar')).estado).toBe(403);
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
  expect(await ana('POST', `/api/propuestas/${id}/cerrar`)).toMatchObject({
    estado: 200,
    datos: { borrada: false },
  });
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
  // Quien lo intenta sigue en su copia, la misma aunque empiece dos veces.
  const rechazo = await cambiar(beto, diagrama, campo('nit'));
  expect(rechazo.datos.campo).toBe('aprobacion');
  const dos = await Promise.all([seguir(beto, diagrama), seguir(beto, diagrama)]);
  expect(dos.map((x) => x.nueva).sort()).toEqual([false, true]);
  expect(dos[0]?.id).toBe(dos[1]?.id);
  const { id } = await seguir(beto, diagrama);
  expect((await cambiar(beto, id, campo('nit'))).estado).toBe(200);
  expect(await tieneCampo(beto, diagrama, 'nit')).toBe(false);
  expect((await beto('GET', url)).datos.miPropuesta).toBe(id);
  // La de una persona no es la de otra.
  expect((await ana('GET', url)).datos.miPropuesta).toBe(null);
  expect((await seguir(ana, diagrama)).id).not.toBe(id);
  const copia = (await beto('GET', `/api/diagramas/${id}`)).datos;
  expect(copia).toMatchObject({
    protegido: false,
    propuesta: { diagrama, aplica: false, original: { rol: 'editor', protegido: true } },
  });
  await ana('PUT', `${url}/proteccion`, { protegido: false });
  expect((await cambiar(beto, diagrama, campo('dpi'))).estado).toBe(200);
  expect((await beto('GET', url)).datos.miPropuesta).toBe(null);
});

test('un diagrama de una base real también pide aprobación', async () => {
  const { ana, beto, proyecto, diagrama } = await preparar();
  const url = `/api/diagramas/${diagrama}`;
  const c = await contenido(ana, diagrama);
  expect((await beto('PUT', `${url}/foto`, leida(c))).estado).toBe(204);
  const visto = (await beto('GET', url)).datos;
  expect(visto).toMatchObject({ protegido: true, deBase: true });
  expect((await ana('GET', `/api/proyectos/${proyecto}`)).datos.diagramas[0].protegido).toBe(true);
  expect((await cambiar(ana, diagrama, campo('nit'))).datos.campo).toBe('aprobacion');
  // Quien no aprueba no se salta la aprobación olvidando la base.
  expect((await beto('DELETE', `${url}/foto`)).estado).toBe(403);
  expect((await ana('DELETE', `${url}/foto`)).estado).toBe(204);
  expect((await cambiar(beto, diagrama, campo('nit'))).estado).toBe(200);

  // Al dibujar por primera vez lo que se leyó no hay nada que aprobar; después sí.
  const vacio = (
    await beto('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'b', motor: 'mysql' })
  ).datos.id;
  await beto('PUT', `/api/diagramas/${vacio}/foto`, leida(c));
  const dibujar = (x: ContenidoDiagrama) => ({ ...x, tablas: c.tablas });
  expect((await cambiar(beto, vacio, dibujar)).estado).toBe(200);
  expect((await cambiar(beto, vacio, campo('nit'))).estado).toBe(422);
  // Con el escudo, ni eso.
  const cuidado = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'c', motor: 'mysql' })
  ).datos.id;
  await ana('PUT', `/api/diagramas/${cuidado}/proteccion`, { protegido: true });
  expect((await cambiar(ana, cuidado, dibujar)).estado).toBe(422);
});

test('quien puede aprobar aplica lo suyo, y queda anotado', async () => {
  const { ana, beto, caro, diagrama } = await preparar();
  await ana('PUT', `/api/diagramas/${diagrama}/proteccion`, { protegido: true });
  const deBeto = await proponer(beto, diagrama, 'fax');
  const queChoca = await proponer(beto, diagrama, 'nit');
  const { id } = await seguir(caro, diagrama);
  // Sin cambios no hay nada que aplicar.
  expect((await decidir(caro, id, 'aplicar')).estado).toBe(409);
  await cambiar(caro, id, (c) => cambiarCampo(campo('nit')(c), 'cli', 'nit', { parametros: '9' }));
  const vieja = await ver(caro, id);
  await cambiar(caro, id, campo('dpi'));
  const visto = { revision: vieja.revision, revisionDestino: vieja.revisionDestino };
  expect((await caro('POST', `/api/propuestas/${id}/aplicar`, visto)).datos.campo).toBe('visto');
  expect((await decidir(caro, id, 'aplicar')).estado).toBe(204);
  expect((await decidir(caro, id, 'aplicar')).estado).toBe(409);
  expect(await tieneCampo(ana, diagrama, 'dpi')).toBe(true);
  expect(await ver(ana, id)).toMatchObject({
    estado: 'aprobada',
    titulo: 'Cambios de Caro',
    autor: { nombre: 'Caro' },
    aprobadaPor: { nombre: 'Caro' },
  });
  expect((await caro('GET', `/api/diagramas/${id}`)).datos).toMatchObject({
    rol: 'lector',
    propuesta: { original: null, aprobada: { nombre: 'Caro', esMia: true, enBase: false } },
  });
  // Las otras copias reciben lo nuevo sin perder lo suyo, y la que choca espera.
  expect(await ver(beto, deBeto)).toMatchObject({ atrasada: false, choques: [] });
  for (const x of ['fax', 'dpi']) expect(await tieneCampo(beto, deBeto, x)).toBe(true);
  expect((await ver(beto, queChoca)).choques.map((d) => d.id)).toEqual(['campo:nit']);
  expect(await tieneCampo(beto, queChoca, 'dpi')).toBe(false);
  const { original } = (await beto('GET', `/api/diagramas/${queChoca}`)).datos.propuesta;
  expect(original.partida).not.toBe(null);
});

test('retirarla la vuelve privada, y la que nunca se envió se borra al cerrarla', async () => {
  const { ana, beto, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  expect((await beto('POST', `/api/propuestas/${id}/retirar`)).estado).toBe(409);
  await enviar(beto, id);
  expect((await ana('GET', `/api/propuestas/${id}`)).estado).toBe(200);
  expect((await beto('POST', `/api/propuestas/${id}/retirar`)).estado).toBe(204);
  expect((await ana('GET', `/api/propuestas/${id}`)).estado).toBe(404);
  expect(await ver(beto, id)).toMatchObject({ estado: 'borrador', revisores: [], titulo: 'x' });
  expect((await beto('POST', `/api/propuestas/${id}/cerrar`)).datos).toEqual({ borrada: false });
  expect((await ana('GET', `/api/propuestas/${id}`)).datos.estado).toBe('cerrada');

  const otra = await proponer(beto, diagrama);
  const cerrar = (datos?: object) => beto('POST', `/api/propuestas/${otra}/cerrar`, datos);
  expect((await cerrar({ vacia: true })).estado).toBe(409);
  await cambiar(beto, otra, (c) => borrarCampo(c, 'cli', 'nit'));
  expect((await cerrar({ vacia: true })).datos).toEqual({ borrada: true });
  expect((await beto('GET', `/api/propuestas/${otra}`)).estado).toBe(404);
  expect((await beto('GET', `/api/diagramas/${otra}`)).estado).toBe(404);
});

test('traer algo de la base no deja nada por ejecutar', async () => {
  const { ana, diagrama } = await preparar();
  const enBase = campo('nit')(await contenido(ana, diagrama));
  await ana('PUT', `/api/diagramas/${diagrama}/foto`, leida(enBase));
  const { id } = await seguir(ana, diagrama);
  await cambiar(ana, id, campo('nit'));
  await decidir(ana, id, 'aplicar');
  expect((await ver(ana, id)).enBase).toBe(true);
  const otra = (await seguir(ana, diagrama)).id;
  await cambiar(ana, otra, campo('fax'));
  await decidir(ana, otra, 'aplicar');
  expect((await ver(ana, otra)).enBase).toBe(false);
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

test('queda anotado quién ensayó el script, y deja de valer si algo cambia', async () => {
  const { ana, beto, caro, dani, eva, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  const ensayar = (quien: Quien, datos: object = {}) =>
    decidir(quien, id, 'ensayo', { foto: null, bien: true, ...datos });
  const sello = async () => (await ver(beto, id)).ensayo;
  expect(await sello()).toBeNull();
  // Mientras es un borrador, solo la ve quien la hizo.
  expect((await caro('POST', `/api/propuestas/${id}/ensayo`, {})).estado).toBe(404);
  expect((await ensayar(beto)).estado).toBe(201);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Beto' }, bien: true, vigente: true });

  await cambiar(beto, id, campo('otro'));
  expect(await sello()).toMatchObject({ vigente: false });
  await enviar(beto, id);
  expect((await ensayar(caro, { bien: false })).estado).toBe(201);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Caro' }, bien: false, vigente: true });

  // Quien solo mira no lo anota, tampoco pidiéndolo sin la pantalla.
  const visto = await ver(caro, id);
  const { revision, revisionDestino } = visto;
  const datos = { revision, revisionDestino, foto: null, bien: true };
  const ruta = `/api/propuestas/${id}/ensayo`;
  expect((await dani('POST', ruta, datos)).estado).toBe(403);
  expect((await eva('POST', ruta, datos)).estado).toBe(404);
  expect((await e.navegador()('POST', ruta, datos)).estado).toBe(401);
  expect((await ana('POST', ruta, { ...datos, revision: revision - 1 })).estado).toBe(409);
  expect((await ana('POST', ruta, { ...datos, foto: '2026-01-01T00:00:00.000Z' })).estado).toBe(
    409,
  );
  expect((await ana('POST', ruta, { ...datos, bien: 'si' })).estado).toBe(400);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Caro' }, bien: false });

  // Con otra lectura de la base, el script puede ser otro.
  expect((await ana('POST', ruta, datos)).estado).toBe(201);
  const foto = leida(await contenido(ana, diagrama));
  expect((await ana('PUT', `/api/diagramas/${diagrama}/foto`, foto)).estado).toBe(204);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Ana' }, vigente: false });
  expect((await ensayar(ana, { foto: foto.fecha })).estado).toBe(201);

  // Aprobada, el script ya no cambia.
  expect((await decidir(caro, id, 'aprobar')).estado).toBe(204);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Ana' }, bien: true, vigente: true });
  expect((await ensayar(beto, { foto: foto.fecha })).estado).toBe(201);
  expect(await sello()).toMatchObject({ persona: { nombre: 'Beto' }, vigente: true });
});

test('los comentarios se pueden hacer sobre un cambio', async () => {
  const { beto, dani, diagrama } = await preparar();
  const id = await proponer(beto, diagrama);
  await enviar(beto, id);
  const comentar = (elemento: string | null) =>
    dani('POST', `/api/propuestas/${id}/comentarios`, { texto: '<b>hola</b>', elemento });
  expect((await comentar('campo:nit')).estado).toBe(201);
  expect((await comentar(null)).estado).toBe(201);
  expect((await comentar('campo:nada')).estado).toBe(409);
  const { comentarios } = await ver(beto, id);
  expect(comentarios).toMatchObject([
    { clase: 'pide' },
    { persona: { nombre: 'Dani' }, elemento: 'campo:nit', texto: '<b>hola</b>' },
    { elemento: null, sobre: '' },
  ]);
  expect(comentarios[1]?.sobre).toMatch(/\.nit$/);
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
