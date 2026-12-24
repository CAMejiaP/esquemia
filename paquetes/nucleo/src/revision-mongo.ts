import { type Campo, type ContenidoDiagrama, opcionesBase, type Tabla } from './diagrama.ts';
import { cantidad, indicesMongo, limiteNumero } from './mongo.ts';
import {
  borrarRelacion,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  esClave,
  marcarDestinoUnico,
  nombreLibre,
} from './operaciones.ts';
import { opcionesIndice } from './operaciones-mongo.ts';
import { type Problema, repetidos } from './problema.ts';
import { antepasados, rutaCampo, SIN_LIMITES, tipoMongo } from './tipos-mongo.ts';

const exacto = (nombre: string) => nombre;
const bytes = (texto: string) => new TextEncoder().encode(texto).length;

/** MongoDB suma el nombre de la base, el punto y el de la colección. */
const BYTES_COLECCION = 255 - 64;
const NIVELES = 40;
const CAMPOS_INDICE = 32;
const CADUCA_MAXIMA = 2147483647;

function problemaColeccion(nombre: string): string | null {
  if (!nombre.trim()) return 'no tiene nombre';
  if (nombre !== nombre.trim()) return 'empieza o termina con un espacio';
  if (/[$\0]/.test(nombre)) return 'no puede llevar $ en su nombre';
  if (nombre.startsWith('.')) return 'no puede empezar con un punto';
  if (nombre.startsWith('system.')) return 'no puede empezar con system., que es de MongoDB';
  if (bytes(nombre) > BYTES_COLECCION) return 'tiene un nombre demasiado largo';
  return null;
}

function problemaCampo(nombre: string): string | null {
  if (!nombre.trim()) return 'no tiene nombre';
  if (nombre !== nombre.trim()) return 'empieza o termina con un espacio';
  if (/[.\0]/.test(nombre)) return 'no puede llevar puntos en su nombre';
  if (nombre.startsWith('$')) return 'no puede empezar con $';
  if (nombre === '__proto__') return 'usa un nombre reservado';
  return null;
}

function problemaBase(nombre: string): string | null {
  if (!nombre.trim()) return 'no tiene nombre';
  if (/[\s/\\."$*<>:|?\0]/.test(nombre))
    return 'no admite espacios ni los símbolos / \\ . " $ * < > : | ?';
  if (bytes(nombre) > 63) return 'tiene un nombre de más de 63 letras';
  return null;
}

/** MongoDB usa PCRE, que admite cosas que JavaScript no: se quitan antes de comprobar el resto. */
function patronValido(patron: string): boolean {
  try {
    new RegExp(
      patron
        .replace(/^\(\?[imsx]+\)/, '')
        .replaceAll('(?>', '(?:')
        .replace(/([+*?}])\+/g, '$1'),
    );
    return true;
  } catch {
    return false;
  }
}

function problemaLimites(c: Campo): string | null {
  const m = c.mongo;
  if (!m) return null;
  const esNumero = tipoMongo(c.tipo)?.numero;
  const leer = (texto: string) => (esNumero ? limiteNumero(c.tipo, texto) : cantidad(texto));
  for (const [cual, texto] of [
    ['mínimo', m.minimo],
    ['máximo', m.maximo],
  ] as const) {
    if (texto.trim() && leer(texto) === null) {
      return esNumero
        ? `el ${cual} ${texto} no es un número que quepa en ${c.tipo}`
        : `el ${cual} de letras debe ser un número entero`;
    }
  }
  for (const texto of [m.minElementos, m.maxElementos]) {
    if (texto.trim() && cantidad(texto) === null) {
      return 'la cantidad de elementos debe ser un número entero';
    }
  }
  if (m.patron && !patronValido(m.patron)) return 'la expresión regular no está bien escrita';
  return null;
}

/** Un valor por defecto que la propia validación rechazaría. */
function problemaPorDefecto(c: Campo): string | null {
  const valor = c.porDefecto?.trim();
  if (!valor || c.mongo?.lista) return null;
  if (valor === 'null') {
    return c.mongo?.aceptaNull ? null : 'su valor por defecto es null, pero no lo acepta';
  }
  if (c.tipo === 'bool' && !/^(true|false)$/.test(valor)) {
    return 'su valor por defecto debe ser true o false';
  }
  if (tipoMongo(c.tipo)?.numero && limiteNumero(c.tipo, valor) === null) {
    return `su valor por defecto, ${valor}, no es un número que quepa en ${c.tipo}`;
  }
  if (c.valores.length && !c.valores.includes(valor)) {
    return `su valor por defecto, ${valor}, no está entre los permitidos`;
  }
  return null;
}

/** Límites que ningún documento puede cumplir. MongoDB los acepta igual. */
function limitesAlReves(c: Campo): boolean {
  const m = c.mongo;
  if (!m) return false;
  const alReves = (a: string, b: string) => !!a.trim() && !!b.trim() && Number(a) > Number(b);
  return alReves(m.minimo, m.maximo) || alReves(m.minElementos, m.maxElementos);
}

/** Busca lo que haría fallar el script en MongoDB 8.0 y 9.0, y da algunos consejos. */
export function revisarMongo(contenido: ContenidoDiagrama): Problema[] {
  const problemas: Problema[] = [];
  const agregar = (p: Problema) => problemas.push(p);
  const { tablas, relaciones } = contenido;
  const base = opcionesBase(contenido);

  const enBase = base.crear && problemaBase(base.nombre);
  if (enBase) {
    agregar({
      nivel: 'error',
      mensaje: `La base de datos ${enBase}.`,
      arreglo: {
        etiqueta: 'No elegir la base en el script',
        aplicar: (c) => cambiarBase(c, { crear: false }),
      },
    });
  }
  for (const t of repetidos(tablas, (t) => t.nombre)) {
    const nombre = nombreLibre(
      t.nombre,
      tablas.map((x) => x.nombre),
      exacto,
    );
    agregar({
      nivel: 'error',
      mensaje: `Hay más de una colección llamada ${t.nombre}.`,
      tabla: t.id,
      arreglo: {
        etiqueta: `Llamarla ${nombre}`,
        aplicar: (c) => cambiarTabla(c, t.id, { nombre }),
      },
    });
  }
  for (const t of tablas) {
    revisarColeccion(t, agregar);
    revisarIndices(contenido, t, agregar);
  }
  for (const r of relaciones) {
    const origen = tablas.find((t) => t.id === r.origen);
    const destino = tablas.find((t) => t.id === r.destino);
    const campo = destino?.campos.find((c) => c.id === r.pares[0]?.destino);
    const guarda = origen?.campos.find((c) => c.id === r.pares[0]?.origen);
    if (!origen || !destino || !campo || !guarda) continue;
    if (guarda.tipo !== campo.tipo) {
      agregar({
        nivel: 'aviso',
        mensaje: `${origen.nombre}.${rutaCampo(origen.campos, guarda)} apunta a campos de tipos distintos, y solo puede tener uno.`,
        relacion: r.id,
        arreglo: { etiqueta: 'Borrar la referencia', aplicar: (c) => borrarRelacion(c, r.id) },
      });
    }
    if (esClave(destino, campo)) continue;
    agregar({
      nivel: 'aviso',
      mensaje: `${origen.nombre} apunta a ${destino.nombre}.${rutaCampo(destino.campos, campo)}, que se puede repetir.`,
      relacion: r.id,
      arreglo: {
        etiqueta: `Marcar ${campo.nombre} como único`,
        aplicar: (c) => marcarDestinoUnico(c, r.id),
      },
    });
  }
  return problemas.sort((a, b) => Number(a.nivel === 'aviso') - Number(b.nivel === 'aviso'));
}

function revisarColeccion(t: Tabla, agregar: (p: Problema) => void): void {
  const coleccion = t.nombre || 'Sin nombre';
  const problema = problemaColeccion(t.nombre);
  if (problema) {
    agregar({
      nivel: 'error',
      mensaje: `Una colección ${problema}${t.nombre.trim() && `: ${t.nombre}`}.`,
      tabla: t.id,
    });
  }
  const clave = (c: Campo) => (c.nombre ? `${c.mongo?.padre}\0${c.nombre}` : '');
  for (const c of repetidos(t.campos, clave)) {
    const nombre = nombreLibre(
      c.nombre,
      t.campos.filter((x) => x.mongo?.padre === c.mongo?.padre).map((x) => x.nombre),
      exacto,
    );
    agregar({
      nivel: 'error',
      mensaje: `${coleccion} tiene más de un campo ${rutaCampo(t.campos, c)}.`,
      tabla: t.id,
      campo: c.id,
      arreglo: {
        etiqueta: `Llamarlo ${nombre}`,
        aplicar: (x) => cambiarCampo(x, t.id, c.id, { nombre }),
      },
    });
  }

  for (const c of t.campos) {
    const lugar = `${coleccion}.${rutaCampo(t.campos, c) || 'sin nombre'}`;
    const decir = (nivel: Problema['nivel'], mensaje: string, arreglo?: Problema['arreglo']) =>
      agregar({
        nivel,
        mensaje: `${lugar}: ${mensaje}.`,
        tabla: t.id,
        campo: c.id,
        ...(arreglo && { arreglo }),
      });
    const cambiar = (etiqueta: string, datos: Partial<Campo>): Problema['arreglo'] => ({
      etiqueta,
      aplicar: (x) => cambiarCampo(x, t.id, c.id, datos),
    });

    if (!tipoMongo(c.tipo)) decir('error', `${c.tipo} no es un tipo de MongoDB`);
    const enNombre = problemaCampo(c.nombre);
    if (enNombre) decir('error', `el campo ${enNombre}`);
    const enLimites = problemaLimites(c);
    if (enLimites) {
      const { padre, lista, aceptaNull } = c.mongo ?? SIN_LIMITES;
      decir(
        'error',
        enLimites,
        cambiar('Quitar los límites', { mongo: { ...SIN_LIMITES, padre, lista, aceptaNull } }),
      );
    } else if (limitesAlReves(c)) {
      decir('aviso', 'el mínimo es mayor que el máximo, así que ningún valor sirve');
    }
    const enPorDefecto = problemaPorDefecto(c);
    if (enPorDefecto) {
      decir('aviso', enPorDefecto, cambiar('Quitar el valor por defecto', { porDefecto: null }));
    }
    const valoresRepetidos = repetidos(c.valores, (v) => `=${v}`);
    if (valoresRepetidos.length) {
      decir(
        'error',
        `el valor ${valoresRepetidos[0]} está repetido`,
        cambiar('Quitar los repetidos', { valores: [...new Set(c.valores)] }),
      );
    }
    if (antepasados(t.campos, c).length > NIVELES) {
      decir('error', `está dentro de más de ${NIVELES} objetos`);
    }
    if (c.tipo === 'object' && !t.campos.some((x) => x.mongo?.padre === c.id)) {
      decir('aviso', 'es un objeto sin campos, así que se podrá guardar cualquier cosa dentro');
    }
    if (c.unico && c.mongo?.aceptaNull) {
      decir(
        'aviso',
        'es único y acepta null, pero solo un documento podrá tener null',
        cambiar('No aceptar null', { mongo: { ...c.mongo, aceptaNull: false } }),
      );
    }
  }
}

function revisarIndices(
  contenido: ContenidoDiagrama,
  t: Tabla,
  agregar: (p: Problema) => void,
): void {
  const coleccion = t.nombre || 'Sin nombre';
  const borrar = (id: string): Problema['arreglo'] => ({
    etiqueta: 'Borrar el índice',
    aplicar: (c) => cambiarTabla(c, t.id, { indices: t.indices.filter((i) => i.id !== id) }),
  });
  const decir = (nivel: Problema['nivel'], mensaje: string, arreglo?: Problema['arreglo']) =>
    agregar({
      nivel,
      mensaje: `${coleccion}: ${mensaje}.`,
      tabla: t.id,
      ...(arreglo && { arreglo }),
    });

  for (const i of repetidos(t.indices, (i) => i.nombre)) {
    const nombre = nombreLibre(
      i.nombre,
      t.indices.map((x) => x.nombre),
      exacto,
    );
    decir('error', `hay más de un índice llamado ${i.nombre}`, {
      etiqueta: `Llamarlo ${nombre}`,
      aplicar: (c) => cambiarIndice(c, t.id, i.id, { nombre }),
    });
  }

  const generados = indicesMongo(contenido, t);
  const forma = (claves: object) => JSON.stringify(Object.entries(claves));
  const textos = t.indices.filter((i) => opcionesIndice(i).texto);
  for (const i of t.indices) {
    const { texto, caduca } = opcionesIndice(i);
    const nombre = `el índice ${i.nombre || 'sin nombre'}`;
    const campos = i.campos.flatMap((id) => t.campos.find((c) => c.id === id) ?? []);
    if (!i.nombre.trim()) decir('error', 'un índice no tiene nombre');
    else if (/^(\*|_id_)$|\0/.test(i.nombre)) decir('error', `${nombre} usa un nombre reservado`);
    if (!campos.length) {
      decir('error', `${nombre} no tiene campos`, borrar(i.id));
      continue;
    }
    if (campos.length > CAMPOS_INDICE) {
      decir('error', `${nombre} tiene más de ${CAMPOS_INDICE} campos`);
    }
    if (campos.length === 1 && campos[0]?.pk) {
      decir('error', `${nombre} sobra, porque _id ya tiene el suyo`, borrar(i.id));
      continue;
    }

    if (texto) {
      if (i !== textos[0]) {
        decir(
          'error',
          `${nombre} no se puede crear: solo cabe un índice de texto por colección`,
          borrar(i.id),
        );
      }
      const otro = campos.find((c) => c.tipo !== 'string' && c.tipo !== 'mixed');
      if (otro) decir('aviso', `${nombre} no encontrará nada en ${otro.nombre}, que no es texto`);
    } else {
      const propio = generados.find((x) => x.id === i.id);
      const igual = generados.find(
        (x) => x !== propio && propio && forma(x.claves) === forma(propio.claves),
      );
      const anterior =
        igual && generados.indexOf(igual) < generados.indexOf(propio as typeof igual);
      if (igual && anterior) {
        const chocan =
          !!igual.opciones.unique === i.unico &&
          !!igual.opciones.sparse === !!propio?.opciones.sparse;
        decir(
          chocan ? 'error' : 'aviso',
          `${nombre} sobra, porque ${String(igual.opciones.name)} ya tiene los mismos campos`,
          borrar(i.id),
        );
      }
      // Dos listas en un mismo índice: se crea, pero después no deja guardar documentos.
      const listas = new Set(
        campos.flatMap((c) => {
          const lista = [...antepasados(t.campos, c), c].find((x) => x.mongo?.lista);
          return lista ? [lista.nombre] : [];
        }),
      );
      if (listas.size > 1) {
        decir('error', `${nombre} no puede juntar dos listas: ${[...listas].join(' y ')}`);
      }
    }

    if (!caduca.trim()) continue;
    const quitar: Problema['arreglo'] = {
      etiqueta: 'Que no caduquen',
      aplicar: (c) => cambiarIndice(c, t.id, i.id, { mongo: { ...opcionesIndice(i), caduca: '' } }),
    };
    if (!/^\d+$/.test(caduca) || Number(caduca) > CADUCA_MAXIMA) {
      decir(
        'error',
        `${nombre} necesita los segundos en un número de 0 a ${CADUCA_MAXIMA}`,
        quitar,
      );
    } else if (campos.length > 1) {
      decir('error', `${nombre} debe tener un solo campo para que los documentos caduquen`, quitar);
    } else if (campos[0]?.tipo !== 'date') {
      decir(
        'aviso',
        `${nombre} no borrará nada, porque ${campos[0]?.nombre} no es una fecha`,
        quitar,
      );
    }
  }
}
