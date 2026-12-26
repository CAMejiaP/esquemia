import { type Consejo, type Frase, type Problema, type Revision, tr } from '@esquemia/nucleo';
import { useReactFlow, useViewport } from '@xyflow/react';
import {
  CircleAlert,
  CircleCheck,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Database,
  Eye,
  Lightbulb,
  Minus,
  Plus,
  TriangleAlert,
} from 'lucide-react';
import { lazy, type ReactNode, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { EN_DEMO } from '../api.ts';
import { avisoLargo } from '../componentes/avisoBase.ts';
import { ENTERO } from './Lienzo.tsx';
import type { EstadoGuardado } from './useEnVivo.ts';
import type { EnRevision } from './useRevision.ts';

interface Props {
  estado: EstadoGuardado;
  /** Por qué no se puede cambiar nada, si es así. */
  soloVer: 'lector' | 'original' | null;
  enCopia: boolean;
  problemas: Problema[];
  /** Los que no se callaron. */
  consejos: Consejo[];
  verAvisos: () => void;
  enRevision: EnRevision;
  /** No está para quien no puede leer la base. */
  verBase: (() => void) | undefined;
  conZoom: boolean;
  /** Algo que contar de la propuesta. */
  children: ReactNode;
}

const TEXTO_ESTADO: Record<EstadoGuardado['tipo'], Frase> = {
  guardado: EN_DEMO ? 'Guardado en este navegador' : 'Guardado',
  guardando: 'Guardando…',
  error: 'Sin guardar',
};
/** Solo existe en línea, donde las copias las hace cada quien. */
const DialogoCopia = lazy(() =>
  import('../demo/DialogoCopia.tsx').then((m) => ({ default: m.DialogoCopia })),
);
const ICONO_ESTADO = { guardado: CloudCheck, guardando: CloudUpload, error: CloudOff };

/** Al pie, y siempre en el mismo sitio: cómo va la base, los avisos, lo guardado y el zoom. */
export function LineaEstado(props: Props) {
  const { estado, soloVer, enCopia, problemas, consejos, enRevision, verBase } = props;
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const avisos = problemas.length - errores + consejos.length;
  const { aviso, revision } = enRevision;
  const Icono = ICONO_ESTADO[estado.tipo];
  const [copia, setCopia] = useState(false);
  const base = (
    <>
      <Database />
      <span>{estadoDeBase(revision)}</span>
    </>
  );
  return (
    <footer className="linea-estado">
      {verBase ? (
        <button
          type="button"
          data-nivel={aviso ? 'aviso' : undefined}
          title={aviso ? avisoLargo(aviso) : tr('Leer una base que ya existe y compararla')}
          onClick={verBase}
        >
          {base}
        </button>
      ) : (
        aviso && (
          <span data-nivel="aviso">
            <Database />
            <span>{avisoLargo(aviso)}</span>
          </span>
        )
      )}
      <button
        type="button"
        data-nivel={errores ? 'error' : avisos ? 'aviso' : undefined}
        title={tr('Lo que haría fallar el script, y consejos de diseño')}
        onClick={props.verAvisos}
      >
        {errores ? (
          <CircleAlert />
        ) : problemas.length ? (
          <TriangleAlert />
        ) : avisos ? (
          <Lightbulb />
        ) : (
          <CircleCheck />
        )}
        <span>
          {[
            errores && (errores === 1 ? tr('1 error') : tr('{n} errores', { n: errores })),
            avisos && (avisos === 1 ? tr('1 aviso') : tr('{n} avisos', { n: avisos })),
          ]
            .filter(Boolean)
            .join(', ') || tr('Sin avisos')}
        </span>
      </button>
      {props.children}
      <div className="al-final">
        {soloVer ? (
          <span
            title={
              soloVer === 'lector' ? tr('Quien es dueño del proyecto te dejó verlo') : undefined
            }
          >
            <Eye />
            <span>{soloVer === 'lector' ? tr('Solo lectura') : tr('Viendo el original')}</span>
          </span>
        ) : EN_DEMO && estado.tipo !== 'error' ? (
          <button type="button" title={tr('Guardar copia')} onClick={() => setCopia(true)}>
            <Icono />
            <span aria-live="polite">{tr(TEXTO_ESTADO[estado.tipo])}</span>
          </button>
        ) : (
          <span role="status" data-nivel={estado.tipo === 'error' ? 'error' : undefined}>
            <Icono />
            <span>
              {enCopia && estado.tipo === 'guardado'
                ? tr('Guardado en tu copia')
                : tr(TEXTO_ESTADO[estado.tipo])}
            </span>
          </span>
        )}
        {props.conZoom && <Zoom />}
      </div>
      {/* Fuera del pie, que les da otro aspecto a los botones. */}
      {copia &&
        createPortal(
          <Suspense>
            <DialogoCopia cerrar={() => setCopia(false)} />
          </Suspense>,
          document.body,
        )}
    </footer>
  );
}

function estadoDeBase(r: Revision | null): string {
  if (!r?.conexion && !r?.diaria) return tr('Base real');
  const base = r.conexion?.nombre ?? tr('Base real');
  const n = r.enBase + r.pendientes;
  if (r.fallo) return tr('{base}: no se pudo revisar', { base });
  if (!r.fecha) return base;
  if (!n) return tr('{base}: sin diferencias', { base });
  return n === 1
    ? tr('{base}: 1 diferencia', { base })
    : tr('{base}: {n} diferencias', { base, n });
}

export function Zoom() {
  const { zoom } = useViewport();
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <fieldset className="zoom">
      <legend className="oculto">{tr('Zoom')}</legend>
      <button
        type="button"
        aria-label={tr('Alejar')}
        title={tr('Alejar')}
        onClick={() => zoomOut()}
      >
        <Minus />
      </button>
      <button
        type="button"
        aria-label={tr('Ver todo')}
        title={tr('Ver todo')}
        onClick={() => fitView(ENTERO)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        aria-label={tr('Acercar')}
        title={tr('Acercar')}
        onClick={() => zoomIn()}
      >
        <Plus />
      </button>
    </fieldset>
  );
}
