import {
  buscarTabla,
  type ComentarioPropuesta,
  cambiosMenores,
  conMarcas,
  type Diferencia,
  estaAbierta,
  type Frase,
  type Lado,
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
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { claseDe, contarClases, enLienzo, esCorto } from '../editor/clases.ts';
import { ContextoEditor, type Marcas } from '../editor/contexto.ts';
import { editorFijo } from '../editor/editorFijo.ts';
import '../editor/editor.css';
import { Lienzo } from '../editor/Lienzo.tsx';
import { textoTipo } from '../editor/NodoTabla.tsx';
import { esperarGuardado } from '../editor/useEnVivo.ts';
import { haceCuanto, momento } from '../fecha.ts';
import { Choques } from '../propuestas/Choques.tsx';
import { Estado, resumirCambios, tambienCambia, tituloPropuesta } from '../propuestas/estado.tsx';
import { ScriptPropuesta } from '../propuestas/ScriptPropuesta.tsx';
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

  const editor = useMemo(() => {
    const id = cambio?.id.slice(cambio.clase.length + 1) ?? null;
    return editorFijo(p.id, motor, contenido, {
      marcas,
      seleccion: {
        nodos: cambio && cambio.clase !== 'relacion' ? [cambio.tabla || (id ?? '')] : [],
        relacion: cambio?.clase === 'relacion' ? id : null,
      },
    });
  }, [p.id, motor, contenido, marcas, cambio]);

  const elegir = (d: Diferencia) => {
    if (d.id === elegido) return setElegido(null);
    setElegido(d.id);
    const id = d.id.slice(d.clase.length + 1);
    const relacion = d.clase === 'relacion' && contenido.relaciones.find((r) => r.id === id);
    const nodos = enLienzo(
      contenido,
      relacion ? [relacion.origen, relacion.destino] : [d.tabla || id],
    );
    if (nodos.length) {
      fitView({ nodes: nodos.map((id) => ({ id })), maxZoom: 1, padding: '15%', duration: 250 });
    }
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
  const visto = { revision: p.revision, revisionDestino: p.revisionDestino };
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
    if (await hacer('aprobar', { ...visto, texto: limpio })) {
      navegar(`/diagramas/${p.diagrama.id}`, {
        state: { aprobada: { id: p.id, titulo: p.titulo } },
      });
    }
  };

  const sola = p.estado === 'aprobada' && p.aprobadaPor && p.aprobadaPor.id === p.autor?.id;
  const dichos = p.comentarios.filter((c) => c.clase === 'comenta' || c.texto).length;
  const pedida = p.comentarios.findLast((c) => c.clase === 'pide');

  return (
    <div className="revision">
      <title>{`${tituloPropuesta(p)} · Esquemia`}</title>
      <header className="editor-barra">
        <Link to="/" className="editor-marca" aria-label={tr('Esquemia: todos los proyectos')}>
          <Marca />
        </Link>
        <div className="editor-lugar">
          <Link to={`/proyectos/${p.proyecto.id}?ver=propuestas`} title={tr('Ver las propuestas')}>
            {p.proyecto.nombre}
          </Link>
          <span aria-hidden="true">/</span>
          <Link to={`/diagramas/${p.diagrama.id}`} title={tr('Abrir este diagrama')}>
            {p.diagrama.nombre}
          </Link>
          <IconoMotor motor={motor} conNombre={marcaMotor(motor)} />
        </div>
        <Estado estado={p.estado} enBase={p.enBase} />
        <div className="editor-acciones">
          {p.puedeCerrar && (
            <button
              type="button"
              className="boton boton-suave"
              title={tr('Descartar la propuesta sin cambiar el diagrama')}
              onClick={() => setCerrando(true)}
            >
              <X />
              <span className="solo-ancho">{tr('Cerrar propuesta')}</span>
            </button>
          )}
          {abierta && p.esMia && p.rol !== 'lector' && (
            <Link
              className={p.estado === 'revision' ? 'boton boton-suave' : 'boton boton-principal'}
              to={`/diagramas/${p.id}`}
            >
              <Pencil />
              {p.estado === 'cambios' ? tr('Corregir') : tr('Seguir editando')}
            </Link>
          )}
        </div>
      </header>

      <aside className="revision-panel">
        <div className="revision-titulo">
          <h1>{tituloPropuesta(p)}</h1>
          <small>
            {tr('De {nombre}', { nombre: p.autor?.nombre ?? tr('alguien que ya no tiene cuenta') })}
            {' · '}
            <span title={momento(pedida?.fecha ?? p.fechaModificacion)}>
              {haceCuanto(pedida?.fecha ?? p.fechaModificacion)}
            </span>
            {p.estado === 'revision' &&
              p.revisores.length > 0 &&
              ` · ${tr('La revisa {nombres}', { nombres: p.revisores.map((r) => r.nombre).join(', ') })}`}
          </small>
          {p.motivo && <p className="texto-libre">{p.motivo}</p>}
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
            traer={(elegidas: Record<string, Lado>) => hacer('traer', { ...visto, elegidas })}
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
                onClick={() => hacer('traer', { ...visto, elegidas: {} })}
              >
                {tr('Traer lo nuevo')}
              </button>
            </p>
          )
        )}
        <div className="revision-pestanas" role="tablist" aria-label={tr('Partes de la propuesta')}>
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
          {pestana === 'script' && <ScriptPropuesta propuesta={{ ...p, antes, despues }} />}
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
        <div className="revision-pie">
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
                  <button type="button" className="boton" disabled={ocupado} onClick={pedirCambios}>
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
        </div>
      </aside>

      <section className="editor-lienzo" aria-label={tr('El diagrama con los cambios marcados')}>
        {sinDibujo(contenido) ? (
          <p className="nota revision-vacia">
            {contenido.objetos?.length
              ? tr('No tiene nada dibujado, solo {cosas}.', {
                  cosas: contarClases(contenido.objetos).join(', '),
                })
              : tr('Este diagrama está vacío')}
          </p>
        ) : (
          <ContextoEditor value={editor}>
            <Lienzo />
          </ContextoEditor>
        )}
      </section>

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
              await pedir('POST', `/propuestas/${p.id}/cerrar`);
              setCerrando(false);
              await recargar();
            }}
          />
        </Dialogo>
      )}
    </div>
  );
}

const nombreDe = (d: Diferencia) => (d.de ? `${d.de}.${d.nombre}` : d.nombre);

/** Lo que el lienzo no enseña por sí solo: el tipo que tenía un campo, y las tablas con otros cambios. */
function conDetalle(
  marcas: ReturnType<typeof conMarcas>['marcas'],
  cambios: Diferencia[],
  antes: Propuesta['antes'],
  despues: Propuesta['despues'],
): Marcas {
  const todas = new Map<string, { marca: 'nueva' | 'cambia' | 'quita'; antes?: string }>(
    [...marcas].map(([id, marca]) => [id, { marca }]),
  );
  for (const d of cambios) {
    if (d.clase === 'indice' || d.clase === 'condicion') {
      const suya = `tabla:${d.tabla}`;
      if (!todas.has(suya)) todas.set(suya, { marca: 'cambia' });
    }
    if (d.clase !== 'campo' || d.estado !== 'distinta') continue;
    const tipo = (c: Propuesta['antes']) => {
      const campo = buscarTabla(c, d.tabla)?.campos.find((x) => `campo:${x.id}` === d.id);
      return campo && textoTipo(campo);
    };
    const viejo = tipo(antes);
    if (viejo && viejo !== tipo(despues)) todas.set(d.id, { marca: 'cambia', antes: viejo });
  }
  return todas;
}

const SIGNOS = { diagrama: '+', distinta: '~', base: '−' };

interface PropsCambio {
  d: Diferencia;
  clase: string;
  elegido: boolean;
  elegir: () => void;
  comentarios: ComentarioPropuesta[];
}

function Cambio({ d, clase, elegido, elegir, comentarios }: PropsCambio) {
  const conDatos = d.clase === 'tabla' || d.clase === 'campo';
  return (
    <li>
      <button type="button" aria-expanded={elegido} onClick={elegir}>
        <span className="signo" data-estado={d.estado} aria-hidden="true">
          {SIGNOS[d.estado]}
        </span>
        <span className="revision-cambio">
          <strong>{nombreDe(d)}</strong>
          <small>
            {d.estado === 'diagrama' &&
              tr('Nuevo: {clase}{detalle}', { clase, detalle: d.detalle ? `, ${d.detalle}` : '' })}
            {d.estado === 'base' &&
              (conDatos
                ? tr('Se quita: {clase}, con los datos que tenga', { clase })
                : tr('Se quita: {clase}', { clase }))}
            {d.estado === 'distinta' &&
              d.cambios.map((c) => (
                <span key={c.que} className="diferencia-cambio">
                  {c.que}
                  {esCorto(c) && (
                    <>
                      : <del>{c.base || '—'}</del> → <ins>{c.diagrama || '—'}</ins>
                    </>
                  )}
                </span>
              ))}
          </small>
        </span>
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
