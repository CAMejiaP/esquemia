import {
  type Diagrama,
  type Diferencia,
  type EnPropuesta,
  mismaEstructura,
  type Original,
  type ResumenPropuesta,
  type ResumenVersion,
  tr,
} from '@esquemia/nucleo';
import { GitCompareArrows } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { haceCuanto } from '../fecha.ts';
import { DetalleCambio, ListaCambios } from '../propuestas/DetalleCambio.tsx';
import { tituloPropuesta } from '../propuestas/estado.tsx';
import { PedirRevision } from '../propuestas/PedirRevision.tsx';
import type { CambiosPropuesta } from '../propuestas/useCambiosPropuesta.ts';
import { claseDe } from './clases.ts';
import { useEditor } from './contexto.ts';
import { tituloDe } from './Historial.tsx';
import { PanelDerecho } from './PanelDerecho.tsx';
import type { useEnVivo } from './useEnVivo.ts';

/** Lo que se espera antes de dar por deshecha una propuesta: se puede estar por rehacer. */
const ESPERA_VACIA = 800;

type EnVivo = ReturnType<typeof useEnVivo>;

interface Props {
  propuesta: EnPropuesta | null | undefined;
  original: Original | null | undefined;
  /** Lo que se cambie en este diagrama necesita aprobación. */
  protegido: boolean;
  cambios: CambiosPropuesta;
  porRevisar: ResumenPropuesta[];
  revision: () => number;
  pendiente: boolean;
  guardar: EnVivo['guardar'];
  recargar: () => Promise<void>;
  alVolver: EnVivo['alVolver'];
  verOriginal: boolean;
  abierto: boolean;
  abrir: () => void;
  cerrar: () => void;
  /** Recién empezada: se explica qué pasó con el primer cambio. */
  estrena: boolean;
  entendido: () => void;
  deshacer: () => void;
  /** No está si no se puede empezar una propuesta a mano. */
  proponer: (() => void) | undefined;
  verHistorial: (version?: number) => void;
}

/** Lo que cambió: lo que falta aplicar, lo que toca revisar y las versiones anteriores. */
export function PanelCambios(props: Props) {
  const { propuesta: p, original, protegido, abierto, cambios: c } = props;
  const { id, avisar, motor, contenido, ir } = useEditor();
  const [dialogo, setDialogo] = useState<'enviar' | 'descartar' | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { guardar, recargar, alVolver, revision, pendiente, verOriginal } = props;
  // En un diagrama protegido empieza sola, y sola se va si se deshace todo.
  const sobra = !!p && !!original?.protegido && c.vacia && p.estado === 'borrador';

  const soltarVacia = async () => {
    if (!original) return;
    alVolver('vacia', original.partida ?? original.contenido);
    try {
      await pedir('POST', `/propuestas/${id}/cerrar`, { vacia: true });
    } catch {
      // Ya tiene algo, o no hay conexión: sigue como estaba.
      alVolver('conservar');
    }
    await recargar();
  };
  const soltar = useRef(soltarVacia);
  soltar.current = soltarVacia;
  useEffect(() => {
    if (!sobra || pendiente || verOriginal) return;
    const espera = setTimeout(() => soltar.current(), ESPERA_VACIA);
    return () => clearTimeout(espera);
  }, [sobra, pendiente, verOriginal]);

  const hacer = async (trabajo: () => Promise<unknown>) => {
    setOcupado(true);
    avisar('');
    try {
      await trabajo();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      await recargar();
      setOcupado(false);
    }
  };

  const aplicar = () =>
    hacer(async () => {
      if (!original || !(await guardar())) return;
      const { propuesta, revision: ultima } = await pedir<Diagrama>('GET', `/diagramas/${id}`);
      const ahora = propuesta?.original;
      // Que alguien moviera una tabla del original no cambia lo que se va a aplicar.
      if (
        !ahora ||
        ultima !== revision() ||
        !mismaEstructura(ahora.contenido, original.contenido)
      ) {
        throw new Error(tr('Algo cambió mientras lo veías. Míralo otra vez.'));
      }
      await pedir('POST', `/propuestas/${id}/aplicar`, {
        revision: ultima,
        revisionDestino: ahora.revision,
      });
    });

  const viva = p && !sobra ? p : undefined;

  /** Lo que se quita ya no está en el diagrama: no hay a dónde ir. */
  const irA = (d: Diferencia) => {
    const suyo = d.id.slice(d.clase.length + 1);
    if (d.clase === 'relacion') {
      if (contenido.relaciones.some((r) => r.id === suyo)) ir({ nodos: [], relacion: suyo });
      return;
    }
    if (d.clase === 'tipo') {
      if (contenido.tipos?.some((t) => t.id === suyo)) {
        ir({ nodos: [], relacion: null, tipo: suyo });
      }
      return;
    }
    const nodo = d.tabla || suyo;
    if ([...contenido.tablas, ...(contenido.objetos ?? [])].some((x) => x.id === nodo)) {
      ir({ nodos: [nodo], relacion: null, ...(d.clase === 'campo' && { campo: suyo }) });
    }
  };

  return (
    <>
      {viva && props.estrena && !c.choca && !verOriginal && !abierto && (
        <section className="editor-pista pista-suelta" aria-label={tr('Tu propuesta')}>
          <p role="alert">
            <strong>{tr('El original no cambió. Esto va en tu propuesta.')}</strong>
            <small>
              {viva.aplica
                ? tr(
                    'Sigue editando aquí. Al terminar la aplicas tú, o pides que otra persona la revise.',
                  )
                : tr(
                    'Sigue editando aquí. Solo tú ves esta copia, hasta que la envíes para aprobación.',
                  )}
            </small>
          </p>
          <div className="pista-acciones">
            <button type="button" className="boton boton-suave" onClick={props.deshacer}>
              {tr('Deshacer')}
            </button>
            <button type="button" className="boton boton-suave" onClick={props.abrir}>
              {tr('Ver cambios')}
            </button>
            <button type="button" className="boton boton-principal" onClick={props.entendido}>
              {tr('Entendido')}
            </button>
          </div>
        </section>
      )}
      {abierto && (
        <PanelDerecho
          titulo={tr('Cambios')}
          cerrar={props.cerrar}
          pie={
            viva ? (
              <Pie
                p={viva}
                id={id}
                vacia={c.vacia}
                choca={c.choca}
                ocupado={ocupado}
                descartar={() => setDialogo('descartar')}
                enviar={async () => {
                  if (await guardar()) setDialogo('enviar');
                }}
                retirar={() => hacer(() => pedir('POST', `/propuestas/${id}/retirar`))}
                aplicar={aplicar}
              />
            ) : (
              props.proponer && (
                <button
                  type="button"
                  className="boton ancho"
                  title={tr('Trabajar en una copia, para que otra persona la revise antes')}
                  onClick={props.proponer}
                >
                  {tr('Proponer un cambio')}
                </button>
              )
            )
          }
        >
          {(viva || protegido) && (
            <section className="panel-seccion" aria-label={tr('Tu propuesta')}>
              <h3>{viva?.estado === 'revision' ? tr('En aprobación') : tr('Sin aplicar')}</h3>
              {viva ? (
                <>
                  <ComoVa id={id} p={viva} choca={c.choca} />
                  {c.cambios.length > 0 && (
                    <ul className="panel-cambios">
                      {c.cambios.map((d) => (
                        <li key={d.id}>
                          <button type="button" onClick={() => irA(d)}>
                            <DetalleCambio d={d} clase={claseDe(motor, d)} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {c.menores && <p className="nota">{c.menores}</p>}
                  {c.vacia && <p className="nota">{tr('Todavía no cambia nada.')}</p>}
                  {!original?.protegido && (
                    <Link to={`/diagramas/${viva.diagrama}`}>{tr('Volver al diagrama')}</Link>
                  )}
                </>
              ) : (
                <p className="nota">
                  {tr('Nada. Lo que cambies espera aquí, y el original sigue igual.')}
                </p>
              )}
            </section>
          )}
          {props.porRevisar.length > 0 && (
            <section className="panel-seccion">
              <h3>{tr('Por revisar')}</h3>
              <ul className="panel-lista">
                {props.porRevisar.map((x) => (
                  <li key={x.id}>
                    <Link to={`/propuestas/${x.id}`}>
                      <strong>{tituloPropuesta(x)}</strong>
                      <small>
                        {[x.autor?.nombre, haceCuanto(x.fechaModificacion)]
                          .filter(Boolean)
                          .join(', ')}
                      </small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Versiones id={id} guardar={guardar} ver={props.verHistorial} />
        </PanelDerecho>
      )}
      {viva && dialogo === 'enviar' && (
        <PedirRevision
          id={id}
          titulo={viva.aplica ? tr('Pedir revisión') : tr('Enviar a aprobación')}
          cerrar={() => setDialogo(null)}
          alEnviar={async () => {
            setDialogo(null);
            await recargar();
          }}
        />
      )}
      {viva && dialogo === 'descartar' && (
        <Dialogo titulo={tr('¿Descartar tus cambios?')} cerrar={() => setDialogo(null)}>
          <p>{tr('Se pierden estos cambios. El original sigue igual.')}</p>
          {c.cambios.length > 0 && <ListaCambios cambios={c.cambios} motor={motor} />}
          {c.menores && <p className="nota">{c.menores}</p>}
          <Formulario
            boton={tr('Descartar')}
            peligro
            cancelar={() => setDialogo(null)}
            enviar={async () => {
              alVolver('soltar');
              try {
                await pedir('POST', `/propuestas/${id}/cerrar`);
              } catch (e) {
                alVolver('conservar');
                throw e;
              }
              setDialogo(null);
              await recargar();
            }}
          />
        </Dialogo>
      )}
    </>
  );
}

/** En qué va tu propuesta, en una frase. */
function ComoVa({ id, p, choca }: { id: number; p: EnPropuesta; choca: boolean }): ReactNode {
  if (choca) {
    return (
      <p className="atento">
        {tr('Choca con lo que cambió en el original.')}{' '}
        <Link to={`/propuestas/${id}`}>{tr('Resolverlo')}</Link>
      </p>
    );
  }
  if (p.corregir) {
    return (
      <p className="atento">
        <Link to={`/propuestas/${id}?ver=comentarios`}>
          {tr('{nombre} pidió: {texto}', {
            nombre: p.corregir.nombre || tr('Alguien'),
            texto: p.corregir.texto,
          })}
        </Link>
      </p>
    );
  }
  return (
    <p className="nota">
      {p.estado !== 'revision'
        ? tr('Solo tú la ves')
        : p.revisores.length === 1
          ? tr('La puede aprobar {nombres}', { nombres: p.revisores[0] })
          : p.revisores.length
            ? tr('La pueden aprobar {nombres}', { nombres: p.revisores.join(', ') })
            : tr('La apruebas tú')}
    </p>
  );
}

/** Lo mismo al pie, solo cuando hay algo que esperar o que resolver. */
export function ComoVaEnLinea({
  propuesta: p,
  choca,
  ver,
}: {
  propuesta: EnPropuesta;
  choca: boolean;
  ver: () => void;
}) {
  const texto = choca
    ? tr('Tu propuesta choca con el original')
    : p.corregir
      ? tr('Hay que corregir tu propuesta')
      : p.estado === 'revision'
        ? tr('Tu propuesta está en aprobación')
        : '';
  return (
    texto && (
      <button
        type="button"
        className="linea-propuesta"
        data-nivel={choca || p.corregir ? 'aviso' : undefined}
        onClick={ver}
      >
        <GitCompareArrows />
        <span>{texto}</span>
      </button>
    )
  );
}

interface PropsPie {
  p: EnPropuesta;
  id: number;
  vacia: boolean;
  choca: boolean;
  ocupado: boolean;
  descartar: () => void;
  enviar: () => void;
  retirar: () => void;
  aplicar: () => void;
}

const Pie = ({ p, id, vacia, choca, ocupado, ...hacer }: PropsPie) => (
  <>
    {p.aplica && (
      <button
        type="button"
        className="boton boton-principal ancho"
        disabled={ocupado || vacia || choca}
        onClick={hacer.aplicar}
      >
        {tr('Aplicar al diagrama')}
      </button>
    )}
    {p.estado === 'revision' ? (
      <>
        <button type="button" className="boton" disabled={ocupado} onClick={hacer.retirar}>
          {tr('Retirar')}
        </button>
        <Link className="boton" to={`/propuestas/${id}`}>
          {tr('Ver la propuesta')}
        </Link>
      </>
    ) : (
      <>
        <button type="button" className="boton" disabled={ocupado} onClick={hacer.descartar}>
          {tr('Descartar')}
        </button>
        <button
          type="button"
          className={p.aplica ? 'boton' : 'boton boton-principal'}
          disabled={ocupado || vacia}
          onClick={hacer.enviar}
        >
          {p.aplica
            ? tr('Pedir revisión')
            : p.estado === 'cambios'
              ? tr('Volver a enviar')
              : tr('Enviar a aprobación')}
        </button>
      </>
    )}
  </>
);

/** Las que caben. Las demás están en el historial entero. */
const ULTIMAS = 5;

function Versiones({
  id,
  guardar,
  ver,
}: Pick<Props, 'guardar'> & { id: number; ver: Props['verHistorial'] }) {
  const [versiones, setVersiones] = useState<ResumenVersion[]>([]);
  const alAbrir = useRef(guardar);
  useEffect(() => {
    let vigente = true;
    alAbrir
      .current()
      .then(() => pedir<ResumenVersion[]>('GET', `/diagramas/${id}/versiones`))
      .then(
        (todas) => vigente && setVersiones(todas),
        () => {},
      );
    return () => {
      vigente = false;
    };
  }, [id]);
  if (!versiones.length) return null;
  return (
    <section className="panel-seccion">
      <h3>{tr('Historial')}</h3>
      <ul className="panel-lista">
        {versiones.slice(0, ULTIMAS).map((v, i) => (
          <li key={v.id}>
            <button type="button" onClick={() => ver(v.id)}>
              <strong>{tituloDe(v)}</strong>
              <small>{i === 0 ? tr('Actual') : haceCuanto(v.fecha)}</small>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="enlace" onClick={() => ver()}>
        {tr('Ver todas las versiones')}
      </button>
    </section>
  );
}
