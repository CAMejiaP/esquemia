import {
  agregarParametro,
  buscarTabla,
  type ContenidoDiagrama,
  cambiarBaseDeVista,
  cambiarDevuelve,
  cambiarEventos,
  cambiarMomento,
  cambiarObjeto,
  cambiarParametro,
  cambiarVigilada,
  EVENTOS,
  type Evento,
  enMedio,
  escribirObjeto,
  leerFirma,
  leerTablasDeVista,
  leerTrigger,
  type Momento,
  type MotorSql,
  momentosDe,
  type Objeto,
  parametroLibre,
  quitarParametro,
  quitarTablaDeVista,
  renombrarEnCuerpo,
  sumarTablaAVista,
  tipoDeParametro,
  tiposDeParametro,
  tr,
  unionesDeVista,
  variosEventos,
  vigilaVistas,
} from '@esquemia/nucleo';
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { TablasArmadas } from './ArmarVista.tsx';
import { palabras, useEditor } from './contexto.ts';

/** Lo que el objeto declara, leído de su código: cambiarlo aquí cambia el código, y al revés. */
export function DatosObjeto({ objeto: o }: { objeto: Objeto }) {
  const { motor } = useEditor();
  if (o.armado) return <TablasArmadas vista={o} armado={o.armado} />;
  if (motor === 'mongodb') return <DeColeccion objeto={o} />;
  if (o.clase === 'vista') return <DeVista motor={motor} objeto={o} />;
  if (o.clase === 'trigger') return <DeTrigger motor={motor} objeto={o} />;
  return <DeRutina motor={motor} objeto={o} />;
}

interface Props {
  motor: MotorSql;
  objeto: Objeto;
}

type Reescribir = (sql: string, c: ContenidoDiagrama, o: Objeto) => string | null;

/** Cambia el código con lo que tenga en ese momento, por si otra persona lo tocó. */
function useReescribir(o: Objeto) {
  const { motor, aplicar } = useEditor();
  return (cambio: Reescribir, fusion?: string) =>
    aplicar((c) => {
      const suyo = c.objetos?.find((x) => x.id === o.id);
      const nuevo = suyo && cambio(suyo.sql, c, suyo);
      return suyo && typeof nuevo === 'string' && nuevo !== suyo.sql
        ? escribirObjeto(motor, c, o.id, nuevo)
        : c;
    }, fusion && `${o.id}:${fusion}`);
}

interface PropsDato {
  etiqueta: string;
  valor: string;
  lista?: string;
  /** Falso si lo escrito todavía no sirve: el código se queda como estaba. */
  escribir: (texto: string) => boolean;
  /** Al salir, con lo que decía antes. */
  alTerminar?: (antes: string) => void;
  enfocar?: boolean;
}

/** Un dato del código. Mientras no sea válido se ve lo escrito, sin tocar el código. */
function Dato({ etiqueta, valor, lista, escribir, alTerminar, enfocar }: PropsDato) {
  const { soloVer, terminarFusion } = useEditor();
  const [borrador, setBorrador] = useState<{ texto: string; sirve: boolean } | null>(null);
  const antes = useRef(valor);
  return (
    <input
      type="text"
      aria-label={etiqueta}
      aria-invalid={borrador?.sirve === false || undefined}
      title={
        borrador?.sirve === false ? tr('Así todavía no se puede escribir en el código') : etiqueta
      }
      list={lista}
      autoComplete="off"
      spellCheck={false}
      maxLength={200}
      readOnly={soloVer}
      // biome-ignore lint/a11y/noAutofocus: se acaba de agregar para escribirlo.
      autoFocus={enfocar}
      value={borrador?.texto ?? valor}
      onFocus={(e) => {
        antes.current = valor;
        if (enfocar) e.target.select();
      }}
      onChange={(e) => {
        const texto = e.target.value;
        setBorrador({ texto, sirve: escribir(texto) });
      }}
      onBlur={() => {
        setBorrador(null);
        if (!soloVer && valor !== antes.current) alTerminar?.(antes.current);
        terminarFusion();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
      }}
    />
  );
}

function DeRutina({ motor, objeto: o }: Props) {
  const { soloVer } = useEditor();
  const reescribir = useReescribir(o);
  const tipos = useId();
  const [nuevo, setNuevo] = useState<number | null>(null);
  const { clase, sql } = o;
  const firma = leerFirma(motor, sql, clase);
  if (!firma) {
    return <p className="nota">{tr('Aquí van los parámetros, cuando se pueda leer el código.')}</p>;
  }
  const cambiar = (i: number, cambio: { nombre?: string; tipo?: string }) => {
    if (cambiarParametro(motor, sql, clase, i, cambio) === null) return false;
    reescribir((x) => cambiarParametro(motor, x, clase, i, cambio), `parametro:${i}`);
    return true;
  };
  return (
    <>
      <fieldset className="parametros">
        <legend>{tr('Parámetros')}</legend>
        {firma.parametros.map((p, i) => (
          <div key={i}>
            <Dato
              etiqueta={tr('Nombre del parámetro')}
              valor={p.nombre}
              enfocar={nuevo === i}
              escribir={(nombre) => cambiar(i, { nombre })}
              alTerminar={(antes) =>
                reescribir((_, c, x) => {
                  const ahora = leerFirma(motor, x.sql, clase)?.parametros[i]?.nombre;
                  return ahora ? renombrarEnCuerpo(motor, c, x, antes, ahora) : null;
                }, `parametro:${i}`)
              }
            />
            <Dato
              etiqueta={tr('Tipo del parámetro')}
              valor={p.tipo}
              lista={tipos}
              escribir={(tipo) => cambiar(i, { tipo })}
            />
            {!soloVer && (
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Quitar el parámetro {nombre}', { nombre: p.nombre })}
                title={tr('Quitar el parámetro')}
                onClick={() => {
                  setNuevo(null);
                  reescribir((x) => quitarParametro(motor, x, clase, i));
                }}
              >
                <X />
              </button>
            )}
          </div>
        ))}
        {firma.parametros.length === 0 && <p className="nota">{tr('No recibe ninguno.')}</p>}
        {!soloVer && (
          <button
            type="button"
            className="boton boton-suave"
            onClick={() => {
              setNuevo(firma.parametros.length);
              reescribir((x) => {
                const suya = leerFirma(motor, x, clase);
                return (
                  suya &&
                  agregarParametro(motor, x, clase, {
                    nombre: parametroLibre(suya),
                    tipo: tipoDeParametro(motor),
                  })
                );
              });
            }}
          >
            <Plus />
            {tr('Agregar parámetro')}
          </button>
        )}
      </fieldset>
      {clase === 'funcion' && (
        <div className="campo">
          <strong>{tr('Devuelve')}</strong>
          <Dato
            etiqueta={tr('Devuelve')}
            valor={firma.devuelve?.texto ?? ''}
            lista={tipos}
            escribir={(texto) => {
              if (cambiarDevuelve(motor, sql, texto) === null) return false;
              reescribir((x) => cambiarDevuelve(motor, x, texto), 'devuelve');
              return true;
            }}
          />
        </div>
      )}
      <datalist id={tipos}>
        {tiposDeParametro(motor).map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </>
  );
}

const igual = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function DeTrigger({ motor, objeto: o }: Props) {
  const { contenido, soloVer } = useEditor();
  const reescribir = useReescribir(o);
  const palabra = palabras(motor);
  const t = leerTrigger(motor, o.sql);
  if (!t) {
    return (
      <p className="nota">
        {tr('Aquí van la tabla y cuándo se ejecuta, cuando se pueda leer el código.')}
      </p>
    );
  }
  const vistas = vigilaVistas(motor)
    ? (contenido.objetos ?? []).filter((x) => x.clase === 'vista')
    : [];
  const tabla = contenido.tablas.find((x) => igual(x.nombre, t.tabla));
  const vista = tabla ? undefined : vistas.find((x) => igual(x.nombre, t.tabla));
  const momentos = momentosDe(motor, !!vista);
  const vigilados = t.eventos.map((x) => x.evento);
  const puestos = EVENTOS.filter((x) => vigilados.includes(x));
  const EVENTO: Record<Evento, string> = {
    INSERT: tr('agrega una fila'),
    UPDATE: tr('cambia una fila'),
    DELETE: tr('borra una fila'),
  };
  const MOMENTO: Record<Momento, string> = {
    BEFORE: tr('Antes de guardar'),
    AFTER: tr('Después de guardar'),
    'INSTEAD OF': tr('En lugar de guardar'),
  };
  const poner = (eventos: Evento[]) => reescribir((x) => cambiarEventos(motor, x, eventos));
  return (
    <>
      <label className="campo">
        <strong>{tr('Vigila la {una}', { una: palabra.una })}</strong>
        <select
          value={tabla?.id ?? vista?.id ?? ''}
          disabled={soloVer}
          onChange={(e) => {
            const { value } = e.target;
            reescribir((x, c) => cambiarVigilada(motor, c, x, value));
          }}
        >
          {!tabla && !vista && <option value="">{t.tabla || tr('Elige una')}</option>}
          {contenido.tablas.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nombre || tr('Sin nombre')}
            </option>
          ))}
          {vistas.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nombre} ({enMedio(tr('Vista'))})
            </option>
          ))}
        </select>
      </label>
      <label className="campo">
        <strong>{tr('Se ejecuta')}</strong>
        <select
          value={t.momento ?? ''}
          disabled={soloVer || (!t.momento && motor !== 'sqlite')}
          onChange={(e) => {
            const momento = e.target.value as Momento;
            reescribir((x) => cambiarMomento(motor, x, momento));
          }}
        >
          {!t.momento && (
            <option value="">
              {motor === 'sqlite' ? MOMENTO.BEFORE : tr('En varios momentos')}
            </option>
          )}
          {t.momento && !momentos.includes(t.momento) && (
            <option value={t.momento}>
              {MOMENTO[t.momento]} ({t.momento})
            </option>
          )}
          {momentos.map((x) => (
            <option key={x} value={x}>
              {MOMENTO[x]} ({x})
            </option>
          ))}
        </select>
      </label>
      {variosEventos(motor) ? (
        <fieldset className="eventos">
          <legend>{tr('Cuando se')}</legend>
          {EVENTOS.map((x) => {
            const puesto = puestos.includes(x);
            return (
              <label key={x} className="opcion">
                <input
                  type="checkbox"
                  checked={puesto}
                  // Tiene que quedar alguno.
                  disabled={soloVer || (puesto && vigilados.length === 1)}
                  onChange={() => poner(EVENTOS.filter((y) => puestos.includes(y) !== (x === y)))}
                />
                {EVENTO[x]} ({x})
              </label>
            );
          })}
        </fieldset>
      ) : (
        <label className="campo">
          <strong>{tr('Cuando se')}</strong>
          <select
            value={puestos[0] ?? ''}
            disabled={soloVer}
            onChange={(e) => poner([e.target.value as Evento])}
          >
            {!puestos.length && <option value="">{tr('Elige una')}</option>}
            {EVENTOS.map((x) => (
              <option key={x} value={x}>
                {EVENTO[x]} ({x})
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

function DeVista({ motor, objeto: o }: Props) {
  const { contenido, soloVer } = useEditor();
  const reescribir = useReescribir(o);
  const palabra = palabras(motor);
  const leida = leerTablasDeVista(motor, contenido, o.sql);
  if (!leida) {
    return (
      <p className="nota">{tr('Aquí van las tablas que usa, cuando el código tenga un FROM.')}</p>
    );
  }
  const { base, uniones } = leida;
  const vistas = (contenido.objetos ?? []).filter((x) => x.clase === 'vista' && x.id !== o.id);
  const nombres = [...contenido.tablas, ...vistas].map((x) => x.nombre).filter(Boolean);
  const elegida = nombres.find((x) => igual(x, base.nombre));
  const posibles = unionesDeVista(contenido, leida);
  return (
    <>
      <label className="campo">
        <strong>{tr('Lee de la {una}', { una: palabra.una })}</strong>
        <select
          value={elegida ?? ''}
          disabled={soloVer}
          onChange={(e) => {
            const { value } = e.target;
            reescribir((x, c) => cambiarBaseDeVista(motor, c, x, value));
          }}
        >
          {!elegida && <option value="">{base.nombre}</option>}
          {[...new Set(nombres)].map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
      {uniones.length > 0 && (
        <ul className="armar-uniones">
          {uniones.map((x, i) => (
            <li key={`${x.nombre}:${i}`}>
              <span>
                {tr('Junto con')} <code>{x.nombre}</code>
              </span>
              {!soloVer && (
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Quitar {nombre}', { nombre: x.nombre })}
                  onClick={() => reescribir((sql, c) => quitarTablaDeVista(motor, c, sql, i))}
                >
                  <X />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!soloVer && posibles.length > 0 && (
        <label className="campo">
          <span className="oculto">{tr('Juntar con otra {una}', { una: palabra.una })}</span>
          <select
            value=""
            onChange={(e) => {
              const { value } = e.target;
              reescribir((x, c) => sumarTablaAVista(motor, c, x, value));
            }}
          >
            <option value="">{tr('Juntar con otra {una}…', { una: palabra.una })}</option>
            {posibles.map(({ relacion, tabla }) => (
              <option key={relacion.id} value={relacion.id}>
                {tabla.nombre || tr('Sin nombre')}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

function DeColeccion({ objeto: o }: { objeto: Objeto }) {
  const { motor, contenido, soloVer, aplicar } = useEditor();
  const suya = buscarTabla(contenido, o.coleccion ?? '');
  return (
    <label className="campo">
      <strong>{tr('Lee de la {una}', { una: palabras(motor).una })}</strong>
      <select
        value={suya?.id ?? ''}
        disabled={soloVer}
        onChange={(e) => {
          const coleccion = e.target.value;
          aplicar((c) => cambiarObjeto(c, o.id, (x) => ({ ...x, coleccion })));
        }}
      >
        {!suya && <option value="">{tr('Elige una')}</option>}
        {contenido.tablas.map((t) => (
          <option key={t.id} value={t.id}>
            {t.nombre || tr('Sin nombre')}
          </option>
        ))}
      </select>
    </label>
  );
}
