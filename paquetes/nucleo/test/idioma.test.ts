import { expect, test } from 'vitest';
import { en } from '../src/en/index.ts';
import {
  type Campo,
  type ContenidoDiagrama,
  cargarIdioma,
  enMedio,
  generarScript,
  IDIOMAS,
  type Idioma,
  idiomaIndice,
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
  expect(idiomaPreferido('pl-PL, es;q=0.8')).toBe('es');
  expect(idiomaPreferido('pt-BR,en;q=0.8')).toBe('pt');
  expect(idiomaPreferido('zh-Hans-CN')).toBe('zh');
  expect(idiomaPreferido('EN-us')).toBe('en');
  expect(idiomaPreferido('pl,ar')).toBe('en');
  expect(idiomaPreferido('')).toBe('en');
});

/** Los que se cargan aparte: el español es el texto mismo y el inglés va en el código. */
const APARTE = IDIOMAS.map((i) => i.id).filter((id) => id !== 'es' && id !== 'en');

const traduccionesDe = async (id: string): Promise<Record<string, string>> =>
  (await import(`../idiomas/${id}.json`, { with: { type: 'json' } })).default;

const datosDe = (texto: string) => [...new Set(texto.match(/\{\w+\}/g))].sort();

test('cada traducción lleva los mismos datos que la frase', () => {
  for (const [frase, traduccion] of Object.entries(en)) {
    expect(traduccion.trim(), frase).not.toBe('');
    expect(datosDe(traduccion), frase).toEqual(datosDe(frase));
    // Los espacios de los extremos separan una frase de la siguiente.
    expect(traduccion.match(/^\s*|\s*$/g), frase).toEqual(frase.match(/^\s*|\s*$/g));
  }
});

test.each(APARTE)('cada traducción de %s lleva lo mismo que su frase', async (id) => {
  for (const [frase, traduccion] of Object.entries(await traduccionesDe(id))) {
    expect(traduccion.trim(), frase).not.toBe('');
    expect(datosDe(traduccion), frase).toEqual(datosDe(frase));
    expect(traduccion.match(/^\s*|\s*$/g), frase).toEqual(frase.match(/^\s*|\s*$/g));
    // Muchas acaban en un comentario del script: un salto de línea o un cierre de más lo rompería.
    expect(traduccion.split('\n').length, frase).toBe(frase.split('\n').length);
    expect(traduccion.includes('*/'), frase).toBe(frase.includes('*/'));
  }
});

test('un idioma se usa después de cargarlo', async () => {
  await cargarIdioma('de');
  expect(enIdioma('de', () => tr('Cancelar'))).toBe('Abbrechen');
});

test('en medio de una frase, el alemán conserva la mayúscula de sus sustantivos', async () => {
  await cargarIdioma('de');
  expect(enIdioma('de', () => enMedio(tr('Función')))).toBe('Funktion');
  expect(enMedio(tr('Función'))).toBe('función');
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

test('un índice de texto nace en el idioma de quien lo crea, si MongoDB lo conoce', () => {
  const nace = (id: Idioma) => enIdioma(id, idiomaIndice);
  expect(IDIOMAS.map((i) => nace(i.id))).toEqual([
    'spanish',
    'english',
    'portuguese',
    'french',
    'german',
    'italian',
    'none',
    'none',
  ]);
});

test.each(APARTE)('las plantillas en %s no tienen avisos', async (id) => {
  await cargarIdioma(id);
  for (const p of PLANTILLAS) {
    enIdioma(id, () => {
      const contenido = p.crear();
      expect(revisar(p.motor, contenido), p.id).toEqual([]);
      expect(generarScript(p.motor, contenido), p.id).not.toMatch(/undefined|spanish/);
    });
  }
});
