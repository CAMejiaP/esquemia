import type { ContenidoDiagrama, ResumenVersion } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import { ReactFlowProvider } from '@xyflow/react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { haceCuanto, momento } from '../fecha.ts';
import {
  ContextoEditor,
  NADA,
  palabras,
  type Editor as TipoEditor,
  useEditor,
} from './contexto.ts';
import { Gente } from './gente.ts';
import { Lienzo } from './Lienzo.tsx';

interface Props {
  id: number;
  guardar: () => Promise<boolean>;
  volverA: (contenido: ContenidoDiagrama, cual: string) => void;
  cerrar: () => void;
}

const tituloDe = (v: ResumenVersion) => v.nombre || momento(v.fecha);

/** Las versiones guardadas del diagrama, para verlas y volver a una. */
export function Historial({ id, guardar, volverA, cerrar }: Props) {
  const { motor, soloVer } = useEditor();
  const [versiones, setVersiones] = useState<ResumenVersion[]>();
  const [elegida, setElegida] = useState<number>();
  const [vista, setVista] = useState<{ id: number; contenido: ContenidoDiagrama }>();
  const [error, setError] = useState('');
  const ruta = `/diagramas/${id}/versiones`;

  const cargar = useCallback(async () => {
    try {
      setVersiones(await pedir<ResumenVersion[]>('GET', ruta));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [ruta]);

  // Primero se guarda lo pendiente, para que la primera versión sea lo que hay en pantalla.
  const alAbrir = useRef(guardar);
  useEffect(() => {
    alAbrir.current().then((listo) => {
      if (listo) cargar();
      else
        setError(tr('Hay cambios sin guardar. Cierra esto y resuelve primero el aviso de arriba.'));
    });
  }, [cargar]);

  const version = versiones?.find((v) => v.id === elegida) ?? versiones?.[0];
  const idVersion = version?.id;
  useEffect(() => {
    if (idVersion === undefined) return;
    let vigente = true;
    setError('');
    pedir<ContenidoDiagrama>('GET', `${ruta}/${idVersion}`).then(
      (contenido) => vigente && setVista({ id: idVersion, contenido }),
      (e: Error) => vigente && setError(e.message),
    );
    return () => {
      vigente = false;
    };
  }, [ruta, idVersion]);

  const nombrar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const nombre = new FormData(evento.currentTarget).get('nombre');
    setError('');
    try {
      await pedir('PUT', `${ruta}/${idVersion}`, { nombre });
      await cargar();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const contenido = vista && vista.id === idVersion ? vista.contenido : undefined;
  const esActual = version === versiones?.[0];
  const { una, varias } = palabras(motor);

  return (
    <Dialogo titulo={tr('Historial de versiones')} cerrar={cerrar} ancho="maximo">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {versiones && !version && (
        <p className="nota">
          {tr('Crea una {una} y aquí irán quedando las versiones del diagrama.', { una })}
        </p>
      )}
      {versiones && version && (
        <div className="historial">
          <ul className="versiones" aria-label={tr('Versiones')}>
            {versiones.map((v, i) => (
              <li key={v.id}>
                <button
                  type="button"
                  aria-current={v === version || undefined}
                  onClick={() => setElegida(v.id)}
                >
                  <strong>{tituloDe(v)}</strong>
                  <small>
                    {[
                      i === 0 ? tr('Actual') : v.nombre ? momento(v.fecha) : haceCuanto(v.fecha),
                      `${v.tablas} ${v.tablas === 1 ? una : varias}`,
                    ].join(' · ')}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          <section
            className="version-vista"
            aria-label={tr('Versión {tituloDe}', { tituloDe: tituloDe(version) })}
          >
            {contenido && <Vista key={version.id} contenido={contenido} />}
          </section>
          {!soloVer && (
            <div className="version-acciones">
              <form className="version-nombre" key={version.id} onSubmit={nombrar}>
                <label className="campo">
                  <strong>{tr('Nombre')}</strong>
                  <input
                    type="text"
                    name="nombre"
                    defaultValue={version.nombre}
                    maxLength={120}
                    placeholder={tr('Con nombre no se borra')}
                  />
                </label>
                <button type="submit" className="boton">
                  {tr('Guardar nombre')}
                </button>
              </form>
              {!esActual && (
                <button
                  type="button"
                  className="boton boton-principal"
                  disabled={!contenido}
                  onClick={() => contenido && volverA(contenido, tituloDe(version))}
                >
                  {tr('Volver a esta versión')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Dialogo>
  );
}

const nada = () => {};
const SIN_GENTE = new Gente();

/** El mismo lienzo del editor, sin poder cambiar nada. */
function Vista({ contenido }: { contenido: ContenidoDiagrama }) {
  const { motor } = useEditor();
  const editor = useMemo(
    (): TipoEditor => ({
      motor,
      soloVer: true,
      vistaPrevia: true,
      pendiente: false,
      gente: SIN_GENTE,
      contenido,
      aplicar: nada,
      terminarFusion: nada,
      seleccion: NADA,
      seleccionar: nada,
      nueva: null,
      crearTablaEn: nada,
      ir: nada,
      editar: nada,
      conPanel: false,
      crearArea: nada,
      crearTablaEnArea: nada,
      relacionar: nada,
      embeber: nada,
      avisar: nada,
    }),
    [motor, contenido],
  );
  if (!contenido.tablas.length && !contenido.areas?.length && !contenido.notas?.length) {
    return <p className="nota">{tr('Esta versión está vacía.')}</p>;
  }
  return (
    <ContextoEditor value={editor}>
      <ReactFlowProvider>
        <Lienzo />
      </ReactFlowProvider>
    </ContextoEditor>
  );
}
