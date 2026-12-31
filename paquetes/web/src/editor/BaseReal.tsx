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
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { EN_DEMO } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ElegirConexion } from '../conexiones/ElegirConexion.tsx';
import type { RecienLeida } from '../conexiones/lectura.ts';
import { momento } from '../fecha.ts';
import { useSesion } from '../sesion.tsx';
import { Comparar } from './Comparar.tsx';
import { useEditor } from './contexto.ts';
import type { Lectura as LecturaGuardada } from './useFoto.ts';
import type { EnRevision } from './useRevision.ts';

interface Props {
  diagrama: Diagrama;
  /** Lo que se leyó para crear este diagrama, si se acaba de crear así. */
  recien: RecienLeida | null;
  /** Lo que ya se leyó al revisarla, para compararlo sin volver a leer. */
  revisada: { foto: FotoBase; conexion: number | null } | undefined;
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
  revisada,
  lectura,
  enRevision,
  cerrar,
  importar,
  terminar,
}: Props) {
  const { motor, contenido } = useEditor();
  const { conexiones } = useSesion();
  const [inicial] = useState((): { leida: FotoBase | null; fallo: string } => {
    try {
      if (revisada) return { leida: revisada.foto, fallo: '' };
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
  const [conexion, setConexion] = useState<number | null>(
    revisada?.conexion ?? recien?.conexion ?? null,
  );
  const { foto: anterior, cargar } = lectura;
  const { revision } = enRevision;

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
          : revision?.conexion
            ? tr('Cambiar de base')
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
          <p className="nota">
            {tr(
              'Esquemia solo mira cómo es la base: nunca la cambia ni lee lo que guarda. Después te da un script con los cambios, para que lo ejecutes tú.',
            )}
          </p>
          {motor === 'sqlite' ? (
            <ArchivoSqlite alLeer={alLeer} fallar={setFallo} />
          ) : !conexiones ? (
            <SinConexiones importar={importar} />
          ) : (
            seConecta(motor) &&
            anterior !== undefined && (
              <ElegirConexion
                proyecto={diagrama.proyecto.id}
                esDueno={diagrama.rol === 'dueno'}
                motor={motor}
                inicial={revision?.conexion?.id}
                alLeer={(cruda, { id, nombre }) => {
                  setConexion(id);
                  alLeer(cruda, nombre);
                }}
                cerrar={cerrar}
              />
            )
          )}
          {anterior && (
            <p className="nota">
              {!revision?.fecha && (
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
                {revision?.fecha ? tr('Olvidar lo que se leyó') : tr('Olvidarla')}
              </button>
            </p>
          )}
        </>
      )}
    </Dialogo>
  );
}

function SinConexiones({ importar }: { importar: () => void }) {
  const { motor } = useEditor();
  return (
    <>
      <p>
        {!EN_DEMO
          ? seImporta(motor)
            ? tr(
                'Aquí nadie se conecta a bases reales. Importa el script de la tuya y marca «Es la base que ya tengo»: también sirve para sacar los cambios.',
              )
            : tr('Aquí nadie se conecta a bases reales. En tu propia instalación de Esquemia sí.')
          : seImporta(motor)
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
