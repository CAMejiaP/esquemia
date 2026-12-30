import { createRequire } from 'node:module';

const r = createRequire('/home/user/esquemia/paquetes/servidor/package.json');
const mssql = r('mssql');
const b = createRequire(import.meta.url)('/tmp/lab/pk/bitsql/package/dist/index.js');
const s = await b.start({ databases: ['app'], tls: false, record: '/tmp/lab/web/bit/eventos.bin' });
const x = await new mssql.ConnectionPool({
  ...s.mssql('app'),
  options: { encrypt: false, trustServerCertificate: true },
  pool: { max: 1, min: 0 },
}).connect();
await x.batch(
  'CREATE TABLE EMPLEADO (dpi varchar(20) PRIMARY KEY, nombre varchar(50)); CREATE TABLE AVISO (t varchar(99))',
);
await x.batch(
  "CREATE TRIGGER [trigger] ON EMPLEADO\nAFTER INSERT\nAS\nBEGIN\n  SET NOCOUNT ON;\n  INSERT INTO AVISO SELECT 'entro ' + nombre FROM inserted;\nEND",
);
const q = await x.batch(
  "INSERT INTO EMPLEADO VALUES ('1','Ana'),('2','Luis'); SELECT t FROM AVISO ORDER BY t",
);
console.log(q.recordset);
await x.close();
await s.stop();
process.exit(0);
