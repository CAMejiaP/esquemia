import type { Campo, Tabla } from '../diagrama.ts';
import { indicesSql } from '../generar-comun.ts';
import {
  BYTES_NOMBRE_ORACLE,
  bytesDeOracle,
  clausulaDefectoOracle,
  comentarioOracle,
  comentariosOracle,
  comprobacionOracle,
  definicionOracle,
  disparadoresOracle,
  enLineaOracle,
  guardadoOracle,
  indicesConRelacion,
  nombreOracle,
  tablaOracle,
  tipoOracle,
} from '../oracle.ts';
import type { CambioCampo, Comparacion } from './comparar.ts';
import { nombresReales } from './foto.ts';
import { Plan, type PlanTabla, type Poner, type Quitar, type ScriptCambios } from './plan.ts';

/** Los que inventa Oracle. */
const conNombrePropio = (nombre: string) => (/^SYS_C\d+$/i.test(nombre) ? '' : nombre);
const citar = (texto: string) => `'${texto.replaceAll("'", "''")}'`;

/** Oracle guarda cada cambio apenas termina: el script va por pasos, y cada uno dice cuál es. */
export function cambiosOracle(cmp: Comparacion): ScriptCambios {
  const { foto } = cmp;
  const { reales } = foto;
  const otroNombre = new Set(cmp.comunes.filter((c) => c.nombre).map((c) => c.antes.id));
  // Un campo que ya existe no puede empezar a numerarse, y casi ningún tipo cambia si hay filas.
  const copia = (c: CambioCampo) =>
    (c.autoincremento && c.despues.autoincremento) || !directo(c.antes, c.despues);

  const plan = new Plan(cmp, {
    nombrar: nombreOracle,
    maximo: BYTES_NOMBRE_ORACLE,
    medir: bytesDeOracle,
    clave: guardadoOracle,
    largo: (campo) => `LENGTH(${campo})`,
    busca: (p) => /^(pk|tipo|check)$/.test(p.clase) || p.elemento.clase === 'campo',
    copia,
    estorba: (p, tocados) => {
      const suyos = p.campos.flatMap((id) => tocados.get(id) ?? []);
      // Su texto dice los nombres de la tabla y del campo.
      if (p.clase === 'disparador') {
        // Copiar un campo cambia sus filas, y eso no debe mover sus fechas.
        const suya = cmp.comunes.find((c) => c.antes.id === p.tabla);
        if (suya?.campos.some(copia)) return true;
        return otroNombre.has(p.tabla) || suyos.some((c) => c.nombre || copia(c));
      }
      return suyos.some(copia);
    },
  });
  plan.revisar();
  plan.revisarBorrados();

  const enTabla = (t: Tabla) => `ALTER TABLE ${nombreOracle(t.nombre)}`;
  const conNombre = (nombre: string) => nombre && `CONSTRAINT ${nombreOracle(nombre)} `;
  const antesDe = (id: string) => plan.tablaAntes(id) as Tabla;

  const quitarPieza = (t: Tabla, { pieza, nombre: real, restriccion }: Quitar): string => {
    const nombre = pieza.clase === 'tipo' ? real : conNombrePropio(real);
    if (pieza.clase === 'disparador') return `DROP TRIGGER ${nombreOracle(real)};`;
    if (pieza.clase === 'pk') return `${enTabla(t)} DROP PRIMARY KEY;`;
    if (nombre) {
      return restriccion || /^(check|tipo|fk)$/.test(pieza.clase)
        ? `${enTabla(t)} DROP CONSTRAINT ${nombreOracle(nombre)};`
        : `DROP INDEX ${nombreOracle(nombre)};`;
    }
    if (pieza.clase === 'tipo') return quitarSinNombre(t, plan.nombresDe(t, pieza.campos));
    if (pieza.clase === 'check') {
      const condicion = t.restricciones.find((x) => x.id === pieza.elemento.id)?.expresion;
      return quitarSinNombre(t, plan.nombresDe(t, pieza.campos), condicion);
    }
    if (pieza.clase === 'unico') return `${enTabla(t)} DROP UNIQUE ${plan.lista(t, pieza.campos)};`;
    return `${enTabla(t)} DROP CONSTRAINT ${nombreOracle(real)};`;
  };

  const modificar = (t: Tabla, nombre: string, que: string) =>
    `${enTabla(t)} MODIFY (${nombreOracle(nombre)} ${que});`;

  const alterar = (p: PlanTabla): string[] =>
    p.cambian.flatMap((c) => {
      if (reales.calculados.includes(c.antes.id)) return [];
      const { nombre } = c.despues;
      const defecto = clausulaDefectoOracle(c.despues);
      // Con `CHECK (x IS NOT NULL)`, sigue siendo obligatorio hasta quitar la condición.
      const condiciones = c.nulo && c.despues.nulo ? nombresReales(reales, `nn:${c.antes.id}`) : [];
      // Al dejar de numerarse ya pudo perder lo de obligatorio, y repetirlo falla.
      const suelto = c.nulo && c.despues.nulo && c.autoincremento && !condiciones.length;
      const partes = [
        c.tipo && tipoOracle(c.despues),
        c.defecto && (defecto || 'DEFAULT NULL'),
        c.nulo && !condiciones.length && !suelto && (c.despues.nulo ? 'NULL' : 'NOT NULL'),
      ].filter(Boolean);
      return [
        ...(partes.length ? [modificar(p.cambio.despues, nombre, partes.join(' '))] : []),
        ...(suelto ? [siHaceFalta(modificar(p.cambio.despues, nombre, 'NULL'), 1451)] : []),
        ...(condiciones.length
          ? [
              ...condiciones.map(
                (x) => `${enTabla(p.cambio.despues)} DROP CONSTRAINT ${nombreOracle(x)};`,
              ),
              siHaceFalta(modificar(p.cambio.despues, nombre, 'NULL'), 1451),
            ]
          : []),
      ];
    });

  /** Solo se numera un campo por tabla: el que se fue tiene que dejar de hacerlo antes. */
  const soltarNumerado = (p: PlanTabla): string[] => {
    const { agregados, despues } = p.cambio;
    const nuevos = [...agregados, ...p.copian.map((c) => c.despues)];
    const sobran = nuevos.some((c) => c.autoincremento)
      ? plan.sobrantes(p).filter((c) => c.autoincremento)
      : [];
    const dejan = p.cambian.filter(
      (c) => c.autoincremento && !reales.calculados.includes(c.antes.id),
    );
    return [...sobran.map(plan.nombreDe), ...dejan.map((c) => c.despues.nombre)].map((x) =>
      modificar(despues, x, 'DROP IDENTITY'),
    );
  };

  /** Al dejar de numerarse o de ser clave, un campo puede perder también lo de obligatorio. */
  const asegurar = ({ cambio, quitar }: PlanTabla): string[] => {
    const sinClave = quitar.some((x) => x.pieza.clase === 'pk');
    return cambio.antes.campos.flatMap((c) => {
      const queda = cambio.despues.campos.find((x) => x.id === c.id);
      const cambia = plan.tocados.get(c.id);
      if (!queda || queda.nulo || c.nulo || (cambia && copia(cambia))) return [];
      if (!(sinClave && c.pk) && !cambia?.autoincremento) return [];
      return siHaceFalta(modificar(cambio.despues, queda.nombre, 'NOT NULL'), 1442);
    });
  };

  /** El campo nuevo empieza sin exigir valores, porque todavía no los tiene. */
  const copiar = (p: PlanTabla): string[] =>
    p.copian.flatMap(({ antes, despues: c }) => {
      const t = p.cambio.despues;
      const viejo = plan.nombreDe(antes);
      const numerado = c.autoincremento;
      return [
        `${enTabla(t)} ADD (${definicionOracle({ ...c, nulo: !numerado })});`,
        `UPDATE ${nombreOracle(t.nombre)} SET ${nombreOracle(c.nombre)} = ${valorPara(antes, c, nombreOracle(viejo))};`,
        ...(numerado
          ? [
              // Sigue desde el mayor que haya.
              modificar(
                t,
                c.nombre,
                'GENERATED BY DEFAULT ON NULL AS IDENTITY (START WITH LIMIT VALUE)',
              ),
            ]
          : c.nulo
            ? []
            : [modificar(t, c.nombre, 'NOT NULL')]),
        ...(antes.nulo ? [] : [siHaceFalta(modificar(t, viejo, 'NULL'), 1451)]),
      ];
    });

  const ponerPieza = (t: Tabla, { pieza, nombre }: Poner): string => {
    const suyos = plan.lista(t, pieza.campos);
    const con = conNombre(conNombrePropio(nombre));
    switch (pieza.clase) {
      case 'pk':
        return `${enTabla(t)} ADD ${con}PRIMARY KEY ${suyos};`;
      case 'check': {
        const r = t.restricciones.find((x) => x.id === pieza.elemento.id);
        return `${enTabla(t)} ADD ${con}CHECK (${enLineaOracle(r?.expresion.trim() ?? '')});`;
      }
      case 'tipo': {
        const c = t.campos.find((x) => x.id === pieza.elemento.id);
        return c ? `${enTabla(t)} ADD ${con}${comprobacionOracle(c)};` : '';
      }
      case 'disparador':
        return '';
      default: {
        const i = t.indices.find((x) => x.id === pieza.elemento.id);
        const unico = pieza.clase === 'unico';
        // Una clave foránea no puede apuntar a un índice: tiene que ser una restricción.
        if (unico && (!i || indicesConRelacion(plan.despues, t).includes(i))) {
          return `${enTabla(t)} ADD ${con}UNIQUE ${suyos};`;
        }
        const cual = nombre || plan.nombreNuevo('ix', t.nombre, ...plan.nombresDe(t, pieza.campos));
        return `CREATE ${unico ? 'UNIQUE ' : ''}INDEX ${nombreOracle(cual)} ON ${nombreOracle(t.nombre)} ${suyos};`;
      }
    }
  };

  /** Un índice único que ya estaba, y al que ahora apunta una relación, pasa a ser restricción. */
  const conIndiceSuelto = plan.foraneasPoner.flatMap(({ pieza }) => {
    const r = plan.relacion(pieza);
    const destino = cmp.comunes.find((c) => c.antes.id === r?.destino);
    if (!r || !destino) return [];
    const ajenos = new Set(r.pares.map((p) => p.destino));
    const suya = destino.iguales.find(
      ({ nueva }) =>
        nueva.clase === 'unico' &&
        nueva.campos.length === ajenos.size &&
        nueva.campos.every((id) => ajenos.has(id)),
    );
    if (!suya) return [];
    const { llave } = suya.vieja;
    if (!reales.nombres[llave] || reales.restricciones.includes(llave)) return [];
    const con = conNombre(suya.nueva.nombre || (reales.nombres[llave] ?? ''));
    return `${enTabla(destino.despues)} ADD ${con}UNIQUE ${plan.lista(destino.despues, suya.nueva.campos)};`;
  });

  const comentarios = plan.tablas.flatMap(({ cambio, cambian, copian }) => {
    const { despues: t } = cambio;
    return [
      ...(cambio.comentario ? [comentarioOracle(t.comentario, t.nombre)] : []),
      ...cambian
        .filter((c) => c.comentario)
        .map(({ despues: c }) => comentarioOracle(c.comentario, t.nombre, c.nombre)),
      ...[...copian.map((c) => c.despues), ...cambio.agregados]
        .filter((c) => c.comentario)
        .map((c) => comentarioOracle(c.comentario, t.nombre, c.nombre)),
    ];
  });
  const disparadores = [
    ...cmp.nuevas.flatMap((t) => disparadoresOracle(t, plan.usados)),
    ...plan.tablas.flatMap(({ cambio, poner }) => {
      const suyos = poner
        .filter((p) => p.pieza.clase === 'disparador')
        .map((p) => p.pieza.campos[0]);
      const campos = cambio.despues.campos.filter((c) => suyos.includes(c.id));
      return disparadoresOracle({ ...cambio.despues, campos }, plan.usados);
    }),
  ];

  const lineas = (x: string[]) => x.filter(Boolean).join('\n');
  const partes = [
    lineas(plan.objetos.quitar),
    lineas(plan.foraneasQuitar.map((x) => quitarPieza(antesDe(x.pieza.tabla), x))),
    ...plan.tablas.map(({ cambio, quitar }) =>
      lineas(quitar.map((x) => quitarPieza(cambio.antes, x))),
    ),
    lineas(
      plan
        .renombresTablas()
        .map((x) => `ALTER TABLE ${nombreOracle(x.de)} RENAME TO ${nombreOracle(x.a)};`),
    ),
    ...plan.tablas.map((p) =>
      lineas([
        ...plan
          .renombresCampos(p)
          .map(
            (x) =>
              `${enTabla(p.cambio.despues)} RENAME COLUMN ${nombreOracle(x.de)} TO ${nombreOracle(x.a)};`,
          ),
        ...p.cambio.renombrar.map(({ pieza, real, nombre }) =>
          reales.restricciones.includes(pieza.llave)
            ? `${enTabla(p.cambio.despues)} RENAME CONSTRAINT ${nombreOracle(real)} TO ${nombreOracle(nombre)};`
            : `ALTER INDEX ${nombreOracle(real)} RENAME TO ${nombreOracle(nombre)};`,
        ),
      ]),
    ),
    ...cmp.nuevas.map((t) => tablaOracle(plan.despues, t)),
    ...plan.tablas.map((p) =>
      lineas([
        ...soltarNumerado(p),
        ...(p.cambio.agregados.length
          ? [
              `${enTabla(p.cambio.despues)} ADD (\n  ${p.cambio.agregados.map(definicionOracle).join(',\n  ')}\n);`,
            ]
          : []),
        ...alterar(p),
        ...asegurar(p),
        ...copiar(p),
      ]),
    ),
    ...plan.tablas.map(({ cambio, poner }) =>
      lineas(
        poner
          .toSorted((a, b) => Number(b.pieza.clase === 'pk') - Number(a.pieza.clase === 'pk'))
          .map((x) => ponerPieza(cambio.despues, x)),
      ),
    ),
    lineas(
      cmp.nuevas.flatMap((t) =>
        indicesSql(plan.despues, t, plan.usados, {
          nombrar: nombreOracle,
          maximo: BYTES_NOMBRE_ORACLE,
          medir: bytesDeOracle,
          omitir: indicesConRelacion(plan.despues, t),
        }),
      ),
    ),
    lineas([...new Set(conIndiceSuelto)]),
    ...plan.foraneasPoner.map((x) => {
      const f = plan.foranea({ ...x, nombre: conNombrePropio(x.nombre) });
      if (!f) return '';
      const { alBorrar } = f.relacion;
      return `${enTabla(f.origen)}\n  ADD ${conNombre(f.nombre)}${f.sql}${alBorrar === 'NO ACTION' ? '' : `\n  ON DELETE ${alBorrar}`};`;
    }),
    lineas([...cmp.nuevas.flatMap(comentariosOracle), ...comentarios]),
    ...disparadores,
    ...plan.objetos.poner,
  ].filter(Boolean);

  const borrar = [
    ...plan.objetos.borrar,
    ...plan.tablas.flatMap((p) => {
      const sobran = plan.sobrantes(p).map((c) => nombreOracle(plan.nombreDe(c)));
      return sobran.length ? [`${enTabla(p.cambio.despues)} DROP (${sobran.join(', ')});`] : [];
    }),
    ...cmp.borradas.map((t) => `DROP TABLE ${nombreOracle(plan.nombreDe(t))} CASCADE CONSTRAINTS;`),
  ];
  const hay = partes.length > 0 || borrar.length > 0;
  const script = plan.escribir(partes, borrar, {
    antes:
      hay && foto.esquema
        ? [`ALTER SESSION SET CURRENT_SCHEMA = ${nombreOracle(foto.esquema)};`]
        : [],
    numerar: true,
  });
  const ajustes = [
    // Para SQL*Plus, & pide un valor, también en los comentarios.
    script.includes('&') && 'SET DEFINE OFF',
    // Y una línea en blanco cancela la sentencia.
    partes.some((x) => /\n\s*\n/.test(x)) && 'SET SQLBLANKLINES ON',
  ].filter(Boolean);
  return {
    script: ajustes.length ? `${ajustes.join('\n')}\n\n${script}` : script,
    advertencias: plan.advertencias,
    borrar,
    apartados: plan.apartados,
  };
}

/** Ejecuta un cambio, y sigue si Oracle dice que ya estaba así. */
const siHaceFalta = (sql: string, codigo: number) =>
  `BEGIN\n  EXECUTE IMMEDIATE ${citar(sql.replace(/;$/, ''))};\nEXCEPTION WHEN OTHERS THEN\n  IF SQLCODE <> -${codigo} THEN RAISE; END IF;\nEND;\n/`;

/** Una condición que en su script no tenía nombre: hay que buscar el que le puso Oracle. */
const quitarSinNombre = (t: Tabla, campos: string[], condicion?: string) => `BEGIN
  FOR x IN (
    SELECT r.constraint_name AS nombre FROM all_constraints r
    WHERE r.owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND r.constraint_type = 'C'
      AND r.table_name = ${citar(guardadoOracle(t.nombre))} AND r.generated = 'GENERATED NAME'
      AND r.search_condition_vc NOT LIKE '%" IS NOT NULL'
      AND (SELECT LISTAGG(k.column_name, ',') WITHIN GROUP (ORDER BY k.column_name)
        FROM all_cons_columns k WHERE k.owner = r.owner AND k.constraint_name = r.constraint_name
      ) = ${citar(campos.map(guardadoOracle).sort().join(','))}${
        condicion === undefined
          ? ''
          : `\n      AND REGEXP_REPLACE(r.search_condition_vc, '\\s') = ${citar(condicion.replace(/\s/g, ''))}`
      }
  ) LOOP
    EXECUTE IMMEDIATE ${citar(`ALTER TABLE ${nombreOracle(t.nombre)} DROP CONSTRAINT "`)} || x.nombre || '"';
  END LOOP;
END;
/`;

type Familia = 'numero' | 'binario' | 'texto' | 'largo' | 'fecha' | 'duracion' | 'bytes' | 'xml';

function familia({ tipo }: Campo): Familia {
  if (/^(NUMBER|BOOLEAN)$/.test(tipo)) return 'numero';
  if (tipo.startsWith('BINARY_')) return 'binario';
  if (/^(N?CLOB|JSON)$/.test(tipo)) return 'largo';
  if (/CHAR|ENUM/.test(tipo)) return 'texto';
  if (/^(DATE|TIMESTAMP)/.test(tipo)) return 'fecha';
  if (tipo.startsWith('INTERVAL')) return 'duracion';
  return tipo === 'XMLTYPE' ? 'xml' : 'bytes';
}

/** Si Oracle cambia el tipo de un campo con filas. Probado con todos los pares de tipos. */
function directo(antes: Campo, despues: Campo): boolean {
  const [a, b] = [tipoOracle(antes), tipoOracle(despues)];
  if (a === b) return true;
  const [de, hacia] = [familia(antes), familia(despues)];
  if (de !== hacia) return false;
  const medidas = (tipo: string) => (/\(([\d, ]+)/.exec(tipo)?.[1] ?? '').split(',').map(Number);
  if (de === 'numero') {
    if (b === 'NUMBER') return true;
    if (a === 'NUMBER') return false;
    const [[pa = 0, ea = 0], [pb = 0, eb = 0]] = [medidas(a), medidas(b)] as const;
    return eb >= ea && pb - eb >= pa - ea;
  }
  if (de === 'texto') {
    const ancho = (x: string) => /^N/.test(x);
    if (ancho(a) && !ancho(b)) return false;
    // Un CHAR está lleno de espacios, y parece que nunca cabe en uno más corto.
    return !/^N?CHAR/.test(a) || (medidas(b)[0] ?? 0) >= (medidas(a)[0] ?? 0);
  }
  if (de === 'fecha') {
    if (/ZONE/.test(a)) return a.includes('LOCAL') && b === 'DATE';
    if (b === 'DATE') return true;
    if (a === 'DATE') return !b.endsWith('WITH TIME ZONE') || b.includes('LOCAL');
    return !/ZONE/.test(b) && (medidas(b)[0] || 6) >= (medidas(a)[0] || 6);
  }
  // Los que tienen parámetros solo pueden crecer; de los demás no cambia ninguno.
  return antes.tipo === 'RAW' && despues.tipo === 'RAW';
}

/** Lo que había en el campo, escrito para el tipo nuevo sin depender del idioma de la sesión. */
function valorPara(antes: Campo, despues: Campo, nombre: string): string {
  const [de, hacia] = [familia(antes), familia(despues)];
  const numerico = (x: Familia) => x === 'numero' || x === 'binario';
  if (de === hacia && de !== 'texto' && de !== 'bytes' && de !== 'largo') return nombre;
  if (numerico(de) && numerico(hacia)) return nombre;
  const dia = 'YYYY-MM-DD HH24:MI:SS';
  const texto = (() => {
    switch (de) {
      case 'fecha': {
        const zona = antes.tipo.includes('ZONE') ? ' TZH:TZM' : '';
        return `TO_CHAR(${nombre}, '${dia}${antes.tipo === 'DATE' ? '' : `.FF${zona}`}')`;
      }
      case 'texto':
        return /^N?CHAR/.test(antes.tipo) ? `RTRIM(${nombre})` : nombre;
      case 'largo':
        return hacia === 'largo' || hacia === 'xml' ? nombre : `TO_CHAR(${nombre})`;
      case 'bytes':
        // De un BLOB solo salen 2000 bytes: uno más largo detiene el script, en vez de recortarse.
        return antes.tipo === 'BLOB'
          ? `RAWTOHEX(DBMS_LOB.SUBSTR(${nombre}, GREATEST(DBMS_LOB.GETLENGTH(${nombre}), 1), 1))`
          : `RAWTOHEX(${nombre})`;
      case 'xml':
        return `XMLSERIALIZE(CONTENT ${nombre} AS CLOB)`;
      default:
        return `TO_CHAR(${nombre})`;
    }
  })();
  switch (hacia) {
    case 'numero':
    case 'binario':
      return `TO_NUMBER(${de === 'xml' ? `TO_CHAR(${texto})` : texto})`;
    case 'fecha':
      return `TO_TIMESTAMP(${de === 'xml' ? `TO_CHAR(${texto})` : texto}, '${dia}.FF')`;
    case 'duracion':
      return `${despues.tipo.includes('YEAR') ? 'TO_YMINTERVAL' : 'TO_DSINTERVAL'}(${de === 'xml' ? `TO_CHAR(${texto})` : texto})`;
    case 'largo':
      return `${despues.tipo === 'NCLOB' ? 'TO_NCLOB' : 'TO_CLOB'}(${texto})`;
    case 'bytes':
      return de === 'bytes'
        ? nombre
        : `UTL_RAW.CAST_TO_RAW(${de === 'xml' ? `TO_CHAR(${texto})` : texto})`;
    case 'xml':
      return `XMLTYPE(${texto})`;
    case 'texto':
      return texto;
  }
}
