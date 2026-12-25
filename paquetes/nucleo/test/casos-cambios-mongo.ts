import {
  agregarCampoMongo,
  borrarCampo,
  borrarNodos,
  type Campo,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarTabla,
  crearColeccion,
} from '../src/index.ts';
import type { Cambio } from './casos-cambios.ts';
import { con, conColecciones, conIndice } from './casos-mongo.ts';

const base = () => {
  let c = conColecciones('clientes', 'pedidos');
  c = con(c, 'nombre', { nulo: false });
  c = con(c, 'correo');
  c = con(c, 'edad', { tipo: 'int' });
  c = con(c, 'direccion', { tipo: 'object', nulo: false });
  c = con(c, 'ciudad', { nulo: false }, 'direccion');
  c = con(c, 'compras', { tipo: 'object', nulo: false, mongo: { lista: true } });
  c = con(c, 'sku', { nulo: false }, 'compras');
  c = con(c, 'lotes', { tipo: 'object', mongo: { lista: true } }, 'compras');
  return con(c, 'codigo', {}, 'lotes');
};

const campo =
  (datos: Record<string, Partial<Campo>>) =>
  (c: ContenidoDiagrama): ContenidoDiagrama =>
    Object.entries(datos).reduce((x, [id, d]) => cambiarCampo(x, 't0', id, d), c);

const de = (
  cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama,
  antes: ContenidoDiagrama = base(),
): Cambio => [antes, cambiar(antes)];

const conFecha = (caduca: string) =>
  conIndice(con(base(), 'fecha', { tipo: 'date' }), ['fecha'], { caduca }, { id: 'ix' });
const cambiarCaduca = (caduca: string) => (c: ContenidoDiagrama) => ({
  ...c,
  tablas: c.tablas.map((t) => ({
    ...t,
    indices: t.indices.map((i) => ({ ...i, ...(i.mongo && { mongo: { ...i.mongo, caduca } }) })),
  })),
});
const nombreTabla = (id: string, nombre: string) => (c: ContenidoDiagrama) =>
  cambiarTabla(c, id, { nombre });

export const CAMBIOS_MONGO: Record<string, Cambio> = {
  'de nada a todo': [{ ...base(), tablas: [] }, base()],
  'borrar una colección': de((c) => borrarNodos(c, ['t1'])),
  'una colección nueva': de((c) =>
    cambiarTabla(crearColeccion(c, 0, 0, 'n'), 'n', { nombre: 'x' }),
  ),
  'otra colección con el nombre de una borrada': de((c) =>
    cambiarTabla(crearColeccion(borrarNodos(c, ['t0']), 0, 0, 'n'), 'n', {
      nombre: 'clientes',
    }),
  ),
  'renombrar una colección': de(nombreTabla('t0', 'personas "x"')),
  'intercambiar dos colecciones': de((c) =>
    nombreTabla('t1', 'clientes')(nombreTabla('t0', 'pedidos')(nombreTabla('t1', 'z')(c))),
  ),
  'renombrar un campo': de(campo({ correo: { nombre: 'e-mail' } })),
  'renombrar un campo con índices': de(
    campo({ correo: { nombre: 'email' }, edad: { nombre: 'años' } }),
    conIndice(campo({ correo: { unico: true } })(base()), ['edad', 'nombre']),
  ),
  'renombrar un objeto y lo que tiene dentro': de(
    campo({ direccion: { nombre: 'casa' }, ciudad: { nombre: 'pueblo' } }),
  ),
  'renombrar dentro de listas': de(
    campo({ sku: { nombre: 'clave' }, codigo: { nombre: 'serie' }, compras: { nombre: 'lineas' } }),
  ),
  'intercambiar dos campos': de(
    campo({ nombre: { nombre: 'x' }, correo: { nombre: 'nombre' }, edad: { nombre: 'edad' } }),
  ),
  'un ciclo de nombres': de((c) => ({
    ...c,
    tablas: c.tablas.map((t) => ({
      ...t,
      campos: t.campos.map((x) => {
        const nuevo = { nombre: 'correo', correo: 'edad', edad: 'nombre' }[x.id];
        return nuevo ? { ...x, nombre: nuevo } : x;
      }),
    })),
  })),
  'borrar campos': de((c) =>
    ['correo', 'direccion', 'sku', 'codigo'].reduce((x, id) => borrarCampo(x, 't0', id), c),
  ),
  'borrar en una colección cerrada': de(
    (c) => borrarCampo(c, 't0', 'correo'),
    cambiarTabla(base(), 't0', { mongo: { cerrada: true, accion: 'error' } }),
  ),
  'otro campo con el nombre de uno borrado': de((c) =>
    agregarCampoMongo(borrarCampo(c, 't0', 'correo'), 't0', null, {
      nombre: 'correo',
      tipo: 'int',
    }),
  ),
  'un campo obligatorio nuevo': de((c) =>
    agregarCampoMongo(c, 't0', null, { nombre: 'nuevo', nulo: false }),
  ),
  'cambiar tipos y límites': de(
    campo({
      edad: { tipo: 'long' },
      nombre: { valores: ['a', 'b'] },
      correo: { nulo: false, comentario: 'El de siempre' },
    }),
  ),
  'cerrar la colección y solo avisar': de((c) =>
    cambiarTabla(c, 't0', { mongo: { cerrada: true, accion: 'warn' }, comentario: 'Con reglas' }),
  ),
  'volver a rechazar': de(
    (c) => cambiarTabla(c, 't0', { mongo: { cerrada: false, accion: 'error' } }),
    cambiarTabla(base(), 't0', { mongo: { cerrada: false, accion: 'warn' } }),
  ),
  'poner un único': de(campo({ correo: { unico: true }, sku: { unico: true } })),
  'quitar un único': de(
    campo({ correo: { unico: false } }),
    campo({ correo: { unico: true } })(base()),
  ),
  'un índice nuevo': de((c) => conIndice(c, ['nombre'])),
  'cambiar un índice': de(
    (c) => ({
      ...c,
      tablas: c.tablas.map((t) => ({
        ...t,
        indices: t.indices.map((i) => ({ ...i, campos: ['nombre', 'edad'], unico: true })),
      })),
    }),
    conIndice(base(), ['edad', 'nombre']),
  ),
  'renombrar un índice': de(
    (c) => ({
      ...c,
      tablas: c.tablas.map((t) => ({
        ...t,
        indices: t.indices.map((i) => ({ ...i, nombre: 'otro "nombre"' })),
      })),
    }),
    conIndice(base(), ['edad']),
  ),
  'documentos que empiezan a caducar': de(cambiarCaduca('3600'), conFecha('')),
  'documentos que duran más': de(cambiarCaduca('7200'), conFecha('3600')),
  'documentos que duran menos': de(cambiarCaduca('60'), conFecha('3600')),
  'dejan de caducar': de(cambiarCaduca(''), conFecha('3600')),
};
