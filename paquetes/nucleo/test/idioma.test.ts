import { expect, test } from 'vitest';
import { en } from '../src/en/index.ts';
import {
  type Campo,
  type ContenidoDiagrama,
  generarScript,
  idiomaPreferido,
  PLANTILLAS,
  registro,
  revisar,
  tr,
  trNombre,
} from '../src/index.ts';
import { enIdioma } from './plantillas-prueba.ts';

test('usa el primer idioma que tiene y, si no hay ninguno, inglés', () => {
  expect(idiomaPreferido('es-GT,es;q=0.9,en;q=0.8')).toBe('es');
  expect(idiomaPreferido('fr-FR, es;q=0.8')).toBe('es');
  expect(idiomaPreferido('EN-us')).toBe('en');
  expect(idiomaPreferido('de,fr')).toBe('en');
  expect(idiomaPreferido('')).toBe('en');
});

const datosDe = (texto: string) => [...new Set(texto.match(/\{\w+\}/g))].sort();

test('cada traducción lleva los mismos datos que la frase', () => {
  for (const [frase, traduccion] of Object.entries(en)) {
    expect(traduccion.trim(), frase).not.toBe('');
    expect(datosDe(traduccion), frase).toEqual(datosDe(frase));
    // Los espacios de los extremos separan una frase de la siguiente.
    expect(traduccion.match(/^\s*|\s*$/g), frase).toEqual(frase.match(/^\s*|\s*$/g));
  }
});

test('los datos se ponen tal cual, aunque parezcan un reemplazo', () => {
  const datos = { nombres: '$& {nombres}' };
  expect(tr('Marcar {nombres} como único', datos)).toBe('Marcar $& {nombres} como único');
  enIdioma('en', () =>
    expect(tr('Marcar {nombres} como único', datos)).toBe('Make $& {nombres} unique'),
  );
});

test('los mensajes de validación salen en el idioma del momento', () => {
  const mensajeDe = () => registro.safeParse({ nombre: '' }).error?.issues[0]?.message;
  expect(mensajeDe()).toBe('Escribe tu nombre.');
  expect(enIdioma('en', mensajeDe)).toBe('Enter your name.');
});

test('los nombres compuestos se traducen por partes y lo demás se queda igual', () => {
  expect(trNombre('cliente_id')).toBe('cliente_id');
  enIdioma('en', () => {
    expect(trNombre('cliente_id')).toBe('customer_id');
    expect(trNombre('fecha_creacion')).toBe('created_at');
    expect(trNombre('otra_cosa')).toBe('otra_cosa');
  });
});

/** Todo lo que se lee en una plantilla. */
const textosDe = (c: ContenidoDiagrama) => {
  const deCampos = (campos: Campo[]): string[] =>
    campos.flatMap((x) => [x.nombre, x.comentario, ...x.valores]);
  return new Set(
    [
      ...c.tablas.flatMap((t) => [t.nombre, t.comentario, ...deCampos(t.campos)]),
      ...(c.areas ?? []).map((a) => a.nombre),
    ].filter(Boolean),
  );
};

/** Se escriben igual en los dos idiomas. */
const IGUALES = ['editor', 'id', '_id', 'sku', 'total'];

test.each(PLANTILLAS)('la plantilla $id está completa en inglés', (p) => {
  const enIngles = enIdioma('en', p.crear);
  const espanol = textosDe(p.crear());
  const sinTraducir = [...textosDe(enIngles)].filter((x) => espanol.has(x));
  expect(sinTraducir.filter((x) => !IGUALES.includes(x))).toEqual([]);
  expect(enIdioma('en', () => revisar(p.motor, enIngles))).toEqual([]);
  expect(enIdioma('en', () => generarScript(p.motor, enIngles))).not.toMatch(
    /[áéíóúñ¿¡]|pedido|cliente|usuario|poner|spanish/i,
  );
});
