import {
  diagramaMermaid,
  escribirArchivo,
  exportarDbml,
  type Frase,
  sinDibujo,
  tr,
} from '@esquemia/nucleo';
import { Braces, Copy, Download, FileCode, FileImage, PenTool, Workflow } from 'lucide-react';
import { type ComponentType, useMemo, useRef, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { useEditor } from './contexto.ts';
import { copiar } from './copiar.ts';
import { descargar } from './descargar.ts';
import { dibujarPng, dibujarSvg } from './imagen.ts';

type Formato = 'png' | 'svg' | 'mermaid' | 'dbml' | 'json';

interface DatosFormato {
  id: Formato;
  nombre: string;
  para: Frase;
  extension: string;
  Icono: ComponentType;
}
const FORMATOS: DatosFormato[] = [
  {
    id: 'png',
    nombre: 'PNG',
    para: 'Para documentos, chats y presentaciones',
    extension: 'png',
    Icono: FileImage,
  },
  {
    id: 'svg',
    nombre: 'SVG',
    para: 'Se amplía o imprime sin perder calidad',
    extension: 'svg',
    Icono: PenTool,
  },
  {
    id: 'mermaid',
    nombre: 'Mermaid',
    para: 'Para GitHub, GitLab o una wiki',
    extension: 'mmd',
    Icono: Workflow,
  },
  {
    id: 'dbml',
    nombre: 'DBML',
    para: 'Para dbdiagram.io y otras herramientas',
    extension: 'dbml',
    Icono: FileCode,
  },
  {
    id: 'json',
    nombre: 'JSON',
    para: 'Con todo: ábrelo en otro Esquemia',
    extension: 'json',
    Icono: Braces,
  },
];

/** Llevar el diagrama a otra parte: se elige el formato, se ve cómo queda y se descarga. */
export function DialogoExportar({ nombre, cerrar }: { nombre: string; cerrar: () => void }) {
  const { motor, contenido, sinAprobar } = useEditor();
  const sirve = (f: Formato) =>
    f === 'json' ||
    (f === 'png' || f === 'svg' ? !sinDibujo(contenido) : !!contenido.tablas.length);
  const [formato, setFormato] = useState<Formato>(sirve('png') ? 'png' : 'json');
  const [resultado, setResultado] = useState('');
  const [error, setError] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const esImagen = formato === 'png' || formato === 'svg';

  const svg = useMemo(() => (esImagen ? dibujarSvg(contenido).svg : ''), [esImagen, contenido]);
  const texto = useMemo(() => {
    if (formato === 'json') return escribirArchivo({ nombre, motor, contenido });
    const hecho =
      formato === 'dbml'
        ? exportarDbml(motor, contenido, nombre)
        : formato === 'mermaid'
          ? diagramaMermaid(contenido)
          : '';
    if (!hecho || !sinAprobar) return hecho;
    const marca = formato === 'dbml' ? '//' : '%%';
    return `${marca} ${tr('Propuesta sin aprobar: la base puede no ser así.')}\n${hecho}`;
  }, [formato, nombre, motor, contenido, sinAprobar]);

  const nota = () => {
    if (formato === 'mermaid') {
      if (!texto) return tr('El diagrama es demasiado grande para Mermaid. Prueba con DBML.');
      return / \{$/m.test(texto) || contenido.tablas.every((t) => !t.campos.length)
        ? tr('Lleva las tablas, sus campos y sus relaciones.')
        : tr('No cabe con los campos: lleva solo las tablas y sus relaciones.');
    }
    if (formato === 'dbml' && contenido.objetos?.length) {
      return tr('DBML no lleva vistas, funciones ni triggers. Para guardarlo todo, usa JSON.');
    }
    if (formato === 'json' && contenido.objetos?.some((o) => o.prueba?.datos.length)) {
      return tr('Incluye las filas de ejemplo que escribiste para probar vistas y funciones.');
    }
    return '';
  };

  const elegido = FORMATOS.find((f) => f.id === formato);
  const guardar = async () => {
    try {
      const datos =
        formato === 'png'
          ? await dibujarPng(contenido)
          : new Blob([svg || texto], {
              type:
                formato === 'svg'
                  ? 'image/svg+xml'
                  : formato === 'json'
                    ? 'application/json'
                    : 'text/plain',
            });
      descargar(datos, nombre, elegido?.extension ?? 'txt');
      cerrar();
    } catch {
      setError(tr('No se pudo crear la imagen. Prueba con el otro formato.'));
    }
  };

  return (
    <Dialogo titulo={tr('Exportar')} ancho cerrar={cerrar}>
      <div className="exportar">
        <fieldset className="exportar-formatos">
          <legend className="oculto">{tr('Formato')}</legend>
          {FORMATOS.map(({ id, nombre: cual, para, Icono }) => (
            <label key={id}>
              <input
                type="radio"
                name="formato"
                checked={formato === id}
                disabled={!sirve(id)}
                onChange={() => {
                  setFormato(id);
                  setError('');
                  setResultado('');
                }}
              />
              <Icono />
              <strong>{cual}</strong>
              <small>{tr(para)}</small>
            </label>
          ))}
        </fieldset>
        <div className="exportar-vista">
          {esImagen ? (
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
              alt={tr('Vista previa')}
            />
          ) : (
            <section
              // biome-ignore lint/a11y/noNoninteractiveTabindex: sin foco, el teclado no puede bajar.
              tabIndex={0}
              aria-label={tr('Vista previa')}
            >
              <pre>
                <code ref={codigo}>{texto}</code>
              </pre>
            </section>
          )}
          {nota() && <p className="nota">{nota()}</p>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="acciones">
            <button
              type="button"
              className="boton boton-principal"
              disabled={!svg && !texto}
              onClick={guardar}
            >
              <Download />
              {tr('Descargar .{extension}', { extension: elegido?.extension ?? '' })}
            </button>
            {!esImagen && (
              <button
                type="button"
                className="boton"
                disabled={!texto}
                onClick={async () => {
                  try {
                    await copiar(texto, codigo.current);
                    setResultado(tr('Copiado'));
                  } catch {
                    setResultado(tr('No se pudo copiar. Selecciona el texto y cópialo.'));
                  }
                }}
              >
                <Copy />
                {tr('Copiar')}
              </button>
            )}
            <span role="status" className="exito">
              {resultado}
            </span>
          </div>
        </div>
      </div>
    </Dialogo>
  );
}
