import { tr } from '@esquemia/nucleo';
import { DemasiadoGrande, type Destino, ErrorBase, MAXIMO_TABLAS } from './comun.ts';

interface Falla {
  code?: unknown;
  errno?: unknown;
  number?: unknown;
  errorNum?: unknown;
  message?: string;
  cause?: unknown;
  originalError?: unknown;
}

/** El error y los que lo causaron: cada driver envuelve los suyos a su manera. */
function cadena(error: unknown): Falla[] {
  const lista: Falla[] = [];
  let actual = error as Falla | undefined;
  while (actual && typeof actual === 'object' && !lista.includes(actual) && lista.length < 5) {
    lista.push(actual);
    actual = (actual.originalError ?? actual.cause) as Falla | undefined;
  }
  return lista;
}

const CREDENCIALES =
  /^(ER_ACCESS_DENIED_ERROR|1045|28P01|28000|18456|ELOGIN|1017|ORA-0*1017|18|AuthenticationFailed)$/;
const SIN_BASE = /^(ER_BAD_DB_ERROR|1049|3D000|4060|12514|NJS-518|ORA-12514)$/;
const SIN_PERMISO =
  /^(ER_DBACCESS_DENIED_ERROR|ER_TABLEACCESS_DENIED_ERROR|ER_SPECIFIC_ACCESS_DENIED_ERROR|1044|1142|42501|229|916|1031|1045|942|13|Unauthorized)$/;
const NO_RESPONDE =
  /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ETIMEOUT|ECONNRESET|ESOCKET|EPIPE|PROTOCOL_CONNECTION_LOST|NJS-5(0[3-9]|10)|timed? ?out|timeout|server selection|connection (terminated|closed|lost)/i;
const CERTIFICADO =
  /certificate|self[- ]signed|CERT_|UNABLE_TO_|altname|DEPTH_ZERO|NJS-(505|532)|DN match/i;
const SIN_TLS =
  /does not support (SSL|secure|TLS)|HANDSHAKE_NO_SSL_SUPPORT|wrong version number|packet length too long|before secure TLS|server does not support encrypt/i;
const PIDE_TLS =
  /no encryption|requires? (secure transport|encryption|SSL)|SECURE_TRANSPORT|insecure transport|encryption is required|publicKey/i;

/** Lo que falló, dicho para quien configuró la conexión y sin nada secreto. */
export function motivo(error: unknown, d: Destino): string {
  if (error instanceof ErrorBase) return error.message;
  if (error instanceof DemasiadoGrande) {
    return tr('La base es demasiado grande: se leen hasta {maximo} tablas.', {
      maximo: MAXIMO_TABLAS,
    });
  }
  const fallas = cadena(error);
  const codigos = fallas.flatMap((f) =>
    [f.code, f.errno, f.number, f.errorNum, (f as { codeName?: string }).codeName]
      .filter((x) => x !== undefined && x !== null && x !== 0)
      .map(String),
  );
  const textos = fallas.map((f) => f.message ?? '').join(' ');
  const todo = `${codigos.join(' ')} ${textos}`;
  const donde = { servidor: d.servidor, puerto: d.puerto };
  if (SIN_TLS.test(todo)) {
    return tr('Ese servidor no acepta conexiones cifradas. Actívalas en él, o elige «Sin cifrar».');
  }
  if (PIDE_TLS.test(todo)) {
    return tr('Ese servidor solo acepta conexiones cifradas. Elige una opción con cifrado.');
  }
  if (CERTIFICADO.test(todo)) {
    return tr(
      'El certificado del servidor no es de confianza. Agrega el de quien lo firmó, o elige cifrar sin comprobarlo.',
    );
  }
  if (codigos.some((c) => SIN_BASE.test(c))) {
    return tr('Ese servidor no tiene la base {base}.', { base: d.base });
  }
  // El 1045 de Oracle es una cuenta que no puede abrir sesión.
  if (codigos.some((c) => CREDENCIALES.test(c) && !(d.motor === 'oracle' && c === '1045'))) {
    // SQL Server contesta lo mismo si la base no existe.
    if (d.motor === 'sqlserver') {
      return tr('El usuario, la contraseña o el nombre de la base no son correctos.');
    }
    return tr('El usuario o la contraseña no son correctos.');
  }
  if (codigos.some((c) => SIN_PERMISO.test(c))) {
    return tr('La cuenta no tiene permiso para ver la estructura de esa base.');
  }
  if (NO_RESPONDE.test(todo)) {
    return tr(
      '{servidor}:{puerto} no responde. Revisa que sea ese y que acepte conexiones desde el servidor de Esquemia.',
      donde,
    );
  }
  const limpio = (d.contrasena ? textos.replaceAll(d.contrasena, '•••') : textos).trim();
  return tr('La base contestó con un error: {mensaje}', { mensaje: limpio.slice(0, 300) });
}
