import {
  type Diagrama,
  type FotoBase,
  fotoDe,
  type Lectura,
  leerArchivoSqlite,
  nombreMotor,
  seConecta,
  seImporta,
  tr,
} from '@esquemia/nucleo';
import { FileUp } from 'lucide-react';
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { EN_DEMO } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ElegirConexion } from '../conexiones/ElegirConexion.tsx';
import type { RecienLeida } from '../conexiones/lectura.ts';
import { momento } from '../fecha.ts';
import { Comparar } from './Comparar.tsx';
import { useEditor } from './contexto.ts';
import { Revisada } from './Revisada.tsx';
import type { Lectura as LecturaGuardada } from './useFoto.ts';
import type { EnRevision } from './useRevision.ts';

interface Props {
  diagrama: Diagrama;
  /** Lo que se leyó para crear este diagrama, si se acaba de crear así. */
  recien: RecienLeida | null;
  lectura: LecturaGuardada;
  enRevision: EnRevision;
  cerrar: () => void;
  importar: () => void;
  terminar: (nuevas: string[], trajo: boolean) => void;
}

/** Leer una base que ya existe, compararla con el diagrama y elegir qué dibujar. */
export function BaseReal({
  diagrama,
  recien,
  lectura,
  enRevision,
  cerrar,
  importar,
  terminar,
}: Props) {
  const { motor, contenido } = useEditor();
  const [inicial] = useState((): { leida: FotoBase | null; fallo: string } => {
    try {
      const { lectura, origen } = recien ?? {};
      const leida = lectura && origen ? fotoDe(motor, lectura, origen, contenido, null) : null;
      return { leida, fallo: '' };
    } catch (e) {
      return { leida: null, fallo: (e as Error).message };
    }
  });
  const [leida, setLeida] = useState(inicial.leida);
  const [fallo, setFallo] = useState(inicial.fallo);
  /** De cuál salió lo que se está comparando. */
  const [conexion, setConexion] = useState<number | null>(recien?.conexion ?? null);
  const { foto: anterior, cargar } = lectura;
  const { revision } = enRevision;
  const revisada = revision && (revision.conexion || revision.diaria) ? revision : null;

  // Lo que se leyó antes dice qué cambió desde entonces, y de qué lado.
  const actualizar = enRevision.cargar;
  useEffect(() => {
    cargar().catch(() => {});
    actualizar().catch(() => {});
  }, [cargar, actualizar]);

  const alLeer = (cruda: Lectura, origen: string, avisos: string[] = []) => {
    try {
      const foto = fotoDe(motor, cruda, origen, contenido, anterior ?? null);
      setLeida({ ...foto, avisos: [...avisos.map((mensaje) => ({ mensaje })), ...foto.avisos] });
      setFallo('');
    } catch (e) {
      setFallo((e as Error).message);
    }
  };

  return (
    <Dialogo
      titulo={
        leida
          ? tr('La base y el diagrama')
          : revisada
            ? tr('La base de este diagrama')
            : tr('Leer una base que ya existe')
      }
      ancho
      cerrar={cerrar}
    >
      {(fallo || lectura.error) && (
        <p className="error" role="alert">
          {fallo || lectura.error}
        </p>
      )}
      {leida ? (
        <Comparar
          leida={leida}
          anterior={anterior ?? null}
          guardar={(foto) => lectura.guardar(foto, conexion)}
          terminar={terminar}
        />
      ) : (
        <>
          {revisada && (
            <Revisada
              revision={revisada}
              en={enRevision}
              comparar={(foto, cual) => {
                setConexion(cual);
                setLeida(foto);
              }}
            />
          )}
          <p className="nota">
            {tr(
              'Esquemia solo mira cómo es la base: nunca la cambia ni lee lo que guarda. Después te da un script con los cambios, para que lo ejecutes tú.',
            )}
          </p>
          {motor === 'sqlite' ? (
            <ArchivoSqlite alLeer={alLeer} fallar={setFallo} />
          ) : EN_DEMO ? (
            <EnDemo importar={importar} />
          ) : (
            seConecta(motor) &&
            anterior !== undefined && (
              <Aparte cuando={!!revisada?.conexion}>
                <ElegirConexion
                  proyecto={diagrama.proyecto.id}
                  esDueno={diagrama.rol === 'dueno'}
                  motor={motor}
                  inicial={revisada?.conexion?.id}
                  alLeer={(cruda, { id, nombre }) => {
                    setConexion(id);
                    alLeer(cruda, nombre);
                  }}
                  cerrar={cerrar}
                />
              </Aparte>
            )
          )}
          {anterior && (
            <p className="nota">
              {!revisada?.fecha && (
                <>
                  {tr('Se leyó por última vez {origen}, el {fecha}.', {
                    origen: anterior.origen,
                    fecha: momento(anterior.fecha),
                  })}{' '}
                  <button type="button" className="enlace" onClick={() => setLeida(anterior)}>
                    {tr('Comparar con esa lectura')}
                  </button>
                  {' · '}
                </>
              )}
              <button
                type="button"
                className="enlace"
                onClick={() =>
                  lectura
                    .olvidar()
                    .then(enRevision.cargar)
                    .catch((e: Error) => setFallo(e.message))
                }
              >
                {revisada?.fecha ? tr('Olvidar lo que se leyó') : tr('Olvidarla')}
              </button>
            </p>
          )}
        </>
      )}
    </Dialogo>
  );
}

/** Con una conexión ya elegida, las demás se guardan para quien las busque. */
const Aparte = ({ cuando, children }: { cuando: boolean; children: ReactNode }) =>
  cuando ? (
    <details className="desplegable">
      <summary>{tr('Leer con otra conexión, o cambiar esta')}</summary>
      {children}
    </details>
  ) : (
    children
  );

function EnDemo({ importar }: { importar: () => void }) {
  const { motor } = useEditor();
  return (
    <>
      <p>
        {seImporta(motor)
          ? tr(
              'La demo no tiene servidor, así que no puede conectarse a {motor}. Importa el script de tu base y marca «Es la base que ya tengo»: también sirve para sacar los cambios.',
              { motor: nombreMotor(motor) },
            )
          : tr(
              'La demo no tiene servidor, así que no puede conectarse a {motor}. En tu propia instalación sí.',
              { motor: nombreMotor(motor) },
            )}
      </p>
      {seImporta(motor) && (
        <div className="acciones">
          <button type="button" className="boton boton-principal" onClick={importar}>
            {tr('Importar un script')}
          </button>
        </div>
      )}
    </>
  );
}

interface PropsArchivo {
  alLeer: (lectura: Lectura, origen: string, avisos?: string[]) => void;
  fallar: (motivo: string) => void;
}

function ArchivoSqlite({ alLeer, fallar }: PropsArchivo) {
  const selector = useRef<HTMLInputElement>(null);

  const abrir = async (archivo: File | undefined) => {
    if (!archivo) return;
    fallar('');
    try {
      const { conPendientes, ...lectura } = await leerArchivoSqlite(archivo, archivo.name);
      alLeer(
        lectura,
        archivo.name,
        conPendientes
          ? [
              tr(
                'Esta base guarda lo último en otro archivo, que termina en -wal. Si está ahí al lado, cierra los programas que la usan y vuelve a abrirla: puede faltar algo.',
              ),
            ]
          : [],
      );
    } catch (e) {
      fallar((e as Error).message);
    }
  };

  const soltar = (evento: DragEvent) => {
    if (!evento.dataTransfer.files.length) return;
    evento.preventDefault();
    abrir(evento.dataTransfer.files[0]);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: soltar un archivo es un atajo del botón.
    <div className="importar" onDragOver={(e) => e.preventDefault()} onDrop={soltar}>
      <div className="importar-archivo">
        <span>{tr('Abre el archivo de tu base. Se lee aquí, en tu navegador: no se sube.')}</span>
        <button
          type="button"
          className="boton boton-principal"
          onClick={() => selector.current?.click()}
        >
          <FileUp />
          {tr('Abrir archivo')}
        </button>
        <input
          ref={selector}
          type="file"
          hidden
          aria-label={tr('Archivo de la base')}
          onChange={(e) => {
            abrir(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
