import type { ContenidoDiagrama, Relacion } from './diagrama.ts';
import { tr } from './idioma.ts';
import { borrarRelacion, cambiarCampo } from './operaciones.ts';
import {
  BYTES_NOMBRE_ORACLE,
  defectoOracle,
  guardadoOracle,
  nombreOracle,
  tipoOracle,
} from './oracle.ts';
import { type Problema, repetidos } from './problema.ts';
import { type ReglasRevision, revisarComun } from './revision-comun.ts';
import { bytesOracle, TIPOS_ORACLE } from './tipos-oracle.ts';
import { campoPostgres } from './tipos-postgres.ts';

/** Con bloques de 8 KB, que es lo normal. Las versiones más nuevas admiten más. */
const BYTES_CLAVE = 6398;

function propio(contenido: ContenidoDiagrama, agregar: (p: Problema) => void): void {
  const nombreDe = (id: string) => contenido.tablas.find((t) => t.id === id)?.nombre ?? '';
  const pares = (r: Relacion) => [
    r.origen,
    ...r.pares.map((p) => `${p.origen} ${p.destino}`).sort(),
  ];
  for (const r of repetidos(contenido.relaciones, (r) => pares(r).join())) {
    agregar({
      nivel: 'error',
      mensaje: tr('{origen} → {destino}: ya hay otra relación con los mismos campos.', {
        origen: nombreDe(r.origen),
        destino: nombreDe(r.destino),
      }),
      relacion: r.id,
      arreglo: {
        etiqueta: tr('Borrar la relación'),
        aplicar: (c) => borrarRelacion(c, r.id),
      },
    });
  }
  for (const t of contenido.tablas) {
    const claves = [
      { nombre: tr('la clave primaria'), campos: t.campos.filter((c) => c.pk) },
      ...t.indices.map((i) => ({
        nombre: tr('el índice {nombre}', { nombre: i.nombre }),
        campos: t.campos.filter((c) => i.campos.includes(c.id)),
      })),
    ];
    for (const { nombre, campos } of claves) {
      const bytes = campos.reduce((n, c) => n + bytesOracle(c) + 3, 0);
      if (bytes <= BYTES_CLAVE) continue;
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}: {nombre} puede llegar a {bytes} bytes, y Oracle admite hasta {maximo}.',
          { tabla: t.nombre, nombre, bytes, maximo: BYTES_CLAVE },
        ),
        tabla: t.id,
      });
    }
    const sola = t.campos.find((c) => campoPostgres(c).actualizar);
    // Dentro del disparador, el tipo del campo se confundiría con la tabla.
    const guardado = guardadoOracle(t.nombre);
    const comoSuTipo = t.campos.some((c) => tipoOracle(c).replace(/\([^)]*\)/, '') === guardado);
    if (sola && comoSuTipo) {
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}.{campo} no puede actualizarse sola: Oracle no admite disparadores en una tabla que se llama como el tipo de uno de sus campos.',
          { tabla: t.nombre, campo: sola.nombre },
        ),
        tabla: t.id,
        campo: sola.id,
      });
    }
    for (const c of t.campos) {
      const defecto = defectoOracle(c);
      const vacio = 'sql' in defecto && defecto.sql === "DEFAULT ''";
      if (vacio && !c.nulo) {
        agregar({
          nivel: 'error',
          mensaje: tr(
            '{tabla}.{campo}: para Oracle un texto vacío es lo mismo que NULL, y el campo es obligatorio.',
            { tabla: t.nombre, campo: c.nombre },
          ),
          tabla: t.id,
          campo: c.id,
          arreglo: {
            etiqueta: tr('Quitar el valor por defecto'),
            aplicar: (x) => cambiarCampo(x, t.id, c.id, { porDefecto: null }),
          },
        });
      }
      if (c.valores.includes('')) {
        agregar({
          nivel: 'aviso',
          mensaje: tr(
            '{tabla}.{campo}: para Oracle un texto vacío es lo mismo que NULL, y no puede ser uno de sus valores.',
            { tabla: t.nombre, campo: c.nombre },
          ),
          tabla: t.id,
          campo: c.id,
          arreglo: {
            etiqueta: tr('Quitarlo de la lista'),
            aplicar: (x) =>
              cambiarCampo(x, t.id, c.id, { valores: c.valores.filter((v) => v !== '') }),
          },
        });
      }
    }
  }
}

const REGLAS: ReglasRevision = {
  motor: 'oracle',
  tipos: TIPOS_ORACLE,
  comillas: 'dobles',
  nombrar: nombreOracle,
  guardado: guardadoOracle,
  nombre: (nombre) => {
    if (new TextEncoder().encode(nombre).length > BYTES_NOMBRE_ORACLE) {
      return tr('tiene un nombre de más de {maximo} letras, contando doble las que llevan acento', {
        maximo: BYTES_NOMBRE_ORACLE,
      });
    }
    return /["\0\r\n]/.test(nombre)
      ? tr('tiene símbolos que {motor} no admite', { motor: 'Oracle' })
      : null;
  },
  defecto: defectoOracle,
  maximoCampos: 32,
  variable:
    /\b(?:select|sysdate|systimestamp|current_date|current_timestamp|localtimestamp|user|uid|rownum|level|rowid)\b|%/i,
  indicesEnTodaLaBase: true,
  repetirIndiceFalla: true,
  restriccionesEnTodaLaBase: true,
  propio,
};

/** Busca lo que haría fallar el script en Oracle, y da algunos consejos. */
export const revisarOracle = (contenido: ContenidoDiagrama): Problema[] =>
  revisarComun(contenido, REGLAS);
