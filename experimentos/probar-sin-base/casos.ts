import {
  type ClaseObjeto,
  type ContenidoDiagrama,
  crearObjeto,
  type Objeto,
} from '../../paquetes/nucleo/src/index.ts';
import { casosDeError } from '../../paquetes/nucleo/test/casos-errores.ts';
import { LARGOS } from '../../paquetes/nucleo/test/casos-largos.ts';
import {
  conEsqueletos,
  enCadena,
  escritosAMano,
  tienda,
} from '../../paquetes/nucleo/test/casos-objetos.ts';
import { PROPIOS } from './propios.ts';

export type Motor = 'mysql' | 'mariadb' | 'sqlserver' | 'oracle';
export interface Caso {
  grupo: string;
  nombre: string;
  c: ContenidoDiagrama;
  o: Objeto;
}

export function casos(motor: Motor): Caso[] {
  const todos: Caso[] = [];
  const de = (grupo: string, c: ContenidoDiagrama) => {
    for (const o of c.objetos) todos.push({ grupo, nombre: o.nombre, c, o });
  };
  const uno = (
    grupo: string,
    nombre: string,
    clase: ClaseObjeto,
    sql: string,
    llamada?: string,
  ) => {
    const prueba = llamada ? { prueba: { datos: [], llamada } } : {};
    const c = crearObjeto(
      tienda(motor),
      { clase, nombre: 'caso', sql, x: 0, y: 0, ...prueba },
      'x',
    );
    todos.push({ grupo, nombre, c, o: c.objetos?.find((o) => o.id === 'x') as Objeto });
  };
  de('esqueletos', conEsqueletos(motor));
  de('a mano', escritosAMano(motor));
  de('en cadena', enCadena(motor));
  LARGOS[motor].forEach(([clase, sql], i) => {
    uno('largo', `${i + 1} ${clase}`, clase, sql);
  });
  for (const [nombre, clase, sql, llamada] of PROPIOS[motor])
    uno('realista', nombre, clase, sql, llamada);
  for (const [nombre, clase, sql] of casosDeError(motor)) uno('error', nombre, clase, sql);
  return todos;
}
