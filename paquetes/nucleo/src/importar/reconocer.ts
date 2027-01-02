import { type ArchivoEsquemia, leerArchivo } from '../archivo-esquemia.ts';
import { leerArchivoSqlite } from '../archivo-sqlite.ts';
import type { FotoBase } from '../cambios/foto.ts';
import { fotoDe } from '../cambios/leer.ts';
import type { Lectura } from '../conexion.ts';
import { type ContenidoDiagrama, contenidoDiagrama, diagramaVacio } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { leerScriptMongo } from './mongo.ts';

/** Lo que alguien trae para hacer un diagrama: un script, o un archivo ya leído. */
export type Traido =
  | { clase: 'script'; texto: string }
  | { clase: 'sqlite'; lectura: Lectura; conPendientes: boolean }
  | { clase: 'esquemia'; archivo: ArchivoEsquemia };

/** Con esto alcanza: una copia dice de qué motor es en las primeras líneas. */
const MUESTRA = 2_000_000;

/** Los que admite una tabla del diagrama. */
const MAXIMO_INDICES = 64;

/** Lo que dice de sí misma una copia en sus primeros comentarios. */
const ENCABEZADOS: [Motor, RegExp][] = [
  ['mariadb', /^(?:\/\*M!\d+|--\s*MariaDB dump|-- Server version\s.*MariaDB)/im],
  ['mysql', /^--\s*MySQL dump/im],
  ['postgresql', /^--\s*PostgreSQL database dump/im],
];

/** Lo que solo escribe un motor. Cada pista distinta que aparece suma su peso. */
const PISTAS: [Motor, number, RegExp][] = [
  ['mongodb', 9, /\bdb\s*\.\s*(?:createCollection|createView|getCollection|getSiblingDB)\s*\(/],
  ['mongodb', 9, /\bdb\s*\.\s*[\w$]+\s*\.\s*createIndex(?:es)?\s*\(/],
  ['mariadb', 6, /`\s+(?:UUID|INET4|INET6)\b|\bWITH SYSTEM VERSIONING\b|\buca1400_/i],
  ['mysql', 4, /\bENGINE\s*=\s*\w+|\bAUTO_INCREMENT\b/i],
  ['mysql', 6, /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`|^\s*DELIMITER\s+\S+/im],
  [
    'mysql',
    3,
    /\b(?:TINY|SMALL|MEDIUM|BIG)?INT(?:\(\d+\))?\s+UNSIGNED\b|(?<!\bAS\s)\bENUM\s*\(\s*'/i,
  ],
  ['postgresql', 5, /\b(?:BIG|SMALL)?SERIAL\b|\bTIMESTAMPTZ\b|\bJSONB\b|\bBYTEA\b/i],
  ['postgresql', 5, /\bLANGUAGE\s+'?plpgsql\b|\bAS\s+\$\w*\$|\bCREATE\s+EXTENSION\b/i],
  [
    'postgresql',
    4,
    /'::\w|\bnextval\s*\(|\bCREATE\s+TYPE\s+(?:"[^"\n]*"|[^\s"])+\s+AS\s+(?:ENUM\s*)?\(/i,
  ],
  ['postgresql', 4, /\bcharacter varying\b|\btimestamp(?:\(\d\))? with(?:out)? time zone\b/i],
  ['postgresql', 5, /^\\(?:c|connect|restrict|set)\b/m],
  ['sqlserver', 6, /\bIDENTITY\s*\(\s*\d+\s*,\s*\d+\s*\)|\bUNIQUEIDENTIFIER\b|\bDATETIME2\b/i],
  ['sqlserver', 5, /\[dbo\]|\bdbo\.|\bNVARCHAR\s*\(\s*MAX\s*\)/i],
  ['sqlserver', 3, /\bCREATE\s+TABLE\s+\[|\]\s*\[\w+\]/i],
  ['sqlserver', 4, /^\s*GO\s*$/im],
  ['sqlserver', 2, /\bNVARCHAR\s*\(/i],
  ['oracle', 6, /\bVARCHAR2\s*\(|\bNUMBER\s*\(\s*(?:\d+|\*)|\bSYSTIMESTAMP\b/i],
  ['oracle', 4, /\bSYSDATE\b|\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:NON)?EDITIONABLE\b|\bNUMBER\b/i],
  ['oracle', 5, /(?<!\w):(?:NEW|OLD)\s*\.|\bFROM\s+DUAL\b|\w\.NEXTVAL\b/i],
  ['sqlite', 9, /\bAUTOINCREMENT\b|\bWITHOUT\s+ROWID\b|^\s*PRAGMA\s+\w+/im],
  ['sqlite', 6, /\bsqlite_(?:sequence|master|stat1)\b|\)\s*STRICT\s*;|\]\s+INTEGER\b/i],
  ['sqlite', 4, /\b(?:datetime|strftime)\s*\(\s*'/i],
];

/** Sin comentarios ni lo que hay entre comillas: los datos pueden decir cualquier cosa. */
const soloCodigo = (script: string) =>
  script.replace(/\/\*(?!!)[\s\S]*?(?:\*\/|$)|--[^\n]*|'[^'\n]*'/g, (x) =>
    x[0] === "'" ? "''" : ' ',
  );

/** De qué motor parece un script. Nulo si podría ser de varios: entonces lo dice la persona. */
export function adivinarMotor(script: string): Motor | null {
  const encabezado = script.slice(0, 5000);
  const [dicho] = ENCABEZADOS.find(([, pista]) => pista.test(encabezado)) ?? [];
  if (dicho) return dicho;
  const muestra = soloCodigo(script.slice(0, MUESTRA));
  const puntos = new Map<Motor, number>();
  for (const [motor, peso, pista] of PISTAS) {
    if (pista.test(muestra)) puntos.set(motor, (puntos.get(motor) ?? 0) + peso);
  }
  // Lo de MySQL también lo escribe MariaDB: si hay algo que solo es suyo, gana.
  const deMysql = puntos.get('mysql') ?? 0;
  if (puntos.has('mariadb')) puntos.set('mariadb', (puntos.get('mariadb') ?? 0) + deMysql);
  const [primero, segundo] = [...puntos].sort((a, b) => b[1] - a[1]);
  return primero && primero[1] > (segundo?.[1] ?? 0) ? primero[0] : null;
}

const FIRMA_SQLITE = 'SQLite format 3\0';

/** Reconoce un archivo por lo que lleva dentro, no por cómo se llama. */
export async function reconocerArchivo(archivo: Blob, nombre: string): Promise<Traido> {
  const inicio = new Uint8Array(await archivo.slice(0, 16).arrayBuffer());
  if (new TextDecoder('latin1').decode(inicio) === FIRMA_SQLITE) {
    const { conPendientes, ...lectura } = await leerArchivoSqlite(archivo, nombre);
    return { clase: 'sqlite', lectura, conPendientes };
  }
  // Las copias hechas desde PowerShell quedan en UTF-16.
  const [a, b] = inicio;
  const utf16 = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : '';
  const texto = new TextDecoder(utf16 || 'utf-8').decode(await archivo.arrayBuffer());
  if (texto.slice(0, 8192).includes('\0')) {
    throw new Error(tr('Ese archivo no es un script ni un diagrama de Esquemia.'));
  }
  return reconocerTexto(texto);
}

export function reconocerTexto(texto: string): Traido {
  if (!/^\s*\{/.test(texto)) return { clase: 'script', texto };
  const archivo = leerArchivo(texto);
  if ('error' in archivo) throw new Error(archivo.error);
  return { clase: 'esquemia', archivo };
}

export interface Diagramado {
  contenido: ContenidoDiagrama;
  avisos: FotoBase['avisos'];
  /** Cómo está la base, si lo que se trajo es la que ya existe. */
  foto(contenido: ContenidoDiagrama): FotoBase;
}

/** Convierte un script o una base de SQLite en un diagrama, con todo sin acomodar. */
export function diagramar(
  motor: Motor,
  traido: Exclude<Traido, { clase: 'esquemia' }>,
  origen: string,
): Diagramado {
  const deMongo = traido.clase === 'script' && motor === 'mongodb';
  const { lectura, avisos }: { lectura: Lectura; avisos: FotoBase['avisos'] } = deMongo
    ? leerScriptMongo(traido.texto)
    : {
        lectura:
          traido.clase === 'sqlite'
            ? traido.lectura
            : { script: traido.texto, base: '', esquema: '' },
        avisos: [],
      };
  if (traido.clase === 'sqlite' && traido.conPendientes) {
    avisos.push({
      mensaje: tr(
        'Esta base guarda lo último en otro archivo, que termina en -wal. Si está ahí al lado, cierra los programas que la usan y vuelve a abrirla: puede faltar algo.',
      ),
    });
  }
  const foto = fotoDe(motor, lectura, origen, diagramaVacio(motor));
  const tablas = foto.contenido.tablas.map((t) => {
    if (t.indices.length <= MAXIMO_INDICES) return t;
    avisos.push({
      mensaje: tr('{nombre}: solo se importan {indices} índices.', {
        nombre: t.nombre,
        indices: MAXIMO_INDICES,
      }),
    });
    return { ...t, indices: t.indices.slice(0, MAXIMO_INDICES) };
  });
  const contenido = { ...foto.contenido, tablas };
  // El servidor no lo aceptaría: mejor decirlo antes de crearlo.
  if (!contenidoDiagrama.safeParse(contenido).success) {
    const mensaje = tr(
      'El script pasa de lo que admite un diagrama: 1000 tablas, 1000 campos por tabla y 5000 relaciones.',
    );
    return { contenido: diagramaVacio(motor), avisos: [{ mensaje }], foto: () => foto };
  }
  return {
    contenido,
    avisos: [...avisos, ...foto.avisos],
    foto: (contenido) => fotoDe(motor, lectura, origen, contenido),
  };
}
