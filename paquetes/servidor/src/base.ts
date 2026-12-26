import { chmodSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Cifrado,
  ClaseComentario,
  EstadoPropuesta,
  Idioma,
  Motor,
  MotorConConexion,
  RolMiembro,
} from '@esquemia/nucleo';
import Database from 'better-sqlite3';
import { type Generated, Kysely, SqliteDialect } from 'kysely';
import { hayPendientes, migrar } from './migraciones.ts';

export const ARCHIVO_BASE = 'esquemia.db';
/** La base tal como estaba antes de la última actualización, por si hay que volver atrás. */
export const ANTES_DE_ACTUALIZAR = 'esquemia-antes-de-actualizar.db';

export type UsoToken = 'verificar' | 'recuperar' | 'cambiar';

export interface Tablas {
  ajuste: { clave: string; valor: string };
  migracion: { version: number; nombre: string; fecha_aplicacion: string };
  usuario: {
    id: Generated<number>;
    nombre: string;
    correo: string;
    /** `null` en las cuentas que solo entran con el directorio. */
    hash_contrasena: string | null;
    correo_verificado: Generated<number>;
    es_administrador: Generated<number>;
    ldap_id: Generated<string | null>;
    ldap_administra: Generated<number>;
    conecta_bases: Generated<number>;
    ldap_conecta: Generated<number>;
    fecha_creacion: string;
  };
  sesion: {
    id: Generated<number>;
    usuario_id: number;
    hash_token: string;
    fecha_expiracion: string;
  };
  token_correo: {
    id: Generated<number>;
    usuario_id: number;
    uso: UsoToken;
    correo_nuevo: string | null;
    hash_token: string;
    fecha_expiracion: string;
  };
  clave_mcp: {
    id: Generated<number>;
    usuario_id: number;
    nombre: string;
    hash_token: string;
    /** Con 0 solo lee. */
    propone: number;
    idioma: Idioma;
    fecha_creacion: string;
    fecha_expiracion: string;
    ultimo_uso: string | null;
  };
  clave_mcp_proyecto: { clave_id: number; proyecto_id: number };
  proyecto: {
    id: Generated<number>;
    usuario_id: number;
    nombre: string;
    descripcion: string | null;
    /** Con 0, ninguna clave de MCP llega a él. */
    mcp: Generated<number>;
    fecha_creacion: string;
    fecha_modificacion: string;
  };
  miembro: {
    proyecto_id: number;
    usuario_id: number;
    rol: RolMiembro;
    aprueba: Generated<number>;
    fecha_creacion: string;
  };
  diagrama: {
    id: Generated<number>;
    proyecto_id: number;
    nombre: string;
    motor: Motor;
    contenido: string;
    version_formato: number;
    revision: Generated<number>;
    fecha_modificacion: string;
    protegido: Generated<number>;
    /** En la copia de una propuesta, el diagrama de donde salió. */
    propuesta_de: Generated<number | null>;
  };
  version_diagrama: {
    id: Generated<number>;
    diagrama_id: number;
    nombre: string | null;
    contenido: string;
    version_formato: number;
    fecha_inicio: string;
    fecha: string;
  };
  conexion: {
    id: Generated<number>;
    /** `null` en las de antes de la 1.5.0, que eran de cada persona. */
    proyecto_id: number | null;
    /** Quien la creó. `null` si ya no tiene cuenta. */
    usuario_id: number | null;
    nombre: string;
    motor: MotorConConexion;
    servidor: string;
    puerto: number;
    base: string;
    esquema: string;
    usuario: string;
    cifrado: Cifrado;
    ca: string;
    /** Cifrada. `null` si no se guardó. */
    contrasena: string | null;
    fecha_modificacion: string;
  };
  foto_base: { diagrama_id: number; contenido: string };
  revision_base: {
    diagrama_id: number;
    /** `null` si la conexión se borró. */
    conexion_id: number | null;
    diaria: Generated<number>;
    proxima: string | null;
    foto: string | null;
    fecha: string | null;
    fallo: string | null;
    fecha_fallo: string | null;
    en_base: Generated<number>;
    pendientes: Generated<number>;
    pendientes_desde: string | null;
    /** `null` si hay que volver a contar. */
    revision_diagrama: number | null;
  };
  propuesta: {
    /** La copia donde se trabaja. */
    diagrama_id: number;
    autor_id: number | null;
    titulo: Generated<string>;
    motivo: Generated<string>;
    estado: Generated<EstadoPropuesta>;
    partida: string;
    aprobada_por: number | null;
    fecha_fin: string | null;
    elementos: Generated<string>;
    en_base: Generated<number>;
    fecha_modificacion: string;
    ensayo_por: number | null;
    ensayo_fecha: string | null;
    ensayo_bien: Generated<number>;
    /** Con qué se ensayó: si ya no es lo de ahora, hay que ensayarlo otra vez. */
    ensayo_revision: number | null;
    ensayo_revision_destino: number | null;
    ensayo_foto: string | null;
    /** El nombre de la clave de MCP con la que se hizo. `null` si la hizo una persona. */
    clave_mcp: string | null;
  };
  propuesta_revisor: { propuesta_id: number; usuario_id: number };
  propuesta_comentario: {
    id: Generated<number>;
    propuesta_id: number;
    usuario_id: number | null;
    clase: ClaseComentario;
    elemento: string | null;
    sobre: string;
    texto: string;
    fecha: string;
  };
}

export type Base = Kysely<Tablas>;

/** Abre (o crea) la base en `carpetaDatos` y la deja migrada. */
export function abrirBase(carpetaDatos: string): Base {
  mkdirSync(carpetaDatos, { recursive: true });
  const sqlite = new Database(join(carpetaDatos, ARCHIVO_BASE));
  sqlite.pragma('journal_mode = WAL');
  // Al editar en vivo se guarda varias veces por segundo. Con WAL, esperar al disco en cada una no
  // evita dañar la base: solo que un corte de luz pierda los últimos segundos.
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  if (hayPendientes(sqlite)) guardarCopia(sqlite, join(carpetaDatos, ANTES_DE_ACTUALIZAR));
  migrar(sqlite);
  return new Kysely<Tablas>({ dialect: new SqliteDialect({ database: sqlite }) });
}

function guardarCopia(db: Database.Database, destino: string) {
  // Con otro nombre hasta que esté completa, para no perder la que había si esta se corta.
  const parcial = `${destino}.parcial`;
  rmSync(parcial, { force: true });
  db.prepare('VACUUM INTO ?').run(parcial);
  chmodSync(parcial, 0o600);
  renameSync(parcial, destino);
}

/** Quita las sesiones, los enlaces y las claves que ya no sirven. */
export async function borrarVencidos(base: Base) {
  const ahora = new Date().toISOString();
  await base.deleteFrom('sesion').where('fecha_expiracion', '<=', ahora).execute();
  await base.deleteFrom('token_correo').where('fecha_expiracion', '<=', ahora).execute();
  await base.deleteFrom('clave_mcp').where('fecha_expiracion', '<=', ahora).execute();
}
