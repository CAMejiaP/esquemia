import { createTransport } from 'nodemailer';

export interface Mensaje {
  para: string;
  asunto: string;
  texto: string;
}

export type Enviar = (mensaje: Mensaje) => Promise<unknown>;
/** `comprobar` se conecta y entra, sin enviar nada. */
export type Envio = Enviar & { comprobar: () => Promise<unknown> };

/** `url` viene de `.env`. Lo demás, de Administración. */
export type ConfigSmtp =
  | { url: string; remitente: string }
  | { servidor: string; puerto: number; usuario: string; clave: string; remitente: string };

const ESPERA = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

export function crearEnvio(smtp: ConfigSmtp): Envio {
  const transporte =
    'url' in smtp
      ? createTransport(smtp.url)
      : createTransport({
          ...ESPERA,
          host: smtp.servidor,
          port: smtp.puerto,
          // En los demás puertos se empieza sin cifrar y se pasa a TLS.
          secure: smtp.puerto === 465,
          // Una contraseña nunca viaja sin cifrar.
          ...(smtp.usuario && {
            requireTLS: true,
            auth: { user: smtp.usuario, pass: smtp.clave },
          }),
        });
  const enviar: Enviar = ({ para, asunto, texto }) =>
    transporte.sendMail({ from: smtp.remitente, to: para, subject: asunto, text: texto });
  return Object.assign(enviar, { comprobar: () => transporte.verify() });
}
