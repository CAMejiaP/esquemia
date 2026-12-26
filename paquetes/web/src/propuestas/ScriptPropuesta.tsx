import {
  type FotoBase,
  fotoDePropuesta,
  type Propuesta,
  revisar,
  scriptPropuesta,
  tr,
} from '@esquemia/nucleo';
import { Copy, Download, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { archivoDe, copiar } from '../editor/copiar.ts';
import { descargar } from '../editor/descargar.ts';
import { resaltar } from '../editor/resaltar.tsx';
import { BotonEnsayar, Ensayo, LineaMala, salioBien } from '../probar/Ensayo.tsx';
import { useEnsayo } from '../probar/useEnsayo.ts';
import { tituloPropuesta } from './estado.tsx';

/** Lo que habría que ejecutar en la base real para que quede como la propuesta. */
export function ScriptPropuesta({
  propuesta: p,
  alEnsayar,
}: {
  propuesta: Propuesta;
  /** Quedó anotado quién lo ensayó. */
  alEnsayar: () => Promise<void>;
}) {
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
  const marca = useRef<HTMLSpanElement>(null);
  const { estado, ensayar, detener } = useEnsayo(id, motor);
  const de = `${p.revision} ${p.revisionDestino}`;
  const vigente = estado.tipo === 'listo' && estado.script === script && estado.de === de;
  const ensayado = vigente ? estado.resultado : null;
  // Mientras no se aprueba, el script empieza con una línea que lo dice.
  const lineasAntes = aprobada ? 0 : 1;
  const mala = ensayado?.fallo?.paso === 'cambiar' ? (ensayado.fallo.linea ?? 0) : 0;
  const errores = useMemo(
    () => revisar(motor, p.despues).some((x) => x.nivel === 'error'),
    [motor, p.despues],
  );
  const alTocar = async () => {
    if (foto === undefined) return;
    const { revision, revisionDestino } = p;
    const r = await ensayar(fotoDePropuesta(p.diagrama, foto, p.antes), p.despues, script, de);
    if (!r) return;
    await pedir('POST', `/propuestas/${p.id}/ensayo`, {
      revision,
      revisionDestino,
      foto: foto?.fecha ?? null,
      bien: salioBien(r),
    }).catch(() => {
      // Si algo cambió mientras tanto, no se anota: al volver a pedirla se ve lo nuevo.
    });
    await alEnsayar();
  };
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
      {p.rol !== 'lector' && !aprobada && estado.tipo === 'quieto' && (
        <p className="nota">
          {tr('Pruébalo en una base que se borra al terminar, antes de aprobarlo.')}
        </p>
      )}
      <div className="acciones">
        {p.rol !== 'lector' && (
          <BotonEnsayar estado={estado} bloqueado={errores} ensayar={alTocar} detener={detener} />
        )}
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
      <Ensayo
        motor={motor}
        estado={estado}
        vigente={!!ensayado}
        antes={lineasAntes}
        irA={() => marca.current?.scrollIntoView({ block: 'center' })}
      />
      {ensayado && salioBien(ensayado) && ensayado.deshacer && (
        <div className="acciones">
          <button
            type="button"
            className="boton"
            onClick={() =>
              descargar(
                new Blob([ensayado.deshacer], { type: tipo }),
                `${tituloPropuesta(p)} ${tr('deshacer cambios')}`,
                extension,
              )
            }
          >
            <Undo2 />
            {tr('Descargar el que los deshace')}
          </button>
        </div>
      )}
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
        {mala > 0 && <LineaMala ref={marca} linea={mala + lineasAntes} />}
        <code ref={codigo}>{pintado}</code>
      </pre>
    </>
  );
}
