export interface Config {
  puerto: number;
  carpetaDatos: string;
  /** Dirección con la que se entra a Esquemia, sin barra final. Va en los enlaces de los correos. */
  urlPublica: string | null;
  smtp: { url: string; remitente: string } | null;
  /** Detrás de un proxy inverso, la IP real llega en `X-Forwarded-For`. */
  confiarProxy: boolean;
}

export function leerConfig(entorno: NodeJS.ProcessEnv): Config {
  const url = entorno.URL_PUBLICA?.trim();
  if (url && !/^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : '')) {
    throw new Error('URL_PUBLICA debe ser una dirección como https://esquemia.ejemplo.com.');
  }
  const urlPublica = url ? new URL(url).origin : null;
  const smtpUrl = entorno.SMTP_URL || null;
  const remitente = entorno.CORREO_REMITENTE || null;

  if (smtpUrl && !(urlPublica && remitente)) {
    throw new Error('Con SMTP_URL también hacen falta URL_PUBLICA y CORREO_REMITENTE.');
  }
  return {
    puerto: Number(entorno.PUERTO || 3000),
    carpetaDatos: entorno.CARPETA_DATOS || 'datos',
    urlPublica,
    smtp: smtpUrl && remitente ? { url: smtpUrl, remitente } : null,
    confiarProxy: /^s[ií]$/i.test(entorno.CONFIAR_PROXY?.trim() ?? ''),
  };
}
