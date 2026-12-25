import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Sqlite from 'better-sqlite3';

const EN_INGLES: Record<string, string> = {
  cliente: 'customer',
  pedido: 'sale',
  nombre: 'name',
  saldo: 'balance',
};

/** Un archivo de SQLite con una tienda y sus datos. */
export function crearTienda(ingles = false) {
  const ruta = join(mkdtempSync(join(tmpdir(), 'esquemia-e2e-')), 'tienda.db');
  ejecutar(
    ruta,
    `CREATE TABLE cliente (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, saldo REAL CHECK (saldo >= 0));
     CREATE TABLE pedido (id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES cliente (id));
     CREATE VIEW ver AS SELECT id FROM pedido;
     INSERT INTO cliente VALUES (1, 'Ana', 10);
     INSERT INTO pedido VALUES (1, 1);`.replace(
      /cliente|pedido|nombre|saldo/g,
      (x) => (ingles && EN_INGLES[x]) || x,
    ),
  );
  return ruta;
}

export function ejecutar(ruta: string, sql: string) {
  const db = new Sqlite(ruta);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

export function consultar(ruta: string, sql: string) {
  const db = new Sqlite(ruta, { readonly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}
