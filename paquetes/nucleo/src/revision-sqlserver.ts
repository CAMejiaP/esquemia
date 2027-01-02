import { cascadasQueChocan } from './cascadas.ts';
import { sinTextosComun } from './defecto-comun.ts';
import type { ContenidoDiagrama, Tabla } from './diagrama.ts';
import { tr } from './idioma.ts';
import { agregarClave, cambiarAcciones, cambiarCampo, cambiarTabla } from './operaciones.ts';
import type { Problema } from './problema.ts';
import { type ReglasRevision, revisarComun } from './revision-comun.ts';
import {
  defectoSqlserver,
  LARGO_NOMBRE_SQLSERVER,
  nombreSqlserver,
  recibeRelacion,
} from './sqlserver.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
import { bytesSqlserver, TIPOS_SQLSERVER } from './tipos-sqlserver.ts';

const BYTES_FILA = 8060;

/** La clave que más bytes admite, según sea la primaria u otra. */
function revisarLargos(t: Tabla, agregar: (p: Problema) => void): void {
  const claves = [
    { nombre: tr('la clave primaria'), campos: t.campos.filter((c) => c.pk), maximo: 900 },
    ...t.campos
      .filter((c) => c.unico)
      .map((c) => ({
        nombre: tr('el campo único {nombre}', { nombre: c.nombre }),
        campos: [c],
        maximo: 1700,
      })),
    ...t.indices.map((i) => ({
      nombre: tr('el índice {nombre}', { nombre: i.nombre }),
      campos: t.campos.filter((c) => i.campos.includes(c.id)),
      maximo: 1700,
    })),
  ];
  for (const { nombre, campos, maximo } of claves) {
    const bytes = campos.reduce((n, c) => n + bytesSqlserver(c).bytes, 0);
    if (bytes <= maximo) continue;
    const fijos = campos.map(bytesSqlserver).reduce((n, x) => n + (x.fijo ? x.bytes : 0), 0);
    if (fijos > maximo) {
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}: {nombre} ocupa siempre {bytes} bytes, y {motor} admite hasta {maximo}.',
          { tabla: t.nombre, nombre, bytes: fijos, motor: 'SQL Server', maximo },
        ),
        tabla: t.id,
      });
      continue;
    }
    agregar({
      nivel: 'aviso',
      mensaje: tr(
        '{tabla}: {nombre} puede llegar a {bytes} bytes, y SQL Server rechaza las filas que pasen de {maximo}.',
        { tabla: t.nombre, nombre, bytes, maximo },
      ),
      tabla: t.id,
    });
  }
  const fijos = t.campos.map(bytesSqlserver).filter((x) => x.fijo);
  const fila = fijos.reduce((n, x) => n + x.bytes, 6 + Math.ceil(t.campos.length / 8));
  if (fila > BYTES_FILA) {
    agregar({
      nivel: 'error',
      mensaje: tr(
        '{tabla} no cabe en una fila de {maximo} bytes: usa nvarchar o varchar en vez de nchar o char.',
        { tabla: t.nombre, maximo: BYTES_FILA },
      ),
      tabla: t.id,
    });
  }
}

function propio(contenido: ContenidoDiagrama, agregar: (p: Problema) => void): void {
  const nombreDe = (id: string) => contenido.tablas.find((t) => t.id === id)?.nombre ?? '';
  for (const r of cascadasQueChocan(contenido)) {
    agregar({
      nivel: 'error',
      mensaje: tr(
        '{origen} → {destino}: SQL Server no admite que un mismo cambio llegue a una tabla por dos caminos, ni que vuelva a la tabla donde empezó.',
        { origen: nombreDe(r.origen), destino: nombreDe(r.destino) },
      ),
      relacion: r.id,
      arreglo: {
        etiqueta: tr('Usar NO ACTION en esta relación'),
        aplicar: (c) =>
          cambiarAcciones(c, r.id, { alBorrar: 'NO ACTION', alActualizar: 'NO ACTION' }),
      },
    });
  }
  for (const t of contenido.tablas) {
    if (t.nombre.startsWith('#')) {
      agregar({
        nivel: 'error',
        mensaje: tr('{tabla} empieza con #, y sería una tabla temporal.', { tabla: t.nombre }),
        tabla: t.id,
        arreglo: {
          etiqueta: tr('Quitar el #'),
          aplicar: (c) => cambiarTabla(c, t.id, { nombre: t.nombre.replace(/^#+/, '') }),
        },
      });
    }
    for (const r of t.restricciones.filter((r) => r.nombre.startsWith('#'))) {
      const quitar = (x: typeof r) =>
        x.id === r.id ? { ...x, nombre: x.nombre.replace(/^#+/, '') } : x;
      agregar({
        nivel: 'error',
        mensaje: tr('{tabla}: la restricción {nombre} no puede empezar con #.', {
          tabla: t.nombre,
          nombre: r.nombre,
        }),
        tabla: t.id,
        arreglo: {
          etiqueta: tr('Quitar el #'),
          aplicar: (c) => cambiarTabla(c, t.id, { restricciones: t.restricciones.map(quitar) }),
        },
      });
    }
    for (const i of t.indices) {
      const usados: string[] = [];
      const citar = (n: string) => ` ${usados.push(n.toLowerCase()) && ''} `;
      const filtro = sinTextosComun(indicePostgres(i).donde, 'corchetes', citar);
      usados.push(...filtro.toLowerCase().split(/[\s()<>=!,]+/));
      const forma = t.campos.find(
        (c) => c.tipo.startsWith('geo') && usados.includes(c.nombre.toLowerCase()),
      );
      if (!forma) continue;
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}: el filtro del índice {nombre} no puede usar {campo}, que es {tipo}.',
          {
            tabla: t.nombre,
            nombre: i.nombre,
            campo: forma.nombre,
            tipo: forma.tipo,
          },
        ),
        tabla: t.id,
      });
    }
    revisarLargos(t, agregar);
    const sola = t.campos.find((c) => campoPostgres(c).actualizar);
    if (sola && /^(inserted|deleted)$/i.test(t.nombre)) {
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}.{campo} no puede actualizarse sola: en un disparador de SQL Server, {tabla} son las filas que cambiaron.',
          { tabla: t.nombre, campo: sola.nombre },
        ),
        tabla: t.id,
        campo: sola.id,
      });
    }
    if (sola && t.campos.every((c) => !c.pk)) {
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla}.{campo} se actualiza sola, y para eso la tabla necesita una clave primaria.',
          {
            tabla: t.nombre,
            campo: sola.nombre,
          },
        ),
        tabla: t.id,
        campo: sola.id,
        arreglo: { etiqueta: tr('Agregar una'), aplicar: (c) => agregarClave(c, t.id) },
      });
    }
    for (const c of t.campos.filter(
      (c) => c.unico && c.nulo && recibeRelacion(contenido, t, [c.id]),
    )) {
      agregar({
        nivel: 'aviso',
        mensaje: tr(
          '{tabla}.{campo}: como otra tabla apunta a él, SQL Server solo deja una fila sin valor.',
          { tabla: t.nombre, campo: c.nombre },
        ),
        tabla: t.id,
        campo: c.id,
        arreglo: {
          etiqueta: tr('Hacerlo obligatorio'),
          aplicar: (x) => cambiarCampo(x, t.id, c.id, { nulo: false }),
        },
      });
    }
  }
}

const REGLAS: ReglasRevision = {
  motor: 'sqlserver',
  tipos: TIPOS_SQLSERVER,
  comillas: 'corchetes',
  nombrar: nombreSqlserver,
  nombre: (nombre) => {
    if (nombre.length > LARGO_NOMBRE_SQLSERVER) {
      return tr('tiene un nombre de más de {maximo} letras', { maximo: LARGO_NOMBRE_SQLSERVER });
    }
    return /[\0\r\n]|\$\(/.test(nombre)
      ? tr('tiene símbolos que {motor} no admite', { motor: 'SQL Server' })
      : null;
  },
  defecto: defectoSqlserver,
  maximoCampos: 32,
  variable: /\bselect\b/i,
  // El filtro de un índice solo compara un campo, a la izquierda, con un valor fijo.
  variableIndice:
    /\b(?:or|like|between|case|select|collate|not(?!\s+null\b))\b|(?:[=<>]|\bis\b(?=\s+distinct))\s*null\b|(?<![\p{L}\p{N}_])(?!(?:in|and|cast|convert)\s*\()[\p{L}_][\p{L}\p{N}_]*\s*\(|[+*/%]|-\s*(?![\d.\s])|(?:^|\band\b|\()\s*(?:[\d.]+|N?'')\s*[=<>]|[=<>]\s*(?!(?:N''|cast\b|convert\b))[\p{L}_]/iu,
  restriccionesEnTodaLaBase: true,
  restriccionesComoTablas: true,
  conBase: true,
  propio,
};

/** Busca lo que haría fallar el script en SQL Server, y da algunos consejos. */
export const revisarSqlserver = (contenido: ContenidoDiagrama): Problema[] =>
  revisarComun(contenido, REGLAS);
