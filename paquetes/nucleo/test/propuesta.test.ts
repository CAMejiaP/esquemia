import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  borrarCampo,
  borrarNodos,
  type ContenidoDiagrama,
  cambiarBase,
  cambiarCampo,
  cambiarTabla,
  cambiosEntre,
  cambiosMenores,
  conMarcas,
  contenidoDiagrama,
  crearArea,
  crearTabla,
  diagramaVacio,
  diferencia,
  estaVacio,
  juntar,
  type Lado,
  mismaEstructura,
  moverCampo,
  moverNodos,
  relacionarTablas,
  resolverChoques,
  scriptPropuesta,
} from '../src/index.ts';

const M = 'mysql';
const tabla = (c: ContenidoDiagrama, nombre: string) => {
  const t = c.tablas.find((x) => x.nombre === nombre);
  if (!t) throw new Error(nombre);
  return t;
};
const campo = (c: ContenidoDiagrama, t: string, nombre: string) => {
  const x = tabla(c, t).campos.find((x) => x.nombre === nombre);
  if (!x) throw new Error(nombre);
  return x;
};
const con = (c: ContenidoDiagrama, t: string, nombre: string, id = nombre) =>
  agregarCampo(c, tabla(c, t).id, { id, nombre, tipo: 'VARCHAR', parametros: '80' });
const cambia = (c: ContenidoDiagrama, t: string, nombre: string, datos: object) =>
  cambiarCampo(c, tabla(c, t).id, campo(c, t, nombre).id, datos);
const campos = (c: ContenidoDiagrama, t: string) => tabla(c, t).campos.map((x) => x.nombre);

/** Clientes y pedidos, con una relación de uno a muchos. */
function tienda() {
  let c = crearTabla(diagramaVacio(M), 0, 0, 'cli');
  c = cambiarTabla(c, 'cli', { nombre: 'cliente' });
  c = crearTabla(c, 400, 0, 'ped');
  c = cambiarTabla(c, 'ped', { nombre: 'pedido' });
  c = con(con(c, 'cliente', 'nombre'), 'cliente', 'correo');
  return relacionarTablas(c, 'uno-muchos', 'cli', 'ped');
}
const base = tienda();
const nombres = (c: ReturnType<typeof juntar>) => c.choques.map((d) => d.nombre);
const valido = (c: ContenidoDiagrama) => {
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  return c;
};

test('mover, colorear o anotar no cambia la estructura', () => {
  const movido = moverNodos(base, { cli: { x: 90, y: 90 } });
  const area = crearArea(base, { x: 0, y: 0, ancho: 300, alto: 300 });
  const color = cambiarTabla(base, 'cli', { color: 'rojo' });
  for (const c of [movido, area, color]) {
    expect(estaVacio(diferencia(base, c))).toBe(false);
    expect(mismaEstructura(base, c)).toBe(true);
  }
  expect(mismaEstructura(base, cambia(base, 'cliente', 'nombre', { parametros: '90' }))).toBe(
    false,
  );
  expect(mismaEstructura(base, cambiarTabla(base, 'cli', { comentario: 'x' }))).toBe(false);
});

describe('juntar', () => {
  test('cada lado cambia lo suyo y nada choca', () => {
    const actual = moverNodos(con(base, 'pedido', 'total'), { ped: { x: 5, y: 5 } });
    const copia = cambia(con(base, 'cliente', 'telefono'), 'cliente', 'nombre', {
      parametros: '120',
    });
    const r = juntar(M, base, actual, copia);
    expect(r.choques).toEqual([]);
    expect(campos(valido(r.contenido), 'cliente')).toContain('telefono');
    expect(campo(r.contenido, 'cliente', 'nombre').parametros).toBe('120');
    expect(campos(r.contenido, 'pedido')).toContain('total');
    expect(tabla(r.contenido, 'pedido').x).toBe(5);
  });

  test('si los dos hacen lo mismo, no hay choque ni queda nada por cambiar', () => {
    const igual = cambia(base, 'cliente', 'nombre', { parametros: '120' });
    const r = juntar(M, base, igual, igual);
    expect(r.choques).toEqual([]);
    expect(cambiosEntre(M, igual, r.contenido)).toEqual([]);
  });

  const elegir = (
    actual: ContenidoDiagrama,
    copia: ContenidoDiagrama,
    lado: Lado,
  ): ContenidoDiagrama => {
    const { choques } = juntar(M, base, actual, copia);
    const elegidas = Object.fromEntries(choques.map((d) => [d.id, lado]));
    const final = valido(resolverChoques(M, base, actual, copia, elegidas));
    // Ya resuelta, parte del diagrama actual: no vuelve a chocar.
    expect(juntar(M, actual, actual, final).choques).toEqual([]);
    return final;
  };

  test('el mismo campo cambiado de dos formas', () => {
    const actual = cambia(base, 'cliente', 'nombre', { parametros: '100' });
    const copia = con(cambia(base, 'cliente', 'nombre', { parametros: '200' }), 'cliente', 'nit');
    expect(nombres(juntar(M, base, actual, copia))).toEqual(['nombre']);
    const queda = elegir(actual, copia, 'diagrama');
    expect(campo(queda, 'cliente', 'nombre').parametros).toBe('100');
    expect(campos(queda, 'cliente')).toContain('nit');
    const otra = elegir(actual, copia, 'propuesta');
    expect(campo(otra, 'cliente', 'nombre').parametros).toBe('200');
  });

  test('uno cambia el campo y el otro lo quita', () => {
    const quitado = borrarCampo(base, 'cli', campo(base, 'cliente', 'correo').id);
    const cambiado = cambia(base, 'cliente', 'correo', { parametros: '200' });
    for (const [actual, copia] of [
      [quitado, cambiado],
      [cambiado, quitado],
    ] as const) {
      expect(nombres(juntar(M, base, actual, copia))).toEqual(['correo']);
      const tiene = (l: Lado) => campos(elegir(actual, copia, l), 'cliente').includes('correo');
      expect(tiene('diagrama')).toBe(actual === cambiado);
      expect(tiene('propuesta')).toBe(copia === cambiado);
    }
  });

  test('uno quita la tabla y el otro la cambia: vuelve con sus relaciones', () => {
    const quitada = borrarNodos(base, ['cli']);
    const cambiada = con(base, 'cliente', 'nit');
    for (const [actual, copia] of [
      [quitada, cambiada],
      [cambiada, quitada],
    ] as const) {
      const { choques } = juntar(M, base, actual, copia);
      expect(choques.map((d) => d.id)).toContain('tabla:cli');
      const lado = actual === cambiada ? 'diagrama' : 'propuesta';
      const vuelve = elegir(actual, copia, lado);
      expect(campos(vuelve, 'cliente')).toContain('nit');
      expect(vuelve.relaciones).toHaveLength(1);
      const fuera = elegir(actual, copia, lado === 'diagrama' ? 'propuesta' : 'diagrama');
      expect(fuera.tablas.map((t) => t.nombre)).toEqual(['pedido']);
      expect(fuera.relaciones).toEqual([]);
    }
  });
});

test('una relación nueva con una tabla que el otro lado quitó también choca', () => {
  const suelta = cambiarTabla(crearTabla(base, 800, 0, 'pai'), 'pai', { nombre: 'pais' });
  const quitada = borrarNodos(suelta, ['pai']);
  const unida = relacionarTablas(suelta, 'uno-muchos', 'pai', 'cli');
  for (const [actual, copia] of [
    [quitada, unida],
    [unida, quitada],
  ] as const) {
    const { choques } = juntar(M, suelta, actual, copia);
    expect(choques.map((d) => d.id)).toContain('tabla:pai');
    for (const lado of ['diagrama', 'propuesta'] as const) {
      const elegidas = Object.fromEntries(choques.map((d) => [d.id, lado]));
      const final = valido(resolverChoques(M, suelta, actual, copia, elegidas));
      const queda = (lado === 'diagrama' ? actual : copia) === unida;
      expect(final.tablas.some((t) => t.id === 'pai')).toBe(queda);
      expect(final.relaciones).toHaveLength(queda ? 2 : 1);
    }
  }
});

test('lo que no se cuenta como cambio también se dice', () => {
  const nada = { en: [], opciones: false };
  expect(cambiosMenores(M, base, moverNodos(base, { cli: { x: 9, y: 9 } }))).toEqual(nada);
  const contados = borrarNodos(
    con(cambia(base, 'cliente', 'nombre', { nulo: true }), 'cliente', 'nit'),
    ['ped'],
  );
  expect(cambiosMenores(M, base, contados)).toEqual(nada);
  const orden = moverCampo(contados, 'cli', campo(contados, 'cliente', 'correo').id, -1);
  expect(cambiosMenores(M, base, orden)).toEqual({ en: ['cliente'], opciones: false });
  const opciones = cambiarBase(base, { crear: true, nombre: 'tienda' });
  expect(cambiosMenores(M, base, opciones)).toEqual({ en: [], opciones: true });
});

test('el script de una propuesta sin aprobar lo dice primero, en cualquier motor', () => {
  const diagrama = { motor: 'mysql' as const, nombre: 'ventas\nDROP TABLE x;' };
  const despues = con(base, 'cliente', 'nit');
  const { script } = scriptPropuesta(diagrama, null, base, despues, false);
  const lineas = script.split('\n');
  expect(lineas[0]).toMatch(/^-- SIN APROBAR/);
  // El nombre del diagrama no se sale del comentario.
  expect(lineas.filter((l) => l.includes('DROP')).every((l) => l.startsWith('--'))).toBe(true);
  expect(script).toContain('ADD COLUMN `nit`');
  expect(scriptPropuesta(diagrama, null, base, despues, true).script).not.toContain('SIN APROBAR');
  expect(scriptPropuesta(diagrama, null, base, base, false).script).toBe('');
});

test('las marcas enseñan lo nuevo, lo que cambia y lo que se quita', () => {
  let despues = cambia(con(base, 'cliente', 'nit'), 'cliente', 'nombre', { parametros: '120' });
  despues = borrarCampo(despues, 'cli', campo(base, 'cliente', 'correo').id);
  despues = borrarNodos(despues, ['ped']);
  const { contenido, marcas } = conMarcas(M, base, despues);
  valido(contenido);
  expect(marcas.get('campo:nit')).toBe('nueva');
  expect(marcas.get('campo:nombre')).toBe('cambia');
  expect(marcas.get('campo:correo')).toBe('quita');
  expect(marcas.get('tabla:ped')).toBe('quita');
  // Lo quitado sigue a la vista.
  expect(campos(contenido, 'cliente')).toContain('correo');
  expect(contenido.tablas.map((t) => t.id)).toContain('ped');
});
