import { z } from 'zod';
import type { ContenidoDiagrama, Objeto, Prueba } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura } from '../importar/lexico.ts';
import { indicesMongo, validadorMongo } from '../mongo.ts';
import type { Motor } from '../motor.ts';
import { vistaLeida } from '../objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { aJson } from '../tuberia.ts';
import { Documentos, leerDocumentos } from './documentos.ts';
import { necesarios, planear } from './plan.ts';

const texto = z.string().max(1_000_000);
const corto = z.string().max(500);
const linea = z.number().int();
const trozo = z.object({ sql: texto, linea });

const planSql = z.object({
  motor: z.enum(['mysql', 'mariadb', 'postgresql', 'sqlserver', 'oracle', 'sqlite']),
  objeto: corto,
  tablas: z.array(z.object({ nombre: corto, sql: texto, clave: z.array(corto) })).max(1000),
  estructura: z.array(texto).max(20_000),
  filas: z.array(z.object({ tabla: corto, numero: linea, sql: texto })).max(20_000),
  objetos: z
    .array(
      z.object({
        id: corto,
        nombre: corto,
        sql: texto,
        linea,
        rutinas: z.array(z.object({ nombre: corto, linea })).max(1000),
      }),
    )
    .max(1000),
  llamada: z.array(trozo).max(1000),
  avisos: z.array(z.string().max(5000)).max(20_000),
});

/** Los valores van como JSON, con los tipos de MongoDB aparte: `{"$oid": "…"}`. */
const json = z.unknown();
const planMongo = z.object({
  motor: z.literal('mongodb'),
  objeto: corto,
  colecciones: z
    .array(
      z.object({
        nombre: corto,
        opciones: json,
        indices: z.array(z.object({ claves: json, opciones: json })).max(100),
        documentos: z.array(json).max(1000),
      }),
    )
    .max(1000),
  vistas: z
    .array(z.object({ id: corto, nombre: corto, coleccion: corto, pasos: z.array(json).max(1000) }))
    .max(1000),
  avisos: z.array(z.string().max(5000)).max(20_000),
});
export type PlanMongo = z.infer<typeof planMongo>;

/** Lo que se le pide probar al servidor. */
export const planDePrueba = z.discriminatedUnion('motor', [planSql, planMongo]);
export type PlanDePrueba = z.infer<typeof planDePrueba>;

function planearMongo(c: ContenidoDiagrama, o: Objeto, prueba: Prueba | undefined): PlanMongo {
  const { tablas, objetos } = necesarios('mongodb', c, o);
  const inventar = new Documentos(c);
  const avisos: string[] = [];
  return {
    motor: 'mongodb',
    objeto: o.id,
    colecciones: tablas.map((t) => {
      const escritos = prueba?.datos.find((d) => d.tabla === t.id)?.documentos;
      let documentos = inventar.inventados(t);
      if (escritos !== undefined) {
        try {
          documentos = leerDocumentos(escritos, tr('Van en una lista, entre corchetes'));
        } catch (e) {
          if (!(e instanceof ErrorLectura)) throw e;
          documentos = [];
          avisos.push(
            tr('No se pusieron los documentos de {tabla}: {mensaje}', {
              tabla: t.nombre,
              mensaje: e.message,
            }),
          );
        }
      }
      return {
        nombre: t.nombre,
        opciones: aJson(validadorMongo(t)),
        indices: indicesMongo(c, t).map((i) => ({
          claves: aJson(i.claves),
          opciones: aJson(i.opciones),
        })),
        documentos: documentos.map(aJson),
      };
    }),
    vistas: objetos.flatMap((x) => {
      const leida = vistaLeida(c, x);
      if (!leida) return [];
      const { coleccion, pasos } = leida;
      return [{ id: x.id, nombre: x.nombre, coleccion, pasos: pasos.map(aJson) }];
    }),
    avisos,
  };
}

export const planDe = (motor: Motor, c: ContenidoDiagrama, o: Objeto): PlanDePrueba =>
  motor === 'mongodb' ? planearMongo(c, o, o.prueba) : planear(motor as MotorSql, c, o);
