import { borrarNodos, cambiarTabla, type Tabla } from '@esquemia/nucleo';
import { Trash2 } from 'lucide-react';
import { PALABRAS, useEditor } from './contexto.ts';
import { Colores, Texto } from './controles.tsx';

/** Nombre, color y borrado de una tabla o colección. */
export function Identidad({ tabla: t, alEntrar }: { tabla: Tabla; alEntrar: () => void }) {
  const { motor, nueva, aplicar } = useEditor();
  const { una, Una } = PALABRAS[motor];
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
          cambio={(nombre) => (c) => cambiarTabla(c, t.id, { nombre })}
        />
        <button
          type="button"
          className="boton-icono boton-borrar"
          aria-label={`Borrar ${una}`}
          title={`Borrar ${una} (Supr)`}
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
