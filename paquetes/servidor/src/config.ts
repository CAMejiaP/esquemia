import { tr } from '@esquemia/nucleo';
import { FilterParser } from 'ldapts';
import type { ConfigSmtp } from './correo.ts';
import type { ConfigLdap } from './directorio.ts';
import { leerEntrada } from './permitidos.ts';
import type { DestinoPrueba, MotorDePrueba } from './pruebas/comun.ts';
import type { ConfigPruebas } from './pruebas/laboratorio.ts';

export interface Config {
  puerto: number;
  carpetaDatos: string;
  /** Dirección con la que se entra a Esquemia, sin barra final. Va en los enlaces de los correos. */
  urlPublica: string | null;
  smtp: ConfigSmtp | null;
  ldap: ConfigLdap | null;
  /** Detrás de un proxy inverso, la IP real llega en `X-Forwarded-For`. */
  confiarProxy: boolean;
  /** Los únicos a los que se puede conectar para leer una base. Vacía, no limita. */
  servidoresPermitidos: string[];
  /** Los motores que se encendieron solo para probar. */
  pruebas: ConfigPruebas;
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
    grupoConexiones: leer('LDAP_GRUPO_CONEXIONES'),
    filtro,
    ca,
    sinCifrar: esSi(entorno.LDAP_SIN_CIFRAR),
  };
}

function leerServidores(texto: string | undefined): string[] {
  const servidores = (texto ?? '').split(/[\s,]+/).filter(Boolean);
  // Con una entrada mal escrita, la lista permitiría menos de lo que parece.
  const mala = servidores.find((s) => !leerEntrada(s));
  if (mala) {
    throw new Error(
      tr(
        'SERVIDORES_PERMITIDOS: «{servidor}» no es un servidor, como db.ejemplo.com o 10.0.0.0/24.',
        { servidor: mala },
      ),
    );
  }
  return servidores;
}

/** Los contenedores de `compose.yaml`, que solo se ven desde el de Esquemia. */
const DE_PRUEBA: Record<MotorDePrueba, (clave: string) => Omit<DestinoPrueba, 'servidor'>> = {
  mysql: (contrasena) => ({ puerto: 3306, usuario: 'root', contrasena }),
  mariadb: (contrasena) => ({ puerto: 3306, usuario: 'root', contrasena }),
  // SQL Server exige mayúsculas, minúsculas, números y signos: compose.yaml le pone lo mismo.
  sqlserver: (clave) => ({ puerto: 1433, usuario: 'sa', contrasena: `Aa1-${clave}` }),
  oracle: (contrasena) => ({ puerto: 1521, usuario: 'system', contrasena, base: 'FREEPDB1' }),
  mongodb: (contrasena) => ({ puerto: 27017, usuario: 'root', contrasena }),
};

function leerPruebas(entorno: NodeJS.ProcessEnv): ConfigPruebas {
  // Es la misma lista que enciende los contenedores, que puede tener otras cosas.
  const pedidos = (entorno.MOTORES_DE_PRUEBA ?? '').split(/[\s,]+/);
  const motores = (Object.keys(DE_PRUEBA) as MotorDePrueba[]).filter((m) => pedidos.includes(m));
  const clave = entorno.CLAVE_DE_PRUEBAS ?? '';
  if (motores.length && !/^[\w-]{12,64}$/.test(clave)) {
    throw new Error(
      tr(
        'Para probar en otros motores hace falta CLAVE_DE_PRUEBAS, con 12 letras o números o más. Una buena sale de: openssl rand -hex 24',
      ),
    );
  }
  return Object.fromEntries(
    motores.map((m) => [m, { servidor: `pruebas-${m}`, ...DE_PRUEBA[m](clave) }]),
  );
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
    servidoresPermitidos: leerServidores(entorno.SERVIDORES_PERMITIDOS),
    pruebas: leerPruebas(entorno),
  };
}
