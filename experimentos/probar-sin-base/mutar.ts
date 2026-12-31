// node mutar.ts <sqlserver|oracle> <cuántos> <semilla> <salida.json>   DESTINO=motor://usuario:clave@servidor:puerto
// Rompe código correcto al azar, y compara lo que se detecta sin ejecutar con lo que dice el motor al crearlo.
import { writeFileSync } from 'node:fs';
import {
  analizar,
  FalloSql,
  type PlanPrueba,
  pistasDe,
  planDe,
} from '../../paquetes/nucleo/src/index.ts';
import { revisarModelo } from '../../paquetes/nucleo/src/revisar/index.ts';
import { tallerOracle } from '../../paquetes/servidor/src/pruebas/oracle.ts';
import { tallerSqlserver } from '../../paquetes/servidor/src/pruebas/sqlserver.ts';
import { casos, type Motor } from './casos.ts';
import { lector } from './lector.ts';

const [motor = '', cuantos = '100', semilla = '1', salida = ''] = process.argv.slice(2);
let a = Number(semilla) * 7919;
const azar = (n: number) => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
};
const PIEZA = /'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\w+|:=|<=|>=|<>|\|\||\.\.|[^\s\w]/g;
function romper(sql: string): { como: string; sql: string } {
  const p = [...sql.matchAll(PIEZA)];
  // La cabecera (CREATE … nombre) se deja: sin ella no se sabe qué objeto es.
  const i = 6 + azar(p.length - 7);
  const [x, y] = [p[i], p[i + 1]] as [RegExpExecArray, RegExpExecArray];
  const fin = x.index + x[0].length;
  const con = (nuevo: string, hasta = fin) => sql.slice(0, x.index) + nuevo + sql.slice(hasta);
  switch (azar(8)) {
    case 4:
    case 5:
    case 6: {
      // Un nombre por otro del mismo código.
      const nombres = p.filter((m, k) => k > 5 && /^[@a-z]\w*$/.test(m[0]));
      const uno = nombres[azar(nombres.length)];
      const otro = nombres[azar(nombres.length)];
      if (!uno || !otro) return { como: 'nada', sql };
      return {
        como: `cambiar ${uno[0]} por ${otro[0]}`,
        sql: sql.slice(0, uno.index) + otro[0] + sql.slice(uno.index + uno[0].length),
      };
    }
    case 7: {
      // Una parte de una lista: `, x`.
      const k = p.findIndex((m, j) => j >= i && m[0] === ',');
      const [coma, tras] = [p[k], p[k + 1]];
      if (k < 0 || !coma || !tras) return { como: 'nada', sql };
      return {
        como: `quitar de la lista ${tras[0]}`,
        sql: sql.slice(0, coma.index) + sql.slice(tras.index + tras[0].length),
      };
    }
    case 0:
      return { como: `quitar ${x[0]}`, sql: con('') };
    case 1:
      return { como: `repetir ${x[0]}`, sql: con(`${x[0]} ${x[0]}`) };
    case 2:
      return {
        como: `invertir ${x[0]} ${y[0]}`,
        sql: con(`${y[0]} ${x[0]}`, y.index + y[0].length),
      };
    default: {
      if (x[0].length < 3 || !/^\w/.test(x[0])) return { como: `quitar ${x[0]}`, sql: con('') };
      const k = 1 + azar(x[0].length - 1);
      return { como: `letra ${x[0]}`, sql: con(x[0].slice(0, k) + x[0].slice(k + 1)) };
    }
  }
}
const u = new URL(process.env.DESTINO ?? '');
const taller = await (motor === 'oracle' ? tallerOracle : tallerSqlserver)({
  servidor: u.hostname,
  puerto: Number(u.port),
  usuario: u.username,
  contrasena: u.password,
});
const base = `esquemia_prueba_m${semilla}`;
await taller.borrar(base);
await taller.crear(base, 'Esquemia_2026x');
const { mesa } = await taller.abrir(base, 'Esquemia_2026x');
const leer = await lector(motor);
const suyos = casos(motor as Motor).filter((x) => x.grupo === 'largo' || x.grupo === 'realista');
const plan = (x: (typeof suyos)[0]) => planDe(motor as Motor, x.c, x.o) as PlanPrueba;
for (const s of plan(suyos[0] as (typeof suyos)[0]).estructura) await mesa.ejecutar(s);
const limpiar = async () => {
  if (motor === 'oracle')
    await mesa.ejecutar(`BEGIN FOR r IN (SELECT object_name n, object_type t FROM user_objects WHERE object_type IN ('VIEW','PROCEDURE','FUNCTION','TRIGGER')) LOOP
      EXECUTE IMMEDIATE 'DROP ' || r.t || ' "' || r.n || '"'; END LOOP; END;`);
  else
    await mesa.ejecutar(
      `DECLARE @s nvarchar(max) = ''; SELECT @s += 'DROP ' + CASE type WHEN 'V' THEN 'VIEW ' WHEN 'P' THEN 'PROCEDURE ' WHEN 'TR' THEN 'TRIGGER ' ELSE 'FUNCTION ' END + QUOTENAME(name) + ';' FROM sys.objects WHERE is_ms_shipped = 0 AND type IN ('V','P','TR','FN','IF','TF'); EXEC(@s);`,
    );
};
const filas = [];
let ms = 0;
for (let n = -suyos.length; n < Number(cuantos); n++) {
  const caso = suyos[n < 0 ? n + suyos.length : azar(suyos.length)] as (typeof suyos)[0];
  // Primero todos sin romper: tienen que crearse, y nadie se debe quejar.
  const { como, sql } = n < 0 ? { como: 'intacto', sql: caso.o.sql } : romper(caso.o.sql);
  if (n >= 0 && sql === caso.o.sql) continue;
  await limpiar();
  let real: { mensaje: string; linea?: number } | null = null;
  try {
    await mesa.ejecutar(sql);
  } catch (e) {
    if (!(e instanceof FalloSql)) throw e;
    const linea =
      e.linea ??
      (e.posicion === undefined ? undefined : sql.slice(0, e.posicion).split('\n').length);
    real = { mensaje: e.message, ...(linea && { linea }) };
  }
  const t = performance.now();
  const lectura = leer(sql);
  const sintaxis = lectura.errores;
  ms += performance.now() - t;
  const c = {
    ...caso.c,
    objetos: caso.c.objetos?.map((o) => (o.id === 'x' ? { ...o, sql } : o)),
  } as typeof caso.c;
  const o = { ...caso.o, sql };
  const reglas = lectura.modelo
    ? revisarModelo(motor as 'oracle' | 'sqlserver', c, o, lectura.modelo)
    : { hallazgos: [], fuera: [] };
  const { rotos, ajenas } = analizar(motor as Motor, c, o);
  filas.push({
    caso: caso.nombre,
    como,
    sql,
    real,
    sintaxis,
    reglas: reglas.hallazgos.map((x) => ({
      linea: sql.slice(0, x.desde).split('\n').length,
      mensaje: x.mensaje,
    })),
    fuera: reglas.fuera.map((x) => x.valor),
    propias: [...pistasDe(motor as Motor, c, o), ...rotos, ...ajenas].map((p) => ({
      linea: p.linea,
    })),
  });
}
writeFileSync(salida, JSON.stringify(filas, null, 1));
console.log(motor, filas.length, 'casos; ms por revisión', (ms / filas.length).toFixed(1));
await taller.borrar(base);
process.exit(0);
