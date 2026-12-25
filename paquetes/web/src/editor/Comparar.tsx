import {
  type Diferencia,
  diferencias,
  type EstadoDiferencia,
  emparejar,
  type FotoBase,
  type Frase,
  nombreClase,
  tr,
  traer,
  traerTodo,
} from '@esquemia/nucleo';
import { useMemo, useState } from 'react';
import { contarClases, enLienzo } from './clases.ts';
import { palabras, useEditor } from './contexto.ts';
import { colocarNuevas } from './ordenar.ts';

const MAXIMO_AVISOS = 200;

const GRUPOS: { estado: EstadoDiferencia; titulo: Frase; ayuda: Frase }[] = [
  {
    estado: 'base',
    titulo: 'Está en la base y no en el diagrama',
    ayuda: 'Lo que marques se dibuja.',
  },
  {
    estado: 'distinta',
    titulo: 'No es igual en los dos lados',
    ayuda: 'Lo que marques queda en el diagrama como está en la base.',
  },
  {
    estado: 'diagrama',
    titulo: 'Está en el diagrama y no en la base',
    ayuda: 'Lo que marques se quita del diagrama.',
  },
];

const CLASES: Record<Diferencia['clase'], Frase> = {
  tabla: 'tabla',
  campo: 'campo',
  indice: 'índice',
  condicion: 'condición',
  relacion: 'relación',
  objeto: 'vista',
};

interface Props {
  leida: FotoBase;
  anterior: FotoBase | null;
  guardar: (foto: FotoBase) => Promise<void>;
  /** Recibe las tablas nuevas, y si el diagrama cambió. */
  terminar: (nuevas: string[], trajo: boolean) => void;
}

/** Lo que cambia entre la base que se acaba de leer y el diagrama, para elegir qué traer. */
export function Comparar({ leida, anterior, guardar, terminar }: Props) {
  const { motor, contenido, aplicar } = useEditor();
  const [foto, setFoto] = useState(leida);
  const lista = useMemo(
    () => diferencias(motor, foto, contenido, anterior),
    [motor, foto, contenido, anterior],
  );
  // Lo que la persona marcó o desmarcó. Lo demás sigue la sugerencia.
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState('');
  const marcada = (d: Diferencia) => marcas[d.id] ?? d.sugerida;
  const elegidas = lista.filter(marcada);
  const vacio = !contenido.tablas.length && !contenido.objetos?.length;
  const { objetos = [], ...enBase } = foto.contenido;
  const [tablas, relaciones] = [enBase.tablas.length, enBase.relaciones.length];

  const acabar = async (trae: boolean) => {
    setOcupado(true);
    setFallo('');
    try {
      await guardar(foto);
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
      return;
    }
    let nuevas: string[] = [];
    if (trae) {
      const traido = (c: typeof contenido) =>
        vacio
          ? traerTodo(motor, foto, c)
          : traer(
              motor,
              foto,
              c,
              elegidas.map((d) => d.id),
            );
      const final = traido(contenido);
      nuevas = enLienzo(final.contenido, final.nuevas);
      aplicar((c) => {
        const { contenido, nuevas } = traido(c);
        return colocarNuevas(contenido, nuevas);
      });
    }
    terminar(nuevas, trae);
  };

  const avisos = !!foto.avisos.length && (
    <details className="desplegable" open={vacio}>
      <summary>
        {foto.avisos.length === 1
          ? tr('Un aviso sobre lo que se leyó')
          : tr('{n} avisos sobre lo que se leyó', { n: foto.avisos.length })}
      </summary>
      <ul className="importar-avisos">
        {foto.avisos.slice(0, MAXIMO_AVISOS).map((a) => (
          <li key={`${a.linea}:${a.mensaje}`}>{a.mensaje}</li>
        ))}
        {foto.avisos.length > MAXIMO_AVISOS && (
          <li>{tr('Y {resto} avisos más.', { resto: foto.avisos.length - MAXIMO_AVISOS })}</li>
        )}
      </ul>
    </details>
  );

  const error = fallo && (
    <p className="error" role="alert">
      {fallo}
    </p>
  );
  const palabra = palabras(motor);
  const dibujable = vacio && tablas + objetos.length > 0;

  if (vacio || !lista.length) {
    return (
      <>
        <p role="status">
          {!tablas && !objetos.length
            ? tr('La base {origen} no tiene {varias}.', {
                origen: foto.origen,
                varias: palabra.varias,
              })
            : vacio
              ? tr('La base {origen} tiene {cuantas}.', {
                  origen: foto.origen,
                  cuantas: [
                    `${tablas} ${tablas === 1 ? palabra.una : palabra.varias}`,
                    relaciones &&
                      `${relaciones} ${relaciones === 1 ? tr('relación') : tr('relaciones')}`,
                    ...contarClases(objetos),
                  ]
                    .filter(Boolean)
                    .join(', '),
                })
              : tr('La base {origen} es igual al diagrama.', { origen: foto.origen })}
        </p>
        {avisos}
        {error}
        <div className="acciones">
          <button
            type="button"
            className="boton boton-principal"
            disabled={ocupado}
            onClick={() => acabar(dibujable)}
          >
            {dibujable ? tr('Dibujarla') : tr('Listo')}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <p className="nota">
        {tr('Compara {origen} con el diagrama. La base no cambia, elijas lo que elijas.', {
          origen: foto.origen,
        })}
      </p>
      <div className="diferencias">
        {GRUPOS.map(({ estado, titulo, ayuda }) => {
          const suyas = lista.filter((d) => d.estado === estado);
          return (
            suyas.length > 0 && (
              <Grupo
                key={estado}
                titulo={tr(titulo)}
                ayuda={tr(ayuda)}
                suyas={suyas}
                marcada={marcada}
                marcar={(ids, valor) =>
                  setMarcas((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, valor])) }))
                }
                parejas={(d) =>
                  estado === 'base'
                    ? lista.filter(
                        (o) =>
                          o.estado === 'diagrama' &&
                          o.clase === d.clase &&
                          (d.clase === 'tabla' || (d.clase === 'campo' && o.tabla === d.tabla)),
                      )
                    : []
                }
                emparejar={(d, otra) => {
                  const id = (x: Diferencia) => x.id.slice(x.clase.length + 1);
                  setFoto(
                    emparejar(motor, foto, contenido, { enBase: id(d), enDiagrama: id(otra) }),
                  );
                  // Lo que se marcó cuando parecían dos cosas distintas ya no vale.
                  setMarcas(({ [d.id]: _, [otra.id]: __, ...m }) => m);
                }}
              />
            )
          );
        })}
      </div>
      {avisos}
      {error}
      <div className="acciones acciones-fijas">
        <button
          type="button"
          className="boton boton-principal"
          disabled={ocupado || !elegidas.length}
          onClick={() => acabar(true)}
        >
          {tr('Traer lo marcado ({n})', { n: elegidas.length })}
        </button>
        <button type="button" className="boton" disabled={ocupado} onClick={() => acabar(false)}>
          {tr('Dejar el diagrama como está')}
        </button>
      </div>
    </>
  );
}

interface PropsGrupo {
  titulo: string;
  ayuda: string;
  suyas: Diferencia[];
  marcada: (d: Diferencia) => boolean;
  marcar: (ids: string[], valor: boolean) => void;
  parejas: (d: Diferencia) => Diferencia[];
  emparejar: (d: Diferencia, otra: Diferencia) => void;
}

function Grupo({ titulo, ayuda, suyas, marcada, marcar, parejas, emparejar }: PropsGrupo) {
  const todas = suyas.every(marcada);
  const alguna = suyas.some(marcada);
  return (
    <section>
      <label className="diferencia diferencia-titulo">
        <input
          type="checkbox"
          ref={(x) => {
            if (x) x.indeterminate = alguna && !todas;
          }}
          checked={todas}
          onChange={(e) =>
            marcar(
              suyas.map((d) => d.id),
              e.target.checked,
            )
          }
        />
        <span>
          <strong>{titulo}</strong> <small>{ayuda}</small>
        </span>
      </label>
      <ul>
        {suyas.map((d) => (
          <Fila
            key={d.id}
            d={d}
            marcada={marcada(d)}
            marcar={(x) => marcar([d.id], x)}
            parejas={parejas(d)}
            emparejar={(otra) => emparejar(d, otra)}
          />
        ))}
      </ul>
    </section>
  );
}

/** El texto de una vista o de una función no cabe en una línea. */
const esCorto = (c: Diferencia['cambios'][number]) => !/\n|.{120}/.test(c.base + c.diagrama);

interface PropsFila {
  d: Diferencia;
  marcada: boolean;
  marcar: (x: boolean) => void;
  parejas: Diferencia[];
  emparejar: (otra: Diferencia) => void;
}

function Fila({ d, marcada, marcar, parejas, emparejar }: PropsFila) {
  const { motor } = useEditor();
  const clase =
    d.clase === 'tabla'
      ? palabras(motor).una
      : d.clase === 'relacion'
        ? palabras(motor).union
        : d.objeto
          ? nombreClase(d.objeto).toLowerCase()
          : tr(CLASES[d.clase]);
  return (
    <li className="diferencia">
      <label>
        <input type="checkbox" checked={marcada} onChange={(e) => marcar(e.target.checked)} />
        <span>
          <small>{clase}</small> <strong>{d.de ? `${d.de}.${d.nombre}` : d.nombre}</strong>{' '}
          {d.detalle && <code>{d.detalle}</code>}
          {(d.choca || (d.sugerida && d.estado !== 'base')) && (
            <span className="insignia">
              {d.choca ? tr('Cambió en los dos lados') : tr('Cambió en la base')}
            </span>
          )}
          {d.cambios.filter(esCorto).map((c) => (
            <span key={c.que} className="diferencia-cambio">
              {c.que}: <code>{c.base || '—'}</code> {tr('en la base')},{' '}
              <code>{c.diagrama || '—'}</code> {tr('en el diagrama')}
            </span>
          ))}
        </span>
      </label>
      {d.cambios
        .filter((c) => !esCorto(c))
        .map((c) => (
          <details key={c.que} className="desplegable diferencia-textos">
            <summary>{tr('Ver los dos textos')}</summary>
            <small>{tr('En la base')}</small>
            <pre>{c.base}</pre>
            <small>{tr('En el diagrama')}</small>
            <pre>{c.diagrama}</pre>
          </details>
        ))}
      {parejas.length > 0 && (
        <select
          aria-label={tr('Qué es {nombre}', { nombre: d.nombre })}
          value=""
          onChange={(e) => {
            const otra = parejas.find((p) => p.id === e.target.value);
            if (otra) emparejar(otra);
          }}
        >
          <option value="">{tr('Es otra cosa')}</option>
          {parejas.map((p) => (
            <option key={p.id} value={p.id}>
              {tr('Es {nombre} con otro nombre', { nombre: p.nombre })}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}
