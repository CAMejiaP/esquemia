import {
  type Area,
  areaDe,
  buscarTabla,
  type Campo,
  CLASES_OBJETO,
  CLASES_TIPO,
  type ClaseObjeto,
  cajaTabla,
  clasesDe,
  nombreClase,
  nombreDeTipo,
  type Objeto,
  rutaCampo,
  type Tabla,
  type TipoPropio,
  tablasPuente,
  tipoRelacion,
  tr,
} from '@esquemia/nucleo';
import {
  ArrowRight,
  ChevronRight,
  ListOrdered,
  type LucideIcon,
  Plus,
  Shapes,
  Spline,
  SquareDashed,
  StickyNote,
  Table2,
} from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { buscar, type Resultado } from './buscar.ts';
import { ICONO_OBJETO, VARIOS } from './clases.ts';
import { NADA, palabras, useEditor } from './contexto.ts';
import { PanelColeccion } from './PanelColeccion.tsx';
import { PanelTabla } from './PanelTabla.tsx';
import { CLASES_DE_TIPO, PanelTipo } from './PanelTipo.tsx';
import { textoDeTipo } from './trazo.ts';

/** Lo que se está escribiendo en un objeto, visto desde la lista. */
export interface EnCodigo {
  /** Las tablas de la consulta en la que está el cursor. */
  usadas: ReadonlySet<string>;
  /** Escribe un campo en el código. Sin esto, los campos solo se leen. */
  insertar?: (tabla: Tabla, campo: Campo) => void;
}

interface Props {
  /** El objeto que se está viendo. Sin él, el diagrama. */
  objeto: Objeto | undefined;
  enCodigo: EnCodigo | null;
  crear: (clase: ClaseObjeto) => void;
  buscador: RefObject<HTMLInputElement | null>;
}

const NINGUNA: ReadonlySet<string> = new Set();

const NUEVO: Record<ClaseObjeto, () => string> = {
  vista: () => tr('Nueva vista'),
  funcion: () => tr('Nueva función'),
  procedimiento: () => tr('Nuevo procedimiento'),
  trigger: () => tr('Nuevo trigger'),
};

/**
 * Todo lo que tiene la base, siempre a la izquierda: las áreas, dentro sus tablas, y dentro de cada tabla
 * sus campos. En el diagrama la tabla abierta se edita aquí; en el código, sus campos se escriben.
 */
export function Estructura({ objeto, enCodigo, crear, buscador }: Props) {
  const { motor, contenido, soloVer, seleccion, ir, abrirObjeto, crearTipo } = useEditor();
  const palabra = palabras(motor);
  const { tablas, relaciones, areas = [], notas = [], objetos = [], tipos = [] } = contenido;
  const [creandoTipo, setCreandoTipo] = useState(false);
  const conTipos = motor === 'postgresql' && (tipos.length > 0 || !soloVer);
  const tipoAbierto = objeto ? null : (seleccion.tipo ?? null);
  const [texto, setTexto] = useState('');
  const [cerrados, setCerrados] = useState<ReadonlySet<string>>(new Set(['relaciones']));
  const alternar = (id: string) =>
    setCerrados((antes) => {
      const ahora = new Set(antes);
      if (!ahora.delete(id)) ahora.add(id);
      return ahora;
    });

  const porArea = Map.groupBy(tablas, (t) => areaDe(areas, cajaTabla(t))?.id ?? '');
  const sueltas = porArea.get('') ?? [];
  const puentes = tablasPuente(contenido);
  const nombre = (id: string) => buscarTabla(contenido, id)?.nombre || tr('Sin nombre');

  // Lo que se elige en el lienzo se ve aquí, aunque su área esté cerrada.
  const [elegida, ...mas] = seleccion.nodos;
  const abierta = mas.length ? undefined : elegida;
  const areaDeTabla = (id: string | undefined) =>
    [...porArea].find(([, ts]) => ts.some((t) => t.id === id))?.[0];
  const suArea = areaDeTabla(abierta);
  const [ultima, setUltima] = useState(abierta);
  const [ultimoTipo, setUltimoTipo] = useState(tipoAbierto);
  if (ultimoTipo !== tipoAbierto) {
    setUltimoTipo(tipoAbierto);
    if (tipoAbierto && cerrados.has('tipos')) alternar('tipos');
  }
  if (ultima !== abierta) {
    setUltima(abierta);
    if (suArea !== undefined && cerrados.has(suArea)) alternar(suArea);
  }

  /** En el código: lo que se abrió o cerró a mano. Lo demás se abre solo, si se usa en la consulta. */
  const [puestas, setPuestas] = useState<ReadonlyMap<string, boolean>>(new Map());
  const usadas = enCodigo?.usadas ?? NINGUNA;

  const elegir = (r: Resultado) => {
    setTexto('');
    const [id] = r.seleccion.nodos;
    if (!objeto || !id || !buscarTabla(contenido, id)) return ir(r.seleccion);
    // Se busca una tabla para escribir lo que tiene: no hace falta dejar el código.
    setPuestas(new Map(puestas).set(id, true));
    const area = areaDeTabla(id);
    if (area !== undefined && cerrados.has(area)) alternar(area);
    requestAnimationFrame(() =>
      document.getElementById(`en-lista-${id}`)?.scrollIntoView({ block: 'center' }),
    );
  };

  const lista = (ts: Tabla[]) => (
    <ul className="estructura-tablas">
      {ts.map((t) => {
        if (!objeto) return <FilaTabla key={t.id} tabla={t} abierta={t.id === abierta} />;
        const vista = puestas.get(t.id) ?? usadas.has(t.id);
        return (
          <FilaDeCodigo
            key={t.id}
            tabla={t}
            usada={usadas.has(t.id)}
            abierta={vista}
            alternar={() => setPuestas(new Map(puestas).set(t.id, !vista))}
            insertar={enCodigo?.insertar}
          />
        );
      })}
    </ul>
  );
  const grupo = (id: string) => ({ abierto: !cerrados.has(id), alternar: () => alternar(id) });

  return (
    <aside className="estructura" aria-label={tr('Estructura')}>
      <Buscar texto={texto} setTexto={setTexto} campo={buscador} elegir={elegir} />
      {!texto.trim() && (
        <div className="estructura-cuerpo">
          {areas.map((a) => (
            <Grupo
              key={a.id}
              area={a}
              titulo={a.nombre || tr('Sin nombre')}
              cuantos={porArea.get(a.id)?.length ?? 0}
              elegido={seleccion.nodos.includes(a.id)}
              elegir={objeto ? undefined : () => ir({ nodos: [a.id], relacion: null })}
              {...grupo(a.id)}
            >
              {porArea.has(a.id) ? (
                lista(porArea.get(a.id) ?? [])
              ) : (
                <p className="nota">
                  {soloVer
                    ? tr('Sin {varias}.', { varias: palabra.varias })
                    : tr('Arrastra aquí tus {varias}.', { varias: palabra.varias })}
                </p>
              )}
            </Grupo>
          ))}

          {(sueltas.length > 0 || areas.length === 0) && (
            <Grupo
              Icono={Table2}
              titulo={
                areas.length ? tr('{Varias} sin área', { Varias: palabra.Varias }) : palabra.Varias
              }
              cuantos={sueltas.length}
              {...grupo('')}
            >
              {sueltas.length ? (
                lista(sueltas)
              ) : (
                <p className="nota">{tr('Aquí verás tus {varias}.', { varias: palabra.varias })}</p>
              )}
            </Grupo>
          )}

          {conTipos && (
            <Grupo
              Icono={Shapes}
              titulo={tr('Tipos')}
              cuantos={tipos.length}
              {...(!soloVer && {
                crear: () => {
                  setCreandoTipo(!creandoTipo);
                  if (cerrados.has('tipos')) alternar('tipos');
                },
                creando: creandoTipo,
                etiquetaCrear: tr('Nuevo tipo'),
              })}
              {...grupo('tipos')}
            >
              {creandoTipo && !soloVer && (
                <div className="nuevo-tipo">
                  {CLASES_TIPO.map((clase) => (
                    <button
                      key={clase}
                      type="button"
                      onClick={() => {
                        setCreandoTipo(false);
                        crearTipo(clase);
                      }}
                    >
                      {tr(CLASES_DE_TIPO[clase].nombre)}
                      <small>{tr(CLASES_DE_TIPO[clase].ejemplo)}</small>
                    </button>
                  ))}
                </div>
              )}
              {tipos.length > 0 && (
                <ul className="estructura-tablas">
                  {tipos.map((t) => (
                    <FilaTipo key={t.id} tipo={t} abierto={t.id === tipoAbierto} />
                  ))}
                </ul>
              )}
            </Grupo>
          )}

          {relaciones.length > 0 && (
            <Grupo
              Icono={Spline}
              titulo={palabra.Uniones}
              cuantos={relaciones.length}
              {...grupo('relaciones')}
            >
              <ul className="indice">
                {relaciones.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-current={seleccion.relacion === r.id || undefined}
                      onClick={() => ir({ nodos: [], relacion: r.id })}
                    >
                      <code>{nombre(r.origen)}</code>
                      <ArrowRight aria-label={tr('a')} />
                      <code>{nombre(r.destino)}</code>
                      <small>{textoDeTipo(motor, tipoRelacion(contenido, r, puentes))}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </Grupo>
          )}

          {CLASES_OBJETO.map((clase) => {
            const suyos = objetos.filter((o) => o.clase === clase);
            const seCrea = !soloVer && clasesDe(motor).includes(clase);
            return (
              (suyos.length > 0 || seCrea) && (
                <Grupo
                  key={clase}
                  Icono={ICONO_OBJETO[clase]}
                  titulo={tr(VARIOS[clase])}
                  cuantos={suyos.length}
                  {...(seCrea && { crear: () => crear(clase), etiquetaCrear: NUEVO[clase]() })}
                  {...grupo(clase)}
                >
                  <ul className="indice">
                    {suyos.map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          aria-current={o.id === objeto?.id || undefined}
                          onClick={() => abrirObjeto(o.id)}
                        >
                          <code>{o.nombre || nombreClase(o.clase)}</code>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Grupo>
              )
            );
          })}

          {notas.length > 0 && (
            <Grupo
              Icono={StickyNote}
              titulo={tr('Notas')}
              cuantos={notas.length}
              {...grupo('notas')}
            >
              <ul className="indice">
                {notas.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      aria-current={seleccion.nodos.includes(n.id) || undefined}
                      onClick={() => ir({ nodos: [n.id], relacion: null })}
                    >
                      <span>{n.texto || tr('Nota vacía')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Grupo>
          )}
        </div>
      )}
      <Tirador />
    </aside>
  );
}

interface PropsBuscar {
  texto: string;
  setTexto: (texto: string) => void;
  campo: Props['buscador'];
  elegir: (r: Resultado) => void;
}

const alaVista = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' });

/** Encuentra una tabla, un campo, un área, una nota o un objeto. Mientras se busca, tapa la lista. */
function Buscar({ texto, setTexto, campo, elegir }: PropsBuscar) {
  const { motor, contenido } = useEditor();
  const [activo, setActivo] = useState(0);
  const { una, Una } = palabras(motor);
  const buscado = texto.trim();
  const resultados = buscado ? buscar(contenido, texto, Una) : [];
  return (
    <>
      <form
        className="estructura-buscar"
        onSubmit={(e) => {
          e.preventDefault();
          const r = resultados[activo];
          if (r) elegir(r);
        }}
      >
        <input
          ref={campo}
          type="text"
          aria-label={tr('Buscar')}
          title="Ctrl+K"
          placeholder={tr('Buscar {una} u objeto', { una })}
          autoComplete="off"
          spellCheck={false}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setActivo(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              if (texto) setTexto('');
              else e.currentTarget.blur();
              return;
            }
            const paso = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!paso || !resultados.length) return;
            e.preventDefault();
            setActivo((activo + paso + resultados.length) % resultados.length);
          }}
        />
      </form>
      {buscado && (
        <div className="estructura-cuerpo">
          <ul className="indice resultados">
            {resultados.map((r, i) => (
              <li key={r.clave}>
                <button
                  type="button"
                  aria-current={i === activo || undefined}
                  ref={i === activo ? alaVista : undefined}
                  onClick={() => elegir(r)}
                >
                  <code>{r.titulo || tr('Sin nombre')}</code>
                  <small>{r.detalle}</small>
                </button>
              </li>
            ))}
          </ul>
          {resultados.length === 0 && (
            <p role="status" className="nota">
              {tr('Nada coincide con la búsqueda.')}
            </p>
          )}
        </div>
      )}
    </>
  );
}

const GUARDADO = 'esquemia-ancho-lista';
const ANCHO = 296;
const MINIMO = 220;
const MAXIMO = 520;

const entre = (n: number) => Math.round(Math.max(MINIMO, Math.min(MAXIMO, n)));

/** El borde de la lista: se arrastra para verla más ancha o más angosta. */
function Tirador() {
  const [ancho, setAncho] = useState(() => {
    try {
      return entre(Number(localStorage.getItem(GUARDADO)) || ANCHO);
    } catch {
      return ANCHO;
    }
  });
  const tirador = useRef<HTMLHRElement>(null);
  useEffect(() => {
    tirador.current?.parentElement?.style.setProperty('--ancho-lista', `${ancho}px`);
  }, [ancho]);
  const poner = (n: number) => {
    const nuevo = entre(n);
    setAncho(nuevo);
    try {
      localStorage.setItem(GUARDADO, String(nuevo));
    } catch {
      // Sin permiso para guardar, vale hasta cerrar la página.
    }
  };
  return (
    <hr
      ref={tirador}
      className="tirador"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={tr('Ancho de la lista')}
      aria-valuenow={ancho}
      aria-valuemin={MINIMO}
      aria-valuemax={MAXIMO}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) poner(e.clientX);
      }}
      onDoubleClick={() => poner(ANCHO)}
      onKeyDown={(e) => {
        const paso = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (!paso) return;
        e.preventDefault();
        poner(ancho + paso);
      }}
    />
  );
}

interface PropsGrupo {
  titulo: string;
  cuantos: number;
  abierto: boolean;
  alternar: () => void;
  Icono?: LucideIcon;
  /** Las áreas también se pueden elegir. */
  area?: Area;
  elegido?: boolean;
  elegir?: (() => void) | undefined;
  crear?: () => void;
  etiquetaCrear?: string;
  /** Si ya se está eligiendo qué crear. */
  creando?: boolean;
  children: ReactNode;
}

function Grupo(props: PropsGrupo) {
  const { titulo, cuantos, abierto, alternar, crear, children, Icono = SquareDashed } = props;
  return (
    <section className="grupo">
      <h3 aria-current={props.elegido || undefined}>
        <button
          type="button"
          className="grupo-abrir"
          aria-expanded={abierto}
          aria-label={`${abierto ? tr('Cerrar') : tr('Abrir')} ${titulo}`}
          onClick={alternar}
        >
          <Icono />
          <ChevronRight />
        </button>
        <button
          type="button"
          className="grupo-titulo"
          title={props.elegir && tr('Elegir el área en el lienzo')}
          onClick={props.elegir ?? alternar}
        >
          <span>{titulo}</span>
          {(cuantos > 0 || !crear) && <small>{cuantos}</small>}
        </button>
        {crear && (
          <button
            type="button"
            className="boton-icono"
            aria-label={props.etiquetaCrear}
            title={props.etiquetaCrear}
            aria-expanded={props.creando}
            onClick={crear}
          >
            <Plus />
          </button>
        )}
      </h3>
      {abierto && children}
    </section>
  );
}

/** Lleva a la vista lo que se abre en la lista. */
function useALaVista(abierta: boolean) {
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const e = fila.current;
    const panel = e?.closest('.estructura-cuerpo');
    if (!abierta || !e || !panel) return;
    const alto = e.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    // Si ya se ve arriba, moverla solo distrae.
    if (alto < 0 || alto > panel.clientHeight / 2) e.scrollIntoView({ block: 'start' });
  }, [abierta]);
  return fila;
}

function FilaTipo({ tipo: t, abierto }: { tipo: TipoPropio; abierto: boolean }) {
  const { soloVer, seleccionar, ir } = useEditor();
  const fila = useALaVista(abierto);
  return (
    <li ref={fila} data-abierta={abierto || undefined}>
      <button
        type="button"
        className="fila-tabla"
        aria-expanded={abierto}
        aria-current={abierto || undefined}
        onClick={() =>
          abierto ? seleccionar(NADA) : ir({ nodos: [], relacion: null, tipo: t.id })
        }
      >
        <code>{t.nombre || tr('Sin nombre')}</code>
        <small>{tr(CLASES_DE_TIPO[t.clase].corto)}</small>
      </button>
      {abierto && (
        <div className="propiedades" data-solo-ver={soloVer || undefined}>
          <PanelTipo tipo={t} />
        </div>
      )}
    </li>
  );
}

function FilaTabla({ tabla: t, abierta }: { tabla: Tabla; abierta: boolean }) {
  const { motor, soloVer, seleccion, seleccionar, ir } = useEditor();
  const fila = useALaVista(abierta);
  return (
    <li ref={fila} data-abierta={abierta || undefined}>
      <button
        type="button"
        className="fila-tabla"
        aria-expanded={abierta}
        aria-current={seleccion.nodos.includes(t.id) || undefined}
        onClick={() => (abierta ? seleccionar(NADA) : ir({ nodos: [t.id], relacion: null }))}
      >
        <code>{t.nombre || tr('Sin nombre')}</code>
        <small title={tr('Campos')}>{t.campos.length}</small>
      </button>
      {abierta && (
        <div className="propiedades" data-solo-ver={soloVer || undefined}>
          {motor === 'mongodb' ? <PanelColeccion coleccion={t} /> : <PanelTabla tabla={t} />}
        </div>
      )}
    </li>
  );
}

interface PropsDeCodigo {
  tabla: Tabla;
  usada: boolean;
  abierta: boolean;
  alternar: () => void;
  insertar: EnCodigo['insertar'];
}

/** Una tabla mientras se escribe un objeto: sus campos se escriben con un clic. */
function FilaDeCodigo({ tabla: t, usada, abierta, alternar, insertar }: PropsDeCodigo) {
  const { soloVer, contenido } = useEditor();
  const ruta = (x: Campo) => rutaCampo(t.campos, x);
  return (
    <li id={`en-lista-${t.id}`} data-abierta={abierta || undefined}>
      <button
        type="button"
        className="fila-tabla"
        aria-expanded={abierta}
        data-usada={usada || undefined}
        title={usada ? tr('La usa la consulta en la que estás') : undefined}
        onClick={alternar}
      >
        <code>{t.nombre || tr('Sin nombre')}</code>
        <small title={tr('Campos')}>{t.campos.length}</small>
      </button>
      {abierta && (
        <ul className="fila-campos">
          {t.campos.map((x) => {
            const partes = (
              <>
                <code>{ruta(x) || tr('sin nombre')}</code>
                <small>{nombreDeTipo(contenido, x) ?? x.tipo}</small>
              </>
            );
            return (
              <li key={x.id} data-clave={x.pk ? 'pk' : undefined}>
                {insertar && !soloVer && x.nombre ? (
                  <button
                    type="button"
                    title={tr('Escribirlo donde está el cursor')}
                    // El cursor del código no se pierde.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertar(t, x)}
                  >
                    {partes}
                  </button>
                ) : (
                  <span>{partes}</span>
                )}
              </li>
            );
          })}
          {t.indices.map((i) => (
            <li key={i.id}>
              <span title={i.unico ? tr('Índice único') : tr('Índice')}>
                <ListOrdered aria-hidden="true" />
                <code>{i.nombre || tr('Índice')}</code>
                <small>
                  {i.campos
                    .flatMap((id) => t.campos.find((x) => x.id === id) ?? [])
                    .map(ruta)
                    .join(', ')}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
