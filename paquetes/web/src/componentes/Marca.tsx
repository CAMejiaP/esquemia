/** El gatito en su caja, que es una tabla. Junto al nombre es decorativa. */
export const Marca = ({ lado = 26 }: { lado?: number }) => (
  <img src={`${import.meta.env.BASE_URL}icono.svg`} alt="" width={lado} height={lado} />
);
