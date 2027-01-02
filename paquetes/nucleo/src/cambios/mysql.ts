import { type Campo, opcionesBase, type Tabla } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import {
  campoMysql,
  LARGO_NOMBRE,
  nombreMysql,
  paresOrdenados,
  tablaMysql,
  textoMysql,
  tipoSql,
} from '../mysql.ts';
import { sinAcentos } from '../operaciones.ts';
import { seResume } from '../revision-mysql.ts';
import { timestampObligatorio } from '../version-minima.ts';
import type { CambioCampo, Comparacion } from './comparar.ts';
import { piezasDe } from './piezas.ts';
import { Plan, type PlanTabla, type ScriptCambios } from './plan.ts';

const TEXTO = /char|text|enum|set/i;
/** Con una condición sobre uno de estos, MySQL copia la tabla para cambiar cualquier nombre. */
const COPIA_AL_RENOMBRAR =
  /^(date|time|datetime|timestamp|enum|set|(tiny|medium|long)(text|blob))$/i;
/**
 * MariaDB no convierte directamente entre una figura, un UUID, una dirección IPv6 y un número o una
 * fecha: hay que pasar por un texto. Los demás tipos son texto, o se convierten.
 */
const familiaMaria = (tipo: string) =>
  /^(geometry|point|linestring|polygon)$/i.test(tipo)
    ? 'figura'
    : /^(uuid|inet6)$/i.test(tipo)
      ? tipo
      : /char|text|blob|binary|enum|set|json/i.test(tipo)
        ? ''
        : 'numero';
const pasaPorTexto = (a: Campo, b: Campo) => {
  const [de, hacia] = [familiaMaria(a.tipo), familiaMaria(b.tipo)];
  return !!de && !!hacia && de !== hacia;
};
/** MySQL no llena un campo nuevo con algo que daría un valor distinto en cada réplica. */
const CAMBIANTE =
  /\b(uuid|uuid_short|uuid_to_bin|rand|random_bytes|sysdate|user|current_user|session_user|system_user|connection_id)\b/i;

/**
 * MySQL y MariaDB guardan cada cambio apenas termina, sin vuelta atrás: por eso todo lo de una tabla
 * va en un solo ALTER, que se hace entero o no se hace.
 */
export function cambiosMysql(cmp: Comparacion): ScriptCambios {
  const { foto } = cmp;
  const { reales } = foto;
  const esMaria = cmp.motor === 'mariadb';
  /**
   * Con una condición sobre una fecha, un ENUM o un MEDIUMTEXT, MySQL copia la tabla solo para cambiar un
   * nombre, y no lo hace si el campo es de una clave foránea: hay que quitarla antes. A MariaDB le pasa
   * con un único de un texto largo, que guarda resumido.
   */
  const copiaAlRenombrar = (relacion: string, tocados: Map<string, CambioCampo>) => {
    const r = cmp.foto.contenido.relaciones.find((x) => x.id === relacion);
    const con = (id: string | undefined, campos: string[] = []) => {
      const t = cmp.foto.contenido.tablas.find((x) => x.id === id);
      return (
        !!t &&
        campos.some((c) => tocados.get(c)?.nombre) &&
        piezasDe(cmp.motor, cmp.foto.contenido, t).some((p) => {
          const suyos = t.campos.filter((c) => p.campos.includes(c.id));
          return esMaria
            ? p.clase === 'unico' && seResume(suyos)
            : p.clase === 'check' && suyos.some((c) => COPIA_AL_RENOMBRAR.test(c.tipo));
        })
      );
    };
    return (
      con(
        r?.origen,
        r?.pares.map((x) => x.origen),
      ) ||
      con(
        r?.destino,
        r?.pares.map((x) => x.destino),
      )
    );
  };
  // Si además cambia un tipo o la clave, MySQL copia la tabla entera.
  const seCopian = new Set(
    cmp.comunes
      .filter((c) => c.campos.some((x) => x.tipo) || c.quitar.some((p) => p.clase === 'pk'))
      .flatMap((c) => c.campos.filter((x) => x.nulo).map((x) => x.antes.id)),
  );
  /**
   * MySQL no pone ni quita el AUTO_INCREMENT de un campo que una clave foránea use, de ningún lado. Y al
   * copiar la tabla, tampoco lo vuelve obligatorio.
   */
  const atado = (relacion: string, tocados: Map<string, CambioCampo>) =>
    !!cmp.foto.contenido.relaciones
      .find((x) => x.id === relacion)
      ?.pares.some((x) =>
        [x.origen, x.destino].some((id) => tocados.get(id)?.autoincremento || seCopian.has(id)),
      );
  const plan = new Plan(cmp, {
    nombrar: nombreMysql,
    maximo: LARGO_NOMBRE,
    medir: (n) => [...n].length,
    // Los nombres de las claves foráneas no distinguen los acentos.
    clave: sinAcentos,
    largo: (campo) => `CHAR_LENGTH(${campo})`,
    // Un campo no puede cambiar de nombre mientras una condición lo use.
    estorba: (p, tocados) =>
      p.clase === 'check'
        ? p.campos.some((id) => tocados.get(id)?.nombre || tocados.get(id)?.tipo)
        : p.clase === 'fk' &&
          ((!esMaria && atado(p.elemento.id, tocados)) || copiaAlRenombrar(p.elemento.id, tocados)),
    adivinar: (p, t) =>
      p.clase === 'pk'
        ? 'PRIMARY'
        : p.llave.startsWith('uq:')
          ? (t.campos.find((c) => c.id === p.campos[0])?.nombre ?? null)
          : null,
  });
  plan.revisar();
  for (const { cambio: c } of plan.tablas) {
    const cambian = new Set([
      ...c.agregados.map((x) => x.id),
      ...c.campos.filter((x) => x.tipo || x.nulo || x.defecto).map((x) => x.despues.id),
    ]);
    if (!c.despues.campos.some((x) => x.tipo === 'TIMESTAMP' && cambian.has(x.id))) continue;
    const soloEsta = { ...cmp.despues, tablas: [c.despues] };
    for (const x of timestampObligatorio(soloEsta, esMaria ? '10.10' : '8.0')) {
      if (!x.enSilencio) plan.advertir(x.mensaje);
    }
  }
  plan.revisarBorrados();

  const [deBase, deDiagrama] = [plan.antes, plan.despues].map((c) => opcionesBase(c).intercalacion);
  const intercalacion = deBase === deDiagrama ? '' : `COLLATE ${deDiagrama}`;

  /** Como estaba en la base, si no cambia de tipo: así conserva lo que el diagrama no dice. */
  const definicion = (c: Campo, antes?: Campo): string => {
    // MariaDB guarda un JSON como un LONGTEXT que se revisa: escrito así perdería la revisión.
    const crudo = esMaria && c.tipo === 'JSON' ? undefined : reales.tipos[c.id];
    const cambia = plan.tocados.get(c.id)?.tipo;
    const tipo = antes && crudo && !cambia ? crudo : tipoSql(c);
    const suya = antes && TEXTO.test(antes.tipo) ? reales.colaciones[c.id] : undefined;
    const colacion = TEXTO.test(c.tipo) ? (suya ?? (antes && !cambia ? '' : intercalacion)) : '';
    const extra = antes ? (reales.detalles[c.id] ?? '').replaceAll(', ', ' ') : '';
    return [campoMysql(c, `${tipo} ${colacion}`.trim()), extra].filter(Boolean).join(' ');
  };

  const quitadas = new Set(plan.foraneasQuitar.map((x) => x.pieza.elemento.id));
  const enForanea = new Set(
    plan.antes.relaciones
      .filter((r) => !quitadas.has(r.id))
      .flatMap((r) => r.pares.flatMap((p) => [p.origen, p.destino])),
  );

  const alterar = ({ cambio, quitar, poner }: PlanTabla): string => {
    const { despues, agregados, quitados, campos, renombrar } = cambio;
    const principales: string[] = [];
    const lineas = principales;
    const despuesDeLlenar: string[] = [];
    const cambiantes = agregados.filter(
      (c) => c.porDefecto?.trim().startsWith('(') && CAMBIANTE.test(c.porDefecto),
    );
    // MySQL no cambia el nombre de un campo de una clave foránea en un ALTER que además tenga que
    // copiar la tabla: los nombres van antes, en el suyo.
    const nombresAparte: string[] = [];
    const otrosNombres = campos.filter((c) => c.nombre && !reales.calculados.includes(c.antes.id));
    const aparte =
      otrosNombres.some((c) => enForanea.has(c.antes.id)) &&
      (campos.some((c) => c.tipo || c.nulo || c.defecto || c.autoincremento) ||
        [quitar, poner, agregados].some((x) => x.length));
    for (const { pieza, nombre } of quitar) {
      if (pieza.clase === 'pk') lineas.push('DROP PRIMARY KEY');
      else if (pieza.clase !== 'check') lineas.push(`DROP INDEX ${nombreMysql(nombre)}`);
    }
    const porTexto = campos
      .filter((c) => esMaria && c.tipo && !reales.calculados.includes(c.antes.id))
      .filter((c) => pasaPorTexto(c.antes, c.despues))
      .map(({ antes: a }) => {
        // Una figura puede ser muy larga. Los demás pueden estar en un índice, que pide una medida.
        const medio = familiaMaria(a.tipo) === 'figura' ? 'LONGTEXT' : 'VARCHAR(100)';
        const nombre = nombreMysql(a.nombre);
        return `CHANGE COLUMN ${nombre} ${nombre} ${medio} ${a.nulo ? 'NULL' : 'NOT NULL'}`;
      });
    for (const c of campos) {
      const [viejo, nuevo] = [nombreMysql(c.antes.nombre), nombreMysql(c.despues.nombre)];
      if (reales.calculados.includes(c.antes.id)) {
        // El MySQL que no guarda las condiciones tampoco puede cambiarle el nombre así.
        if (c.nombre && !foto.sinCondiciones) {
          (aparte ? nombresAparte : lineas).push(`RENAME COLUMN ${viejo} TO ${nuevo}`);
        }
      } else if (aparte && c.nombre) {
        const igual = { ...c.antes, nombre: c.despues.nombre };
        nombresAparte.push(`CHANGE COLUMN ${viejo} ${definicion(igual, c.antes)}`);
        if (c.tipo || c.nulo || c.defecto || c.autoincremento || c.comentario) {
          lineas.push(`CHANGE COLUMN ${nuevo} ${definicion(c.despues, c.antes)}`);
        }
      } else lineas.push(`CHANGE COLUMN ${viejo} ${definicion(c.despues, c.antes)}`);
    }
    for (const c of quitados) {
      const nombre = plan.nombreDe(c);
      // Sin su clave no puede seguir numerándose, y solo se numera un campo por tabla.
      const sinNumerar =
        c.autoincremento &&
        (quitar.some((x) => x.pieza.campos.includes(c.id)) ||
          [...agregados, ...campos.map((x) => x.despues)].some((x) => x.autoincremento));
      if (nombre === c.nombre && !sinNumerar) continue;
      const queda = { ...c, nombre, autoincremento: c.autoincremento && !sinNumerar };
      const linea = `CHANGE COLUMN ${nombreMysql(c.nombre)} ${definicion(queda, c)}`;
      (aparte && !sinNumerar ? nombresAparte : lineas).push(linea);
    }
    for (const c of agregados) {
      const anterior = despues.campos[despues.campos.indexOf(c) - 1];
      const lugar = anterior ? `AFTER ${nombreMysql(anterior.nombre)}` : 'FIRST';
      const cambiante = !esMaria && cambiantes.includes(c);
      const suya = definicion(cambiante ? { ...c, porDefecto: null } : c);
      lineas.push(`ADD COLUMN ${suya} ${lugar}`);
      if (cambiante) {
        despuesDeLlenar.push(`ALTER COLUMN ${nombreMysql(c.nombre)} SET DEFAULT ${c.porDefecto}`);
      }
    }
    for (const { real, nombre } of renombrar) {
      lineas.push(`RENAME INDEX ${nombreMysql(real)} TO ${nombreMysql(nombre)}`);
    }
    for (const { pieza, nombre } of poner) {
      const lineas = pieza.campos.some((id) => cambiantes.some((c) => c.id === id))
        ? despuesDeLlenar
        : principales;
      const suyos = plan.lista(despues, enOrden(pieza.elemento, pieza.campos));
      if (pieza.clase === 'pk') lineas.push(`ADD PRIMARY KEY ${suyos}`);
      else if (pieza.clase === 'check') {
        const r = despues.restricciones.find((x) => x.id === pieza.elemento.id);
        const cual = nombre && `CONSTRAINT ${nombreMysql(nombre)} `;
        lineas.push(`ADD ${cual}CHECK (${r?.expresion.trim()})`);
      } else {
        const prefijo = pieza.clase === 'unico' ? 'uq' : 'ix';
        const suyo =
          nombre ||
          plan.nombreNuevo(prefijo, despues.nombre, ...plan.nombresDe(despues, pieza.campos));
        const clase = pieza.clase === 'unico' ? 'UNIQUE KEY' : 'KEY';
        lineas.push(`ADD ${clase} ${nombreMysql(suyo)} ${suyos}`);
      }
    }
    if (cambio.comentario) lineas.push(`COMMENT = ${textoMysql(despues.comentario)}`);
    const partes = [
      porTexto.length ? enUna(despues, porTexto) : '',
      nombresAparte.length ? enUna(despues, nombresAparte) : '',
      lineas.length ? enUna(despues, lineas) : '',
    ];
    if (despuesDeLlenar.length) {
      const valores = cambiantes.map((c) => `${nombreMysql(c.nombre)} = ${c.porDefecto}`);
      partes.push(
        `UPDATE ${nombreMysql(despues.nombre)} SET ${valores.join(', ')};`,
        enUna(despues, despuesDeLlenar),
      );
    }
    return partes.filter(Boolean).join('\n\n');
  };

  /** El índice de una relación va en el orden de la clave a la que apunta. */
  const enOrden = (elemento: { clase: string; id: string }, campos: string[]) => {
    const r =
      elemento.clase === 'relacion' && plan.despues.relaciones.find((x) => x.id === elemento.id);
    const destino = r && plan.tablaDespues(r.destino);
    return r && destino ? [...new Set(paresOrdenados(r, destino).map((p) => p.origen))] : campos;
  };

  const porTabla = <T extends { pieza: { tabla: string } }>(lista: T[]) =>
    [...Map.groupBy(lista, (x) => x.pieza.tabla)].flatMap(([id, suyas]) => {
      const t = plan.tablaAntes(id);
      return t ? [[t, suyas] as [Tabla, T[]]] : [];
    });
  const enUna = (t: Tabla, lineas: string[]) =>
    `ALTER TABLE ${nombreMysql(t.nombre)}\n  ${lineas.join(',\n  ')};`;

  const quitaCondiciones = plan.tablas.some((p) => p.quitar.some((x) => x.pieza.clase === 'check'));
  if (!esMaria && !foto.base && quitaCondiciones) {
    plan.advertir(
      tr(
        'Si tu base es anterior a MySQL 8.0.16, quita del script los DROP CHECK: esas versiones no guardan las condiciones.',
      ),
    );
  }

  const partes = [
    ...plan.objetos.quitar,
    ...porTabla(plan.foraneasQuitar).map(([t, suyas]) =>
      enUna(
        t,
        suyas.map((x) => `DROP FOREIGN KEY ${nombreMysql(x.nombre)}`),
      ),
    ),
    ...porTabla(plan.tablas.flatMap((p) => p.quitar.filter((x) => x.pieza.clase === 'check'))).map(
      ([t, suyas]) =>
        enUna(
          t,
          suyas.map((x) => `DROP ${esMaria ? 'CONSTRAINT' : 'CHECK'} ${nombreMysql(x.nombre)}`),
        ),
    ),
  ];
  const nombres = plan.renombresTablas();
  if (nombres.length) {
    partes.push(
      `RENAME TABLE ${nombres.map((x) => `${nombreMysql(x.de)} TO ${nombreMysql(x.a)}`).join(', ')};`,
    );
  }
  partes.push(...cmp.nuevas.map((t) => tablaMysql(plan.despues, t)), ...plan.tablas.map(alterar));
  for (const x of plan.foraneasPoner) {
    const f = plan.foranea(x);
    if (!f) continue;
    const { alBorrar, alActualizar } = f.relacion;
    partes.push(
      `ALTER TABLE ${nombreMysql(f.origen.nombre)}\n  ADD CONSTRAINT ${nombreMysql(f.nombre)} ${f.sql}\n  ON DELETE ${alBorrar} ON UPDATE ${alActualizar};`,
    );
  }

  partes.push(...plan.objetos.poner);

  const borrar = [
    ...plan.objetos.borrar,
    ...plan.tablas.flatMap(({ cambio: c }) =>
      c.quitados.length
        ? [
            `ALTER TABLE ${nombreMysql(c.despues.nombre)} ${c.quitados.map((x) => `DROP COLUMN ${nombreMysql(plan.nombreDe(x))}`).join(', ')};`,
          ]
        : [],
    ),
    // Juntas, para que no importe cuál apunta a cuál.
    ...(cmp.borradas.length
      ? [
          'SET FOREIGN_KEY_CHECKS = 0;',
          `DROP TABLE ${cmp.borradas.map((t) => nombreMysql(plan.nombreDe(t))).join(', ')};`,
          'SET FOREIGN_KEY_CHECKS = 1;',
        ]
      : []),
  ];
  const usar = foto.base ? [`USE ${nombreMysql(foto.base)};`] : [];
  return {
    script: plan.escribir(partes, borrar, { antes: usar, numerar: true }),
    advertencias: plan.advertencias,
    borrar,
    apartados: plan.apartados,
  };
}
