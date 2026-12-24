import { createTransport } from 'nodemailer';
import type { Config } from './config.ts';

export interface Mensaje {
  para: string;
  asunto: string;
  texto: string;
}

export type Enviar = (mensaje: Mensaje) => Promise<unknown>;

export function crearEnvio(smtp: NonNullable<Config['smtp']>): Enviar {
  const transporte = createTransport(smtp.url);
  return ({ para, asunto, texto }) =>
    transporte.sendMail({ from: smtp.remitente, to: para, subject: asunto, text: texto });
}
