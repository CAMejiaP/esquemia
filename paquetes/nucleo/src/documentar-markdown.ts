import type { ContenidoDiagrama } from './diagrama.ts';
import type { Documentacion } from './documentar.ts';
import { tr } from './idioma.ts';
import type { Motor } from './motor.ts';
import { clavesForaneas, esObligatoria, esUnica } from './operaciones.ts';
import { tipoRelacion } from './operaciones-relacion.ts';
import { rutaCampo } from './tipos-mongo.ts';
import { madresDe, nombreDeTipo } from './tipos-propios.ts';

/** El documento de una base en Markdown, con el diagrama en Mermaid: GitHub y GitLab lo dibujan. */

/** Lo que Markdown o el HTML que lleva dentro entenderían como otra cosa. */
const ESPECIALES = /[\\`*[\]<>|~$]|&(?=#?\w+;)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
/** Al empezar una línea: títulos, listas y separadores. */
const AL_EMPEZAR = /^(#|[-+=]|\d+(?=[.)]))/;

const escapar = (texto: string) =>
  texto
    .replace(ESPECIALES, '\\$&')
    .replace(AL_EMPEZAR, (x) => (/^\d/.test(x) ? x : `\\${x}`))
    .replace(/^(\d+)([.)])/, '$1\\$2');

const lineas = (texto: string) => texto.split(/\r\n|\r|\n/).map((x) => x.trim());

/** Un texto en una sola línea, como lo pide una celda o un título. */
const enCelda = (texto: string) => lineas(texto).filter(Boolean).map(escapar).join('<br>');
const enTitulo = (texto: string) => escapar(lineas(texto).filter(Boolean).join(' '));

/** Conserva los párrafos y los saltos de línea. */
const enParrafos = (texto: string) =>
  lineas(texto)
    .map(escapar)
    .join('\n')
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((p) => p.replaceAll('\n', '\\\n'))
    .join('\n\n');

const fila = (celdas: string[]) => `| ${celdas.join(' | ')} |`;
const tablaMd = (columnas: string[], filas: string[][]) =>
  [fila(columnas), fila(columnas.map(() => '---')), ...filas.map(fila)].join('\n');

/** Con más comillas que las que lleve dentro, para que nada pueda cerrarlo antes. */
function bloque(lenguaje: string, texto: string): string {
  const largo = Math.max(2, ...(texto.match(/`+/g) ?? []).map((x) => x.length)) + 1;
  const comillas = '`'.repeat(largo);
  return `${comillas}${lenguaje}\n${texto}\n${comillas}`;
}

/** El máximo que Mermaid lee, si no se le cambia. */
const MAXIMO_MERMAID = 50_000;

/** Mermaid solo admite letras sin acentos en los campos y los tipos. */
const palabra = (texto: string) => {
  const limpia = texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/i.test(limpia) ? limpia : `c_${limpia}`;
};
/** El nombre de una tabla va entre comillas, y ahí casi todo vale. */
const etiqueta = (texto: string) =>
  texto
    .replace(/["\\%#;`<>&{}[\]\s]+/g, ' ')
    .trim()
    .slice(0, 100) || '?';

/** El diagrama en Mermaid. Sin los campos si no cabe con ellos, y vacío si tampoco cabe así. */
export function diagramaMermaid(c: ContenidoDiagrama): string {
  const foraneas = clavesForaneas(c);
  const numero = new Map(c.tablas.map((t, i) => [t.id, `t${i + 1}`]));
  const dibujar = (conCampos: boolean) =>
    [
      'erDiagram',
      ...c.tablas.map((t) => {
        const inicio = `  ${numero.get(t.id)}["${etiqueta(t.nombre || tr('Sin nombre'))}"]`;
        if (!conCampos || !t.campos.length) return inicio;
        const campos = t.campos.map((x) => {
          const claves = [x.pk && 'PK', foraneas.has(x.id) && 'FK', x.unico && 'UK'];
          const suyas = claves.filter(Boolean).join(', ');
          const tipo = `${palabra(nombreDeTipo(c, x)?.replace('[]', '') ?? x.tipo)}${x.mongo?.lista ? '[]' : ''}`;
          return `    ${tipo} ${palabra(rutaCampo(t.campos, x))}${suyas && ` ${suyas}`}`;
        });
        return `${inicio} {\n${campos.join('\n')}\n  }`;
      }),
      ...c.relaciones.map((r) => {
        const varias = !esUnica(c, r);
        const muchas = varias && c.tablas.some((t) => t.campos.some((x) => x.mongo));
        // En MongoDB, una lista de _id es de muchos a muchos sin una tabla en medio.
        const destino =
          muchas && tipoRelacion(c, r) === 'muchos-muchos'
            ? '}o'
            : esObligatoria(c, r)
              ? '||'
              : '|o';
        return `  ${numero.get(r.destino)} ${destino}--${varias ? 'o{' : 'o|'} ${numero.get(r.origen)} : ""`;
      }),
      ...c.tablas.flatMap((t) =>
        madresDe(t).flatMap((id) => {
          const madre = numero.get(id);
          return madre
            ? `  ${numero.get(t.id)} |o..|| ${madre} : "${etiqueta(tr('Hereda de'))}"`
            : [];
        }),
      ),
    ].join('\n');
  for (const conCampos of [true, false]) {
    const texto = dibujar(conCampos);
    if (texto.length < MAXIMO_MERMAID) return texto;
  }
  return '';
}

export interface OpcionesMarkdown {
  motor: Motor;
  contenido: ContenidoDiagrama;
  conDiagrama: boolean;
  /** Quién lo hizo y cuándo: «Ana · 25 de diciembre de 2026». */
  firma: string;
  conMarca: boolean;
}

export function documentacionMarkdown(
  d: Documentacion,
  { motor, contenido, conDiagrama, firma, conMarca }: OpcionesMarkdown,
): string {
  const partes = [
    `# ${enTitulo(d.titulo)}`,
    d.sinAprobar && `**${tr('Propuesta sin aprobar: la base puede no ser así.')}**`,
    enParrafos(d.descripcion),
    enTitulo(`${d.resumen} · ${firma}`),
  ];
  if (conDiagrama && contenido.tablas.length) {
    const mermaid = diagramaMermaid(contenido);
    partes.push(
      `## ${tr('Diagrama')}`,
      mermaid
        ? bloque('mermaid', mermaid)
        : tr(
            'El diagrama es demasiado grande para Markdown. Descárgalo como imagen desde Esquemia.',
          ),
    );
  }
  for (const grupo of d.grupos) {
    partes.push(`## ${enTitulo(grupo.nombre)}`);
    for (const t of grupo.tablas) {
      partes.push(
        `### ${enTitulo(t.nombre)}`,
        enParrafos(t.comentario),
        t.campos.length > 0 &&
          tablaMd(
            [tr('Campo'), tr('Tipo'), tr('Obligatorio'), tr('Comentario')],
            t.campos.map((c) => [
              enCelda(c.nombre),
              enCelda(c.tipo),
              c.obligatorio ? tr('Sí') : tr('No'),
              [c.comentario, c.detalles.join(' · ')].filter(Boolean).map(enCelda).join('<br>'),
            ]),
          ),
        t.reglas.map((x) => `- ${enCelda(x)}`).join('\n'),
      );
    }
  }
  if (d.tipos.length) {
    partes.push(`## ${tr('Tipos propios')}`);
    for (const t of d.tipos) {
      partes.push(
        `### ${enTitulo(t.nombre)}`,
        enParrafos(t.comentario),
        t.reglas.map((x) => `- ${enCelda(x)}`).join('\n'),
      );
    }
  }
  if (d.relaciones.filas.length) {
    partes.push(
      `## ${motor === 'mongodb' ? tr('Referencias') : tr('Relaciones')}`,
      tablaMd(
        d.relaciones.columnas,
        d.relaciones.filas.map((f) => f.map(enCelda)),
      ),
    );
  }
  for (const { titulo, objetos } of d.objetos) {
    partes.push(`## ${titulo}`);
    for (const o of objetos) {
      partes.push(
        `### ${enTitulo(o.nombre)}`,
        enParrafos(o.descripcion),
        o.codigo && bloque(motor === 'mongodb' ? 'js' : 'sql', o.codigo.trim()),
      );
    }
  }
  if (d.notas.length) {
    partes.push(`## ${tr('Notas')}`, ...d.notas.map((n) => enParrafos(n).replace(/^/gm, '> ')));
  }
  if (conMarca) {
    partes.push(
      '---',
      tr('Hecho con {esquemia}', { esquemia: '[Esquemia](https://camejiap.github.io/esquemia/)' }),
    );
  }
  return `${partes.filter(Boolean).join('\n\n')}\n`;
}
