import { trNombre } from '@esquemia/nucleo';

interface Muestra {
  x: number;
  y: number;
  nombre: string;
  campos: [clave: '' | 'PK' | 'FK', nombre: string, tipo: string][];
}

const ANCHO = 190;
const FILA = 24;

const TABLAS: Muestra[] = [
  {
    x: 10,
    y: 20,
    nombre: 'cliente',
    campos: [
      ['PK', 'id', 'INT'],
      ['', 'nombre', 'VARCHAR'],
      ['', 'correo', 'VARCHAR'],
    ],
  },
  {
    x: 270,
    y: 90,
    nombre: 'pedido',
    campos: [
      ['PK', 'id', 'INT'],
      ['FK', 'cliente_id', 'INT'],
      ['', 'fecha', 'DATETIME'],
      ['', 'total', 'DECIMAL'],
    ],
  },
  {
    x: 30,
    y: 260,
    nombre: 'pago',
    campos: [
      ['PK', 'id', 'INT'],
      ['FK', 'pedido_id', 'INT'],
      ['', 'monto', 'DECIMAL'],
    ],
  },
];

/** Muestra decorativa de un diagrama, para la entrada. */
export const Ilustracion = () => (
  <svg className="ilustracion" viewBox="0 0 470 380" aria-hidden="true">
    <path d="M200 64h25a10 10 0 0 1 10 10v84a10 10 0 0 0 10 10h25" />
    <path d="M220 328h125a10 10 0 0 0 10-10v-100" />
    {/* Pata de gallo: las dos rayas son uno, y los tres dedos, muchos. */}
    <path d="M208 58v12M213 58v12M270 151l-14 7 14 7M251 152v12" />
    <path d="M349 226h12M349 231h12M220 321l14 7-14 7M239 322v12" />
    {TABLAS.map((t) => (
      <g key={t.nombre} transform={`translate(${t.x} ${t.y})`} data-color="verde">
        <rect
          className="miniatura-tabla"
          width={ANCHO}
          height={32 + t.campos.length * FILA}
          rx={5}
        />
        <path
          className="miniatura-titulo"
          d={`M0 32V5a5 5 0 0 1 5-5h${ANCHO - 10}a5 5 0 0 1 5 5v27z`}
        />
        <text x={12} y={21} className="ilustracion-titulo">
          {trNombre(t.nombre)}
        </text>
        {t.campos.map(([clave, nombre, tipo], i) => (
          <g key={nombre} transform={`translate(0 ${32 + i * FILA + 16})`}>
            <text x={12} className="ilustracion-clave" data-clave={clave.toLowerCase()}>
              {clave}
            </text>
            <text x={34}>{trNombre(nombre)}</text>
            <text x={ANCHO - 12} textAnchor="end" className="ilustracion-tipo">
              {tipo}
            </text>
          </g>
        ))}
      </g>
    ))}
  </svg>
);
