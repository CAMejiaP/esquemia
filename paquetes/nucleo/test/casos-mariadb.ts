import {
  type ContenidoDiagrama,
  cambiarBase,
  diagramaVacio,
  type Intercalacion,
} from '../src/index.ts';
import { conCampo, conCheck, conIndice, conTablas, INVALIDOS, VALIDOS } from './casos-mysql.ts';

const INTERCALACIONES: Partial<Record<Intercalacion, Intercalacion>> = {
  utf8mb4_0900_ai_ci: 'utf8mb4_unicode_ci',
  utf8mb4_es_0900_ai_ci: 'utf8mb4_spanish_ci',
};

/** El mismo diagrama, hecho en MariaDB. */
const enMariadb = ({ base, ...c }: ContenidoDiagrama): ContenidoDiagrama => ({
  ...c,
  motor: 'mariadb',
  ...(base && {
    base: { ...base, intercalacion: INTERCALACIONES[base.intercalacion] ?? base.intercalacion },
  }),
  tablas: c.tablas.map((t) => ({
    ...t,
    campos: t.campos.map((x) =>
      x.porDefecto === '(UUID_TO_BIN(UUID()))'
        ? { ...x, porDefecto: "(UNHEX(REPLACE(UUID(), '-', '')))" }
        : x,
    ),
  })),
});
const todos = (casos: Record<string, ContenidoDiagrama>) =>
  Object.fromEntries(Object.entries(casos).map(([nombre, c]) => [nombre, enMariadb(c)]));

const vacio = diagramaVacio('mariadb');
const maria = (...nombres: string[]) => ({
  ...conTablas(...nombres),
  ...vacio,
  tablas: conTablas(...nombres).tablas,
});
const campo = (datos: Parameters<typeof conCampo>[0], c = maria('a')) => conCampo(datos, c);

/** Lo que MySQL rechaza y MariaDB no. */
export const SOLO_MARIADB = [
  'TEXT único',
  'JSON en un índice',
  'índice demasiado largo',
  'restricciones con el mismo nombre',
];
const admitidos = todos(
  Object.fromEntries(Object.entries(INVALIDOS).filter(([n]) => SOLO_MARIADB.includes(n))),
);

export const VALIDOS_MARIADB: Record<string, ContenidoDiagrama> = {
  ...todos(VALIDOS),
  ...admitidos,
  UUID: campo(
    { nombre: 'y', tipo: 'UUID', porDefecto: 'uuid()' },
    campo({
      tipo: 'UUID',
      unico: true,
      porDefecto: '123e4567-e89b-12d3-a456-426614174000',
    }),
  ),
  INET6: campo(
    { nombre: 'y', tipo: 'INET6', porDefecto: '::ffff:10.0.0.1' },
    campo({ tipo: 'INET6' }),
  ),
  'únicos que no caben en un índice': conIndice(
    campo({ nombre: 'y', tipo: 'TEXT' }, campo({ tipo: 'JSON', unico: true })),
    ['x', 'y'],
    { unico: true },
  ),
  'cualquier regla para comparar': cambiarBase(campo({ tipo: 'ENUM', valores: ['a', 'b'] }), {
    intercalacion: 'utf8mb4_uca1400_ai_ci',
  }),
};

export const INVALIDOS_MARIADB: Record<string, ContenidoDiagrama> = {
  ...todos(
    Object.fromEntries(Object.entries(INVALIDOS).filter(([n]) => !SOLO_MARIADB.includes(n))),
  ),
  'UUID a medias': campo({ tipo: 'UUID', porDefecto: '123e4567' }),
  'dirección que no es IPv6': campo({ tipo: 'INET6', porDefecto: '2001:::1' }),
  'defecto que solo tiene MySQL': campo({
    tipo: 'BINARY',
    parametros: '16',
    porDefecto: '(UUID_TO_BIN(UUID()))',
  }),
  'condición que solo tiene MySQL': conCheck(campo({ tipo: 'JSON' }), "x->>'$.a' = 'b'"),
  'TEXT en un índice con otro campo': conIndice(campo({ tipo: 'TEXT' }), ['x', 'id']),
  'TEXT en la clave primaria': campo({ tipo: 'TEXT', pk: true, nulo: false }),
  'restricciones iguales en una tabla': conCheck(
    conCheck(maria('a'), '1 = 1', 'ok'),
    '1 = 1',
    'OK',
  ),
  'valores iguales con las reglas del español': cambiarBase(
    campo({ tipo: 'ENUM', valores: ['papa', 'papá'] }),
    { intercalacion: 'utf8mb4_spanish_ci' },
  ),
};
