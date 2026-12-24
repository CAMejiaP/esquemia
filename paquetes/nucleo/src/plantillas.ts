import { type Campo, type Color, type ContenidoDiagrama, diagramaVacio } from './diagrama.ts';
import type { Motor } from './motor.ts';
import {
  agregarCampo,
  agregarFechas,
  cambiarAcciones,
  cambiarCampo,
  cambiarTabla,
  crearArea,
  crearId,
  crearTabla,
  marcarObligatoria,
  relacionarTablas,
  type TipoRelacion,
} from './operaciones.ts';
import { PLANTILLAS_MONGO } from './plantillas-mongo.ts';

export interface Plantilla {
  id: string;
  motor: Motor;
  nombre: string;
  descripcion: string;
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
    nombre: string;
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

function dibujar(boceto: Boceto): ContenidoDiagrama {
  let c = diagramaVacio();
  const ids: Record<string, string> = {};
  for (const [nombre, { en }] of Object.entries(boceto.tablas)) {
    const id = crearId();
    ids[nombre] = id;
    c = cambiarTabla(crearTabla(c, ...en, id), id, { nombre });
  }
  const idDe = (nombre: string) => ids[nombre] ?? '';

  for (const r of boceto.relaciones) {
    c = relacionarTablas(c, r.tipo ?? 'uno-muchos', idDe(r.uno), idDe(r.otra));
    const relacion = c.relaciones.at(-1);
    if (r.intermedia) {
      const { nombre, en, campos = [] } = r.intermedia;
      const id = c.tablas.at(-1)?.id ?? '';
      ids[nombre] = id;
      c = cambiarTabla(c, id, { nombre, x: en[0], y: en[1] });
      for (const datos of campos) c = agregarCampo(c, id, datos);
    } else if (relacion) {
      const [par] = relacion.pares;
      if (r.campo && par) c = cambiarCampo(c, relacion.origen, par.origen, { nombre: r.campo });
      if (r.opcional) {
        c = marcarObligatoria(c, relacion.id, false);
        c = cambiarAcciones(c, relacion.id, { alBorrar: 'SET NULL' });
      }
      if (r.cascada) c = cambiarAcciones(c, relacion.id, { alBorrar: 'CASCADE' });
    }
  }
  for (const [nombre, { campos, fechas }] of Object.entries(boceto.tablas)) {
    for (const datos of campos) c = agregarCampo(c, idDe(nombre), datos);
    if (fechas) c = agregarFechas(c, idDe(nombre));
  }
  for (const [nombre, expresion] of Object.entries(boceto.restricciones ?? {})) {
    c = cambiarTabla(c, idDe(nombre), {
      restricciones: [{ id: crearId(), nombre: '', expresion }],
    });
  }
  for (const { nombre, color, caja, tablas } of boceto.areas) {
    const [x, y, ancho, alto] = caja;
    c = crearArea(c, { x, y, ancho, alto });
    c = {
      ...c,
      areas: c.areas?.map((a, i, { length }) => (i === length - 1 ? { ...a, nombre, color } : a)),
    };
    for (const t of tablas) c = cambiarTabla(c, idDe(t), { color });
  }
  return c;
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

export const PLANTILLAS: readonly Plantilla[] = [
  {
    id: 'tienda',
    motor: 'mysql',
    nombre: 'Tienda en línea',
    descripcion: 'Productos, clientes, pedidos y pagos',
    crear: () => dibujar(tienda),
  },
  {
    id: 'blog',
    motor: 'mysql',
    nombre: 'Blog',
    descripcion: 'Artículos, etiquetas y comentarios',
    crear: () => dibujar(blog),
  },
  {
    id: 'escuela',
    motor: 'mysql',
    nombre: 'Control escolar',
    descripcion: 'Cursos, secciones, inscripciones y notas',
    crear: () => dibujar(escuela),
  },
  {
    id: 'citas',
    motor: 'mysql',
    nombre: 'Agenda de citas',
    descripcion: 'Clientes, servicios y horarios reservados',
    crear: () => dibujar(citas),
  },
  ...PLANTILLAS_MONGO,
];
