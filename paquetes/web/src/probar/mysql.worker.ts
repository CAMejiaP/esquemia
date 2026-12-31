import { abrirMysql } from './mysql.ts';
import { trabajar } from './trabajar.ts';

trabajar(({ carpeta }) => abrirMysql(carpeta));
