import type { Motor } from '@esquemia/nucleo';

/** Cómo se guarda el script de cada motor. */
export const archivoDe = (motor: Motor) =>
  motor === 'mongodb'
    ? { extension: 'js', tipo: 'text/javascript' }
    : { extension: 'sql', tipo: 'application/sql' };

/** Copia también sin HTTPS, donde el navegador no ofrece el portapapeles. */
export async function copiar(texto: string, elemento: HTMLElement | null) {
  if (navigator.clipboard) return navigator.clipboard.writeText(texto);
  if (!elemento) return;
  getSelection()?.selectAllChildren(elemento);
  if (!document.execCommand('copy')) throw new Error('El navegador no dejó copiar.');
  getSelection()?.removeAllRanges();
}
