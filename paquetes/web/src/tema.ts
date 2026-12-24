export type Tema = 'sistema' | 'claro' | 'oscuro';

const CLAVE = 'esquemia-tema';

export function leerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE);
    if (guardado === 'claro' || guardado === 'oscuro') return guardado;
  } catch {
    // El navegador puede tener bloqueado el almacenamiento.
  }
  return 'sistema';
}

/** Los colores usan `light-dark()`, así que basta con cambiar `color-scheme`. */
export function aplicarTema(tema: Tema = leerTema()) {
  const esquema = { sistema: '', claro: 'light', oscuro: 'dark' }[tema];
  document.documentElement.style.colorScheme = esquema;
}

export function guardarTema(tema: Tema) {
  aplicarTema(tema);
  try {
    localStorage.setItem(CLAVE, tema);
  } catch {
    // Sin almacenamiento, el tema dura lo que la pestaña.
  }
}
