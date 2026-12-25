import { type Documentacion, type Motor, type TablaDocumentada, tr } from '@esquemia/nucleo';
import type {
  Content,
  ContentTable,
  CustomTableLayout,
  TableCell,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';

/** Un dibujo del diagrama entero o de una de sus áreas. */
export interface Dibujo {
  titulo: string;
  svg: string;
  ancho: number;
  alto: number;
}

export interface DatosPdf {
  documentacion: Documentacion;
  motor: Motor;
  dibujos: Dibujo[];
  /** Quién lo hizo y cuándo. */
  firma: string;
  conMarca: boolean;
  papel: 'A4' | 'LETTER';
}

const VERDE = '#0b7a65';
const TINTA = '#17211e';
const TENUE = '#566461';
const LINEA = '#dde4e2';

/** En puntos. */
const PAPEL = { A4: [595, 842], LETTER: [612, 792] } as const;
const MARGEN = 50;
/** Lo que ocupa el título encima de un dibujo. */
const ALTO_TITULO = 40;

/** Cuánto se reduce un dibujo para caber en una hoja, puesta como mejor quepa. */
export function encajar({ ancho, alto }: Pick<Dibujo, 'ancho' | 'alto'>, papel: DatosPdf['papel']) {
  const [corto, largo] = PAPEL[papel];
  const medir = (w: number, h: number) => {
    const caja: [number, number] = [w - 2 * MARGEN, h - 2 * MARGEN - ALTO_TITULO];
    return { caja, escala: Math.min(1, caja[0] / ancho, caja[1] / alto) };
  };
  const [acostada, parada] = [medir(largo, corto), medir(corto, largo)];
  return acostada.escala >= parada.escala
    ? { ...acostada, orientacion: 'landscape' as const }
    : { ...parada, orientacion: 'portrait' as const };
}

const SOBRIA: CustomTableLayout = {
  hLineWidth: (i, nodo) => (i === 0 || i === nodo.table.body.length ? 0 : i === 1 ? 1 : 0.5),
  vLineWidth: () => 0,
  hLineColor: (i) => (i === 1 ? VERDE : LINEA),
  paddingTop: () => 5,
  paddingBottom: () => 5,
  paddingLeft: (i) => (i ? 6 : 0),
  paddingRight: () => 6,
};
const CODIGO: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  fillColor: () => '#f1f5f4',
};

const cabecera = (titulos: string[]): TableCell[] =>
  titulos.map((text) => ({ text, bold: true, fontSize: 8.5, color: TENUE }));

const tabla = (
  widths: ContentTable['table']['widths'],
  filas: TableCell[][],
  partirFilas = false,
): ContentTable => ({
  table: {
    headerRows: 1,
    keepWithHeaderRows: partirFilas ? 0 : 1,
    dontBreakRows: !partirFilas,
    ...(widths && { widths }),
    body: filas,
  },
  layout: SOBRIA,
});

const seccion = (text: string, extra: object = {}): Content => ({
  text,
  style: 'seccion',
  tocItem: true,
  tocStyle: { bold: true },
  tocMargin: [0, 6, 0, 0],
  headlineLevel: 1,
  ...extra,
});
const subtitulo = (text: string): Content => ({
  text,
  style: 'subtitulo',
  tocItem: true,
  tocMargin: [14, 2, 0, 0],
  headlineLevel: 1,
});
const parrafo = (text: string): Content[] => (text ? [{ text, margin: [0, 0, 0, 6] }] : []);

/** Una fila que ocupa más de media hoja se parte: entera no cabría. */
const LARGA = 1200;
const RENGLONES = 25;
const esLarga = (texto: string) => texto.length > LARGA || texto.split('\n').length > RENGLONES;
/** Hasta aquí, una tabla con su título cabe entera en una hoja. */
const JUNTAS = 12;

function contenidoTabla(t: TablaDocumentada): Content[] {
  const detalles = t.campos.map((c) => c.detalles.join(' · '));
  const partir = t.campos.some((c, i) => esLarga(`${c.comentario}${detalles[i]}`));
  const piezas: Content[] = [subtitulo(t.nombre), ...parrafo(t.comentario)];
  if (t.campos.length) {
    piezas.push(
      tabla(
        [120, 95, 58, '*'],
        [
          cabecera([tr('Campo'), tr('Tipo'), tr('Obligatorio'), tr('Comentario')]),
          ...t.campos.map((c, i): TableCell[] => [
            { text: c.nombre, bold: true },
            { text: c.tipo, color: TENUE },
            c.obligatorio ? tr('Sí') : tr('No'),
            {
              stack: [
                ...(c.comentario ? [c.comentario] : []),
                ...(detalles[i] ? [{ text: detalles[i], color: TENUE, fontSize: 8.5 }] : []),
              ],
            },
          ]),
        ],
        partir,
      ),
    );
  }
  if (t.reglas.length) {
    piezas.push({ ul: t.reglas, margin: [0, 6, 0, 0], fontSize: 9, color: TENUE });
  }
  const corta = t.campos.length <= JUNTAS && !partir && !esLarga(t.comentario) && !t.reglas[8];
  return corta && !t.reglas.some(esLarga) ? [{ stack: piezas, unbreakable: true }] : piezas;
}

/** Los dos tipos de letra que lleva el PDF. La de código solo tiene las letras del español y del inglés. */
const SIN_MONO = /[^\n\t -~\u00a0-\u00ff‘’“”–—•…]/u;
/** Lo que Roboto no sabe dibujar. */
const SIN_LETRA =
  /[^\n\r\t -~\u00a0-\u017f\u01a0\u01a1\u01af\u01b0\u01fa-\u01ff\u0218-\u021b\u0384-\u038a\u038c\u038e-\u03a1\u03a3-\u03ce\u0400-\u0486\u0488-\u0513\u1e80-\u1e85\u1ea0-\u1ef9\u2000-\u200b\u2010\u2011\u2013-\u2015\u2017-\u201e\u2020-\u2022\u2025-\u2027\u2030\u2032\u2033\u2039\u203a\u2070\u2074-\u208e\u20a6-\u20ac\u20b1\u20b9\u20ba\u20bc\u20bd\u2116\u2122\u2126\u2202\u2206\u2211\u2212\u221a\u221e\u2248\u2260\u2264\u2265]/gu;

/** Las letras que el PDF dejaría en blanco. */
export const sinLetra = (d: DatosPdf): string[] => {
  const textos = [JSON.stringify(d.documentacion), d.firma, ...d.dibujos.map((x) => x.svg)];
  // Un acento suelto se junta con su letra, o no se ve.
  return [
    ...new Set(textos.flatMap((x) => x.normalize().replace(/\p{M}/gu, '').match(SIN_LETRA) ?? [])),
  ];
};

export function definicionPdf(d: DatosPdf): TDocumentDefinitions {
  const { documentacion: doc, dibujos, papel } = d;
  const content: Content[] = [
    {
      text: tr('Documentación de la base').toUpperCase(),
      color: VERDE,
      bold: true,
      fontSize: 9,
      characterSpacing: 1,
    },
    { text: doc.titulo, fontSize: 28, bold: true, margin: [0, 6, 0, 6] },
    ...(doc.sinAprobar
      ? [
          {
            table: {
              widths: ['*'],
              body: [
                [
                  {
                    text: tr('Propuesta sin aprobar: la base puede no ser así.'),
                    bold: true,
                    color: '#7a4b00',
                    fillColor: '#fdf0d5',
                    margin: [8, 6, 8, 6],
                  },
                ],
              ],
            },
            layout: 'noBorders',
            margin: [0, 4, 0, 10],
          } satisfies Content,
        ]
      : []),
    ...(doc.descripcion ? [{ text: doc.descripcion, fontSize: 12 }] : []),
    { text: doc.resumen, color: TENUE, margin: [0, 10, 0, 3] },
    { text: d.firma, color: TENUE, margin: [0, 0, 0, 28] },
    { toc: { title: { text: tr('Contenido'), style: 'seccion' } } },
  ];
  dibujos.forEach((x, i) => {
    const { caja, orientacion } = encajar(x, papel);
    content.push(
      seccion(x.titulo, {
        pageBreak: 'before',
        pageOrientation: orientacion,
        ...(i && { style: 'subtitulo', tocStyle: {}, tocMargin: [14, 2, 0, 0], margin: 0 }),
      }),
      // Nunca se agranda: un diagrama de una tabla llenaría la hoja.
      {
        svg: x.svg,
        fit: [Math.min(caja[0], x.ancho), Math.min(caja[1], x.alto)],
        alignment: 'center',
        margin: [0, 8, 0, 0],
      },
    );
  });
  const siguiente = { margin: [0, 26, 0, 6] };
  doc.grupos.forEach((g, i) => {
    content.push(
      seccion(g.nombre, i ? siguiente : { pageBreak: 'before', pageOrientation: 'portrait' }),
      ...g.tablas.flatMap(contenidoTabla),
    );
  });
  if (doc.relaciones.filas.length) {
    const conBorrar = doc.relaciones.columnas.length > 3;
    content.push(
      seccion(d.motor === 'mongodb' ? tr('Referencias') : tr('Relaciones'), siguiente),
      tabla(conBorrar ? [125, 85, '*', 100] : [165, 130, '*'], [
        cabecera(doc.relaciones.columnas),
        ...doc.relaciones.filas,
      ]),
    );
  }
  // Un diagrama puede tener solo funciones.
  const primero = !doc.grupos.length && { pageBreak: 'before', pageOrientation: 'portrait' };
  doc.objetos.forEach(({ titulo, objetos }, i) => {
    content.push(seccion(titulo, !i && primero ? primero : siguiente));
    for (const o of objetos) {
      content.push(subtitulo(o.nombre), ...parrafo(o.descripcion));
      if (!o.codigo) continue;
      const codigo: TableCell = {
        text: o.codigo.trim().replaceAll('\t', '  '),
        ...(!SIN_MONO.test(o.codigo) && { font: 'Mono' }),
        fontSize: 8,
        preserveLeadingSpaces: true,
        margin: [6, 5, 6, 5],
      };
      content.push({ table: { widths: ['*'], body: [[codigo]] }, layout: CODIGO });
    }
  });
  if (doc.notas.length) {
    content.push(
      seccion(tr('Notas'), siguiente),
      ...doc.notas.map((text): Content => ({ text, margin: [0, 0, 0, 10] })),
    );
  }
  const pie = [
    ...(doc.sinAprobar ? [tr('Sin aprobar')] : []),
    doc.titulo.length > 60 ? `${doc.titulo.slice(0, 60)}…` : doc.titulo,
    ...(d.conMarca ? [tr('Hecho con {esquemia}', { esquemia: 'Esquemia' })] : []),
  ].join(' · ');
  return {
    content,
    info: { title: doc.titulo, creator: 'Esquemia', producer: 'Esquemia' },
    pageSize: papel,
    pageMargins: MARGEN,
    defaultStyle: { font: 'Roboto', fontSize: 9.5, color: TINTA },
    styles: {
      seccion: { fontSize: 17, bold: true, color: VERDE, margin: [0, 0, 0, 8] },
      subtitulo: { fontSize: 13, bold: true, margin: [0, 16, 0, 2] },
    },
    footer: (pagina, total) => ({
      columns: [
        { text: pie, color: TENUE },
        {
          text: tr('{pagina} de {total}', { pagina, total }),
          color: TENUE,
          alignment: 'right',
          width: 70,
        },
      ],
      fontSize: 8,
      margin: [MARGEN, 15, MARGEN, 0],
    }),
  };
}
