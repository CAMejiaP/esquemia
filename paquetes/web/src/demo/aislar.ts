const CLAVE = 'esquemia-aislada';
/** Si tarda más, se abre igual, y MySQL y MariaDB quedan para la próxima visita. */
const ESPERA = 3000;

/**
 * La primera visita prepara lo que MySQL y MariaDB necesitan para correr en la página, y la vuelve a
 * cargar antes de dibujar nada. Ver aislar.js. Con un servidor propio, las cabeceras las pone él.
 */
export async function aislar(): Promise<void> {
  if (globalThis.crossOriginIsolated || !navigator.serviceWorker) return;
  try {
    // Una sola vez por pestaña: si no sirvió, recargar otra vez tampoco servirá.
    if (sessionStorage.getItem(CLAVE)) return;
    const listo = (async () => {
      await navigator.serviceWorker.register(new URL('aislar.js', document.baseURI));
      await navigator.serviceWorker.ready;
      return true;
    })();
    const aTiempo = new Promise<false>((si) => setTimeout(si, ESPERA, false));
    if (!(await Promise.race([listo, aTiempo]))) return;
    sessionStorage.setItem(CLAVE, 'si');
    location.reload();
    // No hay que dibujar lo que ya se va.
    await new Promise(() => {});
  } catch {
    // Sin permiso para guardar nada en este navegador, lo demás funciona igual.
  }
}
