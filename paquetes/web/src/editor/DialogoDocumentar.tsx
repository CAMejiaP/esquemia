import {
  cambiarCampo,
  cambiarObjeto,
  cambiarTabla,
  documentacionMarkdown,
  documentar,
  type PorDescribir,
  porDescribir,
  tr,
} from '@esquemia/nucleo';
import { FileText, FileType } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EN_DEMO } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { fechaDeHoy } from '../fecha.ts';
import { useSesion } from '../sesion.tsx';
import { useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import { descargar } from './descargar.ts';
import type { Cambio } from './documento.ts';

/** Una base heredada puede tener miles de campos sin describir. */
const DE_UNA_VEZ = 30;

/** Dónde se escribe la descripción de cada cosa. */
const describir =
  ({ clase, id, tabla }: PorDescribir, texto: string): Cambio =>
  (c) =>
    clase === 'tabla'
      ? cambiarTabla(c, id, { comentario: texto })
      : clase === 'campo'
        ? cambiarCampo(c, tabla, id, { comentario: texto })
        : cambiarObjeto(c, id, (o) => ({ ...o, descripcion: texto }));

export function DialogoDocumentar({ nombre, cerrar }: { nombre: string; cerrar: () => void }) {
  const { motor, contenido, soloVer, protegido, sinAprobar } = useEditor();
  const { usuario } = useSesion();
  const hayCodigo = !!contenido.objetos?.length;
  const hayNotas = !!contenido.notas?.some((n) => n.texto.trim());
  const [conDiagrama, setConDiagrama] = useState(true);
  const [conCodigo, setConCodigo] = useState(true);
  const [conNotas, setConNotas] = useState(false);
  const [conMarca, setConMarca] = useState(true);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const curso = useRef<AbortController | null>(null);
  useEffect(() => () => curso.current?.abort(), []);

  const guardar = async (formato: 'pdf' | 'md') => {
    const control = new AbortController();
    curso.current = control;
    setError('');
    setAviso('');
    setCreando(true);
    const documentacion = documentar(motor, contenido, {
      titulo: nombre,
      conCodigo,
      conNotas,
      sinAprobar: !!sinAprobar,
    });
    const firma = [EN_DEMO ? null : usuario?.nombre, fechaDeHoy()].filter(Boolean).join(' · ');
    try {
      if (formato === 'md') {
        const texto = documentacionMarkdown(documentacion, {
          motor,
          contenido,
          conDiagrama,
          firma,
          conMarca,
        });
        descargar(new Blob([texto], { type: 'text/markdown' }), nombre, 'md');
        cerrar();
        return;
      }
      const { crearPdf, dibujosDe, papelDe } = await import('../documentar/pdf.ts');
      const papel = papelDe(navigator.languages);
      const dibujos =
        conDiagrama && contenido.tablas.length ? dibujosDe(contenido, conNotas, papel) : [];
      const { pdf, faltan } = await crearPdf(
        { documentacion, motor, dibujos, firma, conMarca, papel },
        control.signal,
      );
      descargar(pdf, nombre, 'pdf');
      if (!faltan.length) return cerrar();
      setAviso(
        tr(
          'El PDF se descargó, pero no puede mostrar estos caracteres: {letras}. En Markdown sí salen.',
          { letras: faltan.slice(0, 20).join(' ') },
        ),
      );
    } catch (e) {
      if (control.signal.aborted) return;
      console.error(e);
      setError(tr('No se pudo crear el PDF. Prueba con Markdown.'));
    } finally {
      setCreando(false);
    }
  };

  const casilla = (etiqueta: string, valor: boolean, cambiar: (x: boolean) => void) => (
    <label className="opcion">
      <input type="checkbox" checked={valor} onChange={(e) => cambiar(e.target.checked)} />
      {etiqueta}
    </label>
  );

  return (
    <Dialogo titulo={tr('Documentar la base')} ancho cerrar={cerrar}>
      <div className="documentar">
        <Texto
          etiqueta={tr('Para qué es esta base')}
          marcador={soloVer ? '' : tr('Por ejemplo: guarda los pedidos y los pagos de la tienda')}
          valor={contenido.descripcion ?? ''}
          clave="descripcion"
          varias
          maximo={5000}
          cambio={(descripcion) => (c) => ({ ...c, descripcion })}
        />
        <Descripciones puedeTablas={!soloVer && !protegido} />
        <fieldset className="documentar-partes">
          <legend>{tr('Qué lleva')}</legend>
          {contenido.tablas.length > 0 && casilla(tr('El diagrama'), conDiagrama, setConDiagrama)}
          {hayCodigo &&
            casilla(
              motor === 'mongodb' ? tr('El código de las vistas') : tr('El código de los objetos'),
              conCodigo,
              setConCodigo,
            )}
          {hayNotas && casilla(tr('Las notas del lienzo'), conNotas, setConNotas)}
          {casilla(
            tr('«Hecho con {esquemia}» al pie', { esquemia: 'Esquemia' }),
            conMarca,
            setConMarca,
          )}
        </fieldset>
        <div className="opciones-imagen documentar-formatos">
          <button type="button" disabled={creando} onClick={() => guardar('pdf')}>
            <FileText />
            <strong>PDF</strong>
            <small>{tr('Para entregar o imprimir')}</small>
          </button>
          <button type="button" disabled={creando} onClick={() => guardar('md')}>
            <FileType />
            <strong>Markdown</strong>
            <small>{tr('Para GitHub, GitLab o una wiki')}</small>
          </button>
        </div>
        <p role="status" className="nota">
          {creando ? tr('Creando el documento…') : aviso}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialogo>
  );
}

/** Cuánto falta por describir, y dónde escribirlo sin ir tabla por tabla. */
function Descripciones({ puedeTablas }: { puedeTablas: boolean }) {
  const { motor, contenido, soloVer } = useEditor();
  const todo = useMemo(() => porDescribir(motor, contenido), [motor, contenido]);
  // Lo que se va describiendo sigue a la vista, para poder corregirlo.
  const [alAbrir] = useState(() => new Set(todo.filter((x) => x.falta).map((x) => x.id)));
  const [cuantas, setCuantas] = useState(DE_UNA_VEZ);
  const faltan = todo.filter((x) => x.falta).length;
  const filas = todo.filter(
    (x) => alAbrir.has(x.id) && (x.clase === 'objeto' ? !soloVer : puedeTablas),
  );
  const valores = useMemo(() => {
    const { tablas, objetos = [] } = contenido;
    return new Map([
      ...tablas.flatMap((t) => [t, ...t.campos].map((x) => [x.id, x.comentario] as const)),
      ...objetos.map((o) => [o.id, o.descripcion ?? ''] as const),
    ]);
  }, [contenido]);

  const resumen = faltan
    ? tr('Faltan {n} de {total} descripciones', { n: faltan, total: todo.length })
    : tr('Todo tiene su descripción');
  return (
    <div className="documentar-faltan">
      {filas.length ? (
        <details>
          <summary>{resumen}</summary>
          <p className="nota">
            {tr('Las claves y las referencias se explican solas. Lo que dejes vacío sale vacío.')}
          </p>
          <ul>
            {filas.slice(0, cuantas).map((x) => (
              <li key={x.id}>
                <span title={`${x.nombre} · ${x.que}`}>
                  <strong>{x.nombre}</strong> <small>{x.que}</small>
                </span>
                <Texto
                  etiqueta={tr('Descripción de {nombre}', { nombre: x.nombre })}
                  compacto
                  valor={valores.get(x.id) ?? ''}
                  clave={`${x.id}:comentario`}
                  maximo={2000}
                  cambio={(texto) => describir(x, texto)}
                />
              </li>
            ))}
          </ul>
          {filas.length > cuantas && (
            <button type="button" className="boton" onClick={() => setCuantas((n) => n + 100)}>
              {tr('Ver más ({n})', { n: filas.length - cuantas })}
            </button>
          )}
        </details>
      ) : (
        <p>{resumen}</p>
      )}
      {!soloVer && !puedeTablas && faltan > 0 && (
        <p className="nota">
          {tr(
            'Aquí los cambios se aprueban antes: describe las tablas y los campos en una propuesta.',
          )}
        </p>
      )}
    </div>
  );
}
