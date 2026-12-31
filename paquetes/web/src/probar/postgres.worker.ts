import { abrirPostgres } from './postgres.ts';
import { trabajar } from './trabajar.ts';

trabajar(({ valoresTalCual, extensiones }) => abrirPostgres(valoresTalCual, extensiones));
