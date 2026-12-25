import {
  type Area,
  areaDe,
  type ContenidoDiagrama,
  cajaTabla,
  envolver,
  gruposDe,
  idiomaActual,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { dibujarSvg } from '../editor/imagen.ts';
import { type DatosPdf, type Dibujo, encajar } from './definicion.ts';
import type { EncargoPdf, RespuestaPdf } from './pdf.worker.ts';

/** Con una escala menor, las letras del diagrama quedan de menos de 6 puntos. */
const LEGIBLE = 0.46;

/** Donde se imprime en carta. En los demás países, en A4. */
const CON_CARTA = /-(US|CA|MX|GT|SV|HN|NI|CR|PA|DO|PR|CO|VE|CL|PH|419)\b/i;
export const papelDe = (idiomas: readonly string[]): DatosPdf['papel'] =>
  CON_CARTA.test(idiomas[0] ?? '') ? 'LETTER' : 'A4';

type Grupo = ReturnType<typeof gruposDe>[number];

/** Corta un grupo de tablas por su lado más largo. */
function porLaMitad(tablas: Tabla[]): Tabla[][] {
  const { ancho, alto } = envolver(tablas.map(cajaTabla));
  const centro = (t: Tabla) => (ancho > alto ? t.x : t.y + cajaTabla(t).alto / 2);
  const orden = tablas.toSorted((a, b) => centro(a) - centro(b));
  const medio = Math.ceil(orden.length / 2);
  return [orden.slice(0, medio), orden.slice(medio)];
}

/** El diagrama entero y, si impreso no se leería, también por áreas, en las hojas que hagan falta. */
export function dibujosDe(
  c: ContenidoDiagrama,
  conNotas: boolean,
  papel: DatosPdf['papel'],
): Dibujo[] {
  const { notas = [], ...sinNotas } = c;
  const visible = conNotas ? { ...sinNotas, notas } : sinNotas;
  const dibujar = (parte: ContenidoDiagrama, titulo: string): Dibujo => {
    const dibujo = dibujarSvg(parte, c);
    // En el PDF no hay más letras que las que lleva dentro.
    return {
      ...dibujo,
      titulo,
      svg: dibujo.svg.replace(/ font-family="[^"]*"/, ' font-family="Roboto"'),
    };
  };
  const cabe = (x: Dibujo) => encajar(x, papel).escala >= LEGIBLE;
  const entero = dibujar(visible, tr('Diagrama'));
  if (cabe(entero)) return [entero];
  const deGrupo = ({ nombre, tablas }: Grupo): Dibujo[] => {
    const [primera] = tablas;
    const area = primera && areaDe(c.areas ?? [], cajaTabla(primera));
    const parte = (suyas: Tabla[], areas: Area[]) => {
      const ids = new Set(suyas.map((t) => t.id));
      const relaciones = c.relaciones.filter((r) => ids.has(r.origen) && ids.has(r.destino));
      return dibujar({ ...sinNotas, tablas: suyas, relaciones, areas, objetos: [] }, nombre);
    };
    const completo = parte(tablas, area ? [area] : []);
    if (cabe(completo)) return [completo];
    const partir = (suyas: Tabla[]): Dibujo[] => {
      const dibujo = parte(suyas, []);
      if (cabe(dibujo) || suyas.length < 2) return [dibujo];
      return porLaMitad(suyas).flatMap(partir);
    };
    const partes = partir(tablas);
    return partes.map((x, i) => ({
      ...x,
      titulo:
        partes.length > 1
          ? tr('{nombre} ({n} de {total})', { nombre, n: i + 1, total: partes.length })
          : nombre,
    }));
  };
  return [entero, ...gruposDe(c).flatMap(deGrupo)];
}

export function crearPdf(
  datos: DatosPdf,
  señal: AbortSignal,
): Promise<{ pdf: Blob; faltan: string[] }> {
  return new Promise((resolver, rechazar) => {
    const trabajador = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
    const terminar = (hacer: () => void) => {
      trabajador.terminate();
      señal.removeEventListener('abort', cancelar);
      hacer();
    };
    const cancelar = () => terminar(() => rechazar(señal.reason));
    señal.addEventListener('abort', cancelar);
    trabajador.addEventListener('error', (e) => {
      e.preventDefault();
      terminar(() => rechazar(new Error(e.message ?? '')));
    });
    trabajador.addEventListener('message', ({ data }: MessageEvent<RespuestaPdf>) => {
      terminar(() => ('error' in data ? rechazar(new Error(data.error)) : resolver(data)));
    });
    trabajador.postMessage({ datos, idioma: idiomaActual() } satisfies EncargoPdf);
  });
}
