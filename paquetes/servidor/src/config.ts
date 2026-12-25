import { tr } from '@esquemia/nucleo';
import { FilterParser } from 'ldapts';
import type { ConfigLdap } from './directorio.ts';

export interface Config {
  puerto: number;
  carpetaDatos: string;
  /** Dirección con la que se entra a Esquemia, sin barra final. Va en los enlaces de los correos. */
  urlPublica: string | null;
  smtp: { url: string; remitente: string } | null;
  ldap: ConfigLdap | null;
  /** Detrás de un proxy inverso, la IP real llega en `X-Forwarded-For`. */
  confiarProxy: boolean;
}

const esSi = (valor: string | undefined) => /^(s[ií]|yes)$/i.test(valor?.trim() ?? '');

function leerLdap(entorno: NodeJS.ProcessEnv): ConfigLdap | null {
  const leer = (nombre: string) => entorno[nombre]?.trim() || null;
  const url = leer('LDAP_URL');
  if (!url) return null;
  if (!/^ldaps?:$/.test(URL.canParse(url) ? new URL(url).protocol : '')) {
    throw new Error(tr('LDAP_URL debe ser una dirección como ldaps://dc.ejemplo.com.'));
  }
  const base = leer('LDAP_BASE');
  const usuario = leer('LDAP_USUARIO');
  const clave = entorno.LDAP_CLAVE || null;
  if (!base || !usuario || !clave) {
    throw new Error(tr('Con LDAP_URL también hacen falta LDAP_BASE, LDAP_USUARIO y LDAP_CLAVE.'));
  }
  const tipo = (leer('LDAP_TIPO') ?? 'ad').toLowerCase();
  if (tipo !== 'ad' && tipo !== 'openldap')
    throw new Error(tr('LDAP_TIPO debe ser ad u openldap.'));
  const filtro = leer('LDAP_FILTRO');
  if (filtro) {
    try {
      FilterParser.parseString(filtro);
    } catch {
      throw new Error(
        tr('LDAP_FILTRO no es un filtro válido, como (memberOf=CN=Equipo,DC=ejemplo,DC=com).'),
      );
    }
  }
  const ca = leer('LDAP_CA');
  if (ca && !ca.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error(tr('LDAP_CA debe ser el contenido del certificado en formato PEM.'));
  }
  return {
    url,
    tipo,
    base,
    usuario,
    clave,
    grupoAdmin: leer('LDAP_GRUPO_ADMIN'),
    filtro,
    ca,
    sinCifrar: esSi(entorno.LDAP_SIN_CIFRAR),
  };
}

export function leerConfig(entorno: NodeJS.ProcessEnv): Config {
  const url = entorno.URL_PUBLICA?.trim();
  if (url && !/^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : '')) {
    throw new Error(tr('URL_PUBLICA debe ser una dirección como https://esquemia.ejemplo.com.'));
  }
  const urlPublica = url ? new URL(url).origin : null;
  const smtpUrl = entorno.SMTP_URL || null;
  const remitente = entorno.CORREO_REMITENTE || null;

  if (smtpUrl && !(urlPublica && remitente)) {
    throw new Error(tr('Con SMTP_URL también hacen falta URL_PUBLICA y CORREO_REMITENTE.'));
  }
  return {
    puerto: Number(entorno.PUERTO || 3000),
    carpetaDatos: entorno.CARPETA_DATOS || 'datos',
    urlPublica,
    smtp: smtpUrl && remitente ? { url: smtpUrl, remitente } : null,
    ldap: leerLdap(entorno),
    confiarProxy: esSi(entorno.CONFIAR_PROXY),
  };
}
