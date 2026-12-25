/** El gatito en su caja, que es una tabla. Junto al nombre es decorativa. */
export const Marca = ({ lado = 26 }: { lado?: number }) => (
  <img src="/icono.svg" alt="" width={lado} height={lado} />
);
