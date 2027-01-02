import { baseReal } from './base-real.ts';
import { codigo } from './codigo.ts';
import { consejos } from './consejos.ts';
import { cuentas } from './cuentas.ts';
import { demo } from './demo.ts';
import { documentar } from './documentar.ts';
import { ensayo } from './ensayo.ts';
import { errores } from './errores.ts';
import { exportar } from './exportar.ts';
import { nucleo } from './nucleo.ts';
import { objetos } from './objetos.ts';
import { preparar } from './preparar.ts';
import { propuestas } from './propuestas.ts';
import { pruebas } from './pruebas.ts';
import { revisar } from './revisar.ts';
import { revision } from './revision.ts';
import { servidor } from './servidor.ts';
import { tiposPropios } from './tipos-propios.ts';
import { traer } from './traer.ts';
import { web } from './web.ts';

/** Cada frase en español, tal como está en el código, con su traducción. Si falta una, no compila. */
export const en = {
  ...baseReal,
  ...codigo,
  ...ensayo,
  ...errores,
  ...exportar,
  ...consejos,
  ...cuentas,
  ...demo,
  ...documentar,
  ...nucleo,
  ...objetos,
  ...preparar,
  ...propuestas,
  ...pruebas,
  ...revisar,
  ...revision,
  ...servidor,
  ...tiposPropios,
  ...traer,
  ...web,
};

export type Frase = keyof typeof en;
