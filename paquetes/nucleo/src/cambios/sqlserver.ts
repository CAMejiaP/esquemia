import { type Campo, opcionesBase, type Tabla } from '../diagrama.ts';
import { indicesSql } from '../generar-comun.ts';
import { tr } from '../idioma.ts';
import {
  clausulaDefectoSqlserver,
  comentarioSqlserver,
  comentariosSqlserver,
  comprobacionSqlserver,
  definicionSqlserver,
  disparadoresSqlserver,
  LARGO_NOMBRE_SQLSERVER,
  lugarSqlserver,
  nombreSqlserver,
  sinNulos,
  sinVariables,
  tablaSqlserver,
  textoSqlserver,
  tipoSqlserver,
} from '../sqlserver.ts';
import { indicePostgres } from '../tipos-postgres.ts';
import type { CambioCampo, Comparacion } from './comparar.ts';
import type { Pieza } from './piezas.ts';
import {
  detalleDe,
  Plan,
  type PlanTabla,
  type Poner,
  type Quitar,
  type ScriptCambios,
} from './plan.ts';

/** Los nombres que inventa SQL Server, que no hace falta conservar. */
const INVENTADO = /^(PK|UQ|CK|DF|FK)__.+__[0-9A-F]{8,16}$/;

/**
 * SQL Server no cambia un campo mientras algo lo use: se quita lo que estorba, se cambia, y se
 * vuelve a poner. Todo va en una transacción.
 */
export function cambiosSqlserver(cmp: Comparacion): ScriptCambios {
  const { foto } = cmp;
  const { reales } = foto;
  const esquema = foto.esquema || 'dbo';
  const nombrarTabla = (nombre: string) =>
    `${esquema === 'dbo' ? '' : `${nombreSqlserver(esquema)}.`}${nombreSqlserver(nombre)}`;
  const otroNombre = new Set(cmp.comunes.filter((c) => c.nombre).map((c) => c.antes.id));
  const copia = (c: CambioCampo) =>
    (c.autoincremento && !c.despues.autoincremento) || !directo(c.antes, c.despues);
  const tablaDe = (id: string) => foto.contenido.tablas.find((t) => t.id === id);

  /** Un único que admite filas sin valor es un índice aunque en el diagrama sea del campo. */
  const esIndice = (p: Pieza) =>
    p.clase === 'indice' || (p.clase === 'unico' && !reales.restricciones.includes(p.llave));

  const plan = new Plan(cmp, {
    nombrar: nombreSqlserver,
    nombrarTabla,
    maximo: LARGO_NOMBRE_SQLSERVER,
    largo: (campo) => `LEN(${campo})`,
    busca: (p) => p.clase !== 'disparador',
    copia,
    estorba: (p, tocados) => {
      const deja = (c: CambioCampo) => c.autoincremento && c.antes.autoincremento;
      const cambia = (id: string) => {
        const c = tocados.get(id);
        return !!c && (c.nombre || c.tipo || c.nulo || deja(c));
      };
      const guarda = (id: string) => {
        const c = tocados.get(id);
        return !!c && (c.tipo || c.nulo || deja(c));
      };
      const t = tablaDe(p.tabla);
      if (p.clase === 'disparador') {
        // Copiar un campo cambia sus filas, y eso no debe mover sus fechas.
        const suya = cmp.comunes.find((c) => c.antes.id === p.tabla);
        if (suya?.campos.some(copia)) return true;
        // Lo que ejecuta dice los nombres de la tabla, del campo y de la clave.
        const suyos = [...p.campos, ...(t?.campos.filter((c) => c.pk).map((c) => c.id) ?? [])];
        return otroNombre.has(p.tabla) || suyos.some(cambia);
      }
      if (p.clase === 'check' || p.clase === 'tipo') return p.campos.some(cambia);
      if (p.clase === 'fk' || p.clase === 'pk') return p.campos.some(guarda);
      const i = t?.indices.find((x) => x.id === p.elemento.id);
      const conDonde = i ? !!indicePostgres(i).donde.trim() : false;
      const conCondicion = conDonde || (p.clase === 'unico' && esIndice(p));
      // No se sabe qué campos lleva en INCLUDE. Y con un índice con condición, SQL Server no cambia
      // ningún campo de la tabla.
      if (conCondicion || /INCLUDE/.test(reales.detalles[detalleDe(p)] ?? '')) {
        if (t?.campos.some((c) => guarda(c.id))) return true;
      }
      if (conDonde) return !!t?.campos.some((c) => cambia(c.id));
      // Un único que deja repetir las filas sin valor las nombra en su condición.
      return p.campos.some(p.clase === 'unico' ? cambia : guarda);
    },
  });
  plan.revisar();
  plan.revisarBorrados();
  for (const { cambian, copian, cambio } of plan.tablas) {
    for (const c of [...cambian, ...copian]) {
      if (!c.autoincremento || !c.despues.autoincremento) continue;
      plan.advertir(
        tr(
          '{campo} empieza a numerarse solo, y {motor} no lo permite en un campo que ya existe: el script no lo cambia.',
          { campo: `${cambio.antes.nombre}.${c.antes.nombre}`, motor: 'SQL Server' },
        ),
      );
    }
  }

  const enTabla = (nombre: string) => `ALTER TABLE ${nombrarTabla(nombre)}`;
  /** Una sentencia aparte, para lo que nombra campos que al empezar el script todavía no están. */
  const aparte = (sql: string) => `EXEC(${textoSqlserver(sql)});`;
  const nombreParaVolver = (nombre: string) => (INVENTADO.test(nombre) ? '' : nombre);
  const conNombre = (nombre: string) => nombre && `CONSTRAINT ${nombreSqlserver(nombre)} `;

  let busca = false;
  const buscar = (t: Tabla, vista: string, donde: string) => {
    busca = true;
    const orden = textoSqlserver(`${enTabla(t.nombre)} DROP CONSTRAINT `);
    const tabla = `OBJECT_ID(${textoSqlserver(nombrarTabla(t.nombre))})`;
    return `SET @orden = (SELECT TOP 1 ${orden} + QUOTENAME(x.name) FROM sys.${vista} x WHERE x.parent_object_id = ${tabla} AND ${donde});\nEXEC(@orden);`;
  };
  const columna = (t: Tabla, campo: string) =>
    `COLUMNPROPERTY(OBJECT_ID(${textoSqlserver(nombrarTabla(t.nombre))}), ${textoSqlserver(campo)}, 'ColumnId')`;

  const quitarPieza = (t: Tabla, { pieza, nombre, restriccion }: Quitar): string => {
    if (pieza.clase === 'disparador') return `DROP TRIGGER ${nombrarTabla(nombre)};`;
    if (nombre) {
      const deTabla = restriccion || /^(pk|check|tipo|fk)$/.test(pieza.clase);
      return deTabla && !esIndice(pieza)
        ? `${enTabla(t.nombre)} DROP CONSTRAINT ${nombreSqlserver(nombre)};`
        : `DROP INDEX ${nombreSqlserver(nombre)} ON ${nombrarTabla(t.nombre)};`;
    }
    const [campo = ''] = plan.nombresDe(t, pieza.campos);
    switch (pieza.clase) {
      case 'pk':
        return buscar(t, 'key_constraints', `x.type = 'PK'`);
      case 'check': {
        // SQL Server guarda la condición con otros corchetes, paréntesis y espacios.
        const { expresion = '' } = t.restricciones.find((x) => x.id === pieza.elemento.id) ?? {};
        const sinAdornos = [...'[]() '].reduce(
          (x, letra) => `REPLACE(${x}, N'${letra}', N'')`,
          'x.definition',
        );
        const suya = textoSqlserver(expresion.replace(/[[\]()\s]/g, ''));
        // Si no aparece, mejor parar antes de cambiar nada que dejarla puesta sin decirlo.
        const falta = textoSqlserver(
          tr('No se encontró la condición {condicion} de {tabla}.', {
            condicion: expresion.slice(0, 500),
            tabla: t.nombre,
          }),
        );
        return buscar(t, 'check_constraints', `${sinAdornos} = ${suya}`).replace(
          '\nEXEC(@orden);',
          () => `\nIF @orden IS NULL THROW 50000, ${falta}, 1;\nEXEC(@orden);`,
        );
      }
      case 'tipo':
        return buscar(t, 'check_constraints', `x.parent_column_id = ${columna(t, campo)}`);
      case 'fk':
        return buscar(
          t,
          'foreign_keys',
          `EXISTS (SELECT 1 FROM sys.foreign_key_columns c WHERE c.constraint_object_id = x.object_id AND c.parent_column_id = ${columna(t, campo)})`,
        );
      default:
        return buscar(
          t,
          'key_constraints',
          `x.type = 'UQ' AND NOT EXISTS (SELECT 1 FROM sys.index_columns c WHERE c.object_id = x.parent_object_id AND c.index_id = x.unique_index_id AND c.column_id <> ${columna(t, campo)})`,
        );
    }
  };

  const conDefecto = (c: Campo) =>
    c.porDefecto !== null || reales.nombres[`df:${c.id}`] !== undefined;
  const quitarDefecto = (t: Tabla, c: Campo): string => {
    const nombre = reales.nombres[`df:${c.id}`];
    return nombre
      ? `${enTabla(t.nombre)} DROP CONSTRAINT ${nombreSqlserver(nombre)};`
      : buscar(t, 'default_constraints', `x.parent_column_id = ${columna(t, c.nombre)}`);
  };
  /** El valor por defecto estorba para cambiar el tipo, aunque siga siendo el mismo. */
  const sueltaDefecto = (c: CambioCampo) => conDefecto(c.antes) && (c.defecto || c.tipo);

  const alterar = (p: PlanTabla): string[] => {
    const { despues } = p.cambio;
    const tabla = enTabla(despues.nombre);
    return p.cambian.flatMap((c) => {
      if (reales.calculados.includes(c.antes.id)) return [];
      const nombre = nombreSqlserver(c.despues.nombre);
      const partes: string[] = [];
      if (c.tipo || c.nulo) {
        const crudo = reales.tipos[c.antes.id];
        const tipo = c.tipo || !crudo ? tipoSqlserver(c.despues) : crudo;
        const colacion = /char|enum|json|text/.test(c.despues.tipo)
          ? (reales.colaciones[c.antes.id] ?? '')
          : '';
        partes.push(
          `${tabla} ALTER COLUMN ${nombre} ${tipo} ${colacion && `${colacion} `}${c.despues.nulo ? 'NULL' : 'NOT NULL'};`,
        );
      }
      const defecto = clausulaDefectoSqlserver(c.despues);
      if (defecto && (c.defecto || c.tipo)) {
        const suyo = nombreParaVolver(reales.nombres[`df:${c.antes.id}`] ?? '');
        partes.push(`${tabla} ADD ${conNombre(suyo)}${defecto} FOR ${nombre};`);
      }
      return partes;
    });
  };

  /** El campo nuevo empieza sin exigir valores, porque todavía no los tiene. */
  const copiar = (p: PlanTabla): string[] => {
    const { despues } = p.cambio;
    const tabla = nombrarTabla(despues.nombre);
    return p.copian.flatMap(({ antes, despues: c }) => {
      const viejo = nombreSqlserver(plan.nombreDe(antes));
      const nombre = nombreSqlserver(c.nombre);
      const tipo = tipoSqlserver(c);
      const valor =
        directo(antes, c) || /char/.test(antes.tipo) ? viejo : `CONVERT(nvarchar(max), ${viejo})`;
      return [
        `ALTER TABLE ${tabla} ADD ${definicionSqlserver({ ...c, nulo: true, autoincremento: false })};`,
        aparte(`UPDATE ${tabla} SET ${nombre} = CONVERT(${tipo}, ${valor});`),
        ...(c.nulo ? [] : [`ALTER TABLE ${tabla} ALTER COLUMN ${nombre} ${tipo} NOT NULL;`]),
        ...(antes.nulo || antes.autoincremento
          ? []
          : [
              `ALTER TABLE ${tabla} ALTER COLUMN ${viejo} ${reales.tipos[antes.id] ?? tipoSqlserver(antes)} NULL;`,
            ]),
      ];
    });
  };

  /** Solo se numera un campo por tabla: el que se fue guarda sus valores en uno común. */
  const soltarNumerado = (p: PlanTabla): string[] => {
    const { despues, agregados } = p.cambio;
    const viejo =
      agregados.some((c) => c.autoincremento) && plan.sobrantes(p).find((c) => c.autoincremento);
    if (!viejo) return [];
    const nombre = plan.nombreDe(viejo);
    const paso = plan.nombreNuevo(nombre, 'valores');
    const [de, a] = [nombreSqlserver(nombre), nombreSqlserver(paso)];
    return [
      `${enTabla(despues.nombre)} ADD ${a} ${reales.tipos[viejo.id] ?? tipoSqlserver(viejo)} NULL;`,
      aparte(`UPDATE ${nombrarTabla(despues.nombre)} SET ${a} = ${de};`),
      `${enTabla(despues.nombre)} DROP COLUMN ${de};`,
      renombrar(`${conEsquema(despues.nombre)}.${a}`, nombre, 'COLUMN'),
    ];
  };

  const ponerPieza = (t: Tabla, { pieza, nombre }: Poner): string => {
    const suyos = plan.lista(t, pieza.campos);
    const suyo = conNombre(nombreParaVolver(nombre));
    switch (pieza.clase) {
      case 'pk':
        // Si un campo deja de ser opcional aquí mismo, SQL Server solo lo ve en otra sentencia.
        return pieza.campos.some((id) => plan.tocados.has(id))
          ? aparte(`${enTabla(t.nombre)} ADD ${suyo}PRIMARY KEY ${suyos}`)
          : `${enTabla(t.nombre)} ADD ${suyo}PRIMARY KEY ${suyos};`;
      case 'check': {
        const r = t.restricciones.find((x) => x.id === pieza.elemento.id);
        return aparte(
          `${enTabla(t.nombre)} ADD ${suyo}CHECK (${sinVariables(r?.expresion ?? '')})`,
        );
      }
      case 'tipo': {
        const c = t.campos.find((x) => x.id === pieza.elemento.id);
        return c ? aparte(`${enTabla(t.nombre)} ADD ${suyo}${comprobacionSqlserver(c)}`) : '';
      }
      case 'disparador':
        return '';
      default: {
        const i = t.indices.find((x) => x.id === pieza.elemento.id);
        const sinValor = pieza.clase === 'unico' ? sinNulos(plan.despues, t)(pieza.campos) : '';
        if (!i && pieza.clase === 'unico' && !sinValor) {
          return `${enTabla(t.nombre)} ADD ${suyo}UNIQUE ${suyos};`;
        }
        const donde = sinVariables(i ? indicePostgres(i).donde : '') || sinValor;
        const prefijo = pieza.clase === 'unico' ? 'uq' : 'ix';
        const cual =
          nombreParaVolver(nombre) ||
          plan.nombreNuevo(prefijo, t.nombre, ...plan.nombresDe(t, pieza.campos));
        const sql = `CREATE ${pieza.clase === 'unico' ? 'UNIQUE ' : ''}INDEX ${nombreSqlserver(cual)} ON ${nombrarTabla(t.nombre)} ${suyos}`;
        return donde ? aparte(`${sql} WHERE ${donde}`) : `${sql};`;
      }
    }
  };

  const comentarios = plan.tablas.flatMap(({ cambio, cambian, copian }) => {
    const { antes, despues: t } = cambio;
    const cambiar = (viejo: string, nuevo: string, campo = '') => [
      ...(viejo
        ? [
            `EXEC sp_dropextendedproperty N'MS_Description',\n  ${lugarSqlserver(t.nombre, campo, esquema)};`,
          ]
        : []),
      ...(nuevo ? [comentarioSqlserver(nuevo, t.nombre, campo, esquema)] : []),
    ];
    return [
      ...(cambio.comentario ? cambiar(antes.comentario, t.comentario) : []),
      ...cambian
        .filter((c) => c.comentario)
        .flatMap((c) => cambiar(c.antes.comentario, c.despues.comentario, c.despues.nombre)),
      ...[...copian.map((c) => c.despues), ...cambio.agregados].flatMap((c) =>
        cambiar('', c.comentario, c.nombre),
      ),
    ];
  });
  const disparadores = [
    ...cmp.nuevas.flatMap((t) => disparadoresSqlserver(t, plan.usados, nombrarTabla)),
    ...plan.tablas.flatMap(({ cambio, poner }) => {
      const suyos = poner
        .filter((p) => p.pieza.clase === 'disparador')
        .map((p) => p.pieza.campos[0]);
      const campos = cambio.despues.campos.map((c) =>
        suyos.includes(c.id) || !c.postgres ? c : { ...c, postgres: undefined },
      );
      return disparadoresSqlserver({ ...cambio.despues, campos }, plan.usados, nombrarTabla);
    }),
  ];

  const lineas = (x: string[]) => x.filter(Boolean).join('\n');
  const antesDe = (id: string) => plan.tablaAntes(id) as Tabla;
  const renombrar = (de: string, a: string, clase = '') =>
    `EXEC sp_rename ${textoSqlserver(de)}, ${textoSqlserver(a)}${clase && `, N'${clase}'`};`;
  const conEsquema = (nombre: string) => `${nombreSqlserver(esquema)}.${nombreSqlserver(nombre)}`;
  const partes = [
    lineas(plan.objetos.quitar),
    lineas([
      ...plan.foraneasQuitar.map((x) => quitarPieza(antesDe(x.pieza.tabla), x)),
      ...plan.tablas.flatMap(({ cambio: { antes }, quitar, cambian }) => [
        // Una clave agrupada va al final: quitarla antes obliga a rehacer los demás índices.
        ...quitar
          .toSorted((a, b) => Number(a.pieza.clase === 'pk') - Number(b.pieza.clase === 'pk'))
          .map((x) => quitarPieza(antes, x)),
        ...cambian.filter(sueltaDefecto).map((c) => quitarDefecto(antes, c.antes)),
      ]),
      ...plan.tablas.flatMap(({ cambio: { antes }, copian }) =>
        copian.filter((c) => conDefecto(c.antes)).map((c) => quitarDefecto(antes, c.antes)),
      ),
    ]),
    lineas([
      ...plan.renombresTablas().map((x) => renombrar(conEsquema(x.de), x.a)),
      ...plan.tablas.flatMap((p) => {
        const tabla = conEsquema(p.cambio.despues.nombre);
        return [
          ...plan
            .renombresCampos(p)
            .map((x) => renombrar(`${tabla}.${nombreSqlserver(x.de)}`, x.a, 'COLUMN')),
          ...plan
            .renombres(p.cambio.renombrar.map((x) => ({ de: x.real, a: x.nombre })))
            .map((x) => renombrar(`${tabla}.${nombreSqlserver(x.de)}`, x.a, 'INDEX')),
        ];
      }),
    ]),
    ...cmp.nuevas.map((t) => tablaSqlserver(plan.despues, t, nombrarTabla)),
    lineas(
      plan.tablas.flatMap((p) => [
        ...soltarNumerado(p),
        ...(p.cambio.agregados.length
          ? [
              `${enTabla(p.cambio.despues.nombre)} ADD\n  ${p.cambio.agregados.map((c) => definicionSqlserver(c)).join(',\n  ')};`,
            ]
          : []),
        ...alterar(p),
        ...copiar(p),
      ]),
    ),
    lineas([
      ...plan.tablas.flatMap(({ cambio, poner }) =>
        poner
          .toSorted((a, b) => Number(b.pieza.clase === 'pk') - Number(a.pieza.clase === 'pk'))
          .map((x) => ponerPieza(cambio.despues, x)),
      ),
      ...cmp.nuevas.flatMap((t) =>
        indicesSql(
          plan.despues,
          t,
          t.indices.map((i) => i.nombre),
          {
            nombrar: nombreSqlserver,
            nombrarTabla,
            maximo: LARGO_NOMBRE_SQLSERVER,
            sinNulos: sinNulos(plan.despues, t),
            condicion: sinVariables,
          },
        ),
      ),
    ]),
    ...plan.foraneasPoner.map((x) => {
      const f = plan.foranea({ ...x, nombre: nombreParaVolver(x.nombre) });
      if (!f) return '';
      return `${enTabla(f.origen.nombre)}\n  ADD ${conNombre(f.nombre)}${f.sql}\n  ON DELETE ${f.relacion.alBorrar} ON UPDATE ${f.relacion.alActualizar};`;
    }),
    lineas([
      ...cmp.nuevas.flatMap((t) => comentariosSqlserver(t, esquema)),
      ...comentarios,
      ...disparadores.map(aparte),
    ]),
  ].filter(Boolean);

  const objetos = plan.objetos.poner.map((x) => `${x}\nGO`);
  const borrar = [
    ...plan.objetos.borrar,
    ...plan.tablas.flatMap((p) => {
      const sobran = plan.sobrantes(p);
      const { antes, despues, quitados } = p.cambio;
      return sobran.length
        ? [
            ...quitados
              .filter(conDefecto)
              .map((c) =>
                quitarDefecto(
                  { ...antes, nombre: despues.nombre },
                  { ...c, nombre: plan.nombreDe(c) },
                ),
              ),
            `${enTabla(despues.nombre)} DROP COLUMN ${sobran.map((c) => nombreSqlserver(plan.nombreDe(c))).join(', ')};`,
          ]
        : [];
    }),
    ...(cmp.borradas.length
      ? [
          `DROP TABLE ${enOrden(plan)
            .map((t) => nombrarTabla(plan.nombreDe(t)))
            .join(', ')};`,
        ]
      : []),
  ];
  const base = opcionesBase(foto.contenido);
  const cual = foto.base || (base.crear ? base.nombre : '');
  const hay = partes.length > 0 || objetos.length > 0 || borrar.length > 0;
  const declarar = busca ? ['DECLARE @orden nvarchar(max);'] : [];
  const alFinal = borrar.some((x) => x.includes('@orden')) ? [...declarar, ...borrar] : borrar;
  return {
    script: plan.escribir(
      partes.length || objetos.length
        ? [
            // Los índices con condición los necesitan así, y algunos programas los traen de otra forma.
            'SET ANSI_NULLS, ANSI_PADDING, ANSI_WARNINGS, ARITHABORT, CONCAT_NULL_YIELDS_NULL, QUOTED_IDENTIFIER ON;\nGO',
            ...(partes.length
              ? ['SET XACT_ABORT ON;\nBEGIN TRANSACTION;', ...declarar, ...partes, 'COMMIT;\nGO']
              : []),
            // Cada uno va solo en su lote.
            ...objetos,
          ]
        : [],
      alFinal,
      { antes: cual && hay ? [`USE ${nombreSqlserver(cual)};\nGO`] : [] },
    ),
    advertencias: plan.advertencias,
    borrar: alFinal,
    apartados: plan.apartados,
  };
}

/** Las tablas que se borran, primero las que apuntan a otras. */
function enOrden({ cmp, antes }: Plan): Tabla[] {
  const quedan = [...cmp.borradas];
  const lista: Tabla[] = [];
  while (quedan.length) {
    const libre = quedan.findIndex(
      (t) =>
        !antes.relaciones.some(
          (r) => r.destino === t.id && r.origen !== t.id && quedan.some((x) => x.id === r.origen),
        ),
    );
    lista.push(...quedan.splice(Math.max(libre, 0), 1));
  }
  return lista;
}

const NUMERO = /^(tinyint|smallint|int|bigint|decimal|numeric|money|smallmoney|float|real|bit)$/;
const TEXTO = /^(n?(var)?char|enum|json)$/;
const FECHA = /^(date|time|datetime|datetime2|datetimeoffset|smalldatetime)$/;
const BINARIO = /^(var)?binary$/;

/** Si SQL Server convierte el campo sin pedir una función. Probado con todos los pares de tipos. */
function directo({ tipo: a }: Campo, { tipo: b }: Campo): boolean {
  if (a === b) return true;
  if (TEXTO.test(a)) return !BINARIO.test(b);
  if (NUMERO.test(a)) return NUMERO.test(b) || TEXTO.test(b) || BINARIO.test(b) || b === 'datetime';
  if (FECHA.test(a)) {
    return (
      TEXTO.test(b) || (FECHA.test(b) && !(/^(date|time)$/.test(a) && /^(date|time)$/.test(b)))
    );
  }
  if (BINARIO.test(a)) return !/^(float|real)$/.test(b) && (!FECHA.test(b) || b === 'datetime');
  if (a === 'uniqueidentifier' || a === 'xml') return TEXTO.test(b) || BINARIO.test(b);
  return false;
}
