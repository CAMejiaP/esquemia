import { describe, expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarTipo,
  comparar,
  contenidoDiagrama,
  crearTipo,
  diagramaVacio,
  diferencias,
  fotoDe,
  fotoVacia,
  generarCambios,
  juntar,
  sinCambios,
  traer,
  traerTodo,
} from '../src/index.ts';
import { doblesDe } from '../src/pruebas/dobles.ts';
import { Ejemplos, insertar } from '../src/pruebas/ejemplos.ts';
import { CAMBIOS_TIPOS, CON_HERENCIA, CON_TIPOS, tabla, tipo } from './casos-tipos.ts';

const PG = 'postgresql';
const leer = (script: string, diagrama: ContenidoDiagrama = diagramaVacio(PG)) =>
  fotoDe(PG, { script, base: '', esquema: '' }, 'x', diagrama);

describe('traer lo que cambió', () => {
  test.each(Object.entries(CAMBIOS_TIPOS))('%s', (_, [script, cambiar]) => {
    const antes = leer(script).contenido;
    const despues = cambiar(antes);
    expect(contenidoDiagrama.safeParse(despues).error).toBeUndefined();
    const foto = fotoVacia(despues);
    const ids = diferencias(PG, foto, antes).map((d) => d.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const d of diferencias(PG, foto, antes)) {
      if (d.estado === 'distinta') expect(d.cambios, d.id).not.toEqual([]);
    }
    // El filtro de un índice se compara con los nombres nuevos cuando ya llegaron.
    const { contenido: medio } = traer(PG, foto, antes, ids);
    const quedan = diferencias(PG, foto, medio).map((d) => d.id);
    expect(quedan.filter((x) => !x.startsWith('indice:'))).toEqual([]);
    const { contenido } = traer(PG, foto, medio, quedan);
    expect(contenidoDiagrama.safeParse(contenido).error).toBeUndefined();
    expect(diferencias(PG, foto, contenido)).toEqual([]);
    const todo = traerTodo(PG, foto, diagramaVacio(PG)).contenido;
    expect(diferencias(PG, foto, todo)).toEqual([]);
  });

  test('de una en una no deja nada a medias', () => {
    for (const [script, cambiar] of Object.values(CAMBIOS_TIPOS)) {
      const antes = leer(script).contenido;
      const foto = fotoVacia(cambiar(antes));
      for (const { id } of diferencias(PG, foto, antes)) {
        const { contenido } = traer(PG, foto, antes, [id]);
        expect(contenidoDiagrama.safeParse(contenido).error).toBeUndefined();
        expect(diferencias(PG, foto, contenido).map((d) => d.id)).not.toContain(id);
      }
    }
  });
});

test('lo que cambia en la madre se dice una vez', () => {
  const antes = leer(CON_HERENCIA).contenido;
  const [, cambiar] = CAMBIOS_TIPOS['cambios en la madre'] ?? [];
  const despues = cambiar?.(antes) ?? antes;
  const hallado = diferencias(PG, fotoVacia(antes), despues);
  expect(new Set(hallado.map((d) => d.de))).toEqual(new Set(['persona']));
  const { script } = generarCambios(PG, fotoVacia(antes), despues);
  expect(script).not.toMatch(/ALTER TABLE (empleado|gerente)\b.*\n?.*(TYPE|RENAME)/);
});

test('un diagrama de antes, con los valores en cada campo, no cambia al leer otra vez la base', () => {
  const nuevo = leer(CON_TIPOS).contenido;
  const suelto = (x: ContenidoDiagrama['tablas'][number]['campos'][number]) =>
    x.tipo === 'enum' && x.postgres
      ? { ...x, postgres: { lista: x.postgres.lista, actualizar: false } }
      : x;
  const viejo: ContenidoDiagrama = {
    ...nuevo,
    tipos: nuevo.tipos?.filter((t) => t.nombre !== 'estado') ?? [],
    tablas: nuevo.tablas.map((t) => ({ ...t, campos: t.campos.map(suelto) })),
  };
  const foto = leer(CON_TIPOS, viejo);
  expect(sinCambios(comparar(PG, foto, viejo))).toBe(true);
  expect(diferencias(PG, foto, viejo)).toEqual([]);
  // Y al cambiar uno, el tipo sigue siendo del que no cambió.
  const t = tabla(viejo, 'pedido');
  const campo = t.campos.find((x) => x.nombre === 'e');
  const otro = cambiarCampo(viejo, t.id, campo?.id ?? '', {
    valores: ['nuevo', 'pagado', 'enviado', 'z'],
  });
  expect(generarCambios(PG, foto, otro).script).not.toContain('estado_antes');
});

test('dos personas que agregan tipos y uno que cambia en los dos lados', () => {
  const partida = leer(CON_TIPOS).contenido;
  const estado = tipo(partida, 'estado').id;
  const suya = cambiarTipo(partida, estado, { valores: ['a'] });
  const mia = crearTipo(cambiarTipo(partida, estado, { valores: ['b'] }), 'grupo', 'g');
  const { choques, contenido } = juntar(PG, partida, suya, mia);
  expect(choques.map((d) => d.id)).toEqual([`tipo:${estado}`]);
  expect(contenido.tipos?.some((t) => t.id === 'g')).toBe(true);
});

test('las filas inventadas usan los tipos propios', () => {
  const c = leer(CON_TIPOS).contenido;
  const ejemplos = new Ejemplos(PG, c);
  const filas = c.tablas.map((t) => insertar(PG, t, ejemplos.inventada(t, 1)));
  expect(filas).toEqual([
    { sql: expect.stringContaining("(ROW('calle 1', '") },
    { sql: expect.stringContaining("'nuevo'") },
  ]);
  expect(filas[0]).toEqual({ sql: expect.stringContaining('@ejemplo.com') });
});

test('un tipo que no crea Esquemia se cambia por un texto al probar, y vuelve con su nombre', () => {
  const c = leer(
    'CREATE TABLE x (id int PRIMARY KEY, a geometry(Point,4326), b geometry(Polygon), c "Raro"[])',
  ).contenido;
  expect(c.tipos).toHaveLength(3);
  const d = doblesDe(c, c);
  const puesto = d.poner(c);
  expect(puesto.tipos?.map((t) => t.clase)).toEqual(['regla', 'regla', 'regla']);
  const nombres = puesto.tipos?.map((t) => t.nombre).join(' ') ?? '';
  expect(d.quitar(nombres)).toBe('geometry(Point,4326) geometry(Polygon) "Raro"');
});
