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
  type ClaseObjeto,
  type ClaseTipo,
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
  crearTipo,
  type Diagrama,
  diferencia,
  envolver,
  estaCallado,
  esVacio,
  type FotoBase,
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
import { Panel as Encima, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import {
  CodeXml,
  FileInput,
  FileText,
  FolderOpen,
  GitCompareArrows,
  History,
  LayoutDashboard,
  PanelLeft,
  Plus,
  Redo2,
  Share,
  ShieldCheck,
  SquareDashed,
  StickyNote,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { avisoLargo } from '../componentes/avisoBase.ts';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Marca } from '../componentes/Marca.tsx';
import { Menu } from '../componentes/Menu.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { olvidarLectura, verLectura } from '../conexiones/lectura.ts';
import { useCambiosPropuesta } from '../propuestas/useCambiosPropuesta.ts';
import { useSesion } from '../sesion.tsx';
import type { Aprobada } from '../useAbierto.ts';
import { BaseReal } from './BaseReal.tsx';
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
import { DialogoExportar } from './DialogoExportar.tsx';
import { DialogoImportar } from './DialogoImportar.tsx';
import { EditorObjeto } from './EditorObjeto.tsx';
import { type EnCodigo, Estructura } from './Estructura.tsx';
import { Historial } from './Historial.tsx';
import { LineaEstado } from './LineaEstado.tsx';
import { NuevoObjeto } from './NuevoObjeto.tsx';
import { ordenar } from './ordenar.ts';
import { PanelAvisos } from './PanelAvisos.tsx';
import { PanelBase } from './PanelBase.tsx';
import { ComoVaEnLinea, PanelCambios } from './PanelCambios.tsx';
import { PanelDetalles } from './PanelDetalles.tsx';
import { Pestanas } from './Pestanas.tsx';
import { EstaProtegido, Proteccion } from './Proteccion.tsx';
import './editor.css';
import { ENTERO, Lienzo } from './Lienzo.tsx';
import { type ModoScript, Salida } from './Salida.tsx';
import { useEnVivo } from './useEnVivo.ts';
import { useFoto } from './useFoto.ts';
import { usePorRevisar } from './usePorRevisar.ts';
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

/** Lo que se está viendo a la derecha: una cosa a la vez. */
type Panel = 'cambios' | 'avisos' | 'base' | 'detalles';

/** Leyendo la base real, quizá para comparar lo que ya se leyó al revisarla. */
interface Leyendo {
  revisada?: { foto: FotoBase; conexion: number | null };
}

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
  const proponer = async () => {
    try {
      if (!(await guardar())) return;
      const { id } = await pedir<{ id: number }>('POST', `/diagramas/${diagrama.id}/propuestas`);
      navegar(`/diagramas/${id}`, { state: { propone: true } });
    } catch (e) {
      setAviso((e as Error).message);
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
  const [conScript, setConScript] = useState(false);
  const diferido = useDeferredValue(contenido);
  const problemas = useMemo(() => revisar(motor, diferido), [motor, diferido]);
  const [exportando, setExportando] = useState(false);
  const [documentando, setDocumentando] = useState(false);
  /** Abierto, y en qué versión empieza. */
  const [historial, setHistorial] = useState<{ version?: number | undefined } | null>(null);
  const [protegiendo, setProtegiendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [recien] = useState(() => verLectura(diagrama.id));
  const [leyendo, setLeyendo] = useState<Leyendo | null>(recien ? {} : null);
  useEffect(() => {
    olvidarLectura(diagrama.id);
  }, [diagrama.id]);
  const lectura = useFoto(deQuien.id);
  const enRevision = useRevision(
    deQuien.id,
    motor,
    guardar,
    !propuesta || !!original,
    `${(original ?? diagrama).revision} ${!!propuesta}`,
  );
  const [visto, setVisto] = useState(false);
  const deLaBase = !visto && enRevision.aviso;
  const consejos = useMemo(
    () => aconsejar(motor, diferido, lectura.foto),
    [motor, diferido, lectura.foto],
  );
  const { porRevisar, mirar } = usePorRevisar(diagrama.proyecto.id, deQuien.id);
  const [panel, setPanel] = useState<Panel | null>(useLocation().state?.propone ? 'cambios' : null);
  const abrirPanel = (cual: Panel) => {
    if (cual === 'cambios') mirar();
    setPanel(cual);
    trasPintar(() => alCambiarSitio.current());
  };
  const alternarPanel = (cual: Panel) => (panel === cual ? setPanel(null) : abrirPanel(cual));
  // Le pidieron corregirla: lo primero es ver qué.
  const corregir = !!propuesta?.corregir;
  useEffect(() => {
    if (corregir) setPanel('cambios');
  }, [corregir]);
  const vivos = consejos.filter((x) => !estaCallado(diferido, x));
  const [modo, setModo] = useState<ModoScript>('todo');
  const [conPanel, setConPanel] = useState(() => matchMedia('(width >= 64rem)').matches);
  /** Los objetos abiertos, en el orden en que se abrieron. */
  const [pestanas, setPestanas] = useState<string[]>([]);
  /** El que se está viendo. Nulo en el diagrama. */
  const [abierto, setAbierto] = useState<{ id: string; linea?: number } | null>(null);
  const [creando, setCreando] = useState<ClaseObjeto | null>(null);
  const [enCodigo, setEnCodigo] = useState<EnCodigo | null>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const objetoDe = (id: string | undefined) => contenido.objetos?.find((o) => o.id === id);
  const objeto = objetoDe(abierto?.id);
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
      tipo: contenido.tipos?.some((t) => t.id === elegido.tipo) ? (elegido.tipo ?? null) : null,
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
    setPestanas((antes) => (antes.includes(id) ? antes : [...antes, id]));
    setAbierto({ id, ...(linea && { linea }) });
  };
  /** Al cerrar la que se ve, queda la de al lado. */
  const cerrarObjeto = (id: string) => {
    const vivas = pestanas.filter(objetoDe);
    const quedan = vivas.filter((x) => x !== id);
    if (abierto?.id === id) {
      const vecina = quedan[Math.min(vivas.indexOf(id), quedan.length - 1)];
      setAbierto(vecina ? { id: vecina } : null);
    }
    setPestanas(quedan);
  };

  const editar = (id: string, tabla = !!buscarTabla(contenido, id)) => {
    if (objetoDe(id)) return abrirObjeto(id);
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

  const crearTipoNuevo = (clase: ClaseTipo) => {
    const id = crearId();
    aplicar((c) => crearTipo(c, clase, id));
    setAbierto(null);
    seleccionar({ ...NADA, tipo: id });
    setNueva(id);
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
    setCreando(null);
    abrirObjeto(o.id);
    // Lo primero es decir de qué tabla es, o qué recibe.
    if (matchMedia('(width >= 50rem)').matches) setPanel('detalles');
  };

  const ordenarTodo = () => {
    aplicar(ordenar);
    fitView(ENTERO);
  };

  const volverA = (version: ContenidoDiagrama, cual: string) => {
    separar();
    aplicar(() => version);
    seleccionar(NADA);
    setHistorial(null);
    setAviso(tr('Volviste a la versión «{cual}». Lo que tenías sigue en el historial.', { cual }));
    trasPintar(() => fitView(ENTERO));
  };

  /** Enseña las tablas recién dibujadas, o todo si no hay ninguna nueva. */
  const mostrarNuevas = (ids: string[]) => {
    seleccionar(NADA);
    trasPintar(() =>
      fitView({
        ...(ids.length && { nodes: ids.map((id) => ({ id })) }),
        ...ENTERO,
      }),
    );
  };

  const ir = (s: Seleccion) => {
    const [solo] = s.nodos;
    // Una vista o una función no están en el lienzo.
    if (solo && objetoDe(solo)) return abrirObjeto(solo);
    setAbierto(null);
    seleccionar(s);
    // Un tipo tampoco: se edita en la lista.
    if (s.tipo) return setConPanel(true);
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
    const y = mover(inicio.y, fin.y, marco.top + 24, marco.bottom - 24);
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
      setConPanel(true);
      requestAnimationFrame(() => {
        buscador.current?.focus();
        buscador.current?.select();
      });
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
    crearTipo: crearTipoNuevo,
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

  const esDueno = deQuien.rol === 'dueno';
  const { conexiones } = useSesion();
  const proponeAMano = !EN_DEMO && !soloVer && !propuesta && !diagrama.protegido;
  const { revision } = enRevision;
  const deBase = revision && (revision.conexion || revision.diaria) ? revision : null;
  const sinAplicar = cambiosPropuesta.cambios.length || (cambiosPropuesta.vacia ? 0 : 1);
  const cuantosCambios = sinAplicar + porRevisar.length;
  // Los detalles son de un objeto: en el diagrama no hay de qué.
  const aLaDerecha =
    (panel === 'detalles' && !objeto) || (panel === 'base' && !deBase) ? null : panel;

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
            className="boton-icono solo-telefono"
            aria-label={tr('Panel de estructura')}
            aria-pressed={conPanel}
            onClick={() => setConPanel(!conPanel)}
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
            {deQuien.protegido && <EstaProtegido />}
          </div>
          <div className="editor-acciones">
            <AquiAhora gente={gente} />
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
                <span className="separador" />
              </>
            )}
            <button
              type="button"
              className="boton boton-suave"
              title={tr('Lo que falta aplicar, lo que te toca revisar y las versiones')}
              aria-pressed={panel === 'cambios'}
              onClick={() => alternarPanel('cambios')}
            >
              <GitCompareArrows />
              <span className="solo-sin-telefono">{tr('Cambios')}</span>
              {cuantosCambios > 0 && <b className="atento">{cuantosCambios}</b>}
            </button>
            <button
              type="button"
              className="boton boton-principal"
              title={tr('Ver y descargar el script de la base')}
              aria-pressed={conScript}
              onClick={() => setConScript(!conScript)}
            >
              <CodeXml />
              {tr('Script')}
            </button>
            <Menu etiqueta={tr('Más opciones')}>
              {/* Arriba no cabe el nombre del proyecto. */}
              <Link to={`/proyectos/${diagrama.proyecto.id}`} className="solo-telefono">
                <FolderOpen />
                {tr('Volver al proyecto')}
              </Link>
              <button type="button" onClick={() => setHistorial({})}>
                <History />
                {tr('Historial de versiones')}
              </button>
              {!soloVer && seImporta(motor) && (
                <button type="button" onClick={() => setImportando(true)}>
                  <FileInput />
                  {tr('Importar un script SQL')}
                </button>
              )}
              {!EN_DEMO && esDueno && (!propuesta || original) && (
                <button type="button" onClick={() => setProtegiendo(true)}>
                  <ShieldCheck />
                  {tr('Aprobación de cambios')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setConPanel(!conPanel);
                  trasPintar(() => alCambiarSitio.current());
                }}
              >
                <PanelLeft />
                {conPanel ? tr('Ocultar la lista') : tr('Mostrar la lista')}
              </button>
              <hr />
              <button
                type="button"
                disabled={!contenido.tablas.length && !contenido.objetos?.length}
                onClick={() => setDocumentando(true)}
              >
                <FileText />
                {tr('Generar documentación')}
              </button>
              <button type="button" disabled={vacio} onClick={() => setExportando(true)}>
                <Share />
                {tr('Exportar')}
              </button>
            </Menu>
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

        {conPanel && (
          <Estructura objeto={objeto} enCodigo={enCodigo} crear={setCreando} buscador={buscador} />
        )}
        <main className="editor-centro">
          <Pestanas
            abiertos={pestanas.flatMap((id) => objetoDe(id) ?? [])}
            activo={objeto?.id}
            ver={(id) => (id ? abrirObjeto(id) : setAbierto(null))}
            cerrar={cerrarObjeto}
          >
            {original && (
              <fieldset className="modos">
                <legend className="oculto">{tr('Qué se ve')}</legend>
                {[true, false].map((x) => (
                  <label key={String(x)}>
                    <input
                      type="radio"
                      name="que-se-ve"
                      checked={verOriginal === x}
                      onChange={() => {
                        setAviso('');
                        setVerOriginal(x);
                      }}
                    />
                    {x ? tr('Original') : tr('Con los cambios')}
                  </label>
                ))}
              </fieldset>
            )}
            {!objeto && !soloVer && (
              <>
                <button
                  type="button"
                  className="boton boton-suave"
                  aria-label={tr('Nueva {una}', { una: palabra.una })}
                  title={tr('O haz doble clic en el lienzo')}
                  onClick={crearTablaAlCentro}
                >
                  <Plus />
                  <span className="solo-sin-telefono">{palabra.Una}</span>
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Nueva área')}
                  title={tr('Nueva área: agrupa a la vista las {varias} que elijas', {
                    varias: palabra.varias,
                  })}
                  onClick={crearAreaNueva}
                >
                  <SquareDashed />
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Nueva nota')}
                  title={tr('Nueva nota')}
                  onClick={crearNotaNueva}
                >
                  <StickyNote />
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Ordenar')}
                  title={tr('Ordenar: acomoda todo sin encimar nada')}
                  disabled={sinNada}
                  onClick={ordenarTodo}
                >
                  <LayoutDashboard />
                </button>
              </>
            )}
          </Pestanas>
          <div className="editor-hoja">
            {objeto && (
              <EditorObjeto
                key={objeto.id}
                objeto={objeto}
                destino={abierto ?? NINGUNO}
                problemas={problemas.filter((p) => p.objeto === objeto.id)}
                alUsar={setEnCodigo}
                conDetalles={panel === 'detalles'}
                verDetalles={() => alternarPanel('detalles')}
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
                    <Encima position="top-center" className="editor-pista">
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
                    </Encima>
                  )}
                  {aviso && (
                    <Encima position="top-center" className="editor-pista">
                      <p role="alert">{aviso}</p>
                      <button
                        type="button"
                        className="boton-icono"
                        aria-label={tr('Entendido')}
                        onClick={() => setAviso('')}
                      >
                        <X />
                      </button>
                    </Encima>
                  )}
                  {!aviso && !aprobada && deLaBase && !leyendo && (
                    <Encima position="top-center" className="editor-pista">
                      <p role="status">{avisoLargo(deLaBase)}</p>
                      {!soloVer && (
                        <button
                          type="button"
                          className="boton"
                          onClick={() => (deBase ? abrirPanel('base') : setLeyendo({}))}
                        >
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
                    </Encima>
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
                  leer={!conexiones && motor !== 'sqlite' ? undefined : () => setLeyendo({})}
                  alUsar={() => trasPintar(() => fitView(ENTERO))}
                />
              )}
            </div>
          </div>
          {conScript && (
            <Salida
              nombre={diagrama.nombre}
              problemas={problemas}
              cerrar={() => setConScript(false)}
              verAvisos={() => abrirPanel('avisos')}
              lectura={lectura}
              modo={modo}
              elegirModo={setModo}
            />
          )}
        </main>

        <PanelCambios
          // Cada copia empieza de nuevo.
          key={diagrama.id}
          propuesta={propuesta}
          original={original}
          protegido={!!diagrama.protegido}
          cambios={cambiosPropuesta}
          porRevisar={porRevisar}
          revision={() => doc.revision}
          pendiente={documento.pendiente}
          guardar={guardar}
          recargar={recargar}
          alVolver={alVolver}
          verOriginal={verOriginal}
          abierto={aLaDerecha === 'cambios'}
          abrir={() => {
            setEstrena(false);
            abrirPanel('cambios');
          }}
          cerrar={() => setPanel(null)}
          estrena={estrena}
          entendido={() => setEstrena(false)}
          deshacer={deshacer}
          proponer={proponeAMano ? proponer : undefined}
          verHistorial={(version) => setHistorial({ version })}
        />
        {aLaDerecha === 'avisos' && (
          <PanelAvisos
            problemas={problemas}
            consejos={consejos}
            lectura={lectura}
            cerrar={() => setPanel(null)}
          />
        )}
        {aLaDerecha === 'base' && deBase && (
          <PanelBase
            diagrama={deQuien.id}
            motor={motor}
            revision={deBase}
            en={enRevision}
            cerrar={() => setPanel(null)}
            comparar={(foto, conexion) => setLeyendo({ revisada: { foto, conexion } })}
            cambiar={() => setLeyendo({})}
          />
        )}
        {aLaDerecha === 'detalles' && objeto && (
          <PanelDetalles key={objeto.id} objeto={objeto} cerrar={() => setPanel(null)} />
        )}

        <LineaEstado
          estado={estado}
          soloVer={verOriginal ? 'original' : soloVer ? 'lector' : null}
          enCopia={!!propuesta}
          problemas={problemas}
          consejos={vivos}
          verAvisos={() => alternarPanel('avisos')}
          enRevision={enRevision}
          verBase={soloVer ? undefined : () => (deBase ? alternarPanel('base') : setLeyendo({}))}
          conZoom={!objeto}
        >
          {propuesta && original && !cambiosPropuesta.vacia && (
            <ComoVaEnLinea
              propuesta={propuesta}
              choca={cambiosPropuesta.choca}
              ver={() => abrirPanel('cambios')}
            />
          )}
        </LineaEstado>
      </div>
      {historial && (
        <Historial
          id={diagrama.id}
          inicial={historial.version}
          guardar={guardar}
          volverA={volverA}
          cerrar={() => setHistorial(null)}
        />
      )}
      {protegiendo && (
        <Proteccion
          diagrama={deQuien}
          recargar={recargar}
          guardar={guardar}
          cerrar={() => setProtegiendo(false)}
        />
      )}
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
          revisada={leyendo.revisada}
          lectura={lectura}
          enRevision={enRevision}
          cerrar={() => setLeyendo(null)}
          importar={() => {
            setLeyendo(null);
            setImportando(true);
          }}
          terminar={(nuevas, trajo) => {
            setLeyendo(null);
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
      {creando && (
        <NuevoObjeto inicial={creando} cerrar={() => setCreando(null)} crear={crearObjetoNuevo} />
      )}
      {documentando && (
        <DialogoDocumentar nombre={diagrama.nombre} cerrar={() => setDocumentando(false)} />
      )}
      {exportando && (
        <DialogoExportar nombre={diagrama.nombre} cerrar={() => setExportando(false)} />
      )}
    </ContextoEditor>
  );
}
