/** A dónde iba quien abrió un enlace sin haber iniciado sesión, para llevarlo ahí al entrar. */

/** Solo páginas de esta misma Esquemia: nada de fuera, ni otra dirección escrita a mano. */
const RUTA = /^\/(proyectos|diagramas|propuestas)\/\d{1,15}(\?ver=[a-z]{1,20})?$/;
export type Destino = 'proyectos' | 'diagramas' | 'propuestas';
export const destinoDe = (ruta: string | null) =>
  (RUTA.exec(ruta ?? '')?.[1] as Destino | undefined) ?? null;

const CLAVE = 'esquemia-volver';
/** Lo que dura el enlace que confirma un correo. */
const DURA = 24 * 60 * 60 * 1000;

/** El almacenamiento puede no estar. Entonces se llega a los proyectos, como siempre. */
function intentar<T>(hacer: () => T): T | null {
  try {
    return hacer();
  } catch {
    return null;
  }
}

/** Quien sale a propósito no quiere que la siguiente persona siga donde estaba. */
let salio = false;

export function anotarVolver(ruta: string) {
  if (!salio && destinoDe(ruta)) intentar(() => sessionStorage.setItem(CLAVE, ruta));
}

export function volverA(): string | null {
  const ruta = intentar(() => sessionStorage.getItem(CLAVE));
  return destinoDe(ruta) && ruta;
}

export function olvidarVolver() {
  salio = false;
  intentar(() => sessionStorage.removeItem(CLAVE));
  intentar(() => localStorage.removeItem(CLAVE));
}

export function alSalir() {
  olvidarVolver();
  salio = true;
}

/** El enlace del correo se abre en otra pestaña: se deja donde esa también lo vea. */
export function dejarParaElCorreo() {
  const ruta = volverA();
  if (ruta) {
    intentar(() => localStorage.setItem(CLAVE, JSON.stringify({ ruta, hasta: Date.now() + DURA })));
  }
}

/** Solo lo recoge una página a la que se llega desde un correo. */
if (typeof location !== 'undefined' && /^\/(confirmar|restablecer)$/.test(location.pathname)) {
  const dejado = intentar(() => JSON.parse(localStorage.getItem(CLAVE) ?? 'null'));
  if (typeof dejado?.ruta === 'string' && dejado.hasta > Date.now()) anotarVolver(dejado.ruta);
}
