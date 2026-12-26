import { afterEach, describe, expect, test } from 'vitest';
import {
  agregarCampo,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarObjeto,
  cambiarTabla,
  contenidoDiagrama,
  crearArea,
  crearNota,
  crearTabla,
  diagramaMermaid,
  diagramaVacio,
  diferencias,
  documentacionMarkdown,
  documentar,
  fotoDe,
  generarScript,
  importarSql,
  mismaEstructura,
  PLANTILLAS,
  porDescribir,
  relacionarTablas,
  traer,
  usarIdioma,
} from '../src/index.ts';

const TODO = { titulo: 'Ventas', conCodigo: true, conNotas: true, sinAprobar: false };

const VISTA = {
  id: 'v',
  clase: 'vista',
  nombre: 'compradores',
  sql: 'CREATE VIEW compradores AS SELECT nombre FROM cliente',
  x: 0,
  y: 400,
} as const;

/** Clientes y pedidos, relacionados. */
function tienda() {
  let c = crearTabla(diagramaVacio('mysql'), 0, 0, 'cli');
  c = cambiarTabla(c, 'cli', { nombre: 'cliente', comentario: 'Quien compra' });
  c = agregarCampo(c, 'cli', { id: 'nom', nombre: 'nombre', tipo: 'VARCHAR', parametros: '80' });
  c = crearTabla(c, 400, 0, 'ped');
  c = cambiarTabla(c, 'ped', { nombre: 'pedido' });
  return relacionarTablas(c, 'uno-muchos', 'cli', 'ped');
}

const markdown = (c: ContenidoDiagrama, opciones = {}) =>
  documentacionMarkdown(documentar('mysql', c, { ...TODO, ...opciones }), {
    motor: 'mysql',
    contenido: c,
    conDiagrama: true,
    firma: 'Ana',
    conMarca: true,
  });

afterEach(() => usarIdioma(() => 'es'));

test('dice qué es cada campo, y con qué se relaciona', () => {
  const d = documentar('mysql', { ...tienda(), descripcion: ' Los pedidos ' }, TODO);
  expect(d).toMatchObject({
    titulo: 'Ventas',
    descripcion: 'Los pedidos',
    resumen: 'MySQL · 2 tablas · 1 relación',
  });
  expect(d.grupos.map((g) => g.nombre)).toEqual(['Tablas']);
  const [cliente, pedido] = d.grupos[0]?.tablas ?? [];
  expect(cliente?.comentario).toBe('Quien compra');
  expect(cliente?.campos[0]?.detalles).toContain('Clave primaria');
  expect(pedido?.campos.flatMap((x) => x.detalles)).toContain('Apunta a cliente');
  expect(d.relaciones.filas).toHaveLength(1);
  expect(d.relaciones.filas[0]).toContain('Una fila de cliente, varias de pedido');
});

test('las tablas van por áreas, y las sueltas al final', () => {
  let c = tienda();
  c = crearArea(c, { x: -50, y: -50, ancho: 350, alto: 400 }, 'area');
  c = { ...c, areas: c.areas?.map((a) => ({ ...a, nombre: 'Personas' })) };
  expect(documentar('mysql', c, TODO).grupos.map((g) => [g.nombre, g.tablas[0]?.nombre])).toEqual([
    ['Personas', 'cliente'],
    ['Otras tablas', 'pedido'],
  ]);
});

test('una lista de miles de valores no llena el documento', () => {
  const valores = Array.from({ length: 1000 }, (_, i) => `v${i}`);
  const c = agregarCampo(tienda(), 'cli', { id: 'e', nombre: 'estado', tipo: 'ENUM', valores });
  const texto = JSON.stringify(documentar('mysql', c, TODO));
  expect(texto).toContain('v59 y 940 más');
  expect(texto).not.toContain('v60');
});

describe('lo que falta por describir', () => {
  test('no cuenta las claves ni las referencias', () => {
    const faltan = porDescribir('mysql', tienda()).filter((x) => x.falta);
    expect(faltan.map((x) => x.nombre)).toEqual(['cliente.nombre', 'pedido']);
  });

  test('describir el diagrama no cambia la estructura; describir una tabla sí', () => {
    const c = tienda();
    expect(mismaEstructura(c, { ...c, descripcion: 'Los pedidos' })).toBe(true);
    expect(mismaEstructura(c, cambiarTabla(c, 'ped', { comentario: 'Cada compra' }))).toBe(false);
  });
});

describe('las descripciones de los objetos', () => {
  const conVista = () => contenidoDiagrama.parse({ ...tienda(), objetos: [VISTA] });

  test('salen en el documento, y el código solo si se pide', () => {
    const antes = conVista();
    const c = cambiarObjeto(antes, 'v', (o) => ({ ...o, descripcion: 'Quién ha comprado' }));
    expect(markdown(c)).toMatch(/Quién ha comprado[\s\S]*```sql/);
    expect(markdown(c, { conCodigo: false })).not.toContain('```sql');
    expect(mismaEstructura(c, antes)).toBe(true);
  });
});

test('traer de la base no borra la descripción de una vista', () => {
  const c = contenidoDiagrama.parse({
    ...tienda(),
    objetos: [{ ...VISTA, descripcion: 'Quién ha comprado' }],
  });
  const base = { ...tienda(), objetos: [{ ...VISTA, sql: VISTA.sql.replace('nombre', 'id') }] };
  const script = generarScript('mysql', contenidoDiagrama.parse(base));
  const foto = fotoDe('mysql', { script, base: 'b', esquema: '' }, 'prueba', c, null);
  const cambios = diferencias('mysql', foto, c);
  expect(cambios).toHaveLength(1);
  const { contenido } = traer('mysql', foto, c, [cambios[0]?.id ?? '']);
  expect(contenido.objetos?.[0]?.sql).toContain('id');
  expect(contenido.objetos?.[0]?.descripcion).toBe('Quién ha comprado');
});

describe('Markdown', () => {
  test('nada de lo que se escribe se vuelve HTML, enlace ni otra celda', () => {
    let c = tienda();
    c = cambiarTabla(c, 'cli', {
      nombre: '<img src=x onerror=alert(1)>',
      comentario: '# No es un título\n[enlace](javascript:alert(1))\n&lt;b&gt;',
    });
    c = cambiarCampo(c, 'cli', 'nom', { comentario: 'uno | dos\ntres `código`' });
    const texto = markdown(c).replace(/```mermaid[\s\S]*?```/, '');
    expect(texto).not.toMatch(/(?<!\\)<(?!br>)/);
    expect(texto).not.toMatch(/(?<!\\)\[enlace/);
    expect(texto).toContain('\\# No es un título');
    expect(texto).toContain('\\&lt;b');
    expect(texto).toContain('uno \\| dos<br>tres \\`código\\`');
  });

  test('el código no puede cerrar su bloque', () => {
    const c = contenidoDiagrama.parse({
      ...tienda(),
      objetos: [
        {
          id: 'v',
          clase: 'vista',
          nombre: 'v',
          sql: 'CREATE VIEW v AS SELECT 1 /*\n````\n<script> */',
          x: 0,
          y: 0,
        },
      ],
    });
    expect(markdown(c)).toMatch(/^`````sql$/m);
    expect(markdown(c)).toMatch(/^`````$/m);
  });

  test('las notas y la propuesta sin aprobar', () => {
    const c = crearNota(tienda(), 0, 500, 'n');
    const conTexto = { ...c, notas: c.notas?.map((n) => ({ ...n, texto: 'Falta decidir' })) };
    expect(markdown(conTexto)).toContain('> Falta decidir');
    expect(markdown(conTexto, { conNotas: false })).not.toContain('Falta decidir');
    expect(markdown(conTexto, { sinAprobar: true })).toContain('**Propuesta sin aprobar');
  });

  test('en inglés', () => {
    usarIdioma(() => 'en');
    const texto = markdown(tienda());
    expect(texto).toContain('| Field | Type | Required |');
    expect(texto).toContain('Made with [Esquemia]');
  });
});

describe('Mermaid', () => {
  test('los nombres raros no lo rompen', () => {
    let c = cambiarTabla(tienda(), 'cli', { nombre: 'a"] {\n%% x' });
    c = cambiarCampo(c, 'cli', 'nom', { nombre: '1º año-ñ' });
    const texto = diagramaMermaid(c);
    expect(texto).toContain('t1["a x"] {');
    expect(texto).toContain('VARCHAR c_1_ano_n');
  });

  test('si no cabe, deja los campos fuera, y si tampoco cabe, nada', () => {
    const muchas = (n: number) => {
      const [t] = tienda().tablas;
      if (!t) throw new Error();
      return {
        ...diagramaVacio('mysql'),
        tablas: Array.from({ length: n }, (_, i) => ({ ...t, id: `t${i}` })),
      };
    };
    expect(diagramaMermaid(muchas(10))).toContain('VARCHAR nombre');
    const sinCampos = diagramaMermaid(muchas(1500));
    expect(sinCampos).toContain('cliente');
    expect(sinCampos).not.toContain('VARCHAR');
    expect(diagramaMermaid(muchas(5000))).toBe('');
  });
});

test.each(PLANTILLAS.map((p) => [p.id, p] as const))('la plantilla %s se documenta', (_, p) => {
  const c = p.crear();
  const d = documentar(p.motor, c, TODO);
  expect(d.grupos.flatMap((g) => g.tablas)).toHaveLength(c.tablas.length);
  expect(d.relaciones.filas).toHaveLength(c.relaciones.length);
  expect(JSON.stringify(d)).not.toMatch(/undefined|\[object|"\?"/);
  expect(diagramaMermaid(c)).toMatch(/^erDiagram\n/);
});

test('explica los tipos propios una vez, y de dónde viene lo heredado', () => {
  const script = `CREATE TYPE estado AS ENUM ('nuevo', 'listo|<b>');
CREATE DOMAIN correo AS text CHECK (VALUE ~ '@');
CREATE TYPE direccion AS (calle varchar(80), estados estado[]);
CREATE TABLE persona (id integer PRIMARY KEY, correo correo, casa direccion, historia estado[]);
CREATE TABLE cliente (lugar geometry(Point,4326), PRIMARY KEY (id)) INHERITS (persona);`;
  const { contenido: c } = importarSql('postgresql', script, diagramaVacio('postgresql'));
  const d = documentar('postgresql', c, TODO);
  expect(d.resumen).toBe('PostgreSQL · 2 tablas · 0 relaciones · 4 tipos propios');
  expect(d.tipos.map((t) => [t.nombre, ...t.reglas])).toEqual([
    ['estado', 'Valores: nuevo, listo|<b>'],
    ['correo', 'Se guarda como text', "Se comprueba que VALUE ~ '@'"],
    ['direccion', 'calle: varchar(80)', 'estados: estado[]'],
    ['geometry(Point,4326)', 'Ya está en la base: Esquemia no lo crea'],
  ]);
  const [persona, cliente] = d.grupos.flatMap((g) => g.tablas);
  expect(persona?.campos.map((x) => x.tipo)).toEqual([
    'integer',
    'correo',
    'direccion',
    'estado[]',
  ]);
  expect(persona?.campos[3]?.detalles).toEqual([]);
  expect(cliente?.reglas[0]).toMatch(/^Hereda de persona/);
  expect(cliente?.campos[1]?.detalles).toEqual(['Heredado de persona']);
  expect(porDescribir('postgresql', c).map((x) => x.nombre)).toEqual([
    'persona',
    'persona.correo',
    'persona.casa',
    'persona.historia',
    'cliente',
    'cliente.lugar',
  ]);
  const md = documentacionMarkdown(d, {
    motor: 'postgresql',
    contenido: c,
    conDiagrama: true,
    firma: 'Ana',
    conMarca: false,
  });
  expect(md).toContain('## Tipos propios\n\n### estado\n\n- Valores: nuevo, listo\\|\\<b\\>');
  expect(md).toContain('direccion casa');
});
