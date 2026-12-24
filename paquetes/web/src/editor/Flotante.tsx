import { type Caja, envolver } from '@esquemia/nucleo';
import { useViewport, useViewportStore } from '@xyflow/react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

interface Props {
  /** Punto del diagrama junto al que se pone. */
  x: number;
  y: number;
  /** Lo que se pone debajo del punto procura no tapar esto. */
  debajoSinTapar?: Caja[];
  className: string;
  etiqueta: string;
  children: ReactNode;
}

const MARGEN = 8;
/** Sitio de la barra de herramientas, abajo en el lienzo. */
const HERRAMIENTAS = 66;

/** Lo que se puede hacer con lo elegido, a su lado y siempre dentro del lienzo. */
export function Flotante({ x, y, debajoSinTapar, className, etiqueta, children }: Props) {
  const vista = useViewport();
  const ancho = useViewportStore((s) => s.width);
  const alto = useViewportStore((s) => s.height);
  const caja = useRef<HTMLElement>(null);
  const [medida, setMedida] = useState({ ancho: 0, alto: 0 });
  useLayoutEffect(() => {
    const e = caja.current;
    if (!e) return;
    const medir = () => setMedida({ ancho: e.offsetWidth, alto: e.offsetHeight });
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(e);
    return () => observador.disconnect();
  }, []);

  const dentro = (valor: number, tope: number) => Math.max(MARGEN, Math.min(valor, tope));
  const enPantalla = (c: Caja): Caja => ({
    x: c.x * vista.zoom + vista.x,
    y: c.y * vista.zoom + vista.y,
    ancho: c.ancho * vista.zoom,
    alto: c.alto * vista.zoom,
  });
  const punto = enPantalla({ x, y, ancho: 0, alto: 0 });
  const poner = (left: number, top: number) => ({
    left: dentro(left, ancho - medida.ancho - MARGEN),
    top: dentro(top, alto - medida.alto - (debajoSinTapar ? HERRAMIENTAS : MARGEN)),
  });
  const centro = punto.x - medida.ancho / 2;

  let sitio = poner(centro, punto.y - medida.alto - 10);
  if (debajoSinTapar) {
    const cajas = debajoSinTapar.map(enPantalla);
    const todo = envolver(cajas);
    const tapado = ({ left, top }: typeof sitio) =>
      cajas.reduce((suma, c) => {
        const x = Math.min(left + medida.ancho, c.x + c.ancho) - Math.max(left, c.x);
        const y = Math.min(top + medida.alto, c.y + c.alto) - Math.max(top, c.y);
        return suma + Math.max(x, 0) * Math.max(y, 0);
      }, 0);
    const mitad = punto.y - medida.alto / 2;
    sitio = [
      poner(centro, punto.y + 18),
      poner(centro, todo.y + todo.alto + 14),
      poner(centro, todo.y - medida.alto - 14),
      poner(todo.x + todo.ancho + 40, mitad),
      poner(todo.x - medida.ancho - 40, mitad),
    ].reduce((mejor, otro) => (tapado(otro) < tapado(mejor) ? otro : mejor));
  }
  return (
    <section
      ref={caja}
      className={`flotante nopan nowheel ${className}`}
      aria-label={etiqueta}
      style={sitio}
    >
      {children}
    </section>
  );
}
