import type {
  Asignacion,
  Campo,
  Consulta,
  Declarada,
  Expr,
  Fuente,
  Modelo,
  Nombre,
  Seleccion,
  Sentencia,
  Tipo,
  Tramo,
} from './modelo.ts';

/** El árbol de ScriptDom, el analizador de T-SQL de Microsoft, como lo da en JSON. */
export interface NodoTsql {
  $type: string;
  startOffset?: number;
  fragmentLength?: number;
  [clave: string]: unknown;
}

const uno = (x: unknown): NodoTsql | undefined =>
  x && typeof x === 'object' && !Array.isArray(x) && '$type' in x ? (x as NodoTsql) : undefined;
const varios = (x: unknown): NodoTsql[] =>
  Array.isArray(x) ? x.flatMap((y) => uno(y) ?? []) : uno(x) ? [x as NodoTsql] : [];
const hijos = (n: NodoTsql): NodoTsql[] => Object.values(n).flatMap(varios);

/** Lo que reciben primero no es un campo: `DATEADD(day, 1, fecha)`. */
const CON_PARTE = /^(DATEADD|DATEDIFF|DATEDIFF_BIG|DATEPART|DATENAME|DATETRUNC|DATE_BUCKET)$/i;

function enGo(sql: string): Tramo {
  const m = /^[ \t]*(GO)\b/im.exec(sql);
  const desde = m ? m.index + m[0].length - 2 : 0;
  return { desde, hasta: desde + 2 };
}

/** Pasa el árbol de un objeto a lo que miran las reglas. */
export function modeloSqlserver(arbol: unknown, sql: string): Modelo | null {
  const lotes = varios(uno(arbol)?.batches);
  const raiz = lotes
    .flatMap((x) => varios(x.statements))
    .find((x) => /^(Create|Alter|CreateOrAlter)(View|Function|Procedure|Trigger)/.test(x.$type));
  if (!raiz) return null;
  const tipos: Tipo[] = [];

  const tramo = (n: NodoTsql): Tramo => {
    const desde = Number(n.startOffset ?? -1);
    if (desde >= 0) return { desde, hasta: desde + Number(n.fragmentLength ?? 0) };
    // Algunos no dicen dónde están, pero lo de adentro sí.
    const suyos = hijos(n)
      .map(tramo)
      .filter((x) => x.desde >= 0);
    return suyos.length
      ? {
          desde: Math.min(...suyos.map((x) => x.desde)),
          hasta: Math.max(...suyos.map((x) => x.hasta)),
        }
      : { desde: -1, hasta: -1 };
  };
  const nombre = (x: unknown): Nombre | undefined => {
    const n = uno(x);
    if (!n) return undefined;
    if (n.identifier) return nombre(n.identifier);
    return {
      ...tramo(n),
      valor: String(n.value ?? ''),
      ...(typeof n.quoteType === 'string' && n.quoteType !== 'NotQuoted' && { citado: true }),
    };
  };
  const partes = (x: unknown): Nombre[] =>
    varios(uno(x)?.identifiers).flatMap((y) => nombre(y) ?? []);
  const nombres = (x: unknown): Nombre[] =>
    varios(x).flatMap((y) =>
      y.$type === 'ColumnReferenceExpression'
        ? (partes(y.multiPartIdentifier).at(-1) ?? [])
        : (nombre(y) ?? []),
    );
  const tipo = (x: unknown): Tipo | undefined => {
    const n = uno(x);
    if (!n) return undefined;
    const suyo: Tipo = {
      ...tramo(n),
      partes: partes(n.name),
      delMotor: n.$type !== 'UserDataTypeReference',
    };
    tipos.push(suyo);
    return suyo;
  };

  const expr = (n: NodoTsql): Expr => {
    const en = tramo(n);
    switch (n.$type) {
      case 'ColumnReferenceExpression': {
        if (n.columnType === 'Wildcard') return { ...en, t: 'estrella' };
        const suyas = partes(n.multiPartIdentifier);
        // `$action`, `$IDENTITY` y las demás que no son de ninguna tabla.
        if (n.columnType !== 'Regular' || !suyas.length || suyas.at(-1)?.valor.startsWith('$'))
          return { ...en, t: 'valor', clase: 'otro' };
        return { ...en, t: 'campo', partes: suyas };
      }
      case 'VariableReference':
        return { ...en, t: 'variable', nombre: String(n.name) };
      case 'IntegerLiteral':
      case 'NumericLiteral':
      case 'RealLiteral':
      case 'MoneyLiteral':
        return { ...en, t: 'valor', clase: 'numero' };
      case 'StringLiteral':
        return { ...en, t: 'valor', clase: 'texto' };
      case 'NullLiteral':
        return { ...en, t: 'valor', clase: 'nulo' };
      case 'ScalarSubquery':
        return { ...en, t: 'subconsulta', q: consulta(n.queryExpression) };
      case 'ExistsPredicate':
        return {
          ...en,
          t: 'subconsulta',
          q: consulta(uno(n.subquery)?.queryExpression),
          existe: true,
        };
      case 'FunctionCall': {
        const suya = nombre(n.functionName);
        const destino = uno(n.callTarget);
        const dadas = varios(n.parameters);
        const conParte = CON_PARTE.test(suya?.valor ?? '');
        const args = dadas.map(
          (x, i): Expr => (conParte && !i ? { ...tramo(x), t: 'valor', clase: 'otro' } : expr(x)),
        );
        const orden = varios(uno(n.withinGroupClause)?.orderByClause).flatMap(deOrden);
        const ventana = uno(n.overClause);
        const deVentana = ventana ? [otro(ventana)] : [];
        const esquema = destino?.$type === 'MultiPartIdentifierCallTarget';
        return {
          ...en,
          t: 'funcion',
          partes: [
            ...(esquema ? partes(destino?.multiPartIdentifier) : []),
            ...(suya ? [suya] : []),
          ],
          args: [
            ...args,
            ...orden,
            ...deVentana,
            ...(destino && !esquema ? hijos(destino).map(expr) : []),
          ],
          cuantos: dadas.length,
          ...(ventana && { ventana: true }),
          ...(destino && !esquema && { metodo: true }),
        };
      }
      case 'SelectStarExpression': {
        const de = partes(n.qualifier).at(-1);
        return { ...en, t: 'estrella', ...(de && { de }) };
      }
      case 'SelectScalarExpression':
        return otro(n);
    }
    if (/DataTypeReference$/.test(n.$type)) {
      tipo(n);
      return { ...en, t: 'valor', clase: 'otro' };
    }
    if (n.$type === 'Identifier' || n.$type === 'SchemaObjectName')
      return { ...en, t: 'valor', clase: 'otro' };
    return otro(n);
  };
  const otro = (n: NodoTsql): Expr => ({
    ...tramo(n),
    t: 'operacion',
    op: [n.$type, n.comparisonType, n.binaryExpressionType, n.unaryExpressionType]
      .filter((x) => typeof x === 'string')
      .join(' '),
    hijos: hijos(n)
      .map(expr)
      .sort((a, b) => a.desde - b.desde),
  });
  const deOrden = (n: NodoTsql): Expr[] =>
    varios(n.orderByElements).flatMap((x) => varios(x.expression).map(expr));

  function fuente(n: NodoTsql, uniones: Expr[]): Fuente[] {
    const en = tramo(n);
    const alias = nombre(n.alias);
    const con = { ...en, ...(alias && { alias }) };
    const columnas = varios(n.columns).flatMap((x) => nombre(x) ?? []);
    const lista = columnas.length ? { columnas } : {};
    switch (n.$type) {
      case 'QualifiedJoin':
      case 'UnqualifiedJoin': {
        const primera = varios(n.firstTableReference).flatMap((x) => fuente(x, uniones));
        const segunda = varios(n.secondTableReference).flatMap((x) => fuente(x, uniones));
        uniones.push(...varios(n.searchCondition).map(expr));
        const aplica = /Apply$/.test(String(n.unqualifiedJoinType ?? ''));
        return [...primera, ...segunda.map((x) => (aplica ? { ...x, lateral: true } : x))];
      }
      case 'JoinParenthesisTableReference':
        return varios(n.join).flatMap((x) => fuente(x, uniones));
      case 'NamedTableReference':
        return [{ ...con, partes: partes(n.schemaObject) }];
      case 'VariableTableReference': {
        const v = uno(n.variable);
        return [{ ...con, partes: v ? [{ ...tramo(v), valor: String(v.name) }] : [], ...lista }];
      }
      case 'QueryDerivedTable':
        return [{ ...con, partes: [], q: consulta(n.queryExpression), ...lista }];
      case 'InlineDerivedTable':
        for (const x of varios(n.rowValues)) uniones.push(...varios(x.columnValues).map(expr));
        return [{ ...con, partes: [], opaca: true, ...lista }];
      case 'SchemaObjectFunctionTableReference':
        return [
          {
            ...con,
            partes: partes(n.schemaObject),
            args: varios(n.parameters).map(expr),
            opaca: true,
            ...lista,
          },
        ];
      default: {
        // PIVOT, OPENJSON, `.nodes()` y lo demás: se sabe cómo se llama, y no qué da.
        const args = varios(n.parameters).map(expr);
        for (const x of varios(n.tableReference).flatMap((y) => fuente(y, uniones))) {
          // Lo que se gira se revisa, aunque no se sepa qué queda.
          if (x.q) args.push({ ...tramo(n), t: 'subconsulta', q: x.q, existe: true });
        }
        return [{ ...con, partes: [], opaca: true, ...(args.length && { args }), ...lista }];
      }
    }
  }

  function seleccion(n: NodoTsql): Seleccion {
    const uniones: Expr[] = [];
    const fuentes = varios(uno(n.fromClause)?.tableReferences).flatMap((x) => fuente(x, uniones));
    const grupo = uno(n.groupByClause);
    const campos = varios(n.selectElements).map((x): Campo => {
      const en = tramo(x);
      if (x.$type === 'SelectSetVariable') {
        const asigna = String(uno(x.variable)?.name ?? '');
        return { ...en, asigna, expr: expr(uno(x.expression) ?? x) };
      }
      if (x.$type === 'SelectStarExpression') return { ...en, expr: expr(x) };
      const alias = nombre(x.columnName);
      return { ...en, expr: expr(uno(x.expression) ?? x), ...(alias && { alias }) };
    });
    return {
      ...tramo(n),
      campos,
      fuentes,
      uniones: [...uniones, ...varios(n.topRowFilter).map(expr)],
      donde: varios(uno(n.whereClause)?.searchCondition).map(expr),
      grupo: grupo ? varios(grupo.groupingSpecifications).flatMap(deGrupo) : null,
      teniendo: varios(uno(n.havingClause)?.searchCondition).map(expr),
      ...(varios(n.windowClause).length && { rara: true }),
    };
  }
  const deGrupo = (n: NodoTsql): Expr[] =>
    n.$type === 'ExpressionGroupingSpecification'
      ? varios(n.expression).map(expr)
      : hijos(n).flatMap(deGrupo);

  function consulta(x: unknown, con: Consulta['con'] = []): Consulta {
    const n = uno(x);
    if (!n) return { desde: -1, hasta: -1, con, partes: [], orden: [] };
    const orden = varios(n.orderByClause).flatMap(deOrden);
    const limitada = !!(n.topRowFilter || n.offsetClause || n.forClause);
    const base = {
      ...tramo(n),
      con,
      orden,
      ...(limitada && { limitada }),
      ...(n.forClause ? { texto: true } : {}),
    };
    if (n.$type === 'QueryParenthesisExpression') {
      const dentro = consulta(n.queryExpression, con);
      return {
        ...dentro,
        orden: [...dentro.orden, ...orden],
        ...((limitada || dentro.limitada) && { limitada: true }),
      };
    }
    if (n.$type === 'BinaryQueryExpression') {
      return {
        ...base,
        partes: [
          ...consulta(n.firstQueryExpression).partes,
          ...consulta(n.secondQueryExpression).partes,
        ],
      };
    }
    return { ...base, partes: [seleccion(n)] };
  }
  const nombradas = (n: NodoTsql): Consulta['con'] =>
    varios(uno(n.withCtesAndXmlNamespaces)?.commonTableExpressions).flatMap((x) => {
      const suyo = nombre(x.expressionName);
      return suyo
        ? [{ nombre: suyo, columnas: nombres(x.columns), q: consulta(x.queryExpression) }]
        : [];
    });
  const deSelect = (n: NodoTsql): Consulta => {
    const q = consulta(n.queryExpression, nombradas(n));
    const crea = partes(n.into).at(-1);
    if (crea && q.partes[0]) q.partes[0].crea = crea;
    return q;
  };

  const deTabla = (x: unknown) => {
    const definida = uno(uno(x)?.definition) ?? uno(x);
    return varios(definida?.columnDefinitions).flatMap((y) => {
      tipo(y.dataType);
      return nombre(y.columnIdentifier) ?? [];
    });
  };
  const declarada = (n: NodoTsql, clase: Declarada['clase'] = 'variable'): Declarada[] => {
    const suyo = nombre(n.variableName);
    if (!suyo) return [];
    const suTipo = tipo(n.dataType);
    const valor = uno(n.value);
    return [
      {
        nombre: suyo,
        clase,
        ...(suTipo && { tipo: suTipo }),
        ...(suTipo && !suTipo.delMotor && { columnas: null }),
        ...(valor && { valor: expr(valor) }),
      },
    ];
  };
  const variableTabla = (x: unknown): Declarada | undefined => {
    const n = uno(x);
    const suyo = nombre(n?.variableName);
    return suyo && { nombre: suyo, clase: 'tabla', columnas: deTabla(n) };
  };

  const asignaciones = (x: unknown): Asignacion[] =>
    varios(x).flatMap((n) => {
      const columna = uno(n.column);
      const valor = uno(n.newValue);
      if (!columna && !valor) return [];
      const v = uno(n.variable);
      return [
        {
          ...tramo(n),
          campo: columna ? expr(columna) : v ? expr(v) : { ...tramo(n), t: 'valor', clase: 'otro' },
          ...(valor && { valor: expr(valor) }),
        },
      ];
    });
  const salidaDe = (n: NodoTsql) => {
    const deUna = [uno(n.outputClause), uno(n.outputIntoClause)].flatMap((x) => x ?? []);
    return {
      salida: deUna.flatMap((x) => varios(x.selectColumns).map(expr)),
      // Sin INTO, las filas van a quien la ejecuta.
      destinos: [] as Expr[],
    };
  };
  const vacia = (n: NodoTsql): Fuente => ({ ...tramo(n), partes: [], opaca: true });
  const deFuente = (x: unknown, n: NodoTsql, uniones: Expr[]) =>
    varios(x).flatMap((y) => fuente(y, uniones))[0] ?? vacia(n);

  const sentencias = (x: unknown): Sentencia[] => varios(x).flatMap(sentencia);
  const lista = (x: unknown): Sentencia[] => sentencias(uno(x)?.statements);

  function sentencia(n: NodoTsql): Sentencia[] {
    const en = tramo(n);
    switch (n.$type) {
      case 'BeginEndBlockStatement':
      case 'BeginEndAtomicBlockStatement':
        return [{ ...en, t: 'bloque', declara: [], dentro: lista(n.statementList) }];
      case 'TryCatchStatement':
        return [
          {
            ...en,
            t: 'otra',
            que: 'TRY',
            valores: [],
            dentro: [...lista(n.tryStatements), ...lista(n.catchStatements)],
          },
        ];
      case 'DeclareVariableStatement':
        return [
          {
            ...en,
            t: 'bloque',
            declara: varios(n.declarations).flatMap((x) => declarada(x)),
            dentro: [],
          },
        ];
      case 'DeclareTableVariableStatement': {
        const suya = variableTabla(n.body);
        return [{ ...en, t: 'bloque', declara: suya ? [suya] : [], dentro: [] }];
      }
      case 'DeclareCursorStatement': {
        const suyo = nombre(n.name);
        const de = uno(uno(n.cursorDefinition)?.select);
        return [
          {
            ...en,
            t: 'bloque',
            declara: suyo
              ? [{ nombre: suyo, clase: 'cursor', ...(de && { q: deSelect(de) }) }]
              : [],
            dentro: [],
          },
        ];
      }
      case 'SetVariableStatement': {
        const v = uno(n.variable);
        const valor = uno(n.expression);
        if (!v) break;
        return [{ ...en, t: 'asignar', destino: expr(v), ...(valor && { valor: expr(valor) }) }];
      }
      case 'SelectStatement':
        return [{ ...en, t: 'consulta', q: deSelect(n) }];
      case 'InsertStatement': {
        const de = uno(n.insertSpecification) ?? n;
        const origen = uno(de.insertSource);
        const ejecuta = uno(origen?.execute);
        const columnas = nombres(de.columns);
        return [
          {
            ...en,
            t: 'insertar',
            con: nombradas(n),
            tabla: deFuente(de.target, de, []),
            columnas: columnas.length ? columnas : null,
            filas: varios(origen?.rowValues).map((x) => varios(x.columnValues).map(expr)),
            ...(origen?.select ? { q: consulta(origen.select) } : {}),
            ...salidaDe(de),
          },
          ...(ejecuta ? ejecutar(ejecuta, en) : []),
        ];
      }
      case 'UpdateStatement':
      case 'DeleteStatement': {
        const de = uno(n.updateSpecification) ?? uno(n.deleteSpecification) ?? n;
        const uniones: Expr[] = [];
        return [
          {
            ...en,
            t: n.$type === 'UpdateStatement' ? 'actualizar' : 'borrar',
            con: nombradas(n),
            tabla: deFuente(de.target, de, uniones),
            fuentes: varios(uno(de.fromClause)?.tableReferences).flatMap((x) => fuente(x, uniones)),
            asigna: asignaciones(de.setClauses),
            donde: [...uniones, ...varios(uno(de.whereClause)?.searchCondition).map(expr)],
            ...salidaDe(de),
          },
        ];
      }
      case 'MergeStatement': {
        const de = uno(n.mergeSpecification) ?? n;
        const uniones: Expr[] = [];
        const acciones = varios(de.actionClauses);
        const alias = nombre(de.tableAlias);
        return [
          {
            ...en,
            t: 'mezclar',
            con: nombradas(n),
            tabla: { ...deFuente(de.target, de, uniones), ...(alias && { alias }) },
            origen: deFuente(de.tableReference, de, uniones),
            donde: [
              ...uniones,
              ...varios(de.searchCondition).map(expr),
              ...acciones.flatMap((x) => varios(x.searchCondition).map(expr)),
            ],
            asigna: acciones.flatMap((x) => asignaciones(uno(x.action)?.setClauses)),
            insertadas: acciones.flatMap((x) => {
              const accion = uno(x.action);
              if (accion?.$type !== 'InsertMergeAction') return [];
              const columnas = nombres(accion.columns);
              return varios(uno(accion.source)?.rowValues).map((y) => ({
                columnas: columnas.length ? columnas : null,
                valores: varios(y.columnValues).map(expr),
              }));
            }),
            salida: salidaDe(de).salida,
          },
        ];
      }
      case 'ReturnStatement': {
        const valor = uno(n.expression);
        return [{ ...en, t: 'devolver', ...(valor && { valor: expr(valor) }) }];
      }
      case 'ExecuteStatement':
        return ejecutar(uno(n.executeSpecification) ?? n, en);
      case 'OpenCursorStatement':
      case 'CloseCursorStatement':
      case 'DeallocateCursorStatement':
      case 'FetchCursorStatement': {
        const suyo = nombre(uno(n.cursor)?.name);
        // Una variable de cursor: `OPEN @c`.
        if (!suyo || suyo.valor.startsWith('@')) return [];
        return [
          {
            ...en,
            t: 'cursor',
            que: n.$type.replace('CursorStatement', '').toUpperCase(),
            nombre: suyo,
            args: [],
            destinos: varios(n.intoVariables).map(expr),
          },
        ];
      }
      case 'CreateTableStatement': {
        const tabla = partes(n.schemaObjectName).at(-1);
        return tabla ? [{ ...en, t: 'crear', tabla, columnas: deTabla(n.definition) }] : [];
      }
      case 'AlterTableAddTableElementStatement':
      case 'AlterTableDropTableElementStatement':
      case 'AlterTableAlterColumnStatement': {
        // Ya no se sabe qué columnas le quedan.
        const tabla = partes(n.schemaObjectName).at(-1);
        return tabla ? [{ ...en, t: 'crear', tabla, columnas: null }] : [];
      }
    }
    // IF, WHILE, PRINT, THROW…: los valores que usan, y las sentencias que llevan adentro.
    const valores: Expr[] = [];
    const dentro: Sentencia[] = [];
    for (const x of hijos(n)) {
      if (/Statement$/.test(x.$type)) dentro.push(...sentencia(x));
      else if (x.$type === 'StatementList') dentro.push(...lista(x));
      else valores.push(expr(x));
    }
    dentro.sort((a, b) => a.desde - b.desde);
    return [
      {
        ...en,
        t: 'otra',
        que: n.$type.replace(/Statement$/, '').toUpperCase(),
        valores,
        dentro,
      },
    ];
  }

  function ejecutar(n: NodoTsql, en: Tramo): Sentencia[] {
    const que = uno(n.executableEntity);
    const guarda = uno(n.variable);
    const args = varios(que?.parameters).flatMap((x) => {
      const valor = uno(x.parameterValue);
      const v = uno(x.variable);
      return valor ? [{ valor: expr(valor), ...(v && { nombre: String(v.name) }) }] : [];
    });
    const antes: Sentencia[] = guarda ? [{ ...en, t: 'asignar', destino: expr(guarda) }] : [];
    if (que?.$type === 'ExecutableStringList') {
      const textos = varios(que.strings).map(expr);
      return [...antes, { ...en, t: 'dinamica', valores: textos, destinos: [] }];
    }
    const de = uno(que?.procedureReference);
    const suyas = partes(uno(de?.procedureReference)?.name);
    if (/^sp_executesql$/i.test(suyas.at(-1)?.valor ?? '')) {
      return [...antes, { ...en, t: 'dinamica', valores: args.map((x) => x.valor), destinos: [] }];
    }
    const deVariable = uno(de?.procedureVariable);
    if (deVariable) {
      const valores = [expr(deVariable), ...args.map((x) => x.valor)];
      return [...antes, { ...en, t: 'dinamica', valores, destinos: [] }];
    }
    return [...antes, { ...en, t: 'llamar', partes: suyas, args }];
  }

  const clase = /View/.test(raiz.$type)
    ? 'vista'
    : /Function/.test(raiz.$type)
      ? 'funcion'
      : /Procedure/.test(raiz.$type)
        ? 'procedimiento'
        : 'trigger';
  const parametros = varios(raiz.parameters).flatMap((x) => declarada(x, 'parametro'));
  const deVista = uno(raiz.selectStatement);
  const devuelve = uno(raiz.returnType);
  const enLinea = devuelve?.$type === 'SelectFunctionReturnType' && uno(devuelve.selectStatement);
  const tabla =
    devuelve?.$type === 'TableValuedFunctionReturnType' &&
    variableTabla(devuelve.declareTableVariableBody);
  const suTipo = tipo(devuelve?.dataType);
  // Los de afuera, sin un BEGIN, también son su cuerpo.
  const cuerpo = lista(raiz.statementList);
  // GO no es del motor: lo entienden los programas donde se pega el script.
  const partida = lotes.length > 1 || lotes.some((x) => Number(x.trailingGoCount ?? 0) > 0);
  return {
    fallos: partida ? [{ ...enGo(sql), mensaje: "Incorrect syntax near 'GO'." }] : [],
    clase,
    columnas: clase === 'vista' ? nombres(raiz.columns) : [],
    ...(deVista ? { consulta: deSelect(deVista) } : {}),
    ...(enLinea ? { consulta: deSelect(enLinea) } : {}),
    parametros,
    ...(devuelve && {
      devuelve: {
        ...(suTipo && { tipo: suTipo }),
        ...((enLinea || tabla) && { filas: true }),
        ...(tabla && { tabla }),
      },
    }),
    cuerpo,
    tipos,
  };
}
