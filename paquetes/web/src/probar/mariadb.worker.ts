import { abrirMariadb } from './mysql.ts';
import { trabajar } from './trabajar.ts';

trabajar(({ carpeta }) => abrirMariadb(carpeta));
