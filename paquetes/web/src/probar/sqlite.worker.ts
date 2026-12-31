import { abrirSqlite } from './sqlite.ts';
import { trabajar } from './trabajar.ts';

trabajar(() => abrirSqlite());
