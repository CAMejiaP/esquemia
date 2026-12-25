import { type Idioma, usarIdioma } from '@esquemia/nucleo';
import mono from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff?url';
import pdfmake from 'pdfmake/build/pdfmake';
import medium from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url';
import regular from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url';
import { type DatosPdf, definicionPdf, sinLetra } from './definicion.ts';

/** Crea el PDF aparte, para que la página siga respondiendo aunque el diagrama sea enorme. */

export interface EncargoPdf {
  datos: DatosPdf;
  idioma: Idioma;
}
export type RespuestaPdf = { pdf: Blob; faltan: string[] } | { error: string };

const LETRAS = { 'regular.ttf': regular, 'medium.ttf': medium, 'mono.woff': mono };

async function crear({ datos, idioma }: EncargoPdf): Promise<RespuestaPdf> {
  usarIdioma(() => idioma);
  const archivos = await Promise.all(
    Object.entries(LETRAS).map(async ([nombre, ruta]) => {
      const respuesta = await fetch(ruta);
      if (!respuesta.ok) throw new Error(`${respuesta.status}`);
      return [nombre, { data: new Uint8Array(await respuesta.arrayBuffer()) }] as const;
    }),
  );
  pdfmake.addVirtualFileSystem(Object.fromEntries(archivos) as never);
  // El documento no lleva nada de fuera.
  pdfmake.setUrlAccessPolicy(() => false);
  const roboto = { normal: 'regular.ttf', bold: 'medium.ttf' };
  pdfmake.setFonts({
    Roboto: { ...roboto, italics: 'regular.ttf', bolditalics: 'medium.ttf' },
    Mono: { normal: 'mono.woff', bold: 'mono.woff' },
  });
  return { pdf: await pdfmake.createPdf(definicionPdf(datos)).getBlob(), faltan: sinLetra(datos) };
}

addEventListener('message', async ({ data }: MessageEvent<EncargoPdf>) => {
  try {
    postMessage(await crear(data));
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : String(e) } satisfies RespuestaPdf);
  }
});
