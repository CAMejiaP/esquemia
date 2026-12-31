import { type Privacidad, tr } from '@esquemia/nucleo';
import { FilterParser } from 'ldapts';
import type { ConfigSmtp } from './correo.ts';
import type { ConfigLdap } from './directorio.ts';
import { leerEntrada } from './permitidos.ts';
import type { DestinoPrueba, MotorDePrueba } from './pruebas/comun.ts';
import type { ConfigPruebas } from './pruebas/laboratorio.ts';
import type { ConfigTurnstile } from './robots.ts';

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
  publica: ConfigPublica;
  /** Con él, solo se administra entrando por este puerto. */
  puertoAdministracion: number | null;
}

/** Lo que hace falta en una instalación abierta a cualquiera. De fábrica todo está apagado. */
export interface ConfigPublica {
  /** Lo que puede ocupar cada cuenta, en bytes. Sin límite si es nulo. */
  espacioPorCuenta: number | null;
  maximoCuentas: number | null;
  turnstile: ConfigTurnstile | null;
  /** Falso para que nadie pueda conectarse a una base desde aquí. */
  conexiones: boolean;
  privacidad: Omit<Privacidad, 'turnstile'> | null;
  /** La versión sin cuenta que se une a esta, con su barra final. */
  sinCuenta: string | null;
}

export const SIN_LIMITES: ConfigPublica = {
  espacioPorCuenta: null,
  maximoCuentas: null,
  turnstile: null,
  conexiones: true,
  privacidad: null,
  sinCuenta: null,
};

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

/** Un límite mal escrito no puede quedar en silencio como si no hubiera. */
function leerEntero(entorno: NodeJS.ProcessEnv, variable: string): number | null {
  const texto = entorno[variable]?.trim();
  if (!texto) return null;
  if (!/^[1-9]\d{0,8}$/.test(texto)) {
    throw new Error(tr('{variable} debe ser un número entero, como 100.', { variable }));
  }
  return Number(texto);
}

function leerSiNo(entorno: NodeJS.ProcessEnv, variable: string): boolean {
  const texto = entorno[variable]?.trim();
  if (texto && !esSi(texto) && !/^no$/i.test(texto)) {
    throw new Error(tr('{variable} debe ser si o no.', { variable }));
  }
  return esSi(texto);
}

function leerSinCuenta(entorno: NodeJS.ProcessEnv): string | null {
  const texto = entorno.VERSION_SIN_CUENTA?.trim();
  if (!texto) return null;
  const url = URL.canParse(texto) ? new URL(texto) : null;
  // Va en una cabecera que decide qué puede abrir la página: solo una dirección simple.
  if (!url || !/^https?:$/.test(url.protocol) || !/^[\w./-]+$/.test(url.pathname)) {
    throw new Error(
      tr('VERSION_SIN_CUENTA debe ser una dirección como https://esquemia.ejemplo.com/app/.'),
    );
  }
  return `${url.origin}${url.pathname.replace(/\/$/, '')}/`;
}

function leerPublica(entorno: NodeJS.ProcessEnv): ConfigPublica {
  const sitio = entorno.TURNSTILE_SITIO?.trim() || null;
  const secreta = entorno.TURNSTILE_SECRETA?.trim() || null;
  if (!sitio !== !secreta) {
    throw new Error(tr('TURNSTILE_SITIO y TURNSTILE_SECRETA van juntas.'));
  }
  const megas = leerEntero(entorno, 'MB_POR_CUENTA');
  const contacto = entorno.CONTACTO_PRIVACIDAD?.trim() || null;
  return {
    espacioPorCuenta: megas && megas * 1024 * 1024,
    maximoCuentas: leerEntero(entorno, 'MAXIMO_CUENTAS'),
    turnstile: sitio && secreta ? { sitio, secreta } : null,
    conexiones: !leerSiNo(entorno, 'SIN_CONEXIONES'),
    privacidad: contacto
      ? {
          contacto,
          diasDeCopias: leerEntero(entorno, 'DIAS_DE_COPIAS'),
          cloudflare: leerSiNo(entorno, 'PASA_POR_CLOUDFLARE'),
        }
      : null,
    sinCuenta: leerSinCuenta(entorno),
  };
}

function leerPuertoAdministracion(entorno: NodeJS.ProcessEnv, puerto: number): number | null {
  const suyo = leerEntero(entorno, 'PUERTO_ADMINISTRACION');
  if (suyo !== null && (suyo > 65535 || suyo === puerto)) {
    throw new Error(tr('PUERTO_ADMINISTRACION debe ser otro puerto, como 3001.'));
  }
  return suyo;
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
  const puerto = Number(entorno.PUERTO || 3000);
  return {
    puerto,
    carpetaDatos: entorno.CARPETA_DATOS || 'datos',
    urlPublica,
    smtp: smtpUrl && remitente ? { url: smtpUrl, remitente } : null,
    ldap: leerLdap(entorno),
    confiarProxy: esSi(entorno.CONFIAR_PROXY),
    servidoresPermitidos: leerServidores(entorno.SERVIDORES_PERMITIDOS),
    pruebas: leerPruebas(entorno),
    publica: leerPublica(entorno),
    puertoAdministracion: leerPuertoAdministracion(entorno, puerto),
  };
}
