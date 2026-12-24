export function descargar(contenido: Blob, nombre: string, extension: string) {
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(contenido);
  const limpio = nombre.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '');
  enlace.download = `${limpio || 'esquema'}.${extension}`;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);
}
