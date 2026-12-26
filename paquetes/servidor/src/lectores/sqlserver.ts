import { type ClaseObjeto, conNombre, type Lectura, tr } from '@esquemia/nucleo';
import sql from 'mssql';
import {
  type Destino,
  EnchufeFijo,
  ErrorBase,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  porTabla,
  Redactor,
} from './comun.ts';

const citar = (nombre: string) => `[${nombre.replaceAll(']', ']]')}]`;
// Una barra al final de una línea la uniría con la siguiente.
const texto = (valor: string) =>
  `N'${valor.replaceAll("'", "''").replace(/\\(\r?\n)/g, '\\\\$1$1')}'`;

interface Columna {
  tabla: string;
  nombre: string;
  tipo: string;
  largo: number;
  precision: number;
  escala: number;
  nulo: boolean;
  identidad: string | null;
  colacion: string | null;
  calculada: string | null;
  defecto: string | null;
  nombre_defecto: string | null;
  rara: string | null;
  comentario: string | null;
}

function tipoDe({ tipo, largo, precision, escala }: Columna): string {
  if (/^(n?(var)?char|(var)?binary)$/.test(tipo)) {
    return `${tipo}(${largo < 0 ? 'max' : tipo.startsWith('n') ? largo / 2 : largo})`;
  }
  if (/^(decimal|numeric)$/.test(tipo)) return `${tipo}(${precision}, ${escala})`;
  if (/^(datetime2|datetimeoffset|time)$/.test(tipo)) return `${tipo}(${escala})`;
  return tipo === 'float' && precision <= 24 ? 'real' : tipo;
}

const CLASES: Record<string, ClaseObjeto> = {
  VIEW: 'vista',
  FUNCTION: 'funcion',
  PROCEDURE: 'procedimiento',
  TRIGGER: 'trigger',
};

const ACCION = (campo: string) => `REPLACE(${campo}, '_', ' ')`;

/** Las vistas de `sys` solo muestran lo que la cuenta puede ver definido. */
export async function leerSqlserver(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  // El pool abre una conexión para probar y después otra, y con cifrado un enchufe no sirve dos veces.
  const enchufes: EnchufeFijo[] = [];
  alCerrar(() => {
    for (const x of enchufes) x.destroy();
  });
  const conexion = new sql.ConnectionPool({
    server: d.servidor,
    port: d.puerto,
    user: d.usuario,
    password: d.contrasena,
    database: d.base,
    connectionTimeout: ESPERA_CONEXION,
    requestTimeout: ESPERA_CONSULTA,
    pool: { max: 1, min: 0 },
    options: {
      encrypt: d.cifrado !== 'no',
      trustServerCertificate: d.cifrado !== 'verificar',
      serverName: d.servidor,
      readOnlyIntent: false,
      ...(d.ca && { cryptoCredentialsDetails: { ca: d.ca } }),
      connector: () =>
        new Promise<EnchufeFijo>((listo, falla) => {
          const enchufe = new EnchufeFijo(d);
          enchufes.push(enchufe);
          enchufe.once('error', falla);
          enchufe.once('connect', () => {
            enchufe.off('error', falla);
            listo(enchufe);
          });
          enchufe.connect();
        }),
    } as sql.config['options'],
  });
  conexion.on('error', () => {});
  await conexion.connect();
  try {
    const [inicio] = (
      await conexion.query<{ propio: string }>("SELECT ISNULL(SCHEMA_NAME(), 'dbo') AS propio")
    ).recordset;
    const esquema = d.esquema || inicio?.propio || 'dbo';
    const consultar = async <T>(consulta: string) =>
      (await conexion.request().input('esquema', sql.NVarChar(128), esquema).query<T>(consulta))
        .recordset;
    const [existe] = await consultar('SELECT 1 AS si FROM sys.schemas WHERE name = @esquema');
    if (!existe) throw new ErrorBase(tr('Esa base no tiene el esquema {esquema}.', { esquema }));

    // Las tablas que guardan el historial de otra las crea el servidor.
    const deTabla = `JOIN sys.tables t ON t.object_id = x.object_id AND t.is_ms_shipped = 0
      AND t.temporal_type <> 1 JOIN sys.schemas s ON s.schema_id = t.schema_id AND s.name = @esquema`;
    const deHija = deTabla.replace('x.object_id', 'x.parent_object_id');
    const comentario = (tabla: string, columna: string) =>
      `(SELECT TOP 1 CAST(e.value AS nvarchar(4000)) FROM sys.extended_properties e
        WHERE e.class = 1 AND e.name = 'MS_Description' AND e.major_id = ${tabla} AND e.minor_id = ${columna})`;

    const tablas = await consultar<{
      tabla: string;
      comentario: string | null;
      historial: boolean;
    }>(
      `SELECT t.name AS tabla, ${comentario('t.object_id', '0')} AS comentario,
         CAST(CASE WHEN t.temporal_type = 2 THEN 1 ELSE 0 END AS bit) AS historial
       FROM sys.tables x ${deTabla} ORDER BY t.object_id`,
    );
    limitarTablas(tablas.length);
    const columnas = porTabla(
      await consultar<Columna>(
        `SELECT t.name AS tabla, x.name AS nombre, x.max_length AS largo, x.precision, x.scale AS escala,
           CASE WHEN x.system_type_id = 240 THEN ty.name ELSE TYPE_NAME(x.system_type_id) END AS tipo,
           x.is_nullable AS nulo, x.collation_name AS colacion, cc.definition AS calculada,
           CASE WHEN x.is_identity = 1
             THEN CONCAT(CAST(ic.seed_value AS bigint), ', ', CAST(ic.increment_value AS bigint)) END AS identidad,
           df.definition AS defecto, df.name AS nombre_defecto,
           CASE WHEN x.is_sparse = 1 THEN 'SPARSE' WHEN x.is_rowguidcol = 1 THEN 'ROWGUIDCOL' END AS rara,
           ${comentario('x.object_id', 'x.column_id')} AS comentario
         FROM sys.columns x ${deTabla}
         JOIN sys.types ty ON ty.user_type_id = x.user_type_id
         LEFT JOIN sys.identity_columns ic ON ic.object_id = x.object_id AND ic.column_id = x.column_id
         LEFT JOIN sys.computed_columns cc ON cc.object_id = x.object_id AND cc.column_id = x.column_id
         LEFT JOIN sys.default_constraints df ON df.object_id = x.default_object_id
         ORDER BY t.object_id, x.column_id`,
      ),
    );
    const [ajustes] = await consultar<{ colacion: string }>(
      "SELECT CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS colacion",
    );
    const indices = await consultar<{
      tabla: string;
      indice: string;
      clave: string | null;
      tipo: number;
      unico: boolean;
      filtro: string | null;
      columna: string;
      descendente: boolean;
      incluida: boolean;
    }>(
      `SELECT t.name AS tabla, x.name AS indice, k.type AS clave, x.type AS tipo, x.is_unique AS unico,
         x.filter_definition AS filtro, c.name AS columna, ic.is_descending_key AS descendente,
         ic.is_included_column AS incluida
       FROM sys.indexes x ${deTabla}
       JOIN sys.index_columns ic ON ic.object_id = x.object_id AND ic.index_id = x.index_id
       JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
       LEFT JOIN sys.key_constraints k ON k.parent_object_id = x.object_id AND k.unique_index_id = x.index_id
       WHERE x.type > 0 AND x.is_hypothetical = 0
       ORDER BY t.object_id, x.index_id, ic.is_included_column, ic.key_ordinal, ic.index_column_id`,
    );
    const condiciones = await consultar<{
      tabla: string;
      nombre: string;
      definicion: string;
      apagada: boolean;
    }>(
      `SELECT t.name AS tabla, x.name AS nombre, x.definition AS definicion, x.is_disabled AS apagada
       FROM sys.check_constraints x ${deHija} ORDER BY x.object_id`,
    );
    const foraneas = await consultar<{
      tabla: string;
      nombre: string;
      destino: string;
      borrar: string;
      actualizar: string;
      columna: string;
      ajena: string;
    }>(
      `SELECT t.name AS tabla, x.name AS nombre, OBJECT_NAME(x.referenced_object_id) AS destino,
         ${ACCION('x.delete_referential_action_desc')} AS borrar,
         ${ACCION('x.update_referential_action_desc')} AS actualizar, c.name AS columna, r.name AS ajena
       FROM sys.foreign_keys x ${deHija}
       JOIN sys.foreign_key_columns fc ON fc.constraint_object_id = x.object_id
       JOIN sys.columns c ON c.object_id = fc.parent_object_id AND c.column_id = fc.parent_column_id
       JOIN sys.columns r ON r.object_id = fc.referenced_object_id AND r.column_id = fc.referenced_column_id
       ORDER BY x.object_id, fc.constraint_column_id`,
    );
    const disparadores = await consultar<{ nombre: string; definicion: string | null }>(
      `SELECT x.name AS nombre, m.definition AS definicion FROM sys.triggers y
       JOIN sys.objects x ON x.object_id = y.object_id ${deHija}
       LEFT JOIN sys.sql_modules m ON m.object_id = x.object_id ORDER BY x.object_id`,
    );
    const otros = await consultar<{ nombre: string; tipo: string; definicion: string | null }>(
      `SELECT x.name AS nombre, m.definition AS definicion, CASE WHEN x.type = 'V' THEN 'VIEW' WHEN x.type IN ('P', 'PC') THEN 'PROCEDURE'
         WHEN x.type = 'SO' THEN 'SEQUENCE' WHEN x.type = 'TR' THEN 'TRIGGER' ELSE 'FUNCTION' END AS tipo
       FROM sys.objects x JOIN sys.schemas s ON s.schema_id = x.schema_id AND s.name = @esquema
       LEFT JOIN sys.sql_modules m ON m.object_id = x.object_id
       WHERE x.is_ms_shipped = 0 AND (x.type IN ('V', 'P', 'PC', 'SO', 'FN', 'IF', 'TF', 'FS', 'FT')
         -- Los de las tablas ya se leyeron: estos son los de las vistas.
         OR x.type = 'TR' AND EXISTS (SELECT 1 FROM sys.views v WHERE v.object_id = x.parent_object_id))
       ORDER BY x.object_id`,
    );

    const redactor = new Redactor();
    for (const t of tablas) {
      const lineas = (columnas.get(t.tabla) ?? []).map((c) =>
        c.calculada
          ? `  ${citar(c.nombre)} AS ${c.calculada}`
          : [
              `  ${citar(c.nombre)} ${tipoDe(c)}`,
              c.colacion && c.colacion !== ajustes?.colacion && `COLLATE ${c.colacion}`,
              c.identidad && `IDENTITY(${c.identidad})`,
              c.rara,
              c.nulo ? 'NULL' : 'NOT NULL',
              c.defecto && `CONSTRAINT ${citar(c.nombre_defecto ?? '')} DEFAULT ${c.defecto}`,
            ]
              .filter(Boolean)
              .join(' '),
      );
      const historial = t.historial ? ' WITH (SYSTEM_VERSIONING = ON)' : '';
      redactor.poner(
        `CREATE TABLE ${citar(t.tabla)} (\n${lineas.join(',\n')}\n)${historial};`,
        'GO',
      );
    }
    for (const filas of Map.groupBy(indices, (i) => `${i.tabla}\0${i.indice}`).values()) {
      const [i] = filas;
      if (!i) continue;
      const suyas = (incluidas: boolean) =>
        filas
          .filter((x) => x.incluida === incluidas)
          .map((x) => `${citar(x.columna)}${x.descendente ? ' DESC' : ''}`)
          .join(', ');
      const clave = { PK: 'PRIMARY KEY', UQ: 'UNIQUE' }[i.clave?.trim() ?? ''];
      if (clave) {
        redactor.poner(
          `ALTER TABLE ${citar(i.tabla)} ADD CONSTRAINT ${citar(i.indice)} ${clave} (${suyas(false)});`,
        );
        continue;
      }
      // Los de columnas, los espaciales y los de XML son de otra clase.
      const especial = { 3: 'XML ', 4: 'SPATIAL ' }[i.tipo];
      if (i.tipo > 2 && !especial) continue;
      redactor.poner(
        `CREATE ${i.unico ? 'UNIQUE ' : (especial ?? '')}INDEX ${citar(i.indice)} ON ${citar(i.tabla)} (${suyas(false)})${suyas(true) && ` INCLUDE (${suyas(true)})`}${i.filtro ? ` WHERE ${i.filtro}` : ''};`,
      );
    }
    for (const c of condiciones) {
      redactor.poner(
        `ALTER TABLE ${citar(c.tabla)} ADD CONSTRAINT ${citar(c.nombre)} CHECK (${c.definicion})${c.apagada ? ' DISABLE' : ''};`,
      );
    }
    for (const filas of Map.groupBy(foraneas, (f) => f.nombre).values()) {
      const [f] = filas;
      if (!f) continue;
      const lista = (cual: 'columna' | 'ajena') => filas.map((x) => citar(x[cual])).join(', ');
      redactor.poner(
        `ALTER TABLE ${citar(f.tabla)} ADD CONSTRAINT ${citar(f.nombre)} FOREIGN KEY (${lista('columna')})\n  REFERENCES ${citar(f.destino)} (${lista('ajena')}) ON DELETE ${f.borrar} ON UPDATE ${f.actualizar};`,
      );
    }
    for (const t of tablas) {
      const comentar = (valor: string, resto = '') =>
        `EXEC sp_addextendedproperty N'MS_Description', ${texto(valor)}, N'SCHEMA', N'dbo', N'TABLE', ${texto(t.tabla)}${resto};`;
      if (t.comentario) redactor.poner(comentar(t.comentario));
      for (const c of columnas.get(t.tabla) ?? []) {
        if (c.comentario) redactor.poner(comentar(c.comentario, `, N'COLUMN', ${texto(c.nombre)}`));
      }
    }
    redactor.poner('GO');
    // Sin su texto (está cifrado o la cuenta no puede verlo), queda solo el nombre.
    for (const x of [...disparadores.map((y) => ({ ...y, tipo: 'TRIGGER' })), ...otros]) {
      const clase = CLASES[x.tipo];
      redactor.poner(
        clase && x.definicion
          ? conNombre('sqlserver', x.definicion.trim(), clase, x.nombre)
          : `CREATE ${x.tipo} ${citar(x.nombre)};`,
        'GO',
      );
    }
    return { script: redactor.texto, base: d.base, esquema };
  } finally {
    for (const x of enchufes) x.destroy();
    await conexion.close().catch(() => {});
  }
}
