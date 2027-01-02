import {
  type Armado,
  agregarCampo,
  agregarCampoMongo,
  aliasLibre,
  armadoInicial,
  buscarTabla,
  type ClaseObjeto,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarTabla,
  clasesDe,
  crearColeccion,
  crearId,
  crearObjeto,
  crearTabla,
  type DatosObjeto,
  diagramaVacio,
  EVENTOS,
  esqueleto,
  type Motor,
  momentosDe,
  type Objeto,
  type Resumen,
  relacionar,
  terminarNombre,
  tipoDeParametro,
} from '../src/index.ts';

const NUMERO: Partial<Record<Motor, string>> = {
  postgresql: 'integer',
  sqlite: 'INTEGER',
  sqlserver: 'int',
  oracle: 'NUMBER',
  mongodb: 'int',
};

/** `cliente` y sus `pedido`, con nombres que obligan a poner comillas. */
export function tienda(motor: Motor): ContenidoDiagrama {
  const crear = motor === 'mongodb' ? crearColeccion : crearTabla;
  const base: ContenidoDiagrama = diagramaVacio(motor);
  let c = crear(crear(base, 0, 0, 'cli'), 400, 0, 'ped');
  c = cambiarTabla(cambiarTabla(c, 'cli', { nombre: 'cliente' }), 'ped', { nombre: 'pedido' });
  c = relacionar(c, 'uno-muchos', 'cli', 'ped');
  const numero = { tipo: NUMERO[motor] ?? 'INT', parametros: '' };
  const agregar = (x: ContenidoDiagrama, tabla: string, nombre: string) =>
    motor === 'mongodb'
      ? agregarCampoMongo(x, tabla, null, { ...numero, nombre })
      : agregarCampo(x, tabla, { ...numero, nombre, nulo: true });
  return agregar(agregar(c, 'cli', 'saldo'), 'ped', 'total final');
}

export const campoDe = (c: ContenidoDiagrama, tabla: string, nombre: string) =>
  buscarTabla(c, tabla)?.campos.find((x) => x.nombre === nombre)?.id ?? '';

export const datos = (motor: Motor, parte: Partial<DatosObjeto> = {}): DatosObjeto => ({
  nombre: 'x',
  parametros: [
    { id: '1', nombre: 'p_uno', tipo: tipoDeParametro(motor) },
    { id: '2', nombre: 'p_dos', tipo: '' },
  ],
  devuelve: '',
  tabla: 'pedido',
  momento: 'AFTER',
  evento: 'INSERT',
  ...parte,
});

/** Cuántos pedidos y cuánto suma cada cliente, también los que no tienen ninguno. */
export function resumenPorCliente(c: ContenidoDiagrama): Armado {
  const total = campoDe(c, 'ped', 'total final');
  const cliente = buscarTabla(c, 'cli');
  const pedido = buscarTabla(c, 'ped');
  if (!cliente || !pedido) throw new Error('falta una tabla');
  let armado: Armado = {
    ...armadoInicial(c, 'cli'),
    uniones: [{ id: c.relaciones[0]?.id ?? '', todas: true }],
  };
  armado = { ...armado, campos: armado.campos.filter((x) => x.campo === cliente.campos[0]?.id) };
  const sumar = (resumen: Resumen) => {
    const alias = aliasLibre(c, armado, pedido, 'total', resumen);
    armado = {
      ...armado,
      campos: [...armado.campos, { id: crearId(), campo: total, alias, resumen }],
    };
  };
  sumar('contar');
  sumar('sumar');
  sumar('maximo');
  return armado;
}

/** Un diagrama con todo lo que sabe crear Esquemia para un motor, tal como sale sin tocarlo. */
export function conEsqueletos(motor: Exclude<Motor, 'mongodb'>): ContenidoDiagrama {
  let c = tienda(motor);
  const agregar = (clase: ClaseObjeto, nombre: string, sql: string, armado?: Armado) => {
    c = crearObjeto(c, { clase, nombre, sql, x: 0, y: 0, ...(armado && { armado }) });
  };
  for (const clase of clasesDe(motor)) {
    if (clase === 'vista') continue;
    if (clase !== 'trigger') {
      agregar(
        clase,
        `mi ${clase}`,
        esqueleto(motor, clase, datos(motor, { nombre: `mi ${clase}` })),
      );
      const vacio = `${clase}_vacio`;
      agregar(
        clase,
        vacio,
        esqueleto(motor, clase, datos(motor, { nombre: vacio, parametros: [] })),
      );
      continue;
    }
    for (const momento of momentosDe(motor)) {
      // Vacío, haría que las filas no se guarden: tiene su propia prueba.
      if (momento === 'INSTEAD OF') continue;
      for (const evento of EVENTOS) {
        const nombre = `tr_${momento}_${evento}`.toLowerCase();
        agregar(clase, nombre, esqueleto(motor, clase, datos(motor, { nombre, momento, evento })));
      }
    }
  }
  // La que usa a la otra va primero: el script las pone en orden.
  agregar(
    'vista',
    'clientes_con_saldo',
    'CREATE VIEW clientes_con_saldo AS\nSELECT * FROM resumen_cliente\nWHERE total_total > 0;\n-- fin',
  );
  agregar('vista', 'resumen_cliente', '', resumenPorCliente(c));
  return c;
}

/** Una vista, una función, un trigger y lo demás, escritos a mano como lo haría cualquiera. */
const A_MANO: Record<Exclude<Motor, 'mongodb'>, [ClaseObjeto, nombre: string, sql: string][]> = {
  mysql: [
    [
      'vista',
      'deudores',
      'create view deudores as\nselect c.id, c.saldo as debe, count(p.id) as cuantos -- con comentario\nfrom cliente as c\nleft join pedido p on p.cliente_id = c.id and (c.saldo > 1 or c.saldo < -1)\nwhere c.saldo != 0 and c.saldo in (1, 2, 3)\ngroup by c.id, c.saldo\norder by c.id asc',
    ],
    [
      'funcion',
      'doble',
      'CREATE FUNCTION doble(x INT) RETURNS INT DETERMINISTIC\nBEGIN\n  -- el doble; o nada\n  IF x IS NULL THEN RETURN 0; END IF;\n  RETURN x * 2;\nEND',
    ],
    [
      'procedimiento',
      'cobrar',
      'CREATE PROCEDURE cobrar(IN cual INT)\nBEGIN\n  UPDATE cliente SET saldo = doble(saldo) WHERE id = cual;\nEND',
    ],
    [
      'trigger',
      'sin_negativos',
      'CREATE TRIGGER sin_negativos BEFORE UPDATE ON cliente FOR EACH ROW\nBEGIN\n  IF NEW.saldo < 0 THEN SET NEW.saldo = 0; END IF;\nEND',
    ],
  ],
  mariadb: [],
  postgresql: [
    [
      'vista',
      'deudores',
      "create view deudores as\nselect c.id, c.saldo as debe, count(p.id) as cuantos, 'x' as fijo -- con comentario\nfrom cliente as c\nleft join pedido p on p.cliente_id = c.id and (c.saldo > 1 or c.saldo < -1)\nwhere c.saldo != 0 and c.saldo in (1, 2, 3)\ngroup by c.id, c.saldo\norder by c.id asc",
    ],
    [
      'funcion',
      'doble',
      'CREATE FUNCTION doble(x int, veces int DEFAULT 2) RETURNS int LANGUAGE plpgsql IMMUTABLE AS $$\nBEGIN\n  RETURN x * veces;\nEND\n$$',
    ],
    [
      'procedimiento',
      'cobrar',
      "CREATE PROCEDURE cobrar(cual int) LANGUAGE sql AS 'UPDATE cliente SET saldo = doble(saldo) WHERE id = cual'",
    ],
    [
      'trigger',
      'sin_negativos',
      'CREATE FUNCTION sin_negativos() RETURNS trigger LANGUAGE plpgsql AS $$\nBEGIN\n  IF NEW.saldo < 0 THEN NEW.saldo := 0; END IF;\n  RETURN NEW;\nEND\n$$;\n\nCREATE TRIGGER sin_negativos BEFORE UPDATE OR INSERT ON cliente\nFOR EACH ROW WHEN (NEW.saldo IS NOT NULL) EXECUTE PROCEDURE sin_negativos()',
    ],
  ],
  sqlite: [
    [
      'vista',
      'deudores',
      'create view deudores as\nselect c.id, c.saldo as debe, count(p.id) as cuantos\nfrom cliente as c left join pedido p on p.cliente_id = c.id\nwhere c.saldo != 0 group by c.id',
    ],
    [
      'trigger',
      'sin_negativos',
      'CREATE TRIGGER sin_negativos AFTER UPDATE ON cliente WHEN NEW.saldo < 0\nBEGIN\n  UPDATE cliente SET saldo = 0 WHERE id = NEW.id;\nEND',
    ],
  ],
  sqlserver: [
    [
      'vista',
      'deudores',
      'create view deudores with schemabinding as\nselect c.id, c.saldo as debe\nfrom dbo.cliente as c\nwhere c.saldo <> 0',
    ],
    [
      'funcion',
      'doble',
      'CREATE FUNCTION doble(@x int) RETURNS int AS\nBEGIN\n  RETURN @x * 2;\nEND',
    ],
    [
      'procedimiento',
      'cobrar',
      'CREATE PROC cobrar @cual int AS\nUPDATE cliente SET saldo = dbo.doble(saldo) WHERE id = @cual;',
    ],
    [
      'trigger',
      'sin_negativos',
      'CREATE TRIGGER sin_negativos ON cliente AFTER UPDATE AS\nBEGIN\n  SET NOCOUNT ON;\n  UPDATE cliente SET saldo = 0 WHERE saldo < 0 AND id IN (SELECT id FROM inserted);\nEND',
    ],
  ],
  oracle: [
    [
      'vista',
      'deudores',
      'create or replace view deudores (id, debe) as\nselect c.id, c.saldo\nfrom cliente c\nwhere c.saldo <> 0',
    ],
    [
      'funcion',
      'doble',
      'CREATE OR REPLACE FUNCTION doble(x NUMBER) RETURN NUMBER IS\nBEGIN\n  RETURN x * 2;\nEND',
    ],
    [
      'procedimiento',
      'cobrar',
      'CREATE OR REPLACE PROCEDURE cobrar(cual NUMBER) IS\nBEGIN\n  UPDATE cliente SET saldo = doble(saldo) WHERE id = cual;\nEND',
    ],
    [
      'trigger',
      'sin_negativos',
      'CREATE OR REPLACE TRIGGER sin_negativos BEFORE UPDATE ON cliente FOR EACH ROW\nWHEN (NEW.saldo < 0)\nBEGIN\n  :NEW.saldo := 0;\nEND',
    ],
  ],
};
A_MANO.mariadb = A_MANO.mysql;

export function escritosAMano(motor: Exclude<Motor, 'mongodb'>): ContenidoDiagrama {
  let c = tienda(motor);
  for (const [clase, nombre, sql] of A_MANO[motor]) {
    c = crearObjeto(c, { clase, nombre, sql, x: 0, y: 0 }, nombre);
  }
  return c;
}

/** Una vista que lee de otra, que usa una función. En SQL Server, atadas entre ellas. */
export function enCadena(motor: Exclude<Motor, 'mongodb'>): ContenidoDiagrama {
  let c = tienda(motor);
  const FUNCIONES: Partial<Record<Motor, string>> = {
    mysql: 'CREATE FUNCTION tasa(x INT) RETURNS INT DETERMINISTIC\nRETURN x * 2',
    mariadb: 'CREATE FUNCTION tasa(x INT) RETURNS INT DETERMINISTIC\nRETURN x * 2',
    postgresql: 'CREATE FUNCTION tasa(x int) RETURNS int LANGUAGE sql AS $$ SELECT x * 2 $$',
    sqlserver:
      'CREATE FUNCTION tasa(@x int) RETURNS int WITH SCHEMABINDING AS\nBEGIN\n  RETURN @x * 2;\nEND',
    oracle: 'CREATE FUNCTION tasa(x NUMBER) RETURN NUMBER IS\nBEGIN\n  RETURN x * 2;\nEND',
  };
  const atada = motor === 'sqlserver' ? ' WITH SCHEMABINDING' : '';
  const de = motor === 'sqlserver' ? 'dbo.' : '';
  const tasa = FUNCIONES[motor];
  const monto = tasa ? `${de}tasa(1)` : '2';
  const vistas = {
    arriba: `CREATE VIEW arriba${atada} AS\nSELECT id, monto FROM ${de}abajo`,
    abajo: `CREATE VIEW abajo${atada} AS\nSELECT id, ${monto} AS monto FROM ${de}cliente`,
  };
  for (const [nombre, sql] of Object.entries(vistas)) {
    c = crearObjeto(c, { clase: 'vista', nombre, sql, x: 0, y: 0 }, nombre);
  }
  return tasa
    ? crearObjeto(c, { clase: 'funcion', nombre: 'tasa', sql: tasa, x: 0, y: 0 }, 'tasa')
    : c;
}

/** Con un trigger sobre la vista de la que lee otra. */
function enVista(motor: Exclude<Motor, 'mongodb'>, c: ContenidoDiagrama): ContenidoDiagrama {
  const SQL: Partial<Record<Motor, string>> = {
    postgresql: `CREATE FUNCTION no_entra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RETURN NEW;
END
$$;

CREATE TRIGGER en_vista INSTEAD OF INSERT ON abajo
  FOR EACH ROW EXECUTE FUNCTION no_entra();`,
    sqlite: 'CREATE TRIGGER en_vista INSTEAD OF INSERT ON abajo BEGIN SELECT 1; END;',
    sqlserver: 'CREATE TRIGGER en_vista ON abajo INSTEAD OF INSERT AS\nBEGIN\n  SELECT 1;\nEND',
    oracle: 'CREATE TRIGGER en_vista INSTEAD OF INSERT ON abajo\nBEGIN\n  NULL;\nEND;',
  };
  const sql = SQL[motor];
  if (!sql) return c;
  const aviso = { id: 'en_vista', clase: 'trigger' as const, nombre: 'en_vista', sql, x: 0, y: 0 };
  return { ...c, objetos: [...(c.objetos ?? []), aviso] };
}

/** Cambios de vistas y rutinas, solos y junto con los de sus tablas. */
export function cambiosDeObjetos(
  motor: Exclude<Motor, 'mongodb'>,
): Record<string, [antes: ContenidoDiagrama, despues: ContenidoDiagrama]> {
  const solas = tienda(motor);
  const esqueletos = conEsqueletos(motor);
  const deEsqueletos = { ...esqueletos, objetos: [] };
  const mano = escritosAMano(motor);
  const reemplazar = (c: ContenidoDiagrama, id: string, de: string, a: string) => ({
    ...c,
    objetos: c.objetos?.map((o) => {
      if (o.id !== id) return o;
      if (!o.sql.includes(de)) throw new Error(`${id} no dice ${de}`);
      return { ...o, sql: o.sql.replaceAll(de, a) };
    }),
  });
  const LARGO: Partial<Record<Motor, string>> = {
    postgresql: 'bigint',
    sqlite: 'REAL',
    sqlserver: 'bigint',
    oracle: 'NUMBER',
  };
  const conTipo = (c: ContenidoDiagrama) => ({
    ...c,
    tablas: c.tablas.map((t) => ({
      ...t,
      campos: t.campos.map((x) =>
        x.nombre === 'saldo' || x.nombre === 'total final'
          ? { ...x, tipo: LARGO[motor] ?? 'BIGINT', parametros: motor === 'oracle' ? '20' : '' }
          : x,
      ),
    })),
  });
  const distinto = /^(sqlserver|oracle)$/.test(motor) ? '<> 0' : '!= 0';
  let textos = reemplazar(mano, 'deudores', distinto, '> 7');
  textos = reemplazar(textos, 'sin_negativos', '= 0', '= 1');
  if (motor !== 'sqlite') {
    textos = reemplazar(
      textos,
      'doble',
      motor === 'postgresql' ? 'x * veces' : '* 2',
      '* 3'.replace('*', motor === 'postgresql' ? 'x *' : '*'),
    );
  }
  const renombrada = reemplazar(mano, 'deudores', 'deudores', 'con_deuda');
  const conNombre = {
    ...renombrada,
    objetos: renombrada.objetos?.map((o) =>
      o.id === 'deudores' ? { ...o, nombre: 'con_deuda' } : o,
    ),
  };
  const cadena = enCadena(motor);
  const otraTasa = {
    ...cadena,
    objetos: cadena.objetos?.map((o) =>
      o.id === 'tasa'
        ? { ...o, sql: o.sql.replace(/\bint\b/gi, 'bigint').replace('* 2', '* 3') }
        : o,
    ),
  };
  // Los nombres cortos se repiten en todas las tablas: cambiar uno no toca los de las demás.
  const clave = mano.tablas.find((t) => t.id === 'cli')?.campos.find((x) => x.pk);
  const otraClave = terminarNombre(
    cambiarCampo(conTipo(mano), 'cli', clave?.id ?? '', { nombre: 'nro' }),
    'cli',
    clave?.id ?? '',
    clave?.nombre ?? '',
  );
  const conAviso = enVista(motor, cadena);
  const abajoYTabla = agregarCampo(
    cambiarTabla(reemplazar(conAviso, 'abajo', 'AS monto', 'AS monto, saldo'), 'cli', {
      restricciones: [{ id: 'nueva', nombre: 'ck_nueva', expresion: 'id > 0' }],
    }),
    'cli',
    { tipo: LARGO[motor] ?? 'BIGINT', nombre: 'nuevo', nulo: true },
  );
  return {
    'cambiar el nombre de una clave y el tipo de otro campo': [mano, otraClave],
    'cambiar una vista con trigger y su tabla': [conAviso, abajoYTabla],
    'cambiar una vista que usa otra': [
      cadena,
      reemplazar(cadena, 'abajo', 'AS monto', 'AS monto, saldo'),
    ],
    ...(motor !== 'sqlite' && { 'cambiar una función que usa una vista': [cadena, otraTasa] }),
    'crear todo lo que sale de los esqueletos': [deEsqueletos, esqueletos],
    'quitar todos los esqueletos': [esqueletos, deEsqueletos],
    'crear lo escrito a mano': [{ ...mano, objetos: [] }, mano],
    'cambiar los textos': [mano, textos],
    'cambiar el nombre de una vista': [mano, conNombre],
    'cambiar el tipo de un campo que usan': [mano, conTipo(mano)],
    'cambiar el tipo con los esqueletos': [esqueletos, conTipo(esqueletos)],
    'crear tablas y objetos a la vez': [{ ...solas, tablas: [], relaciones: [] }, mano],
    'agregar un campo sin tocar los objetos': [
      mano,
      agregarCampo(mano, 'cli', { tipo: LARGO[motor] ?? 'BIGINT', nombre: 'nuevo', nulo: true }),
    ],
  };
}

/** Vistas de MongoDB: una armada, una escrita a mano, y otra que lee de una vista. */
export function vistasMongo(): ContenidoDiagrama {
  let c = tienda('mongodb');
  c = crearObjeto(
    c,
    { clase: 'vista', nombre: 'resumen', sql: '', x: 0, y: 0, armado: resumenPorCliente(c) },
    'resumen',
  );
  const pasos = `[
  { $match: { saldo: { $gt: 0 } } },
  { $lookup: { from: 'pedido', localField: '_id', foreignField: 'cliente_id', as: 'pedidos' } },
  { $addFields: { cuantos: { $size: '$pedidos' }, 'con "comillas"': /^a/i } }, // y un comentario
]`;
  return crearObjeto(
    c,
    { clase: 'vista', nombre: 'con deuda', sql: pasos, x: 0, y: 0, coleccion: 'cli' },
    'deuda',
  );
}

export function cambiosDeVistasMongo(): Record<
  string,
  [antes: ContenidoDiagrama, despues: ContenidoDiagrama]
> {
  const todas = vistasMongo();
  const cambiar = (cambio: (o: Objeto) => Objeto) => ({
    ...todas,
    objetos: todas.objetos?.map(cambio),
  });
  return {
    'crear vistas': [{ ...todas, objetos: [] }, todas],
    'quitar vistas': [todas, { ...todas, objetos: [] }],
    'cambiar los pasos de una vista': [
      todas,
      cambiar((o) => ({ ...o, sql: o.sql.replace('$gt: 0', '$gt: 7') })),
    ],
    'cambiar de colección': [todas, cambiar((o) => (o.coleccion ? { ...o, coleccion: 'ped' } : o))],
    'cambiar el nombre de una vista': [
      todas,
      cambiar((o) => (o.id === 'deuda' ? { ...o, nombre: 'otro "nombre"' } : o)),
    ],
    'cambiar el nombre de una colección que usan': [
      todas,
      cambiarTabla(todas, 'ped', { nombre: 'venta' }),
    ],
  };
}
