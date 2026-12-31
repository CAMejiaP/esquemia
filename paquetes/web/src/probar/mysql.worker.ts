import { abrirAparte } from './mysql.ts';
import { trabajar } from './trabajar.ts';

trabajar(({ carpeta }) => abrirAparte('mysql', carpeta));
