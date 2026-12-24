import type { ContenidoDiagrama } from './diagrama.ts';
import { generarMongo } from './mongo.ts';
import type { Motor } from './motor.ts';
import { generarMysql } from './mysql.ts';
import type { Problema } from './problema.ts';
import { revisarMongo } from './revision-mongo.ts';
import { revisarMysql } from './revision-mysql.ts';

export const generarScript = (motor: Motor, c: ContenidoDiagrama): string =>
  motor === 'mongodb' ? generarMongo(c) : generarMysql(c);

export const revisar = (motor: Motor, c: ContenidoDiagrama): Problema[] =>
  motor === 'mongodb' ? revisarMongo(c) : revisarMysql(c);
