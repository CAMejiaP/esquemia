#!/usr/bin/env node
import { createReadStream, createWriteStream, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { InvalidCredentialsError, NoSuchObjectError } from 'ldapts';
import { abrirBase } from './base.ts';
import { leerConfig } from './config.ts';
import { ANTERIOR, copiar, ErrorComando, restaurar } from './copias.ts';
import { crearDirectorio } from './directorio.ts';
import { DIA } from './seguridad.ts';
import { emitirToken } from './tokens.ts';

const AYUDA = `Uso: esquemia <comando>

  copiar > copia.db       Guarda una copia de todos los datos. No hace falta detener Esquemia.
  restaurar < copia.db    Cambia todos los datos por los de la copia. Requiere detener Esquemia.
  enlace <correo>         Crea un enlace para que esa cuenta elija otra contraseña.
  directorio <usuario>    Prueba la conexión con el directorio buscando a esa persona.
`;

const { carpetaDatos, urlPublica, ldap } = leerConfig(process.env);

async function comandoCopiar() {
  if (process.stdout.isTTY) {
    throw new ErrorComando('Falta indicar dónde guardarla: esquemia copiar > copia.db');
  }
  const { archivo, borrar } = copiar(carpetaDatos);
  try {
    await pipeline(createReadStream(archivo), process.stdout);
  } finally {
    borrar();
  }
}

async function comandoRestaurar() {
  if (process.stdin.isTTY) {
    throw new ErrorComando('Falta indicar la copia: esquemia restaurar < copia.db');
  }
  mkdirSync(carpetaDatos, { recursive: true });
  const copia = join(carpetaDatos, 'esquemia-restaurando.db');
  try {
    await pipeline(process.stdin, createWriteStream(copia, { mode: 0o600 }));
    const { habiaDatos } = restaurar(carpetaDatos, copia);
    console.log('Copia restaurada.');
    if (habiaDatos) console.log(`Los datos que había quedaron en ${ANTERIOR}.`);
  } finally {
    for (const parte of ['', '-wal', '-shm', '-journal']) rmSync(copia + parte, { force: true });
  }
}

async function comandoEnlace(correo: string | undefined) {
  if (!correo) throw new ErrorComando('Falta el correo: esquemia enlace ana@ejemplo.com');
  const base = abrirBase(carpetaDatos);
  try {
    const cuenta = await base
      .selectFrom('usuario')
      .select('id')
      .where('correo', '=', correo.trim())
      .executeTakeFirst();
    if (!cuenta) throw new ErrorComando('No hay ninguna cuenta con ese correo.');
    const token = await emitirToken(base, cuenta.id, 'recuperar', DIA);
    console.log(
      urlPublica
        ? 'Abre este enlace. Sirve una vez y vence en 24 horas:'
        : 'Agrega esto a la dirección de tu Esquemia y ábrela. Sirve una vez y vence en 24 horas:',
    );
    console.log(`${urlPublica ?? ''}/restablecer#token=${token}`);
  } finally {
    await base.destroy();
  }
}

function motivo(error: Error & { code?: unknown }): string {
  if (error instanceof InvalidCredentialsError) return 'Revisa LDAP_USUARIO y LDAP_CLAVE.';
  if (error instanceof NoSuchObjectError) return 'LDAP_BASE no existe.';
  if (error.code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
    return `LDAP_URL debe usar el nombre del certificado: ${error.message}`;
  }
  if (/certificate/i.test(error.message)) {
    return `Su certificado no es de confianza: agrega el de tu autoridad en LDAP_CA (${error.message}).`;
  }
  return error.message;
}

async function comandoDirectorio(nombre: string | undefined) {
  if (!ldap) throw new ErrorComando('Falta configurar LDAP_URL.');
  if (!nombre) throw new ErrorComando('Falta la persona: esquemia directorio ana');
  const persona = await crearDirectorio(ldap)
    .buscar(nombre.trim())
    .catch((error: Error) => {
      throw new ErrorComando(`No se pudo consultar el directorio. ${motivo(error)}`);
    });
  if (!persona) {
    throw new ErrorComando(
      'El directorio responde, pero no hay una sola persona activa con ese nombre. Revisa LDAP_BASE y LDAP_FILTRO.',
    );
  }
  console.log(`Nombre:     ${persona.nombre}`);
  console.log(`Correo:     ${persona.correo ?? 'no tiene, y sin él no puede entrar'}`);
  console.log(`Administra: ${persona.administra ? 'sí, por su grupo' : 'no'}`);
  console.log(`DN:         ${persona.dn}`);
}

const [comando, argumento] = process.argv.slice(2);
try {
  if (comando === 'copiar') await comandoCopiar();
  else if (comando === 'restaurar') await comandoRestaurar();
  else if (comando === 'enlace') await comandoEnlace(argumento);
  else if (comando === 'directorio') await comandoDirectorio(argumento);
  else {
    process.stderr.write(AYUDA);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof ErrorComando ? error.message : error);
  process.exitCode = 1;
}
