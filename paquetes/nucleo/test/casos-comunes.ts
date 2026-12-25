import {
  agregarCampo,
  agregarFechas,
  agregarIndice,
  buscarTabla,
  type Campo,
  type ContenidoDiagrama,
  cambiarAcciones,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  crearTabla,
  diagramaVacio,
  type Indice,
  type MotorSql,
  normalizar,
  relacionarCampos,
  relacionarTablas,
  type Tabla,
  tiposDe,
} from '../src/index.ts';

/** Herramientas para armar los casos de SQLite, SQL Server y Oracle, que comparten casi todos. */
export function taller(motor: MotorSql) {
  const conTablas = (...nombres: string[]) =>
    nombres.reduce<ContenidoDiagrama>(
      (c, n, i) => cambiarTabla(crearTabla(c, i * 300, 0, `t${i}`), `t${i}`, { nombre: n }),
      diagramaVacio(motor),
    );
  const tabla = (c: ContenidoDiagrama, id: string) => buscarTabla(c, id) as Tabla;
  const campo = (c: ContenidoDiagrama, t: string, nombre: string) =>
    tabla(c, t).campos.find((x) => x.nombre === nombre) as Campo;
  const cambiar = (c: ContenidoDiagrama, t: string, nombre: string, datos: Partial<Campo>) =>
    cambiarCampo(c, t, campo(c, t, nombre).id, datos);
  /** Una tabla `a` con su `id` y un campo `x`. */
  const conCampo = (datos: Partial<Campo>, c = conTablas('a')) =>
    agregarCampo(c, 't0', { nombre: 'x', parametros: '', ...datos });
  const conIndice = (
    c: ContenidoDiagrama,
    campos: string[],
    datos: Partial<Omit<Indice, 'id' | 'campos'>> = {},
    t = 't0',
  ) => {
    const nuevo = agregarIndice(c, t);
    const id = tabla(nuevo, t).indices.at(-1)?.id ?? '';
    return cambiarIndice(nuevo, t, id, {
      ...datos,
      campos: campos.map((n) => campo(nuevo, t, n).id),
    });
  };
  const conCheck = (c: ContenidoDiagrama, expresion: string, nombre = '', t = 't0') =>
    cambiarTabla(c, t, {
      restricciones: [
        ...tabla(c, t).restricciones,
        { id: `r${tabla(c, t).restricciones.length}`, nombre, expresion },
      ],
    });
  /** Relaciona `t1.y` con `t0.x`, que tienen el mismo tipo. */
  const haciaUnico = (datos: Partial<Campo>) => {
    let c = conCampo({ ...datos, unico: true }, conTablas('a', 'b'));
    c = agregarCampo(c, 't1', { nombre: 'y', parametros: '', ...datos });
    return relacionarCampos(
      c,
      { tabla: 't1', campo: campo(c, 't1', 'y').id },
      { tabla: 't0', campo: campo(c, 't0', 'x').id },
    ) as ContenidoDiagrama;
  };
  return { conTablas, tabla, campo, cambiar, conCampo, conIndice, conCheck, haciaUnico };
}

/** Lo que cada motor pone para armar los casos comunes. */
export interface Datos {
  texto: Partial<Campo>;
  entero: Partial<Campo>;
  decimal: Partial<Campo>;
  lista: string;
  /** Un campo por elemento, todos en la misma tabla. */
  defectos: [Partial<Campo>, string][];
  /** El nombre más largo que admite. */
  largo: number;
  condicion: string;
}

export function casosValidos(motor: MotorSql, d: Datos): Record<string, ContenidoDiagrama> {
  const { conTablas, tabla, campo, cambiar, conCampo, conIndice, conCheck, haciaUnico } =
    taller(motor);

  const tienda = () => {
    let c = conTablas('rol', 'usuario', 'perfil', 'producto', 'etiqueta', 'empleado', 'nota');
    c = agregarCampo(c, 't0', { nombre: 'nombre', ...d.texto, nulo: false, unico: true });
    c = agregarCampo(c, 't0', { nombre: 'alias', ...d.texto, unico: true });
    c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
    c = relacionarTablas(c, 'uno-uno', 't1', 't2');
    c = relacionarTablas(c, 'muchos-muchos', 't3', 't4');
    const intermedia = c.tablas.at(-1)?.id ?? '';
    // Consigo misma, y hacia una clave compuesta.
    c = relacionarTablas(c, 'uno-muchos', 't5', 't5');
    c = relacionarTablas(c, 'uno-uno', intermedia, 't6');
    c = relacionarTablas(c, 'uno-muchos', 't1', 't3');
    c = cambiarAcciones(c, c.relaciones.at(-1)?.id ?? '', { alBorrar: 'SET NULL' });
    c = agregarFechas(c, 't3');
    c = agregarCampo(c, 't3', { nombre: 'precio', ...d.decimal, nulo: false, porDefecto: '0' });
    c = conIndice(c, ['precio', 'id'], {}, 't3');
    return conCheck(c, 'precio >= 0 AND fecha_modificacion >= fecha_creacion', 'precio_ok', 't3');
  };

  const nombresRaros = () => {
    const largo = 'x'.repeat(d.largo);
    let c = conTablas('select', "co`mi'llas]", 'año nuevo', largo, `${largo.slice(1)}y`, 'Año');
    c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
    c = relacionarTablas(c, 'uno-muchos', 't1', 't2');
    c = relacionarTablas(c, 'uno-muchos', 't3', 't0');
    c = relacionarTablas(c, 'uno-muchos', 't4', 't0');
    // El campo que crea la relación pasa del máximo.
    tabla(c, 't0')
      .campos.filter((x) => x.nombre.length > d.largo)
      .forEach((x, i) => {
        c = cambiarCampo(c, 't0', x.id, { nombre: `${'z'.repeat(d.largo - 2)}_${i}` });
      });
    c = cambiarTabla(c, 't0', { comentario: "It's\nun \\ comentario;\nGO\n/\n-- & fin" });
    c = cambiar(c, 't0', 'id', { comentario: 'clave; -- no es un comentario SQL' });
    c = agregarCampo(c, 't0', { nombre: 'order by', ...d.texto, unico: true, porDefecto: 'a\nb' });
    return agregarCampo(c, 't5', { nombre: 'table', ...d.entero, porDefecto: '1' });
  };

  return {
    tienda: tienda(),
    'todos los tipos': tiposDe(motor).reduce(
      (c, t, i) =>
        agregarCampo(c, 't0', {
          nombre: `c_${i}`,
          tipo: t.nombre,
          parametros: t.inicial ?? '',
          valores: t.parametros === 'valores' ? ['uno', "d'os", 'c\\3', '(cuatro)'] : [],
        }),
      conTablas('tipos'),
    ),
    'valores por defecto': d.defectos.reduce(
      (c, [datos, porDefecto], i) =>
        agregarCampo(c, 't0', { parametros: '', ...datos, nombre: `c${i}`, porDefecto }),
      conTablas('defectos'),
    ),
    'nombres raros': nombresRaros(),
    'lista de valores en una clave foránea': haciaUnico({
      tipo: d.lista,
      valores: ['a', 'b'],
      nulo: false,
    }),
    'clave compuesta reordenada': (() => {
      let c = relacionarTablas(conTablas('a', 'b', 'c'), 'muchos-muchos', 't0', 't1');
      const m = c.tablas.at(-1) as Tabla;
      c = relacionarTablas(c, 'uno-muchos', m.id, 't2');
      return {
        ...c,
        tablas: c.tablas.map((t) =>
          t.id === m.id ? { ...t, campos: [...t.campos].reverse() } : t,
        ),
      };
    })(),
    'relación a un índice único de varios campos': (() => {
      let c = conCampo({ ...d.entero, nulo: false }, conTablas('a', 'b'));
      c = conIndice(c, ['id', 'x'], { nombre: 'uq_a', unico: true });
      const clave = campo(c, 't0', 'id');
      c = agregarCampo(c, 't1', {
        ...clave,
        id: 'b1',
        nombre: 'a_id',
        pk: false,
        autoincremento: false,
      });
      c = agregarCampo(c, 't1', { parametros: '', ...d.entero, id: 'b2', nombre: 'a_x' });
      return normalizar({
        ...c,
        relaciones: [
          {
            id: 'r',
            origen: 't1',
            destino: 't0',
            pares: [
              { origen: 'b2', destino: campo(c, 't0', 'x').id },
              { origen: 'b1', destino: clave.id },
            ],
            alBorrar: 'CASCADE',
            alActualizar: 'NO ACTION',
          },
        ],
      });
    })(),
    'condición con funciones': conCheck(conCampo(d.texto), d.condicion, 'mi regla'),
    'nombres que solo difieren en un acento': relacionarTablas(
      relacionarTablas(conTablas('año', 'mes', 'ano'), 'uno-muchos', 't1', 't0'),
      'uno-muchos',
      't1',
      't2',
    ),
    'sin clave primaria': cambiar(conCampo(d.entero), 't0', 'id', {
      pk: false,
      autoincremento: false,
    }),
    'clave primaria de texto': cambiarCampo(
      conCampo(d.texto),
      't0',
      campo(conCampo(d.texto), 't0', 'id')?.id ?? '',
      {},
    ),
  };
}

export function casosInvalidos(motor: MotorSql, d: Datos): Record<string, ContenidoDiagrama> {
  const { conTablas, tabla, cambiar, conCampo, conIndice, conCheck, haciaUnico } = taller(motor);
  const conIndices = (...nombres: string[]) =>
    nombres.reduce(
      (c, nombre, i) => conIndice(c, [i ? 'x' : 'id', i ? 'id' : 'x'], { nombre }),
      conCampo(d.entero),
    );
  return {
    'tabla repetida': cambiarTabla(conTablas('a', 'b'), 't1', { nombre: 'A' }),
    'tabla sin campos': {
      ...diagramaVacio(motor),
      tablas: [{ ...tabla(conTablas('a'), 't0'), campos: [] }],
    },
    'campo repetido salvo mayúsculas': cambiar(conCampo(d.entero), 't0', 'x', { nombre: 'ID' }),
    'lista sin valores': conCampo({ tipo: d.lista }),
    'defecto de texto en un número': conCampo({ ...d.entero, porDefecto: 'hola' }),
    'índices con el mismo nombre': conIndices('ix', 'IX'),
    'índice sin campos': conIndice(conTablas('a'), []),
    'relación a un campo no único': cambiar(haciaUnico(d.entero), 't0', 'x', { unico: false }),
    'condición sin cerrar': conCheck(conTablas('a'), '(1 = 1'),
    'condición que cierra la tabla': conCheck(conTablas('a'), '1 = 1); DROP TABLE a; --'),
    'condición con un campo que no existe': conCheck(conTablas('a'), 'precio > 0'),
    'condición con una consulta': conCheck(conTablas('a'), 'id IN (SELECT id FROM a)'),
  };
}
