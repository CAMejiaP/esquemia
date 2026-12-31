import { randomBytes } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import {
  ensayar,
  type Motor,
  nombreMotor,
  type PedidoEnsayo,
  type PlanDePrueba,
  type Resultado,
  type ResultadoEnsayo,
  tr,
} from '@esquemia/nucleo';
import { ErrorApi } from '../errores.ts';
import {
  type AbrirTaller,
  DemasiadasFilas,
  type DestinoPrueba,
  MAXIMO_LEIDO,
  type MotorDePrueba,
  PREFIJO,
  type Puesto,
  type Taller,
} from './comun.ts';

/** Cada driver se carga solo si se usa: juntos ocupan mucha memoria. */
const TALLERES: Record<MotorDePrueba, () => Promise<AbrirTaller>> = {
  mysql: async () => (await import('./mysql.ts')).tallerMysql,
  mariadb: async () => (await import('./mysql.ts')).tallerMariadb,
  sqlserver: async () => (await import('./sqlserver.ts')).tallerSqlserver,
  oracle: async () => (await import('./oracle.ts')).tallerOracle,
  mongodb: async () => (await import('./mongo.ts')).tallerMongo,
};

/** Cuánto puede tardar una prueba. Un ciclo que no termina se corta aquí. */
export const SEGUNDOS = 10;
/** Un ensayo crea todas las tablas, y las vuelve a leer tres veces. */
export const SEGUNDOS_DE_ENSAYO = 60;
/** Crear una base vacía toma un momento, y más si el motor está ocupado. */
const SEGUNDOS_DE_PREPARAR = 40;
/** Los motores de prueba tienen poca memoria: no conviene llenarlos. */
const A_LA_VEZ = 2;
/** Cuánto se espera a que termine otra prueba, o a que se borre la anterior, que en Oracle tarda. */
const SEGUNDOS_DE_TURNO = 15;

export type ConfigPruebas = Partial<Record<MotorDePrueba, DestinoPrueba>>;

interface Opciones {
  segundos?: number;
  turno?: number;
  /** Solo en las pruebas de Esquemia, que usan el mismo motor para otras cosas. */
  compartido?: boolean;
  alFallar?: (error: unknown) => void;
}

const detenida = () => new ErrorApi(499, tr('La prueba se detuvo.'));

/** Lo que no se puede probar por algo que la persona no escribió. */
const ocupado = () =>
  new ErrorApi(503, tr('Hay varias pruebas corriendo. Vuelve a intentarlo en un momento.'));

/**
 * Prueba en motores que solo sirven para eso. Cada prueba tiene una base y una cuenta que no llega a
 * ninguna otra, y las dos se borran al terminar.
 */
export class Laboratorio {
  readonly #destinos: ConfigPruebas;
  readonly #opciones: Opciones;
  readonly #vivas = new Set<string>();

  constructor(destinos: ConfigPruebas, opciones: Opciones = {}) {
    this.#destinos = destinos;
    this.#opciones = opciones;
  }

  get motores(): Motor[] {
    return Object.keys(this.#destinos) as Motor[];
  }

  /** Cuántas bases de prueba hay en este momento, contando las que se están borrando. */
  get corriendo(): number {
    return this.#vivas.size;
  }

  probar(plan: PlanDePrueba, señal: AbortSignal): Promise<Resultado> {
    return this.#usar(plan.motor, señal, SEGUNDOS, async (puesto, limpiar) => {
      const r = await puesto.correr(plan);
      return {
        ...r,
        mensajes: r.mensajes.map(limpiar),
        avisos: r.avisos.map(limpiar),
        ...(r.fallo && { fallo: { ...r.fallo, mensaje: limpiar(r.fallo.mensaje) } }),
      };
    });
  }

  /** Ejecuta el script que crea todo, o el de cambios en una copia de la estructura, y lo deshace. */
  ensayar(pedido: PedidoEnsayo, señal: AbortSignal): Promise<ResultadoEnsayo> {
    return this.#usar(pedido.motor, señal, SEGUNDOS_DE_ENSAYO, async (puesto, limpiar) => {
      const r = await ensayar(pedido, puesto.mesa);
      return {
        ...r,
        avisos: r.avisos.map(limpiar),
        ...(r.completo && {
          completo: {
            ...r.completo,
            alUsar: r.completo.alUsar.map((x) => ({ ...x, mensaje: limpiar(x.mensaje) })),
          },
        }),
        ...(r.fallo && { fallo: { ...r.fallo, mensaje: limpiar(r.fallo.mensaje) } }),
      };
    });
  }

  async #usar<T>(
    cual: Motor,
    señal: AbortSignal,
    segundos: number,
    hacer: (puesto: Puesto, limpiar: (texto: string) => string) => Promise<T>,
  ): Promise<T> {
    const motor = cual as MotorDePrueba;
    const destino = Object.hasOwn(TALLERES, motor) ? this.#destinos[motor] : undefined;
    if (!destino) {
      throw new ErrorApi(
        409,
        tr('Esta instalación no tiene {motor} para probar.', { motor: nombreMotor(motor) }),
      );
    }
    // Del azar y sin nada de quien prueba: así tampoco dice de quién es.
    const nombre = `${PREFIJO}${randomBytes(6).toString('hex')}`;
    // Oracle 18c y 21c no aceptan más de 30 letras.
    const clave = `Aa1_${randomBytes(13).toString('hex')}`;
    await this.#tomarTurno(nombre, señal);
    let taller: Taller | undefined;
    let preparado: Promise<Puesto> | undefined;
    const borrar = async () => {
      // Si se cortó antes, la conexión que llegue tarde tampoco se queda abierta.
      await preparado?.then((x) => x.soltar()).catch(() => {});
      await taller?.borrar(nombre);
    };
    const limpiar = async () => {
      try {
        // Un motor que dejó de contestar no puede ocupar su lugar para siempre.
        await conLimite(borrar(), SEGUNDOS_DE_PREPARAR, new AbortController().signal);
      } catch (e) {
        // La siguiente prueba vuelve a intentarlo.
        this.#opciones.alFallar?.(e);
      } finally {
        taller?.cerrar().catch(() => {});
        this.#vivas.delete(nombre);
      }
    };
    try {
      const preparar = async () => {
        taller = await (await TALLERES[motor]())(destino);
        await this.#revisar(motor, taller);
        await taller.crear(nombre, clave);
        return taller.abrir(nombre, clave);
      };
      preparado = preparar();
      const puesto = await conLimite(preparado, SEGUNDOS_DE_PREPARAR, señal);
      const pasado = Promise.withResolvers<never>();
      pasado.promise.catch(() => {});
      const medir = setInterval(() => {
        if (puesto.leido() > MAXIMO_LEIDO) pasado.reject(new DemasiadasFilas());
      }, 50);
      try {
        const corrida = hacer(puesto, sinNombre(nombre));
        const tope = this.#opciones.segundos ?? segundos;
        return await conLimite(Promise.race([corrida, pasado.promise]), tope, señal);
      } finally {
        clearInterval(medir);
      }
    } catch (e) {
      throw this.#explicar(e, motor);
    } finally {
      // Nadie espera a que se borre, pero ocupa su lugar hasta entonces.
      void limpiar();
    }
  }

  async #tomarTurno(nombre: string, señal: AbortSignal) {
    const tope = performance.now() + (this.#opciones.turno ?? SEGUNDOS_DE_TURNO) * 1000;
    while (this.#vivas.size >= A_LA_VEZ) {
      if (señal.aborted) throw detenida();
      if (performance.now() >= tope) throw ocupado();
      await esperar(100);
    }
    // Sin ninguna espera entre mirar y apuntarse, dos no toman el mismo lugar.
    this.#vivas.add(nombre);
  }

  /** Si hay algo que Esquemia no creó, no es un motor solo para probar y no se toca. */
  async #revisar(motor: MotorDePrueba, taller: Taller) {
    const bases = await taller.bases();
    const ajena = bases.find((x) => !x.startsWith(PREFIJO));
    if (ajena !== undefined && !this.#opciones.compartido) {
      throw new ErrorApi(
        409,
        tr(
          'El {motor} de pruebas tiene una base que Esquemia no creó, «{base}». Para no tocar nada ajeno, no se prueba ahí.',
          { motor: nombreMotor(motor), base: ajena },
        ),
      );
    }
    // Compartido, las que empiezan igual pueden ser de otro laboratorio que las está usando.
    if (this.#opciones.compartido) return;
    // Las que quedaron si el servidor se apagó a media prueba.
    for (const x of bases) {
      if (!x.startsWith(PREFIJO) || this.#vivas.has(x)) continue;
      await taller.borrar(x).catch((e) => this.#opciones.alFallar?.(e));
    }
  }

  #explicar(e: unknown, motor: MotorDePrueba): unknown {
    if (e instanceof ErrorApi) return e;
    if (e instanceof DemasiadasFilas) {
      return new ErrorApi(
        422,
        tr(
          'Devolvió demasiados datos y se detuvo. Prueba con algo que dé menos filas, o revisa si tiene un ciclo que nunca termina.',
        ),
      );
    }
    this.#opciones.alFallar?.(e);
    return new ErrorApi(
      503,
      tr(
        'El {motor} de pruebas no contesta. Si acaba de encenderse, espera un momento y vuelve a intentarlo.',
        { motor: nombreMotor(motor) },
      ),
    );
  }
}

/** El nombre de la base de paso no le dice nada a quien prueba. */
function sinNombre(nombre: string) {
  const suyo = new RegExp(`([\`"[]?)${nombre}[\`"\\]]?\\.`, 'gi');
  return (texto: string) => texto.replace(suyo, '').slice(0, 5000);
}

async function conLimite<T>(tarea: Promise<T>, segundos: number, señal: AbortSignal): Promise<T> {
  const corte = Promise.withResolvers<never>();
  const cortar = () => corte.reject(detenida());
  const reloj = setTimeout(() => {
    corte.reject(
      new ErrorApi(
        422,
        tr('Se cortó a los {n} segundos: puede tener un ciclo que nunca termina.', { n: segundos }),
      ),
    );
  }, segundos * 1000);
  señal.addEventListener('abort', cortar);
  if (señal.aborted) cortar();
  tarea.catch(() => {});
  try {
    return await Promise.race([tarea, corte.promise]);
  } finally {
    clearTimeout(reloj);
    señal.removeEventListener('abort', cortar);
  }
}
