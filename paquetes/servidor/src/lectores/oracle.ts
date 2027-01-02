import { guardadoOracle, type Lectura, nombresEn, tr } from '@esquemia/nucleo';
import oracledb from 'oracledb';
import {
  type Destino,
  ErrorBase,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  porTabla,
  Redactor,
} from './comun.ts';

/** `PEDIDO` se puede escribir `pedido`, que se lee mejor y es el mismo nombre. */
const nombrar = (guardado: string) => {
  const bajo = guardado.toLowerCase();
  return bajo !== guardado && guardadoOracle(bajo) === guardado ? bajo : `"${guardado}"`;
};
const texto = (valor: string) => `'${valor.replaceAll("'", "''")}'`;

interface Columna {
  tabla: string;
  nombre: string;
  tipo: string;
  largo: number;
  letras: number;
  unidad: string | null;
  precision: number | null;
  escala: number | null;
  nulo: string;
  defecto: string | null;
  virtual: string;
  identidad: string;
  comentario: string | null;
}

function tipoDe(c: Columna): string {
  if (/^(VARCHAR2|CHAR)$/.test(c.tipo)) {
    return `${c.tipo}(${c.unidad === 'C' ? `${c.letras} CHAR` : `${c.largo} BYTE`})`;
  }
  if (/^N(VARCHAR2|CHAR)$/.test(c.tipo)) return `${c.tipo}(${c.letras})`;
  if (/^U?RAW$/.test(c.tipo)) return `${c.tipo}(${c.largo})`;
  if (c.tipo === 'NUMBER') {
    if (c.precision === null) return c.escala === null ? 'NUMBER' : `NUMBER(*, ${c.escala})`;
    return `NUMBER(${c.precision}${c.escala ? `, ${c.escala}` : ''})`;
  }
  if (c.tipo === 'FLOAT') return `FLOAT(${c.precision})`;
  // Los demás ya traen su medida: `TIMESTAMP(6) WITH TIME ZONE`.
  return c.tipo;
}

/** Con DBA_ se ve cualquier esquema; con ALL_, solo lo que la cuenta puede usar. */
export async function leerOracle(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  const seguro = d.cifrado !== 'no';
  // El certificado se comprueba con el nombre, y ahí el driver tiene que buscarlo por su cuenta: si
  // el nombre llevara a otra máquina, su certificado no serviría.
  const donde = d.cifrado === 'verificar' ? d.servidor : d.ip;
  const conexion = await oracledb.getConnection({
    user: d.usuario,
    password: d.contrasena,
    connectString: `${seguro ? 'tcps' : 'tcp'}://${donde.includes(':') ? `[${donde}]` : donde}:${d.puerto}/${d.base}`,
    transportConnectTimeout: ESPERA_CONEXION / 1000,
    connectTimeout: ESPERA_CONEXION / 1000,
    expireTime: 0,
    ...(seguro && { sslServerDNMatch: d.cifrado === 'verificar' }),
    ...(seguro && d.ca && { walletContent: d.ca }),
  });
  const cerrar = () => conexion.close({ drop: true }).catch(() => {});
  alCerrar(cerrar);
  conexion.callTimeout = ESPERA_CONSULTA;
  try {
    await conexion.execute('SET TRANSACTION READ ONLY');
    const ejecutar = async <T>(consulta: string, valores: Record<string, string> = {}) =>
      ((
        await conexion.execute(consulta, valores, {
          outFormat: oracledb.OUT_FORMAT_OBJECT,
          fetchArraySize: 1000,
          // Los nombres salen en minúsculas, como en los demás motores.
          fetchTypeHandler: (m) => {
            m.name = m.name.toLowerCase();
            return m.dbType === oracledb.DB_TYPE_LONG || m.dbType === oracledb.DB_TYPE_CLOB
              ? { type: oracledb.STRING }
              : undefined;
          },
        })
      ).rows ?? []) as T[];
    const vistas = await ejecutar('SELECT 1 FROM dba_tables WHERE ROWNUM = 1').then(
      () => 'dba',
      () => 'all',
    );
    const [yo] = await ejecutar<{ usuario: string }>('SELECT USER AS usuario FROM dual');
    const propio = yo?.usuario ?? '';
    // Quien escribe el esquema en minúsculas casi siempre se refiere al de mayúsculas.
    const candidatos = d.esquema ? [d.esquema, d.esquema.toUpperCase()] : [propio];
    const encontrados = await ejecutar<{ nombre: string }>(
      'SELECT username AS nombre FROM all_users WHERE username IN (:uno, :otro)',
      { uno: candidatos[0] ?? '', otro: candidatos[1] ?? '' },
    );
    const esquema = candidatos.find((x) => encontrados.some((e) => e.nombre === x));
    if (!esquema) {
      throw new ErrorBase(tr('Esa base no tiene el esquema {esquema}.', { esquema: d.esquema }));
    }
    const consultar = <T>(consulta: string) =>
      ejecutar<T>(consulta.replaceAll('$', vistas), { esquema });

    const encontradas = await consultar<{ tabla: string; comentario: string | null }>(
      `SELECT t.table_name AS tabla, k.comments AS comentario FROM $_tables t
       LEFT JOIN $_tab_comments k ON k.owner = t.owner AND k.table_name = t.table_name
       WHERE t.owner = :esquema AND t.nested = 'NO' AND t.secondary = 'N' AND t.iot_name IS NULL
         AND t.dropped = 'NO' AND t.temporary = 'N' ORDER BY t.table_name`,
    );
    // Una vista materializada también tiene una tabla.
    const materializadas = new Set(
      (
        await consultar<{ tabla: string }>(
          'SELECT m.mview_name AS tabla FROM $_mviews m WHERE m.owner = :esquema',
        )
      ).map((x) => x.tabla),
    );
    const tablas = encontradas.filter((t) => !materializadas.has(t.tabla));
    limitarTablas(tablas.length);
    // Se filtra aquí porque las vistas del catálogo son lentas al cruzarlas.
    const nombres = new Set(tablas.map((t) => t.tabla));
    const deTablas = async <T extends { tabla: string }>(consulta: string) =>
      (await consultar<T>(consulta)).filter((x) => nombres.has(x.tabla));
    const columnas = porTabla(
      await deTablas<Columna>(
        `SELECT c.table_name AS tabla, c.column_name AS nombre, c.data_type AS tipo,
           c.data_length AS largo, c.char_length AS letras, c.char_used AS unidad,
           c.data_precision AS precision, c.data_scale AS escala, c.nullable AS nulo,
           c.virtual_column AS virtual, c.identity_column AS identidad, k.comments AS comentario,
           c.data_default AS defecto
         FROM $_tab_cols c
         LEFT JOIN $_col_comments k ON k.owner = c.owner AND k.table_name = c.table_name
           AND k.column_name = c.column_name
         WHERE c.owner = :esquema
           AND (c.hidden_column = 'NO' OR c.user_generated = 'YES' AND c.virtual_column = 'NO')
         ORDER BY c.table_name, c.internal_column_id`,
      ),
    );
    const restricciones = await deTablas<{
      tabla: string;
      nombre: string;
      clase: string;
      estado: string;
      borrar: string | null;
      destino: string | null;
      indice: string | null;
      condicion: string | null;
    }>(
      `SELECT r.table_name AS tabla, r.constraint_name AS nombre, r.constraint_type AS clase,
         r.status AS estado, r.delete_rule AS borrar, r.r_constraint_name AS destino,
         r.index_name AS indice, r.search_condition AS condicion
       FROM $_constraints r WHERE r.owner = :esquema AND r.constraint_type IN ('P', 'U', 'C', 'R') ORDER BY r.table_name, r.constraint_name`,
    );
    const partes = Map.groupBy(
      await consultar<{ nombre: string; tabla: string; columna: string }>(
        `SELECT k.constraint_name AS nombre, k.table_name AS tabla, k.column_name AS columna
         FROM $_cons_columns k WHERE k.owner = :esquema ORDER BY k.constraint_name, k.position`,
      ),
      (x) => x.nombre,
    );
    const indices = await deTablas<{
      tabla: string;
      indice: string;
      tipo: string;
      unico: string;
    }>(
      `SELECT i.table_name AS tabla, i.index_name AS indice, i.index_type AS tipo, i.uniqueness AS unico
       FROM $_indexes i WHERE i.table_owner = :esquema AND i.owner = :esquema AND i.index_type <> 'LOB' ORDER BY i.table_name, i.index_name`,
    );
    const deIndice = Map.groupBy(
      await consultar<{ indice: string; columna: string; posicion: number; sentido: string }>(
        `SELECT c.index_name AS indice, c.column_name AS columna, c.column_position AS posicion,
           c.descend AS sentido
         FROM $_ind_columns c WHERE c.index_owner = :esquema ORDER BY c.index_name, c.column_position`,
      ),
      (x) => x.indice,
    );
    // Un índice con DESC, o de una fecha con zona, guarda el campo como si fuera una expresión: `"FECHA"`.
    const expresiones = new Map(
      (
        await consultar<{ indice: string; posicion: number; expresion: string }>(
          `SELECT e.index_name AS indice, e.column_position AS posicion, e.column_expression AS expresion
           FROM $_ind_expressions e WHERE e.index_owner = :esquema`,
        )
      ).map((x) => [`${x.indice}\0${x.posicion}`, x.expresion]),
    );
    const otros = await consultar<{ nombre: string; tipo: string }>(
      `SELECT o.object_name AS nombre, o.object_type AS tipo
       FROM $_objects o WHERE o.owner = :esquema AND o.generated = 'N' AND o.object_type IN
         ('VIEW', 'MATERIALIZED VIEW', 'PROCEDURE', 'FUNCTION', 'PACKAGE')
       ORDER BY o.object_name`,
    );
    const consultas = new Map(
      [
        ...(await consultar<{ nombre: string; texto: string | null }>(
          'SELECT v.view_name AS nombre, v.text AS texto FROM $_views v WHERE v.owner = :esquema',
        )),
        ...(await consultar<{ nombre: string; texto: string | null }>(
          'SELECT m.mview_name AS nombre, m.query AS texto FROM $_mviews m WHERE m.owner = :esquema',
        )),
      ].map((x) => [x.nombre, x.texto?.trim() ?? '']),
    );
    const deVistas = porTabla(
      (
        await consultar<{ tabla: string; nombre: string }>(
          `SELECT c.table_name AS tabla, c.column_name AS nombre FROM $_tab_columns c
           WHERE c.owner = :esquema ORDER BY c.table_name, c.column_id`,
        )
      ).filter((x) => consultas.has(x.tabla)),
    );
    const disparadores = (
      await consultar<{ tabla: string; nombre: string }>(
        `SELECT g.table_name AS tabla, g.trigger_name AS nombre FROM $_triggers g
         WHERE g.owner = :esquema AND g.table_owner = :esquema ORDER BY g.trigger_name`,
      )
    ).filter((x) => nombres.has(x.tabla) || consultas.has(x.tabla));
    const fuentes = new Map(
      [
        ...Map.groupBy(
          await consultar<{ nombre: string; tipo: string; texto: string | null }>(
            `SELECT s.name AS nombre, s.type AS tipo, s.text AS texto FROM $_source s
             WHERE s.owner = :esquema AND s.type IN ('FUNCTION', 'PROCEDURE', 'TRIGGER')
             ORDER BY s.type, s.name, s.line`,
          ),
          (x) => `${x.tipo}\0${x.nombre}`,
        ),
      ].map(([cual, filas]) => [
        cual,
        filas
          .map((x) => x.texto ?? '')
          .join('')
          .trim(),
      ]),
    );

    const redactor = new Redactor();
    const lista = (columnas: string[]) => `(${columnas.map(nombrar).join(', ')})`;
    for (const t of tablas) {
      const lineas = (columnas.get(t.tabla) ?? []).map((c) => {
        const defecto = c.defecto?.trim();
        return [
          `  ${nombrar(c.nombre)} ${tipoDe(c)}`,
          c.virtual === 'YES' && defecto && `GENERATED ALWAYS AS (${defecto}) VIRTUAL`,
          c.identidad === 'YES' && 'GENERATED BY DEFAULT AS IDENTITY',
          c.virtual !== 'YES' && c.identidad !== 'YES' && defecto && `DEFAULT ${defecto}`,
          c.nulo === 'N' && 'NOT NULL',
        ]
          .filter(Boolean)
          .join(' ');
      });
      redactor.poner(`CREATE TABLE ${nombrar(t.tabla)} (\n${lineas.join(',\n')}\n);`);
    }
    const conRestriccion = new Set<string>();
    const orden = (clase: string) => 'PUCR'.indexOf(clase);
    for (const r of restricciones.sort((a, b) => orden(a.clase) - orden(b.clase))) {
      const agregar = `ALTER TABLE ${nombrar(r.tabla)} ADD CONSTRAINT ${nombrar(r.nombre)}`;
      const suyas = (partes.get(r.nombre) ?? []).map((x) => x.columna);
      const apagada = r.estado === 'DISABLED' ? ' DISABLE' : '';
      if (r.clase === 'P' || r.clase === 'U') {
        if (apagada) continue;
        // Puede usar uno que ya estaba, con más campos o en otro orden: ese no es solo suyo.
        const indice = r.indice ?? '';
        const enIndice = deIndice.get(indice)?.map((x) => x.columna);
        if (enIndice?.join('\0') === suyas.join('\0')) conRestriccion.add(indice);
        redactor.poner(`${agregar} ${r.clase === 'P' ? 'PRIMARY KEY' : 'UNIQUE'} ${lista(suyas)};`);
      } else if (r.clase === 'C') {
        // Un campo obligatorio también es una condición, y casi siempre ya quedó dicho.
        const [, suyo] = /^"([^"]+)" IS NOT NULL$/.exec(r.condicion ?? '') ?? [];
        if (columnas.get(r.tabla)?.some((c) => c.nombre === suyo && c.nulo === 'N')) continue;
        redactor.poner(`${agregar} CHECK (${r.condicion})${apagada};`);
      } else {
        const destino = partes.get(r.destino ?? '') ?? [];
        const [primera] = destino;
        // Hacia una tabla de otro esquema: el importador avisa de que no está.
        const tabla = primera ? nombrar(primera.tabla) : `"${r.destino}"`;
        const alBorrar = r.borrar && r.borrar !== 'NO ACTION' ? ` ON DELETE ${r.borrar}` : '';
        redactor.poner(
          `${agregar} FOREIGN KEY ${lista(suyas)} REFERENCES ${tabla}${destino.length ? ` ${lista(destino.map((x) => x.columna))}` : ''}${alBorrar};`,
        );
      }
    }
    for (const i of indices) {
      if (conRestriccion.has(i.indice)) continue;
      const campos = (deIndice.get(i.indice) ?? []).map((x) => {
        const expresion = expresiones.get(`${x.indice}\0${x.posicion}`);
        const [, simple] =
          /^(?:SYS_EXTRACT_UTC\()?"([^"]+)"\)?$/.exec(expresion?.trim() ?? '') ?? [];
        const campo = expresion === undefined ? nombrar(x.columna) : simple && nombrar(simple);
        return `${campo || `(${expresion})`}${x.sentido === 'DESC' ? ' DESC' : ''}`;
      });
      const clase = i.unico === 'UNIQUE' ? 'UNIQUE ' : /BITMAP/.test(i.tipo) ? 'BITMAP ' : '';
      if (!/^(FUNCTION-BASED )?(NORMAL|BITMAP)(\/REV)?$/.test(i.tipo)) continue;
      redactor.poner(
        `CREATE ${clase}INDEX ${nombrar(i.indice)} ON ${nombrar(i.tabla)} (${campos.join(', ')});`,
      );
    }
    for (const t of tablas) {
      if (t.comentario) {
        redactor.poner(`COMMENT ON TABLE ${nombrar(t.tabla)} IS ${texto(t.comentario)};`);
      }
      for (const c of columnas.get(t.tabla) ?? []) {
        if (!c.comentario) continue;
        redactor.poner(
          `COMMENT ON COLUMN ${nombrar(t.tabla)}.${nombrar(c.nombre)} IS ${texto(c.comentario)};`,
        );
      }
    }
    for (const { tipo, nombre } of [
      ...disparadores.map((x) => ({ tipo: 'TRIGGER', nombre: x.nombre })),
      ...otros,
    ]) {
      if (/VIEW/.test(tipo)) {
        const consulta = consultas.get(nombre);
        const suyas = (deVistas.get(nombre) ?? []).map((x) => x.nombre);
        // La base no guarda la lista de columnas: hace falta si la consulta no las nombra.
        const escritos = nombresEn(consulta ?? '');
        const columnas = suyas.every((x) => escritos.has(x.toLowerCase()))
          ? ''
          : ` ${lista(suyas)}`;
        redactor.poner(
          // Puede terminar en un comentario, que se llevaría el punto y coma.
          `CREATE ${tipo} ${nombrar(nombre)}${consulta ? `${columnas} AS\n${consulta}\n` : ''};`,
        );
        continue;
      }
      const fuente = fuentes.get(`${tipo}\0${nombre}`);
      // Una rutina puede estar guardada de forma que nadie la lea.
      const visible = fuente && !/^\w+\s+\S+\s+wrapped\b/i.test(fuente);
      redactor.poner(
        visible ? `CREATE OR REPLACE ${fuente}\n/` : `CREATE ${tipo} ${nombrar(nombre)};\n/`,
      );
    }
    return { script: redactor.texto, base: d.base, esquema };
  } finally {
    await cerrar();
  }
}
