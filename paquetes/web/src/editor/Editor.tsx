import {
  ALTO_CAMPO,
  ALTO_TITULO,
  ANCHO_TABLA,
  type Area,
  aconsejar,
  anidarColeccion,
  areaDe,
  borrarNodos,
  borrarRelacion,
  buscarTabla,
  type ContenidoDiagrama,
  cajaDe,
  cajasDe,
  cajaTabla,
  cambiarAdorno,
  cambiarTabla,
  crearArea,
  crearColeccion,
  crearId,
  crearNota,
  crearObjeto,
  crearTabla,
  type Diagrama,
  diferencia,
  envolver,
  estaCallado,
  esVacio,
  type Frase,
  mezclar,
  type Objeto,
  perdidos,
  relacionar,
  revisar,
  seImporta,
  seTocan,
  sinDibujo,
  sitioEnArea,
  tr,
} from '@esquemia/nucleo';
import { Panel, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import {
  Braces,
  CircleAlert,
  CircleCheck,
  CloudCheck,
  CloudOff,
  CloudUpload,
  CodeXml,
  Eye,
  FileInput,
  FileText,
  GitPullRequestArrow,
  History,
  ImageDown,
  LayoutDashboard,
  Lightbulb,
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
import { Link, useNavigate } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { avisoLargo } from '../componentes/avisoBase.ts';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Marca } from '../componentes/Marca.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { olvidarLectura, verLectura } from '../conexiones/lectura.ts';
import { useCambiosPropuesta } from '../propuestas/useCambiosPropuesta.ts';
import type { Aprobada } from '../useAbierto.ts';
import { BarraPropuesta } from './BarraPropuesta.tsx';
import { BaseReal } from './BaseReal.tsx';
import { Buscador } from './Buscador.tsx';
import { Comienzo } from './Comienzo.tsx';
import { AquiAhora, Cursores } from './Cursores.tsx';
import {
  ContextoEditor,
  type Marcas,
  NADA,
  palabras,
  type Seleccion,
  type Editor as TipoEditor,
} from './contexto.ts';
import { DialogoDocumentar } from './DialogoDocumentar.tsx';
import { DialogoImagen } from './DialogoImagen.tsx';
import { DialogoImportar } from './DialogoImportar.tsx';
import { EditorObjeto } from './EditorObjeto.tsx';
import { Estructura } from './Estructura.tsx';
import { Historial } from './Historial.tsx';
import { NuevoObjeto } from './NuevoObjeto.tsx';
import { ordenar } from './ordenar.ts';
import { Proteccion } from './Proteccion.tsx';
import './editor.css';
import { Lienzo } from './Lienzo.tsx';
import { type ModoScript, Salida, type Vista } from './Salida.tsx';
import { type EstadoGuardado, useEnVivo } from './useEnVivo.ts';
import { useFoto } from './useFoto.ts';
import { useRevision } from './useRevision.ts';

interface Props {
  diagrama: Diagrama;
  recargar: () => Promise<void>;
  /** El primer cambio pasó a una copia: se sigue en ella. */
  seguirEn: (copia: Diagrama) => void;
  /** Lo que se acaba de aprobar. */
  aprobada: Aprobada | null;
  olvidarAprobada: () => void;
}

export const Editor = (props: Props) => (
  <ReactFlowProvider>
    <Contenido {...props} />
  </ReactFlowProvider>
);

const TEXTO_ESTADO: Record<EstadoGuardado['tipo'], Frase> = {
  guardado: EN_DEMO ? 'Guardado en este navegador' : 'Guardado',
  guardando: 'Guardando…',
  error: 'Sin guardar',
};

const ICONO_ESTADO = {
  guardado: CloudCheck,
  guardando: CloudUpload,
  error: CloudOff,
};

/**
 * El lienzo con lo que la propuesta quita. Lo que se haga ahí se lleva al diagrama de verdad como un
 * cambio, para que no vuelva lo que solo está pintado.
 */
const conMarcado = (
  editor: TipoEditor,
  { contenido, marcas }: { contenido: ContenidoDiagrama | null; marcas: Marcas },
): TipoEditor =>
  !contenido || contenido === editor.contenido
    ? { ...editor, marcas }
    : {
        ...editor,
        contenido,
        marcas,
        aplicar: (cambio, fusion) => {
          const despues = cambio(contenido);
          if (despues === contenido) return;
          const parche = diferencia(contenido, despues);
          editor.aplicar((c) => mezclar(c, parche), fusion);
        },
      };

/** Espera a que el lienzo tenga su nuevo tamaño, después de abrir o cerrar un panel. */
const trasPintar = (hacer: () => void) => requestAnimationFrame(() => requestAnimationFrame(hacer));

const NO_APLICAR = () => {};
const NINGUNO = {};

const ALTO_NUEVA = ALTO_TITULO + ALTO_CAMPO;

const escribiendo = (evento: KeyboardEvent) =>
  (evento.target as Element).closest?.(
    'input:not([type="checkbox"], [type="radio"]), select, textarea, .cm-editor',
  );

function Contenido({ diagrama, recargar, seguirEn, aprobada, olvidarAprobada }: Props) {
  const { motor } = diagrama;
  const palabra = palabras(motor);
  /** Se trabaja en la copia de una propuesta, y no en el diagrama. */
  const { propuesta } = diagrama;
  const original = propuesta?.original;
  /** Lo de la base real siempre es del diagrama, no de la copia. */
  const deQuien =
    propuesta && original ? { ...diagrama, ...original, id: propuesta.diagrama } : diagrama;
  const [quiereOriginal, setVerOriginal] = useState(false);
  const verOriginal = quiereOriginal && !!original;
  const soloVer = diagrama.rol === 'lector' || verOriginal;
  const [aviso, setAviso] = useState('');
  /** Recién empezada: se le explica a la persona qué pasó con su cambio. */
  const [estrena, setEstrena] = useState(false);
  const { doc, documento, gente, estado, guardar, separar, alVolver } = useEnVivo(diagrama, {
    alCambiarAcceso: recargar,
    alCopiar: (copia, nueva) => {
      setEstrena(nueva);
      olvidarAprobada();
      seguirEn(copia);
    },
    alDescartar: (motivo) =>
      setAviso(tr('Tus últimos cambios se deshicieron. {motivo}', { motivo })),
  });
  const contenido = verOriginal ? original.contenido : documento.contenido;
  const { terminarFusion, deshacer, rehacer } = doc;
  const navegar = useNavigate();
  const cambiosPropuesta = useCambiosPropuesta(motor, original, documento.contenido);
  const [creandoPropuesta, setCreandoPropuesta] = useState(false);
  const proponer = async () => {
    setCreandoPropuesta(true);
    try {
      if (!(await guardar())) return;
      const { id } = await pedir<{ id: number }>('POST', `/diagramas/${diagrama.id}/propuestas`);
      navegar(`/diagramas/${id}`);
    } catch (e) {
      setAviso((e as Error).message);
    } finally {
      setCreandoPropuesta(false);
    }
  };
  /** Avisa si lo que se quitó todavía lo usa una vista, una función, un procedimiento o un trigger. */
  const aplicarYAvisar = useCallback<TipoEditor['aplicar']>(
    (cambio, fusion) => {
      const antes = doc.estado().contenido;
      doc.aplicar(cambio, fusion);
      const quitado = perdidos(motor, antes, doc.estado().contenido);
      if (!quitado.length) return;
      const objetos = new Set(quitado.flatMap((x) => x.objetos.map((o) => o.nombre)));
      const mensaje = tr('{cual} todavía se usa en {objetos}. Corrígelo ahí o deshaz el cambio.', {
        cual: quitado.map((x) => x.nombre).join(', '),
        objetos: [...objetos].join(', '),
      });
      // Después de lo que el mismo clic selecciona, que quita el aviso anterior.
      queueMicrotask(() => setAviso(mensaje));
    },
    [doc, motor],
  );
  const aplicar = soloVer ? NO_APLICAR : aplicarYAvisar;
  const [elegido, setElegido] = useState<Seleccion>(NADA);
  const [nueva, setNueva] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  const diferido = useDeferredValue(contenido);
  const problemas = useMemo(() => revisar(motor, diferido), [motor, diferido]);
  const errores = problemas.filter((p) => p.nivel === 'error').length;
  const [buscando, setBuscando] = useState(false);
  const [conImagen, setConImagen] = useState(false);
  const [documentando, setDocumentando] = useState(false);
  const [conHistorial, setConHistorial] = useState(false);
  const [importando, setImportando] = useState(false);
  const [recien] = useState(() => verLectura(diagrama.id));
  const [leyendo, setLeyendo] = useState(!!recien);
  useEffect(() => {
    olvidarLectura(diagrama.id);
  }, [diagrama.id]);
  const lectura = useFoto(deQuien.id);
  const enRevision = useRevision(deQuien.id, motor, guardar, !propuesta || !!original);
  const [visto, setVisto] = useState(false);
  const deLaBase = !visto && enRevision.aviso;
  const consejos = useMemo(
    () => aconsejar(motor, diferido, lectura.foto),
    [motor, diferido, lectura.foto],
  );
  const pendientes = problemas.length + consejos.filter((x) => !estaCallado(diferido, x)).length;
  const [modo, setModo] = useState<ModoScript>('todo');
  const [conPanel, setConPanel] = useState(() => matchMedia('(width >= 64rem)').matches);
  const [abierto, setAbierto] = useState<{ id: string; linea?: number } | null>(null);
  const [creando, setCreando] = useState(false);
  const objeto = contenido.objetos?.find((o) => o.id === abierto?.id);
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

  useEffect(() => {
    const elegidos = seleccion.relacion ? [seleccion.relacion] : seleccion.nodos;
    gente.mostrar({ elegidos: elegidos.slice(0, 100) });
  }, [gente, seleccion]);

  const seleccionar = useCallback<TipoEditor['seleccionar']>((s) => {
    setNueva(null);
    setAviso('');
    setElegido(s);
  }, []);

  const abrirObjeto = (id: string, linea?: number) => {
    seleccionar(NADA);
    // Los datos del objeto están en el panel.
    if (matchMedia('(width >= 50rem)').matches) setConPanel(true);
    setAbierto({ id, ...(linea && { linea }) });
  };

  const editar = (id: string, tabla = !!buscarTabla(contenido, id)) => {
    if (contenido.objetos?.some((o) => o.id === id)) return abrirObjeto(id);
    setAbierto(null);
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
    const ocupado = [...cajasDe(contenido), ...(sobreAreas ? [] : (contenido.areas ?? []))];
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

  const crearObjetoNuevo = (o: Omit<Objeto, 'x' | 'y'>) => {
    // No se dibuja: su sitio da igual.
    aplicar((c) => crearObjeto(c, { ...o, x: 0, y: 0 }, o.id));
    setCreando(false);
    abrirObjeto(o.id);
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
    setAviso(tr('Volviste a la versión «{cual}». Lo que tenías sigue en el historial.', { cual }));
    trasPintar(() => fitView({ maxZoom: 1, padding: '10%' }));
  };

  /** Enseña las tablas recién dibujadas, o todo si no hay ninguna nueva. */
  const mostrarNuevas = (ids: string[]) => {
    seleccionar(NADA);
    trasPintar(() =>
      fitView({
        ...(ids.length && { nodes: ids.map((id) => ({ id })) }),
        maxZoom: 1,
        padding: '10%',
      }),
    );
  };

  const ir = (s: Seleccion) => {
    const [solo] = s.nodos;
    // Una vista o una función no están en el lienzo.
    if (solo && contenido.objetos?.some((o) => o.id === solo)) return abrirObjeto(solo);
    setAbierto(null);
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
    // Lo que la propuesta quita se ve en el lienzo, pero ya no está.
    if (!buscarTabla(contenido, desde) || !buscarTabla(contenido, hasta)) return;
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
      if (soloVer) return;
      if (tecla === 'z' && !evento.shiftKey) deshacer();
      else if (tecla === 'y' || tecla === 'z') rehacer();
      else return;
    } else if (objeto) return;
    else if (tecla === 'delete' || tecla === 'backspace') borrarSeleccion();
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

  const vacio = esVacio(contenido);
  const sinNada = sinDibujo(contenido);

  const editor: TipoEditor = {
    id: diagrama.id,
    motor,
    contenido,
    soloVer,
    protegido: diagrama.protegido,
    pendiente: documento.pendiente,
    gente,
    aplicar,
    terminarFusion,
    seleccion,
    seleccionar,
    nueva,
    crearTablaEn,
    ir,
    editar,
    abrirObjeto,
    conPanel,
    crearArea: crearAreaNueva,
    crearTablaEnArea,
    relacionar: relacionarCon,
    embeber,
    avisar: setAviso,
    sinAprobar: !!propuesta && !verOriginal,
  };
  // En el lienzo se ve además lo que la propuesta quita.
  const marcado = cambiosPropuesta.marcado;
  const enLienzo = verOriginal || !marcado ? editor : conMarcado(editor, marcado);

  const IconoEstado = ICONO_ESTADO[estado.tipo];

  return (
    <ContextoEditor value={editor}>
      <title>{`${diagrama.nombre} · Esquemia`}</title>
      <div className="editor">
        <header className="editor-barra">
          <Link to="/" className="editor-marca" aria-label={tr('Esquemia: todos los proyectos')}>
            <Marca />
          </Link>
          <button
            type="button"
            className="boton-icono"
            aria-label={tr('Panel de estructura')}
            title={tr('Mostrar u ocultar la estructura')}
            aria-pressed={conPanel}
            onClick={() => {
              setConPanel(!conPanel);
              trasPintar(() => alCambiarSitio.current());
            }}
          >
            <PanelLeft />
          </button>
          <div className="editor-lugar">
            <Link to={`/proyectos/${diagrama.proyecto.id}`} title={tr('Volver al proyecto')}>
              {diagrama.proyecto.nombre}
            </Link>
            <span aria-hidden="true">/</span>
            <h1>{diagrama.nombre}</h1>
            <IconoMotor motor={motor} conNombre={marcaMotor(motor)} />
          </div>
          {!EN_DEMO && (!propuesta || original) && (
            <Proteccion diagrama={deQuien} recargar={recargar} guardar={guardar} />
          )}
          {verOriginal ? (
            <span className="editor-estado">
              <Eye />
              <span>{tr('Viendo el original')}</span>
            </span>
          ) : soloVer ? (
            <span className="editor-estado" title={tr('Quien es dueño del proyecto te dejó verlo')}>
              <Eye />
              <span>{tr('Solo lectura')}</span>
            </span>
          ) : (
            <span className="editor-estado" role="status" data-estado={estado.tipo}>
              <IconoEstado />
              <span>
                {propuesta && estado.tipo === 'guardado'
                  ? tr('Guardado en tu copia')
                  : tr(TEXTO_ESTADO[estado.tipo])}
              </span>
            </span>
          )}
          <AquiAhora gente={gente} />
          <div className="editor-acciones">
            <div className="editor-deslizable">
              {!soloVer && (
                <>
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Deshacer')}
                    title={tr('Deshacer (Ctrl+Z)')}
                    disabled={!documento.puedeDeshacer}
                    onClick={deshacer}
                  >
                    <Undo2 />
                  </button>
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Rehacer')}
                    title={tr('Rehacer (Ctrl+Mayús+Z)')}
                    disabled={!documento.puedeRehacer}
                    onClick={rehacer}
                  >
                    <Redo2 />
                  </button>
                </>
              )}
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Historial')}
                title={tr('Historial de versiones')}
                onClick={() => setConHistorial(true)}
              >
                <History />
              </button>
              <span className="separador" />
              <button
                type="button"
                className="boton boton-suave"
                aria-label={tr('Problemas ({n})', { n: pendientes })}
                aria-pressed={vista === 'problemas'}
                data-nivel={errores ? 'error' : pendientes ? 'consejo' : 'bien'}
                onClick={() => setVista(vista === 'problemas' ? null : 'problemas')}
              >
                {errores ? (
                  <CircleAlert />
                ) : problemas.length ? (
                  <TriangleAlert />
                ) : pendientes ? (
                  <Lightbulb />
                ) : (
                  <CircleCheck />
                )}
                <span className="solo-ancho">{tr('Problemas')}</span>
                {pendientes > 0 && <b>{pendientes}</b>}
              </button>
              {!soloVer && (
                <button
                  type="button"
                  className="boton boton-suave"
                  aria-label={tr('Base real')}
                  title={tr('Leer una base que ya existe y compararla')}
                  onClick={() => setLeyendo(true)}
                >
                  <IconoMotor motor={motor} />
                  <span className="solo-ancho">{tr('Base real')}</span>
                  {enRevision.aviso && <b title={avisoLargo(enRevision.aviso)}>!</b>}
                </button>
              )}
              {!soloVer && seImporta(motor) && (
                <button
                  type="button"
                  className="boton boton-suave"
                  aria-label={tr('Importar')}
                  title={tr('Dibujar las tablas de un script SQL')}
                  onClick={() => setImportando(true)}
                >
                  <FileInput />
                  <span className="solo-muy-ancho">{tr('Importar')}</span>
                </button>
              )}
              <button
                type="button"
                className="boton boton-suave"
                aria-label={tr('Imagen')}
                title={tr('Descargar el diagrama como imagen')}
                disabled={sinNada}
                onClick={() => setConImagen(true)}
              >
                <ImageDown />
                <span className="solo-muy-ancho">{tr('Imagen')}</span>
              </button>
              <button
                type="button"
                className="boton boton-suave"
                aria-label={tr('Documentar')}
                title={tr('Descargar un documento que explica la base')}
                disabled={!contenido.tablas.length && !contenido.objetos?.length}
                onClick={() => setDocumentando(true)}
              >
                <FileText />
                <span className="solo-ancho">{tr('Documentar')}</span>
              </button>
              {!EN_DEMO && !soloVer && !propuesta && !diagrama.protegido && (
                <button
                  type="button"
                  className="boton boton-suave"
                  aria-label={tr('Proponer un cambio')}
                  title={tr('Trabajar en una copia, para que otra persona la revise antes')}
                  disabled={creandoPropuesta}
                  onClick={() => proponer()}
                >
                  <GitPullRequestArrow />
                  <span className="solo-ancho">{tr('Proponer')}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              className={propuesta ? 'boton boton-suave' : 'boton boton-principal'}
              title={tr('Ver y descargar el script de la base')}
              aria-pressed={vista === 'script'}
              onClick={() => setVista(vista === 'script' ? null : 'script')}
            >
              <CodeXml />
              <span className={propuesta ? 'solo-sin-telefono' : undefined}>{tr('Script')}</span>
            </button>
          </div>
        </header>

        {estado.tipo === 'error' && (
          <div className="editor-aviso" role="alert">
            <p>{tr('No se pudo guardar. {mensaje}', { mensaje: estado.mensaje })}</p>
            <button type="button" className="boton" onClick={guardar}>
              {tr('Reintentar')}
            </button>
          </div>
        )}

        {propuesta && original && (
          <BarraPropuesta
            // Cada copia empieza de nuevo.
            key={diagrama.id}
            id={diagrama.id}
            propuesta={propuesta}
            original={original}
            cambios={cambiosPropuesta}
            revision={() => doc.revision}
            pendiente={documento.pendiente}
            guardar={guardar}
            recargar={recargar}
            alVolver={alVolver}
            estrena={estrena}
            entendido={() => setEstrena(false)}
            deshacer={deshacer}
            verOriginal={verOriginal}
            elegirOriginal={(x) => {
              setAviso('');
              setVerOriginal(x);
            }}
            enFranja={!!objeto}
          />
        )}

        {objeto && (
          <EditorObjeto
            key={objeto.id}
            objeto={objeto}
            destino={abierto ?? NINGUNO}
            problemas={problemas.filter((p) => p.objeto === objeto.id)}
            conPanel={conPanel}
            cerrar={() => setAbierto(null)}
            crear={() => setCreando(true)}
          />
        )}
        {objeto && aviso && (
          <div className="editor-pista pista-suelta">
            <p role="alert">{aviso}</p>
            <button
              type="button"
              className="boton-icono"
              aria-label={tr('Entendido')}
              onClick={() => setAviso('')}
            >
              <X />
            </button>
          </div>
        )}
        {conPanel && !objeto && <Estructura buscar={() => setBuscando(true)} />}
        <div
          className="editor-lienzo"
          ref={lienzo}
          // Sigue ahí debajo, para volver a donde se estaba.
          inert={!!objeto}
          data-tapado={!!objeto || undefined}
          onPointerMove={(e) =>
            gente.mostrar({ cursor: screenToFlowPosition({ x: e.clientX, y: e.clientY }) })
          }
          onPointerLeave={() => gente.mostrar({ cursor: null })}
        >
          <ContextoEditor value={enLienzo}>
            <Lienzo>
              <Cursores />
              {!aviso && aprobada && (
                <Panel position="top-center" className="editor-pista">
                  <p role="status">
                    {[
                      aprobada.quien
                        ? tr('{nombre} aprobó «{titulo}», y ya está en el diagrama.', {
                            nombre: aprobada.quien,
                            titulo: aprobada.titulo,
                          })
                        : tr('«{titulo}» ya está en el diagrama.', { titulo: aprobada.titulo }),
                      !aprobada.enBase && tr('Falta ejecutar su script en la base real.'),
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  </p>
                  {!aprobada.enBase && (
                    <Link className="boton" to={`/propuestas/${aprobada.id}?ver=script`}>
                      {tr('Ver el script')}
                    </Link>
                  )}
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Entendido')}
                    onClick={olvidarAprobada}
                  >
                    <X />
                  </button>
                </Panel>
              )}
              {aviso && (
                <Panel position="top-center" className="editor-pista">
                  <p role="alert">{aviso}</p>
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Entendido')}
                    onClick={() => setAviso('')}
                  >
                    <X />
                  </button>
                </Panel>
              )}
              {!aviso && !aprobada && deLaBase && !leyendo && (
                <Panel position="top-center" className="editor-pista">
                  <p role="status">{avisoLargo(deLaBase)}</p>
                  {!soloVer && (
                    <button type="button" className="boton" onClick={() => setLeyendo(true)}>
                      {tr('Ver')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Ahora no')}
                    title={tr('Ahora no')}
                    onClick={() => setVisto(true)}
                  >
                    <X />
                  </button>
                </Panel>
              )}
              {!soloVer && (
                <Panel position="bottom-center" className="herramientas">
                  <button type="button" className="boton boton-suave" onClick={crearTablaAlCentro}>
                    <Table2 />
                    {tr('Nueva {una}', { una: palabra.una })}
                  </button>
                  <button
                    type="button"
                    className="boton boton-suave"
                    title={
                      motor === 'mongodb'
                        ? tr('Una consulta guardada con su nombre')
                        : tr('Vistas, funciones, procedimientos y triggers')
                    }
                    onClick={() => setCreando(true)}
                  >
                    <Braces />
                    {motor === 'mongodb' ? tr('Nueva vista') : tr('Nuevo objeto')}
                  </button>
                  <button
                    type="button"
                    className="boton boton-suave"
                    title={tr('Agrupa a la vista las {varias} que elijas', {
                      varias: palabra.varias,
                    })}
                    onClick={crearAreaNueva}
                  >
                    <SquareDashed />
                    {tr('Nueva área')}
                  </button>
                  <button type="button" className="boton boton-suave" onClick={crearNotaNueva}>
                    <StickyNote />
                    {tr('Nueva nota')}
                  </button>
                  <button
                    type="button"
                    className="boton boton-suave"
                    title={tr('Acomoda todo sin encimar nada')}
                    disabled={sinNada}
                    onClick={ordenarTodo}
                  >
                    <LayoutDashboard />
                    {tr('Ordenar')}
                  </button>
                </Panel>
              )}
            </Lienzo>
          </ContextoEditor>
          {vacio && soloVer && (
            <section className="comienzo" aria-label={tr('Diagrama vacío')}>
              <h2>{tr('Este diagrama está vacío')}</h2>
              <p>{tr('Todavía no tiene {varias}.', { varias: palabra.varias })}</p>
            </section>
          )}
          {vacio && !soloVer && (
            <Comienzo
              crear={crearTablaAlCentro}
              importar={seImporta(motor) ? () => setImportando(true) : undefined}
              leer={EN_DEMO && motor !== 'sqlite' ? undefined : () => setLeyendo(true)}
              alUsar={() => trasPintar(() => fitView({ maxZoom: 1, padding: '10%' }))}
            />
          )}
        </div>
        {vista && (
          <Salida
            nombre={diagrama.nombre}
            vista={vista}
            problemas={problemas}
            consejos={consejos}
            ver={setVista}
            lectura={lectura}
            modo={modo}
            elegirModo={setModo}
          />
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
          guardarFoto={async (foto) => {
            await lectura.guardar(foto);
            setModo('cambios');
          }}
          alImportar={mostrarNuevas}
        />
      )}
      {leyendo && (
        <BaseReal
          diagrama={deQuien}
          recien={contenido.tablas.length ? null : recien}
          lectura={lectura}
          enRevision={enRevision}
          cerrar={() => setLeyendo(false)}
          importar={() => {
            setLeyendo(false);
            setImportando(true);
          }}
          terminar={(nuevas, trajo) => {
            setLeyendo(false);
            setVisto(true);
            enRevision.cargar().catch(() => {});
            setModo('cambios');
            if (trajo) mostrarNuevas(nuevas);
            setAviso(
              tr('Listo. En Script, «Solo los cambios» lleva la base a como dejes el diagrama.'),
            );
          }}
        />
      )}
      {creando && <NuevoObjeto cerrar={() => setCreando(false)} crear={crearObjetoNuevo} />}
      {documentando && (
        <DialogoDocumentar nombre={diagrama.nombre} cerrar={() => setDocumentando(false)} />
      )}
      {conImagen && <DialogoImagen nombre={diagrama.nombre} cerrar={() => setConImagen(false)} />}
    </ContextoEditor>
  );
}
