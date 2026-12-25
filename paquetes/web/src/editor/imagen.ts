import {
  ALTO_CAMPO,
  ALTO_TITULO,
  ANCHO_TABLA,
  type Color,
  type ContenidoDiagrama,
  cajasDe,
  cajaTabla,
  cajaVista,
  clavesForaneas,
  columnasDe,
  envolver,
  esObligatoria,
  esUnica,
  type Nota,
  type Objeto,
  type Tabla,
  tablasPuente,
  tipoRelacion,
  tr,
  vistasDe,
} from '@esquemia/nucleo';
import { sangria, textoTipo } from './NodoTabla.tsx';
import { burbuja, CORTADA, diseno, etiqueta, flecha, salida, trazo } from './trazo.ts';

/** La imagen usa siempre el tema claro: suele acabar en un documento o impresa. */
const COLOR: Record<Color, string> = {
  verde: '#0b7a65',
  azul: '#2468a8',
  violeta: '#6a47b3',
  rosa: '#b03378',
  rojo: '#b52f27',
  naranja: '#b0550f',
  amarillo: '#8a6900',
  gris: '#5c6b67',
};
const TINTA = '#17211e';
const TENUE = '#566461';
const CLAVE = '#8a5a00';
const LETRA = 'system-ui, sans-serif';
const MARGEN = 40;

const escapar = (texto: string) =>
  texto
    // biome-ignore lint/suspicious/noControlCharactersInRegex: XML no los admite.
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const medidor = document.createElement('canvas').getContext('2d');
function medir(texto: string, letra: string): number {
  if (!medidor) return texto.length * 7;
  medidor.font = `${letra} ${LETRA}`;
  return medidor.measureText(texto).width;
}

function recortar(texto: string, ancho: number, letra: string): string {
  if (medir(texto, letra) <= ancho) return texto;
  const letras = [...texto];
  while (letras.length && medir(`${letras.join('')}…`, letra) > ancho) letras.pop();
  return `${letras.join('')}…`;
}

function enLineas(texto: string, ancho: number, letra: string): string[] {
  return texto.split('\n').flatMap((parrafo) => {
    const lineas = [''];
    for (const palabra of parrafo.split(' ')) {
      const actual = lineas.at(-1);
      const junta = actual ? `${actual} ${palabra}` : palabra;
      if (medir(junta, letra) <= ancho || !actual) lineas[lineas.length - 1] = junta;
      else lineas.push(palabra);
    }
    return lineas.map((x) => recortar(x, ancho, letra));
  });
}

interface Escrito {
  x: number;
  y: number;
  texto: string;
  letra?: string;
  color?: string;
  ancla?: 'start' | 'middle' | 'end';
}
function escribir({ x, y, texto, letra = '13px', color = TINTA, ancla = 'start' }: Escrito) {
  const [, peso = '400', cuerpo] = /^(?:(\d+) )?(\S+)$/.exec(letra) ?? [];
  return `<text x="${x}" y="${y}" font-size="${cuerpo}" font-weight="${peso}" fill="${color}" text-anchor="${ancla}">${escapar(texto)}</text>`;
}

function dibujarTabla(t: Tabla, foraneas: Map<string, string>): string {
  const { alto } = cajaTabla(t);
  const color = COLOR[t.color];
  const partes = [
    `<rect width="${ANCHO_TABLA}" height="${alto}" rx="8" fill="#fff" stroke="${color}" stroke-opacity=".6"/>`,
    `<path d="M0 ${ALTO_TITULO}V8a8 8 0 0 1 8-8h${ANCHO_TABLA - 16}a8 8 0 0 1 8 8v${ALTO_TITULO - 8}z" fill="${color}" fill-opacity=".16"/>`,
    `<path d="M0 ${ALTO_TITULO}h${ANCHO_TABLA}" stroke="${color}" stroke-opacity=".35"/>`,
    escribir({
      x: 10,
      y: 23,
      letra: '700 13px',
      texto: recortar(t.nombre || tr('Sin nombre'), ANCHO_TABLA - 20, '700 13px'),
    }),
  ];
  t.campos.forEach((c, i) => {
    const y = ALTO_TITULO + i * ALTO_CAMPO + 17;
    const claves = [c.pk && !c.mongo && 'PK', foraneas.has(c.id) && (c.mongo ? 'REF' : 'FK')]
      .filter(Boolean)
      .join(' ');
    const inicio = (claves.length > 3 ? 48 : claves.length > 2 ? 38 : 34) + sangria(t, c);
    const tipo = `${recortar(textoTipo(c), 120, '11px')}${c.nulo ? ' ?' : ''}`;
    const letra = '13px';
    const libre = ANCHO_TABLA - inicio - 18 - medir(tipo, '11px');
    partes.push(
      escribir({ x: 10, y, texto: claves, letra: '700 10px', color: CLAVE }),
      escribir({ x: inicio, y, texto: recortar(c.nombre, libre, letra), letra }),
      escribir({ x: ANCHO_TABLA - 10, y, texto: tipo, letra: '11px', color: TENUE, ancla: 'end' }),
    );
  });
  return `<g transform="translate(${t.x} ${t.y})">${partes.join('')}</g>`;
}

function dibujarVista(c: ContenidoDiagrama, o: Objeto): string {
  const { alto } = cajaVista(c, o);
  const color = COLOR.gris;
  const filas = o.armado ? columnasDe(c, o.armado).map((x) => x.nombre) : [tr('Escrita a mano')];
  const partes = [
    `<rect width="${ANCHO_TABLA}" height="${alto}" rx="8" fill="#fff" stroke="${color}" stroke-dasharray="6 4"/>`,
    `<path d="M0 ${ALTO_TITULO}h${ANCHO_TABLA}" stroke="${color}" stroke-dasharray="6 4"/>`,
    escribir({
      x: 10,
      y: 23,
      letra: '700 13px',
      texto: recortar(o.nombre || tr('Sin nombre'), ANCHO_TABLA - 70, '700 13px'),
    }),
    escribir({
      x: ANCHO_TABLA - 10,
      y: 23,
      texto: tr('Vista'),
      letra: '11px',
      color: TENUE,
      ancla: 'end',
    }),
    ...filas.map((texto, i) =>
      escribir({
        x: 10,
        y: ALTO_TITULO + i * ALTO_CAMPO + 17,
        texto: recortar(texto, ANCHO_TABLA - 20, '13px'),
      }),
    ),
  ];
  return `<g transform="translate(${o.x} ${o.y})">${partes.join('')}</g>`;
}

function dibujarNota(n: Nota): string {
  const caben = Math.floor((n.alto - 16) / 20);
  const lineas = enLineas(n.texto, n.ancho - 24, '13px').slice(0, caben);
  const textos = lineas.map((texto, i) => escribir({ x: 12, y: 22 + i * 20, texto }));
  return `<g transform="translate(${n.x} ${n.y})"><rect width="${n.ancho}" height="${n.alto}" rx="4" fill="#fff"/><rect width="${n.ancho}" height="${n.alto}" rx="4" fill="${COLOR[n.color]}" fill-opacity=".16" stroke="${COLOR[n.color]}"/>${textos.join('')}</g>`;
}

/** `entero` es el diagrama del que sale una parte, que decide de qué clase es cada relación. */
export function dibujarSvg(
  c: ContenidoDiagrama,
  entero = c,
): { svg: string; ancho: number; alto: number } {
  const { areas = [], notas = [] } = c;
  const tablas = new Map(c.tablas.map((t) => [t.id, t]));
  const foraneas = clavesForaneas(entero);
  const vista = envolver([...cajasDe(c), ...areas], MARGEN);

  const esMongo = c.tablas.some((t) => t.campos.some((x) => x.mongo));
  const puentes = tablasPuente(entero);
  const relaciones = c.relaciones.flatMap((r) => {
    const origen = tablas.get(r.origen);
    const destino = tablas.get(r.destino);
    if (!origen || !destino) return [];
    const { a, b, linea, x, y } = trazo(origen, destino, r);
    const tipo = tipoRelacion(c, r, puentes);
    const { color: nombreColor, texto: textoTipo } = diseno(esMongo ? 'mongodb' : 'mysql', tipo);
    const color = COLOR[nombreColor];
    const obligatoria = esObligatoria(c, r);
    const marca = (p: typeof a, texto: string) => {
      const m = burbuja(p.x, p.y, p.lado, texto);
      const muchos = texto === 'N';
      return `<rect x="${m.x - m.ancho / 2}" y="${m.y - m.alto / 2}" width="${m.ancho}" height="${m.alto}" rx="${m.alto / 2}" fill="${muchos ? color : '#fff'}" stroke="${color}" stroke-width="1.5"/>${escribir({ x: m.x, y: m.y + 4, texto, letra: '600 11px', color: muchos ? '#fff' : color, ancla: 'middle' })}`;
    };
    const { ancho, alto } = etiqueta(textoTipo);
    const punto = salida(a);
    const doble = tipo === 'muchos-muchos';
    return [
      `<path d="${linea}" fill="none" stroke="${color}" stroke-width="${doble ? 5 : 2}"${obligatoria ? '' : ` stroke-dasharray="${CORTADA}"`}/>`,
      doble ? `<path d="${linea}" fill="none" stroke="#fff" stroke-width="2"/>` : '',
      `<rect x="${x - ancho / 2}" y="${y - alto / 2}" width="${ancho}" height="${alto}" rx="5" fill="${color}"/>`,
      escribir({
        x,
        y: y + 4,
        texto: textoTipo,
        letra: '600 11px',
        color: '#fff',
        ancla: 'middle',
      }),
      ...(esMongo
        ? [
            `<circle cx="${punto.cx}" cy="${punto.cy}" r="${punto.r}" fill="#fff" stroke="${color}" stroke-width="2"/>`,
            `<path d="${flecha(b)}" fill="${color}"/>`,
          ]
        : [marca(a, esUnica(c, r) ? '1' : 'N'), marca(b, obligatoria ? '1' : '0..1')]),
    ];
  });

  const partes = [
    `<rect x="${vista.x}" y="${vista.y}" width="${vista.ancho}" height="${vista.alto}" fill="#fff"/>`,
    ...areas.map(
      (a) =>
        `<rect x="${a.x}" y="${a.y}" width="${a.ancho}" height="${a.alto}" rx="10" fill="${COLOR[a.color]}" fill-opacity=".08" stroke="${COLOR[a.color]}"/>${escribir({ x: a.x + 12, y: a.y + 24, texto: recortar(a.nombre, a.ancho - 24, '700 15px'), letra: '700 15px', color: COLOR[a.color] })}`,
    ),
    ...relaciones,
    ...c.tablas.map((t) => dibujarTabla(t, foraneas)),
    ...vistasDe(c).map((o) => dibujarVista(c, o)),
    ...notas.map(dibujarNota),
  ];
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${vista.ancho}" height="${vista.alto}" viewBox="${vista.x} ${vista.y} ${vista.ancho} ${vista.alto}" font-family="${LETRA}">${partes.join('\n')}</svg>`,
    ancho: vista.ancho,
    alto: vista.alto,
  };
}

/** Lado máximo de un lienzo que admiten todos los navegadores. */
const LADO_MAXIMO = 8192;

export async function dibujarPng(c: ContenidoDiagrama): Promise<Blob> {
  const { svg, ancho, alto } = dibujarSvg(c);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const imagen = new Image();
    imagen.src = url;
    await imagen.decode();
    const escala = Math.min(2, LADO_MAXIMO / Math.max(ancho, alto));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(ancho * escala);
    lienzo.height = Math.round(alto * escala);
    lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    return await new Promise((resolver, fallar) =>
      lienzo.toBlob(
        (blob) => (blob ? resolver(blob) : fallar(new Error('No se pudo crear la imagen.'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
