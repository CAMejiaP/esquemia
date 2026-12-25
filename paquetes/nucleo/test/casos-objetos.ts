import {
  type Armado,
  agregarCampo,
  aliasLibre,
  armadoInicial,
  buscarTabla,
  type ClaseObjeto,
  type ContenidoDiagrama,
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
  type Resumen,
  relacionar,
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
  c = agregarCampo(c, 'cli', { ...numero, nombre: 'saldo', nulo: true });
  return agregarCampo(c, 'ped', { ...numero, nombre: 'total final', nulo: true });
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
