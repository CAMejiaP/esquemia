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

/** Un nodo del árbol de ANTLR: una regla de la gramática con lo de adentro, o una palabra. */
export interface NodoPlsql extends Tramo {
  regla: string;
  /** Lo escrito, si es una palabra. */
  texto: string;
  hijos: NodoPlsql[];
}

type N = NodoPlsql;

/** Los de una regla, sin meterse en lo de adentro. */
const de = (n: N | undefined, ...reglas: string[]): N[] =>
  n?.hijos.filter((x) => reglas.includes(x.regla)) ?? [];
const el = (n: N | undefined, ...reglas: string[]): N | undefined => de(n, ...reglas)[0];
/** Si tiene esa palabra a su nivel. */
const tiene = (n: N | undefined, palabra: string) =>
  !!n?.hijos.some((x) => !x.regla && x.texto.toUpperCase() === palabra);
/** El primero de una regla, esté donde esté. */
function dentroDe(n: N | undefined, ...reglas: string[]): N | undefined {
  if (!n) return undefined;
  if (reglas.includes(n.regla)) return n;
  for (const x of n.hijos) {
    const y = dentroDe(x, ...reglas);
    if (y) return y;
  }
  return undefined;
}
const primeraDe = (n: N): string => (n.regla ? (n.hijos[0] ? primeraDe(n.hijos[0]) : '') : n.texto);
const tramo = ({ desde, hasta }: Tramo): Tramo => ({ desde, hasta });
const escrito = (n: N): string => (n.regla ? n.hijos.map(escrito).join('') : n.texto);

/** Pasa el árbol de un objeto a lo que miran las reglas. */
export function modeloOracle(arbol: NodoPlsql): Modelo | null {
  const raiz = dentroDe(
    arbol,
    'create_view',
    'create_function_body',
    'create_procedure_body',
    'create_trigger',
  );
  if (!raiz) return null;
  const tipos: Tipo[] = [];
  const fallos: Modelo['fallos'] = [];
  const falla = (n: Tramo, mensaje: string) => fallos.push({ ...tramo(n), mensaje });
  // Un segundo SELECT, o cualquier otra cosa después de la primera.
  const [, sobra] = arbol.hijos.filter((x) => x.regla);
  // La barra es de SQL*Plus: la entiende el programa donde se pega el script.
  const barra = arbol.hijos.find((x) => !x.regla && x.texto === '/');
  if (barra) falla(barra, 'PLS-00103: Encountered the symbol "/"');
  if (sobra) {
    falla(
      sobra,
      raiz.regla === 'create_view'
        ? 'ORA-03405: End of query reached; no additional text should follow.'
        : `PLS-00103: Encountered the symbol "${primeraDe(sobra)}"`,
    );
  }

  const nombre = (n: N): Nombre => {
    const texto = escrito(n);
    const citado = texto.startsWith('"');
    return {
      ...tramo(n),
      valor: citado ? texto.slice(1, -1) : texto,
      ...(citado && { citado: true }),
    };
  };
  /** Los nombres de `a.b.c`, estén agrupados como estén. */
  const partes = (n: N | undefined): Nombre[] => {
    if (!n) return [];
    if (n.regla === 'id_expression' || n.regla === 'regular_id') return [nombre(n)];
    if (/^(function_argument|partition_extension_clause|link_name|expression)$/.test(n.regla)) {
      return [];
    }
    return n.hijos.flatMap(partes);
  };
  const ultimo = (n: N | undefined): Nombre | undefined => partes(n).at(-1);

  const tipo = (n: N | undefined): Tipo | undefined => {
    if (!n) return undefined;
    const suyo = n.regla === 'type_spec' ? n : dentroDe(n, 'type_spec');
    const nativo = el(suyo, 'datatype') ?? (n.regla === 'datatype' ? n : undefined);
    const llamado = el(suyo, 'type_name');
    const nuevo: Tipo = {
      ...tramo(suyo ?? n),
      partes: partes(llamado),
      delMotor: !!nativo || !llamado,
      ...(/%type$/i.test(escrito(suyo ?? n)) && { de: 'campo' }),
      ...(/%rowtype$/i.test(escrito(suyo ?? n)) && { de: 'fila' }),
    };
    tipos.push(nuevo);
    return nuevo;
  };

  const vacio = (n: Tramo): Expr => ({ ...tramo(n), t: 'valor', clase: 'otro' });

  /** `a.b`, `f(x)`, `t(i).campo`. */
  function elemento(n: N): Expr {
    const suyas: N[] = [];
    const juntar = (x: N) => {
      for (const y of x.hijos) {
        if (y.regla === 'general_element_part') suyas.push(y);
        else if (y.regla === 'general_element') juntar(y);
      }
    };
    if (n.regla === 'general_element_part') suyas.push(n);
    else juntar(n);
    const con = suyas.findIndex((x) => el(x, 'function_argument'));
    const hasta = con < 0 ? suyas : suyas.slice(0, con + 1);
    const nombres = hasta.flatMap((x) => de(x, 'id_expression').map(nombre));
    // `tabla@otra_base`
    if (suyas.some((x) => el(x, 'link_name'))) return vacio(n);
    if (con < 0) return nombres.length ? { ...tramo(n), t: 'campo', partes: nombres } : vacio(n);
    const listas = suyas.flatMap((x) => de(x, 'function_argument'));
    return {
      ...tramo(n),
      t: 'funcion',
      partes: nombres,
      args: listas.flatMap((x) => argumentos(x).map((y) => y.valor)),
      cuantos: argumentos(listas[0] as N).length,
      ...(suyas.length > con + 1 && { metodo: true }),
    };
  }
  /** Los de `(a, b => 2)`. */
  const argumentos = (n: N): { nombre?: string; valor: Expr }[] =>
    de(n, 'argument').map((x) => {
      const suyo = el(x, 'identifier', 'id_expression');
      const valor = el(x, 'expression') ?? x;
      return { valor: expr(valor), ...(suyo && { nombre: nombre(suyo).valor }) };
    });

  function expr(n: N): Expr {
    const en = tramo(n);
    switch (n.regla) {
      case 'general_element':
      case 'general_element_part':
        return elemento(n);
      case 'table_element':
      case 'cursor_name':
      case 'tableview_name':
      case 'variable_name': {
        const deEnlace = el(n, 'bind_variable');
        if (deEnlace) return expr(deEnlace);
        const suyas = partes(n);
        return suyas.length ? { ...en, t: 'campo', partes: suyas } : vacio(n);
      }
      case 'bind_variable': {
        const suya = n.hijos.find((x) => !x.regla)?.texto ?? '';
        const que = suya === ':' ? `:${n.hijos[1]?.texto ?? ''}` : suya;
        const campos = de(n, 'general_element_part').flatMap((x) =>
          de(x, 'id_expression').map(nombre),
        );
        return campos.length
          ? { ...en, t: 'campo', partes: [{ ...en, valor: que }, ...campos] }
          : { ...en, t: 'variable', nombre: que };
      }
      case 'numeric':
      case 'numeric_negative':
        return { ...en, t: 'valor', clase: 'numero' };
      case 'quoted_string':
        return el(n, 'variable_name')
          ? expr(el(n, 'variable_name') as N)
          : { ...en, t: 'valor', clase: 'texto' };
      case 'constant': {
        const unico = n.hijos.length === 1 ? n.hijos[0] : undefined;
        if (unico && /^(numeric|quoted_string)$/.test(unico.regla)) return expr(unico);
        return { ...en, t: 'valor', clase: /^null$/i.test(escrito(n)) ? 'nulo' : 'otro' };
      }
      case 'subquery':
        return { ...en, t: 'subconsulta', q: consulta(n) };
      case 'select_statement':
      case 'select_only_statement':
        return { ...en, t: 'subconsulta', q: consulta(n) };
      case 'quantified_expression': {
        const q = el(n, 'select_only_statement');
        if (q && tiene(n, 'EXISTS')) {
          return { ...en, t: 'subconsulta', q: consulta(q), existe: true };
        }
        break;
      }
      case 'type_spec':
      case 'datatype':
        tipo(n);
        return vacio(n);
      case 'atom':
        // `(SELECT …) UNION (SELECT …)` es una sola consulta.
        if (el(n, 'subquery')) {
          const q = consulta(el(n, 'subquery') as N);
          for (const x of de(n, 'subquery_operation_part')) q.partes.push(...deOperacion(x));
          return { ...en, t: 'subconsulta', q };
        }
        break;
      case 'string_function':
      case 'numeric_function':
      case 'json_function':
      case 'other_function': {
        const primera = n.hijos[0];
        const ventana = n.hijos.some((x) => /^(over_clause|within_or_over_part)$/.test(x.regla));
        const sobre = ventana && !!dentroDe(n, 'over_clause');
        // `c%FOUND`
        if (primera?.regla === 'cursor_name') return expr(primera);
        const suya = primera
          ? { ...tramo(primera), valor: escrito(primera) }
          : { ...en, valor: '' };
        return {
          ...en,
          t: 'funcion',
          partes: [suya],
          args: n.hijos.slice(1).filter(conAlgo).map(expr),
          ...(sobre && { ventana: true }),
        };
      }
      case 'unary_expression':
        // `CASE … END` y lo demás van abajo; `lista.COUNT` es de una colección.
        break;
    }
    const hijos = n.hijos.filter(conAlgo).map(expr);
    const palabras = n.hijos.filter((x) => !x.regla && !/^[(),]$/.test(x.texto));
    if (hijos.length === 1 && !palabras.length) return hijos[0] as Expr;
    if (!hijos.length && n.regla === 'regular_id') return vacio(n);
    return {
      ...en,
      t: 'operacion',
      op: [n.regla, ...palabras.map((x) => x.texto.toUpperCase())].join(' '),
      hijos,
    };
  }
  const conAlgo = (x: N) => !!x.regla && x.hijos.length > 0;

  const deOperacion = (n: N): Seleccion[] =>
    de(n, 'subquery_basic_elements').flatMap((x) => consulta(x).partes);

  const nombradas = (n: N | undefined): Consulta['con'] =>
    de(n, 'with_factoring_clause').flatMap((x) => {
      const suya = el(x, 'subquery_factoring_clause') ?? x;
      const llamada = ultimo(el(suya, 'query_name'));
      const q = el(suya, 'subquery');
      return llamada && q
        ? [{ nombre: llamada, columnas: columnas(el(suya, 'paren_column_list')), q: consulta(q) }]
        : [];
    });
  /** `(a, b, c)`. */
  function columnas(n: N | undefined): Nombre[] {
    if (!n) return [];
    if (n.regla === 'column_name') return ultimo(n) ? [ultimo(n) as Nombre] : [];
    return n.hijos.flatMap(columnas);
  }

  function consulta(n: N): Consulta {
    const q: Consulta = { ...tramo(n), con: [], partes: [], orden: [] };
    const mirar = (x: N) => {
      switch (x.regla) {
        case 'query_block':
          q.partes.push(seleccion(x));
          for (const y of de(x, 'order_by_clause')) q.orden.push(expr(y));
          if (el(x, 'fetch_clause', 'offset_clause')) q.limitada = true;
          return;
        case 'with_clause':
          q.con.push(...nombradas(x));
          return;
        case 'order_by_clause':
          q.orden.push(expr(x));
          return;
        case 'fetch_clause':
        case 'offset_clause':
          q.limitada = true;
          return;
        case 'for_update_clause':
          return;
      }
      for (const y of x.hijos) mirar(y);
    };
    mirar(n);
    return q;
  }

  function seleccion(n: N): Seleccion {
    const uniones: Expr[] = [];
    const lista = el(n, 'selected_list');
    const campos: Campo[] = tiene(lista, '*')
      ? [{ ...tramo(lista as N), expr: { ...tramo(lista as N), t: 'estrella' } }]
      : de(lista, 'select_list_elements').map((x): Campo => {
          const en = tramo(x);
          if (tiene(x, '*')) {
            const suya = ultimo(el(x, 'tableview_name'));
            return { ...en, expr: { ...en, t: 'estrella', ...(suya && { de: suya }) } };
          }
          const deAlias = el(x, 'column_alias');
          const alias = ultimo(deAlias) ?? (deAlias && textoDe(deAlias));
          return {
            ...en,
            expr: expr(el(x, 'expression') ?? x),
            ...(alias && { alias }),
          };
        });
    const fuentes = de(el(el(n, 'from_clause'), 'table_ref_list'), 'table_ref').flatMap((x) =>
      deTabla(x, uniones),
    );
    const grupo = el(n, 'group_by_clause');
    const especial = el(n, 'hierarchical_query_clause', 'model_clause');
    const into = el(n, 'into_clause');
    return {
      ...tramo(n),
      campos,
      fuentes,
      uniones,
      donde: [...de(n, 'where_clause').map(expr), ...de(n, 'hierarchical_query_clause').map(expr)],
      grupo: grupo ? de(grupo, 'group_by_elements').map(expr) : null,
      teniendo: de(grupo, 'having_clause').map(expr),
      ...(into && { destinos: destinosDe(into) }),
      ...((especial?.regla === 'model_clause' ||
        dentroDe(el(n, 'from_clause'), 'pivot_clause', 'unpivot_clause')) && { rara: true }),
    };
  }
  /** Un alias entre comillas simples. */
  const textoDe = (n: N): Nombre => ({
    ...tramo(n),
    valor: escrito(n).replace(/^(as)?'|'$/gi, ''),
  });
  const destinosDe = (n: N | undefined): Expr[] => n?.hijos.filter(conAlgo).map(expr) ?? [];

  function deTabla(n: N, uniones: Expr[]): Fuente[] {
    const primera = de(n, 'table_ref_aux').flatMap((x) => deAuxiliar(x, uniones));
    const demas = de(n, 'join_clause').flatMap((x) => {
      const suyas = de(x, 'table_ref_aux').flatMap((y) => deAuxiliar(y, uniones));
      uniones.push(...de(x, 'join_on_part').map(expr));
      if (
        !el(x, 'join_on_part', 'join_using_part') &&
        !['CROSS', 'NATURAL', 'APPLY'].some((y) => tiene(x, y))
      ) {
        falla(x, 'ORA-02000: missing ON or USING keyword');
      }
      return tiene(x, 'APPLY') ? suyas.map((y) => ({ ...y, lateral: true })) : suyas;
    });
    if (el(n, 'pivot_clause', 'unpivot_clause')) {
      return [...primera, ...demas].map((x) => ({ ...x, opaca: true }));
    }
    return [...primera, ...demas];
  }
  function deAuxiliar(n: N, uniones: Expr[]): Fuente[] {
    const alias = ultimo(el(n, 'table_alias'));
    const dentro = n.hijos.find((x) => /^table_ref_aux_internal/.test(x.regla));
    const junta = el(dentro, 'table_ref');
    if (junta) return deTabla(junta, uniones);
    return [deExpresion(dentroDe(dentro, 'dml_table_expression_clause') ?? n, alias, tramo(n))].map(
      (x) => (dentroDe(dentro, 'pivot_clause', 'unpivot_clause') ? { ...x, opaca: true } : x),
    );
  }
  function deExpresion(n: N, alias: Nombre | undefined, en: Tramo): Fuente {
    const con = { ...en, ...(alias && { alias }) };
    const q = el(n, 'select_statement', 'subquery');
    if (q) {
      return { ...con, partes: [], q: consulta(q), ...(tiene(n, 'LATERAL') && { lateral: true }) };
    }
    const llamada = el(n, 'tableview_name');
    if (llamada && !el(llamada, 'xmltable', 'link_name')) {
      return { ...con, partes: partes(llamada) };
    }
    // `TABLE(f(x))`, XMLTABLE y JSON_TABLE.
    const coleccion = el(n, 'table_collection_expression');
    return {
      ...con,
      partes: [],
      opaca: true,
      lateral: true,
      ...(coleccion && { args: [expr(coleccion)] }),
    };
  }
  const deGeneral = (n: N | undefined, en: Tramo): Fuente => {
    const alias = ultimo(el(n, 'table_alias'));
    const suya = el(n, 'dml_table_expression_clause');
    return suya
      ? deExpresion(suya, alias, tramo(n ?? en))
      : { ...tramo(en), partes: [], opaca: true };
  };

  const parametros = (n: N): Declarada[] =>
    de(n, 'parameter', 'parameter_spec').flatMap((x) => {
      const suyo = ultimo(el(x, 'parameter_name'));
      const deTipo = el(x, 'type_spec');
      const largo = dentroDe(deTipo, 'precision_part');
      if (largo)
        falla(largo, 'PLS-00103: Encountered the symbol "(" when expecting one of the following:');
      if (!deTipo) {
        falla(x, 'PLS-00103: Encountered the symbol ")" when expecting one of the following:');
      }
      return suyo ? [declarada(x, suyo, 'parametro')] : [];
    });
  function declarada(n: N, suyo: Nombre, clase: Declarada['clase']): Declarada {
    const deTipo = el(n, 'type_spec');
    const suTipo = tipo(deTipo);
    const valor = el(n, 'default_value_part');
    return {
      nombre: suyo,
      clase,
      ...(suTipo && { tipo: suTipo }),
      ...(suTipo?.de === 'fila' && { como: suTipo.partes }),
      // De un tipo con nombre o de un %TYPE no se sabe si es un registro.
      ...(suTipo && suTipo.de !== 'fila' && !suTipo.delMotor && { columnas: null }),
      ...(valor && { valor: expr(valor) }),
      ...((clase === 'parametro'
        ? !tiene(n, 'OUT') && !tiene(n, 'INOUT')
        : tiene(n, 'CONSTANT')) && {
        fija: true,
      }),
    };
  }
  /** Lo que va entre el IS y el BEGIN, y las rutinas que se declaran ahí. */
  function declaraciones(n: N[]): { declara: Declarada[]; dentro: Sentencia[] } {
    const declara: Declarada[] = [];
    const dentro: Sentencia[] = [];
    for (const { hijos } of n.flatMap((x) =>
      x.regla === 'declare_spec' ? [x] : de(x, 'declare_spec'),
    )) {
      const [x] = hijos;
      if (!x) continue;
      const suyo = ultimo(el(x, 'identifier'));
      if (!suyo) continue;
      switch (x.regla) {
        case 'variable_declaration':
          declara.push(declarada(x, suyo, 'variable'));
          break;
        case 'exception_declaration':
          declara.push({ nombre: suyo, clase: 'excepcion' });
          break;
        case 'cursor_declaration': {
          const q = el(x, 'select_statement');
          declara.push({
            nombre: suyo,
            clase: 'cursor',
            recibe: parametros(x),
            ...(q ? { q: consulta(q) } : { columnas: null }),
          });
          break;
        }
        case 'type_declaration':
        case 'subtype_declaration': {
          for (const y of de(dentroDe(x, 'record_type_def'), 'field_spec'))
            tipo(el(y, 'type_spec'));
          tipo(el(el(x, 'table_type_def'), 'type_spec'));
          declara.push({ nombre: suyo, clase: 'tipo' });
          break;
        }
        case 'procedure_body':
        case 'function_body': {
          const suyos = parametros(x);
          cierra(x, suyo);
          declara.push({ nombre: suyo, clase: 'rutina', recibe: suyos });
          tipo(el(x, 'type_spec'));
          dentro.push({
            ...tramo(x),
            t: 'bloque',
            declara: suyos,
            dentro: rutina(x),
            de: x.regla === 'function_body' ? 'funcion' : 'procedimiento',
          });
          break;
        }
        case 'procedure_spec':
        case 'function_spec':
          // La de verdad va después.
          break;
      }
    }
    return { declara, dentro };
  }
  const rutina = (n: N): Sentencia[] => {
    const { declara, dentro } = declaraciones(de(n, 'seq_of_declare_specs'));
    return [
      {
        ...tramo(n),
        t: 'bloque',
        declara,
        dentro: [...dentro, ...de(n, 'body').flatMap(cuerpo)],
      },
    ];
  };
  /** `END caso` tiene que decir el nombre de lo que termina. */
  const cierra = (n: N, suyo: Nombre | undefined) => {
    const dicho = ultimo(el(el(n, 'body'), 'label_name'));
    const igual = (x: Nombre) => (x.citado ? x.valor : x.valor.toUpperCase());
    if (dicho && suyo && igual(dicho) !== igual(suyo)) {
      falla(dicho, `PLS-00113: END identifier '${igual(dicho)}' must match '${igual(suyo)}'`);
    }
  };
  /** Lo que va entre BEGIN y END, con sus EXCEPTION. */
  const cuerpo = (n: N): Sentencia[] => [
    ...de(n, 'seq_of_statements').flatMap(lista),
    ...de(n, 'exception_handler').flatMap((x): Sentencia[] => [
      ...de(x, 'exception_name').flatMap((y): Sentencia[] => {
        const suyas = partes(y);
        return suyas.length === 1 && !/^others$/i.test(suyas[0]?.valor ?? '')
          ? [{ ...tramo(y), t: 'lanzar', nombre: suyas[0] as Nombre }]
          : [];
      }),
      ...de(x, 'seq_of_statements').flatMap(lista),
    ]),
  ];
  const lista = (n: N): Sentencia[] =>
    de(n, 'statement').flatMap((x) => {
      const [y] = x.hijos;
      return y ? sentencia(y) : [];
    });
  const salidaDe = (n: N) => {
    const suya = el(n, 'static_returning_clause');
    return {
      salida: de(suya, 'expressions_').map(expr),
      destinos: destinosDe(el(suya, 'into_clause')),
    };
  };

  function sentencia(n: N): Sentencia[] {
    const en = tramo(n);
    switch (n.regla) {
      case 'sql_statement':
      case 'data_manipulation_language_statements':
      case 'cursor_manipulation_statements':
      case 'transaction_control_statements':
      case 'case_statement':
        return n.hijos.filter((x) => x.regla).flatMap(sentencia);
      case 'body':
        return [{ ...en, t: 'bloque', declara: [], dentro: cuerpo(n) }];
      case 'block': {
        const { declara, dentro } = declaraciones(de(n, 'declare_spec'));
        return [
          {
            ...en,
            t: 'bloque',
            declara,
            dentro: [...dentro, ...de(n, 'body').flatMap(cuerpo)],
          },
        ];
      }
      case 'assignment_statement': {
        const destino = el(n, 'general_element', 'bind_variable');
        const valor = el(n, 'expression');
        return destino
          ? [{ ...en, t: 'asignar', destino: expr(destino), ...(valor && { valor: expr(valor) }) }]
          : [];
      }
      case 'select_statement':
        return [{ ...en, t: 'consulta', q: consulta(n) }];
      case 'loop_statement': {
        const ciclo = el(n, 'cursor_loop_param');
        const dentro = de(n, 'seq_of_statements').flatMap(lista);
        const valores = de(n, 'condition').map(expr);
        if (!ciclo) return [{ ...en, t: 'otra', que: 'LOOP', valores, dentro }];
        const indice = ultimo(el(ciclo, 'index_name', 'record_name'));
        const q = el(ciclo, 'select_statement');
        const cursor = el(ciclo, 'cursor_name');
        valores.push(...de(ciclo, 'lower_bound', 'upper_bound', 'expressions_').map(expr));
        const suya: Declarada[] = indice
          ? [
              {
                nombre: indice,
                clase: 'variable',
                ...(q && { q: consulta(q) }),
                ...(cursor && { como: partes(cursor) }),
                fija: true,
              },
            ]
          : [];
        return [
          ...(q
            ? [{ ...tramo(q), t: 'consulta' as const, q: { ...consulta(q), ciclo: true } }]
            : []),
          {
            ...en,
            t: 'bloque',
            declara: suya,
            dentro: [{ ...tramo(ciclo), t: 'otra', que: 'FOR', valores, dentro: [] }, ...dentro],
          },
        ];
      }
      case 'forall_statement': {
        const indice = ultimo(el(n, 'index_name'));
        return [
          {
            ...en,
            t: 'otra',
            que: 'FORALL',
            valores: de(n, 'bounds_clause').map(expr),
            dentro: [],
          },
          {
            ...en,
            t: 'bloque',
            declara: indice ? [{ nombre: indice, clase: 'variable', fija: true }] : [],
            dentro: de(n, 'data_manipulation_language_statements', 'execute_immediate').flatMap(
              sentencia,
            ),
          },
        ];
      }
      case 'raise_statement': {
        const suyas = partes(el(n, 'exception_name'));
        return suyas.length === 1 ? [{ ...en, t: 'lanzar', nombre: suyas[0] as Nombre }] : [];
      }
      case 'return_statement': {
        const valor = el(n, 'expression');
        return [{ ...en, t: 'devolver', ...(valor && { valor: expr(valor) }) }];
      }
      case 'call_statement': {
        const nombres = de(n, 'routine_name').flatMap(partes);
        const args = de(n, 'function_argument').flatMap(argumentos);
        return nombres.length ? [{ ...en, t: 'llamar', partes: nombres, args }] : [];
      }
      case 'execute_immediate':
        return [
          {
            ...en,
            t: 'dinamica',
            valores: de(n, 'expression', 'using_clause').map(expr),
            destinos: destinosDe(el(n, 'into_clause')),
          },
        ];
      case 'close_statement':
      case 'open_statement':
      case 'fetch_statement': {
        const suyo = partes(el(n, 'cursor_name'));
        const llamado = suyo[0];
        if (!llamado || suyo.length > 1) return [];
        return [
          {
            ...en,
            t: 'cursor',
            que: n.regla.replace('_statement', '').toUpperCase(),
            nombre: llamado,
            args: de(n, 'expressions_').map(expr),
            destinos: de(n, 'variable_or_collection').map(expr),
          },
        ];
      }
      case 'open_for_statement': {
        const q = el(n, 'select_statement');
        const valores = de(n, 'variable_name', 'expression', 'using_clause').map(expr);
        if (!q) return [{ ...en, t: 'dinamica', valores, destinos: [] }];
        return [
          { ...en, t: 'otra', que: 'OPEN FOR', valores, dentro: [] },
          { ...tramo(q), t: 'consulta', q: { ...consulta(q), ciclo: true } },
        ];
      }
      case 'insert_statement': {
        const una = el(n, 'single_table_insert');
        if (!una) {
          const q = dentroDe(n, 'select_statement');
          return q ? [{ ...en, t: 'consulta', q: { ...consulta(q), ciclo: true } }] : [];
        }
        const into = el(una, 'insert_into_clause');
        const lista = columnas(el(into, 'paren_column_list'));
        const valores = el(una, 'values_clause');
        const dadas = el(valores, 'expressions_');
        const q = el(una, 'select_statement');
        return [
          {
            ...en,
            t: 'insertar',
            con: [],
            tabla: deGeneral(el(into, 'general_table_ref'), into ?? n),
            columnas: lista.length ? lista : null,
            filas: dadas ? [de(dadas, 'expression').map(expr)] : [],
            ...(q && { q: consulta(q) }),
            ...salidaDe(una),
          },
        ];
      }
      case 'update_statement':
      case 'delete_statement':
        return [
          {
            ...en,
            t: n.regla === 'update_statement' ? 'actualizar' : 'borrar',
            con: [],
            tabla: deGeneral(el(n, 'general_table_ref'), n),
            fuentes: [],
            asigna: de(el(n, 'update_set_clause'), 'column_based_update_set_clause').flatMap(
              asignacion,
            ),
            donde: de(n, 'where_clause').map(expr),
            ...salidaDe(n),
          },
        ];
      case 'merge_statement': {
        const [tabla, origen] = de(n, 'selected_tableview').map((x) =>
          deExpresion(x, ultimo(el(x, 'table_alias')), tramo(x)),
        );
        if (!tabla || !origen) return [];
        const cambia = el(n, 'merge_update_clause');
        const agrega = el(n, 'merge_insert_clause');
        const dadas = el(el(agrega, 'values_clause'), 'expressions_');
        const lista = columnas(el(agrega, 'paren_column_list'));
        return [
          {
            ...en,
            t: 'mezclar',
            con: [],
            tabla,
            origen,
            donde: [
              ...de(n, 'condition').map(expr),
              ...de(cambia, 'where_clause', 'merge_update_delete_part').map(expr),
              ...de(agrega, 'where_clause').map(expr),
            ],
            asigna: de(cambia, 'merge_element').flatMap(asignacion),
            insertadas: dadas
              ? [
                  {
                    columnas: lista.length ? lista : null,
                    valores: de(dadas, 'expression').map(expr),
                  },
                ]
              : [],
            salida: [],
          },
        ];
      }
    }
    // IF, CASE, EXIT WHEN, PIPE ROW y las demás.
    const valores: Expr[] = [];
    const dentro: Sentencia[] = [];
    const mirar = (x: N) => {
      for (const y of x.hijos) {
        if (y.regla === 'seq_of_statements') dentro.push(...lista(y));
        else if (/^(condition|expression)$/.test(y.regla)) valores.push(expr(y));
        else if (!/label/.test(y.regla)) mirar(y);
      }
    };
    mirar(n);
    return [
      { ...en, t: 'otra', que: n.regla.replace('_statement', '').toUpperCase(), valores, dentro },
    ];
  }
  const asignacion = (n: N): Asignacion[] => {
    const valor = el(n, 'expression', 'subquery');
    const lista = columnas(el(n, 'paren_column_list'));
    const campo = el(n, 'column_name');
    // `SET (a, b) = (SELECT …)`: los dos salen de la misma consulta.
    const suyos: Expr[] = campo
      ? [{ ...tramo(campo), t: 'campo', partes: partes(campo) }]
      : lista.map((x) => ({ ...tramo(x), t: 'campo', partes: [x] }));
    return suyos.map((x, i) => ({
      ...tramo(n),
      campo: x,
      ...(valor && !i && { valor: expr(valor) }),
      ...(lista.length && { varios: lista.length }),
    }));
  };

  if (raiz.regla === 'create_view') {
    const q = el(raiz, 'select_only_statement');
    const alias = de(el(el(raiz, 'view_options'), 'view_alias_constraint'), 'table_alias');
    return {
      clase: 'vista',
      columnas: alias.flatMap((x) => ultimo(x) ?? []),
      ...(q && { consulta: consulta(q) }),
      parametros: [],
      cuerpo: [],
      tipos,
      fallos,
    };
  }
  if (raiz.regla === 'create_trigger') {
    const deCuerpo = el(raiz, 'trigger_body');
    const bloque = el(deCuerpo, 'trigger_block');
    const compuesto = el(deCuerpo, 'compound_trigger_block');
    const cuando = el(raiz, 'trigger_when_clause');
    const cuerpoDe = (): Sentencia[] => {
      if (bloque) {
        const { declara, dentro } = declaraciones(
          de(bloque, 'declare_spec', 'seq_of_declare_specs'),
        );
        return [
          {
            ...tramo(bloque),
            t: 'bloque',
            declara,
            dentro: [...dentro, ...de(bloque, 'body').flatMap(cuerpo)],
          },
        ];
      }
      if (!compuesto) return [];
      const { declara, dentro } = declaraciones(de(compuesto, 'seq_of_declare_specs'));
      const partes = de(compuesto, 'timing_point_section').flatMap((x) => {
        const suyo = el(x, 'tps_block');
        const deParte = declaraciones(de(suyo, 'declare_spec', 'seq_of_declare_specs'));
        return suyo
          ? [
              {
                ...tramo(suyo),
                t: 'bloque' as const,
                declara: deParte.declara,
                dentro: [...deParte.dentro, ...de(suyo, 'body').flatMap(cuerpo)],
              },
            ]
          : [];
      });
      return [{ ...tramo(compuesto), t: 'bloque', declara, dentro: [...dentro, ...partes] }];
    };
    const otras = dentroDe(raiz, 'referencing_clause');
    const conOtroNombre = (cual: string) =>
      ultimo(
        el(
          de(otras, 'referencing_element').find((x) => tiene(x, cual)),
          'column_alias',
        ),
      );
    const [nueva, vieja] = [conOtroNombre('NEW'), conOtroNombre('OLD')];
    if (bloque) cierra(bloque, ultimo(el(raiz, 'trigger_name')));
    return {
      clase: 'trigger',
      ...(otras && { filas: { ...(nueva && { nueva }), ...(vieja && { vieja }) } }),
      columnas: [],
      parametros: [],
      cuerpo: [
        ...(cuando
          ? [
              {
                ...tramo(cuando),
                t: 'otra' as const,
                que: 'WHEN',
                valores: de(cuando, 'condition').map(expr),
                dentro: [],
              },
            ]
          : []),
        ...cuerpoDe(),
      ],
      tipos,
      fallos,
    };
  }
  const suTipo = tipo(el(raiz, 'type_spec'));
  cierra(raiz, ultimo(el(raiz, 'function_name', 'procedure_name')));
  const declare = raiz.hijos.find((x) => !x.regla && /^declare$/i.test(x.texto));
  if (declare) {
    falla(
      declare,
      'PLS-00103: Encountered the symbol "DECLARE" when expecting one of the following:',
    );
  }
  return {
    clase: raiz.regla === 'create_function_body' ? 'funcion' : 'procedimiento',
    columnas: [],
    parametros: parametros(raiz),
    ...(raiz.regla === 'create_function_body' && {
      devuelve: {
        ...(suTipo && { tipo: suTipo }),
        ...(tiene(raiz, 'PIPELINED') && { filas: true }),
      },
    }),
    cuerpo: rutina(raiz),
    tipos,
    fallos,
  };
}
