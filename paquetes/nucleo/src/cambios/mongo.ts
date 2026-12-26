import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import {
  coleccionMongo,
  escribirTexto,
  escribirValor,
  type IndiceMongo,
  indicesMongo,
  type Valor,
  validadorMongo,
} from '../mongo.ts';
import { nombreLibre } from '../operaciones.ts';
import { exacto, opcionesColeccion } from '../operaciones-mongo.ts';
import { antepasados, rutaCampo } from '../tipos-mongo.ts';
import type { CambioTabla, Comparacion } from './comparar.ts';
import { sinDibujar } from './foto.ts';
import { SIN_VALIDADOR } from './leer-mongo.ts';
import { cambiosObjetos } from './objetos.ts';
import { type Advertencia, escribirScript, resumir, type ScriptCambios } from './plan.ts';

const coleccion = (nombre: string) => `db.getCollection(${escribirTexto(nombre)})`;
const existe = (si: boolean) => ({ $exists: si });

interface Renombre {
  id: string;
  de: string;
  a: string;
}

/**
 * En qué orden cambiar nombres para que ninguno pise a otro. Si dos se intercambian, uno pasa antes
 * por un nombre de paso.
 */
export function ordenarRenombres(pedidos: Renombre[], ocupados: string[]): Renombre[] {
  const hay = new Set(ocupados);
  const faltan = pedidos.filter((p) => p.de !== p.a);
  const orden: Renombre[] = [];
  const mover = (p: Renombre, a: string) => {
    orden.push({ id: p.id, de: p.de, a });
    hay.delete(p.de);
    hay.add(a);
  };
  while (faltan.length) {
    const i = faltan.findIndex((p) => !hay.has(p.a));
    const [p] = faltan.splice(Math.max(i, 0), 1);
    if (!p) break;
    if (i >= 0) {
      mover(p, p.a);
      continue;
    }
    const paso = nombreLibre(`${p.a}_paso`, [...hay, ...pedidos.map((x) => x.a)], exacto);
    mover(p, paso);
    faltan.push({ ...p, de: paso });
  }
  return orden;
}

interface Paso {
  nombre: string;
  lista: boolean;
}

/** Cambia el nombre de un campo que está dentro de una lista: ahí `$rename` no llega. */
function dentroDeListas(expresion: string, padres: Paso[], de: string, a: string): Valor {
  const [paso, ...resto] = padres;
  const nivel = padres.length;
  const adentro = (): Record<string, Valor> => {
    if (!paso) return { [a]: `${expresion}.${de}` };
    const suyo = `${expresion}.${paso.nombre}`;
    return {
      [paso.nombre]: paso.lista
        ? {
            $cond: [
              { $isArray: suyo },
              {
                $map: {
                  input: suyo,
                  as: `x${nivel}`,
                  in: dentroDeListas(`$$x${nivel}`, resto, de, a),
                },
              },
              suyo,
            ],
          }
        : dentroDeListas(suyo, resto, de, a),
    };
  };
  return {
    $cond: [
      { $eq: [{ $type: expresion }, 'object'] },
      { $mergeObjects: [expresion, adentro()] },
      expresion,
    ],
  };
}

/** Los documentos no se validan aquí: se quedan como estaban, y ya se avisó de los que no cumplen. */
const actualizar = (nombre: string, filtro: Valor, cambio: Valor) =>
  `${coleccion(nombre)}.updateMany(${escribirValor(filtro)}, ${escribirValor(cambio)}, { bypassDocumentValidation: true });`;

export function cambiosMongo(cmp: Comparacion): ScriptCambios {
  const { foto, despues, comunes, nuevas, borradas } = cmp;
  const { reales } = foto;
  const advertencias: Advertencia[] = [];
  const advertir = (mensaje: string, consulta?: string) => {
    if (!advertencias.some((a) => a.mensaje === mensaje)) {
      advertencias.push({ mensaje, ...(consulta && { consulta }) });
    }
  };
  const partes: string[] = [];
  const borrar: string[] = [];

  // Primero los nombres de las colecciones. Las que ya no están en el diagrama ceden el suyo.
  const objetos = cambiosObjetos(cmp);
  for (const x of objetos.avisos) advertir(x);
  partes.push(...objetos.quitar);
  borrar.push(...objetos.borrar);
  const deBase = [...foto.contenido.tablas.map((t) => t.nombre), ...reales.ocupados];
  const finales = despues.tablas.map((t) => t.nombre);
  const apartadas = borradas.map((t): Renombre => {
    const libre = () => nombreLibre(`${t.nombre}_antes`, [...deBase, ...finales], exacto);
    return { id: t.id, de: t.nombre, a: finales.includes(t.nombre) ? libre() : t.nombre };
  });
  const renombres = comunes.map((t) => ({
    id: t.antes.id,
    de: t.antes.nombre,
    a: t.despues.nombre,
  }));
  for (const r of ordenarRenombres([...apartadas, ...renombres], deBase)) {
    partes.push(`${coleccion(r.de)}.renameCollection(${escribirTexto(r.a)});`);
  }

  const apartados = new Map(apartadas.map((x) => [x.id, x.a]));
  for (const cambio of comunes) {
    const suya = new CambiosColeccion(cmp, cambio, advertir);
    partes.push(...suya.partes);
    borrar.push(...suya.borrar);
    for (const [id, a] of suya.apartados) apartados.set(id, a);
  }
  for (const t of nuevas) partes.push(coleccionMongo(despues, t));
  partes.push(...objetos.poner);
  for (const { a } of apartadas) borrar.push(`${coleccion(a)}.drop();`);

  const mueve = comunes.some(
    (t) => t.nombre || t.quitados.length || t.campos.some((c) => c.nombre),
  );
  const ocultos = sinDibujar(foto);
  if (ocultos.length && (mueve || borradas.length)) {
    advertir(
      tr(
        'La base tiene vistas o índices que Esquemia no dibuja ({nombres}). Revisa si usan algo de lo que cambia.',
        { nombres: resumir(ocultos) },
      ),
    );
  }
  const script = escribirScript(foto, advertencias, partes, borrar, {
    marca: '//',
    antes: foto.base ? [`db = db.getSiblingDB(${escribirTexto(foto.base)});`] : [],
    numerar: true,
    notas: [tr('Es para mongosh, conectado al servidor donde está la base.')],
  });
  return {
    script,
    advertencias,
    borrar,
    apartados,
  };
}

class CambiosColeccion {
  readonly partes: string[] = [];
  readonly borrar: string[] = [];
  /** Los campos que se van y dejan su nombre a otro. */
  readonly apartados = new Map<string, string>();
  readonly #cmp: Comparacion;
  readonly #cambio: CambioTabla;
  readonly #advertir: (mensaje: string, consulta?: string) => void;
  readonly #nombre: string;
  /** El nombre que tiene cada campo a medida que avanza el script. */
  readonly #nombres: Map<string, string>;

  constructor(
    cmp: Comparacion,
    cambio: CambioTabla,
    advertir: (mensaje: string, consulta?: string) => void,
  ) {
    this.#cmp = cmp;
    this.#cambio = cambio;
    this.#advertir = advertir;
    this.#nombre = cambio.despues.nombre;
    this.#nombres = new Map(cambio.antes.campos.map((c) => [c.id, c.nombre]));
    const { quitar, poner } = this.#indices();
    this.partes.push(...quitar);
    this.#renombrarCampos();
    this.#validador();
    this.partes.push(...poner);
    this.#camposBorrados();
  }

  #padres(c: Campo): Paso[] {
    return antepasados(this.#cambio.antes.campos, c).map((x) => ({
      nombre: this.#nombres.get(x.id) ?? x.nombre,
      lista: !!x.mongo?.lista,
    }));
  }

  #ruta = (c: Campo, nombre = this.#nombres.get(c.id) ?? c.nombre) =>
    [...this.#padres(c).map((x) => x.nombre), nombre].join('.');

  #indices() {
    const { cmp, cambio } = { cmp: this.#cmp, cambio: this.#cambio };
    const { reales, contenido } = cmp.foto;
    const deLaBase = new Map(indicesMongo(contenido, cambio.antes).map((i) => [i.llave, i]));
    const delDiagrama = new Map(indicesMongo(cmp.despues, cambio.despues).map((i) => [i.llave, i]));
    const real = (i: IndiceMongo) => reales.nombres[i.llave] ?? String(i.opciones.name);
    const enBase = (llave: string) => deLaBase.get(llave);
    const donde = coleccion(this.#nombre);

    const pares: { vieja?: IndiceMongo; nueva?: IndiceMongo; igual: boolean }[] = [];
    for (const { vieja, nueva } of cambio.iguales) {
      const [a, b] = [enBase(vieja.llave), delDiagrama.get(nueva.llave)];
      // Un índice no sigue a un campo que cambia de nombre: hay que crearlo otra vez.
      if (!a || !b || clavesDe(a) === clavesDe(b)) continue;
      pares.push({ vieja: a, nueva: b, igual: true });
    }
    const quedan = [...cambio.quitar];
    for (const p of cambio.poner) {
      const i = quedan.findIndex(
        (q) =>
          q.llave === p.llave || (q.campos.join() === p.campos.join() && q.nombre === p.nombre),
      );
      const [vieja] = i < 0 ? [] : quedan.splice(i, 1);
      pares.push({
        vieja: vieja && enBase(vieja.llave),
        nueva: delDiagrama.get(p.llave),
        igual: false,
      });
    }
    for (const q of quedan) pares.push({ vieja: enBase(q.llave), igual: false });

    const seVan = pares.flatMap((p) => (p.vieja ? [real(p.vieja)] : []));
    const usados = [...[...deLaBase.values()].map(real), ...reales.ocupados].filter(
      (x) => !seVan.includes(x),
    );
    const quitar: string[] = [];
    const poner: string[] = [];
    for (const { vieja, nueva, igual } of pares) {
      const soltar = vieja && `${donde}.dropIndex(${escribirTexto(real(vieja))});`;
      if (!nueva) {
        if (soltar) quitar.push(soltar);
        continue;
      }
      const escrito = String(nueva.opciones.name);
      const nombre = nueva.llave.startsWith('in:') ? escrito : nombreLibre(escrito, usados, exacto);
      usados.push(nombre);
      const crear = `${donde}.createIndex(${escribirValor(nueva.claves)}, ${escribirValor({ ...nueva.opciones, name: nombre })});`;
      if (vieja) this.#avisarDetalles(vieja, nueva, real(vieja));
      if (!igual && nueva.opciones.unique) this.#avisarUnico(vieja, nueva);

      const [antes, ahora] = [segundosDe(vieja), segundosDe(nueva)];
      const mismas = igual || (!!vieja && clavesDe(vieja) === clavesDe(nueva));
      if (ahora !== null && !(antes !== null && ahora >= antes && mismas)) {
        this.#advertir(
          tr(
            'Con el índice {indice}, MongoDB borra por su cuenta los documentos de {coleccion} que ya caducaron. Por eso está al final, comentado.',
            { indice: nombre, coleccion: this.#nombre },
          ),
        );
        this.borrar.push(...(soltar ? [soltar] : []), crear);
        continue;
      }
      if (soltar) quitar.push(soltar);
      poner.push(crear);
    }
    return { quitar, poner };
  }

  #avisarDetalles(vieja: IndiceMongo, nueva: IndiceMongo, indice: string) {
    const { detalles } = this.#cmp.foto.reales;
    const detalle = detalles[vieja.llave.replace(/^in:/, '')];
    if (!detalle || vieja.llave !== nueva.llave) return;
    this.#advertir(
      tr('El índice {indice} vuelve sin {detalle}, que Esquemia no guarda.', { indice, detalle }),
    );
  }

  #avisarUnico(vieja: IndiceMongo | undefined, nueva: IndiceMongo) {
    const { antes, despues } = this.#cambio;
    const claves = Object.keys(nueva.claves);
    if (vieja?.opciones.unique && !(vieja.opciones.sparse && !nueva.opciones.sparse)) {
      if (Object.keys(vieja.claves).every((k) => claves.includes(k))) return;
    }
    const porRuta = new Map(despues.campos.map((c) => [rutaCampo(despues.campos, c), c]));
    const viejos = claves.flatMap((k) => {
      const c = antes.campos.find((x) => x.id === porRuta.get(k)?.id);
      return c && ![...antepasados(antes.campos, c), c].some((x) => x.mongo?.lista)
        ? [rutaCampo(antes.campos, c)]
        : [];
    });
    const filtro = Object.fromEntries(viejos.map((k) => [k, existe(true)]));
    const consulta: Valor[] = [
      ...(nueva.opciones.sparse ? [{ $match: filtro }] : []),
      { $group: { _id: viejos.map((k) => `$${k}`), n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ];
    this.#advertir(
      tr('{tabla} ({campos}) deja de poder repetirse: falla si ya hay valores repetidos.', {
        tabla: antes.nombre,
        campos: claves.join(', '),
      }),
      // Dentro de una lista haría falta otra consulta.
      viejos.length < claves.length
        ? undefined
        : `${coleccion(antes.nombre)}.aggregate(${escribirValor(consulta)});`,
    );
  }

  #renombrarCampos() {
    const { antes, despues, campos, quitados } = this.#cambio;
    const padreDe = (c: Campo) => c.mongo?.padre ?? null;
    const nuevos = new Map(despues.campos.map((c) => [c.id, c]));
    const cambian = new Map(campos.filter((c) => c.nombre).map((c) => [c.antes.id, c]));
    // De afuera hacia adentro: la ruta de cada uno ya lleva los nombres nuevos de sus objetos.
    const niveles = [...new Set(antes.campos.map(padreDe))];
    for (const padre of niveles) {
      const hermanos = antes.campos.filter((c) => padreDe(c) === padre);
      const finales = despues.campos.filter((c) => padreDe(c) === padre).map((c) => c.nombre);
      const enBase = hermanos.map((c) => c.nombre);
      const pedidos = hermanos.flatMap((c): Renombre[] => {
        const libre = () => nombreLibre(`${c.nombre}_antes`, [...enBase, ...finales], exacto);
        if (quitados.includes(c)) {
          return finales.includes(c.nombre) ? [{ id: c.id, de: c.nombre, a: libre() }] : [];
        }
        const nuevo = nuevos.get(c.id);
        if (!nuevo || !cambian.has(c.id)) return [];
        if (padreDe(nuevo) !== padre) {
          this.#advertir(
            tr('{campo} cambia de objeto. El script no mueve sus valores: hazlo a mano.', {
              campo: `${antes.nombre}.${rutaCampo(antes.campos, c)}`,
            }),
          );
          return [];
        }
        return [{ id: c.id, de: c.nombre, a: nuevo.nombre }];
      });
      const porId = new Map(hermanos.map((c) => [c.id, c]));
      for (const { id, a } of pedidos) {
        const c = porId.get(id);
        if (!c) continue;
        if (quitados.includes(c)) this.apartados.set(id, a);
        this.#avisarNombre(c, a);
      }
      for (const { id, de, a } of ordenarRenombres(pedidos, enBase)) {
        const c = porId.get(id);
        if (c) this.#renombrar(c, de, a);
      }
    }
  }

  #renombrar(c: Campo, de: string, a: string) {
    const [vieja, nueva] = [this.#ruta(c, de), this.#ruta(c, a)];
    const padres = this.#padres(c);
    const filtro = { [vieja]: existe(true), [nueva]: existe(false) };
    this.partes.push(
      actualizar(
        this.#nombre,
        filtro,
        padres.some((p) => p.lista)
          ? [{ $replaceWith: dentroDeListas('$$ROOT', padres, de, a) }, { $unset: vieja }]
          : { $rename: { [vieja]: nueva } },
      ),
    );
    this.#nombres.set(c.id, a);
  }

  #avisarNombre(c: Campo, nuevo: string) {
    const { nombre, campos } = this.#cambio.antes;
    const ruta = rutaCampo(campos, c);
    this.#advertir(
      tr(
        '{campo} pasa a llamarse {nombre}: el script modifica todos los documentos que lo tienen, menos los que ya tengan los dos.',
        { campo: `${nombre}.${ruta}`, nombre: nuevo },
      ),
      `${coleccion(nombre)}.countDocuments(${escribirValor({ [ruta]: existe(true) })});`,
    );
  }

  #validador() {
    const { antes, despues, agregados, quitados, campos, opciones, comentario } = this.#cambio;
    const { reales } = this.#cmp.foto;
    const sinValidador = reales.opciones[antes.id] === SIN_VALIDADOR;
    const deCampos = agregados.length || quitados.length || campos.length;
    if (!deCampos && !opciones && !comentario) return;
    const soloNombres =
      !agregados.length &&
      !quitados.length &&
      !opciones &&
      !campos.some((c) => c.tipo || c.nulo || c.comentario);
    if (sinValidador && soloNombres && !comentario) return;

    const { accion } = opcionesColeccion(despues);
    const reglas = validadorMongo(despues);
    const orden = {
      collMod: this.#nombre,
      ...reglas,
      validationAction: accion === 'warn' ? 'warn' : 'error',
    };
    this.partes.push(`db.runCommand(${escribirValor(orden)});`);

    if (sinValidador) {
      this.#advertir(
        tr('{coleccion} no tenía validador, y el script le pone uno.', { coleccion: antes.nombre }),
      );
    }
    const rutas = new Set(antes.campos.map((c) => rutaCampo(antes.campos, c)));
    const pierde = (reales.detalles[antes.id] ?? '')
      .split(', ')
      .filter((x) => x && !DE_LA_COLECCION.test(x) && !rutas.has(x));
    if (pierde.length) {
      this.#advertir(
        tr('El validador de {coleccion} queda sin {detalle}, que Esquemia no guarda.', {
          coleccion: antes.nombre,
          detalle: pierde.join(', '),
        }),
      );
    }
    const pideMas =
      sinValidador ||
      agregados.length > 0 ||
      (quitados.length > 0 && opcionesColeccion(despues).cerrada) ||
      campos.some((c) => c.tipo || (c.nulo && !c.despues.nulo)) ||
      opciones;
    if (!pideMas || accion === 'warn') return;
    const mueve = this.#nombre !== antes.nombre || campos.some((c) => c.nombre);
    const datos = { coleccion: this.#nombre };
    this.#advertir(
      mueve
        ? tr(
            '{coleccion} cambia sus reglas. Los documentos guardados no se revisan, pero los que no las cumplan ya no se podrán modificar. Después de ejecutar el script, esto los cuenta:',
            datos,
          )
        : tr(
            '{coleccion} cambia sus reglas. Los documentos guardados no se revisan, pero los que no las cumplan ya no se podrán modificar. Esto los cuenta:',
            datos,
          ),
      `${coleccion(this.#nombre)}.countDocuments(${escribirValor({ $nor: [reglas.validator ?? {}] })});`,
    );
  }

  #camposBorrados() {
    const { antes, quitados } = this.#cambio;
    const seVan = new Set(quitados.map((c) => c.id));
    const rutas = quitados
      // Con el objeto se va lo que tiene dentro.
      .filter((c) => !c.pk && !antepasados(antes.campos, c).some((x) => seVan.has(x.id)))
      .map((c) => this.#ruta(c));
    if (!rutas.length) return;
    const filtro = { $or: rutas.map((r) => ({ [r]: existe(true) })) };
    this.borrar.push(actualizar(this.#nombre, filtro, [{ $unset: rutas }]));
  }
}

/** Lo que tiene la colección y no su validador: el script no lo toca. */
const DE_LA_COLECCION =
  /^(capped|timeseries|clusteredIndex|collation|encryptedFields|validationLevel: .*)$/;

/** En un índice de texto no importa el orden de los campos. */
const clavesDe = ({ claves }: IndiceMongo) => {
  const lista = Object.entries(claves);
  return JSON.stringify(lista.some(([, x]) => x === 'text') ? lista.sort() : lista);
};

const segundosDe = (i: IndiceMongo | undefined): number | null => {
  const segundos = i?.opciones.expireAfterSeconds;
  return typeof segundos === 'number' ? segundos : null;
};
