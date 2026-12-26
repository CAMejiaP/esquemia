import type { ContenidoDiagrama, Objeto, Tabla } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { rutaCampo } from '../tipos-mongo.ts';
import type { Sugerencia, Sugerencias } from './sugerir.ts';

/** Qué se puede escribir en los pasos de una vista de MongoDB. */

const lista = (x: string) => x.trim().split(/\s+/);

const PASOS = lista(`
  $match $project $group $sort $lookup $unwind $limit $skip $addFields $set $unset $count $facet
  $bucket $bucketAuto $sortByCount $replaceRoot $replaceWith $sample $unionWith $graphLookup
  $setWindowFields $densify $fill $geoNear $redact
`);
const DE_FILTRO = lista(`
  $eq $ne $gt $gte $lt $lte $in $nin $and $or $nor $not $exists $type $regex $options $all $elemMatch
  $size $mod $expr $text $search
`);
const ACUMULADORES = lista(`
  $sum $avg $min $max $first $last $push $addToSet $count $stdDevPop $stdDevSamp $mergeObjects $top
  $topN $bottom $bottomN $firstN $lastN $median $percentile
`);
const EXPRESIONES = lista(`
  $add $subtract $multiply $divide $mod $abs $ceil $floor $round $trunc $pow $sqrt $concat $toLower
  $toUpper $substrCP $split $trim $strLenCP $indexOfCP $replaceAll $regexMatch $cond $ifNull $switch
  $eq $ne $gt $gte $lt $lte $cmp $and $or $not $size $in $filter $map $reduce $arrayElemAt $slice
  $concatArrays $setUnion $isArray $dateToString $dateFromString $dateTrunc $dateAdd $dateSubtract
  $dateDiff $year $month $dayOfMonth $hour $toString $toInt $toLong $toDouble $toDecimal $toDate
  $toObjectId $convert $type $literal $let $objectToArray $arrayToObject $getField $mergeObjects $sum
  $avg $min $max
`);
/** Todo lo que empieza con `$` y conoce MongoDB. */
export const DE_MONGO: ReadonlySet<string> = new Set([
  ...PASOS,
  ...DE_FILTRO,
  ...ACUMULADORES,
  ...EXPRESIONES,
]);
const DE_PASO: Record<string, readonly string[]> = {
  $lookup: lista('from localField foreignField as let pipeline'),
  $unwind: lista('path includeArrayIndex preserveNullAndEmptyArrays'),
  $graphLookup: lista(
    'from startWith connectFromField connectToField as maxDepth depthField restrictSearchWithMatch',
  ),
  $unionWith: lista('coll pipeline'),
  $bucket: lista('groupBy boundaries default output'),
  $bucketAuto: lista('groupBy buckets output granularity'),
  $sample: ['size'],
  $replaceRoot: ['newRoot'],
  $cond: lista('if then else'),
  $filter: lista('input as cond limit'),
  $map: lista('input as in'),
  $reduce: lista('input initialValue in'),
  $dateToString: lista('format date timezone onNull'),
};
/** Los pasos que dan un documento con otros campos. */
const CREA_CAMPOS = /^\$(group|project|addFields|set|bucket|bucketAuto|setWindowFields)$/;
const SOLO_NUEVOS =
  /^\$(group|project|bucket|bucketAuto|sortByCount|count|replaceRoot|replaceWith)$/;

interface Nivel {
  abre: '{' | '[' | '(';
  /** La clave bajo la que está, en el objeto de afuera. */
  clave: string;
  /** La clave que se acaba de escribir en este objeto, si falta su valor. */
  actual: string | null;
  datos: Map<string, string>;
}

const PIEZA =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|([\p{L}_$][\p{L}\p{N}_$.]*)|[\s\S]/gu;

export function sugerirMongo(c: ContenidoDiagrama, o: Objeto, pos: number): Sugerencias | null {
  const { sql } = o;
  const pila: Nivel[] = [];
  const creados = new Set<string>();
  /** Los del paso que se está leyendo: existen cuando termina. */
  let nuevos: string[] = [];
  const unidas = new Map<string, Tabla>();
  let soloNuevos = false;
  let suelta: { desde: number; texto: string; comilla: string } | null = null;
  PIEZA.lastIndex = 0;
  for (let m = PIEZA.exec(sql); m && m.index < pos; m = PIEZA.exec(sql)) {
    const fin = m.index + m[0].length;
    const [todo, citada, nombre] = m;
    if (/^\/[/*]/.test(todo)) {
      if (fin >= pos && !(todo.endsWith('*/') && fin === pos)) return null;
      continue;
    }
    const cierra = citada && citada.length > 1 && citada.at(-1) === citada[0];
    if ((nombre && fin >= pos) || (citada && (fin > pos || !cierra))) {
      const comilla = citada?.[0] ?? '';
      const desde = m.index;
      suelta = { desde, texto: sql.slice(desde + comilla.length, pos), comilla };
      break;
    }
    const nivel = pila.at(-1);
    if (citada || nombre) {
      const texto = nombre ?? todo.slice(1, -1);
      if (nivel?.abre !== '{') continue;
      if (nivel.actual === null) {
        nivel.actual = texto;
        const paso = pila[1];
        const deEste = pila.length === 3 && paso ? (pila[2]?.clave ?? '') : '';
        if (CREA_CAMPOS.test(deEste) && !texto.startsWith('$')) nuevos.push(texto);
      } else nivel.datos.set(nivel.actual, texto);
      continue;
    }
    if (todo === '{' || todo === '[' || todo === '(') {
      const clave = nivel?.actual ?? (nivel?.abre === '[' ? nivel.clave : '');
      pila.push({ abre: todo, clave, actual: null, datos: new Map() });
    } else if (todo === '}' || todo === ']' || todo === ')') {
      const cerrado = pila.pop();
      const como = cerrado?.datos.get('as');
      if (cerrado?.clave === '$lookup' && como) {
        const de = c.tablas.find((t) => t.nombre === cerrado.datos.get('from'));
        creados.add(como);
        if (de) unidas.set(como, de);
      }
      if (pila.length === 2) {
        if (cerrado && SOLO_NUEVOS.test(cerrado.clave)) creados.clear();
        for (const x of nuevos) creados.add(x);
        nuevos = [];
      }
      if (pila.length === 2 && cerrado && SOLO_NUEVOS.test(cerrado.clave)) {
        soloNuevos = true;
        // Después de agrupar solo queda lo que se nombró ahí.
        for (const x of [...unidas.keys()]) if (!creados.has(x)) unidas.delete(x);
      }
    } else if (todo === ',' && nivel) nivel.actual = null;
  }
  const nivel = pila.at(-1);
  const comilla = suelta?.comilla ?? '';
  const desde = suelta?.desde ?? pos;
  let hasta = pos;
  if (comilla) {
    hasta += /^[^"'\n,:{}[\]]*/.exec(sql.slice(pos))?.[0].length ?? 0;
    if (sql[hasta] === comilla) hasta++;
    else hasta = pos;
  }
  const opciones: Sugerencia[] = [];
  const base = { desde, hasta, opciones, palabras: 'ninguna' as const };
  const q = comilla || '"';
  const poner = (
    texto: string,
    clase: Sugerencia['clase'],
    detalle: string,
    orden: number,
    escrito = `${q}${texto}${q}`,
  ) =>
    opciones.push({
      texto: comilla ? `${comilla}${texto}` : texto,
      poner: escrito,
      clase,
      detalle,
      orden,
    });
  const clave = (x: string) =>
    /^[$\p{L}_][\p{L}\p{N}_$]*$/u.test(x) && !comilla ? x : `${q}${x}${q}`;
  const sigue = sql.slice(hasta).trimStart();
  const dosPuntos = sigue.startsWith(':') ? '' : ': ';

  const origen = c.tablas.find((t) => t.id === o.coleccion);
  const campos = (hacer: (ruta: string, tipo: string) => void) => {
    if (origen && !soloNuevos) {
      for (const x of origen.campos) if (x.nombre) hacer(rutaCampo(origen.campos, x), x.tipo);
    }
    for (const x of creados) hacer(x, '');
    if (soloNuevos && !creados.has('_id')) hacer('_id', '');
    for (const [como, t] of unidas) {
      for (const x of t.campos) if (x.nombre) hacer(`${como}.${rutaCampo(t.campos, x)}`, x.tipo);
    }
  };
  const colecciones = () => {
    for (const t of c.tablas) if (t.nombre) poner(t.nombre, 'tabla', tr('colección'), 9);
  };

  if (!nivel) return null;
  // --- Una clave ---
  if (nivel.abre === '{' && nivel.actual === null) {
    const enPaso = pila.length === 2 && pila[0]?.abre === '[';
    const deTuberia = nivel.clave === 'pipeline' && pila.at(-2)?.abre === '[';
    if (enPaso || deTuberia) {
      for (const x of PASOS) poner(x, 'operador', tr('paso'), 9, `${clave(x)}${dosPuntos}`);
      return { ...base, solas: true };
    }
    const suyas = DE_PASO[nivel.clave];
    if (suyas) {
      for (const x of suyas) {
        if (!nivel.datos.has(x)) poner(x, 'operador', nivel.clave, 9, `${clave(x)}${dosPuntos}`);
      }
      return { ...base, solas: true };
    }
    const enFiltro = pila.some((x) => x.clave === '$match');
    const grupos: [readonly string[], number][] = enFiltro
      ? [[DE_FILTRO, 6]]
      : [
          [ACUMULADORES, pila.some((x) => x.clave === '$group') ? 7 : 4],
          [EXPRESIONES, 5],
        ];
    if (
      /^\$(match|project|sort|addFields|set|unset)$/.test(nivel.clave) ||
      /^\$(and|or|nor)$/.test(nivel.clave)
    ) {
      campos((x, tipo) => poner(x, 'campo', tipo, 8, `${clave(x)}${dosPuntos}`));
    }
    const vistos = new Set<string>();
    for (const [nombres, orden] of grupos) {
      for (const x of nombres) {
        if (vistos.has(x)) continue;
        vistos.add(x);
        poner(x, 'operador', tr('operador'), orden, `${clave(x)}${dosPuntos}`);
      }
    }
    return { ...base, solas: false };
  }
  // --- Un valor ---
  const de = nivel.abre === '{' ? (nivel.actual ?? '') : nivel.clave;
  if (/^(from|coll|into)$/.test(de)) {
    colecciones();
    return { ...base, solas: true };
  }
  if (de === 'localField' || de === '$unset' || de === '$sortByCount' || de === 'connectToField') {
    const conSigno = de === '$sortByCount' ? '$' : '';
    campos((x, tipo) => poner(`${conSigno}${x}`, 'campo', tipo, 9));
    return { ...base, solas: true };
  }
  if (de === 'foreignField' || de === 'connectFromField') {
    const suya = c.tablas.find((t) => t.nombre === nivel.datos.get('from'));
    for (const x of suya?.campos ?? []) {
      poner(rutaCampo(suya?.campos ?? [], x), 'campo', `${x.tipo} · ${suya?.nombre}`, 9);
    }
    return opciones.length ? { ...base, solas: true } : null;
  }
  if (de === 'as' || de === '$count' || (nivel.abre === '[' && pila.length === 1)) return null;
  if (pila.some((x) => x.clave === '$match') && !pila.some((x) => x.clave === '$expr')) return null;
  campos((x, tipo) => poner(`$${x}`, 'campo', tipo, 9));
  return { ...base, solas: !!comilla };
}
