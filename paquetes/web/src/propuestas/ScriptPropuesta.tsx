import { type FotoBase, type Propuesta, scriptPropuesta, tr } from '@esquemia/nucleo';
import { Copy, Download } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { archivoDe, copiar } from '../editor/copiar.ts';
import { descargar } from '../editor/descargar.ts';
import { resaltar } from '../editor/resaltar.tsx';
import { tituloPropuesta } from './estado.tsx';

/** Lo que habría que ejecutar en la base real para que quede como la propuesta. */
export function ScriptPropuesta({ propuesta: p }: { propuesta: Propuesta }) {
  const { id, motor } = p.diagrama;
  const [foto, setFoto] = useState<FotoBase | null>();
  useEffect(() => {
    pedir<{ foto: FotoBase | null }>('GET', `/diagramas/${id}/foto`).then(
      (r) => setFoto(r.foto),
      // Sin la base leída el script también sirve.
      () => setFoto(null),
    );
  }, [id]);
  const aprobada = p.estado === 'aprobada';
  const { script, advertencias } = useMemo(
    () =>
      foto === undefined
        ? { script: '', advertencias: [] }
        : scriptPropuesta(p.diagrama, foto, p.antes, p.despues, aprobada),
    [p.diagrama, foto, p.antes, p.despues, aprobada],
  );
  const pintado = useMemo(() => resaltar(script, motor), [script, motor]);
  const [resultado, setResultado] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const { extension, tipo } = archivoDe(motor);
  if (foto === undefined) return null;
  if (!script) return <p className="nota">{tr('Esta propuesta no cambia nada en la base.')}</p>;
  return (
    <>
      <p className="nota">
        {aprobada
          ? tr('Esquemia no lo ejecuta: revísalo y ejecútalo tú en la base real.')
          : tr('Es para revisarlo. No lo ejecutes hasta que la propuesta se apruebe.')}
      </p>
      <div className="acciones">
        <button
          type="button"
          className="boton"
          onClick={async () => {
            try {
              await copiar(script, codigo.current);
              setResultado(tr('Copiado'));
            } catch {
              setResultado(tr('No se pudo copiar. Selecciona el texto y cópialo.'));
            }
            setTimeout(() => setResultado(''), 4000);
          }}
        >
          <Copy />
          {tr('Copiar')}
        </button>
        <button
          type="button"
          className="boton"
          onClick={() =>
            descargar(new Blob([script], { type: tipo }), tituloPropuesta(p), extension)
          }
        >
          <Download />
          {tr('Descargar .{extension}', { extension })}
        </button>
        <span role="status" className="exito">
          {resultado}
        </span>
      </div>
      {advertencias.length > 0 && (
        <details open={advertencias.length < 3}>
          <summary>
            {advertencias.length === 1
              ? tr('Una cosa que revisar antes de ejecutarlo')
              : tr('{n} cosas que revisar antes de ejecutarlo', { n: advertencias.length })}
          </summary>
          <ul className="advertencias">
            {advertencias.map((a) => (
              <li key={a.mensaje}>
                {a.mensaje}
                {a.consulta && <code>{a.consulta}</code>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado. */}
      <pre tabIndex={0}>
        <code ref={codigo}>{pintado}</code>
      </pre>
    </>
  );
}
