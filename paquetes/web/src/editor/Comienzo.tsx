import { crearMiniatura, PLANTILLAS, tr } from '@esquemia/nucleo';
import { Database, FileInput, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { palabras, useEditor } from './contexto.ts';

interface Props {
  crear: () => void;
  /** No está si todavía no se pueden leer scripts de este motor. */
  importar: (() => void) | undefined;
  /** No está en la demo, que no se puede conectar a nada. */
  leer: (() => void) | undefined;
  alUsar: () => void;
}

/** Lo que se ve en un diagrama vacío: cómo empezar, sin tener que adivinarlo. */
export function Comienzo({ crear, importar, leer, alUsar }: Props) {
  const { motor, aplicar } = useEditor();
  const palabra = palabras(motor);
  const ejemplos = useMemo(
    () =>
      PLANTILLAS.filter((p) => p.motor === motor).map((p) => ({
        ...p,
        miniatura: crearMiniatura(p.crear()),
      })),
    [motor],
  );
  return (
    <section className="comienzo" aria-label={tr('Empezar')}>
      <h2>{tr('Empieza tu esquema')}</h2>
      <p>
        {tr('Haz doble clic en cualquier parte del lienzo para crear una {una} ahí.', {
          una: palabra.una,
        })}
      </p>
      <div className="comienzo-botones">
        <button type="button" className="boton boton-principal" onClick={crear}>
          <Plus />
          {tr('Crear la primera {una}', { una: palabra.una })}
        </button>
        {importar && (
          <button type="button" className="boton" onClick={importar}>
            <FileInput />
            {tr('Importar un script SQL')}
          </button>
        )}
        {leer && (
          <button type="button" className="boton" onClick={leer}>
            <Database />
            {tr('Leer una base que ya existe')}
          </button>
        )}
      </div>
      <h3>{tr('O parte de un ejemplo y cámbialo')}</h3>
      <div className="comienzo-ejemplos">
        {ejemplos.map((p) => (
          <button
            key={p.id}
            type="button"
            title={tr(p.descripcion)}
            onClick={() => {
              aplicar(() => p.crear());
              alUsar();
            }}
          >
            <Miniatura datos={p.miniatura} />
            <span>{tr(p.nombre)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
