// SPDX-License-Identifier: GPL-2.0-or-later
// Con mysql-wasm forma un programa aparte de Esquemia: ver LEEME.md en esta carpeta.

const EN_LISTAS = { rowMode: 'array' };

/** Manda cada sentencia al motor, y devuelve las tablas que dé. */
export async function conMysql(db) {
  // Sin esto compara los textos sueltos letra por letra: 'a' = 'A' da falso.
  await db.query('SET collation_connection = utf8mb4_0900_ai_ci', undefined, EN_LISTAS);
  return async (sql) => {
    // `exec` da todas las tablas, y cuenta las líneas distinto. `query` da solo una.
    const dadas = /^\s*(CALL|SHOW)\b/i.test(sql)
      ? await db.exec(sql)
      : [await db.query(sql, undefined, EN_LISTAS)];
    return dadas
      .filter((x) => x.fields.length)
      .map(({ fields, rows }) => {
        const columnas = fields.map((x) => x.name);
        const enLista = (fila) => (Array.isArray(fila) ? fila : columnas.map((x) => fila[x]));
        return { columnas, filas: rows.map(enLista) };
      });
  };
}

/** Lo abre desde su carpeta, donde queda este archivo al compilar. */
export async function abrir() {
  const { MySQL } = await import(new URL('./src/browser.mjs', import.meta.url));
  return conMysql(await MySQL.create());
}
