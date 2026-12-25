import {
  type Area,
  areaDe,
  buscarTabla,
  CLASES_OBJETO,
  cajaTabla,
  type Tabla,
  tablasPuente,
  tipoRelacion,
  tr,
} from '@esquemia/nucleo';
import {
  ArrowRight,
  ChevronRight,
  type LucideIcon,
  Search,
  Spline,
  SquareDashed,
  StickyNote,
  Table2,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ICONO_OBJETO, VARIOS } from './clases.ts';
import { NADA, palabras, useEditor } from './contexto.ts';
import { PanelColeccion } from './PanelColeccion.tsx';
import { PanelTabla } from './PanelTabla.tsx';
import { diseno } from './trazo.ts';

/** Todo el diagrama en un panel: las áreas, dentro sus tablas, y dentro de cada tabla sus campos. */
export function Estructura({ buscar }: { buscar: () => void }) {
  const { motor, contenido, soloVer, seleccion, ir, crearArea, abrirObjeto } = useEditor();
  const palabra = palabras(motor);
  const { tablas, relaciones, areas = [], notas = [], objetos = [] } = contenido;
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
  const suArea = [...porArea].find(([, ts]) => ts.some((t) => t.id === abierta))?.[0];
  const [ultima, setUltima] = useState(abierta);
  if (ultima !== abierta) {
    setUltima(abierta);
    if (suArea !== undefined && cerrados.has(suArea)) alternar(suArea);
  }

  const lista = (ts: Tabla[]) => (
    <ul className="estructura-tablas">
      {ts.map((t) => (
        <FilaTabla key={t.id} tabla={t} abierta={t.id === abierta} />
      ))}
    </ul>
  );
  const grupo = (id: string) => ({ abierto: !cerrados.has(id), alternar: () => alternar(id) });

  return (
    <aside className="estructura" aria-label={tr('Estructura')}>
      <header>
        <h2>{tr('Estructura')}</h2>
        <button type="button" className="lista-buscar" title="Ctrl+K" onClick={buscar}>
          <Search />
          {tr('Buscar')}
          <kbd>Ctrl K</kbd>
        </button>
      </header>

      {areas.map((a) => (
        <Grupo
          key={a.id}
          area={a}
          titulo={a.nombre || tr('Sin nombre')}
          cuantos={porArea.get(a.id)?.length ?? 0}
          elegido={seleccion.nodos.includes(a.id)}
          elegir={() => ir({ nodos: [a.id], relacion: null })}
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
      {areas.length === 0 && !soloVer && (
        <button type="button" className="estructura-sin-areas" onClick={crearArea}>
          <SquareDashed />
          <span>
            <strong>{tr('Crear un área')}</strong>
            <small>{tr('Agrupa las {varias} de un mismo tema', { varias: palabra.varias })}</small>
          </span>
        </button>
      )}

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

      {relaciones.length > 0 && (
        <Grupo
          Icono={Spline}
          titulo={palabra.Uniones}
          cuantos={relaciones.length}
          {...grupo('relaciones')}
        >
          <ul className="indice">
            {relaciones.map((r) => {
              const { color, texto } = diseno(motor, tipoRelacion(contenido, r, puentes));
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={seleccion.relacion === r.id || undefined}
                    onClick={() => ir({ nodos: [], relacion: r.id })}
                  >
                    <code>{nombre(r.origen)}</code>
                    <ArrowRight aria-label={tr('a')} />
                    <code>{nombre(r.destino)}</code>
                    <small className="tipo-relacion" data-color={color}>
                      {texto}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
        </Grupo>
      )}

      {CLASES_OBJETO.map((clase) => {
        const suyos = objetos.filter((o) => o.clase === clase);
        return (
          suyos.length > 0 && (
            <Grupo
              key={clase}
              Icono={ICONO_OBJETO[clase]}
              titulo={tr(VARIOS[clase])}
              cuantos={suyos.length}
              {...grupo(clase)}
            >
              <ul className="indice">
                {suyos.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      aria-current={seleccion.nodos.includes(o.id) || undefined}
                      onClick={() => abrirObjeto(o.id)}
                    >
                      <code>{o.nombre || tr('Sin nombre')}</code>
                    </button>
                  </li>
                ))}
              </ul>
            </Grupo>
          )
        );
      })}

      {notas.length > 0 && (
        <Grupo Icono={StickyNote} titulo={tr('Notas')} cuantos={notas.length} {...grupo('notas')}>
          <ul className="indice">
            {notas.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  data-color={n.color}
                  aria-current={seleccion.nodos.includes(n.id) || undefined}
                  onClick={() => ir({ nodos: [n.id], relacion: null })}
                >
                  <i className="punto" />
                  <span>{n.texto || tr('Nota vacía')}</span>
                </button>
              </li>
            ))}
          </ul>
        </Grupo>
      )}
    </aside>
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
  elegir?: () => void;
  children: ReactNode;
}

function Grupo(props: PropsGrupo) {
  const { titulo, cuantos, abierto, alternar, area, children, Icono = SquareDashed } = props;
  return (
    <section className="grupo" data-color={area?.color}>
      <h3 aria-current={props.elegido || undefined}>
        <button
          type="button"
          className="grupo-abrir"
          aria-expanded={abierto}
          aria-label={`${abierto ? tr('Cerrar') : tr('Abrir')} ${titulo}`}
          onClick={alternar}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          className="grupo-titulo"
          title={area && tr('Elegir el área en el lienzo')}
          onClick={props.elegir ?? alternar}
        >
          <Icono />
          <span>{titulo}</span>
          <small>{cuantos}</small>
        </button>
      </h3>
      {abierto && children}
    </section>
  );
}

function FilaTabla({ tabla: t, abierta }: { tabla: Tabla; abierta: boolean }) {
  const { motor, soloVer, seleccion, seleccionar, ir } = useEditor();
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const e = fila.current;
    const panel = e?.closest('.estructura');
    if (!abierta || !e || !panel) return;
    const alto = e.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    // Si ya se ve arriba, moverla solo distrae.
    if (alto < 60 || alto > panel.clientHeight / 2) e.scrollIntoView({ block: 'start' });
  }, [abierta]);
  return (
    <li ref={fila} data-color={t.color} data-abierta={abierta || undefined}>
      <button
        type="button"
        className="fila-tabla"
        aria-expanded={abierta}
        aria-current={seleccion.nodos.includes(t.id) || undefined}
        onClick={() => (abierta ? seleccionar(NADA) : ir({ nodos: [t.id], relacion: null }))}
      >
        <i className="punto" />
        <code>{t.nombre || tr('Sin nombre')}</code>
        <small title={tr('Campos')}>{t.campos.length}</small>
        <ChevronRight />
      </button>
      {abierta && (
        <div className="propiedades" data-solo-ver={soloVer || undefined}>
          {motor === 'mongodb' ? <PanelColeccion coleccion={t} /> : <PanelTabla tabla={t} />}
        </div>
      )}
    </li>
  );
}
