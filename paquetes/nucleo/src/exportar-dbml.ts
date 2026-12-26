import { defectoDe } from './cambios/campos.ts';
import type { Campo, ContenidoDiagrama, Indice, Relacion, Tabla } from './diagrama.ts';
import { gruposDe, limitesDe, reglasDeTipo, reglasMongo, tipoDocumentado } from './documentar.ts';
import { COLOR_IMPRESO } from './geometria.ts';
import { tr } from './idioma.ts';
import { type Motor, nombreMotor } from './motor.ts';
import { esUnica } from './operaciones.ts';
import { tipoRelacion } from './operaciones-relacion.ts';
import { nombresEnum } from './postgres.ts';
import { rutaCampo } from './tipos-mongo.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
import { madresDe, tipoPropioDe } from './tipos-propios.ts';

/**
 * El diagrama en DBML, el lenguaje de dbdiagram.io. No tiene vistas, funciones ni triggers, y lo
 * demás que no sabe decir, como la herencia o un tipo propio que no es una lista, va en una nota.
 */

const enUnaLinea = (texto: string) => texto.replace(/[\s\0]+/g, ' ').trim();

const nombrar = (nombre: string) =>
  /^[a-z_]\w*$/i.test(nombre) ? nombre : `"${nombre.replace(/["\\]/g, '\\$&')}"`;

const textoDbml = (texto: string) =>
  `'${texto
    .replaceAll('\0', '')
    .replace(/['\\]/g, '\\$&')
    .replace(/\r\n|\r|\n/g, '\\n')}'`;

/** Entre comillas invertidas no hay forma de escribir otra: las de MySQL solo rodean nombres. */
const expresion = (sql: string) => `\`${enUnaLinea(sql.replaceAll('`', ''))}\``;

const tipoDbml = (tipo: string) =>
  /^\w+(\(\w+(, ?\w+)*\))?$/.test(tipo) ? tipo : nombrar(enUnaLinea(tipo));

const opciones = (partes: (string | false | undefined)[]) => {
  const suyas = partes.filter(Boolean);
  return suyas.length ? ` [${suyas.join(', ')}]` : '';
};

/** Dos cosas con el mismo nombre harían que nadie pudiera abrir el archivo. */
function sinRepetir() {
  const usados = new Set<string>();
  return (nombre: string) => {
    const base = enUnaLinea(nombre) || tr('Sin nombre');
    let libre = base;
    for (let n = 2; usados.has(libre); n++) libre = `${base}_${n}`;
    usados.add(libre);
    return libre;
  };
}

/** El valor por defecto, y lo que pasa al modificar la fila, que DBML no tiene. */
function defectoDbml(motor: Motor, c: Campo): { valor: string; alCambiar: string } {
  const escrito = c.porDefecto?.trim() ?? '';
  if (c.porDefecto === null || c.autoincremento) return { valor: '', alCambiar: '' };
  const todo = motor === 'mongodb' ? escrito : defectoDe(motor, c);
  const alCambiar = /^[^']*?\b(ON UPDATE [^']*)$/i.exec(todo)?.[1] ?? '';
  const sql = todo.slice(0, todo.length - alCambiar.length).trim();
  if (!sql && alCambiar) return { valor: '', alCambiar };
  const citado = /^[NE]?'(.*)'$/s.exec(escrito)?.[1]?.replaceAll("''", "'");
  const valor = () => {
    if (/^null$/i.test(sql)) return 'null';
    if (/^(true|false)$/i.test(sql)) return sql.toLowerCase();
    if (/^-?\d+(\.\d+)?$/.test(sql)) return sql;
    if (motor === 'mongodb') return textoDbml(citado ?? c.porDefecto ?? '');
    if (/^[NE]?'.*'$/s.test(sql)) return textoDbml(citado ?? c.porDefecto ?? '');
    return sql ? expresion(sql) : "''";
  };
  return { valor: valor(), alCambiar };
}

export function exportarDbml(motor: Motor, c: ContenidoDiagrama, titulo: string): string {
  const { porCampo: enumDe, enums } = enumsDe(c);
  // DBML no admite tablas sin campos.
  const tablas = c.tablas.filter((t) => t.campos.length);
  const libre = sinRepetir();
  const nombreTabla = new Map(tablas.map((t) => [t.id, libre(t.nombre)]));
  const nombreCampo = new Map(
    tablas.flatMap((t) => {
      const suyo = sinRepetir();
      return t.campos.map((x) => [x.id, suyo(rutaCampo(t.campos, x))] as const);
    }),
  );
  const campoDe = (id: string) => nombrar(nombreCampo.get(id) ?? '?');
  const listaDe = (ids: string[]) =>
    ids.length === 1 ? ids.map(campoDe).join() : `(${ids.map(campoDe).join(', ')})`;

  const campo = (x: Campo, unicaClave: boolean) => {
    const { valor, alCambiar } = defectoDbml(motor, x);
    const suTipo = tipoPropioDe(c, x);
    const nota = [
      x.comentario.trim(),
      ...limitesDe(x),
      ...(suTipo && suTipo.clase !== 'lista' ? reglasDeTipo(c, suTipo) : []),
      alCambiar ||
        (campoPostgres(x).actualizar && tr('Cambia solo cada vez que se modifica la fila')),
    ].filter(Boolean);
    const suyo = enumDe.get(x.id);
    const lista = campoPostgres(x).lista || x.mongo?.lista ? '[]' : '';
    return `  ${campoDe(x.id)} ${suyo ? nombrar(`${suyo}${lista}`) : tipoDbml(tipoDocumentado(motor, c, x, true))}${opciones(
      [
        x.pk && unicaClave && 'pk',
        x.autoincremento && 'increment',
        !x.nulo && !(x.pk && unicaClave) && 'not null',
        x.unico && 'unique',
        valor && `default: ${valor}`,
        nota.length > 0 && `note: ${textoDbml(nota.join('\n'))}`,
      ],
    )}`;
  };

  const indice = (i: Indice) => {
    const { metodo, donde } = indicePostgres(i);
    const parcial = donde.trim();
    const nota = [
      parcial && i.unico && tr('no se repite'),
      parcial && tr('solo donde {condicion}', { condicion: parcial }),
      ...(i.mongo?.descendentes ?? []).map(
        (id) => `${nombreCampo.get(id)} (${tr('de mayor a menor')})`,
      ),
      i.mongo?.texto && tr('para buscar palabras'),
      i.mongo?.caduca && tr('se borra a los {n} segundos', { n: i.mongo.caduca }),
    ].filter(Boolean);
    return `    ${listaDe(i.campos)}${opciones([
      // Con una condición solo mira algunas filas: en las demás se puede repetir.
      i.unico && !parcial && 'unique',
      metodo !== 'btree' && `type: ${metodo}`,
      !!i.nombre.trim() && `name: ${textoDbml(enUnaLinea(i.nombre))}`,
      nota.length > 0 && `note: ${textoDbml(nota.join(', '))}`,
    ])}`;
  };

  const tabla = (t: Tabla) => {
    const claves = t.campos.filter((x) => x.pk).map((x) => x.id);
    const madres = madresDe(t).flatMap((id) => nombreTabla.get(id) ?? []);
    const nota = [
      t.comentario.trim(),
      madres.length > 0 &&
        tr('Hereda de {tablas}: sus filas también aparecen al consultar ahí', {
          tablas: madres.join(', '),
        }),
      ...reglasMongo(t),
    ]
      .filter(Boolean)
      .join('\n');
    const indices = [
      ...(claves.length > 1 ? [`    ${listaDe(claves)} [pk]`] : []),
      ...t.indices.filter((i) => i.campos.length).map(indice),
    ];
    const reglas = t.restricciones
      .filter((x) => x.expresion.replaceAll('`', '').trim())
      .map(
        (x) =>
          `    ${expresion(x.expresion)}${opciones([!!x.nombre.trim() && `name: ${textoDbml(enUnaLinea(x.nombre))}`])}`,
      );
    return [
      `Table ${nombrar(nombreTabla.get(t.id) ?? '')}${opciones([
        `headercolor: ${COLOR_IMPRESO[t.color]}`,
        !!nota && `note: ${textoDbml(nota)}`,
      ])} {`,
      ...t.campos.map((x) => campo(x, claves.length === 1)),
      ...(indices.length ? ['', '  indexes {', ...indices, '  }'] : []),
      ...(reglas.length ? ['', '  checks {', ...reglas, '  }'] : []),
      '}',
    ].join('\n');
  };

  const nombreGrupo = sinRepetir();
  const nombreNota = sinRepetir();
  const descripcion = c.descripcion?.trim();
  return `${[
    [
      `Project ${nombrar(enUnaLinea(titulo) || tr('Sin nombre'))} {`,
      `  database_type: ${textoDbml(nombreMotor(motor))}`,
      ...(descripcion ? [`  Note: ${textoDbml(descripcion)}`] : []),
      '}',
    ].join('\n'),
    ...enums.map(
      ({ nombre, valores }) =>
        `Enum ${nombrar(nombre)} {\n${valores.map((v) => `  ${nombrar(v)}`).join('\n')}\n}`,
    ),
    ...tablas.map(tabla),
    relacionesDbml(motor, c, nombreTabla, listaDe).join('\n'),
    ...(c.areas?.length ? gruposDe({ ...c, tablas }) : [])
      .filter((g) => g.area)
      .map(
        ({ area, nombre, tablas: suyas }) =>
          `TableGroup ${nombrar(nombreGrupo(nombre))}${opciones([area && `color: ${COLOR_IMPRESO[area.color]}`])} {\n${suyas.map((t) => `  ${nombrar(nombreTabla.get(t.id) ?? '')}`).join('\n')}\n}`,
      ),
    ...(c.notas ?? [])
      .filter((n) => n.texto.trim())
      .map(
        (n) =>
          `Note ${nombrar(nombreNota(tr('Nota')))}${opciones([`color: ${COLOR_IMPRESO[n.color]}`])} {\n  ${textoDbml(n.texto.trim())}\n}`,
      ),
  ]
    .filter(Boolean)
    .join('\n\n')}\n`;
}

/** Las listas cerradas que DBML sabe escribir: no admite una vacía, ni un valor vacío. */
function enumsDe(c: ContenidoDiagrama) {
  const { porCampo, tipos } = nombresEnum({
    ...c,
    tablas: c.tablas.map((t) => ({
      ...t,
      campos: t.campos.map((x) => ({
        ...x,
        tipo: /^enum$/i.test(x.tipo) || (x.mongo && x.valores.length) ? 'enum' : x.tipo,
      })),
    })),
  });
  // Uno creado aparte se escribe una sola vez, aunque lo usen varios campos.
  const compartidos = (c.tipos ?? []).filter((t) => t.clase === 'lista');
  const libre = sinRepetir();
  const enums = [...compartidos, ...tipos]
    .map(({ nombre, valores }) => ({
      suNombre: nombre,
      nombre: libre(nombre),
      valores: [...new Set(valores.map(enUnaLinea))],
    }))
    .filter(({ valores }) => valores.length && !valores.includes(''));
  const definitivo = new Map(enums.map((e) => [e.suNombre, e.nombre]));
  return {
    enums,
    porCampo: new Map([...porCampo].map(([id, nombre]) => [id, definitivo.get(nombre)])),
  };
}

function relacionesDbml(
  motor: Motor,
  c: ContenidoDiagrama,
  tablas: Map<string, string>,
  listaDe: (ids: string[]) => string,
): string[] {
  const vistas = new Set<string>();
  return c.relaciones.flatMap((r: Relacion) => {
    const [origen, destino] = [tablas.get(r.origen), tablas.get(r.destino)];
    if (origen === undefined || destino === undefined) return [];
    const desde = `${nombrar(origen)}.${listaDe(r.pares.map((p) => p.origen))}`;
    const hasta = `${nombrar(destino)}.${listaDe(r.pares.map((p) => p.destino))}`;
    // Dos entre los mismos campos, aunque sea al revés, son un error en DBML.
    const clave = [desde, hasta].sort().join(' ');
    if (vistas.has(clave)) return [];
    vistas.add(clave);
    const mongo = motor === 'mongodb';
    const tipo = mongo && tipoRelacion(c, r) === 'muchos-muchos' ? '<>' : esUnica(c, r) ? '-' : '>';
    return [
      `Ref: ${desde} ${tipo} ${hasta}${opciones(
        mongo
          ? []
          : [`delete: ${r.alBorrar.toLowerCase()}`, `update: ${r.alActualizar.toLowerCase()}`],
      )}`,
    ];
  });
}
