import {
  borrarObjeto,
  cambiarObjeto,
  enMedio,
  nombreClase,
  type Objeto,
  renombrarObjeto,
  tr,
} from '@esquemia/nucleo';
import { useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import { DatosObjeto } from './DatosObjeto.tsx';
import { PanelDerecho } from './PanelDerecho.tsx';

/** Lo que un objeto declara, sin tener que buscarlo en su código. */
export function PanelDetalles({ objeto: o, cerrar }: { objeto: Objeto; cerrar: () => void }) {
  const { motor, soloVer, aplicar } = useEditor();
  const una = enMedio(nombreClase(o.clase));
  return (
    <PanelDerecho
      titulo={tr('Detalles')}
      cerrar={cerrar}
      pie={
        !soloVer && (
          <button
            type="button"
            className="boton ancho texto-peligro"
            onClick={() => aplicar((c) => borrarObjeto(c, o.id))}
          >
            {tr('Borrar {una}', { una })}
          </button>
        )
      }
    >
      <section className="panel-seccion">
        <Texto
          etiqueta={tr('Nombre')}
          valor={o.nombre}
          clave={`${o.id}:nombre`}
          cambio={(nombre) => (c) => renombrarObjeto(motor, c, o.id, nombre)}
        />
        <Texto
          etiqueta={tr('Para qué sirve')}
          marcador={tr('Va en la documentación')}
          varias
          valor={o.descripcion ?? ''}
          clave={`${o.id}:descripcion`}
          maximo={2000}
          cambio={(descripcion) => (c) => cambiarObjeto(c, o.id, (x) => ({ ...x, descripcion }))}
        />
      </section>
      <section
        className="panel-seccion datos-objeto"
        aria-label={tr('Datos de {nombre}', { nombre: o.nombre || nombreClase(o.clase) })}
      >
        <DatosObjeto key={o.id} objeto={o} />
      </section>
    </PanelDerecho>
  );
}
