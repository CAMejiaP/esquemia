import { sinCascadasQueChocan } from './cascadas.ts';
import {
  type Campo,
  type Color,
  type ContenidoDiagrama,
  diagramaVacio,
  type Indice,
} from './diagrama.ts';
import { type Frase, tr, trNombre } from './idioma.ts';
import type { Motor } from './motor.ts';
import {
  agregarCampo,
  agregarFechas,
  agregarIndice,
  buscarTabla,
  cambiarAcciones,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  crearArea,
  crearId,
  crearTabla,
  marcarObligatoria,
  relacionarTablas,
  type TipoRelacion,
} from './operaciones.ts';
import { PLANTILLAS_MONGO } from './plantillas-mongo.ts';
import type { MotorSql } from './tipos.ts';

export interface Plantilla {
  id: string;
  motor: Motor;
  nombre: Frase;
  descripcion: Frase;
  crear: () => ContenidoDiagrama;
}

type DatosCampo = Partial<Campo> & { nombre: string };

interface Boceto {
  tablas: Record<string, { en: [number, number]; campos: DatosCampo[]; fechas?: boolean }>;
  relaciones: {
    uno: string;
    otra: string;
    tipo?: TipoRelacion;
    /** Nombre del campo que se crea, si el automático no dice bastante. */
    campo?: string;
    opcional?: boolean;
    cascada?: boolean;
    /** Tabla intermedia de una relación de muchos a muchos. */
    intermedia?: { nombre: string; en: [number, number]; campos?: DatosCampo[] };
  }[];
  restricciones?: Record<string, string>;
  areas: {
    nombre: Frase;
    color: Color;
    caja: [number, number, number, number];
    tablas: string[];
  }[];
}

const texto = (nombre: string, largo: number, datos: Partial<Campo> = {}): DatosCampo => ({
  nombre,
  tipo: 'VARCHAR',
  parametros: String(largo),
  nulo: false,
  ...datos,
});
const campo = (nombre: string, tipo: string, datos: Partial<Campo> = {}): DatosCampo => ({
  nombre,
  tipo,
  parametros: '',
  nulo: false,
  ...datos,
});
const dinero = (nombre: string) =>
  campo(nombre, 'DECIMAL', { parametros: '12,2', porDefecto: '0' });
const opciones = (nombre: string, ...valores: string[]) =>
  campo(nombre, 'ENUM', { valores, porDefecto: valores[0] ?? null });

/** El tipo de PostgreSQL que cumple lo mismo, y lo que cambia con él. */
const EN_POSTGRES: Record<string, Partial<Campo>> = {
  VARCHAR: { tipo: 'text', parametros: '' },
  TEXT: { tipo: 'text' },
  MEDIUMTEXT: { tipo: 'text' },
  INT: { tipo: 'integer' },
  SMALLINT: { tipo: 'smallint' },
  TINYINT: { tipo: 'smallint' },
  YEAR: { tipo: 'smallint' },
  DECIMAL: { tipo: 'numeric' },
  BOOLEAN: { tipo: 'boolean' },
  ENUM: { tipo: 'enum' },
  DATE: { tipo: 'date' },
  TIME: { tipo: 'time' },
  DATETIME: { tipo: 'timestamptz' },
};

const EN_SQLITE: Record<string, Partial<Campo>> = {
  VARCHAR: { tipo: 'TEXT', parametros: '' },
  MEDIUMTEXT: { tipo: 'TEXT' },
  INT: { tipo: 'INTEGER' },
  SMALLINT: { tipo: 'INTEGER' },
  TINYINT: { tipo: 'INTEGER' },
  YEAR: { tipo: 'INTEGER' },
  DECIMAL: { tipo: 'NUMERIC' },
};

const EN_SQLSERVER: Record<string, Partial<Campo>> = {
  VARCHAR: { tipo: 'nvarchar' },
  TEXT: { tipo: 'nvarchar' },
  MEDIUMTEXT: { tipo: 'nvarchar' },
  INT: { tipo: 'int' },
  SMALLINT: { tipo: 'smallint' },
  TINYINT: { tipo: 'tinyint' },
  YEAR: { tipo: 'smallint' },
  DECIMAL: { tipo: 'decimal' },
  BOOLEAN: { tipo: 'bit' },
  ENUM: { tipo: 'enum' },
  DATE: { tipo: 'date' },
  TIME: { tipo: 'time', parametros: '0' },
  DATETIME: { tipo: 'datetime2' },
};

const EN_ORACLE: Record<string, Partial<Campo>> = {
  VARCHAR: { tipo: 'VARCHAR2' },
  TEXT: { tipo: 'CLOB' },
  MEDIUMTEXT: { tipo: 'CLOB' },
  INT: { tipo: 'NUMBER', parametros: '10' },
  SMALLINT: { tipo: 'NUMBER', parametros: '5' },
  TINYINT: { tipo: 'NUMBER', parametros: '3' },
  YEAR: { tipo: 'NUMBER', parametros: '4' },
  DECIMAL: { tipo: 'NUMBER' },
  // No tiene un tipo para la hora sola: es el tiempo que pasó desde medianoche.
  TIME: { tipo: 'INTERVAL DAY TO SECOND' },
  DATETIME: { tipo: 'TIMESTAMP' },
};

const EQUIVALENTES: Partial<Record<Motor, Record<string, Partial<Campo>>>> = {
  postgresql: EN_POSTGRES,
  sqlite: EN_SQLITE,
  sqlserver: EN_SQLSERVER,
  oracle: EN_ORACLE,
};

/** Los bocetos están escritos para MySQL. */
function enMotor(datos: DatosCampo, motor: Motor): DatosCampo {
  const equivalentes = EQUIVALENTES[motor];
  if (!equivalentes) return datos;
  const ahora = { postgresql: 'now()', oracle: 'SYSTIMESTAMP' }[motor as string];
  return {
    ...datos,
    ...equivalentes[datos.tipo ?? ''],
    sinSigno: false,
    ...(ahora && datos.porDefecto === 'CURRENT_TIMESTAMP' && { porDefecto: ahora }),
  };
}

/** Los bocetos están en español: los nombres y valores pasan al idioma de quien los usa. */
const enIdioma = (datos: DatosCampo): DatosCampo => ({
  ...datos,
  nombre: trNombre(datos.nombre),
  ...(datos.valores && { valores: datos.valores.map(trNombre) }),
  ...(datos.porDefecto && { porDefecto: trNombre(datos.porDefecto) }),
});

const trExpresion = (expresion: string) => expresion.replace(/[\p{L}_]+/gu, trNombre);

function dibujar(boceto: Boceto, motor: MotorSql = 'mysql'): ContenidoDiagrama {
  const adaptar = (datos: DatosCampo) => enIdioma(enMotor(datos, motor));
  let c = diagramaVacio(motor);
  const ids: Record<string, string> = {};
  for (const [nombre, { en }] of Object.entries(boceto.tablas)) {
    const id = crearId();
    ids[nombre] = id;
    c = cambiarTabla(crearTabla(c, ...en, id), id, { nombre: trNombre(nombre) });
  }
  const idDe = (nombre: string) => ids[nombre] ?? '';

  for (const r of boceto.relaciones) {
    c = relacionarTablas(c, r.tipo ?? 'uno-muchos', idDe(r.uno), idDe(r.otra));
    const relacion = c.relaciones.at(-1);
    if (r.intermedia) {
      const { nombre, en, campos = [] } = r.intermedia;
      const id = c.tablas.at(-1)?.id ?? '';
      ids[nombre] = id;
      c = cambiarTabla(c, id, { nombre: trNombre(nombre), x: en[0], y: en[1] });
      for (const datos of campos) c = agregarCampo(c, id, adaptar(datos));
    } else if (relacion) {
      const [par] = relacion.pares;
      if (r.campo && par)
        c = cambiarCampo(c, relacion.origen, par.origen, { nombre: trNombre(r.campo) });
      if (r.opcional) {
        c = marcarObligatoria(c, relacion.id, false);
        c = cambiarAcciones(c, relacion.id, { alBorrar: 'SET NULL' });
      }
      if (r.cascada) c = cambiarAcciones(c, relacion.id, { alBorrar: 'CASCADE' });
    }
  }
  for (const [nombre, { campos, fechas }] of Object.entries(boceto.tablas)) {
    for (const datos of campos) c = agregarCampo(c, idDe(nombre), adaptar(datos));
    if (fechas) c = agregarFechas(c, idDe(nombre));
  }
  for (const [nombre, expresion] of Object.entries(boceto.restricciones ?? {})) {
    c = cambiarTabla(c, idDe(nombre), {
      restricciones: [{ id: crearId(), nombre: '', expresion: trExpresion(expresion) }],
    });
  }
  for (const { nombre, color, caja, tablas } of boceto.areas) {
    const [x, y, ancho, alto] = caja;
    c = crearArea(c, { x, y, ancho, alto });
    c = {
      ...c,
      areas: c.areas?.map((a, i, { length }) =>
        i === length - 1 ? { ...a, nombre: tr(nombre), color } : a,
      ),
    };
    for (const t of tablas) c = cambiarTabla(c, idDe(t), { color });
  }
  return motor === 'sqlserver' ? sinCascadasQueChocan(c) : c;
}

const tienda: Boceto = {
  tablas: {
    categoria: {
      en: [0, 0],
      campos: [texto('nombre', 100, { unico: true }), campo('descripcion', 'TEXT', { nulo: true })],
    },
    producto: {
      en: [360, 0],
      campos: [
        texto('sku', 40, { unico: true }),
        texto('nombre', 150),
        dinero('precio'),
        campo('existencias', 'INT', { sinSigno: true, porDefecto: '0' }),
        campo('activo', 'BOOLEAN', { porDefecto: 'TRUE' }),
      ],
      fechas: true,
    },
    cliente: {
      en: [0, 440],
      campos: [
        texto('nombre', 150),
        texto('correo', 255, { unico: true }),
        texto('telefono', 30, { nulo: true }),
      ],
      fechas: true,
    },
    pedido: {
      en: [360, 440],
      campos: [
        opciones('estado', 'pendiente', 'pagado', 'enviado', 'entregado', 'cancelado'),
        dinero('total'),
        texto('direccion_envio', 255),
      ],
      fechas: true,
    },
    pago: {
      en: [720, 640],
      campos: [
        opciones('metodo', 'tarjeta', 'transferencia', 'efectivo'),
        dinero('monto'),
        campo('fecha_pago', 'DATETIME', { porDefecto: 'CURRENT_TIMESTAMP' }),
      ],
    },
  },
  relaciones: [
    { uno: 'categoria', otra: 'producto' },
    { uno: 'cliente', otra: 'pedido' },
    {
      uno: 'pedido',
      otra: 'producto',
      tipo: 'muchos-muchos',
      intermedia: {
        nombre: 'detalle_pedido',
        en: [720, 440],
        campos: [
          campo('cantidad', 'INT', { sinSigno: true, porDefecto: '1' }),
          dinero('precio_unitario'),
        ],
      },
    },
    { uno: 'pedido', otra: 'pago' },
  ],
  restricciones: { detalle_pedido: 'cantidad > 0', producto: 'precio >= 0' },
  areas: [
    {
      nombre: 'Catálogo',
      color: 'azul',
      caja: [-40, -60, 680, 370],
      tablas: ['categoria', 'producto'],
    },
    {
      nombre: 'Ventas',
      color: 'verde',
      caja: [-40, 370, 1040, 460],
      tablas: ['cliente', 'pedido', 'pago', 'detalle_pedido'],
    },
  ],
};

const blog: Boceto = {
  tablas: {
    usuario: {
      en: [0, 0],
      campos: [
        texto('nombre', 100),
        texto('correo', 255, { unico: true }),
        opciones('rol', 'lector', 'autor', 'editor'),
      ],
      fechas: true,
    },
    articulo: {
      en: [360, 0],
      campos: [
        texto('titulo', 200),
        texto('enlace', 200, { unico: true }),
        campo('contenido', 'MEDIUMTEXT'),
        opciones('estado', 'borrador', 'publicado'),
        campo('fecha_publicacion', 'DATETIME', { nulo: true }),
      ],
      fechas: true,
    },
    comentario: { en: [360, 400], campos: [campo('texto', 'TEXT')], fechas: true },
    etiqueta: { en: [1080, 0], campos: [texto('nombre', 60, { unico: true })] },
  },
  relaciones: [
    { uno: 'usuario', otra: 'articulo', campo: 'autor_id' },
    { uno: 'articulo', otra: 'comentario', cascada: true },
    { uno: 'usuario', otra: 'comentario' },
    { uno: 'comentario', otra: 'comentario', campo: 'respuesta_a_id', opcional: true },
    {
      uno: 'articulo',
      otra: 'etiqueta',
      tipo: 'muchos-muchos',
      intermedia: { nombre: 'articulo_etiqueta', en: [720, 0] },
    },
  ],
  areas: [
    { nombre: 'Personas', color: 'violeta', caja: [-40, -60, 320, 340], tablas: ['usuario'] },
    {
      nombre: 'Contenido',
      color: 'verde',
      caja: [320, -60, 1040, 720],
      tablas: ['articulo', 'comentario', 'etiqueta', 'articulo_etiqueta'],
    },
  ],
};

const escuela: Boceto = {
  tablas: {
    curso: {
      en: [0, 0],
      campos: [
        texto('codigo', 20, { unico: true }),
        texto('nombre', 150),
        campo('creditos', 'TINYINT', { sinSigno: true, porDefecto: '0' }),
      ],
    },
    profesor: {
      en: [0, 240],
      campos: [texto('nombre', 150), texto('correo', 255, { unico: true })],
    },
    seccion: {
      en: [360, 80],
      campos: [
        campo('anio', 'YEAR'),
        campo('ciclo', 'TINYINT', { sinSigno: true }),
        texto('aula', 30, { nulo: true }),
      ],
    },
    horario: {
      en: [360, 360],
      campos: [
        opciones('dia', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'),
        campo('hora_inicio', 'TIME'),
        campo('hora_fin', 'TIME'),
      ],
    },
    estudiante: {
      en: [1120, 80],
      campos: [
        texto('carnet', 20, { unico: true }),
        texto('nombre', 150),
        texto('correo', 255, { unico: true }),
        campo('fecha_nacimiento', 'DATE', { nulo: true }),
      ],
    },
  },
  relaciones: [
    { uno: 'curso', otra: 'seccion' },
    { uno: 'profesor', otra: 'seccion' },
    { uno: 'seccion', otra: 'horario', cascada: true },
    {
      uno: 'seccion',
      otra: 'estudiante',
      tipo: 'muchos-muchos',
      intermedia: {
        nombre: 'inscripcion',
        en: [760, 80],
        campos: [
          campo('nota', 'DECIMAL', { parametros: '5,2', nulo: true }),
          campo('fecha_inscripcion', 'DATETIME', { porDefecto: 'CURRENT_TIMESTAMP' }),
        ],
      },
    },
  ],
  restricciones: { inscripcion: 'nota BETWEEN 0 AND 100', horario: 'hora_fin > hora_inicio' },
  areas: [
    {
      nombre: 'Oferta de cursos',
      color: 'azul',
      caja: [-40, -60, 680, 640],
      tablas: ['curso', 'profesor', 'seccion', 'horario'],
    },
    {
      nombre: 'Estudiantes',
      color: 'naranja',
      caja: [720, -60, 680, 640],
      tablas: ['inscripcion', 'estudiante'],
    },
  ],
};

const citas: Boceto = {
  tablas: {
    cliente: {
      en: [0, 0],
      campos: [texto('nombre', 150), texto('telefono', 30), texto('correo', 255, { nulo: true })],
      fechas: true,
    },
    cita: {
      en: [360, 0],
      campos: [
        campo('inicio', 'DATETIME'),
        campo('fin', 'DATETIME'),
        opciones('estado', 'reservada', 'confirmada', 'atendida', 'cancelada'),
        campo('notas', 'TEXT', { nulo: true }),
      ],
      fechas: true,
    },
    servicio: {
      en: [760, 0],
      campos: [
        texto('nombre', 100, { unico: true }),
        campo('minutos', 'SMALLINT', { sinSigno: true, porDefecto: '30' }),
        dinero('precio'),
      ],
    },
    profesional: {
      en: [760, 220],
      campos: [texto('nombre', 150), campo('activo', 'BOOLEAN', { porDefecto: 'TRUE' })],
    },
  },
  relaciones: [
    { uno: 'cliente', otra: 'cita' },
    { uno: 'servicio', otra: 'cita' },
    { uno: 'profesional', otra: 'cita' },
    {
      uno: 'profesional',
      otra: 'servicio',
      tipo: 'muchos-muchos',
      intermedia: { nombre: 'profesional_servicio', en: [1120, 120] },
    },
  ],
  restricciones: { cita: 'fin > inicio' },
  areas: [
    { nombre: 'Agenda', color: 'verde', caja: [-40, -60, 680, 420], tablas: ['cliente', 'cita'] },
    {
      nombre: 'Lo que se ofrece',
      color: 'violeta',
      caja: [720, -60, 680, 420],
      tablas: ['servicio', 'profesional', 'profesional_servicio'],
    },
  ],
};

/** Solo MySQL y MariaDB tienen UNSIGNED: en los demás, lo comprueba una condición. */
const tiendaSinUnsigned: Boceto = {
  ...tienda,
  restricciones: { ...tienda.restricciones, producto: 'precio >= 0 AND existencias >= 0' },
};

/** La misma tienda, con lo que PostgreSQL tiene de propio: listas, `jsonb` e índices GIN y parciales. */
function tiendaPostgres(): ContenidoDiagrama {
  let c = dibujar(
    {
      ...tiendaSinUnsigned,
      // El producto tiene aquí dos campos más.
      areas: tienda.areas.map((a) =>
        a.nombre === 'Catálogo' ? { ...a, caja: [-40, -60, 680, 410] } : a,
      ),
    },
    'postgresql',
  );
  const idDe = (nombre: string) => c.tablas.find((t) => t.nombre === trNombre(nombre))?.id ?? '';
  const indexar = (
    tabla: string,
    nombre: string,
    campo: string,
    postgres: NonNullable<Indice['postgres']>,
  ) => {
    const id = idDe(tabla);
    c = agregarIndice(c, id);
    const t = buscarTabla(c, id);
    c = cambiarIndice(c, id, t?.indices.at(-1)?.id ?? '', {
      nombre: trNombre(nombre),
      campos: t?.campos.filter((x) => x.nombre === trNombre(campo)).map((x) => x.id) ?? [],
      postgres,
    });
  };
  c = agregarCampo(c, idDe('producto'), {
    nombre: trNombre('etiquetas'),
    tipo: 'text',
    nulo: false,
    porDefecto: '{}',
    postgres: { lista: true, actualizar: false },
  });
  c = agregarCampo(c, idDe('producto'), {
    nombre: trNombre('atributos'),
    tipo: 'jsonb',
    nulo: false,
    porDefecto: '{}',
  });
  indexar('producto', 'ix_producto_etiquetas', 'etiquetas', { metodo: 'gin', donde: '' });
  indexar('producto', 'ix_producto_atributos', 'atributos', { metodo: 'gin', donde: '' });
  indexar('pedido', 'ix_pedido_pendiente', 'fecha_creacion', {
    metodo: 'btree',
    donde: trExpresion("estado = 'pendiente'"),
  });
  return c;
}

/** Las mismas plantillas en cada motor SQL. El prefijo distingue sus identificadores. */
const deMotor = (motor: MotorSql, prefijo: string): Plantilla[] => [
  {
    id: `${prefijo}tienda`,
    motor,
    nombre: 'Tienda en línea',
    descripcion: 'Productos, clientes, pedidos y pagos',
    crear: () => {
      if (motor === 'postgresql') return tiendaPostgres();
      const conUnsigned = motor === 'mysql' || motor === 'mariadb';
      return dibujar(conUnsigned ? tienda : tiendaSinUnsigned, motor);
    },
  },
  {
    id: `${prefijo}blog`,
    motor,
    nombre: 'Blog',
    descripcion: 'Artículos, etiquetas y comentarios',
    crear: () => dibujar(blog, motor),
  },
  {
    id: `${prefijo}escuela`,
    motor,
    nombre: 'Control escolar',
    descripcion: 'Cursos, secciones, inscripciones y notas',
    crear: () => dibujar(escuela, motor),
  },
  {
    id: `${prefijo}citas`,
    motor,
    nombre: 'Agenda de citas',
    descripcion: 'Clientes, servicios y horarios reservados',
    crear: () => dibujar(citas, motor),
  },
];

export const PLANTILLAS: readonly Plantilla[] = [
  ...deMotor('mysql', ''),
  ...deMotor('mariadb', 'mariadb-'),
  ...deMotor('postgresql', 'postgres-'),
  ...deMotor('sqlite', 'sqlite-'),
  ...deMotor('sqlserver', 'sqlserver-'),
  ...deMotor('oracle', 'oracle-'),
  ...PLANTILLAS_MONGO,
];
