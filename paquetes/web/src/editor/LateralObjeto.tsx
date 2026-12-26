import {
  type Campo,
  CLASES_OBJETO,
  nombreClase,
  type Objeto,
  rutaCampo,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { Braces, ChevronRight, ListOrdered, Table2 } from 'lucide-react';
import { useState } from 'react';
import { ICONO_OBJETO, VARIOS } from './clases.ts';
import { palabras, useEditor } from './contexto.ts';
import { DatosObjeto } from './DatosObjeto.tsx';

interface Props {
  objeto: Objeto;
  /** Las tablas de la consulta en la que está el cursor. */
  enUso: ReadonlySet<string>;
  /** Escribe un campo en el código. Sin esto, los campos solo se leen. */
  insertar?: ((tabla: Tabla, campo: Campo) => void) | undefined;
  crear: () => void;
}

/** Mientras se escribe un objeto: lo que hay en la base y, debajo, los datos del objeto. */
export function LateralObjeto({ objeto: o, enUso, insertar, crear }: Props) {
  const { motor, contenido, soloVer, abrirObjeto } = useEditor();
  const palabra = palabras(motor);
  const { tablas, objetos = [] } = contenido;
  /** Lo que se abrió o cerró a mano. Lo demás se abre solo, si se usa en la consulta. */
  const [puestas, setPuestas] = useState<ReadonlyMap<string, boolean>>(new Map());
  return (
    <aside className="estructura lateral" aria-label={tr('Estructura')}>
      <div className="lateral-lista">
        <section className="grupo">
          <h3 className="lateral-titulo">
            <Table2 />
            <span>{palabra.Varias}</span>
            <small>{tablas.length}</small>
          </h3>
          {tablas.length > 0 ? (
            <ul className="estructura-tablas">
              {tablas.map((t) => {
                const usada = enUso.has(t.id);
                const abierta = puestas.get(t.id) ?? usada;
                return (
                  <li key={t.id} data-color={t.color} data-abierta={abierta || undefined}>
                    <button
                      type="button"
                      className="fila-tabla"
                      aria-expanded={abierta}
                      aria-current={usada || undefined}
                      title={usada ? tr('La usa la consulta en la que estás') : undefined}
                      onClick={() => setPuestas(new Map(puestas).set(t.id, !abierta))}
                    >
                      <i className="punto" />
                      <code>{t.nombre || tr('Sin nombre')}</code>
                      <small title={tr('Campos')}>{t.campos.length}</small>
                      <ChevronRight />
                    </button>
                    {abierta && <Contenido tabla={t} insertar={insertar} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="nota">{tr('Todavía no hay {varias}.', { varias: palabra.varias })}</p>
          )}
        </section>
        {CLASES_OBJETO.map((clase) => {
          const suyos = objetos.filter((x) => x.clase === clase);
          const Icono = ICONO_OBJETO[clase];
          return (
            suyos.length > 0 && (
              <section key={clase} className="grupo">
                <h3 className="lateral-titulo">
                  <Icono />
                  <span>{tr(VARIOS[clase])}</span>
                  <small>{suyos.length}</small>
                </h3>
                <ul className="indice">
                  {suyos.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        aria-current={x.id === o.id || undefined}
                        onClick={() => abrirObjeto(x.id)}
                      >
                        <code>{x.nombre || tr('Sin nombre')}</code>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
        {!soloVer && (
          <button type="button" className="boton boton-suave" onClick={crear}>
            <Braces />
            {motor === 'mongodb' ? tr('Nueva vista') : tr('Nuevo objeto')}
          </button>
        )}
      </div>
      <section
        className="lateral-datos"
        aria-label={tr('Datos de {nombre}', { nombre: o.nombre || nombreClase(o.clase) })}
      >
        <DatosObjeto key={o.id} objeto={o} />
      </section>
    </aside>
  );
}

function Contenido({ tabla: t, insertar }: { tabla: Tabla; insertar: Props['insertar'] }) {
  const { soloVer } = useEditor();
  const ruta = (x: Campo) => rutaCampo(t.campos, x);
  return (
    <ul className="indice lateral-campos">
      {t.campos.map((x) => {
        const partes = (
          <>
            <code>{ruta(x) || tr('sin nombre')}</code>
            <small>{x.tipo}</small>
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
              <span className="fija">{partes}</span>
            )}
          </li>
        );
      })}
      {t.indices.map((i) => (
        <li key={i.id}>
          <span className="fija" title={i.unico ? tr('Índice único') : tr('Índice')}>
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
  );
}
