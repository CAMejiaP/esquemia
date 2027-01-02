import type { Campo, ContenidoDiagrama, Tabla } from '../diagrama.ts';
import { opcionesBase } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import {
  BYTES_NOMBRE,
  bytesDe,
  clausulaDefecto,
  comentariosPostgres,
  definicionPostgres,
  disparadoresPostgres,
  enumPostgres,
  indicesPostgres,
  marcasDe,
  nombreGeneradoPostgres,
  nombrePostgres,
  nombresEnum,
  nombresMadres,
  tablaPostgres,
  textoPostgres,
  tipoPostgresSql,
} from '../postgres.ts';
import { tiposDe } from '../tipos.ts';
import { campoPostgres, indicePostgres } from '../tipos-postgres.ts';
import { descendientes, esHeredado, madresDe, tablasEnOrden } from '../tipos-propios.ts';
import type { CambioCampo, Comparacion } from './comparar.ts';
import type { Pieza } from './piezas.ts';
import { Plan, type Poner, type Quitar, type ScriptCambios } from './plan.ts';
import {
  camposDeMadre,
  condicionesDeMadre,
  conversionDeGrupo,
  llegaDeMadre,
  planearTipos,
} from './tipos-propios.ts';

/** Una lista de valores del propio campo, y no un tipo aparte. */
const esLista = (c: Campo) => c.tipo === 'enum' && c.postgres?.propio === undefined;

const enumDe = (tipo: string) => tipo.replace(/\[\]$/, '');

/** PostgreSQL hace el script entero o no hace nada: por eso va en una transacción. */
export function cambiosPostgres(comparacion: Comparacion): ScriptCambios {
  const { foto } = comparacion;
  // Hay que saber qué tipos se rehacen antes de planear: sus campos cambian aunque digan lo mismo.
  const rehechos = planearTipos(comparacion.tipos, foto, comparacion.despues, {
    nombreNuevo: (...partes) => partes.join('_'),
    renombres: () => [],
    advertir: () => {},
  }).rehechos;
  const conTipos = rehechos.size ? conRehechos(comparacion, rehechos) : comparacion;
  const sueltas = porSeparar(conTipos);
  const cmp = sueltas.size ? conSueltas(conTipos, sueltas) : conTipos;
  const { reales } = foto;
  const plan = new Plan(cmp, {
    nombrar: nombrePostgres,
    maximo: BYTES_NOMBRE,
    medir: bytesDe,
    clave: (n) => n,
    largo: (campo) => `char_length(${campo})`,
    // Al cambiar un nombre, PostgreSQL lo cambia también en lo que lo usa. Menos en una función.
    estorba: (p, tocados) => {
      const cambian = p.campos.map((id) => tocados.get(id));
      if (p.clase === 'disparador') return cambian.some((c) => c?.nombre);
      if (p.clase === 'check') return cambian.some((c) => c?.tipo);
      const t = tablaDe(p);
      const i = t?.indices.find((x) => x.id === p.elemento.id);
      return (
        !!i && !!indicePostgres(i).donde.trim() && !!t?.campos.some((c) => tocados.get(c.id)?.tipo)
      );
    },
    adivinar: nombreSinDecir,
  });
  function tablaDe(p: Pieza) {
    return cmp.foto.contenido.tablas.find((t) => t.id === p.tabla);
  }
  const pendientes = new Map(plan.tablas.map((p) => [p.cambio.antes.id, p.cambio.quitados]));
  const { deMadre, borrarEnHijas } = sinLoHeredado(plan, sueltas);
  plan.revisar();
  plan.revisarBorrados();

  const tipos = planearTipos(cmp.tipos, foto, cmp.despues, {
    nombreNuevo: (...partes) => plan.nombreNuevo(...partes),
    renombres: (pares) => plan.renombres(pares),
    advertir: (mensaje) => plan.advertir(mensaje),
  });
  const { enums, anadir, reemplazar, crear, sobran } = planearEnums(plan);
  anadir.unshift(...tipos.anadir);
  const enTabla = (t: Tabla) => `ALTER TABLE ${nombrePostgres(t.nombre)}`;
  const quitarPieza = (t: Tabla, { pieza, nombre, restriccion }: Quitar) => {
    const suyo = nombrePostgres(nombre);
    if (pieza.clase === 'disparador') return `DROP TRIGGER ${suyo} ON ${nombrePostgres(t.nombre)};`;
    const deTabla = restriccion || /^(pk|check|fk)$/.test(pieza.clase);
    if (!deTabla) return `DROP INDEX ${suyo};`;
    // Una hija que también la tenía como suya la conserva al quitarla de la madre.
    const hijas = pieza.clase === 'check' ? descendientes(plan.antes.tablas, t.id) : new Set();
    return [
      `${enTabla(t)} DROP CONSTRAINT ${suyo};`,
      ...tablasEnOrden(plan.antes.tablas)
        .filter((h) => h.id !== t.id && hijas.has(h.id))
        .map((h) => `${enTabla(h)} DROP CONSTRAINT IF EXISTS ${suyo};`),
    ].join('\n');
  };
  const antesDe = (id: string) => plan.tablaAntes(id) as Tabla;

  const sinNumerar: string[] = [];
  /** Cambia el tipo, el valor por defecto y lo obligatorio de los campos que ya estaban. */
  const alterar = ({ cambio }: (typeof plan.tablas)[number]): string => {
    const { despues, campos } = cambio;
    const antesDeTodo: string[] = [];
    const lineas: string[] = [];
    const luego: string[] = [];
    for (const c of campos) {
      if (reales.calculados.includes(c.antes.id)) continue;
      const nombre = nombrePostgres(c.despues.nombre);
      const poner = (x: string) => lineas.push(`ALTER COLUMN ${nombre} ${x}`);
      const esSerial = reales.seriales.includes(c.antes.id);
      const deja = c.autoincremento && c.antes.autoincremento;
      const sigueSerial = esSerial && !deja;
      const tipo = c.tipo || reemplazar.some((r) => r.campos.has(c.antes.id));
      if (deja && !esSerial) {
        // Si lo hereda, deja de numerarse antes de que su madre le cambie el tipo.
        (esHeredado(c.antes) ? sinNumerar : antesDeTodo).push(
          `${enTabla(despues)} ALTER COLUMN ${nombre} DROP IDENTITY;`,
        );
      }
      const otroDefecto = c.defecto || c.autoincremento || tipo;
      const tenia = (c.antes.porDefecto !== null && !c.antes.autoincremento) || (deja && esSerial);
      const destino = tipo ? tipoPostgresSql(c.despues, enums) : '';
      const convertir = tipo ? conversion(c.antes, c.despues, destino, cmp) : '';
      // Un `DEFAULT NULL` no se dibuja, pero tampoco se convierte solo.
      const nuloEscrito = convertir && !c.antes.autoincremento;
      if ((tenia && otroDefecto) || nuloEscrito) poner('DROP DEFAULT');
      if (tipo) {
        const texto = /^(varchar|char|text)$/;
        const colacion =
          texto.test(c.antes.tipo) && texto.test(c.despues.tipo)
            ? (reales.colaciones[c.antes.id] ?? '')
            : '';
        poner(`TYPE ${destino}${colacion && ` ${colacion}`}${convertir}`);
        if (sigueSerial) {
          const secuencia = `pg_get_serial_sequence(${textoPostgres(nombrePostgres(despues.nombre))}, ${textoPostgres(c.despues.nombre)})`;
          luego.push(
            citarBloque(
              `\nBEGIN\n  IF ${secuencia} IS NOT NULL THEN\n    EXECUTE format('ALTER SEQUENCE %s AS ${destino}', ${secuencia});\n  END IF;\nEND\n`,
            ),
          );
        }
      }
      if (c.nulo) poner(c.despues.nulo ? 'DROP NOT NULL' : 'SET NOT NULL');
      if (c.autoincremento && c.despues.autoincremento) {
        luego.push(numerarConFilas(despues, c.despues));
      }
      const defecto = clausulaDefecto(c.despues);
      if (otroDefecto && defecto) poner(`SET ${defecto}`);
    }
    const orden = lineas.length ? `${enTabla(despues)}\n  ${lineas.join(',\n  ')};` : '';
    return [...antesDeTodo, orden, ...luego].filter(Boolean).join('\n');
  };

  const ponerPieza = (t: Tabla, { pieza, nombre }: Poner): string => {
    const suyos = plan.lista(t, pieza.campos);
    const con = nombre && `CONSTRAINT ${nombrePostgres(nombre)} `;
    switch (pieza.clase) {
      case 'pk':
        return `${enTabla(t)} ADD PRIMARY KEY ${suyos};`;
      case 'check': {
        const r = t.restricciones.find((x) => x.id === pieza.elemento.id);
        return `${enTabla(t)} ADD ${con}CHECK (${r?.expresion.trim()});`;
      }
      case 'disparador':
        return '';
      default: {
        if (pieza.elemento.clase === 'campo') return `${enTabla(t)} ADD UNIQUE ${suyos};`;
        const i = t.indices.find((x) => x.id === pieza.elemento.id);
        if (!i) return `CREATE INDEX ON ${nombrePostgres(t.nombre)} ${suyos};`;
        const suyo = { ...t, campos: t.campos.map((c) => ({ ...c, pk: false })), indices: [i] };
        return indicesPostgres(suyo, []).join('\n');
      }
    }
  };

  const comentarios = plan.tablas.flatMap(({ cambio: { despues: t, comentario, ...c } }) => {
    const tabla = nombrePostgres(t.nombre);
    const valor = (x: string) => (x ? textoPostgres(x) : 'NULL');
    const deCampos = [
      ...c.campos.filter((x) => x.comentario).map((x) => x.despues),
      ...c.agregados.filter((x) => x.comentario),
    ];
    return [
      ...(comentario ? [`COMMENT ON TABLE ${tabla} IS ${valor(t.comentario)};`] : []),
      ...deCampos.map(
        (x) => `COMMENT ON COLUMN ${tabla}.${nombrePostgres(x.nombre)} IS ${valor(x.comentario)};`,
      ),
    ];
  });
  const marcas = [
    ...marcasDe(cmp.nuevas),
    ...plan.tablas.flatMap(({ cambio, poner }) =>
      marcasDe([cambio.despues]).filter(({ c }) =>
        poner.some((p) => p.pieza.clase === 'disparador' && p.pieza.campos.includes(c.id)),
      ),
    ),
  ];

  const lineas = (x: string[]) => x.filter(Boolean).join('\n');
  // Una tabla nueva que hereda de otra que ya estaba espera a que esa tenga todos sus campos.
  const nuevas = new Set(cmp.nuevas.map((t) => t.id));
  const enOrden = tablasEnOrden(cmp.despues.tablas);
  const esperan = new Set<string>();
  for (const t of enOrden) {
    if (nuevas.has(t.id) && madresDe(t).some((id) => !nuevas.has(id) || esperan.has(id))) {
      esperan.add(t.id);
    }
  }
  const crearTablas = (espera: boolean) =>
    enOrden
      .filter((t) => nuevas.has(t.id) && esperan.has(t.id) === espera)
      .map((t) => tablaPostgres(t, enums, nombresMadres(t, cmp.despues.tablas)));
  const alteradas = plan.tablas.map(alterar);
  const conHijas = new Set(plan.antes.tablas.flatMap(madresDe));
  /**
   * PostgreSQL no agrega un campo que se numera solo a una tabla de la que otras heredan. Se numera
   * todo con una secuencia de paso, que no despierta a los triggers, y luego cada una sigue sola.
   */
  const numeros = new Map(
    plan.tablas.flatMap(({ cambio: { despues: t, agregados } }) =>
      agregados
        .filter((c) => c.autoincremento && conHijas.has(t.id))
        .map((c) => {
          const paso = nombrePostgres(plan.nombreNuevo(t.nombre, c.nombre, 'paso'));
          const campo = {
            ...c,
            autoincremento: false,
            porDefecto: `(nextval(${textoPostgres(paso)}))`,
          };
          return [
            c.id,
            {
              campo,
              crear: `CREATE SEQUENCE ${paso};`,
              pasar: [sinDefecto(t, c), numerarConFilas(t, c)].join('\n'),
              borrar: `DROP SEQUENCE ${paso};`,
            },
          ] as const;
        }),
    ),
  );
  const { dejar, tomar, borrarPrestados } = cambiosDeMadres(cmp, enOrden, plan, pendientes);
  const partes = [
    lineas(plan.objetos.quitar),
    lineas(dejar),
    lineas([
      ...plan.foraneasQuitar.map((x) => quitarPieza(antesDe(x.pieza.tabla), x)),
      ...plan.tablas.flatMap(({ cambio, quitar }) =>
        // La clave va al final: un índice o una condición nunca la necesitan, y al revés no se sabe.
        quitar.map((x) => quitarPieza(cambio.antes, x)),
      ),
    ]),
    lineas([
      ...plan
        .renombresTablas()
        .map((x) => `ALTER TABLE ${nombrePostgres(x.de)} RENAME TO ${nombrePostgres(x.a)};`),
      ...plan.tablas.flatMap((p) => [
        ...plan
          .renombresCampos(p)
          .map(
            (x) =>
              `${enTabla(p.cambio.despues)} RENAME COLUMN ${nombrePostgres(x.de)} TO ${nombrePostgres(x.a)};`,
          ),
      ]),
      ...plan
        .renombres(
          plan.tablas.flatMap(({ cambio }) =>
            cambio.renombrar.map((x) => ({ de: x.real, a: x.nombre })),
          ),
        )
        .map((x) => `ALTER INDEX ${nombrePostgres(x.de)} RENAME TO ${nombrePostgres(x.a)};`),
    ]),
    lineas(tipos.poner),
    lineas([
      ...reemplazar.map((r) => `ALTER TYPE ${r.tipo} RENAME TO ${nombrePostgres(r.aparte)};`),
      ...crear.map((x) => enumPostgres(x.tipo, x.valores)),
    ]),
    ...crearTablas(false),
    ...plan.tablas.flatMap(({ cambio: { despues, agregados } }) =>
      agregados.length
        ? [
            ...agregados.flatMap((c) => numeros.get(c.id)?.crear ?? []),
            `${enTabla(despues)}\n  ${agregados
              .map((c) => `ADD COLUMN ${definicionPostgres(numeros.get(c.id)?.campo ?? c, enums)}`)
              .join(',\n  ')};`,
            ...agregados.flatMap((c) => numeros.get(c.id)?.pasar ?? []),
          ]
        : [],
    ),
    lineas(sinNumerar),
    ...alteradas,
    ...crearTablas(true),
    lineas([...deMadre, ...[...numeros.values()].map((x) => x.borrar)]),
    lineas([
      ...plan.tablas.flatMap(({ cambio, poner }) =>
        poner
          // La clave primero, por si una relación nueva apunta a ella.
          .toSorted((a, b) => Number(b.pieza.clase === 'pk') - Number(a.pieza.clase === 'pk'))
          .map((x) => ponerPieza(cambio.despues, x)),
      ),
      ...cmp.nuevas.flatMap((t) => indicesPostgres(t, plan.despues.relaciones)),
    ]),
    lineas(tomar),
    ...plan.foraneasPoner.map((x) => {
      const f = plan.foranea(x);
      if (!f) return '';
      const con = x.nombre && `CONSTRAINT ${nombrePostgres(x.nombre)} `;
      return `${enTabla(f.origen)}\n  ADD ${con}${f.sql}\n  ON DELETE ${f.relacion.alBorrar} ON UPDATE ${f.relacion.alActualizar};`;
    }),
    ...disparadoresPostgres(marcas, reales.ocupados),
    lineas([...tipos.comentarios, ...cmp.nuevas.flatMap(comentariosPostgres), ...comentarios]),
    ...plan.objetos.poner,
    // Una función o una vista puede usar un tipo sin que se sepa: entonces lo decide la persona.
    reales.ocupados.length ? '' : lineas(sobran.map((x) => `DROP TYPE ${x};`)),
    lineas(tipos.quitar),
  ].filter(Boolean);

  const madresPrimero = new Map(tablasEnOrden(plan.antes.tablas).map((t, i) => [t.id, i]));
  const lugar = (id: string) => madresPrimero.get(id) ?? 0;
  const quitados = plan.tablas
    .toSorted((a, b) => lugar(a.cambio.antes.id) - lugar(b.cambio.antes.id))
    .flatMap(({ cambio: c }) =>
      c.quitados.length
        ? [
            `${enTabla(c.despues)} ${c.quitados.map((x) => `DROP COLUMN ${nombrePostgres(plan.nombreDe(x))}`).join(', ')};`,
          ]
        : [],
    );
  const borrar = [
    ...plan.objetos.borrar,
    ...quitados,
    ...borrarEnHijas,
    ...borrarPrestados,
    ...tipos.quitarPartes,
    ...(cmp.borradas.length
      ? [`DROP TABLE ${cmp.borradas.map((t) => nombrePostgres(plan.nombreDe(t))).join(', ')};`]
      : []),
  ];
  const deBorrados = tiposDeBorrados(plan, reemplazar, new Set(enums.values()));
  if (borrar.length || partes.length) {
    borrar.push(
      ...[...(reales.ocupados.length ? sobran : []), ...deBorrados].map((x) => `DROP TYPE ${x};`),
    );
  }
  // Un tipo suelto de la base no es una diferencia: por sí solo no pide un script. En un diagrama, sí.
  if (borrar.length || partes.length || foto.deDiagrama) borrar.push(...tipos.borrar);
  const base = opcionesBase(foto.contenido);
  const esquema = foto.esquema || (base.crear ? base.nombre : '');
  const conRuta = nombrePostgres(esquema) + (esquema === 'public' ? '' : ', public');
  return {
    script: plan.escribir(partes.length ? ['BEGIN;', ...partes, 'COMMIT;'] : [], borrar, {
      antes: [
        ...(esquema && (partes.length || borrar.length || anadir.length)
          ? [`SET search_path TO ${conRuta};`]
          : []),
        // Un valor recién agregado no se puede usar en la misma transacción.
        ...(anadir.length ? [anadir.join('\n')] : []),
      ],
    }),
    advertencias: plan.advertencias,
    borrar,
    apartados: plan.apartados,
  };
}

/** Los campos con un tipo que se vuelve a crear también cambian de tipo. */
function conRehechos(cmp: Comparacion, rehechos: Set<string>): Comparacion {
  const comunes = cmp.comunes.map((t) => {
    const viejos = new Map(t.antes.campos.map((c) => [c.id, c]));
    const yaCambian = new Map(t.campos.map((c) => [c.despues.id, c]));
    const suyos = t.despues.campos.flatMap((despues): CambioCampo[] => {
      const antes = viejos.get(despues.id);
      if (!antes || !rehechos.has(despues.postgres?.propio ?? '')) return [];
      const nada = { nombre: false, nulo: false, defecto: false, autoincremento: false };
      return [
        {
          antes,
          despues,
          ...nada,
          comentario: false,
          ...yaCambian.get(despues.id),
          tipo: true,
        },
      ];
    });
    const ids = new Set(suyos.map((c) => c.despues.id));
    return suyos.length
      ? { ...t, campos: [...t.campos.filter((c) => !ids.has(c.despues.id)), ...suyos] }
      : t;
  });
  return { ...cmp, comunes };
}

/**
 * Las tablas que dejan de heredar mientras se hace el cambio. PostgreSQL no cambia el nombre ni el
 * tipo de un campo que llega de dos madres a la vez, y el 18 tampoco el tipo de uno obligatorio si
 * la hija también dice que lo es, como cuando es su clave.
 */
function porSeparar({ foto, despues, comunes }: Comparacion): Set<string> {
  const sueltas = new Set<string>();
  const viejas = new Map(foto.contenido.tablas.map((t) => [t.id, t]));
  const nuevas = new Map(despues.tablas.map((t) => [t.id, t]));
  const cambios = new Map(comunes.flatMap((t) => t.campos.map((c) => [c.antes.id, c] as const)));
  const campos = new Map([...viejas.values()].flatMap((t) => t.campos.map((c) => [c.id, c])));
  const raices = new Map<Campo, string>();
  const raiz = (c: Campo): string => {
    const cadena = new Set([c]);
    for (const x of cadena) {
      const madre = raices.has(x) ? undefined : campos.get(x.postgres?.heredado ?? '');
      if (madre) cadena.add(madre);
    }
    const ultimo = [...cadena].at(-1) ?? c;
    const suya = raices.get(ultimo) ?? ultimo.id;
    for (const x of cadena) raices.set(x, suya);
    return suya;
  };
  for (const { antes: t } of comunes) {
    const madres = madresDe(t).flatMap((id) => viejas.get(id) ?? []);
    const siguen = madresDe(nuevas.get(t.id) ?? t).filter((id) => madres.some((m) => m.id === id));
    if (!siguen.length) continue;
    const heredados = madres.filter((m) => siguen.includes(m.id)).flatMap((m) => m.campos);
    const deDos = [...Map.groupBy(heredados, (c) => c.nombre).values()].some(
      (xs) =>
        new Set(xs.map(raiz)).size > 1 &&
        xs.some((c) => cambios.get(c.id)?.nombre || cambios.get(c.id)?.tipo),
    );
    if (deDos || heredados.some((c) => !c.nulo && cambios.get(c.id)?.tipo)) sueltas.add(t.id);
  }
  return sueltas;
}

/** Cada tabla suelta hace sus propios cambios, y al final vuelve a heredar. */
const conSueltas = (cmp: Comparacion, sueltas: Set<string>): Comparacion => ({
  ...cmp,
  comunes: cmp.comunes.map((t) =>
    sueltas.has(t.antes.id)
      ? { ...t, madres: { quitar: madresDe(t.antes), poner: madresDe(t.despues) } }
      : t,
  ),
});

/**
 * Lo que cambia en una tabla madre le llega solo a sus hijas: repetirlo daría un error. Numerarse solo
 * y los comentarios no se heredan, y sí hay que decirlos.
 */
function sinLoHeredado(
  plan: Plan,
  sueltas: Set<string>,
): { deMadre: string[]; borrarEnHijas: string[] } {
  const llega = llegaDeMadre(plan.antes, plan.despues);
  const deMadre: string[] = [];
  const borrarEnHijas: string[] = [];
  const viejos = new Map(plan.antes.tablas.flatMap((t) => t.campos.map((c) => [c.id, c] as const)));
  const nombreFinal = (c: Campo): string => {
    // Los que se siguen no se repiten: una lectura estropeada podría dar vueltas.
    const cadena = new Set([c]);
    for (const x of cadena) {
      const madre = viejos.get(x.postgres?.heredado ?? '');
      if (madre) cadena.add(madre);
      else return plan.nombreDe(x);
    }
    return plan.nombreDe(c);
  };
  const nuevos = new Map(
    plan.despues.tablas.flatMap((t) => t.campos.map((c) => [c.id, c] as const)),
  );
  const deNumerado = (c: Campo): boolean => {
    const cadena = new Set([c]);
    for (const x of cadena) {
      const madre = nuevos.get(x.postgres?.heredado ?? '');
      if (madre) cadena.add(madre);
    }
    return [...cadena].some((x) => x.autoincremento);
  };
  for (const p of plan.tablas) {
    const { cambio } = p;
    const { id } = cambio.antes;
    const propios = cambio.campos.flatMap((c) => {
      if (sueltas.has(id) || !llega(id, c.antes, c.despues)) return [c];
      return c.autoincremento || c.comentario
        ? [{ ...c, nombre: false, tipo: false, nulo: false, defecto: false }]
        : [];
    });
    const recibidos = cambio.agregados.filter((c) => !sueltas.has(id) && llega(id, undefined, c));
    const idos = cambio.quitados.filter((c) => llega(id, c, undefined));
    if (recibidos.length) {
      for (const c of recibidos) {
        // Lo que ya no se numera solo en la hija tampoco se queda con la secuencia de paso.
        if (deNumerado(c)) deMadre.push(sinDefecto(cambio.despues, c));
        if (c.autoincremento) deMadre.push(numerarConFilas(cambio.despues, c));
      }
    }
    // Si la hija también lo tenía como suyo, quitarlo de la madre no se lo quita a ella.
    for (const c of idos) {
      const nombres = new Set([nombreFinal(c), ...(sueltas.has(id) ? [plan.nombreDe(c)] : [])]);
      for (const nombre of nombres) {
        borrarEnHijas.push(
          `ALTER TABLE ${nombrePostgres(cambio.despues.nombre)} DROP COLUMN IF EXISTS ${nombrePostgres(nombre)};`,
        );
      }
    }
    p.cambio = {
      ...cambio,
      campos: propios,
      agregados: cambio.agregados.filter((c) => !recibidos.includes(c)),
      quitados: cambio.quitados.filter((c) => !idos.includes(c)),
    };
    const quedan = new Set(propios.map((c) => c.despues.id));
    p.cambian = p.cambian
      .filter((c) => quedan.has(c.despues.id))
      .map((c) => propios.find((x) => x.despues.id === c.despues.id) ?? c);
  }
  return { deMadre, borrarEnHijas };
}

const sinDefecto = (t: Tabla, c: Campo) =>
  `ALTER TABLE ONLY ${nombrePostgres(t.nombre)} ALTER COLUMN ${nombrePostgres(c.nombre)} DROP DEFAULT;`;

/** Un campo que ya está pasa a numerarse solo, y sigue después del número más alto que tenga. */
function numerarConFilas(t: Tabla, c: Campo): string {
  const [tabla, campo] = [nombrePostgres(t.nombre), nombrePostgres(c.nombre)];
  return [
    `ALTER TABLE ${tabla} ALTER COLUMN ${campo} ADD GENERATED BY DEFAULT AS IDENTITY;`,
    `SELECT setval(pg_get_serial_sequence(${textoPostgres(tabla)}, ${textoPostgres(c.nombre)}), COALESCE(MAX(${campo}), 0) + 1, false) FROM ${tabla};`,
  ].join('\n');
}

/** Las sentencias para dejar de heredar de una tabla, y para empezar. */
function cambiosDeMadres(
  cmp: Comparacion,
  enOrden: Tabla[],
  plan: Plan,
  /** Los campos que cada tabla tendrá en la base hasta que la persona los borre. */
  pendientes: Map<string, Campo[]>,
) {
  const dejar: string[] = [];
  const borrarPrestados: string[] = [];
  const tomar: string[] = [];
  const nombreEn = (c: ContenidoDiagrama, id: string) =>
    c.tablas.find((t) => t.id === id)?.nombre ?? '';
  const conCondiciones = (c: ContenidoDiagrama, id: string): boolean => {
    const suyas = new Set([id]);
    // La lista crece mientras se recorre: así entran también las madres de sus madres.
    for (const x of suyas) {
      const t = c.tablas.find((y) => y.id === x);
      if (t?.restricciones.length) return true;
      for (const m of t ? madresDe(t) : []) suyas.add(m);
    }
    return false;
  };
  const antes = cmp.foto.contenido;
  for (const { antes: t, madres } of cmp.comunes) {
    for (const id of madres.quitar) {
      const madre = nombreEn(antes, id);
      if (!madre) continue;
      dejar.push(`ALTER TABLE ${nombrePostgres(t.nombre)} NO INHERIT ${nombrePostgres(madre)};`);
      if (conCondiciones(antes, id)) {
        dejar.push(citarBloque(condicionesDeMadre(t.nombre, madre, false)));
      }
    }
  }
  const comunes = new Map(cmp.comunes.map((c) => [c.despues.id, c]));
  for (const t of enOrden) {
    const suyos = [...(pendientes.get(t.id) ?? [])];
    const tiene = new Set([...t.campos.map((c) => c.nombre), ...suyos.map(plan.nombreDe)]);
    for (const id of comunes.get(t.id)?.madres.poner ?? []) {
      const madre = nombreEn(cmp.despues, id);
      const faltan = (pendientes.get(id) ?? []).filter((c) => !tiene.has(plan.nombreDe(c)));
      if (faltan.length) {
        // PostgreSQL pide que la hija tenga todos los campos de la madre, también los que se irán.
        tomar.push(citarBloque(camposDeMadre(t.nombre, madre)));
        for (const c of faltan) {
          const nombre = plan.nombreDe(c);
          tiene.add(nombre);
          suyos.push(c);
          borrarPrestados.push(
            `ALTER TABLE ${nombrePostgres(t.nombre)} DROP COLUMN IF EXISTS ${nombrePostgres(nombre)};`,
          );
          if (c.nulo) continue;
          plan.advertir(
            tr(
              '{campo} es obligatorio y no tiene valor por defecto: el script falla si {tabla} ya tiene filas. Ponle un valor por defecto, o déjalo opcional y llénalo antes.',
              { campo: `${t.nombre}.${nombre}`, tabla: t.nombre },
            ),
          );
        }
        pendientes.set(t.id, suyos);
      }
      if (conCondiciones(cmp.despues, id)) {
        tomar.push(citarBloque(condicionesDeMadre(t.nombre, madre, true)));
      }
      tomar.push(`ALTER TABLE ${nombrePostgres(t.nombre)} INHERIT ${nombrePostgres(madre)};`);
    }
  }
  return { dejar, tomar, borrarPrestados };
}

const citarBloque = (cuerpo: string) =>
  `DO ${cuerpo.includes('$') ? textoPostgres(cuerpo) : `$$${cuerpo}$$`};`;

/** Los tipos `enum` que solo usa algo que la persona va a borrar. */
function tiposDeBorrados(
  { cmp, antes }: Plan,
  reemplazar: { tipo: string; aparte: string }[],
  vivos: Set<string>,
): string[] {
  const { tipos } = cmp.foto.reales;
  const siguen = new Set(cmp.comunes.flatMap((t) => t.despues.campos.map((c) => c.id)));
  const suyos = antes.tablas
    .flatMap((t) => t.campos)
    .filter((c) => esLista(c) && !siguen.has(c.id) && tipos[c.id])
    .map((c) => enumDe(tipos[c.id] ?? ''));
  return [...new Set(suyos)].flatMap((x) => {
    const otro = reemplazar.find((r) => r.tipo === x);
    if (otro) return [nombrePostgres(otro.aparte)];
    return vivos.has(x) ? [] : [x];
  });
}

interface Enums {
  /** Cómo se llama en SQL el tipo de cada campo `enum` del diagrama. */
  enums: Map<string, string>;
  /** Los valores que se agregan sin volver a crear el tipo. */
  anadir: string[];
  /** Los que hay que volver a crear, y el nombre que toma el de antes mientras tanto. */
  reemplazar: { tipo: string; aparte: string; campos: Set<string> }[];
  crear: { tipo: string; valores: string[] }[];
  /** Los que ya nadie usa al terminar. */
  sobran: string[];
}

/**
 * El diagrama guarda los valores en cada campo, y en la base varios campos pueden usar el mismo
 * tipo. Cada uno conserva el suyo mientras sus valores sean los mismos.
 */
function planearEnums(plan: Plan): Enums {
  const { despues, antes, cmp } = plan;
  const { tipos } = cmp.foto.reales;
  const { porCampo, tipos: generados } = nombresEnum(despues);
  const viejos = new Map(
    antes.tablas
      .flatMap((t) => t.campos)
      .filter((c) => esLista(c) && tipos[c.id])
      .map((c) => [c.id, { tipo: enumDe(tipos[c.id] ?? ''), valores: c.valores }] as const),
  );
  // Un campo que es clave foránea usa el tipo del campo al que apunta.
  const grupos = generados.map(({ nombre, valores }) => {
    const campos = [...porCampo].flatMap(([id, x]) => (x === nombre ? [id] : []));
    const suyo = campos.map((id) => viejos.get(id)).find((x) => x !== undefined);
    return { nombre, valores, campos, suyo };
  });
  const r: Enums = { enums: new Map(), anadir: [], reemplazar: [], crear: [], sobran: [] };
  const usados = [...plan.usados, ...[...viejos.values()].map((x) => x.tipo.replaceAll('"', ''))];
  const nuevo = (base: string) => {
    const nombre = nombreGeneradoPostgres(base, usados);
    usados.push(nombre);
    return nombre;
  };
  for (const c of despues.tablas.flatMap((t) => t.campos)) {
    const propio = c.postgres?.propio === undefined ? undefined : porCampo.get(c.id);
    if (propio !== undefined) r.enums.set(c.id, nombrePostgres(propio));
  }
  const firma = (x: string[]) => JSON.stringify(x);
  const poner = (campos: string[], tipo: string) => {
    for (const id of campos) r.enums.set(id, tipo);
  };
  const porTipo = Map.groupBy(grupos, (g) => g.suyo?.tipo ?? '');
  for (const [tipo, suyos] of porTipo) {
    const valoresViejos = suyos[0]?.suyo?.valores ?? [];
    const versiones = [...Map.groupBy(suyos, (g) => (tipo ? firma(g.valores) : g.nombre)).values()];
    // Si alguno sigue igual, el tipo es suyo; si no, del primero.
    const igual = versiones.findIndex((v) => firma(v[0]?.valores ?? []) === firma(valoresViejos));
    const dueno = tipo ? Math.max(igual, 0) : -1;
    versiones.forEach((version, i) => {
      const campos = version.flatMap((g) => g.campos);
      const valores = version[0]?.valores ?? [];
      if (i !== dueno) {
        const otro = nombrePostgres(nuevo(version[0]?.nombre ?? ''));
        r.crear.push({ tipo: otro, valores });
        poner(campos, otro);
        return;
      }
      poner(campos, tipo);
      if (igual >= 0) return;
      const quedan = valores.filter((v) => valoresViejos.includes(v));
      if (firma(quedan) === firma(valoresViejos)) {
        valores.forEach((v, n) => {
          if (valoresViejos.includes(v)) return;
          const anterior = valores[n - 1];
          const lugar =
            anterior === undefined
              ? valoresViejos[0] !== undefined && ` BEFORE ${textoPostgres(valoresViejos[0])}`
              : ` AFTER ${textoPostgres(anterior)}`;
          r.anadir.push(
            `ALTER TYPE ${tipo} ADD VALUE IF NOT EXISTS ${textoPostgres(v)}${lugar || ''};`,
          );
        });
        return;
      }
      r.reemplazar.push({
        tipo,
        aparte: nuevo(`${tipo.replace(/^.*\./, '').replaceAll('"', '')}_antes`),
        campos: new Set(campos),
      });
      r.crear.push({ tipo, valores });
    });
  }
  // Los campos que ya no están en el diagrama siguen usando el suyo hasta que se borren.
  const siguen = new Set(cmp.comunes.flatMap((t) => t.despues.campos.map((c) => c.id)));
  const deBorrados = new Set([...viejos].flatMap(([id, x]) => (siguen.has(id) ? [] : [x.tipo])));
  const enUso = new Set(r.enums.values());
  for (const tipo of new Set([...viejos.values()].map((x) => x.tipo))) {
    if (deBorrados.has(tipo)) continue;
    const otro = r.reemplazar.find((x) => x.tipo === tipo);
    if (otro) r.sobran.push(nombrePostgres(otro.aparte));
    else if (!enUso.has(tipo)) r.sobran.push(tipo);
  }
  return r;
}

const TEXTO = new Set(['text', 'varchar', 'char']);
const NUMERO = new Set(
  tiposDe('postgresql').flatMap((t) => (t.grupo === 'Números' ? [t.nombre] : [])),
);
/** Pares que PostgreSQL convierte solo al guardar, sin perder nada sin avisar. */
const SOLOS = [
  /^date>timestamp(tz)?$/,
  /^timestamp(tz)?>timestamp(tz)?$/,
  /^jsonb?>jsonb?$/,
  /^(var)?bit>(var)?bit$/,
  /^(cidr>inet)$/,
];

/**
 * Cómo pasar lo guardado al tipo nuevo. Donde PostgreSQL sabe hacerlo se le deja: así falla si algo
 * no cabe, en vez de recortarlo.
 */
function conversion(
  antes: Campo,
  despues: Campo,
  destino: string,
  { foto, despues: diagrama }: Comparacion,
): string {
  const [a, b] = [antes.tipo, despues.tipo];
  const listas = [campoPostgres(antes).lista, campoPostgres(despues).lista];
  const nombre = nombrePostgres(despues.nombre);
  if (a === 'compuesto' && b === a && !listas[0] && !listas[1]) {
    const id = despues.postgres?.propio;
    if (id && antes.postgres?.propio === id) {
      return conversionDeGrupo(nombre, id, foto.contenido, diagrama, destino);
    }
  }
  if (listas[0] !== listas[1]) {
    if (listas[0]) return TEXTO.has(b) ? '' : ` USING ${nombre}::text::${destino}`;
    return ` USING CASE WHEN ${nombre} IS NOT NULL THEN ARRAY[${nombre}::text]::${destino} END`;
  }
  if (TEXTO.has(b)) return '';
  if (a === b && a !== 'enum' && a !== 'compuesto') return '';
  if (NUMERO.has(a) && NUMERO.has(b)) return '';
  if (SOLOS.some((x) => x.test(`${a}>${b}`))) return '';
  const medio = listas[0] ? 'text[]' : 'text';
  if (!listas[0]) {
    if (NUMERO.has(a) && b === 'boolean') return ` USING ${nombre} <> 0`;
    if (a === 'boolean' && NUMERO.has(b)) return ` USING ${nombre}::integer::${destino}`;
    if (TEXTO.has(a) && b === 'bytea') return ` USING convert_to(${nombre}, 'UTF8')`;
  }
  return ` USING ${nombre}::${medio}::${destino}`;
}

/** El nombre que PostgreSQL le pone a lo que en el script no tenía. */
function nombreSinDecir(p: Pieza, t: Tabla): string | null {
  const nombre = (id: string) => t.campos.find((c) => c.id === id)?.nombre ?? '';
  const juntar = (campos: string[], fin: string) => {
    const suyo = [t.nombre, ...campos, fin].join('_');
    // Los más largos los recorta de una forma que depende de cada parte.
    return bytesDe(suyo) > BYTES_NOMBRE ? null : suyo;
  };
  const campos = p.campos.map(nombre);
  if (p.clase === 'pk') return juntar([], 'pkey');
  if (p.clase === 'fk') return juntar(campos, 'fkey');
  if (p.clase === 'check') return juntar(campos.length === 1 ? campos : [], 'check');
  if (p.clase === 'disparador') return null;
  return juntar(campos, p.elemento.clase === 'relacion' ? 'idx' : 'key');
}
