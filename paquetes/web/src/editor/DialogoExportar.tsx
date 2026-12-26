import {
  conAviso,
  diagramaMermaid,
  escribirArchivo,
  exportarDbml,
  type Frase,
  generarScript,
  type Motor,
  revisar,
  sinDibujo,
  tr,
} from '@esquemia/nucleo';
import {
  Braces,
  CodeXml,
  Copy,
  Download,
  FileCode,
  FileImage,
  PenTool,
  Workflow,
} from 'lucide-react';
import { type ComponentType, useMemo, useRef, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { useEditor } from './contexto.ts';
import { archivoDe, copiar } from './copiar.ts';
import { descargar } from './descargar.ts';
import { dibujarPng, dibujarSvg } from './imagen.ts';
import { resaltar } from './resaltar.tsx';

type Formato = 'script' | 'png' | 'svg' | 'mermaid' | 'dbml' | 'json';

interface DatosFormato {
  id: Formato;
  nombre: string;
  para: Frase;
  extension: string;
  tipo: string;
  Icono: ComponentType;
}
const FORMATOS: DatosFormato[] = [
  {
    id: 'png',
    nombre: 'PNG',
    para: 'Para documentos, chats y presentaciones',
    extension: 'png',
    tipo: 'image/png',
    Icono: FileImage,
  },
  {
    id: 'svg',
    nombre: 'SVG',
    para: 'Se amplía o imprime sin perder calidad',
    extension: 'svg',
    tipo: 'image/svg+xml',
    Icono: PenTool,
  },
  {
    id: 'mermaid',
    nombre: 'Mermaid',
    para: 'Para GitHub, GitLab o una wiki',
    extension: 'mmd',
    tipo: 'text/plain',
    Icono: Workflow,
  },
  {
    id: 'dbml',
    nombre: 'DBML',
    para: 'Para dbdiagram.io y otras herramientas',
    extension: 'dbml',
    tipo: 'text/plain',
    Icono: FileCode,
  },
  {
    id: 'json',
    nombre: 'JSON',
    para: 'Con todo: ábrelo en otro Esquemia',
    extension: 'json',
    tipo: 'application/json',
    Icono: Braces,
  },
];

/** Primero el script de su motor: es para lo que se diseña. */
const formatosDe = (motor: Motor): DatosFormato[] => [
  {
    id: 'script',
    nombre: motor === 'mongodb' ? 'JavaScript' : 'SQL',
    para:
      motor === 'mongodb' ? 'Crea la base al ejecutarlo en mongosh' : 'Crea la base al ejecutarlo',
    ...archivoDe(motor),
    Icono: CodeXml,
  },
  ...FORMATOS,
];

/** Llevar el diagrama a otra parte: se elige el formato, se ve cómo queda y se descarga. */
export function DialogoExportar({ nombre, cerrar }: { nombre: string; cerrar: () => void }) {
  const { motor, contenido, sinAprobar } = useEditor();
  const conTablas = contenido.tablas.length > 0;
  const conDibujo = !sinDibujo(contenido);
  const sirve: Record<Formato, boolean> = {
    script: conTablas || !!contenido.objetos?.length,
    png: conDibujo,
    svg: conDibujo,
    mermaid: conTablas,
    dbml: conTablas,
    json: true,
  };
  const [formato, setFormato] = useState<Formato>(
    () => (['script', 'png'] as const).find((f) => sirve[f]) ?? 'json',
  );
  const [resultado, setResultado] = useState('');
  const [error, setError] = useState('');
  const codigo = useRef<HTMLElement>(null);
  const esImagen = formato === 'png' || formato === 'svg';

  const svg = useMemo(() => (esImagen ? dibujarSvg(contenido).svg : ''), [esImagen, contenido]);
  const texto = useMemo(() => {
    if (formato === 'script') {
      const script = generarScript(motor, contenido);
      return sinAprobar ? conAviso(motor, script) : script;
    }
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

  const errores = useMemo(
    () =>
      formato === 'script'
        ? revisar(motor, contenido).filter((p) => p.nivel === 'error').length
        : 0,
    [formato, motor, contenido],
  );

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

  const formatos = formatosDe(motor);
  const elegido = formatos.find((f) => f.id === formato);
  const guardar = async () => {
    try {
      const datos =
        formato === 'png'
          ? await dibujarPng(contenido)
          : new Blob([svg || texto], { type: elegido?.tipo ?? '' });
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
          {formatos.map(({ id, nombre: cual, para, Icono }) => (
            <label key={id}>
              <input
                type="radio"
                name="formato"
                checked={formato === id}
                disabled={!sirve[id]}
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
                <code ref={codigo}>{formato === 'script' ? resaltar(texto, motor) : texto}</code>
              </pre>
            </section>
          )}
          {nota() && <p className="nota">{nota()}</p>}
          {errores > 0 && (
            <p className="error">
              {errores === 1
                ? tr('Un error haría fallar este script.')
                : tr('{errores} errores harían fallar este script.', { errores })}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="acciones">
            <button
              type="button"
              className="boton boton-principal"
              disabled={(!svg && !texto) || errores > 0}
              onClick={guardar}
            >
              <Download />
              {tr('Descargar .{extension}', { extension: elegido?.extension ?? '' })}
            </button>
            {!esImagen && (
              <button
                type="button"
                className="boton"
                disabled={!texto || errores > 0}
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
