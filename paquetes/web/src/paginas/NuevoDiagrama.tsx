import {
  crearMiniatura,
  type Frase,
  type ListaConexiones,
  MOTORES,
  type Motor,
  PLANTILLAS,
  type Proyecto,
  tr,
} from '@esquemia/nucleo';
import { useMemo, useState } from 'react';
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
import { pideAislar } from '../probar/probar.ts';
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
const queSeHace = (motor: Motor, como: ComoSePrueba) =>
  como !== 'falta' || pideAislar(motor)
    ? QUE_SE_HACE[como]
    : EN_DEMO
      ? '{motor} no corre en un navegador. En tu propia instalación de Esquemia se puede encender uno de prueba, y «Probar» lo usa con filas de ejemplo.'
      : 'Para probar aquí hace falta un {motor} aparte, que solo sirve para eso. Quien administra Esquemia puede encenderlo.';

/** De dónde sale un diagrama nuevo. */
type Comienzo = 'blanco' | 'base';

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
  const navegar = useNavigate();
  const { conexiones, motoresDePrueba } = useSesion();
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
      autoFocus
    />
  );

  return (
    <Dialogo titulo={tr('Nuevo diagrama')} ancho="fijo" cerrar={cerrar}>
      {conexiones && <Origen proyecto={proyecto.id} origen={origen} cambiar={setOrigen} />}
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
              {tr(DESCRIPCION[motor])}.{' '}
              {tr(queSeHace(motor, como(motor)), { motor: marcaMotor(motor) })}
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

/** Solo se pregunta si hay alguna base, o si se puede agregar una. */
function Origen(props: PropsOrigen) {
  const { datos } = useDatos<ListaConexiones>(`/proyectos/${props.proyecto}/conexiones`);
  if (!datos || (datos.puede !== 'crear' && !datos.conexiones.length)) return null;
  return (
    <fieldset className="segmentos origen">
      <legend className="oculto">{tr('Cómo empezar')}</legend>
      <OpcionOrigen {...props} cual="blanco" texto={tr('En blanco o con un ejemplo')} />
      <OpcionOrigen {...props} cual="base" texto={tr('Desde una base que ya existe')} />
    </fieldset>
  );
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
