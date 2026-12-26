import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';

/** Palabras y funciones que cada motor entiende y que el resaltado de código no trae. */

const lista = (x: string) => x.trim().split(/\s+/);

const COMUNES = lista(`
  abs avg coalesce concat count floor length lower max min nullif power replace round sum trim upper
  row_number rank dense_rank ntile lag lead first_value last_value
`);

const MYSQL = lista(`
  now curdate curtime sysdate concat_ws group_concat char_length substring substring_index ifnull if
  date_format date_add date_sub datediff timestampdiff timestampadd str_to_date last_day year month day
  hour minute second dayofweek last_insert_id row_count found_rows uuid ceil ceiling rand mod greatest
  least json_extract json_unquote json_object json_array json_arrayagg json_objectagg json_contains
  locate instr lpad rpad ltrim rtrim left right cast convert format sleep
`);

export const FUNCIONES: Record<MotorSql, readonly string[]> = {
  mysql: [...COMUNES, ...MYSQL],
  mariadb: [...COMUNES, ...MYSQL, 'nextval', 'lastval'],
  postgresql: [
    ...COMUNES,
    ...lista(`
      now date_trunc date_part extract age make_date to_char to_date to_number to_timestamp concat_ws
      string_agg array_agg json_agg jsonb_agg json_build_object jsonb_build_object bool_and bool_or
      split_part substring strpos initcap lpad rpad left right regexp_replace regexp_matches md5
      gen_random_uuid generate_series unnest array_length cardinality ceil ceiling random trunc
      greatest least nextval currval lastval format quote_ident quote_literal
    `),
  ],
  sqlite: [
    ...COMUNES,
    ...lista(`
      ifnull iif total group_concat substr substring ltrim rtrim random date time datetime julianday
      strftime unixepoch last_insert_rowid changes printf format instr typeof json_extract json_object
      json_array json_group_array json_group_object raise hex
    `),
  ],
  sqlserver: [
    ...COMUNES.filter((x) => x !== 'length'),
    ...lista(`
      getdate getutcdate sysdatetime isnull iif len substring ltrim rtrim format convert cast try_convert
      try_cast dateadd datediff datename datepart datefromparts year month day eomonth newid
      scope_identity string_agg stuff charindex left right ceiling rand isjson json_value json_query
      error_message error_number error_line error_severity error_state
    `),
  ],
  oracle: [
    ...COMUNES,
    ...lista(`
      nvl nvl2 decode to_char to_date to_number to_timestamp trunc substr instr ltrim rtrim lpad rpad
      listagg add_months months_between last_day next_day extract sys_guid ceil mod greatest least
      raise_application_error regexp_replace regexp_like regexp_substr json_value json_object cast
    `),
  ],
};

const VENTANA =
  'over partition rows range preceding following unbounded offset fetch first next only';

/** Lo que va en mayúsculas y no es una función. */
export const PALABRAS: Record<MotorSql, readonly string[]> = {
  mysql: lista(`${VENTANA} new old duplicate elseif instead current_date current_timestamp`),
  mariadb: lista(`${VENTANA} new old duplicate elseif current_date current_timestamp returning`),
  postgresql: lista(`
    ${VENTANA} plpgsql record new old excluded sqlerrm sqlstate nothing perform raise notice elsif query
    found strict foreach tg_op tg_table_name current_date current_timestamp
  `),
  sqlite: lista(
    `${VENTANA} new old excluded nothing returning conflict current_date current_timestamp`,
  ),
  sqlserver: lista(`
    ${VENTANA} inserted deleted matched try catch throw nocount xact_abort output isolation apply go
    transaction
  `),
  oracle: lista(`
    ${VENTANA} new old merge matched sysdate systimestamp dual rownum rowtype bulk collect forall others
    no_data_found too_many_rows dup_val_on_index sqlerrm sqlcode dbms_output put_line inserting updating
    deleting simple_integer autonomous_transaction raise pragma immediate exception elsif offset
  `),
};

/** Con lo que se escribe casi cualquier consulta: se sugiere antes que lo demás. */
export const USUALES: ReadonlySet<string> = new Set(
  lista(`
    select from where insert into update set delete join left group order by as and or not null if then
    end return values on in is exists between like distinct having limit begin declare else case when
  `),
);

/** Los valores que se pueden escribir donde va un campo. */
export const VALORES: ReadonlySet<string> = new Set(
  lista(`
    null true false default current_date current_time current_timestamp current_user session_user user
    localtime localtimestamp sysdate systimestamp rownum rowid level sqlerrm sqlcode sqlstate found
    unknown sql%rowcount tg_op tg_table_name tg_name tg_when tg_level tg_argv
  `),
);

/** Cuántas letras hay que cambiar para ir de una palabra a otra. Voltear dos vecinas cuenta como una. */
function distancia(a: string, b: string): number {
  let dos: number[] = [];
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      const cambio = (antes[j - 1] ?? 0) + Number(a[i - 1] !== b[j - 1]);
      let mejor = Math.min((antes[j] ?? 0) + 1, (fila[j - 1] ?? 0) + 1, cambio);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        mejor = Math.min(mejor, (dos[j - 2] ?? 0) + 1);
      }
      fila.push(mejor);
    }
    [dos, antes] = [antes, fila];
  }
  return antes[b.length] ?? 0;
}

/** El nombre de la lista que más se parece, si alguno se parece de verdad. */
export function parecido(nombre: string, nombres: Iterable<string>): string | null {
  const buscado = nombre.toLowerCase().replace(/^@/, '');
  const maximo = buscado.length < 3 ? 0 : buscado.length < 6 ? 1 : 2;
  let mejor: { x: string; d: number } | null = null;
  for (const x of nombres) {
    const limpio = x.toLowerCase().replace(/^@/, '');
    if (Math.abs(limpio.length - buscado.length) > maximo) continue;
    const d = distancia(buscado, limpio);
    if (d <= maximo && (!mejor || d < mejor.d)) mejor = { x, d };
  }
  return mejor?.x ?? null;
}

/** Las que MySQL y MariaDB no admiten como nombre sin comillas. */
export const RESERVADAS: ReadonlySet<string> = new Set(
  lista(`
    accessible add all alter analyze and as asc asensitive before between bigint binary blob both by call
    cascade case change char character check collate column condition constraint continue convert create
    cross cube cume_dist current_date current_role current_time current_timestamp current_user cursor
    database databases day_hour day_microsecond day_minute day_second dec decimal declare default delayed
    delete dense_rank desc describe deterministic distinct distinctrow div double drop dual each else
    elseif empty enclosed escaped except exists exit explain false fetch first_value float float4 float8
    for force foreign from fulltext function generated get grant group grouping groups having
    high_priority hour_microsecond hour_minute hour_second if ignore in index infile inner inout
    insensitive insert int int1 int2 int3 int4 int8 integer intersect interval into io_after_gtids
    io_before_gtids is iterate join json_table key keys kill lag last_value lateral lead leading leave
    left like limit linear lines load localtime localtimestamp lock long longblob longtext loop
    low_priority manual master_bind master_ssl_verify_server_cert match maxvalue mediumblob mediumint
    mediumtext middleint minute_microsecond minute_second mod modifies natural not no_write_to_binlog
    nth_value ntile null numeric of offset on optimize optimizer_costs option optionally or order out
    outer outfile over parallel partition percent_rank precision primary procedure purge qualify range
    rank read reads read_write real recursive references regexp release rename repeat replace require
    resignal restrict return returning revoke right rlike row row_number rows schema schemas
    second_microsecond select sensitive separator set show signal smallint spatial specific sql
    sqlexception sqlstate sqlwarning sql_big_result sql_calc_found_rows sql_small_result ssl starting
    stored straight_join system table tablesample terminated then tinyblob tinyint tinytext to trailing
    trigger true undo union unique unlock unsigned update usage use using utc_date utc_time utc_timestamp
    values varbinary varchar varcharacter varying virtual when where while window with write xor
    year_month zerofill
  `),
);

/**
 * Un nombre como se escribe a mano: con comillas solo si las necesita. `guardado` es falso si el
 * motor lo entiende de cualquier forma, como un parámetro o un alias que no las lleva.
 */
export function nombreEscrito(motor: MotorSql, nombre: string, guardado = true): string {
  if (motor === 'mysql' || motor === 'mariadb') {
    const libre = /^[A-Za-z_][A-Za-z0-9_]*$/.test(nombre) && !RESERVADAS.has(nombre.toLowerCase());
    return libre ? nombre : NOMBRAR[motor](nombre);
  }
  const minusculas = nombre.toLowerCase();
  if (!guardado && NOMBRAR[motor](minusculas) === minusculas) return nombre;
  return NOMBRAR[motor](nombre);
}
