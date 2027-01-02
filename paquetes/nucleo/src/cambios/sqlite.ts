import type { Campo, Tabla } from '../diagrama.ts';
import { indicesSql } from '../generar-comun.ts';
import { tr } from '../idioma.ts';
import { conOtrosNombres } from '../renombrar.ts';
import {
  clausulaDefectoSqlite,
  definicionSqlite,
  disparadoresSqlite,
  nombreSqlite,
  tablaSqlite,
  textoSqlite,
  tipoSqlite,
} from '../sqlite.ts';
import type { Comparacion } from './comparar.ts';
import { nombresReales } from './foto.ts';
import type { Pieza } from './piezas.ts';
import { comentar, Plan, type PlanTabla, type ScriptCambios } from './plan.ts';

/**
 * SQLite cambia muy poco de una tabla que ya existe. Para lo demás se crea otra y se copian las
 * filas. La anterior se queda hasta que la persona la borre: el programa sqlite3 sigue con lo que
 * viene después de un error, y borrarla ahí mismo podría perder lo que no se alcanzó a copiar.
 */
export function cambiosSqlite(cmp: Comparacion): ScriptCambios {
  const { foto } = cmp;
  const { reales } = foto;
  const plan = new Plan(cmp, {
    nombrar: nombreSqlite,
    largo: (campo) => `length(${campo})`,
    busca: () => true,
    estorba: () => false,
  });
  plan.revisar();
  plan.revisarBorrados();

  const conNombre = (p: Pieza) => reales.nombres[p.llave] !== undefined;
  const rehechas = new Map<string, string>();
  for (const p of plan.tablas) {
    if (!hayQueRehacer(p, conNombre)) continue;
    const { antes, despues } = p.cambio;
    const nombre = plan.nombreNuevo(despues.nombre, 'antes');
    rehechas.set(antes.id, nombre);
    plan.advertir(
      tr(
        'SQLite no puede cambiar {tabla} en su sitio: el script crea una nueva, copia las filas y deja la anterior como {nombre} hasta que la borres. Lo que Esquemia no dibuja de sus campos no pasa a la nueva.',
        { tabla: despues.nombre, nombre },
      ),
    );
  }

  const enTabla = (t: Tabla) => `ALTER TABLE ${nombreSqlite(t.nombre)}`;
  const soltar = (clase: Pieza['clase'], nombre: string) =>
    `DROP ${clase === 'disparador' ? 'TRIGGER' : 'INDEX'} ${nombreSqlite(nombre)};`;

  /** Lo que se va de una tabla que no hay que volver a crear. */
  const quitar = ({ cambio, quitar }: PlanTabla): string[] => [
    ...quitar.filter((x) => conNombre(x.pieza)).map((x) => soltar(x.pieza.clase, x.nombre)),
    // Un índice no cambia de nombre: se vuelve a crear.
    ...cambio.renombrar.map((x) => soltar(x.pieza.clase, x.real)),
  ];
  const { usados } = plan;
  const olvidar = (nombre: string) => {
    for (let i = usados.length; i-- > 0; ) if (usados[i] === nombre) usados.splice(i, 1);
  };

  const poner = ({ cambio, poner }: PlanTabla): string[] => {
    const t = cambio.despues;
    const indices = [
      ...poner.map((x) => x.pieza),
      ...cambio.renombrar.flatMap(({ pieza }) =>
        cambio.iguales.filter((x) => x.vieja === pieza).map((x) => x.nueva),
      ),
    ].filter((p) => p.clase === 'unico' || p.clase === 'indice');
    return indices.map((p) => {
      const unico = p.clase === 'unico';
      const nombre =
        p.nombre || plan.nombreNuevo(unico ? 'uq' : 'ix', t.nombre, ...plan.nombresDe(t, p.campos));
      const i = t.indices.find((x) => x.id === p.elemento.id);
      const donde = i?.postgres?.donde.trim();
      return `CREATE ${unico ? 'UNIQUE ' : ''}INDEX ${nombreSqlite(nombre)} ON ${nombreSqlite(t.nombre)} ${plan.lista(t, p.campos)}${donde ? ` WHERE ${donde}` : ''};`;
    });
  };
  const disparadores = ({ cambio: { despues }, poner }: PlanTabla, todos: boolean): string[] => {
    const suyos = new Set(
      poner.filter((x) => x.pieza.clase === 'disparador').flatMap((x) => x.pieza.campos),
    );
    const campos = despues.campos.map((c) =>
      todos || suyos.has(c.id) || !c.postgres ? c : { ...c, postgres: undefined },
    );
    return disparadoresSqlite({ ...despues, campos }, usados);
  };

  /** Lo que no se dibuja, con los nombres que cambian. */
  const adaptar = (p: PlanTabla) => {
    const { antes, despues } = p.cambio;
    const nombres: [string, string][] = [];
    const cambiar = (viejo: string, nuevo: string) => {
      if (viejo !== nuevo) nombres.push([viejo, nuevo]);
    };
    cambiar(antes.nombre, despues.nombre);
    for (const c of plan.sobrantes(p)) cambiar(c.nombre, plan.nombreDe(c));
    for (const c of p.cambian) cambiar(c.antes.nombre, c.despues.nombre);
    return (sql: string) => (nombres.length ? conOtrosNombres('sqlite', sql, nombres) : sql);
  };

  /**
   * Los índices de relaciones y de campos que no se repiten que ya tenía la tabla, con sus nombres:
   * al crearla otra vez se irían los que Esquemia no necesita, y los demás cambiarían de nombre.
   */
  const conSusIndices = (antes: Tabla, t: Tabla): Tabla => {
    const ocupados = new Set(t.indices.map((i) => i.nombre.toLowerCase()));
    const nombresDe = (llave: string) =>
      nombresReales(reales, llave).filter((n) => {
        const libre = !/^sqlite_/i.test(n) && !ocupados.has(n.toLowerCase());
        if (libre) ocupados.add(n.toLowerCase());
        return libre;
      });
    const deRelacion = plan.despues.relaciones.flatMap((r) => {
      if (r.origen !== t.id) return [];
      const previa = foto.contenido.relaciones.find((x) => x.id === r.id);
      const campos = r.pares.map((x) => x.origen);
      const igual = previa?.pares.map((x) => x.origen).join() === campos.join();
      return igual
        ? nombresDe(`ix:${r.id}`).map((nombre) => ({ id: '', nombre, campos, unico: false }))
        : [];
    });
    const unicos: Tabla['indices'] = [];
    const campos = t.campos.map((c) => {
      if (!c.unico || !antes.campos.some((x) => x.id === c.id && x.unico)) return c;
      const llave = `uq:${c.id}`;
      const suyos = nombresDe(llave);
      unicos.push(...suyos.map((nombre) => ({ id: '', nombre, campos: [c.id], unico: true })));
      // Si además era de la propia tabla, sigue ahí.
      return nombresReales(reales, llave).length === suyos.length && suyos.length
        ? { ...c, unico: false }
        : c;
    });
    return { ...t, campos, indices: [...t.indices, ...unicos, ...deRelacion] };
  };

  const rehacer = (p: PlanTabla, vieja: string): string[] => {
    const { antes, quitados } = p.cambio;
    const despues = conSusIndices(antes, p.cambio.despues);
    const con = adaptar(p);
    const deTabla = (llave: string, ids: string[]) => ids.some((id) => llave.endsWith(`:${id}`));
    const ids = [...antes.campos, ...antes.indices].map((x) => x.id);
    ids.push(...foto.contenido.relaciones.filter((r) => r.origen === antes.id).map((r) => r.id));
    const llaves = Object.keys(reales.nombres).filter(
      (k) => /^(uq|in|ix|tr):/.test(k) && !k.includes('#') && deTabla(k, ids),
    );
    const otros = reales.otros[antes.id] ?? [];
    const sueltos = [
      ...llaves.flatMap((k) =>
        nombresReales(reales, k).map((n) =>
          soltar(k.startsWith('tr:') ? 'disparador' : 'indice', n),
        ),
      ),
      ...otros.map(soltarSql),
    ];
    for (const k of llaves) {
      nombresReales(reales, k).forEach(olvidar);
      const detalle = reales.detalles[k.replace(/^in:/, '')];
      const siguen = [...p.poner.map((x) => x.pieza), ...p.cambio.iguales.map((x) => x.nueva)];
      if (detalle && siguen.some((x) => x.llave === k)) {
        plan.advertir(
          tr('El índice {indice} vuelve sin {detalle}, que Esquemia no guarda.', {
            indice: reales.nombres[k],
            detalle,
          }),
        );
      }
    }

    const calculado = (c: Campo) => reales.calculados.includes(c.id);
    const definir = (c: Campo, unicaClave = false) => {
      const previo = antes.campos.find((x) => x.id === c.id);
      if (!previo) return definicionSqlite(c, unicaClave);
      const crudo = reales.tipos[c.id] ?? tipoSqlite(c);
      if (calculado(c)) {
        const detalle = con(reales.detalles[c.id] ?? '');
        return [nombreSqlite(c.nombre), crudo, detalle].filter(Boolean).join(' ');
      }
      const tipo = plan.tocados.get(c.id)?.tipo ? tipoSqlite(c) : crudo;
      const colacion = reales.colaciones[c.id];
      return `${definicionSqlite(c, unicaClave, tipo)}${colacion ? ` ${colacion}` : ''}`;
    };
    // Lo que ya no está en el diagrama pasa también: lo borra la persona, no el script.
    const sobran = quitados.map((c) => ({
      ...c,
      nombre: plan.nombreDe(c),
      pk: false,
      unico: false,
      autoincremento: false,
    }));
    const nueva = { ...despues, campos: [...despues.campos, ...sobran] };
    const copiados = nueva.campos
      .filter((c) => antes.campos.some((x) => x.id === c.id) && !calculado(c))
      .map((c) => nombreSqlite(c.nombre));
    const tabla = nombreSqlite(despues.nombre);
    const sigueNumerando = [antes, despues].every((t) => t.campos.some((c) => c.autoincremento));
    if (otros.some((x) => con(x) !== x)) {
      plan.advertir(
        tr(
          '{tabla} tiene índices o triggers que Esquemia no dibuja, y el script les cambia los nombres nuevos: revísalos.',
          { tabla: despues.nombre },
        ),
      );
    }
    return [
      [...sueltos, `${enTabla(despues)} RENAME TO ${nombreSqlite(vieja)};`].join('\n'),
      tablaSqlite(plan.despues, nueva, { definir, opciones: reales.opciones[antes.id] ?? '' }),
      copiados.length
        ? // Si una fila no cabe, se deshace todo.
          `INSERT OR ROLLBACK INTO ${tabla} (${copiados.join(', ')})\n  SELECT ${copiados.join(', ')} FROM ${nombreSqlite(vieja)};`
        : '',
      sigueNumerando
        ? [
            `DELETE FROM sqlite_sequence WHERE name = ${textoSqlite(despues.nombre)};`,
            `INSERT INTO sqlite_sequence (name, seq) SELECT ${textoSqlite(despues.nombre)}, seq FROM sqlite_sequence WHERE name = ${textoSqlite(vieja)};`,
          ].join('\n')
        : '',
      indicesSql(plan.despues, despues, usados, { nombrar: nombreSqlite }).join('\n'),
      ...disparadores(p, true),
      ...otros.map((x) => `${con(x).trim().replace(/;$/, '')};`),
    ];
  };

  const lineas = (x: string[]) => x.filter(Boolean).join('\n');
  const enSitio = plan.tablas.filter((p) => !rehechas.has(p.cambio.antes.id));
  const deNuevo = plan.tablas.filter((p) => rehechas.has(p.cambio.antes.id));
  const partes = [
    lineas(plan.objetos.quitar),
    lineas(enSitio.flatMap(quitar)),
    lineas([
      ...plan
        .renombresTablas()
        .map((x) => `ALTER TABLE ${nombreSqlite(x.de)} RENAME TO ${nombreSqlite(x.a)};`),
      ...plan.tablas.flatMap((p) =>
        plan
          .renombresCampos(p)
          .map(
            (x) =>
              `${enTabla(p.cambio.despues)} RENAME COLUMN ${nombreSqlite(x.de)} TO ${nombreSqlite(x.a)};`,
          ),
      ),
    ]),
    ...cmp.nuevas.map((t) => tablaSqlite(plan.despues, t)),
    lineas(
      enSitio.flatMap(({ cambio: { despues, agregados } }) =>
        agregados.map(
          // Lo de no repetirse va después, en un índice.
          (c) => `${enTabla(despues)} ADD COLUMN ${definicionSqlite({ ...c, unico: false })};`,
        ),
      ),
    ),
    // Para que los índices, los triggers y las relaciones de otras tablas sigan apuntando a esta.
    deNuevo.length ? 'PRAGMA legacy_alter_table = ON;' : '',
    ...deNuevo.flatMap((p) => rehacer(p, rehechas.get(p.cambio.antes.id) ?? '')),
    deNuevo.length ? 'PRAGMA legacy_alter_table = OFF;' : '',
    lineas([
      ...enSitio.flatMap(poner),
      ...cmp.nuevas.flatMap((t) => indicesSql(plan.despues, t, usados, { nombrar: nombreSqlite })),
    ]),
    ...cmp.nuevas.flatMap((t) => disparadoresSqlite(t, usados)),
    ...enSitio.flatMap((p) => disparadores(p, false)),
    ...plan.objetos.poner,
  ].filter(Boolean);

  const campos = plan.tablas.flatMap((p) =>
    plan
      .sobrantes(p)
      .map((c) => `${enTabla(p.cambio.despues)} DROP COLUMN ${nombreSqlite(plan.nombreDe(c))};`),
  );
  const tablas = [...rehechas.values(), ...cmp.borradas.map((t) => plan.nombreDe(t))].map(
    (x) => `DROP TABLE ${nombreSqlite(x)};`,
  );
  const conRelaciones = plan.despues.tablas.filter((t) =>
    plan.despues.relaciones.some((r) => r.origen === t.id),
  );
  const borrar = [
    ...plan.objetos.borrar,
    ...(tablas.length ? ['PRAGMA foreign_keys = OFF;'] : []),
    ...tablas,
    ...(campos.length
      ? [comentar(tr('Para borrar un campo hace falta SQLite 3.35 o posterior.'))]
      : []),
    ...campos,
    ...(tablas.length ? ['PRAGMA foreign_keys = ON;'] : []),
  ];
  return {
    script: plan.escribir(
      partes.length
        ? [
            'PRAGMA foreign_keys = OFF;',
            'BEGIN;',
            ...partes,
            'COMMIT;',
            `${comentar(tr('Si esto muestra algo, hay filas que apuntan a otras que no existen:'))}\n${conRelaciones.map((t) => `PRAGMA foreign_key_check(${nombreSqlite(t.nombre)});\n`).join('')}PRAGMA foreign_keys = ON;`,
          ]
        : [],
      borrar,
      {
        notas: partes.length
          ? [tr('Con el programa sqlite3, úsalo con -bail para que pare si algo falla.')]
          : [],
      },
    ),
    advertencias: plan.advertencias,
    borrar,
    apartados: plan.apartados,
  };
}

/** Si algo de lo que cambia no se puede hacer sin crear la tabla otra vez. */
function hayQueRehacer(
  { cambio, cambian, quitar, poner }: PlanTabla,
  conNombre: (p: Pieza) => boolean,
): boolean {
  const { agregados, renombrar } = cambio;
  const nuevos = new Set(agregados.map((c) => c.id));
  const relaciones = [...cambio.quitar, ...cambio.poner].some((p) => p.clase === 'fk');
  const aparte = (p: Pieza) => /^(unico|indice|disparador)$/.test(p.clase);
  return (
    relaciones ||
    cambian.some((c) => c.tipo || c.nulo || c.defecto || c.autoincremento) ||
    quitar.some(({ pieza }) => !aparte(pieza) || !conNombre(pieza)) ||
    renombrar.some(({ pieza }) => !conNombre(pieza)) ||
    poner.some(
      ({ pieza }) => !aparte(pieza) && !(pieza.clase === 'tipo' && nuevos.has(pieza.elemento.id)),
    ) ||
    agregados.some((c) => {
      const defecto = clausulaDefectoSqlite(c);
      const constante = !/^DEFAULT (\(|CURRENT_)/.test(defecto);
      return c.pk || c.autoincremento || !constante || (!c.nulo && !defecto);
    })
  );
}

const NOMBRE = String.raw`"(?:[^"]|"")*"|\x60(?:[^\x60]|\x60\x60)*\x60|\[[^\]]*\]|[\p{L}_][\p{L}\p{N}_$]*`;

const CREAR = new RegExp(
  String.raw`^\s*CREATE\s+(?:UNIQUE\s+)?(?:TEMP\w*\s+)?(INDEX|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?(${NOMBRE})`,
  'iu',
);

/** Quita algo que Esquemia no dibuja, a partir de la sentencia con la que se creó. */
function soltarSql(sql: string): string {
  const [, clase = '', nombre = ''] = CREAR.exec(sql) ?? [];
  return nombre && `DROP ${clase.toUpperCase()} ${nombre};`;
}
