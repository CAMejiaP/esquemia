import { baseReal } from './base-real.ts';
import { demo } from './demo.ts';
import { nucleo } from './nucleo.ts';
import { servidor } from './servidor.ts';
import { web } from './web.ts';

/** Cada frase en español, tal como está en el código, con su traducción. Si falta una, no compila. */
export const en = { ...baseReal, ...demo, ...nucleo, ...servidor, ...web };

export type Frase = keyof typeof en;
