#!/usr/bin/env node

import { createReadStream, createWriteStream, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { idiomaActual, tr } from '@esquemia/nucleo';
import { InvalidCredentialsError, NoSuchObjectError } from 'ldapts';
import { abrirBase, type Base } from './base.ts';
import { leerConfig } from './config.ts';
import { ANTERIOR, copiar, ErrorComando, restaurar } from './copias.ts';
import { crearDirectorio } from './directorio.ts';
import { idiomaDelProceso } from './idioma.ts';
import { Llavero } from './llavero.ts';
import { DIA } from './seguridad.ts';
import { motivoDirectorio, Servicios } from './servicios.ts';
import { emitirToken } from './tokens.ts';

/** Cada comando se puede escribir en español o en inglés. En inglés no contesta en español. */
const EN_INGLES = new Map([
  ['backup', 'copiar'],
  ['restore', 'restaurar'],
  ['link', 'enlace'],
  ['directory', 'directorio'],
]);

const [escrito = '', argumento] = process.argv.slice(2);
const comando = EN_INGLES.get(escrito) ?? escrito;
idiomaDelProceso(process.env.IDIOMA);
if (EN_INGLES.has(escrito) && idiomaActual() === 'es') idiomaDelProceso('en');

const ayuda = () => `${tr('Uso: esquemia <comando>')}

  ${tr('copiar > copia.db       Guarda una copia de todos los datos. No hace falta detener Esquemia.')}
  ${tr('restaurar < copia.db    Cambia todos los datos por los de la copia. Requiere detener Esquemia.')}
  ${tr('enlace <correo>         Crea un enlace para que esa cuenta elija otra contraseña.')}
  ${tr('directorio <usuario>    Prueba la conexión con el directorio buscando a esa persona.')}
${idiomaActual() === 'es' ? '\nIn English: esquemia backup, restore, link, directory\n' : ''}`;

const { carpetaDatos, urlPublica, ldap } = leerConfig(process.env);

/** Lo que se configuró en Administración. */
async function guardados(base: Base) {
  const servicios = new Servicios({ base, llavero: new Llavero(carpetaDatos), urlPublica });
  await servicios.cargar();
  return servicios;
}

async function comandoCopiar() {
  if (process.stdout.isTTY) {
    throw new ErrorComando(tr('Falta indicar dónde guardarla: esquemia copiar > copia.db'));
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
    throw new ErrorComando(tr('Falta indicar la copia: esquemia restaurar < copia.db'));
  }
  mkdirSync(carpetaDatos, { recursive: true });
  const copia = join(carpetaDatos, 'esquemia-restaurando.db');
  try {
    await pipeline(process.stdin, createWriteStream(copia, { mode: 0o600 }));
    const { habiaDatos } = restaurar(carpetaDatos, copia);
    console.log(tr('Copia restaurada.'));
    if (habiaDatos)
      console.log(tr('Los datos que había quedaron en {archivo}.', { archivo: ANTERIOR }));
  } finally {
    for (const parte of ['', '-wal', '-shm', '-journal']) rmSync(copia + parte, { force: true });
  }
}

async function comandoEnlace(correo: string | undefined) {
  if (!correo) throw new ErrorComando(tr('Falta el correo: esquemia enlace ana@ejemplo.com'));
  const base = abrirBase(carpetaDatos);
  try {
    const cuenta = await base
      .selectFrom('usuario')
      .select('id')
      .where('correo', '=', correo.trim())
      .executeTakeFirst();
    if (!cuenta) throw new ErrorComando(tr('No hay ninguna cuenta con ese correo.'));
    const token = await emitirToken(base, cuenta.id, 'recuperar', DIA);
    const { direccion } = await guardados(base);
    console.log(
      direccion
        ? tr('Abre este enlace. Sirve una vez y vence en 24 horas:')
        : tr(
            'Agrega esto a la dirección de tu Esquemia y ábrela. Sirve una vez y vence en 24 horas:',
          ),
    );
    console.log(`${direccion ?? ''}/restablecer#token=${token}`);
  } finally {
    await base.destroy();
  }
}

function motivo(error: Error & { code?: unknown }): string {
  if (error instanceof InvalidCredentialsError) return tr('Revisa LDAP_USUARIO y LDAP_CLAVE.');
  if (error instanceof NoSuchObjectError) return tr('LDAP_BASE no existe.');
  if (error.code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
    return tr('LDAP_URL debe usar el nombre del certificado: {mensaje}', {
      mensaje: error.message,
    });
  }
  if (/certificate/i.test(error.message)) {
    return tr(
      'Su certificado no es de confianza: agrega el de tu autoridad en LDAP_CA ({mensaje}).',
      { mensaje: error.message },
    );
  }
  return error.message;
}

async function comandoDirectorio(nombre: string | undefined) {
  if (!nombre) throw new ErrorComando(tr('Falta la persona: esquemia directorio ana'));
  let directorio = ldap && crearDirectorio(ldap);
  if (!directorio) {
    const base = abrirBase(carpetaDatos);
    directorio = (await guardados(base)).directorio;
    await base.destroy();
  }
  if (!directorio) {
    throw new ErrorComando(tr('Falta configurar el directorio, en Administración o con LDAP_URL.'));
  }
  const persona = await directorio.buscar(nombre.trim()).catch((error: Error) => {
    throw new ErrorComando(
      tr('No se pudo consultar el directorio. {motivo}', {
        // En `.env` cada dato tiene su nombre.
        motivo: ldap ? motivo(error) : motivoDirectorio(error).mensaje,
      }),
    );
  });
  if (!persona) {
    throw new ErrorComando(
      tr(
        'El directorio responde, pero no hay una sola persona activa con ese nombre. Revisa LDAP_BASE y LDAP_FILTRO.',
      ),
    );
  }
  console.log(tr('Nombre:     {nombre}', { nombre: persona.nombre }));
  console.log(
    tr('Correo:     {resto}', {
      resto: persona.correo ?? tr('no tiene, y sin él no puede entrar'),
    }),
  );
  console.log(
    tr('Administra: {resto}', { resto: persona.administra ? tr('sí, por su grupo') : tr('no') }),
  );
  console.log(
    tr('Conecta:    {resto}', { resto: persona.conecta ? tr('sí, por su grupo') : tr('no') }),
  );
  console.log(`DN:         ${persona.dn}`);
}

try {
  if (comando === 'copiar') await comandoCopiar();
  else if (comando === 'restaurar') await comandoRestaurar();
  else if (comando === 'enlace') await comandoEnlace(argumento);
  else if (comando === 'directorio') await comandoDirectorio(argumento);
  else {
    process.stderr.write(ayuda());
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof ErrorComando ? error.message : error);
  process.exitCode = 1;
}
