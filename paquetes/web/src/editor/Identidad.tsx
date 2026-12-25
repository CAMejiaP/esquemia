import { borrarNodos, cambiarTabla, type Tabla, terminarNombreTabla, tr } from '@esquemia/nucleo';
import { Trash2 } from 'lucide-react';
import { palabras, useEditor } from './contexto.ts';
import { Colores, Texto } from './controles.tsx';

/** Nombre, color y borrado de una tabla o colección. */
export function Identidad({ tabla: t, alEntrar }: { tabla: Tabla; alEntrar: () => void }) {
  const { motor, nueva, aplicar } = useEditor();
  const { una, Una } = palabras(motor);
  return (
    <>
      <div className="identidad">
        <Texto
          etiqueta={Una}
          compacto
          alEntrar={alEntrar}
          valor={t.nombre}
          clave={`${t.id}:nombre`}
          enfocar={nueva === t.id}
          cambio={(nombre) => (c) => cambiarTabla(c, t.id, { nombre }, { escribiendo: true })}
          alTerminar={(antes) => (c) => terminarNombreTabla(c, t.id, antes)}
        />
        <button
          type="button"
          className="boton-icono boton-borrar"
          aria-label={tr('Borrar {una}', { una })}
          title={tr('Borrar {una} (Supr)', { una })}
          onClick={() => aplicar((c) => borrarNodos(c, [t.id]))}
        >
          <Trash2 />
        </button>
      </div>
      <Colores
        nombre={t.id}
        valor={t.color}
        cambio={(color) => (c) => cambiarTabla(c, t.id, { color })}
      />
    </>
  );
}
