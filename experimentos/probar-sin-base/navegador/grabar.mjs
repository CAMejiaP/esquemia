// Graba lo que un cliente le manda al emulador de SQL Server, para repetirlo igual en el navegador.
import { createRequire } from 'node:module';
import mssql from 'mssql';

const { WEB, PAQUETES } = process.env;
const emulador = createRequire(import.meta.url)(`${PAQUETES}/node_modules/bitsql/dist/index.js`);
const s = await emulador.start({
  databases: ['app'],
  tls: false,
  record: `${WEB}/bit/eventos.bin`,
});
const x = await new mssql.ConnectionPool({
  ...s.mssql('app'),
  options: { encrypt: false, trustServerCertificate: true },
  pool: { max: 1, min: 0 },
}).connect();
await x.batch(
  'CREATE TABLE emp (dpi varchar(20) PRIMARY KEY, nombre varchar(50)); CREATE TABLE aviso (t varchar(99))',
);
await x.batch(
  "CREATE TRIGGER tr ON emp AFTER INSERT AS INSERT INTO aviso SELECT 'entro ' + nombre FROM inserted",
);
await x.batch("INSERT INTO emp VALUES ('1','Ana'),('2','Luis'); SELECT t FROM aviso ORDER BY t");
await x.close();
await s.stop();
process.exit(0);
