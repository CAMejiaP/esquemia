import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { tr } from '@esquemia/nucleo';
import { ErrorApi } from './errores.ts';

/**
 * A qué servidores se puede conectar Esquemia. Los elige quien puede crear conexiones, y además se
 * pueden limitar con `SERVIDORES_PERMITIDOS`. Unas direcciones no se alcanzan nunca.
 */

const familia = (ip: string) => (ip.includes(':') ? 'ipv6' : 'ipv4');

/** Nunca es una base: son los datos secretos de una máquina en la nube, o ninguna máquina. */
const PROHIBIDAS = new BlockList();
for (const [red, largo] of [
  ['0.0.0.0', 8],
  ['169.254.0.0', 16],
  ['100.100.100.200', 32],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['fe80::', 10],
  ['ff00::', 8],
  ['fd00:ec2::254', 128],
  // Llevan adentro una dirección IPv4 que podría ser una de las de arriba.
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
] as const) {
  PROHIBIDAS.addSubnet(red, largo, familia(red));
}

/** `::1` está dentro de un bloque prohibido, pero es este mismo equipo. */
const prohibida = (ip: string) => ip !== '::1' && PROHIBIDAS.check(ip, familia(ip));

/** `::ffff:10.0.0.1` es la dirección `10.0.0.1`. Quita también la zona de `fe80::1%eth0`. */
function sencilla(ip: string): string {
  const [sinZona = ''] = ip.split('%');
  if (!sinZona.includes(':')) return sinZona;
  const igual = new URL(`http://[${sinZona}]`).hostname.slice(1, -1);
  const [, a, b] = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(igual) ?? [];
  if (!a || !b) return igual;
  const [x, y] = [Number.parseInt(a, 16), Number.parseInt(b, 16)];
  return [x >> 8, x & 255, y >> 8, y & 255].join('.');
}

const sinPunto = (nombre: string) => nombre.toLowerCase().replace(/\.$/, '');

interface Entrada {
  puerto: number | null;
  /** Una entrada permite un nombre o una dirección, nunca los dos. */
  nombre?(servidor: string): boolean;
  direccion?(ip: string): boolean;
}

/** Lee `db.local`, `db.local:5432`, `*.local`, `10.0.0.0/8`, `10.0.0.5:3306` o `[fd00::5]:5432`. */
export function leerEntrada(texto: string): Entrada | null {
  const [, corchetes, v6, resto, largo, numero] =
    /^(?:\[([^\]]+)\]|([^:]*:[^:]*:[^/]*)|([^:/]+))(?:\/(\d+))?(?::(\d+))?$/.exec(texto.trim()) ??
    [];
  const donde = corchetes ?? v6 ?? resto;
  if (!donde) return null;
  const puerto = numero ? Number(numero) : null;
  if (puerto !== null && (puerto < 1 || puerto > 65535)) return null;
  const version = isIP(donde);
  if (version) {
    const red = new BlockList();
    const bits = largo === undefined ? (version === 4 ? 32 : 128) : Number(largo);
    if (bits > (version === 4 ? 32 : 128)) return null;
    red.addSubnet(donde, bits, familia(donde));
    return { puerto, direccion: (ip) => red.check(ip, familia(ip)) };
  }
  if (largo !== undefined || corchetes || v6 || /^[\d.]+$/.test(donde)) return null;
  if (!/^(?:\*\.)?[\w-]+(?:\.[\w-]+)*\.?$/.test(donde)) return null;
  const nombre = sinPunto(donde);
  return {
    puerto,
    nombre: (servidor) =>
      nombre.startsWith('*.') ? servidor.endsWith(nombre.slice(1)) : servidor === nombre,
  };
}

const buscarEnDns = async (nombre: string) =>
  (await lookup(nombre, { all: true })).map((x) => x.address);

/** La dirección a la que hay que conectarse, buscada una sola vez para que no cambie después. */
export async function direccionPermitida(
  servidor: string,
  puerto: number,
  /** Vacía, no limita. */
  permitidos: string[],
  buscar = buscarEnDns,
): Promise<string> {
  const entradas = permitidos
    .map(leerEntrada)
    .filter((e) => e !== null)
    .filter((e) => e.puerto === null || e.puerto === puerto);
  const nombre = sinPunto(servidor);
  const porNombre = !permitidos.length || entradas.some((e) => e.nombre?.(nombre));
  const noPermitido = () =>
    new ErrorApi(
      403,
      tr(
        'Este Esquemia no permite conectarse a {servidor}:{puerto}. Pregúntale a quien lo administra.',
        { servidor, puerto },
      ),
    );
  // Sin nada que lo pueda permitir no se busca: la respuesta contaría qué nombres existen.
  if (!porNombre && !isIP(servidor) && !entradas.some((e) => e.direccion)) throw noPermitido();
  const direcciones = isIP(servidor)
    ? [servidor]
    : await buscar(servidor).catch(() => {
        throw porNombre
          ? new ErrorApi(
              422,
              tr('No se encontró el servidor {servidor}. Revisa el nombre.', { servidor }),
            )
          : noPermitido();
      });
  const buena = direcciones
    .map(sencilla)
    .find((ip) => !prohibida(ip) && (porNombre || entradas.some((e) => e.direccion?.(ip))));
  if (!buena) throw noPermitido();
  return buena;
}
