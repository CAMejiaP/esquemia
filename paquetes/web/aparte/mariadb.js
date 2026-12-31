// SPDX-License-Identifier: GPL-2.0-or-later
// Con mariadb-wasm forma un programa aparte de Esquemia: ver LEEME.md en esta carpeta.

export const OPCIONES = { dateStrings: true, supportBigNumbers: true, bigNumberStrings: true };

/** Manda cada sentencia al motor, y devuelve las tablas que dé. */
export async function conMariadb(db) {
  const una = (filas, campos) => {
    const columnas = campos.map((x) => x.name);
    const enLista = (fila) => (Array.isArray(fila) ? fila : columnas.map((x) => fila[x]));
    return { columnas, filas: filas.map(enLista) };
  };
  return async (sql) => {
    const [filas, campos] = await db.query(sql);
    if (!campos) return [];
    // Un procedimiento da varias, y al final algo que no es una tabla.
    const varias = campos.some((x) => !x || Array.isArray(x));
    if (!varias) return [una(filas, campos)];
    return campos.flatMap((x, i) => (Array.isArray(x) ? [una(filas[i], x)] : []));
  };
}

/** Lo abre desde su carpeta, donde queda este archivo al compilar. */
export async function abrir() {
  const { createConnection } = await import(new URL('./mysql2-driver.mjs', import.meta.url));
  return conMariadb(await createConnection(OPCIONES));
}
