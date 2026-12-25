import {
  ALTO_CAMPO,
  ALTO_TITULO,
  ANCHO_TABLA,
  type Area,
  anidarColeccion,
  areaDe,
  borrarNodos,
  borrarRelacion,
  buscarTabla,
  type Caja,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarAdorno,
  cambiarTabla,
  crearArea,
  crearColeccion,
  crearId,
  crearNota,
  crearTabla,
  type Diagrama,
  envolver,
  relacionar,
  revisar,
  seImporta,
  seTocan,
  sitioEnArea,
} from '@esquemia/nucleo';
import { Panel, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import {
  CircleAlert,
  CircleCheck,
  CloudCheck,
  CloudOff,
  CloudUpload,
  CodeXml,
  Eye,
  FileInput,
  History,
  ImageDown,
  LayoutDashboard,
  PanelLeft,
  Redo2,
  SquareDashed,
  StickyNote,
  Table2,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Marca } from '../componentes/Marca.tsx';
import { Buscador } from './Buscador.tsx';
import { Comienzo } from './Comienzo.tsx';
import {
  ContextoEditor,
  NADA,
  PALABRAS,
  type Seleccion,
  type Editor as TipoEditor,
} from './contexto.ts';
import { DialogoImagen } from './DialogoImagen.tsx';
import { DialogoImportar } from './DialogoImportar.tsx';
import { Estructura } from './Estructura.tsx';
import { Historial } from './Historial.tsx';
import { ordenar } from './ordenar.ts';
import './editor.css';
import { Lienzo } from './Lienzo.tsx';
import { Salida, type Vista } from './Salida.tsx';
import { type EstadoGuardado, useGuardado } from './useGuardado.ts';
import { useHistorial } from './useHistorial.ts';

interface Props {
  diagrama: Diagrama;
  recargar: () => Promise<void>;
}

export const Editor = (props: Props) => (
  <ReactFlowProvider>
    <Contenido {...props} />
  </ReactFlowProvider>
);

const TEXTO_ESTADO: Record<EstadoGuardado['tipo'], string> = {
  guardado: 'Guardado',
  guardando: 'Guardando…',
  conflicto: 'Sin guardar',
  error: 'Sin guardar',
};

const ICONO_ESTADO = {
  guardado: CloudCheck,
  guardando: CloudUpload,
  conflicto: CloudOff,
  error: CloudOff,
};

/** Espera a que el lienzo tenga su nuevo tamaño, después de abrir o cerrar un panel. */
const trasPintar = (hacer: () => void) => requestAnimationFrame(() => requestAnimationFrame(hacer));

const NO_APLICAR = () => {};

const ALTO_NUEVA = ALTO_TITULO + ALTO_CAMPO;

const escribiendo = (evento: KeyboardEvent) =>
  (evento.target as Element).closest?.(
    'input:not([type="checkbox"], [type="radio"]), select, textarea',
  );

function cajaDe(c: ContenidoDiagrama, id: string): Caja | undefined {
  const tabla = buscarTabla(c, id);
  if (tabla) return cajaTabla(tabla);
  return c.areas?.find((a) => a.id === id) ?? c.notas?.find((n) => n.id === id);
}

function Contenido({ diagrama, recargar }: Props) {
  const { motor } = diagrama;
  const palabra = PALABRAS[motor];
  const historial = useHistorial(diagrama.contenido);
  const { contenido, terminarFusion, deshacer, rehacer } = historial;
  const soloVer = diagrama.rol === 'lector';
  const aplicar = soloVer ? NO_APLICAR : historial.aplicar;
  const { estado, guardar, separar, conservarEsta, descartar } = useGuardado(diagrama, contenido);
  const [elegido, setElegido] = useState<Seleccion>(NADA);
  const [nueva, setNueva] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const [vista, setVista] = useState<Vista | null>(null);
  const diferido = useDeferredValue(contenido);
  const problemas = useMemo(() => revisar(motor, diferido), [motor, diferido]);
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const [buscando, setBuscando] = useState(false);
  const [conImagen, setConImagen] = useState(false);
  const [conHistorial, setConHistorial] = useState(false);
  const [importando, setImportando] = useState(false);
  const [conPanel, setConPanel] = useState(() => matchMedia('(width >= 64rem)').matches);
  const { screenToFlowPosition, flowToScreenPosition, fitView, getViewport, setViewport } =
    useReactFlow();
  const lienzo = useRef<HTMLDivElement>(null);

  // Deshacer o borrar puede quitar lo que estaba seleccionado.
  const seleccion = useMemo(
    (): Seleccion => ({
      nodos: elegido.nodos.filter((id) => cajaDe(contenido, id)),
      relacion: contenido.relaciones.some((r) => r.id === elegido.relacion)
        ? elegido.relacion
        : null,
      campo: elegido.campo ?? null,
    }),
    [elegido, contenido],
  );

  const seleccionar = useCallback<TipoEditor['seleccionar']>((s) => {
    setNueva(null);
    setAviso('');
    setElegido(s);
  }, []);

  const editar = (id: string, tabla = !!buscarTabla(contenido, id)) => {
    seleccionar({ nodos: [id], relacion: null });
    if (!soloVer) setNueva(id);
    if (tabla) setConPanel(true);
    trasPintar(() => alCambiarSitio.current());
  };

  const crear = motor === 'mongodb' ? crearColeccion : crearTabla;
  const crearTablaEn = (x: number, y: number) => {
    if (soloVer) return;
    const id = crearId();
    const sitio = { x: Math.round(x), y: Math.round(y), ancho: ANCHO_TABLA, alto: ALTO_NUEVA };
    // Dentro de un área toma su color.
    const color = areaDe(contenido.areas ?? [], sitio)?.color ?? 'verde';
    aplicar((c) => cambiarTabla(crear(c, sitio.x, sitio.y, id), id, { color }));
    editar(id, true);
  };

  const crearTablaEnArea = (area: Area) => {
    const id = crearId();
    const { areas = [], tablas } = contenido;
    const dentro = tablas.map(cajaTabla).filter((t) => areaDe(areas, t)?.id === area.id);
    // El área crece si la tabla no cabe.
    const { x, y, alto } = sitioEnArea(area, dentro, ALTO_NUEVA);
    aplicar((c) =>
      cambiarTabla(crear(cambiarAdorno(c, area.id, { alto }), x, y, id), id, {
        color: area.color,
      }),
    );
    editar(id, true);
  };

  /** El sitio más cercano al centro de la vista en el que no tapa nada. */
  const sitioLibre = (ancho: number, alto: number, sobreAreas: boolean) => {
    const caja = lienzo.current?.getBoundingClientRect() ?? new DOMRect();
    const centro = screenToFlowPosition({
      x: caja.left + caja.width / 2,
      y: caja.top + caja.height / 2,
    });
    const x = Math.round(centro.x - ancho / 2);
    const y = Math.round(centro.y - alto / 2);
    const { areas = [], notas = [], tablas } = contenido;
    const ocupado = [...tablas.map(cajaTabla), ...notas, ...(sobreAreas ? [] : areas)];
    const libre = (p: { x: number; y: number }) =>
      !ocupado.some((o) =>
        seTocan(o, { x: p.x - 20, y: p.y - 20, ancho: ancho + 40, alto: alto + 40 }),
      );
    for (let vuelta = 0; vuelta < 60; vuelta++) {
      for (let i = -vuelta; i <= vuelta; i++) {
        for (const [a, b] of [
          [i, -vuelta],
          [i, vuelta],
          [-vuelta, i],
          [vuelta, i],
        ] as const) {
          const p = { x: x + a * 40, y: y + b * 40 };
          if (libre(p)) return p;
        }
      }
    }
    return { x, y };
  };

  const crearTablaAlCentro = () => {
    const { x, y } = sitioLibre(ANCHO_TABLA, ALTO_NUEVA, true);
    crearTablaEn(x, y);
  };

  const crearAreaNueva = () => {
    const id = crearId();
    // Si hay algo elegido, lo rodea y deja sitio arriba para el nombre.
    const cajas = seleccion.nodos
      .filter((x) => !contenido.areas?.some((a) => a.id === x))
      .flatMap((x) => cajaDe(contenido, x) ?? []);
    const rodea = cajas.length ? envolver(cajas, 30) : null;
    const caja = rodea
      ? { ...rodea, y: rodea.y - 20, alto: rodea.alto + 20 }
      : { ...sitioLibre(480, 320, false), ancho: 480, alto: 320 };
    aplicar((c) => crearArea(c, caja, id));
    editar(id);
  };

  const crearNotaNueva = () => {
    const id = crearId();
    const { x, y } = sitioLibre(220, 120, true);
    aplicar((c) => crearNota(c, x, y, id));
    editar(id);
  };

  const ordenarTodo = () => {
    aplicar(ordenar);
    fitView({ maxZoom: 1, padding: '10%' });
  };

  const volverA = (version: ContenidoDiagrama, cual: string) => {
    separar();
    aplicar(() => version);
    seleccionar(NADA);
    setConHistorial(false);
    setAviso(`Volviste a la versión «${cual}». Lo que tenías sigue en el historial.`);
    trasPintar(() => fitView({ maxZoom: 1, padding: '10%' }));
  };

  const ir = (s: Seleccion) => {
    seleccionar(s);
    const relacion = contenido.relaciones.find((r) => r.id === s.relacion);
    const ids = relacion ? [relacion.origen, relacion.destino] : s.nodos;
    trasPintar(() => fitView({ nodes: ids.map((id) => ({ id })), maxZoom: 1 }));
  };

  /** Lo elegido no debe quedar fuera de la vista al crearlo o al abrir el panel. */
  const descubrir = () => {
    const [id, ...mas] = seleccion.nodos;
    const caja = id && !mas.length && cajaDe(contenido, id);
    const marco = lienzo.current?.getBoundingClientRect();
    if (!caja || !marco) return;
    const inicio = flowToScreenPosition({ x: caja.x, y: caja.y });
    const fin = flowToScreenPosition({ x: caja.x + caja.ancho, y: caja.y + caja.alto });
    // Si no cabe entera, manda su esquina de arriba a la izquierda. Encima va su barra.
    const mover = (desde: number, hasta: number, minimo: number, maximo: number) =>
      desde < minimo ? minimo - desde : -Math.max(Math.min(hasta - maximo, desde - minimo), 0);
    const x = mover(inicio.x, fin.x, marco.left + 24, marco.right - 24);
    const y = mover(inicio.y, fin.y, marco.top + 64, marco.bottom - 80);
    if (!x && !y) return;
    const vista = getViewport();
    setViewport({ ...vista, x: vista.x + x, y: vista.y + y });
  };
  const alCambiarSitio = useRef(descubrir);
  alCambiarSitio.current = descubrir;

  const relacionarCon = (desde: string, hasta: string) => {
    const [uno, muchos] = motor === 'mongodb' ? [hasta, desde] : [desde, hasta];
    const nuevo = relacionar(contenido, 'uno-muchos', uno, muchos);
    aplicar(() => nuevo);
    seleccionar({ nodos: [], relacion: nuevo.relaciones.at(-1)?.id ?? null });
  };

  const embeber = (cual: string, en: string) => {
    const campo = crearId();
    aplicar((c) => anidarColeccion(c, cual, en, campo));
    seleccionar({ nodos: [en], relacion: null, campo });
  };

  const borrarSeleccion = () => {
    const { nodos, relacion } = seleccion;
    if (nodos.length) aplicar((c) => borrarNodos(c, nodos));
    else if (relacion) aplicar((c) => borrarRelacion(c, relacion));
  };

  const alTeclear = (evento: KeyboardEvent) => {
    if (document.querySelector('dialog[open]')) return;
    const tecla = evento.key.toLowerCase();
    if ((evento.ctrlKey || evento.metaKey) && (tecla === 'k' || tecla === 'f')) {
      evento.preventDefault();
      setBuscando(true);
      return;
    }
    if (escribiendo(evento)) return;
    if (evento.ctrlKey || evento.metaKey) {
      if (tecla === 'z' && !evento.shiftKey) deshacer();
      else if (tecla === 'y' || tecla === 'z') rehacer();
      else return;
    } else if (tecla === 'delete' || tecla === 'backspace') borrarSeleccion();
    else if (tecla === 'escape') seleccionar(NADA);
    else return;
    evento.preventDefault();
  };
  const teclado = useRef(alTeclear);
  teclado.current = alTeclear;
  useEffect(() => {
    const escuchar = (evento: KeyboardEvent) => teclado.current(evento);
    window.addEventListener('keydown', escuchar);
    return () => window.removeEventListener('keydown', escuchar);
  }, []);

  const vacio = !contenido.tablas.length && !contenido.areas?.length && !contenido.notas?.length;

  const editor: TipoEditor = {
    motor,
    contenido,
    soloVer,
    aplicar,
    terminarFusion,
    seleccion,
    seleccionar,
    nueva,
    crearTablaEn,
    ir,
    editar,
    conPanel,
    crearArea: crearAreaNueva,
    crearTablaEnArea,
    relacionar: relacionarCon,
    embeber,
    avisar: setAviso,
  };

  const IconoEstado = ICONO_ESTADO[estado.tipo];

  return (
    <ContextoEditor value={editor}>
      <title>{`${diagrama.nombre} · Esquemia`}</title>
      <div className="editor">
        <header className="editor-barra">
          <Link to="/" className="editor-marca" aria-label="Esquemia: todos los proyectos">
            <Marca />
          </Link>
          <button
            type="button"
            className="boton-icono"
            aria-label="Panel de estructura"
            title="Mostrar u ocultar la estructura"
            aria-pressed={conPanel}
            onClick={() => {
              setConPanel(!conPanel);
              trasPintar(() => alCambiarSitio.current());
            }}
          >
            <PanelLeft />
          </button>
          <div className="editor-lugar">
            <Link to={`/proyectos/${diagrama.proyecto.id}`} title="Volver al proyecto">
              {diagrama.proyecto.nombre}
            </Link>
            <span aria-hidden="true">/</span>
            <h1>{diagrama.nombre}</h1>
          </div>
          {soloVer ? (
            <span className="editor-estado" title="Quien es dueño del proyecto te dejó verlo">
              <Eye />
              <span>Solo lectura</span>
            </span>
          ) : (
            <span className="editor-estado" role="status" data-estado={estado.tipo}>
              <IconoEstado />
              <span>{TEXTO_ESTADO[estado.tipo]}</span>
            </span>
          )}
          <div className="editor-acciones">
            {!soloVer && (
              <>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label="Deshacer"
                  title="Deshacer (Ctrl+Z)"
                  disabled={!historial.puedeDeshacer}
                  onClick={deshacer}
                >
                  <Undo2 />
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label="Rehacer"
                  title="Rehacer (Ctrl+Mayús+Z)"
                  disabled={!historial.puedeRehacer}
                  onClick={rehacer}
                >
                  <Redo2 />
                </button>
              </>
            )}
            <button
              type="button"
              className="boton-icono"
              aria-label="Historial"
              title="Historial de versiones"
              onClick={() => setConHistorial(true)}
            >
              <History />
            </button>
            <span className="separador" />
            <button
              type="button"
              className="boton boton-suave"
              aria-label={`Problemas (${problemas.length})`}
              aria-pressed={vista === 'problemas'}
              data-nivel={errores ? 'error' : problemas.length ? 'consejo' : 'bien'}
              onClick={() => setVista(vista === 'problemas' ? null : 'problemas')}
            >
              {errores ? <CircleAlert /> : problemas.length ? <TriangleAlert /> : <CircleCheck />}
              <span className="solo-ancho">Problemas</span>
              {problemas.length > 0 && <b>{problemas.length}</b>}
            </button>
            {!soloVer && seImporta(motor) && (
              <button
                type="button"
                className="boton boton-suave"
                aria-label="Importar"
                title="Dibujar las tablas de un script SQL"
                onClick={() => setImportando(true)}
              >
                <FileInput />
                <span className="solo-ancho">Importar</span>
              </button>
            )}
            <button
              type="button"
              className="boton boton-suave"
              aria-label="Imagen"
              title="Descargar el diagrama como imagen"
              disabled={vacio}
              onClick={() => setConImagen(true)}
            >
              <ImageDown />
              <span className="solo-ancho">Imagen</span>
            </button>
            <button
              type="button"
              className="boton boton-principal"
              title="Ver y descargar el script de la base"
              aria-pressed={vista === 'script'}
              onClick={() => setVista(vista === 'script' ? null : 'script')}
            >
              <CodeXml />
              Script
            </button>
          </div>
        </header>

        {estado.tipo === 'conflicto' && (
          <div className="editor-aviso" role="alert">
            <p>
              Este diagrama cambió en otro lugar mientras lo editabas. Elige con qué versión seguir.
            </p>
            <button
              type="button"
              className="boton"
              onClick={() => {
                descartar();
                recargar();
              }}
            >
              Abrir la otra versión
            </button>
            <button type="button" className="boton" onClick={conservarEsta}>
              Quedarme con esta
            </button>
          </div>
        )}
        {estado.tipo === 'error' && (
          <div className="editor-aviso" role="alert">
            <p>No se pudo guardar. {estado.mensaje}</p>
            <button type="button" className="boton" onClick={guardar}>
              Reintentar
            </button>
          </div>
        )}

        {conPanel && <Estructura buscar={() => setBuscando(true)} />}
        <div className="editor-lienzo" ref={lienzo}>
          <Lienzo>
            {aviso && (
              <Panel position="top-center" className="editor-pista">
                <p role="alert">{aviso}</p>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label="Entendido"
                  onClick={() => setAviso('')}
                >
                  <X />
                </button>
              </Panel>
            )}
            {!soloVer && (
              <Panel position="bottom-center" className="herramientas">
                <button type="button" className="boton boton-suave" onClick={crearTablaAlCentro}>
                  <Table2 />
                  Nueva {palabra.una}
                </button>
                <button
                  type="button"
                  className="boton boton-suave"
                  title={`Agrupa a la vista las ${palabra.varias} que elijas`}
                  onClick={crearAreaNueva}
                >
                  <SquareDashed />
                  Nueva área
                </button>
                <button type="button" className="boton boton-suave" onClick={crearNotaNueva}>
                  <StickyNote />
                  Nueva nota
                </button>
                <button
                  type="button"
                  className="boton boton-suave"
                  title="Acomoda todo sin encimar nada"
                  disabled={vacio}
                  onClick={ordenarTodo}
                >
                  <LayoutDashboard />
                  Ordenar
                </button>
              </Panel>
            )}
          </Lienzo>
          {vacio && soloVer && (
            <section className="comienzo" aria-label="Diagrama vacío">
              <h2>Este diagrama está vacío</h2>
              <p>Todavía no tiene {palabra.varias}.</p>
            </section>
          )}
          {vacio && !soloVer && (
            <Comienzo
              crear={crearTablaAlCentro}
              importar={seImporta(motor) ? () => setImportando(true) : undefined}
              alUsar={() => trasPintar(() => fitView({ maxZoom: 1, padding: '10%' }))}
            />
          )}
        </div>
        {vista && (
          <Salida nombre={diagrama.nombre} vista={vista} problemas={problemas} ver={setVista} />
        )}
        {conHistorial && (
          <Historial
            id={diagrama.id}
            guardar={guardar}
            volverA={volverA}
            cerrar={() => setConHistorial(false)}
          />
        )}
      </div>
      {buscando && <Buscador cerrar={() => setBuscando(false)} />}
      {importando && (
        <DialogoImportar
          cerrar={() => setImportando(false)}
          alImportar={(ids) => {
            seleccionar(NADA);
            trasPintar(() =>
              fitView({
                ...(ids.length && { nodes: ids.map((id) => ({ id })) }),
                maxZoom: 1,
                padding: '10%',
              }),
            );
          }}
        />
      )}
      {conImagen && <DialogoImagen nombre={diagrama.nombre} cerrar={() => setConImagen(false)} />}
    </ContextoEditor>
  );
}
