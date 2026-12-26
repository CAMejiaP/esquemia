import {
  buscarTabla,
  type Caja,
  cajasDe,
  cajaTabla,
  clavesForaneas,
  conectarCampos,
  contiene,
  envolver,
  esObligatoria,
  esUnica,
  esVacio,
  ladosRelacion,
  moverNodos,
  tablasPuente,
  tipoRelacion,
  tr,
} from '@esquemia/nucleo';
import {
  Background,
  ConnectionMode,
  Controls,
  type EdgeChangeset,
  type FinalConnectionState,
  MiniMap,
  type NodeChangeset,
  ReactFlow,
  useReactFlow,
  ViewportPortal,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Acciones } from './Acciones.tsx';
import { NodoArea, type NodoAreaTipo, NodoNota, type NodoNotaTipo } from './Adornos.tsx';
import { AristaRelacion, type AristaTipo } from './AristaRelacion.tsx';
import { NADA, palabras, useEditor } from './contexto.ts';
import { CONECTOR_TABLA, NodoTabla, type NodoTablaTipo, nombresTipos } from './NodoTabla.tsx';
import { CORTADA, herencias } from './trazo.ts';

type Punto = { x: number; y: number };

type NodoLienzo = NodoTablaTipo | NodoAreaTipo | NodoNotaTipo;

/** Con menos tablas, el mapa solo estorba. */
const TABLAS_CON_MAPA = 8;

/** Todo el diagrama a la vista, sin agrandarlo de más. */
export const ENTERO = { maxZoom: 1, padding: '6%' } as const;

const NODOS = { tabla: NodoTabla, area: NodoArea, nota: NodoNota };
const ARISTAS = { relacion: AristaRelacion };
const etiquetas = () => {
  const ayuda = tr(
    'Enter selecciona, las flechas mueven la tabla, Supr la borra y Escape quita la selección.',
  );
  return {
    'node.a11yDescription.default': ayuda,
    'node.a11yDescription.keyboardDisabled': ayuda,
    'edge.a11yDescription.default': tr('Enter selecciona la línea y Supr la borra.'),
    'node.a11yDescription.ariaLiveMessage': ({ x, y }: Punto) =>
      tr('Tabla movida a {x}, {y}', { x, y }),
    'handle.ariaLabel': tr('Conector'),
    'controls.ariaLabel': tr('Vista'),
    'controls.zoomIn.ariaLabel': tr('Acercar'),
    'controls.zoomOut.ariaLabel': tr('Alejar'),
    'controls.fitView.ariaLabel': tr('Ver todo'),
  };
};

export function Lienzo({ children, conZoom }: { children?: ReactNode; conZoom?: boolean }) {
  const ayudas = useMemo(etiquetas, []);
  const editor = useEditor();
  const {
    motor,
    contenido,
    soloVer,
    vistaPrevia = false,
    pendiente,
    gente,
    aplicar,
    seleccion,
    seleccionar,
    crearTablaEn,
    editar,
    avisar,
    marcas,
  } = editor;
  const { screenToFlowPosition, fitView, getViewport } = useReactFlow();
  // Al abrir o cerrar un panel, lo que se veía entero se sigue viendo entero.
  const caja = useRef<HTMLDivElement>(null);
  const seVeiaEntero = (ancho: number, alto: number) => {
    const { x, y, zoom } = getViewport();
    const todo = envolver([...cajasDe(contenido), ...(contenido.areas ?? [])]);
    return (
      todo.x * zoom + x >= 0 &&
      todo.y * zoom + y >= 0 &&
      (todo.x + todo.ancho) * zoom + x <= ancho &&
      (todo.y + todo.alto) * zoom + y <= alto
    );
  };
  const mirar = useRef(seVeiaEntero);
  mirar.current = seVeiaEntero;
  useEffect(() => {
    if (!caja.current) return;
    let antes: DOMRectReadOnly | undefined;
    const observador = new ResizeObserver(([e]) => {
      const entero = antes && mirar.current(antes.width, antes.height);
      antes = e?.contentRect;
      if (entero) fitView(ENTERO);
    });
    observador.observe(caja.current);
    return () => observador.disconnect();
  }, [fitView]);
  // Mientras se arrastra, la posición vive aquí; al soltar pasa al diagrama como un solo cambio.
  const [arrastre, setArrastre] = useState<Record<string, Punto>>({});
  const ajeno = useSyncExternalStore(gente.escuchar, gente.arrastre);
  useEffect(() => {
    // Al soltar se sigue mostrando hasta que el cambio llegue a los demás, para que no salte atrás.
    if (Object.keys(arrastre).length || !pendiente) gente.mostrar({ arrastre });
  }, [gente, arrastre, pendiente]);
  const [conectando, setConectando] = useState(false);
  const [medidas, setMedidas] = useState<Record<string, { width: number; height: number }>>({});

  const [ajustarAlAbrir] = useState(!esVacio(contenido));

  const foraneas = useMemo(() => clavesForaneas(contenido), [contenido]);
  const { tipos } = contenido;
  const nombres = useMemo(
    () => nombresTipos({ tablas: [], relaciones: [], ...(tipos && { tipos }) }),
    [tipos],
  );
  const tipoAbierto = seleccion.tipo ?? null;

  const comun = (x: { id: string; x: number; y: number }) => ({
    id: x.id,
    position: arrastre[x.id] ?? ajeno[x.id] ?? { x: x.x, y: x.y },
    selected: seleccion.nodos.includes(x.id),
    ...(medidas[x.id] && { measured: medidas[x.id] }),
  });
  const medido = (x: Caja) => ({
    width: x.ancho,
    height: x.alto,
    measured: { width: x.ancho, height: x.alto },
  });
  const nodosTabla = contenido.tablas.map(
    (tabla): NodoTablaTipo => ({
      ...comun(tabla),
      type: 'tabla',
      data: { tabla, foraneas, marcas, nombres, tipoAbierto },
      ariaLabel: `${palabras(motor).Una} ${tabla.nombre}`,
    }),
  );
  const nodos: NodoLienzo[] = [
    ...(contenido.areas ?? []).map(
      (area): NodoAreaTipo => ({
        ...comun(area),
        ...medido(area),
        type: 'area',
        data: { area },
        ariaLabel: tr('Área {nombre}', { nombre: area.nombre }),
        zIndex: -1,
      }),
    ),
    ...nodosTabla,
    ...(contenido.notas ?? []).map(
      (nota): NodoNotaTipo => ({
        ...comun(nota),
        ...medido(nota),
        type: 'nota',
        data: { nota },
        ariaLabel: tr('Nota'),
      }),
    ),
  ];

  const sitios = new Map(nodosTabla.map((n) => [n.id, n.position]));
  const deHerencia = herencias(contenido, (t) => ({ ...cajaTabla(t), ...sitios.get(t.id) }));

  const puentes = useMemo(() => tablasPuente(contenido), [contenido]);
  const izquierda = new Map(nodosTabla.map((n) => [n.id, n.position.x]));
  const aristas = contenido.relaciones.map((r): AristaTipo => {
    const [par] = r.pares;
    const origen = izquierda.get(r.origen) ?? 0;
    const destino = izquierda.get(r.destino) ?? 0;
    const lados = ladosRelacion(origen, destino);
    return {
      id: r.id,
      type: 'relacion',
      source: r.origen,
      target: r.destino,
      sourceHandle: `${par?.origen}:${lados.origen}`,
      targetHandle: `${par?.destino}:${lados.destino}`,
      selected: seleccion.relacion === r.id,
      data: {
        motor,
        tipo: tipoRelacion(contenido, r, puentes),
        unica: esUnica(contenido, r),
        obligatoria: esObligatoria(contenido, r),
        marca: marcas?.get(`relacion:${r.id}`)?.marca,
        resaltada: seleccion.nodos.includes(r.origen) || seleccion.nodos.includes(r.destino),
      },
      ariaLabel: tr('{Union} de {nombre} a {nombre2}', {
        Union: palabras(motor).Union,
        nombre: buscarTabla(contenido, r.origen)?.nombre,
        nombre2: buscarTabla(contenido, r.destino)?.nombre,
      }),
    };
  });

  /** Un área se lleva lo que tiene encima, salvo lo que ya se mueve por su cuenta. */
  const conContenido = (posiciones: Record<string, Punto>) => {
    const todas = { ...posiciones };
    const elementos = cajasDe(contenido);
    for (const area of contenido.areas ?? []) {
      const punto = posiciones[area.id];
      if (!punto) continue;
      for (const e of elementos) {
        if (todas[e.id] || !contiene(area, e)) continue;
        todas[e.id] = { x: e.x + punto.x - area.x, y: e.y + punto.y - area.y };
      }
    }
    return todas;
  };

  const alCambiarNodos = (cambios: NodeChangeset<NodoLienzo>) => {
    const enCurso: Record<string, Punto> = {};
    const soltados: Record<string, Punto> = {};
    const nuevas: typeof medidas = {};
    const eleccion = new Map<string, boolean>();
    // Cambiar el tamaño ya guarda la posición por su cuenta.
    const redimensionados = new Set(
      [...cambios].flatMap((c) =>
        c.type === 'dimensions' && c.resizing !== undefined ? [c.id] : [],
      ),
    );
    for (const cambio of cambios) {
      if ('id' in cambio && redimensionados.has(cambio.id)) continue;
      if (cambio.type === 'position') {
        const punto = cambio.position ?? arrastre[cambio.id];
        if (punto) (cambio.dragging ? enCurso : soltados)[cambio.id] = punto;
      } else if (cambio.type === 'dimensions' && cambio.dimensions) {
        nuevas[cambio.id] = cambio.dimensions;
      } else if (cambio.type === 'select') {
        eleccion.set(cambio.id, cambio.selected);
      }
    }
    if (Object.keys(nuevas).length) setMedidas((m) => ({ ...m, ...nuevas }));
    if (Object.keys(enCurso).length) setArrastre((a) => ({ ...a, ...conContenido(enCurso) }));
    const movidas = Object.fromEntries(
      Object.entries(conContenido(soltados)).map(([id, p]) => [
        id,
        { x: Math.round(p.x), y: Math.round(p.y) },
      ]),
    );
    if (Object.keys(movidas).length) {
      setArrastre({});
      aplicar((c) => {
        const cambia = [...c.tablas, ...(c.areas ?? []), ...(c.notas ?? [])].some((x) => {
          const p = movidas[x.id];
          return p && (p.x !== x.x || p.y !== x.y);
        });
        return cambia ? moverNodos(c, movidas) : c;
      });
    }
    if (eleccion.size) {
      seleccionar((s) => {
        const quedan = s.nodos.filter((id) => !eleccion.has(id));
        const nodos = [...quedan, ...[...eleccion.keys()].filter((id) => eleccion.get(id))];
        return { nodos, relacion: nodos.length ? null : s.relacion };
      });
    }
  };

  const alCambiarAristas = (cambios: EdgeChangeset<AristaTipo>) => {
    for (const cambio of cambios) {
      if (cambio.type !== 'select') continue;
      if (cambio.selected) seleccionar({ nodos: [], relacion: cambio.id });
      else seleccionar((s) => (s.relacion === cambio.id ? { ...s, relacion: null } : s));
    }
  };

  /** Se puede soltar en cualquier parte de una tabla o de un campo, no solo en el conector. */
  const alConectar = (evento: MouseEvent | TouchEvent, estado: FinalConnectionState) => {
    setConectando(false);
    if (!estado.fromNode || !estado.fromHandle) return;
    const punto = 'changedTouches' in evento ? evento.changedTouches[0] : evento;
    if (!punto) return;
    const debajo = document.elementFromPoint(punto.clientX, punto.clientY);
    const hasta =
      debajo?.closest<HTMLElement>('.react-flow__node')?.dataset.id ?? estado.toNode?.id;
    if (!hasta) return;
    if (!buscarTabla(contenido, hasta)) return;
    const desde = estado.fromNode.id;
    const deTabla = estado.fromHandle.id === CONECTOR_TABLA;
    const enCampo =
      debajo?.closest<HTMLElement>('[data-campo]')?.dataset.campo ??
      estado.toHandle?.id?.split(':')[0];

    const campo = estado.fromHandle.id?.split(':')[0] ?? '';
    // De clave a clave casi nunca es lo que se busca: se relacionan las tablas con un campo nuevo.
    const esPk = (tabla: string, id: string | undefined) =>
      buscarTabla(contenido, tabla)?.campos.find((x) => x.id === id)?.pk;
    if (
      deTabla ||
      !enCampo ||
      enCampo === CONECTOR_TABLA ||
      (desde !== hasta && esPk(desde, campo) && esPk(hasta, enCampo))
    ) {
      if (desde !== hasta) editor.relacionar(desde, hasta);
      return;
    }
    if (campo === enCampo) return;
    const antes = new Set(contenido.tablas.flatMap((t) => t.campos.filter((x) => x.unico)));
    const [a, b] = [
      { tabla: desde, campo },
      { tabla: hasta, campo: enCampo },
    ];
    // En MongoDB se arrastra hacia lo referenciado.
    const relacionado =
      motor === 'mongodb' ? conectarCampos(contenido, b, a) : conectarCampos(contenido, a, b);
    if (!relacionado) {
      avisar(tr('Esos campos ya están unidos, o uno es un objeto y no puede guardar la clave.'));
      return;
    }
    aplicar(() => relacionado);
    const relacion = relacionado.relaciones.at(-1);
    seleccionar({ nodos: [], relacion: relacion?.id ?? null });
    const clave = buscarTabla(relacionado, relacion?.destino ?? '')?.campos.find(
      (x) => x.id === relacion?.pares[0]?.destino,
    );
    if (clave?.unico && ![...antes].some((x) => x.id === clave.id)) {
      avisar(
        tr('{nombre} ahora es único: una {union} solo puede apuntar a un campo que no se repita.', {
          nombre: clave.nombre,
          union: palabras(motor).union,
        }),
      );
    }
  };

  return (
    <ReactFlow
      ref={caja}
      // Puede haber dos a la vez, y sus identificadores no deben repetirse.
      id={vistaPrevia ? 'vista-previa' : 'editor'}
      nodesDraggable={!soloVer}
      nodesConnectable={!soloVer}
      nodesFocusable={!vistaPrevia}
      edgesFocusable={!vistaPrevia}
      elementsSelectable={!vistaPrevia}
      nodes={nodos}
      edges={aristas}
      nodeTypes={NODOS}
      edgeTypes={ARISTAS}
      onNodesChange={alCambiarNodos}
      onEdgesChange={alCambiarAristas}
      onConnectStart={() => setConectando(true)}
      onConnectEnd={alConectar}
      className={[soloVer && 'solo-ver', vistaPrevia && 'vista-previa', conectando && 'conectando']
        .filter(Boolean)
        .join(' ')}
      onNodeDoubleClick={(_, nodo) => {
        if (nodo.type !== 'area') editar(nodo.id);
      }}
      onPaneClick={() => seleccionar(NADA)}
      onDoubleClick={(evento) => {
        // Dentro de un área también, y así la tabla nace en ella.
        if (!(evento.target as Element).matches('.react-flow__pane, .area, .area *')) return;
        const p = screenToFlowPosition({ x: evento.clientX, y: evento.clientY });
        crearTablaEn(p.x, p.y);
      }}
      connectionMode={ConnectionMode.Loose}
      zoomOnDoubleClick={false}
      // Si no, las líneas de la tabla elegida pasan por encima de las demás.
      elevateNodesOnSelect={false}
      deleteKeyCode={null}
      minZoom={0.1}
      fitView={ajustarAlAbrir}
      fitViewOptions={ENTERO}
      ariaLabelConfig={ayudas}
    >
      {deHerencia.length > 0 && (
        <ViewportPortal>
          <svg className="herencias" role="img" aria-label={tr('Herencia entre tablas')}>
            {deHerencia.map(({ id, ids, linea, punta }) => (
              <g
                key={id}
                data-resaltada={ids.some((x) => seleccion.nodos.includes(x)) || undefined}
              >
                <path d={linea} strokeDasharray={CORTADA} />
                <path className="punta" d={punta} />
              </g>
            ))}
          </svg>
        </ViewportPortal>
      )}
      <Background gap={20} size={1} color="var(--punto)" />
      {/* Donde no hay línea de estado, el zoom va aquí. */}
      {conZoom && <Controls showInteractive={false} fitViewOptions={ENTERO} />}
      {contenido.tablas.length > TABLAS_CON_MAPA && (
        <MiniMap<NodoLienzo>
          pannable
          zoomable
          ariaLabel={tr('Mapa del diagrama')}
          nodeColor={(n) => (n.type === 'area' ? 'var(--realce)' : 'var(--borde-control)')}
        />
      )}
      {/* Mientras algo se mueve, estorba. */}
      {!Object.keys(arrastre).length && !conectando && <Acciones />}
      {children}
    </ReactFlow>
  );
}
