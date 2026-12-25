import { expect, test } from 'vitest';
import {
  agregarCampo,
  anidarColeccion,
  aplicarParche,
  borrarCampo,
  borrarNodos,
  type ContenidoDiagrama,
  cambiarAdorno,
  cambiarCampo,
  cambiarCampoDestino,
  cambiarTabla,
  contenidoDiagrama,
  crearArea,
  crearColeccion,
  crearNota,
  crearTabla,
  diagramaVacio,
  diferencia,
  envioCambio,
  estaVacio,
  invertirRelacion,
  mezclar,
  moverCampo,
  moverNodos,
  PLANTILLAS,
  relacionar,
} from '../src/index.ts';

/** Siempre la misma serie, para que una falla se pueda repetir. */
function azar(semilla: number) {
  let s = semilla;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

function cambioAlAzar(c: ContenidoDiagrama, r: (n: number) => number): ContenidoDiagrama {
  const tabla = c.tablas[r(c.tablas.length)];
  const otra = c.tablas[r(c.tablas.length)];
  if (!tabla || !otra) return crearTabla(c, r(500), r(500));
  const campo = tabla.campos[r(tabla.campos.length)];
  const texto = `n${r(1000)}`;
  switch (r(11)) {
    case 0:
      return crearTabla(c, r(500), r(500));
    case 1:
      return borrarNodos(c, [tabla.id]);
    case 2:
      return cambiarTabla(c, tabla.id, { nombre: texto });
    case 3:
      return agregarCampo(c, tabla.id, { nombre: texto });
    case 4:
      return campo ? borrarCampo(c, tabla.id, campo.id) : c;
    case 5:
      return campo ? moverCampo(c, tabla.id, campo.id, r(2) ? 1 : -1) : c;
    case 6:
      return campo ? cambiarCampo(c, tabla.id, campo.id, { nombre: texto, tipo: 'INT' }) : c;
    case 7:
      return moverNodos(c, { [tabla.id]: { x: r(900), y: r(900) } });
    case 8:
      return crearArea(c, { x: 0, y: 0, ancho: 100, alto: 100 });
    case 9:
      return r(2)
        ? crearNota(c, 1, 2)
        : cambiarAdorno(c, c.areas?.[0]?.id ?? '', { nombre: texto });
    default:
      return relacionar(c, r(2) ? 'uno-muchos' : 'muchos-muchos', tabla.id, otra.id);
  }
}

const variosCambios = (c: ContenidoDiagrama, r: (n: number) => number) => {
  let nuevo = c;
  for (let i = r(4) + 1; i > 0; i--) nuevo = cambioAlAzar(nuevo, r);
  return nuevo;
};

/** Como viaja por la red. */
const viajar = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test('la diferencia lleva exactamente de un contenido a otro', () => {
  const r = azar(7);
  for (const plantilla of PLANTILLAS) {
    let c = plantilla.crear();
    for (let i = 0; i < 60; i++) {
      const nuevo = variosCambios(c, r);
      const ida = viajar(diferencia(c, nuevo));
      expect(envioCambio.safeParse({ desde: 1, envio: 'x', parche: ida }).success).toBe(true);
      expect(aplicarParche(c, ida)).toEqual(viajar(nuevo));
      expect(aplicarParche(nuevo, diferencia(nuevo, c))).toEqual(c);
      expect(estaVacio(diferencia(nuevo, viajar(nuevo)))).toBe(true);
      c = nuevo;
    }
  }
});

test('mezclar los cambios de dos personas siempre da un diagrama válido', () => {
  const r = azar(42);
  for (const plantilla of PLANTILLAS) {
    let c = plantilla.crear();
    for (let i = 0; i < 80; i++) {
      const una = diferencia(c, variosCambios(c, r));
      const otra = diferencia(c, variosCambios(c, r));
      const primera = mezclar(c, una);
      c = mezclar(primera, otra);
      expect(contenidoDiagrama.safeParse(c).error).toBeUndefined();
      // Repetir un envío cuya respuesta se perdió no cambia nada.
      expect(estaVacio(diferencia(c, mezclar(c, otra)))).toBe(true);
    }
  }
});

test('dos personas cambian la misma tabla y queda lo de las dos', () => {
  const base = crearTabla(diagramaVacio(), 0, 0, 'a');
  const [id] = base.tablas[0]?.campos ?? [];
  if (!id) throw new Error('Falta el campo');
  const ana = cambiarTabla(agregarCampo(base, 'a', { nombre: 'de_ana' }), 'a', { nombre: 'venta' });
  const beto = moverNodos(agregarCampo(base, 'a', { nombre: 'de_beto' }), { a: { x: 50, y: 60 } });
  const [tabla] = mezclar(mezclar(base, diferencia(base, ana)), diferencia(base, beto)).tablas;
  expect(tabla).toMatchObject({ nombre: 'venta', x: 50, y: 60 });
  expect(tabla?.campos.map((c) => c.nombre).sort()).toEqual(['de_ana', 'de_beto', 'id']);

  // Lo borrado sigue borrado aunque otra persona lo estuviera cambiando.
  const sin = mezclar(borrarNodos(base, ['a']), diferencia(base, ana));
  expect(sin.tablas).toEqual([]);
});

test('un parche no puede tocar el prototipo ni traer otra forma', () => {
  const malo = JSON.parse('{"poner":{"__proto__":{"roto":true}}}');
  aplicarParche(diagramaVacio(), malo);
  expect(({} as { roto?: boolean }).roto).toBeUndefined();
  const leer = (parche: unknown) => envioCambio.safeParse({ desde: 1, envio: 'x', parche }).success;
  expect(
    leer({ listas: { tablas: { poner: [{ valor: { nombre: 'sin id' }, tras: null }] } } }),
  ).toBe(false);
  expect(leer({ otra: 1 })).toBe(false);
});

test('dos cambios que chocan se reparan en vez de rechazarse', () => {
  const con = (a: ContenidoDiagrama, b: ContenidoDiagrama, c: ContenidoDiagrama) => {
    const junto = mezclar(mezclar(a, diferencia(a, b)), diferencia(a, c));
    expect(contenidoDiagrama.safeParse(junto).success).toBe(true);
    return junto;
  };
  // Una invierte la relación mientras otra elige otro campo.
  const dos = agregarCampo(crearTabla(crearTabla(diagramaVacio(), 0, 0, 'a'), 9, 9, 'z'), 'z', {
    id: 'z2',
    tipo: 'INT',
  });
  const unidas = relacionar(dos, 'uno-uno', 'z', 'a');
  const [r] = unidas.relaciones;
  const par = r?.pares[0];
  if (!r || !par) throw new Error('No se relacionaron');
  const invertida = invertirRelacion(unidas, r.id);
  const conOtro = cambiarCampoDestino(unidas, r.id, par.destino, 'z2');
  expect(invertida).not.toEqual(unidas);
  expect(conOtro).not.toEqual(unidas);
  con(unidas, invertida, conOtro);

  // Las dos guardan la misma colección dentro de otra distinta.
  let c = diagramaVacio('mongodb');
  for (const id of ['x', 'y', 'w']) c = crearColeccion(c, 0, 0, id);
  const junto = con(c, anidarColeccion(c, 'w', 'x'), anidarColeccion(c, 'w', 'y'));
  const ids = junto.tablas.flatMap((t) => t.campos.map((x) => x.id));
  expect(new Set(ids).size).toBe(ids.length);
});

test('un parche anidado sin fin se rechaza en vez de agotar la pila', () => {
  const leer = (veces: number) =>
    envioCambio.safeParse({
      desde: 1,
      envio: 'x',
      parche: JSON.parse(`${'{"dentro":{"a":'.repeat(veces)}{}${'}}'.repeat(veces)}`),
    }).success;
  expect(leer(5)).toBe(true);
  expect(leer(3000)).toBe(false);
});
