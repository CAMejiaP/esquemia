import {
  agregarCampo,
  agregarIndice,
  borrarCampo,
  borrarNodos,
  borrarRelacion,
  type Campo,
  type ContenidoDiagrama,
  cambiarAcciones,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  campoPostgres,
  crearTabla,
  diagramaVacio,
  type Motor,
  type MotorSql,
  relacionarTablas,
  type Tabla,
  tiposDe,
} from '../src/index.ts';

/** De qué diagrama se parte y a cuál hay que llegar. */
export type Cambio = [antes: ContenidoDiagrama, despues: ContenidoDiagrama];

const TIPOS: Record<
  MotorSql,
  { entero: string; largo: string; texto: string; decimal: string; dia: string; memo: string }
> = {
  mysql: {
    entero: 'INT',
    largo: 'BIGINT',
    texto: 'VARCHAR',
    decimal: 'DECIMAL',
    dia: 'DATE',
    memo: 'TEXT',
  },
  mariadb: {
    entero: 'INT',
    largo: 'BIGINT',
    texto: 'VARCHAR',
    decimal: 'DECIMAL',
    dia: 'DATE',
    memo: 'TEXT',
  },
  postgresql: {
    entero: 'integer',
    largo: 'bigint',
    texto: 'varchar',
    decimal: 'numeric',
    dia: 'date',
    memo: 'text',
  },
  sqlite: {
    entero: 'INTEGER',
    largo: 'INTEGER',
    texto: 'TEXT',
    decimal: 'REAL',
    dia: 'DATE',
    memo: 'TEXT',
  },
  sqlserver: {
    entero: 'int',
    largo: 'bigint',
    texto: 'nvarchar',
    decimal: 'decimal',
    dia: 'date',
    memo: 'nvarchar',
  },
  oracle: {
    entero: 'NUMBER',
    largo: 'NUMBER',
    texto: 'VARCHAR2',
    decimal: 'NUMBER',
    dia: 'DATE',
    memo: 'CLOB',
  },
};

const tabla = (c: ContenidoDiagrama, id: string) => {
  const t = c.tablas.find((x) => x.id === id);
  if (!t) throw new Error(`Falta la tabla ${id}`);
  return t;
};
const campo = (c: ContenidoDiagrama, t: string, nombre: string): Campo => {
  const x = tabla(c, t).campos.find((x) => x.nombre === nombre);
  if (!x) throw new Error(`Falta el campo ${nombre}`);
  return x;
};
/** Que la lista de tipos del motor lo tenga: así un nombre mal escrito no pasa por bueno. */
const existe = (motor: MotorSql, tipo: string) => {
  if (!tiposDe(motor).some((t) => t.nombre === tipo)) throw new Error(`${motor}: ${tipo}`);
  return tipo;
};

/** Dos tablas unidas, con un poco de todo. */
export function base(motor: MotorSql): ContenidoDiagrama {
  const T = TIPOS[motor];
  const poner = (c: ContenidoDiagrama, t: string, nombre: string, datos: Partial<Campo>) =>
    agregarCampo(c, t, { porDefecto: null, nulo: true, parametros: '', ...datos, nombre });
  let c = crearTabla(diagramaVacio(motor), 0, 0, 'cli');
  c = cambiarTabla(c, 'cli', { nombre: 'cliente', comentario: 'Quien compra' });
  c = poner(c, 'cli', 'codigo', { tipo: existe(motor, T.entero), nulo: false, unico: true });
  c = poner(c, 'cli', 'nombre', {
    tipo: existe(motor, T.texto),
    parametros: motor === 'sqlite' ? '' : '80',
    nulo: false,
    porDefecto: 'x',
  });
  c = poner(c, 'cli', 'saldo', {
    tipo: existe(motor, T.decimal),
    parametros: motor === 'sqlite' ? '' : '10,2',
    porDefecto: '0',
  });
  c = poner(c, 'cli', 'alta', { tipo: existe(motor, T.dia) });
  c = poner(c, 'cli', 'notas', {
    tipo: existe(motor, T.memo),
    parametros: motor === 'sqlserver' ? 'max' : '',
  });
  c = crearTabla(c, 400, 0, 'ped');
  c = cambiarTabla(c, 'ped', { nombre: 'pedido' });
  c = poner(c, 'ped', 'cantidad', { tipo: T.entero, nulo: false, porDefecto: '1' });
  c = relacionarTablas(c, 'uno-muchos', 'cli', 'ped');
  c = agregarIndice(c, 'cli');
  const ix = tabla(c, 'cli').indices[0]?.id ?? '';
  c = cambiarIndice(c, 'cli', ix, {
    nombre: 'ix_alta',
    campos: [campo(c, 'cli', 'alta').id, campo(c, 'cli', 'saldo').id],
  });
  return cambiarTabla(c, 'ped', {
    restricciones: [{ id: 'ck1', nombre: 'ck_cantidad', expresion: 'cantidad > 0' }],
  });
}

/** Un cambio de cada clase sobre la misma base. */
export function cambiosDe(motor: MotorSql): Record<string, Cambio> {
  const T = TIPOS[motor];
  const a = base(motor);
  const de = (t: string, nombre: string) => campo(a, t, nombre).id;
  const con = (t: string, nombre: string, datos: Partial<Campo>, c = a) =>
    cambiarCampo(c, t, de(t, nombre), datos);
  const fk = tabla(a, 'ped').campos.find((c) => /cliente/.test(c.nombre))?.nombre ?? '';
  const [relacion] = a.relaciones;
  if (!relacion) throw new Error('Falta la relación');
  const renombrarTabla = (c: ContenidoDiagrama, id: string, nombre: string) =>
    cambiarTabla(c, id, { nombre });
  const medida = (n: string) => (motor === 'sqlite' ? {} : { parametros: n });

  const casos: Record<string, ContenidoDiagrama> = {
    'sin cambios': a,
    'tabla con otro nombre': renombrarTabla(a, 'cli', 'persona'),
    'tablas con los nombres cruzados': renombrarTabla(
      renombrarTabla(a, 'cli', 'pedido'),
      'ped',
      'cliente',
    ),
    'campo con otro nombre': con('cli', 'nombre', { nombre: 'nombre completo' }),
    'campos con los nombres cruzados': con(
      'cli',
      'saldo',
      { nombre: 'alta' },
      con('cli', 'alta', { nombre: 'saldo' }),
    ),
    'campo con condición y otro nombre': cambiarTabla(
      con('ped', 'cantidad', { nombre: 'unidades' }),
      'ped',
      {
        restricciones: [{ id: 'ck1', nombre: 'ck_cantidad', expresion: 'unidades > 0' }],
      },
    ),
    'clave con otro nombre': con('cli', 'id', { nombre: 'cliente_nro' }),
    'texto más largo': con('cli', 'nombre', medida('200')),
    'texto más corto': con('cli', 'nombre', medida('60')),
    'texto que pasa a ser largo': con('cli', 'nombre', {
      tipo: T.memo,
      parametros: motor === 'sqlserver' ? 'max' : '',
    }),
    'número con más cifras': con('cli', 'saldo', medida('14,4')),
    'único más ancho': con('cli', 'codigo', { tipo: T.largo }),
    'clave más ancha, con su relación': con('cli', 'id', { tipo: T.largo }),
    'campo con condición más ancho': con('ped', 'cantidad', { tipo: T.largo }),
    'obligatorio que deja de serlo': con('cli', 'codigo', { nulo: true }),
    'opcional que pasa a obligatorio': con('cli', 'saldo', { nulo: false }),
    'con índice que pasa a obligatorio': con(
      'cli',
      'saldo',
      { nulo: false },
      con('cli', 'alta', {}),
    ),
    'otro valor por defecto': con('cli', 'nombre', { porDefecto: "O'Hara \\ é" }),
    'sin valor por defecto': con('cli', 'saldo', { porDefecto: null }),
    'con valor por defecto': con('cli', 'codigo', { porDefecto: '7' }),
    comentarios: cambiarTabla(
      con('cli', 'saldo', { comentario: "Lo que 'debe'\n-- y más" }),
      'cli',
      { comentario: '' },
    ),
    'campo nuevo al final': agregarCampo(a, 'cli', {
      nombre: 'telefono',
      tipo: T.texto,
      ...medida('30'),
      nulo: true,
      porDefecto: null,
    }),
    'campo obligatorio nuevo': agregarCampo(a, 'cli', {
      nombre: 'puntos',
      tipo: T.entero,
      parametros: '',
      nulo: false,
      porDefecto: '5',
      comentario: 'Regalo',
    }),
    'campo único nuevo': agregarCampo(a, 'cli', {
      nombre: 'apodo',
      tipo: T.texto,
      ...medida('30'),
      nulo: true,
      unico: true,
      porDefecto: null,
    }),
    'campo borrado': borrarCampo(a, 'cli', de('cli', 'alta')),
    'campo con valor por defecto borrado': borrarCampo(a, 'cli', de('cli', 'nombre')),
    'campo de una relación borrado': borrarCampo(a, 'ped', de('ped', fk)),
    'campo con el nombre de uno borrado': cambiarCampo(
      borrarCampo(a, 'cli', de('cli', 'notas')),
      'cli',
      de('cli', 'nombre'),
      { nombre: 'notas' },
    ),
    'tabla con el nombre de una borrada': renombrarTabla(borrarNodos(a, ['ped']), 'cli', 'pedido'),
    'deja de ser único': con('cli', 'codigo', { unico: false }),
    'pasa a ser único': con('cli', 'alta', { unico: true }),
    'índice con otro nombre': cambiarTabla(a, 'cli', {
      indices: tabla(a, 'cli').indices.map((i) => ({ ...i, nombre: 'ix nuevo' })),
    }),
    'índice con otros campos': cambiarTabla(a, 'cli', {
      indices: tabla(a, 'cli').indices.map((i) => ({ ...i, campos: [...i.campos].reverse() })),
    }),
    'índice único': cambiarTabla(a, 'cli', {
      indices: tabla(a, 'cli').indices.map((i) => ({ ...i, unico: true })),
    }),
    'índice borrado': cambiarTabla(a, 'cli', { indices: [] }),
    'condición cambiada': cambiarTabla(a, 'ped', {
      restricciones: [{ id: 'ck1', nombre: 'ck_cantidad', expresion: 'cantidad >= 0' }],
    }),
    'condición sin nombre': cambiarTabla(a, 'ped', {
      restricciones: [
        ...tabla(a, 'ped').restricciones,
        { id: 'ck2', nombre: '', expresion: 'cantidad < 1000000' },
      ],
    }),
    'condición borrada': cambiarTabla(a, 'ped', { restricciones: [] }),
    'relación con otra acción': cambiarAcciones(a, relacion.id, { alBorrar: 'CASCADE' }),
    'relación borrada': borrarRelacion(a, relacion.id),
    'relación nueva': relacionarTablas(a, 'uno-muchos', 'ped', 'cli'),
    'tabla nueva unida a otra': relacionarTablas(
      cambiarTabla(crearTabla(a, 0, 400, 'pag'), 'pag', {
        nombre: 'pago',
        comentario: 'Lo pagado',
      }),
      'uno-muchos',
      'ped',
      'pag',
    ),
    'muchos a muchos': relacionarTablas(a, 'muchos-muchos', 'cli', 'ped'),
    'tabla borrada': borrarNodos(a, ['ped']),
    'tabla borrada a la que apuntan': borrarNodos(a, ['cli']),
    'todas las tablas borradas': borrarNodos(a, ['cli', 'ped']),
    'clave que se quita': con(
      'ped',
      'id',
      { pk: false, autoincremento: false },
      borrarRelacion(a, relacion.id),
    ),
    'clave compuesta': con('ped', 'cantidad', { pk: true }),
  };
  casos['deja de numerarse'] = con('ped', 'id', { autoincremento: false });
  if (!/^(sqlite|oracle|sqlserver)$/.test(motor)) {
    const sin = con('ped', 'id', { autoincremento: false });
    casos['deja de numerarse y cambia de tipo'] = cambiarCampo(sin, 'ped', de('ped', 'id'), {
      tipo: T.largo,
    });
  }

  const todo = (() => {
    let c = con('cli', 'id', { tipo: T.largo, nombre: 'nro' });
    c = con('cli', 'nombre', { nombre: 'nombre_completo', ...medida('120') }, c);
    c = con('cli', 'codigo', { unico: false, nulo: true, porDefecto: '3' }, c);
    c = con('ped', 'cantidad', { nombre: 'unidades', tipo: T.largo }, c);
    c = cambiarTabla(c, 'ped', {
      nombre: 'orden',
      restricciones: [{ id: 'ck1', nombre: 'ck_unidades', expresion: 'unidades > 0' }],
    });
    c = agregarCampo(c, 'ped', {
      nombre: 'descuento',
      tipo: T.decimal,
      ...medida('5,2'),
      nulo: false,
      porDefecto: '0',
    });
    c = borrarCampo(c, 'cli', de('cli', 'notas'));
    c = cambiarAcciones(c, relacion.id, { alBorrar: 'CASCADE' });
    c = cambiarTabla(crearTabla(c, 0, 400, 'pag'), 'pag', { nombre: 'pago' });
    return relacionarTablas(c, 'uno-muchos', 'ped', 'pag');
  })();
  casos['de todo a la vez'] = todo;
  const pares = Object.entries(casos).map(([k, d]): [string, Cambio] => [k, [a, d]]);
  pares.push(
    ['de todo a la vez, y de vuelta', [todo, a]],
    ['desde una base vacía', [diagramaVacio(motor), a]],
    ...hallados(motor, a),
  );
  return Object.fromEntries(pares);
}

/** Lo que fallaba antes de la 2.1, encontrado con diagramas al azar. */
function hallados(motor: MotorSql, a: ContenidoDiagrama): [string, Cambio][] {
  const T = TIPOS[motor];
  const de = (t: string, nombre: string, c = a) => campo(c, t, nombre).id;
  const mas = (c: ContenidoDiagrama, t: string, nombre: string, datos: Partial<Campo> = {}) =>
    agregarCampo(c, t, {
      nombre,
      tipo: T.entero,
      parametros: '',
      nulo: true,
      porDefecto: null,
      ...datos,
    });
  const condicion = (c: ContenidoDiagrama, expresion: string) =>
    cambiarTabla(c, 'ped', { restricciones: [{ id: 'ck9', nombre: 'ck_nueve', expresion }] });

  // Un índice que repite a otro.
  let repetido = agregarIndice(a, 'cli');
  const ultimo = tabla(repetido, 'cli').indices.at(-1)?.id ?? '';
  repetido = cambiarIndice(repetido, 'cli', ultimo, {
    nombre: 'ix_codigo',
    campos: [de('cli', 'codigo')],
    unico: true,
  });

  // Solo se numera un campo por tabla, y el borrado sigue ahí hasta que la persona lo quite.
  const sola = borrarNodos(a, ['ped']);
  const otraClave = mas(borrarCampo(sola, 'cli', de('cli', 'id')), 'cli', 'numero', {
    tipo: T.largo,
    nulo: false,
    pk: true,
    autoincremento: true,
  });

  const fk = tabla(a, 'ped').campos.find((c) => /cliente/.test(c.nombre))?.id ?? '';
  const conDia = condicion(mas(a, 'ped', 'entrega', { tipo: T.dia }), 'entrega IS NOT NULL');
  const otroNombre = (c: ContenidoDiagrama) => cambiarCampo(c, 'ped', fk, { nombre: 'comprador' });

  return [
    ...(motor === 'oracle'
      ? []
      : [
          ['índice que repite un único', [repetido, mas(repetido, 'cli', 'x')]] as [string, Cambio],
        ]),
    ['clave numerada que se borra', [sola, borrarCampo(sola, 'cli', de('cli', 'id'))]],
    ['otra clave numerada', [sola, otraClave]],
    ['relación con otro nombre y campo nuevo', [a, mas(otroNombre(a), 'ped', 'x')]],
    ['relación con otro nombre y condición sobre una fecha', [conDia, otroNombre(conDia)]],
    [
      'opcional que pasa a ser clave',
      [
        borrarCampo(sola, 'cli', de('cli', 'id')),
        cambiarCampo(borrarCampo(sola, 'cli', de('cli', 'id')), 'cli', de('cli', 'saldo'), {
          pk: true,
          nulo: false,
        }),
      ],
    ],
    [
      'condiciones al revés',
      [
        condicion(a, 'NOT (cantidad < 0 OR cantidad = 7)'),
        condicion(mas(a, 'ped', 'x'), 'NOT (cantidad < 0 OR cantidad = 7)'),
      ],
    ],
    ...devueltos(motor, a, mas, condicion),
  ];
}

type Mas = (
  c: ContenidoDiagrama,
  t: string,
  nombre: string,
  d?: Partial<Campo>,
) => ContenidoDiagrama;

/** Lo que cada motor devuelve distinto de como se escribió, junto con otro cambio en su tabla. */
function devueltos(
  motor: MotorSql,
  a: ContenidoDiagrama,
  mas: Mas,
  condicion: (c: ContenidoDiagrama, expresion: string) => ContenidoDiagrama,
): [string, Cambio][] {
  const yOtro = (c: ContenidoDiagrama): Cambio => [c, mas(c, 'ped', 'otro')];
  const conEspacio = { tipo: 'CHAR', parametros: '5', porDefecto: "'a '" };
  const conLetra = (tipo: string) =>
    yOtro(condicion(mas(a, 'ped', 'letra', { tipo, parametros: '1' }), "letra IN ('a', 'b')"));
  const deMysql: [string, Cambio][] = [
    ['CHAR con un espacio al final', yOtro(mas(a, 'ped', 'letra', conEspacio))],
    [
      'fecha obligatoria sin valor',
      yOtro(mas(a, 'ped', 'visto', { tipo: 'TIMESTAMP', nulo: false })),
    ],
  ];
  switch (motor) {
    case 'mysql':
      return deMysql;
    case 'mariadb':
      return [
        ...deMysql,
        [
          'LONGTEXT que solo admite JSON',
          yOtro(condicion(mas(a, 'ped', 'datos', { tipo: 'LONGTEXT' }), 'json_valid(datos)')),
        ],
      ];
    case 'postgresql':
      return [
        [
          'jsonb con números y claves en otro orden',
          yOtro(
            mas(a, 'ped', 'datos', {
              tipo: 'jsonb',
              porDefecto: '{"bb": 1e3, "a": [1, {}, "1e3"]}',
            }),
          ),
        ],
      ];
    case 'oracle': {
      const texto = mas(a, 'ped', 'detalle', { tipo: 'CLOB' });
      const numero = mas(a, 'ped', 'detalle', { tipo: 'NUMBER' });
      const siNo = mas(a, 'ped', 'pagado', { tipo: 'NUMBER', parametros: '1' });
      return [
        ['letra con sus valores', conLetra('VARCHAR2')],
        ['número que solo es 0 o 1', yOtro(condicion(siNo, 'pagado IN (0, 1)'))],
        ['CLOB que deja de ser obligatorio', [condicion(texto, 'detalle IS NOT NULL'), texto]],
        ['número que deja de ser obligatorio', [condicion(numero, 'detalle IS NOT NULL'), numero]],
      ];
    }
    case 'sqlserver':
      return [
        ['letra con sus valores', conLetra('nvarchar')],
        [
          'texto que solo admite JSON',
          yOtro(condicion(mas(a, 'ped', 'datos', { tipo: 'nvarchar' }), 'ISJSON(datos) = 1')),
        ],
      ];
    default:
      return [];
  }
}

/** Entre dos diagramas que no tienen nada que ver: se empareja lo que se llame igual. */
export function cadena(
  casos: Record<string, ContenidoDiagrama>,
  omitir: string[] = [],
): Record<string, Cambio> {
  const lista = Object.entries(casos).filter(([nombre]) => !omitir.includes(nombre));
  return Object.fromEntries(
    lista.slice(1).map(([k, c], i): [string, Cambio] => {
      const [anterior, a] = lista[i] ?? ['', c];
      return [`${anterior} → ${k}`, [a, c]];
    }),
  );
}

/** Un valor para llenar una fila. El mismo número da el mismo valor, así que sirve para unirlas. */
export function valorDe(motor: Motor, c: Campo, n: number): string {
  if (campoPostgres(c).lista) return "'{}'";
  if (c.valores.length) return `'${(c.valores[n % c.valores.length] ?? '').replaceAll("'", "''")}'`;
  const t = c.tipo.toLowerCase();
  const tope = /^\d+$/.test(c.parametros) ? Number(c.parametros) : 200;
  if (/^(bool|boolean)$/.test(t))
    return motor === 'postgresql' ? (n % 2 ? 'true' : 'false') : String(n % 2);
  if (t === 'bit')
    return motor === 'postgresql'
      ? `B'${String(n % 2).padStart(c.parametros ? tope : 1, '0')}'`
      : String(n % 2);
  if (t === 'varbit') return `B'${n % 2}'`;
  if (t === 'year') return String(2000 + n);
  if (/int|dec|num|float|double|real|money|serial/.test(t) && t !== 'interval') return String(n);
  if (/^date$/.test(t)) return motor === 'oracle' ? `DATE '2026-01-0${n}'` : `'2026-01-0${n}'`;
  if (/^time(tz|2)?$/.test(t)) return `'08:0${n}:00'`;
  if (/date|timestamp/.test(t)) {
    return motor === 'oracle' ? `TIMESTAMP '2026-01-0${n} 08:00:00'` : `'2026-01-0${n} 08:00:00'`;
  }
  if (t === 'interval') return `'${n} days'`;
  if (/^(uuid|uniqueidentifier)$/.test(t)) return `'00000000-0000-0000-0000-00000000000${n}'`;
  if (/json/.test(t)) return `'{"n": ${n}}'`;
  if (/^(cidr|inet|inet4)$/.test(t)) return `'10.0.0.${n}'`;
  if (t === 'inet6') return `'::${n}'`;
  if (/^macaddr/.test(t)) return `'08:00:2b:01:02:0${n}'`;
  if (/char|text|clob|string/.test(t)) {
    const cuantas = /char/.test(t) && !c.parametros ? 1 : tope;
    return `'${`${n}valor`.slice(0, cuantas)}'`;
  }
  return 'NULL';
}

export const filaDe = (motor: Motor, t: Tabla, n: number, nombrar: (x: string) => string) => {
  const campos = t.campos.filter(
    (c) => !c.autoincremento || motor === 'sqlite' || /^(mysql|mariadb|postgresql)$/.test(motor),
  );
  return `INSERT INTO ${nombrar(t.nombre)} (${campos.map((c) => nombrar(c.nombre)).join(', ')}) VALUES (${campos.map((c) => valorDe(motor, c, n)).join(', ')})`;
};

/** Cambia campos buscándolos por su nombre: `tabla.campo`. */
export const cambiando =
  (cambios: Record<string, Partial<Campo>>) =>
  (c: ContenidoDiagrama): ContenidoDiagrama =>
    Object.entries(cambios).reduce((d, [ruta, datos]) => {
      const [t = '', nombre = ''] = ruta.split('.');
      const id = c.tablas.find((x) => x.nombre === t)?.id ?? '';
      return cambiarCampo(d, id, campo(c, id, nombre).id, datos);
    }, c);
