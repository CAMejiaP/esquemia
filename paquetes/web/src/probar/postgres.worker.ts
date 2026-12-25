import { abrirPostgres } from './postgres.ts';
import { trabajar } from './trabajar.ts';

trabajar(abrirPostgres);
