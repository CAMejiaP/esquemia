import type { ReactNode } from 'react';

/** Un ajuste de la cuenta: qué es a un lado, y con qué se cambia al otro. */
export function Seccion(props: { titulo: string; detalle: ReactNode; children: ReactNode }) {
  return (
    <section className="seccion seccion-doble">
      <div>
        <h2>{props.titulo}</h2>
        <p className="tenue">{props.detalle}</p>
      </div>
      <div className="seccion-control">{props.children}</div>
    </section>
  );
}
