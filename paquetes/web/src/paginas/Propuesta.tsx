import {
  type ComentarioPropuesta,
  cajaDe,
  cambiosMenores,
  conMarcas,
  type Diferencia,
  estaAbierta,
  type Frase,
  type Lado,
  type Problema,
  type Propuesta,
  revisar,
  sinDibujo,
  tr,
} from '@esquemia/nucleo';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { MessageSquare, Pencil, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ErrorPeticion, pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Inicial } from '../componentes/Inicial.tsx';
import { Marca } from '../componentes/Marca.tsx';
import { Marco } from '../componentes/Marco.tsx';
import { Menu } from '../componentes/Menu.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { esSinAcceso, SinAcceso } from '../componentes/SinAcceso.tsx';
import { claseDe, contarClases, esCorto } from '../editor/clases.ts';
import { ContextoEditor, NADA, type Seleccion } from '../editor/contexto.ts';
import { EditorObjeto } from '../editor/EditorObjeto.tsx';
import { type EnCodigo, Estructura } from '../editor/Estructura.tsx';
import { editorFijo } from '../editor/editorFijo.ts';
import { Zoom } from '../editor/LineaEstado.tsx';
import { PanelDerecho } from '../editor/PanelDerecho.tsx';
import { Pestanas } from '../editor/Pestanas.tsx';
import '../editor/editor.css';
import { Lienzo } from '../editor/Lienzo.tsx';
import { esperarGuardado } from '../editor/useEnVivo.ts';
import { haceCuanto, momento } from '../fecha.ts';
import { Choques } from '../propuestas/Choques.tsx';
import { conDetalle } from '../propuestas/conDetalle.ts';
import { DetalleCambio, nombreDe } from '../propuestas/DetalleCambio.tsx';
import { Estado, resumirCambios, tambienCambia, tituloPropuesta } from '../propuestas/estado.tsx';
import { ScriptPropuesta } from '../propuestas/ScriptPropuesta.tsx';
import { SelloEnsayo } from '../propuestas/SelloEnsayo.tsx';
import { useDatos } from '../useDatos.ts';

/** Cada cuánto se mira si algo cambió mientras está a la vista. */
const CADA = 30_000;

export default function PaginaPropuesta() {
  const id = Number(useParams().id);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    // Quien viene del editor puede traer un cambio todavía en camino.
    esperarGuardado(id).then(() => setListo(true));
  }, [id]);
  return listo ? <Cargar key={id} id={id} /> : null;
}

function Cargar({ id }: { id: number }) {
  const { datos, error, recargar } = useDatos<Propuesta>(`/propuestas/${id}`);
  const abierta = !!datos && estaAbierta(datos.estado);
  useEffect(() => {
    if (!abierta) return;
    const mirar = () => {
      if (document.visibilityState === 'visible') recargar();
    };
    const reloj = setInterval(mirar, CADA);
    window.addEventListener('focus', mirar);
    return () => {
      clearInterval(reloj);
      window.removeEventListener('focus', mirar);
    };
  }, [abierta, recargar]);
  // Un corte de la red no se lleva lo que se estaba escribiendo.
  const perdido = error instanceof ErrorPeticion && [401, 403, 404].includes(error.estado);
  if (error && esSinAcceso(error)) {
    return (
      <Marco>
        <SinAcceso />
      </Marco>
    );
  }
  if (error && (!datos || perdido)) {
    return (
      <main className="contenido">
        <ErrorCarga error={error} reintentar={recargar} />
        <Link to="/">{tr('Volver a los proyectos')}</Link>
      </main>
    );
  }
  if (!datos) return null;
  return (
    <ReactFlowProvider>
      <Revision propuesta={datos} recargar={recargar} />
    </ReactFlowProvider>
  );
}

const SIN_LINEA = {};
const SIN_PROBLEMAS: Problema[] = [];

const PESTANAS = ['cambios', 'script', 'comentarios'] as const;
type Pestana = (typeof PESTANAS)[number];

const PASOS: Record<ComentarioPropuesta['clase'], Frase | null> = {
  comenta: null,
  pide: 'pidió la revisión',
  corregir: 'pidió cambios',
  aprueba: 'la aprobó',
  cierra: 'la cerró',
};

function Revision({
  propuesta: p,
  recargar,
}: {
  propuesta: Propuesta;
  recargar: () => Promise<void>;
}) {
  const { motor } = p.diagrama;
  const abierta = estaAbierta(p.estado);
  const navegar = useNavigate();
  const { fitView } = useReactFlow();
  const [parametros] = useSearchParams();
  const [pestana, setPestana] = useState<Pestana>(
    PESTANAS.find((x) => x === parametros.get('ver')) ?? 'cambios',
  );
  const [elegido, setElegido] = useState<string | null>(null);
  const [verOriginal, setVerOriginal] = useState(false);
  const [seleccion, setSeleccion] = useState(NADA);
  const [pestanas, setPestanas] = useState<string[]>([]);
  const [abierto, setAbierto] = useState<{ id: string; linea?: number } | null>(null);
  const [enCodigo, setEnCodigo] = useState<EnCodigo | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const caja = useRef<HTMLTextAreaElement>(null);

  // Al volver a pedirla llega igual: así el lienzo no se dibuja otra vez.
  const { antes, despues } = useMemo(
    () => ({ antes: p.antes, despues: p.despues }),
    [p.revision, p.revisionDestino, p.estado],
  );
  const { contenido, cambios, marcas } = useMemo(() => {
    const r = conMarcas(motor, antes, despues);
    return { ...r, marcas: conDetalle(r.marcas, r.cambios, antes, despues) };
  }, [motor, antes, despues]);
  const menores = useMemo(
    () => tambienCambia(cambiosMenores(motor, antes, despues)),
    [motor, antes, despues],
  );
  const errores = useMemo(
    () => (abierta ? revisar(motor, despues).filter((x) => x.nivel === 'error').length : 0),
    [abierta, motor, despues],
  );
  const cambio = cambios.find((d) => d.id === elegido);

  const visto = verOriginal ? antes : contenido;
  const objetoDe = (id: string | undefined) => visto.objetos?.find((o) => o.id === id);
  const objeto = objetoDe(abierto?.id);
  const buscador = useRef<HTMLInputElement>(null);

  const abrirObjeto = (id: string, linea?: number) => {
    setPestanas((antes) => (antes.includes(id) ? antes : [...antes, id]));
    setAbierto({ id, ...(linea && { linea }) });
  };
  const cerrarObjeto = (id: string) => {
    setPestanas(pestanas.filter((x) => x !== id));
    if (abierto?.id === id) setAbierto(null);
  };
  /** Lo elige y lo lleva a la vista. Un objeto se abre en su pestaña. */
  const ir = (s: Seleccion) => {
    const [solo] = s.nodos;
    if (solo && objetoDe(solo)) return abrirObjeto(solo);
    setAbierto(null);
    setSeleccion(s);
    const relacion = visto.relaciones.find((r) => r.id === s.relacion);
    const ids = relacion
      ? [relacion.origen, relacion.destino]
      : s.nodos.filter((id) => cajaDe(visto, id));
    if (ids.length) {
      fitView({ nodes: ids.map((id) => ({ id })), maxZoom: 1, padding: '15%', duration: 250 });
    }
  };
  const editor = editorFijo(p.id, motor, visto, {
    marcas: verOriginal ? undefined : marcas,
    seleccion,
    seleccionar: setSeleccion,
    ir,
    abrirObjeto,
    conPanel: true,
  });

  const elegir = (d: Diferencia) => {
    if (d.id === elegido) {
      setElegido(null);
      setSeleccion(NADA);
      return;
    }
    setElegido(d.id);
    setVerOriginal(false);
    const id = d.id.slice(d.clase.length + 1);
    if (d.clase === 'relacion') ir({ nodos: [], relacion: id });
    else if (d.clase === 'objeto') abrirObjeto(id);
    else ir({ nodos: [d.tabla || id], relacion: null });
  };

  const hacer = async (paso: string, datos: object, despues?: () => void) => {
    setOcupado(true);
    setAviso('');
    try {
      await pedir('POST', `/propuestas/${p.id}/${paso}`, datos);
      despues?.();
      return true;
    } catch (e) {
      setAviso((e as Error).message);
      return false;
    } finally {
      // Si alguien más hizo algo mientras tanto, también se ve.
      await recargar();
      setOcupado(false);
    }
  };
  const vista = { revision: p.revision, revisionDestino: p.revisionDestino };
  const limpio = texto.trim();
  const comentar = () =>
    hacer('comentarios', { texto: limpio, elemento: cambio?.id ?? null }, () => {
      setTexto('');
      if (!cambio) setPestana('comentarios');
    });
  const pedirCambios = () => {
    if (!limpio) {
      setAviso(tr('Escribe qué hay que corregir.'));
      caja.current?.focus();
      return;
    }
    hacer('cambios', { texto: limpio }, () => {
      setTexto('');
      setPestana('comentarios');
    });
  };
  const aprobar = async () => {
    if (await hacer('aprobar', { ...vista, texto: limpio })) {
      navegar(`/diagramas/${p.diagrama.id}`, {
        state: { aprobada: { id: p.id, titulo: p.titulo } },
      });
    }
  };

  const sola = p.estado === 'aprobada' && p.aprobadaPor && p.aprobadaPor.id === p.autor?.id;
  const dichos = p.comentarios.filter((c) => c.clase === 'comenta' || c.texto).length;
  const pedida = p.comentarios.findLast((c) => c.clase === 'pide');

  return (
    <ContextoEditor value={editor}>
      <div className="editor revision">
        <title>{`${tituloPropuesta(p)} · Esquemia`}</title>
        <header className="editor-barra">
          <Link to="/" className="editor-marca" aria-label={tr('Esquemia: todos los proyectos')}>
            <Marca />
          </Link>
          <div className="editor-lugar">
            <Link
              to={`/proyectos/${p.proyecto.id}?ver=propuestas`}
              title={tr('Ver las propuestas')}
            >
              {p.proyecto.nombre}
            </Link>
            <span aria-hidden="true">/</span>
            <Link to={`/diagramas/${p.diagrama.id}`} title={tr('Abrir este diagrama')}>
              {p.diagrama.nombre}
            </Link>
            <IconoMotor motor={motor} conNombre={marcaMotor(motor)} />
          </div>
          <div className="editor-acciones">
            {abierta && p.esMia && p.rol !== 'lector' && (
              <Link
                className={p.estado === 'revision' ? 'boton boton-suave' : 'boton boton-principal'}
                to={`/diagramas/${p.id}`}
              >
                <Pencil />
                {p.estado === 'cambios' ? tr('Corregir') : tr('Seguir editando')}
              </Link>
            )}
            {p.puedeCerrar && (
              <Menu etiqueta={tr('Más opciones')}>
                <button
                  type="button"
                  title={tr('Descartar la propuesta sin cambiar el diagrama')}
                  onClick={() => setCerrando(true)}
                >
                  <X />
                  {tr('Cerrar propuesta')}
                </button>
              </Menu>
            )}
          </div>
        </header>

        <Estructura objeto={objeto} enCodigo={enCodigo} crear={() => {}} buscador={buscador} />

        <main className="editor-centro">
          <Pestanas
            abiertos={pestanas.flatMap((id) => objetoDe(id) ?? [])}
            activo={objeto?.id}
            ver={(id) => (id ? abrirObjeto(id) : setAbierto(null))}
            cerrar={cerrarObjeto}
          >
            <fieldset className="modos">
              <legend className="oculto">{tr('Qué se ve')}</legend>
              {[true, false].map((x) => (
                <label key={String(x)}>
                  <input
                    type="radio"
                    name="que-se-ve"
                    checked={verOriginal === x}
                    onChange={() => setVerOriginal(x)}
                  />
                  {x ? tr('Original') : tr('Con los cambios')}
                </label>
              ))}
            </fieldset>
          </Pestanas>
          <div className="editor-hoja">
            {objeto && (
              <EditorObjeto
                key={objeto.id}
                objeto={objeto}
                destino={abierto ?? SIN_LINEA}
                problemas={SIN_PROBLEMAS}
                alUsar={setEnCodigo}
              />
            )}
            <section
              className="editor-lienzo"
              aria-label={tr('El diagrama con los cambios marcados')}
              inert={!!objeto}
              data-tapado={!!objeto || undefined}
            >
              {sinDibujo(visto) ? (
                <p className="nota revision-vacia">
                  {visto.objetos?.length
                    ? tr('No tiene nada dibujado, solo {cosas}.', {
                        cosas: contarClases(visto.objetos).join(', '),
                      })
                    : tr('Este diagrama está vacío')}
                </p>
              ) : (
                <Lienzo />
              )}
            </section>
          </div>
        </main>

        <PanelDerecho
          titulo={tr('Propuesta')}
          cerrar={() => navegar(`/diagramas/${p.diagrama.id}`)}
          pie={
            <>
              {abierta && errores > 0 && (
                <p className="revision-errores">
                  <TriangleAlert aria-hidden="true" />
                  {errores === 1
                    ? tr('Tiene un error que haría fallar el script.')
                    : tr('Tiene {n} errores que harían fallar el script.', { n: errores })}
                </p>
              )}
              <textarea
                ref={caja}
                rows={1}
                maxLength={4000}
                value={texto}
                aria-label={tr('Comentario')}
                placeholder={
                  cambio
                    ? tr('Comenta {nombre}', { nombre: nombreDe(cambio) })
                    : tr('Escribe un comentario')
                }
                onChange={(e) => setTexto(e.target.value)}
              />
              {aviso && (
                <p className="error" role="alert">
                  {aviso}
                </p>
              )}
              <div className="acciones">
                <button
                  type="button"
                  className="boton"
                  disabled={ocupado || !limpio}
                  onClick={comentar}
                >
                  {tr('Comentar')}
                </button>
                {p.puedeAprobar && (
                  <>
                    {!p.esMia && (
                      <button
                        type="button"
                        className="boton"
                        disabled={ocupado}
                        onClick={pedirCambios}
                      >
                        {tr('Pedir cambios')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="boton boton-principal"
                      disabled={ocupado || p.choques.length > 0 || !(cambios.length || menores)}
                      onClick={aprobar}
                    >
                      {tr('Aprobar')}
                    </button>
                  </>
                )}
              </div>
              {p.puedeAprobar && (
                <small>
                  {p.esMia
                    ? tr(
                        'Al aprobarla, los cambios pasan al diagrama y queda anotado que nadie más la revisó.',
                      )
                    : tr('Al aprobarla, los cambios pasan al diagrama.')}
                </small>
              )}
            </>
          }
        >
          <div className="revision-titulo">
            <Estado estado={p.estado} enBase={p.enBase} />
            <h1>{tituloPropuesta(p)}</h1>
            <small>
              {tr('De {nombre}', {
                nombre: p.autor?.nombre ?? tr('alguien que ya no tiene cuenta'),
              })}
              {' · '}
              <span title={momento(pedida?.fecha ?? p.fechaModificacion)}>
                {haceCuanto(pedida?.fecha ?? p.fechaModificacion)}
              </span>
              {p.estado === 'revision' &&
                p.revisores.length > 0 &&
                ` · ${tr('La revisa {nombres}', { nombres: p.revisores.map((r) => r.nombre).join(', ') })}`}
            </small>
            {p.motivo && <p className="texto-libre">{p.motivo}</p>}
            {(p.estado !== 'cerrada' || p.ensayo) && <SelloEnsayo ensayo={p.ensayo} />}
            {p.estado === 'aprobada' && (
              <p className="nota">
                {sola
                  ? tr('La aprobó quien la hizo. Nadie más la revisó.')
                  : p.aprobadaPor
                    ? tr('La aprobó {nombre}. Los cambios ya están en el diagrama.', {
                        nombre: p.aprobadaPor.nombre,
                      })
                    : tr('Los cambios ya están en el diagrama.')}
              </p>
            )}
          </div>
          {p.choques.length > 0 ? (
            <Choques
              key={`${p.revision}-${p.revisionDestino}`}
              propuesta={p}
              ocupado={ocupado}
              traer={(elegidas: Record<string, Lado>) => hacer('traer', { ...vista, elegidas })}
            />
          ) : (
            p.atrasada &&
            p.esMia &&
            p.rol !== 'lector' && (
              <p className="revision-atrasada">
                {tr('El diagrama cambió desde que empezaste.')}{' '}
                <button
                  type="button"
                  className="enlace"
                  disabled={ocupado}
                  onClick={() => hacer('traer', { ...vista, elegidas: {} })}
                >
                  {tr('Traer lo nuevo')}
                </button>
              </p>
            )
          )}
          <div
            className="revision-pestanas modos"
            role="tablist"
            aria-label={tr('Partes de la propuesta')}
          >
            {(
              [
                ['cambios', tr('Cambios'), cambios.length],
                ['script', tr('Script'), 0],
                ['comentarios', tr('Comentarios'), dichos],
              ] as const
            ).map(([cual, nombre, n]) => (
              <button
                key={cual}
                type="button"
                role="tab"
                id={`tab-${cual}`}
                aria-selected={pestana === cual}
                aria-controls="revision-cuerpo"
                onClick={() => setPestana(cual)}
              >
                {nombre} {n > 0 && <small>{n}</small>}
              </button>
            ))}
          </div>
          <div
            className="revision-cuerpo"
            id="revision-cuerpo"
            role="tabpanel"
            aria-labelledby={`tab-${pestana}`}
          >
            {pestana === 'cambios' &&
              (cambios.length || menores ? (
                <>
                  <p className="nota">
                    {[cambios.length > 0 && resumirCambios(cambios), menores]
                      .filter(Boolean)
                      .join(' ')}
                  </p>
                  <ul className="revision-cambios">
                    {cambios.map((d) => (
                      <Cambio
                        key={d.id}
                        d={d}
                        clase={claseDe(motor, d)}
                        elegido={d.id === elegido}
                        elegir={() => elegir(d)}
                        comentarios={p.comentarios.filter((c) => c.elemento === d.id)}
                      />
                    ))}
                  </ul>
                </>
              ) : (
                <p className="nota">{tr('Esta propuesta no cambia nada en el diagrama.')}</p>
              ))}
            {pestana === 'script' && (
              <ScriptPropuesta propuesta={{ ...p, antes, despues }} alEnsayar={recargar} />
            )}
            {pestana === 'comentarios' &&
              (p.comentarios.length ? (
                <ul className="comentarios">
                  {p.comentarios.map((c) => (
                    <Comentario key={c.id} c={c} conSobre />
                  ))}
                </ul>
              ) : (
                <p className="nota">{tr('Todavía no hay comentarios.')}</p>
              ))}
          </div>
        </PanelDerecho>

        <footer className="linea-estado">
          <div className="al-final">{!objeto && <Zoom />}</div>
        </footer>

        {cerrando && (
          <Dialogo
            titulo={tr('¿Cerrar {nombre}?', { nombre: tituloPropuesta(p) })}
            cerrar={() => setCerrando(false)}
          >
            <p>
              {tr(
                'El diagrama queda como está. La propuesta se guarda, pero ya no se puede abrir otra vez.',
              )}
            </p>
            <Formulario
              boton={tr('Cerrar propuesta')}
              peligro
              cancelar={() => setCerrando(false)}
              enviar={async () => {
                const { borrada } = await pedir<{ borrada: boolean }>(
                  'POST',
                  `/propuestas/${p.id}/cerrar`,
                );
                setCerrando(false);
                // La que nunca se envió ya no existe.
                if (borrada)
                  navegar(`/proyectos/${p.proyecto.id}?ver=propuestas`, { replace: true });
                else await recargar();
              }}
            />
          </Dialogo>
        )}
      </div>
    </ContextoEditor>
  );
}

interface PropsCambio {
  d: Diferencia;
  clase: string;
  elegido: boolean;
  elegir: () => void;
  comentarios: ComentarioPropuesta[];
}

function Cambio({ d, clase, elegido, elegir, comentarios }: PropsCambio) {
  return (
    <li>
      <button type="button" aria-expanded={elegido} onClick={elegir}>
        <DetalleCambio d={d} clase={clase} />
        {comentarios.length > 0 && (
          <span
            className="revision-dichos"
            title={
              comentarios.length === 1
                ? tr('1 comentario')
                : tr('{n} comentarios', { n: comentarios.length })
            }
          >
            <MessageSquare aria-hidden="true" />
            {comentarios.length}
          </span>
        )}
      </button>
      {elegido && (
        <div className="revision-abierto">
          {d.cambios
            .filter((c) => !esCorto(c))
            .map((c) => (
              <div key={c.que} className="diferencia-textos">
                <small>{tr('Antes')}</small>
                <pre>{c.base || '—'}</pre>
                <small>{tr('Con la propuesta')}</small>
                <pre>{c.diagrama || '—'}</pre>
              </div>
            ))}
          <ul className="comentarios">
            {comentarios.map((c) => (
              <Comentario key={c.id} c={c} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

function Comentario({ c, conSobre }: { c: ComentarioPropuesta; conSobre?: boolean }) {
  const paso = PASOS[c.clase];
  const nombre = c.persona?.nombre ?? tr('Alguien que ya no tiene cuenta');
  return (
    <li data-clase={c.clase}>
      <Inicial nombre={nombre} />
      <div>
        <small>
          <strong>{nombre}</strong> {paso && tr(paso)} ·{' '}
          <span title={momento(c.fecha)}>{haceCuanto(c.fecha)}</span>
        </small>
        {conSobre && c.sobre && (
          <small>
            {tr('Sobre')} <code>{c.sobre}</code>
          </small>
        )}
        {c.texto && <p className="texto-libre">{c.texto}</p>}
      </div>
    </li>
  );
}
