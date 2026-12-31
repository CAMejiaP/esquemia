/**
 * Lo que dice un código, sin el árbol del analizador que lo leyó: cada motor tiene el suyo, y las
 * reglas de nombres son casi las mismas.
 */

/** Dónde está algo en el texto. */
export interface Tramo {
  desde: number;
  hasta: number;
}

export interface Nombre extends Tramo {
  valor: string;
  /** Va entre comillas o corchetes. */
  citado?: boolean;
}

export type Expr = Tramo &
  (
    | { t: 'campo'; partes: Nombre[] }
    /** `*` o `c.*`. */
    | { t: 'estrella'; de?: Nombre }
    | {
        t: 'funcion';
        partes: Nombre[];
        args: Expr[];
        /** Cuántos valores recibe: `args` también trae lo de OVER y WITHIN GROUP. */
        cuantos?: number;
        /** Lleva OVER: no agrupa las filas. */
        ventana?: boolean;
        /** Un método de otra cosa: `x.value('…')`. */
        metodo?: boolean;
      }
    | { t: 'variable'; nombre: string }
    /** `existe` no mira cuántos campos da. */
    | { t: 'subconsulta'; q: Consulta; existe?: boolean }
    | { t: 'valor'; clase: 'numero' | 'texto' | 'nulo' | 'otro' }
    | { t: 'operacion'; op: string; hijos: Expr[] }
  );

export interface Campo extends Tramo {
  expr: Expr;
  alias?: Nombre;
  /** `SELECT @x = …` de SQL Server. */
  asigna?: string;
}

export interface Fuente extends Tramo {
  partes: Nombre[];
  alias?: Nombre;
  /** Una subconsulta, o las columnas que se le ponen a mano. */
  q?: Consulta;
  columnas?: Nombre[];
  /** Una función, un PIVOT y lo demás que no dice qué columnas da. */
  opaca?: boolean;
  /** Lo que recibe la función. */
  args?: Expr[];
  /** Ve las que van antes que ella: APPLY y LATERAL. */
  lateral?: boolean;
}

export interface Seleccion extends Tramo {
  campos: Campo[];
  fuentes: Fuente[];
  /** Las condiciones de los JOIN. */
  uniones: Expr[];
  donde: Expr[];
  grupo: Expr[] | null;
  teniendo: Expr[];
  /** Dónde guarda lo que da: INTO. */
  destinos?: Expr[];
  /** `SELECT … INTO #t`: crea la tabla. */
  crea?: Nombre;
  /** Hay algo que cambia las reglas, como CONNECT BY o MODEL: no se revisan los nombres. */
  rara?: boolean;
}

export interface Consulta extends Tramo {
  con: { nombre: Nombre; columnas: Nombre[]; q: Consulta }[];
  /** Las de un UNION, una por una. */
  partes: Seleccion[];
  orden: Expr[];
  /** Tiene TOP, OFFSET o FOR XML: en SQL Server, entonces sí puede ir ordenada por dentro. */
  limitada?: boolean;
  /** Da un solo texto con todo: FOR JSON y FOR XML. */
  texto?: boolean;
  /** La recorre un ciclo o un cursor: no hace falta que guarde lo que da. */
  ciclo?: boolean;
}

export interface Tipo extends Tramo {
  partes: Nombre[];
  /** El analizador ya lo reconoce como uno del motor. */
  delMotor: boolean;
  /** `cliente.saldo%TYPE` y `cliente%ROWTYPE` de Oracle. */
  de?: 'campo' | 'fila';
}

export interface Declarada {
  nombre: Nombre;
  tipo?: Tipo;
  clase: 'variable' | 'tabla' | 'cursor' | 'excepcion' | 'rutina' | 'tipo' | 'parametro';
  /** Las columnas de una tabla, o las de un registro. Nulo si no se saben. */
  columnas?: Nombre[] | null;
  /** La consulta de un cursor, y lo que recibe. */
  q?: Consulta;
  recibe?: Declarada[];
  /** No se le puede dar otro valor: un parámetro IN, una constante o la variable de un FOR. */
  fija?: boolean;
  /** Tiene lo mismo que una tabla o un cursor: `%ROWTYPE` y `FOR f IN cursor`. */
  como?: Nombre[];
  valor?: Expr;
}

export interface Asignacion extends Tramo {
  campo: Expr;
  valor?: Expr;
  /** `SET (a, b) = (SELECT …)`: cuántos salen de la misma consulta. */
  varios?: number;
}

export type Sentencia = Tramo &
  (
    | { t: 'consulta'; q: Consulta }
    | {
        t: 'insertar';
        con: Consulta['con'];
        tabla: Fuente;
        columnas: Nombre[] | null;
        filas: Expr[][];
        q?: Consulta;
        /** Lo que da: OUTPUT o RETURNING. */
        salida: Expr[];
        destinos: Expr[];
      }
    | {
        t: 'actualizar' | 'borrar';
        con: Consulta['con'];
        tabla: Fuente;
        fuentes: Fuente[];
        asigna: Asignacion[];
        donde: Expr[];
        salida: Expr[];
        destinos: Expr[];
      }
    | {
        t: 'mezclar';
        con: Consulta['con'];
        tabla: Fuente;
        origen: Fuente;
        donde: Expr[];
        asigna: Asignacion[];
        insertadas: { columnas: Nombre[] | null; valores: Expr[] }[];
        salida: Expr[];
      }
    /** `SET @x = 1` y `x := 1`. */
    | { t: 'asignar'; destino: Expr; valor?: Expr }
    /** Otra que usa valores: IF, WHILE, PRINT… */
    | { t: 'otra'; que: string; valores: Expr[]; dentro: Sentencia[] }
    | {
        t: 'bloque';
        declara: Declarada[];
        dentro: Sentencia[];
        /** Es una rutina declarada adentro de otra. */
        de?: 'funcion' | 'procedimiento';
      }
    | { t: 'devolver'; valor?: Expr }
    | { t: 'llamar'; partes: Nombre[]; args: { nombre?: string; valor: Expr }[] }
    /** `RAISE x` y `WHEN x THEN`. */
    | { t: 'lanzar'; nombre: Nombre }
    | { t: 'cursor'; que: string; nombre: Nombre; args: Expr[]; destinos: Expr[] }
    /** Código en un texto: no se puede leer. */
    | { t: 'dinamica'; valores: Expr[]; destinos: Expr[] }
    /** `CREATE TABLE #t`. */
    | { t: 'crear'; tabla: Nombre; columnas: Nombre[] | null }
  );

export interface Modelo {
  clase: 'vista' | 'funcion' | 'procedimiento' | 'trigger' | 'otro';
  /** Los nombres que la vista pone a sus columnas. */
  columnas: Nombre[];
  consulta?: Consulta;
  parametros: Declarada[];
  /** Lo que devuelve: `filas` si es una función que da una tabla. */
  devuelve?: { tipo?: Tipo; filas?: boolean; tabla?: Declarada };
  /** Con qué nombres ve un trigger las filas, si les puso otros: REFERENCING. */
  filas?: { nueva?: Nombre; vieja?: Nombre };
  cuerpo: Sentencia[];
  /** Lo que el analizador deja pasar, y el motor no. */
  fallos: (Tramo & { mensaje: string })[];
  /** Todos los tipos que nombra. */
  tipos: Tipo[];
}

export interface FalloSintaxis {
  mensaje: string;
  linea: number;
  /** Dónde empieza lo que no se entendió, si se sabe. */
  desde?: number;
}

/** Lo que da leer un código con el analizador de su motor. */
export interface LecturaCodigo {
  errores: FalloSintaxis[];
  /** Nulo si no se entendió: con la sintaxis mala, los nombres no dicen nada. */
  modelo: Modelo | null;
}
