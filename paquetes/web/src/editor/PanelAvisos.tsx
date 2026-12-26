import {
  buscarTabla,
  type Consejo,
  callar,
  claveDeRegla,
  dejarDeCallar,
  estaCallado,
  type Problema,
  REGLAS,
  TEXTO_REGLA,
  tr,
} from '@esquemia/nucleo';
import { BellOff, CircleAlert, CircleCheck, Lightbulb, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { useEditor } from './contexto.ts';
import { PanelDerecho } from './PanelDerecho.tsx';
import type { Lectura } from './useFoto.ts';
import { Versiones } from './Versiones.tsx';

/** Una base heredada puede tener miles de lo mismo. */
const MAXIMO_CONSEJOS = 100;

interface Props {
  problemas: Problema[];
  /** También los callados. */
  consejos: Consejo[];
  lectura: Lectura;
  cerrar: () => void;
}

/** Lo que haría fallar el script, y lo que quizá se pueda mejorar. */
export function PanelAvisos({ problemas, consejos, lectura, cerrar }: Props) {
  // Algunos consejos salen de comparar con la base, si ya se leyó.
  const { cargar } = lectura;
  useEffect(() => {
    cargar().catch(() => {});
  }, [cargar]);

  return (
    <PanelDerecho titulo={tr('Avisos')} cerrar={cerrar}>
      {problemas.length === 0 ? (
        <p className="panel-seccion todo-bien">
          <CircleCheck />
          {tr('No hay problemas: el script está listo para ejecutarse.')}
        </p>
      ) : (
        <ul className="avisos">
          {problemas.map((p) => (
            <Aviso key={`${p.tabla ?? p.relacion ?? p.objeto ?? p.tipo}:${p.mensaje}`} problema={p}>
              {p.nivel === 'error' ? (
                <CircleAlert role="img" aria-label={tr('Error')} />
              ) : (
                <TriangleAlert role="img" aria-label={tr('Aviso')} />
              )}
            </Aviso>
          ))}
        </ul>
      )}
      {consejos.length > 0 && <Consejos consejos={consejos} />}
      <div className="panel-seccion panel-notas">
        <Versiones />
      </div>
    </PanelDerecho>
  );
}

/** Pulsarlo lleva a donde está. Debajo, el arreglo, si se puede solo. */
function Aviso({
  problema: p,
  callar,
  children,
}: {
  problema: Problema;
  callar?: () => void;
  children?: ReactNode;
}) {
  const { contenido, soloVer, aplicar, ir, abrirObjeto } = useEditor();
  const llevar = () => {
    if (p.objeto) return abrirObjeto(p.objeto, p.linea);
    ir({
      nodos: p.tabla ? [p.tabla] : [],
      relacion: p.relacion ?? null,
      campo: p.campo ?? null,
      tipo: p.tipo ?? null,
    });
  };
  const estaEnAlgo =
    p.relacion || p.objeto || p.tipo || (p.tabla && buscarTabla(contenido, p.tabla));
  return (
    <li data-nivel={p.nivel}>
      {children}
      {estaEnAlgo ? (
        <button type="button" title={tr('Ir')} onClick={llevar}>
          {p.mensaje}
        </button>
      ) : (
        <span>{p.mensaje}</span>
      )}
      {!soloVer && (p.arreglo || callar) && (
        <span className="aviso-acciones">
          {p.arreglo && (
            <button
              type="button"
              className="enlace"
              onClick={() => p.arreglo && aplicar(p.arreglo.aplicar)}
            >
              {p.arreglo.etiqueta}
            </button>
          )}
          {callar && (
            <button
              type="button"
              className="boton-icono"
              aria-label={tr('No avisar más: {mensaje}', { mensaje: p.mensaje })}
              title={tr('No avisar más')}
              onClick={callar}
            >
              <BellOff />
            </button>
          )}
        </span>
      )}
    </li>
  );
}

/** Se juntan por regla: así el porqué se lee una vez, y una base grande no llena la lista. */
function Consejos({ consejos }: { consejos: Consejo[] }) {
  const { contenido, soloVer, aplicar } = useEditor();
  const vivos = consejos.filter((x) => !estaCallado(contenido, x));
  const callados = consejos.length - vivos.length;

  return (
    <section className="consejos panel-seccion" aria-labelledby="consejos">
      <h3 id="consejos">{tr('Consejos de diseño')}</h3>
      {vivos.length > 0 && (
        <p className="nota">{tr('No hacen fallar el script. Cada quien decide si le sirven.')}</p>
      )}
      {REGLAS.map((regla) => {
        const suyos = vivos.filter((x) => x.regla === regla);
        if (!suyos.length) return null;
        const { titulo, porque } = TEXTO_REGLA[regla];
        return (
          <details key={regla} className="desplegable" open={suyos.length <= 5}>
            <summary>
              <Lightbulb aria-hidden="true" />
              {tr(titulo)} <small>{suyos.length}</small>
            </summary>
            <div className="consejos-porque">
              <p className="nota">{tr(porque)}</p>
              {!soloVer && suyos.length > 1 && (
                <button
                  type="button"
                  className="enlace"
                  onClick={() => aplicar((c) => callar(c, [claveDeRegla(regla)]))}
                >
                  {tr('No avisar de ninguno')}
                </button>
              )}
            </div>
            <ul className="avisos">
              {suyos.slice(0, MAXIMO_CONSEJOS).map((x) => (
                <Aviso
                  key={x.clave}
                  problema={x}
                  callar={() => aplicar((c) => callar(c, [x.clave]))}
                />
              ))}
            </ul>
            {suyos.length > MAXIMO_CONSEJOS && (
              <p className="nota">
                {tr('Y {resto} avisos más.', { resto: suyos.length - MAXIMO_CONSEJOS })}
              </p>
            )}
          </details>
        );
      })}
      {callados > 0 && (
        <p className="nota">
          {callados === 1
            ? tr('Un consejo callado.')
            : tr('{n} consejos callados.', { n: callados })}{' '}
          {!soloVer && (
            <button type="button" className="enlace" onClick={() => aplicar(dejarDeCallar)}>
              {tr('Volver a mostrar')}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
