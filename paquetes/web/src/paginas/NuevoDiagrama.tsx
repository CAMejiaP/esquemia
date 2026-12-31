import {
  type ArchivoEsquemia,
  crearMiniatura,
  type Frase,
  type ListaConexiones,
  leerArchivo,
  MAXIMO_ARCHIVO_MB,
  MOTORES,
  type Motor,
  PLANTILLAS,
  type Proyecto,
  resumir,
  tr,
} from '@esquemia/nucleo';
import { FileUp } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { ElegirConexion } from '../conexiones/ElegirConexion.tsx';
import { pasarLectura } from '../conexiones/lectura.ts';
import { type ComoSePrueba, comoSePrueba } from '../probar/comoSePrueba.ts';
import { useSesion } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

const DESCRIPCION: Record<Motor, Frase> = {
  mysql: 'Tablas, relaciones y script .sql',
  mariadb: 'Tablas, UUID, IP y script .sql',
  postgresql: 'Tablas, listas, jsonb y script .sql',
  sqlserver: 'Tablas, IDENTITY, índices con filtro y script .sql',
  oracle: 'NUMBER, VARCHAR2, IDENTITY y script .sql',
  sqlite: 'Una base en un solo archivo, y script .sql',
  mongodb: 'Colecciones, validaciones y script para mongosh',
};

/** Si el código de un motor se ejecuta aquí, o solo se lee. */
const EN_CORTO: Record<ComoSePrueba, Frase> = {
  servidor: 'Se ejecuta',
  navegador: 'Se ejecuta',
  revisa: 'Solo se revisa',
  falta: 'No se ejecuta aquí',
};
const QUE_SE_HACE = {
  servidor: 'Tu código se ejecuta entero, en un {motor} de prueba de esta instalación.',
  navegador: 'Tu código se ejecuta entero en tu navegador, en una base que se borra al terminar.',
  revisa:
    'Tu código se revisa para encontrar errores, pero no se ejecuta: antes de usarlo, pruébalo en un {motor} tuyo.',
  falta: '{motor} se ejecuta en tu navegador solo si Esquemia se abre con https o con localhost.',
} satisfies Record<ComoSePrueba, Frase>;

/** De dónde sale un diagrama nuevo. */
type Comienzo = 'blanco' | 'base' | 'archivo';

interface Props {
  proyecto: Proyecto;
  /** Para empezar desde esta base del proyecto. */
  conexion: number | undefined;
  cerrar: () => void;
}

export function NuevoDiagrama({ proyecto, conexion, cerrar }: Props) {
  const [motor, setMotor] = useState<Motor>('mysql');
  const [nombre, setNombre] = useState('');
  const [origen, setOrigen] = useState<Comienzo>(conexion === undefined ? 'blanco' : 'base');
  const [archivo, setArchivo] = useState<ArchivoEsquemia | null>(null);
  const navegar = useNavigate();
  const { motoresDePrueba } = useSesion();
  const como = (m: Motor) => comoSePrueba(m, motoresDePrueba);
  const crear = async (campos: object) => {
    const { id } = await pedir<{ id: number }>(
      'POST',
      `/proyectos/${proyecto.id}/diagramas`,
      campos,
    );
    return id;
  };

  const campoNombre = (
    <Campo
      name="nombre"
      etiqueta={tr('Nombre')}
      placeholder={origen === 'base' ? tr('El de la conexión') : tr('Ventas')}
      value={nombre}
      onChange={(e) => setNombre(e.target.value)}
      maxLength={100}
      autoFocus={origen !== 'archivo'}
    />
  );

  return (
    <Dialogo titulo={tr('Nuevo diagrama')} ancho="fijo" cerrar={cerrar}>
      <Origen proyecto={proyecto.id} origen={origen} cambiar={setOrigen} />
      {origen === 'base' ? (
        <>
          {campoNombre}
          <ElegirConexion
            proyecto={proyecto.id}
            esDueno={proyecto.rol === 'dueno'}
            inicial={conexion}
            cerrar={cerrar}
            alLeer={async (lectura, c) => {
              const id = await crear({ nombre: nombre.trim() || c.nombre, motor: c.motor });
              pasarLectura(id, { lectura, origen: c.nombre, conexion: c.id });
              navegar(`/diagramas/${id}`);
            }}
          />
        </>
      ) : origen === 'archivo' ? (
        <Formulario
          boton={tr('Crear diagrama')}
          bloqueado={!archivo}
          cancelar={cerrar}
          enviar={async (campos) => {
            const id = await crear({
              nombre: campos.nombre,
              motor: archivo?.motor,
              contenido: archivo?.contenido,
            });
            navegar(`/diagramas/${id}`);
          }}
        >
          {campoNombre}
          <ElegirArchivo
            archivo={archivo}
            alLeer={(leido) => {
              setArchivo(leido);
              if (leido && !nombre.trim()) setNombre(leido.nombre.slice(0, 100));
            }}
          />
        </Formulario>
      ) : (
        <Formulario
          boton={tr('Crear diagrama')}
          cancelar={cerrar}
          enviar={async (campos) => {
            navegar(`/diagramas/${await crear(campos)}`);
          }}
        >
          {campoNombre}
          <fieldset className="motores">
            <legend>
              {tr('Motor')} <small>{tr('No se puede cambiar después')}</small>
            </legend>
            {MOTORES.map((m) => (
              <label key={m.id}>
                <input
                  type="radio"
                  name="motor"
                  value={m.id}
                  checked={motor === m.id}
                  onChange={() => setMotor(m.id)}
                />
                <IconoMotor motor={m.id} />
                <span>
                  <strong>{marcaMotor(m.id)}</strong>
                  <small>{tr(EN_CORTO[como(m.id)])}</small>
                </span>
              </label>
            ))}
            <small aria-live="polite">
              {tr(DESCRIPCION[motor])}. {tr(QUE_SE_HACE[como(motor)], { motor: marcaMotor(motor) })}
            </small>
          </fieldset>
          <Plantillas key={motor} motor={motor} />
        </Formulario>
      )}
    </Dialogo>
  );
}

interface PropsOrigen {
  proyecto: number;
  origen: Comienzo;
  cambiar: (origen: Comienzo) => void;
}

function Origen(props: PropsOrigen) {
  return (
    <fieldset className="segmentos origen">
      <legend className="oculto">{tr('Cómo empezar')}</legend>
      <OpcionOrigen {...props} cual="blanco" texto={tr('En blanco o con un ejemplo')} />
      {!EN_DEMO && <DesdeBase {...props} />}
      <OpcionOrigen {...props} cual="archivo" texto={tr('Desde un archivo')} />
    </fieldset>
  );
}

/** Solo se ofrece si hay alguna base, o si se puede agregar una. */
function DesdeBase(props: PropsOrigen) {
  const { datos } = useDatos<ListaConexiones>(`/proyectos/${props.proyecto}/conexiones`);
  if (!datos || (datos.puede !== 'crear' && !datos.conexiones.length)) return null;
  return <OpcionOrigen {...props} cual="base" texto={tr('Desde una base que ya existe')} />;
}

function OpcionOrigen({
  origen,
  cambiar,
  cual,
  texto,
}: PropsOrigen & { cual: Comienzo; texto: string }) {
  return (
    <label>
      <input type="radio" name="origen" checked={origen === cual} onChange={() => cambiar(cual)} />
      {texto}
    </label>
  );
}

interface PropsArchivo {
  archivo: ArchivoEsquemia | null;
  alLeer: (archivo: ArchivoEsquemia | null) => void;
}

function ElegirArchivo({ archivo, alLeer }: PropsArchivo) {
  const [error, setError] = useState('');
  const selector = useRef<HTMLInputElement>(null);

  const abrir = async (elegido: File | undefined) => {
    if (!elegido) return;
    const leido =
      elegido.size > MAXIMO_ARCHIVO_MB * 1024 * 1024
        ? { error: tr('Ese archivo pasa de {maximo} MB.', { maximo: MAXIMO_ARCHIVO_MB }) }
        : await elegido
            .text()
            .then(leerArchivo, () => ({ error: tr('No se pudo leer ese archivo.') }));
    const mal = 'error' in leido;
    setError(mal ? leido.error : '');
    alLeer(mal ? null : leido);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: soltar un archivo es un atajo del botón.
    <div
      className="abrir-archivo"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        abrir(e.dataTransfer.files[0]);
      }}
    >
      {archivo && <Miniatura datos={crearMiniatura(archivo.contenido)} />}
      <p role="status">
        {archivo ? (
          <>
            <strong>{archivo.nombre || tr('Sin nombre')}</strong>
            <small>{resumir(archivo.motor, archivo.contenido)}</small>
          </>
        ) : (
          tr('Suelta aquí el archivo .json que descargaste con Exportar, o ábrelo.')
        )}
      </p>
      <button type="button" className="boton" onClick={() => selector.current?.click()}>
        <FileUp />
        {tr('Abrir archivo')}
      </button>
      <input
        ref={selector}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label={tr('Abrir un archivo de Esquemia')}
        onChange={(e) => {
          abrir(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Plantillas({ motor }: { motor: Motor }) {
  const opciones = useMemo(
    () => [
      { id: '', nombre: tr('En blanco'), descripcion: tr('Un lienzo vacío'), miniatura: null },
      ...PLANTILLAS.filter((p) => p.motor === motor).map((p) => ({
        ...p,
        nombre: tr(p.nombre),
        descripcion: tr(p.descripcion),
        miniatura: crearMiniatura(p.crear()),
      })),
    ],
    [motor],
  );
  return (
    <fieldset className="plantillas">
      <legend>{tr('Empezar con')}</legend>
      {opciones.map((p) => (
        <label key={p.id} title={p.descripcion}>
          <input type="radio" name="plantilla" value={p.id} defaultChecked={!p.id} />
          <Miniatura datos={p.miniatura} />
          <span>{p.nombre}</span>
        </label>
      ))}
    </fieldset>
  );
}
