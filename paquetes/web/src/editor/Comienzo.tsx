import { crearMiniatura, PLANTILLAS } from '@esquemia/nucleo';
import { FileInput, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { PALABRAS, useEditor } from './contexto.ts';

interface Props {
  crear: () => void;
  /** No está si todavía no se pueden leer scripts de este motor. */
  importar: (() => void) | undefined;
  alUsar: () => void;
}

/** Lo que se ve en un diagrama vacío: cómo empezar, sin tener que adivinarlo. */
export function Comienzo({ crear, importar, alUsar }: Props) {
  const { motor, aplicar } = useEditor();
  const palabra = PALABRAS[motor];
  const ejemplos = useMemo(
    () =>
      PLANTILLAS.filter((p) => p.motor === motor).map((p) => ({
        ...p,
        miniatura: crearMiniatura(p.crear()),
      })),
    [motor],
  );
  return (
    <section className="comienzo" aria-label="Empezar">
      <h2>Empieza tu esquema</h2>
      <p>Haz doble clic en cualquier parte del lienzo para crear una {palabra.una} ahí.</p>
      <div className="comienzo-botones">
        <button type="button" className="boton boton-principal" onClick={crear}>
          <Plus />
          Crear la primera {palabra.una}
        </button>
        {importar && (
          <button type="button" className="boton" onClick={importar}>
            <FileInput />
            Importar un script SQL
          </button>
        )}
      </div>
      <h3>O parte de un ejemplo y cámbialo</h3>
      <div className="comienzo-ejemplos">
        {ejemplos.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.descripcion}
            onClick={() => {
              aplicar(() => p.crear());
              alUsar();
            }}
          >
            <Miniatura datos={p.miniatura} />
            <span>{p.nombre}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
