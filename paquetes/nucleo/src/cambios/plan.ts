import type { Campo, ContenidoDiagrama, Relacion, Tabla } from '../diagrama.ts';
import { foraneaSql, listaDe, type Nombrar, nombreGenerado } from '../generar-comun.ts';
import { tr } from '../idioma.ts';
import type { MotorSql } from '../tipos.ts';
import { campoPostgres } from '../tipos-postgres.ts';
import type { CambioCampo, CambioTabla, Comparacion } from './comparar.ts';
import { type FotoBase, nombresReales, sinDibujar } from './foto.ts';
import { type CambiosObjetos, cambiosObjetos } from './objetos.ts';
import { type Pieza, piezasDe, piezasReales } from './piezas.ts';

/** Lo que comparten los scripts de cambios: qué quitar, qué poner, qué revisar y con qué nombres. */

export interface Advertencia {
  mensaje: string;
  /** Una consulta que dice cuántas filas darían problemas. */
  consulta?: string;
}

export interface ScriptCambios {
  script: string;
  advertencias: Advertencia[];
  /** Lo que borra datos, que en el script va comentado. */
  borrar: string[];
  /** Cómo se llama ahora lo que ya no está en el diagrama, por su id, si tuvo que ceder su nombre. */
  apartados: Map<string, string>;
}

/** Algo que se quita, con el nombre que tiene en la base. */
export interface Quitar {
  pieza: Pieza;
  nombre: string;
  /** Es una restricción de la tabla, y no solo un índice. */
  restriccion: boolean;
}

/** Algo que se pone. Si vuelve después de quitarlo, conserva su nombre. */
export interface Poner {
  pieza: Pieza;
  nombre: string;
  /** Las filas de la base ya cumplen lo que pide: no puede fallar por ellas. */
  vuelve: boolean;
}

export interface PlanTabla {
  cambio: CambioTabla;
  /** Los campos que cambian en su sitio. */
  cambian: CambioCampo[];
  /**
   * Los que el motor no convierte: se pasan a un campo nuevo, y el anterior se queda con otro
   * nombre hasta que la persona lo borre.
   */
  copian: CambioCampo[];
  quitar: Quitar[];
  poner: Poner[];
}

export interface Reglas {
  nombrar: Nombrar;
  /** Si hay que decir también en qué esquema está una tabla. */
  nombrarTabla?: Nombrar;
  /** Largo máximo de un nombre. */
  maximo?: number;
  medir?(nombre: string): number;
  /** Dos nombres con la misma clave chocan. */
  clave?(nombre: string): string;
  /** Lo que no cambia, pero estorba para cambiar otra cosa: se quita y se vuelve a poner. */
  estorba(p: Pieza, tocados: Map<string, CambioCampo>): boolean;
  /** El nombre que le habría puesto el motor, si en el script no tenía. */
  adivinar?(p: Pieza, t: Tabla): string | null;
  /** El script puede buscar en la base cómo se llama algo que no tenía nombre. */
  busca?(p: Pieza): boolean;
  /** Si el motor no puede cambiar este campo sin perder lo que guarda. */
  copia?(c: CambioCampo): boolean;
  largo(campo: string): string;
}

const CABECERAS = [
  'Revisa este script y prueba primero en una copia de la base.',
  'Lo que borra datos va al final, comentado: actívalo solo si estás seguro.',
] as const;

export class Plan {
  readonly motor: MotorSql;
  readonly antes: ContenidoDiagrama;
  readonly despues: ContenidoDiagrama;
  readonly tablas: PlanTabla[];
  readonly foraneasQuitar: Quitar[] = [];
  readonly foraneasPoner: Poner[] = [];
  readonly advertencias: Advertencia[] = [];
  readonly usados: string[];
  /**
   * Lo que ya no está en el diagrama sigue en la base hasta que la persona lo borre. Si otra cosa
   * necesita su nombre, se le pone este.
   */
  readonly apartados = new Map<string, string>();
  /** Cada campo que cambia, por su id. */
  readonly tocados: Map<string, CambioCampo>;
  readonly cmp: Comparacion;
  /** Las vistas, funciones, procedimientos y triggers. */
  readonly objetos: CambiosObjetos;
  readonly #reglas: Reglas;

  constructor(cmp: Comparacion, reglas: Reglas) {
    this.cmp = cmp;
    this.#reglas = reglas;
    this.motor = cmp.motor as MotorSql;
    this.antes = cmp.foto.contenido;
    this.despues = cmp.despues;
    const { reales } = cmp.foto;
    this.usados = [
      ...Object.values(reales.nombres),
      ...reales.ocupados,
      ...this.antes.tablas.map((t) => t.nombre),
      ...this.despues.tablas.flatMap((t) => [
        t.nombre,
        ...t.indices.map((i) => i.nombre),
        ...t.restricciones.map((r) => r.nombre),
      ]),
      // En PostgreSQL, un tipo tampoco se puede llamar como una tabla.
      ...[...(this.antes.tipos ?? []), ...(this.despues.tipos ?? [])].map((t) => t.nombre),
    ].filter(Boolean);
    this.tocados = new Map(
      cmp.comunes.flatMap((t) => t.campos.map((c) => [c.antes.id, c] as const)),
    );
    this.tablas = cmp.comunes.map((cambio) => this.#planear(cambio));
    this.#planearForaneas();
    this.objetos = cambiosObjetos(cmp);
    for (const x of this.objetos.avisos) this.advertir(x);
    this.#apartar(cmp.borradas, [...this.despues.tablas, ...(this.despues.tipos ?? [])], []);
    for (const { copian, cambio } of this.tablas) {
      const { antes, despues, quitados } = cambio;
      this.#apartar(quitados, despues.campos, antes.campos);
      for (const { antes: c, despues: nuevo } of copian) {
        const nombre = this.nombreNuevo(c.nombre, 'antes');
        this.apartados.set(c.id, nombre);
        this.advertir(
          tr(
            '{campo} cambia de una forma que la base no admite en un campo que ya existe: el script copia sus valores a uno nuevo, y deja el anterior como {nombre} hasta que lo borres.',
            { campo: `${antes.nombre}.${nuevo.nombre}`, nombre },
          ),
        );
        if (cmp.foto.reales.ocupados.length) {
          this.advertir(
            tr(
              'Al copiar los valores se ejecutan los triggers que {tabla} tenga y Esquemia no dibuje.',
              {
                tabla: antes.nombre,
              },
            ),
          );
        }
      }
    }
  }

  #apartar(
    sobran: { id: string; nombre: string }[],
    quedan: { nombre: string }[],
    habia: { nombre: string }[],
  ) {
    const clave = this.#reglas.clave ?? ((x: string) => x.toLowerCase());
    const tomados = new Set(quedan.map((x) => clave(x.nombre)));
    this.usados.push(...habia.map((x) => x.nombre));
    for (const { id, nombre } of sobran) {
      if (tomados.has(clave(nombre))) this.apartados.set(id, this.nombreNuevo(nombre, 'antes'));
    }
  }

  /** Cómo se llama al final algo que ya no está en el diagrama. */
  nombreDe = (x: { id: string; nombre: string }) => this.apartados.get(x.id) ?? x.nombre;

  /** Los nombres que cambian en una tabla, en un orden en que nunca coinciden dos. */
  renombresCampos = (p: PlanTabla) =>
    this.renombres([
      ...this.sobrantes(p)
        .map((c) => ({ de: c.nombre, a: this.nombreDe(c) }))
        .filter((x) => x.de !== x.a),
      ...p.cambian
        .filter((c) => c.nombre)
        .map((c) => ({ de: c.antes.nombre, a: c.despues.nombre })),
    ]);

  /** Los campos que la persona puede borrar cuando el script termine. */
  sobrantes = ({ cambio, copian }: PlanTabla) => [
    ...cambio.quitados,
    ...copian.map((c) => c.antes),
  ];

  renombresTablas = () =>
    this.renombres([
      ...this.cmp.borradas
        .map((t) => ({ de: t.nombre, a: this.nombreDe(t) }))
        .filter((x) => x.de !== x.a),
      ...this.cmp.comunes
        .filter((c) => c.nombre)
        .map((c) => ({ de: c.antes.nombre, a: c.despues.nombre })),
    ]);

  tablaAntes = (id: string) => this.antes.tablas.find((t) => t.id === id);
  tablaDespues = (id: string) => this.despues.tablas.find((t) => t.id === id);

  advertir(mensaje: string, consulta?: string) {
    if (this.advertencias.some((a) => a.mensaje === mensaje)) return;
    this.advertencias.push({ mensaje, ...(consulta && { consulta }) });
  }

  /** Un nombre nuevo que no se repite en la base. */
  nombreNuevo(...partes: string[]): string {
    const { maximo, medir, clave } = this.#reglas;
    const nombre = nombreGenerado(partes.join('_'), this.usados, maximo, medir, clave);
    this.usados.push(nombre);
    return nombre;
  }

  /** Los campos de una pieza, con sus nombres de antes o de después. */
  nombresDe(t: Tabla, ids: string[]): string[] {
    return ids.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? '');
  }

  #quitar(pieza: Pieza): Quitar[] {
    const { reales } = this.cmp.foto;
    const nombres = nombresReales(reales, pieza.llave);
    const t = this.tablaAntes(pieza.tabla);
    if (!nombres.length) {
      const nombre = (t && this.#reglas.adivinar?.(pieza, t)) || pieza.nombre;
      if (!nombre && !this.#reglas.busca?.(pieza)) {
        this.advertir(
          tr(
            'No se sabe cómo se llama en la base {que} de {tabla}. Lee la base real para que el script lo pueda cambiar.',
            { que: describir(pieza), tabla: t?.nombre },
          ),
        );
        return [];
      }
      return [{ pieza, nombre, restriccion: pieza.llave.startsWith('uq:') }];
    }
    return nombres.map((nombre, i) => ({
      pieza,
      nombre,
      restriccion: reales.restricciones.includes(i ? `${pieza.llave}#${i + 1}` : pieza.llave),
    }));
  }

  #planear(cambio: CambioTabla): PlanTabla {
    const estorban = cambio.iguales.filter(
      ({ vieja }) => vieja.clase !== 'fk' && this.#reglas.estorba(vieja, this.tocados),
    );
    const esFk = (p: Pieza) => p.clase === 'fk';
    const quitar = [...cambio.quitar, ...estorban.map((x) => x.vieja)]
      .filter((p) => !esFk(p))
      .flatMap((p) => this.#quitar(p));
    const poner = [
      ...cambio.poner
        .filter((p) => !esFk(p))
        .map((pieza) => ({ pieza, nombre: pieza.nombre, vuelve: yaEstaba(cambio, pieza) })),
      ...estorban.map(({ vieja, nueva }) => ({
        pieza: nueva,
        nombre: nueva.nombre || (nombresReales(this.cmp.foto.reales, vieja.llave)[0] ?? ''),
        vuelve: true,
      })),
    ];
    const estorbadas = new Set(estorban.map((x) => x.vieja));
    const nuevo = {
      ...cambio,
      renombrar: cambio.renombrar.filter((r) => !estorbadas.has(r.pieza)),
    };
    const copia = (c: CambioCampo) =>
      !this.cmp.foto.reales.calculados.includes(c.antes.id) && !!this.#reglas.copia?.(c);
    const [copian = [], cambian = []] = [true, false].map((si) =>
      cambio.campos.filter((c) => copia(c) === si),
    );
    return { cambio: nuevo, cambian, copian, quitar, poner };
  }

  /** Una clave foránea se quita también si cambia algo de los campos que une o de la clave que usa. */
  #planearForaneas() {
    const porTabla = new Map(this.tablas.map((p) => [p.cambio.antes.id, p]));
    const estorba = (p: Pieza) => {
      // En SQLite van dentro de su tabla, y no estorban para cambiar otra.
      if (this.motor === 'sqlite') return false;
      const r = this.antes.relaciones.find((x) => x.id === p.elemento.id);
      if (!r) return false;
      if (
        r.pares.some((x) => this.tocados.get(x.origen)?.tipo || this.tocados.get(x.destino)?.tipo)
      )
        return true;
      const usa = (tabla: string, clases: string[], ids: string[]) =>
        porTabla
          .get(tabla)
          ?.quitar.some(
            ({ pieza }) =>
              clases.includes(pieza.clase) && ids.every((id) => pieza.campos.includes(id)),
          );
      const propios = r.pares.map((x) => x.origen);
      const ajenos = r.pares.map((x) => x.destino);
      return (
        usa(r.destino, ['pk', 'unico'], ajenos) ||
        (/^(mysql|mariadb)$/.test(this.motor) &&
          (usa(r.origen, ['pk', 'unico', 'indice'], propios) ||
            usa(r.destino, ['indice'], ajenos))) ||
        this.#reglas.estorba(p, this.tocados)
      );
    };
    for (const { cambio } of this.tablas) {
      for (const p of cambio.quitar)
        if (p.clase === 'fk') this.foraneasQuitar.push(...this.#quitar(p));
      for (const pieza of cambio.poner) {
        if (pieza.clase !== 'fk') continue;
        // Si solo cambia lo que pasa al borrar o al actualizar, las filas ya la cumplen.
        const unidos = (c: ContenidoDiagrama) => {
          const r = c.relaciones.find((x) => x.id === pieza.elemento.id);
          return r && JSON.stringify([r.destino, r.pares.map((p) => `${p.origen}>${p.destino}`)]);
        };
        const vuelve =
          cambio.quitar.some((p) => p.llave === pieza.llave) &&
          unidos(this.antes) === unidos(this.despues);
        this.foraneasPoner.push({ pieza, nombre: '', vuelve });
      }
      for (const { vieja, nueva } of cambio.iguales) {
        if (vieja.clase !== 'fk' || !estorba(vieja)) continue;
        const suyas = this.#quitar(vieja);
        this.foraneasQuitar.push(...suyas);
        this.foraneasPoner.push({ pieza: nueva, nombre: suyas[0]?.nombre ?? '', vuelve: true });
      }
    }
    for (const t of this.cmp.nuevas) {
      for (const pieza of piezasDe(this.motor, this.despues, t)) {
        if (pieza.clase === 'fk') this.foraneasPoner.push({ pieza, nombre: '', vuelve: false });
      }
    }
    const conCascada = (c: ContenidoDiagrama, p: Pieza) => {
      const r = c.relaciones.find((x) => x.id === p.elemento.id);
      return !!r && [r.alBorrar, r.alActualizar].some((x) => x !== 'NO ACTION');
    };
    // SQL Server no admite que un cambio llegue a la misma tabla por dos caminos.
    const otrosCaminos =
      this.motor === 'sqlserver' &&
      this.foraneasPoner.some((x) => conCascada(this.despues, x.pieza));
    // Una tabla que ya no está en el diagrama sigue en la base, y su relación puede estorbar.
    for (const t of this.cmp.borradas) {
      const { hay } = piezasReales(piezasDe(this.motor, this.antes, t), this.cmp.foto.reales);
      for (const p of hay) {
        if (p.clase !== 'fk') continue;
        if (!estorba(p) && !(otrosCaminos && conCascada(this.antes, p))) continue;
        this.foraneasQuitar.push(...this.#quitar(p));
        const r = this.antes.relaciones.find((x) => x.id === p.elemento.id);
        this.advertir(
          tr(
            'Se quita la relación de {tabla} hacia {destino}, porque estorba para hacer otro cambio. {tabla} ya no está en el diagrama, y no se vuelve a poner.',
            { tabla: t.nombre, destino: this.tablaAntes(r?.destino ?? '')?.nombre },
          ),
        );
      }
    }
  }

  relacion = (p: Pieza): Relacion | undefined =>
    this.despues.relaciones.find((r) => r.id === p.elemento.id);

  /** `FOREIGN KEY (…) REFERENCES …` de una que se pone, y su nombre. */
  foranea({ pieza, nombre }: Poner) {
    const r = this.relacion(pieza);
    const partes =
      r && foraneaSql(this.despues, r, this.#reglas.nombrar, this.#reglas.nombrarTabla);
    if (!r || !partes) return null;
    return {
      ...partes,
      relacion: r,
      nombre: nombre || this.nombreNuevo('fk', partes.origen.nombre, partes.destino.nombre),
    };
  }

  /** Cambia nombres de tablas o campos sin que dos coincidan a mitad de camino. */
  renombres(pares: { de: string; a: string }[]) {
    const clave = this.#reglas.clave ?? ((x: string) => x.toLowerCase());
    const pendientes = pares.map((p) => ({ ...p }));
    const pasos: { de: string; a: string }[] = [];
    while (pendientes.length) {
      const libre = pendientes.findIndex(
        (p) => !pendientes.some((o) => o !== p && clave(o.de) === clave(p.a)),
      );
      if (libre >= 0) {
        const [p] = pendientes.splice(libre, 1);
        if (p) pasos.push(p);
        continue;
      }
      const [primero] = pendientes;
      if (!primero) break;
      const paso = this.nombreNuevo('tmp', primero.a);
      pasos.push({ de: primero.de, a: paso });
      primero.de = paso;
    }
    return pasos;
  }

  /** Avisa de lo que puede fallar o perderse según las filas que haya. Las consultas usan los nombres de antes. */
  revisar() {
    const { nombrar, largo, nombrarTabla = nombrar } = this.#reglas;
    const contar = (t: Tabla, donde: string) =>
      `SELECT COUNT(*) FROM ${nombrarTabla(t.nombre)} WHERE ${donde};`;
    for (const { cambio, poner } of this.tablas) {
      const { antes, despues, agregados, campos } = cambio;
      const viejos = new Set(antes.campos.map((c) => c.id));
      const lugar = (c: Campo) => `${antes.nombre}.${c.nombre}`;
      for (const c of agregados) {
        if (!c.nulo && c.porDefecto === null && !c.autoincremento) {
          this.advertir(
            /^(mysql|mariadb)$/.test(this.motor)
              ? tr(
                  '{campo} es obligatorio y no tiene valor por defecto: las filas que ya existen quedarán con 0, un texto vacío o algo parecido.',
                  { campo: lugar(c) },
                )
              : tr(
                  '{campo} es obligatorio y no tiene valor por defecto: el script falla si {tabla} ya tiene filas. Ponle un valor por defecto, o déjalo opcional y llénalo antes.',
                  { campo: lugar(c), tabla: antes.nombre },
                ),
            `SELECT COUNT(*) FROM ${nombrarTabla(antes.nombre)};`,
          );
        }
      }
      for (const c of campos) {
        const nombre = nombrar(c.antes.nombre);
        if (c.nulo && !c.despues.nulo) {
          this.advertir(
            tr('{campo} pasa a ser obligatorio: falla si hay filas sin valor.', {
              campo: lugar(c.antes),
            }),
            contar(antes, `${nombre} IS NULL`),
          );
        }
        if (c.tipo) this.#revisarTipo(c, lugar(c.antes), (donde) => contar(antes, donde), largo);
      }
      for (const { pieza, vuelve } of poner) {
        if (vuelve) continue;
        const existen = pieza.campos.every((id) => viejos.has(id));
        const nombres = this.nombresDe(antes, pieza.campos).map(nombrar);
        const nuevos = this.nombresDe(despues, pieza.campos).join(', ');
        if (pieza.clase === 'pk' || pieza.clase === 'unico') {
          const llenos = nombres.map((n) => `${n} IS NOT NULL`).join(' AND ');
          this.advertir(
            tr('{tabla} ({campos}) deja de poder repetirse: falla si ya hay valores repetidos.', {
              tabla: antes.nombre,
              campos: nuevos,
            }),
            existen
              ? `SELECT ${nombres.join(', ')}, COUNT(*) FROM ${nombrarTabla(antes.nombre)} WHERE ${llenos} GROUP BY ${nombres.join(', ')} HAVING COUNT(*) > 1;`
              : undefined,
          );
        } else if (pieza.clase === 'tipo') {
          const c = despues.campos.find((x) => x.id === pieza.elemento.id);
          const previo = antes.campos.find((x) => x.id === pieza.elemento.id);
          if (!c || !previo || this.tocados.get(c.id)?.tipo) continue;
          const sobran = previo.valores.filter((v) => !c.valores.includes(v));
          if (c.valores.length && previo.valores.length && !sobran.length) continue;
          const lista = (x: string[]) => x.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ');
          this.advertir(
            tr(
              '{campo} solo va a admitir lo que permite su tipo: falla si alguna fila tiene otra cosa.',
              {
                campo: lugar(previo),
              },
            ),
            c.valores.length
              ? contar(antes, `${nombrar(previo.nombre)} NOT IN (${lista(c.valores)})`)
              : undefined,
          );
        } else if (pieza.clase === 'check') {
          const r = despues.restricciones.find((x) => x.id === pieza.elemento.id);
          const iguales = pieza.campos.every((id) => !this.tocados.get(id)?.nombre);
          this.advertir(
            tr(
              '{tabla} tiene una condición nueva: falla si alguna fila no la cumple ({expresion}).',
              {
                tabla: antes.nombre,
                expresion: r?.expresion.trim(),
              },
            ),
            r && existen && iguales ? contar(antes, `NOT (${r.expresion.trim()})`) : undefined,
          );
        }
      }
    }
    for (const { pieza, vuelve } of this.foraneasPoner) {
      const r = this.relacion(pieza);
      const origen = this.tablaAntes(pieza.tabla);
      if (vuelve || !r || !origen) continue;
      const destino = this.tablaAntes(r.destino);
      const pares = r.pares.map((p) => ({
        propio: origen.campos.find((c) => c.id === p.origen),
        ajeno: destino?.campos.find((c) => c.id === p.destino),
      }));
      if (pares.every((p) => !p.propio)) continue;
      const completos = pares.every((p) => p.propio && p.ajeno);
      const [a, b] = [
        (c?: Campo) => `a.${nombrar(c?.nombre ?? '')}`,
        (c?: Campo) => `b.${nombrar(c?.nombre ?? '')}`,
      ];
      this.advertir(
        tr(
          'La relación de {tabla} hacia {destino} es nueva: falla si alguna fila apunta a algo que no existe.',
          { tabla: origen.nombre, destino: this.tablaDespues(r.destino)?.nombre },
        ),
        completos && destino
          ? `SELECT COUNT(*) FROM ${nombrarTabla(origen.nombre)} a WHERE ${pares.map((p) => `${a(p.propio)} IS NOT NULL`).join(' AND ')} AND NOT EXISTS (SELECT 1 FROM ${nombrarTabla(destino.nombre)} b WHERE ${pares.map((p) => `${b(p.ajeno)} = ${a(p.propio)}`).join(' AND ')});`
          : undefined,
      );
    }
    this.#revisarOtros();
  }

  #revisarTipo(
    { antes, despues }: CambioCampo,
    campo: string,
    contar: (donde: string) => string,
    largo: (campo: string) => string,
  ) {
    const nombre = this.#reglas.nombrar(antes.nombre);
    const sobran = antes.valores.filter((v) => !despues.valores.includes(v));
    if (antes.valores.length && despues.valores.length) {
      if (!sobran.length) return;
      const lista = sobran.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ');
      this.advertir(
        tr('{campo} deja de admitir {valores}: falla si alguna fila los usa.', {
          campo,
          valores: sobran.join(', '),
        }),
        contar(
          campoPostgres(antes).lista && this.cmp.motor === 'postgresql'
            ? `${nombre}::text[] && ARRAY[${lista}]`
            : `${nombre} IN (${lista})`,
        ),
      );
      return;
    }
    const cabe = ensancha(antes, despues);
    if (cabe === true) return;
    this.advertir(
      tr('{campo} cambia de tipo: revisa que sus valores quepan en el nuevo.', { campo }),
      cabe ? contar(cabe({ nombre, largo: largo(nombre) })) : undefined,
    );
  }

  /** Lo que Esquemia no dibuja sigue ahí, y puede depender de lo que cambia. */
  #revisarOtros() {
    const { reales } = this.cmp.foto;
    for (const { antes, campos } of this.tablas.map((p) => p.cambio)) {
      const calculado = antes.campos.find((c) => reales.calculados.includes(c.id));
      const cambian = campos.some((c) => c.antes !== calculado && (c.nombre || c.tipo));
      if (calculado && cambian) {
        this.advertir(
          tr(
            '{campo} lo calcula la base a partir de otros campos. Si usa alguno de los que cambian, el script puede fallar.',
            { campo: `${antes.nombre}.${calculado.nombre}` },
          ),
        );
      }
      for (const c of campos) {
        if (reales.calculados.includes(c.antes.id)) {
          this.advertir(
            tr('{campo} lo calcula la base. El script no lo cambia: hazlo a mano.', {
              campo: `${antes.nombre}.${c.antes.nombre}`,
            }),
          );
        }
      }
    }
    for (const { quitar, poner } of this.tablas) {
      for (const { pieza, nombre } of quitar) {
        const detalle = reales.detalles[detalleDe(pieza)];
        if (!detalle || !poner.some((p) => p.pieza.elemento.id === pieza.elemento.id)) continue;
        this.advertir(
          tr('El índice {indice} vuelve sin {detalle}, que Esquemia no guarda.', {
            indice: nombre,
            detalle,
          }),
        );
      }
    }
    const quitaONombra = this.tablas.some(
      ({ cambio: c }) => c.nombre || c.quitados.length || c.campos.some((x) => x.nombre || x.tipo),
    );
    const ocultos = sinDibujar(this.cmp.foto);
    if (ocultos.length && (quitaONombra || this.cmp.borradas.length)) {
      this.advertir(
        tr(
          'La base tiene vistas, funciones o triggers que Esquemia no dibuja ({nombres}). Revisa si usan algo de lo que cambia.',
          { nombres: resumir(ocultos) },
        ),
      );
    }
  }

  /** Avisa de lo que se queda en la base hasta que la persona lo borre. */
  revisarBorrados() {
    for (const { cambio } of this.tablas) {
      for (const c of cambio.quitados) {
        if (!c.nulo && c.porDefecto === null && !c.autoincremento) {
          this.advertir(
            tr(
              '{campo} ya no está en el diagrama, pero en la base sigue siendo obligatorio: hasta que lo borres, no se podrán agregar filas sin él.',
              { campo: `${cambio.despues.nombre}.${this.nombreDe(c)}` },
            ),
          );
        }
      }
    }
  }

  escribir(partes: string[], borrar: string[], opciones?: OpcionesScript) {
    return escribirScript(this.cmp.foto, this.advertencias, partes, borrar, opciones);
  }

  lista = (t: Tabla, ids: string[]) => listaDe(this.#reglas.nombrar, this.nombresDe(t, ids));
}

export interface OpcionesScript {
  antes?: string[];
  numerar?: boolean;
  notas?: string[];
  /** Con qué empieza un comentario. */
  marca?: '--' | '//';
}

/** Junta todo en un script, con lo que hay que revisar al principio y lo que borra al final. */
export function escribirScript(
  foto: FotoBase,
  advertencias: Advertencia[],
  partes: string[],
  borrar: string[],
  { antes = [], numerar = false, notas = [], marca = '--' }: OpcionesScript = {},
): string {
  const llenas = partes
    .filter(Boolean)
    .map((x, i, { length }) =>
      numerar
        ? `${comentar(tr('Paso {n} de {total}', { n: i + 1, total: length }), marca)}\n${x}`
        : x,
    );
  if (!llenas.length && !borrar.length && !antes.some((x) => /^ALTER /.test(x))) return '';
  const cabecera = [
    tr('Cambios para {base}', { base: foto.base || foto.origen }),
    ...CABECERAS.map((x) => tr(x)),
    ...notas,
    ...(numerar && llenas.length
      ? [
          tr(
            'Cada paso queda guardado apenas termina: si uno falla, corrige lo que diga y sigue desde ahí.',
          ),
        ]
      : []),
  ];
  const revisar = advertencias.flatMap((a, i) => [
    '',
    `${i + 1}. ${a.mensaje}`,
    ...(a.consulta ? [a.consulta.replace(/^/gm, '   ')] : []),
  ]);
  return `${[
    comentar([...cabecera, ...revisar].join('\n'), marca),
    ...antes,
    ...llenas,
    ...(borrar.length
      ? [comentar([tr('Esto borra datos y no se puede deshacer:'), ...borrar].join('\n'), marca)]
      : []),
  ].join('\n\n')}\n`;
}

/** Si lo que había en la base ya obligaba a lo mismo. */
const yaEstaba = ({ quitar }: CambioTabla, nueva: Pieza) => {
  const unica = (p: Pieza) => p.clase === 'pk' || p.clase === 'unico';
  if (!unica(nueva)) return quitar.some((p) => p.firma === nueva.firma);
  const sinCondicion = quitar.filter((p) => unica(p) && !conDonde(p));
  return sinCondicion.some((p) => p.campos.every((id) => nueva.campos.includes(id)));
};

/** Un único que solo mira algunas filas deja repetir las demás. */
const conDonde = (p: Pieza) => p.clase === 'unico' && JSON.parse(p.firma)[3] !== '';

/** Dónde está en `reales.detalles` lo que un índice tiene de más. */
export const detalleDe = (p: Pieza) => (p.elemento.clase === 'indice' ? p.elemento.id : p.llave);

/** Cada línea detrás de `--` o `//`, para que ningún nombre raro se ejecute. */
export const comentar = (texto: string, marca = '--') =>
  texto
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .map((x) => `${marca} ${x}`.trimEnd())
    .join('\n');

export const resumir = (nombres: string[]) => {
  const unicos = [...new Set(nombres)];
  return unicos.length > 10 ? `${unicos.slice(0, 10).join(', ')}…` : unicos.join(', ');
};

function describir(p: Pieza): string {
  switch (p.clase) {
    case 'pk':
      return tr('la clave primaria');
    case 'fk':
      return tr('una clave foránea');
    case 'check':
    case 'tipo':
      return tr('una condición');
    case 'disparador':
      return tr('un trigger');
    default:
      return tr('un índice');
  }
}

const ENTEROS: Record<string, number> = {
  tinyint: 8,
  smallint: 16,
  mediumint: 24,
  int: 32,
  integer: 32,
  bigint: 64,
};
const TEXTOS = /^(var)?char$|^n(var)?char$|^n?varchar2$|text|clob/i;

type Consulta = (x: { nombre: string; largo: string }) => string;

/** Verdadero si todo lo que cabía sigue cabiendo; si no, la condición de lo que no cabe. */
function ensancha(antes: Campo, despues: Campo): true | Consulta | null {
  const [a, b] = [antes.tipo.toLowerCase(), despues.tipo.toLowerCase()];
  const lista = antes.postgres?.lista || despues.postgres?.lista;
  if (lista && antes.postgres?.lista !== despues.postgres?.lista) return null;
  const [bitsA, bitsB] = [ENTEROS[a], ENTEROS[b]];
  if (bitsA && bitsB && !lista) {
    const rango = (bits: number, sinSigno: boolean) =>
      sinSigno
        ? [0n, 2n ** BigInt(bits) - 1n]
        : [-(2n ** BigInt(bits - 1)), 2n ** BigInt(bits - 1) - 1n];
    // El TINYINT de SQL Server no tiene signo.
    const conTiny = (c: Campo) => c.sinSigno || c.tipo === 'tinyint';
    const [minA = 0n, maxA = 0n] = rango(bitsA, conTiny(antes));
    const [minB = 0n, maxB = 0n] = rango(bitsB, conTiny(despues));
    if (minB <= minA && maxB >= maxA) return true;
    return ({ nombre }) => `${nombre} < ${minB} OR ${nombre} > ${maxB}`;
  }
  if (TEXTOS.test(a) && TEXTOS.test(b) && !lista) {
    const maximo = (c: Campo) =>
      /^\d+$/.test(c.parametros)
        ? Number(c.parametros)
        : /char/i.test(c.tipo) && !c.parametros
          ? 1
          : null;
    const [deA, deB] = [maximo(antes), maximo(despues)];
    // Sin medida es un texto largo, o el máximo del motor.
    if (deB === null || /max/i.test(despues.parametros))
      return a === b || !/max/i.test(antes.parametros) ? true : null;
    if (deA !== null && deB >= deA) return true;
    return ({ largo }) => `${largo} > ${deB}`;
  }
  if (a === b && /^(decimal|numeric|number)$/.test(a)) {
    const [pa = 0, ea = 0] = antes.parametros.split(',').map(Number);
    const [pb = 0, eb = 0] = despues.parametros.split(',').map(Number);
    if (pb && pa && eb >= ea && pb - eb >= pa - ea) return true;
  }
  return null;
}
