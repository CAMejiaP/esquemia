import { type Campo, type Color, type ContenidoDiagrama, diagramaVacio } from './diagrama.ts';
import { type Frase, tr, trNombre } from './idioma.ts';
import {
  buscarTabla,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  crearArea,
  crearId,
} from './operaciones.ts';
import {
  agregarCampoMongo,
  agregarIndiceMongo,
  crearColeccion,
  idiomaIndice,
  relacionarColecciones,
  type TipoReferencia,
} from './operaciones-mongo.ts';
import type { Plantilla } from './plantillas.ts';
import { rutaCampo } from './tipos-mongo.ts';

type Mongo = Partial<NonNullable<Campo['mongo']>>;

interface CampoBoceto {
  nombre: string;
  datos: Partial<Omit<Campo, 'mongo'>> & { mongo?: Mongo };
  dentro?: CampoBoceto[];
  /** Colección a la que apunta. */
  hacia?: string;
}

interface Boceto {
  colecciones: Record<string, { en: [number, number]; campos: CampoBoceto[] }>;
  indices?: { en: string; campos: string[]; descendentes?: string[]; texto?: boolean }[];
  areas: { nombre: Frase; color: Color; caja: [number, number, number, number]; con: string[] }[];
}

type Datos = CampoBoceto['datos'];
const campo = (nombre: string, tipo: string, datos: Datos = {}): CampoBoceto => ({
  nombre,
  datos: { tipo, nulo: false, ...datos },
});
const texto = (nombre: string, maximo: number, datos: Datos = {}) =>
  campo(nombre, 'string', { ...datos, mongo: { minimo: '1', maximo: String(maximo) } });
const correo = (datos: Datos = {}) =>
  campo('correo', 'string', { ...datos, mongo: { patron: '^\\S+@\\S+\\.\\S+$', maximo: '255' } });
const opciones = (nombre: string, ...valores: string[]) => campo(nombre, 'string', { valores });
const dinero = (nombre: string) => campo(nombre, 'decimal', { mongo: { minimo: '0' } });
const entero = (nombre: string, minimo: string, maximo = '') =>
  campo(nombre, 'int', { mongo: { minimo, maximo } });
const objeto = (nombre: string, dentro: CampoBoceto[], datos: Datos = {}): CampoBoceto => ({
  ...campo(nombre, 'object', datos),
  dentro,
});
const lista = (nombre: string, dentro: CampoBoceto[], minElementos = ''): CampoBoceto =>
  objeto(nombre, dentro, { mongo: { lista: true, minElementos } });
const ref = (hacia: string, tipo: TipoReferencia = 'una', datos: Datos = {}): CampoBoceto => ({
  nombre: `${hacia}_${tipo === 'varias' ? 'ids' : 'id'}`,
  datos: {
    tipo: 'objectId',
    nulo: false,
    unico: tipo === 'unica',
    ...datos,
    mongo: { lista: tipo === 'varias', sinRepetir: tipo === 'varias' },
  },
  hacia,
});

function dibujar(boceto: Boceto): ContenidoDiagrama {
  let c = diagramaVacio();
  const ids: Record<string, string> = {};
  const idDe = (nombre: string) => ids[nombre] ?? '';
  for (const [nombre, { en }] of Object.entries(boceto.colecciones)) {
    const id = crearId();
    ids[nombre] = id;
    c = cambiarTabla(crearColeccion(c, ...en, id), id, { nombre: trNombre(nombre) });
  }

  const agregar = (coleccion: string, padre: string | null, campos: CampoBoceto[]) => {
    const id = idDe(coleccion);
    for (const { nombre, datos, dentro, hacia } of campos) {
      const antes = new Set(buscarTabla(c, id)?.campos.map((x) => x.id));
      c = agregarCampoMongo(c, id, padre, {
        ...datos,
        nombre: trNombre(nombre),
        ...(datos.valores && { valores: datos.valores.map(trNombre) }),
      });
      const nuevo = buscarTabla(c, id)?.campos.find((x) => !antes.has(x.id));
      if (!nuevo) continue;
      if (dentro) agregar(coleccion, nuevo.id, dentro);
      if (hacia) c = unir(c, id, nuevo.id, idDe(hacia));
    }
  };
  for (const [nombre, { campos }] of Object.entries(boceto.colecciones)) {
    agregar(nombre, null, campos);
  }

  for (const i of boceto.indices ?? []) {
    const id = idDe(i.en);
    c = agregarIndiceMongo(c, id);
    const t = buscarTabla(c, id);
    const indice = t?.indices.at(-1);
    if (!t || !indice) continue;
    const deRuta = (rutas: string[]) =>
      rutas.flatMap((r) => t.campos.find((x) => rutaCampo(t.campos, x) === trNombre(r))?.id ?? []);
    c = cambiarIndice(c, id, indice.id, {
      nombre: `ix_${[i.en, ...i.campos].map(trNombre).join('_')}`,
      campos: deRuta(i.campos),
      mongo: {
        descendentes: deRuta(i.descendentes ?? []),
        texto: !!i.texto,
        ...(i.texto && { idioma: idiomaIndice() }),
        caduca: '',
      },
    });
  }
  for (const { nombre, color, caja, con } of boceto.areas) {
    const [x, y, ancho, alto] = caja;
    const id = crearId();
    c = crearArea(c, { x, y, ancho, alto }, id);
    c = {
      ...c,
      areas: c.areas?.map((a) => (a.id === id ? { ...a, nombre: tr(nombre), color } : a)),
    };
    for (const t of con) c = cambiarTabla(c, idDe(t), { color });
  }
  return c;
}

/** Une un campo que ya existe con la clave de otra colección. */
function unir(c: ContenidoDiagrama, desde: string, campoId: string, hacia: string) {
  const con = relacionarColecciones(c, 'una', desde, hacia);
  const relacion = con.relaciones.at(-1);
  const [par] = relacion?.pares ?? [];
  if (!relacion || !par) return c;
  // Se queda con el campo del boceto en lugar del que se crea solo.
  const relaciones = [...c.relaciones, { ...relacion, pares: [{ ...par, origen: campoId }] }];
  return cambiarCampo({ ...c, relaciones }, desde, campoId, {});
}

const direccion = [texto('calle', 200), texto('ciudad', 100), texto('pais', 60)];
const creado = campo('creado_en', 'date');

const tienda: Boceto = {
  colecciones: {
    cliente: {
      en: [0, 0],
      campos: [
        texto('nombre', 150),
        correo({ unico: true }),
        texto('telefono', 30, { nulo: true }),
        lista('direcciones', direccion),
        creado,
      ],
    },
    pedido: {
      en: [360, 0],
      campos: [
        ref('cliente'),
        opciones('estado', 'pendiente', 'pagado', 'enviado', 'entregado', 'cancelado'),
        lista(
          'lineas',
          [ref('producto'), texto('nombre', 150), entero('cantidad', '1'), dinero('precio')],
          '1',
        ),
        dinero('total'),
        objeto('envio', direccion),
        creado,
      ],
    },
    producto: {
      en: [760, 0],
      campos: [
        texto('nombre', 150),
        campo('sku', 'string', { unico: true, mongo: { minimo: '1', maximo: '40' } }),
        ref('categoria', 'varias'),
        dinero('precio'),
        entero('existencias', '0'),
        campo('activo', 'bool'),
        lista('caracteristicas', [texto('nombre', 60), texto('valor', 200)]),
      ],
    },
    categoria: {
      en: [760, 350],
      campos: [
        texto('nombre', 100, { unico: true }),
        campo('descripcion', 'string', { nulo: true }),
      ],
    },
  },
  indices: [
    { en: 'pedido', campos: ['estado', 'creado_en'], descendentes: ['creado_en'] },
    { en: 'producto', campos: ['nombre'], texto: true },
  ],
  areas: [
    { nombre: 'Ventas', color: 'verde', caja: [-40, -60, 680, 560], con: ['cliente', 'pedido'] },
    {
      nombre: 'Catálogo',
      color: 'azul',
      caja: [720, -60, 320, 560],
      con: ['producto', 'categoria'],
    },
  ],
};

const blog: Boceto = {
  colecciones: {
    autor: {
      en: [0, 0],
      campos: [
        texto('nombre', 150),
        correo({ unico: true }),
        campo('biografia', 'string', { nulo: true }),
      ],
    },
    articulo: {
      en: [360, 0],
      campos: [
        ref('autor'),
        texto('titulo', 200),
        campo('enlace', 'string', {
          unico: true,
          mongo: { patron: '^[a-z0-9]+(-[a-z0-9]+)*$', maximo: '200' },
        }),
        campo('contenido', 'string'),
        opciones('estado', 'borrador', 'publicado'),
        campo('etiquetas', 'string', {
          mongo: { lista: true, sinRepetir: true, maxElementos: '20' },
        }),
        campo('publicado_en', 'date', { nulo: true }),
      ],
    },
    comentario: {
      en: [760, 0],
      campos: [
        ref('articulo'),
        objeto('persona', [texto('nombre', 100), correo()]),
        texto('texto', 2000),
        campo('aprobado', 'bool'),
        creado,
      ],
    },
  },
  indices: [
    { en: 'articulo', campos: ['etiquetas'] },
    { en: 'articulo', campos: ['titulo', 'contenido'], texto: true },
    { en: 'comentario', campos: ['articulo_id', 'creado_en'], descendentes: ['creado_en'] },
  ],
  areas: [
    {
      nombre: 'Publicación',
      color: 'violeta',
      caja: [-40, -60, 680, 380],
      con: ['autor', 'articulo'],
    },
    { nombre: 'Lectores', color: 'naranja', caja: [720, -60, 320, 380], con: ['comentario'] },
  ],
};

const citas: Boceto = {
  colecciones: {
    cliente: {
      en: [0, 0],
      campos: [texto('nombre', 150), texto('telefono', 30), correo({ nulo: true }), creado],
    },
    cita: {
      en: [360, 0],
      campos: [
        ref('cliente'),
        ref('profesional'),
        objeto('servicio', [texto('nombre', 100), entero('minutos', '5', '480'), dinero('precio')]),
        campo('inicio', 'date'),
        campo('fin', 'date'),
        opciones('estado', 'reservada', 'confirmada', 'atendida', 'cancelada'),
        campo('notas', 'string', { nulo: true }),
      ],
    },
    profesional: {
      en: [760, 0],
      campos: [
        texto('nombre', 150),
        campo('activo', 'bool'),
        lista('servicios', [texto('nombre', 100), entero('minutos', '5', '480'), dinero('precio')]),
        lista('horario', [
          entero('dia', '1', '7'),
          campo('desde', 'string', { mongo: { patron: '^([01]\\d|2[0-3]):[0-5]\\d$' } }),
          campo('hasta', 'string', { mongo: { patron: '^([01]\\d|2[0-3]):[0-5]\\d$' } }),
        ]),
      ],
    },
  },
  indices: [{ en: 'cita', campos: ['profesional_id', 'inicio'] }],
  areas: [
    { nombre: 'Agenda', color: 'verde', caja: [-40, -60, 680, 460], con: ['cliente', 'cita'] },
    { nombre: 'Equipo', color: 'violeta', caja: [720, -60, 320, 460], con: ['profesional'] },
  ],
};

export const PLANTILLAS_MONGO: readonly Plantilla[] = [
  {
    id: 'mongo-tienda',
    motor: 'mongodb',
    nombre: 'Tienda en línea',
    descripcion: 'Pedidos con sus productos dentro, y catálogo aparte',
    crear: () => dibujar(tienda),
  },
  {
    id: 'mongo-blog',
    motor: 'mongodb',
    nombre: 'Blog',
    descripcion: 'Artículos con etiquetas, y comentarios',
    crear: () => dibujar(blog),
  },
  {
    id: 'mongo-citas',
    motor: 'mongodb',
    nombre: 'Agenda de citas',
    descripcion: 'Citas, y profesionales con sus horarios dentro',
    crear: () => dibujar(citas),
  },
];
