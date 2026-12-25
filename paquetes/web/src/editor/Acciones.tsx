import {
  ANCHO_TABLA,
  type Area,
  borrarNodos,
  buscarTabla,
  cambiarAdorno,
  type Nota,
  type Objeto,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { Panel } from '@xyflow/react';
import { Pencil, SquareDashed, Table2, Trash2 } from 'lucide-react';
import { palabras, useEditor } from './contexto.ts';
import { Colores, Texto } from './controles.tsx';
import { Flotante } from './Flotante.tsx';
import { TarjetaRelacion } from './TarjetaRelacion.tsx';

/** Barra junto a lo que está elegido en el lienzo. */
export function Acciones() {
  const { contenido, seleccion, conPanel, soloVer } = useEditor();
  const relacion = contenido.relaciones.find((r) => r.id === seleccion.relacion);
  if (relacion) return <TarjetaRelacion key={relacion.id} relacion={relacion} />;
  const [id, ...mas] = seleccion.nodos;
  if (!id || soloVer) return null;
  if (mas.length) return <BarraVarios ids={seleccion.nodos} />;
  const tabla = buscarTabla(contenido, id);
  // Con el panel a la vista, la tabla ya está abierta ahí.
  if (tabla) return conPanel ? null : <BarraTabla tabla={tabla} />;
  const vista = contenido.objetos?.find((o) => o.id === id);
  if (vista) return <BarraVista vista={vista} />;
  const area = contenido.areas?.find((a) => a.id === id);
  if (area) return <BarraArea key={id} area={area} />;
  const nota = contenido.notas?.find((n) => n.id === id);
  return nota ? <BarraNota nota={nota} /> : null;
}

function Borrar({ ids, etiqueta }: { ids: string[]; etiqueta: string }) {
  const { aplicar } = useEditor();
  return (
    <button
      type="button"
      className="boton-icono boton-borrar"
      aria-label={etiqueta}
      title={tr('{etiqueta} (Supr)', { etiqueta })}
      onClick={() => aplicar((c) => borrarNodos(c, ids))}
    >
      <Trash2 />
    </button>
  );
}

function BarraTabla({ tabla }: { tabla: Tabla }) {
  const { motor, editar } = useEditor();
  const { una, Una } = palabras(motor);
  return (
    <Flotante x={tabla.x + ANCHO_TABLA / 2} y={tabla.y} className="barra" etiqueta={Una}>
      <button type="button" className="boton boton-suave" onClick={() => editar(tabla.id)}>
        <Pencil />
        {tr('Editar')}
      </button>
      <Borrar ids={[tabla.id]} etiqueta={tr('Borrar {una}', { una })} />
    </Flotante>
  );
}

function BarraVista({ vista }: { vista: Objeto }) {
  const { abrirObjeto } = useEditor();
  return (
    <Flotante x={vista.x + ANCHO_TABLA / 2} y={vista.y} className="barra" etiqueta={tr('Vista')}>
      <button type="button" className="boton boton-suave" onClick={() => abrirObjeto(vista.id)}>
        <Pencil />
        {tr('Editar')}
      </button>
      <Borrar ids={[vista.id]} etiqueta={tr('Borrar {una}', { una: tr('Vista').toLowerCase() })} />
    </Flotante>
  );
}

function BarraArea({ area }: { area: Area }) {
  const { motor, nueva, crearTablaEnArea } = useEditor();
  return (
    <Flotante x={area.x + area.ancho / 2} y={area.y} className="barra" etiqueta={tr('Área')}>
      <Texto
        etiqueta={tr('Nombre del área')}
        compacto
        valor={area.nombre}
        clave={`${area.id}:nombre`}
        enfocar={nueva === area.id}
        cambio={(nombre) => (c) => cambiarAdorno(c, area.id, { nombre })}
      />
      <Colores
        nombre={area.id}
        valor={area.color}
        cambio={(color) => (c) => cambiarAdorno(c, area.id, { color })}
      />
      <span className="separador" />
      <button
        type="button"
        className="boton boton-suave"
        title={tr('O haz doble clic dentro del área')}
        onClick={() => crearTablaEnArea(area)}
      >
        <Table2 />
        {tr('Agregar {una}', { una: palabras(motor).una })}
      </button>
      <Borrar ids={[area.id]} etiqueta={tr('Borrar área, sin lo que tiene dentro')} />
    </Flotante>
  );
}

function BarraNota({ nota }: { nota: Nota }) {
  const { editar } = useEditor();
  return (
    <Flotante x={nota.x + nota.ancho / 2} y={nota.y} className="barra" etiqueta={tr('Nota')}>
      <button
        type="button"
        className="boton-icono"
        aria-label={tr('Escribir')}
        title={tr('Escribir (o doble clic en la nota)')}
        onClick={() => editar(nota.id)}
      >
        <Pencil />
      </button>
      <Colores
        nombre={nota.id}
        valor={nota.color}
        cambio={(color) => (c) => cambiarAdorno(c, nota.id, { color })}
      />
      <Borrar ids={[nota.id]} etiqueta={tr('Borrar nota')} />
    </Flotante>
  );
}

function BarraVarios({ ids }: { ids: string[] }) {
  const { crearArea } = useEditor();
  return (
    <Panel position="top-center" className="flotante barra">
      <span>{tr('{n} elegidos', { n: ids.length })}</span>
      <button type="button" className="boton boton-suave" onClick={crearArea}>
        <SquareDashed />
        {tr('Agrupar en un área')}
      </button>
      <Borrar ids={ids} etiqueta={tr('Borrarlos')} />
    </Panel>
  );
}
