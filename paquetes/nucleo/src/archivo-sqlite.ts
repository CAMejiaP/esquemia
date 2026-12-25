import type { Lectura, PiezaSqlite } from './conexion.ts';
import { tr } from './idioma.ts';

/**
 * Lee la estructura de un archivo de SQLite sin SQLite: solo la tabla `sqlite_schema`, que empieza en
 * la primera página. Así no importa cuánto pese, porque los datos no se tocan.
 * El formato está en https://www.sqlite.org/fileformat2.html
 */

/** De dónde salen los bytes: un `File` del navegador sirve tal cual. */
export interface ArchivoBinario {
  size: number;
  slice(desde: number, hasta: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

const FIRMA = 'SQLite format 3\0';
const CABECERA = 100;
const [INTERIOR, HOJA] = [5, 13];
const MAXIMO_PAGINAS = 100_000;
const MAXIMO_PIEZAS = 100_000;
const MAXIMO_TEXTO = 50 * 1024 * 1024;

const danado = () => new Error(tr('Ese archivo está dañado, o no es una base de SQLite.'));

export async function leerArchivoSqlite(archivo: ArchivoBinario, nombre: string) {
  try {
    return await leerEstructura(archivo, nombre);
  } catch (e) {
    // Un número imposible hace leer fuera de la página.
    throw e instanceof RangeError ? danado() : e;
  }
}

async function leerEstructura(
  archivo: ArchivoBinario,
  nombre: string,
): Promise<Lectura & { conPendientes: boolean }> {
  const leer = async (desde: number, largo: number) => {
    if (desde < 0 || desde + largo > archivo.size) throw danado();
    return new DataView(await archivo.slice(desde, desde + largo).arrayBuffer());
  };
  if (archivo.size === 0) return { piezas: [], base: nombre, esquema: '', conPendientes: false };
  if (archivo.size < CABECERA) throw danado();
  const cabecera = await leer(0, CABECERA);
  if (new TextDecoder('latin1').decode(new Uint8Array(cabecera.buffer, 0, 16)) !== FIRMA) {
    throw new Error(tr('Ese archivo no es una base de SQLite, o está cifrado.'));
  }
  const escrito = cabecera.getUint16(16);
  const pagina = escrito === 1 ? 65_536 : escrito;
  const util = pagina - cabecera.getUint8(20);
  if (pagina < 512 || pagina & (pagina - 1) || util < 480) throw danado();
  const texto = new TextDecoder(
    { 2: 'utf-16le', 3: 'utf-16be' }[cabecera.getUint32(56)] ?? 'utf-8',
  );

  const vistas = new Set<number>();
  const abrir = (n: number) => {
    if (n < 1 || vistas.has(n) || vistas.size >= MAXIMO_PAGINAS) throw danado();
    vistas.add(n);
    return leer((n - 1) * pagina, pagina);
  };

  let leido = 0;
  /** El contenido de una fila. Lo que no cabe en su página sigue en otras. */
  const contenidoDe = async (vista: DataView, inicio: number, largo: number) => {
    leido += largo;
    if (leido > MAXIMO_TEXTO) throw danado();
    const minimo = Math.trunc(((util - 12) * 32) / 255) - 23;
    const resto = minimo + ((largo - minimo) % (util - 4));
    const propio = largo <= util - 35 ? largo : resto <= util - 35 ? resto : minimo;
    const datos = new Uint8Array(largo);
    datos.set(new Uint8Array(vista.buffer, inicio, propio));
    let sigue = propio < largo ? vista.getUint32(inicio + propio) : 0;
    for (let van = propio; van < largo; ) {
      const otra = await abrir(sigue);
      const cuanto = Math.min(util - 4, largo - van);
      datos.set(new Uint8Array(otra.buffer, 4, cuanto), van);
      van += cuanto;
      sigue = otra.getUint32(0);
    }
    return new DataView(datos.buffer);
  };

  const piezas: PiezaSqlite[] = [];
  const pendientes = [1];
  for (let n = pendientes.pop(); n !== undefined; n = pendientes.pop()) {
    const vista = await abrir(n);
    const inicio = n === 1 ? CABECERA : 0;
    const clase = vista.getUint8(inicio);
    if (clase !== INTERIOR && clase !== HOJA) throw danado();
    const celdas = vista.getUint16(inicio + 3);
    const punteros = inicio + (clase === INTERIOR ? 12 : 8);
    const hijas: number[] = [];
    for (let i = 0; i < celdas; i++) {
      const celda = vista.getUint16(punteros + i * 2);
      if (clase === INTERIOR) {
        hijas.push(vista.getUint32(celda));
        continue;
      }
      const [largo, trasLargo] = variable(vista, celda);
      const [, trasFila] = variable(vista, trasLargo);
      if (piezas.length >= MAXIMO_PIEZAS) throw danado();
      piezas.push(filaDe(await contenidoDe(vista, trasFila, largo), texto));
    }
    if (clase === INTERIOR) hijas.push(vista.getUint32(inicio + 8));
    pendientes.push(...hijas.reverse());
  }
  return {
    piezas,
    base: nombre,
    esquema: '',
    // En modo WAL, lo último que se guardó puede estar todavía en otro archivo.
    conPendientes: cabecera.getUint8(19) === 2,
  };
}

/** Un entero de largo variable, y dónde termina. */
function variable(vista: DataView, desde: number): [valor: number, hasta: number] {
  let valor = 0;
  for (let i = 0; i < 8; i++) {
    const byte = vista.getUint8(desde + i);
    valor = valor * 128 + (byte & 127);
    if (byte < 128) return [valor, desde + i + 1];
  }
  return [valor * 256 + vista.getUint8(desde + 8), desde + 9];
}

const LARGOS = [0, 1, 2, 3, 4, 6, 8, 8, 0, 0];

/** Las columnas de `sqlite_schema`: type, name, tbl_name, rootpage y sql. */
function filaDe(vista: DataView, texto: TextDecoder): PiezaSqlite {
  const [cabecera, inicio] = variable(vista, 0);
  const columnas: (string | null)[] = [];
  let [aqui, dato] = [inicio, cabecera];
  while (aqui < cabecera) {
    const [tipo, sigue] = variable(vista, aqui);
    aqui = sigue;
    const largo = tipo < 12 ? (LARGOS[tipo] ?? 0) : Math.trunc((tipo - 12) / 2);
    const esTexto = tipo >= 13 && tipo % 2 === 1;
    columnas.push(esTexto ? texto.decode(new Uint8Array(vista.buffer, dato, largo)) : null);
    dato += largo;
  }
  const [type, name, tbl_name, , sql] = columnas;
  return { type: type ?? '', name: name ?? '', tbl_name: tbl_name ?? '', sql: sql ?? null };
}
