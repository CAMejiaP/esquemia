/** Dónde quedan los archivos de un motor que no se empaquetan con lo demás. Ver motores.ts. */
export const carpetaDe = (motor: keyof typeof MOTORES) =>
  new URL(`${import.meta.env.BASE_URL}${MOTORES[motor] ?? ''}`, document.baseURI).href;
