import {
  crearMiniatura,
  MOTORES,
  type Motor,
  PLANTILLAS,
  type Proyecto,
  type ResumenDiagrama,
} from '@esquemia/nucleo';
import {
  ChevronRight,
  FolderOpen,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { EtiquetaMotor } from '../componentes/EtiquetaMotor.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { fecha, haceCuanto } from '../fecha.ts';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';
import { Compartir } from './Compartir.tsx';

type Abierto =
  | { tipo: 'editar' | 'borrar' | 'crear' | 'compartir' | 'salir' }
  | { tipo: 'renombrar' | 'quitar'; diagrama: ResumenDiagrama };

const DESCRIPCION: Record<Motor, string> = {
  mysql: 'Tablas, relaciones y script .sql',
  postgresql: 'Tablas, listas, jsonb y script .sql',
  mongodb: 'Colecciones, validaciones y script para mongosh',
};

const cuantas = ({ motor, tablas: n }: ResumenDiagrama) => {
  const [una, varias] = motor === 'mongodb' ? ['colección', 'colecciones'] : ['tabla', 'tablas'];
  return `${n} ${n === 1 ? una : varias}`;
};

export function PaginaProyecto() {
  const { id } = useParams();
  const ruta = `/proyectos/${id}`;
  const { datos: proyecto, error, recargar } = useDatos<Proyecto>(ruta);
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const [motor, setMotor] = useState<Motor>('mysql');
  const navegar = useNavigate();
  const usuario = useUsuario();
  const cerrar = () => setAbierto(null);
  const terminar = async () => {
    await recargar();
    cerrar();
  };

  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!proyecto) return null;

  const esDueno = proyecto.rol === 'dueno';
  const puedeEditar = proyecto.rol !== 'lector';

  const crear = puedeEditar && (
    <button
      type="button"
      className="boton boton-principal"
      onClick={() => {
        setMotor('mysql');
        setAbierto({ tipo: 'crear' });
      }}
    >
      <Plus />
      Nuevo diagrama
    </button>
  );

  return (
    <>
      <div className="encabezado">
        <div>
          <p className="migas">
            <Link to="/">Proyectos</Link>
            <ChevronRight aria-hidden="true" />
          </p>
          <h1 className="titulo-proyecto">
            <FolderOpen aria-hidden="true" />
            {proyecto.nombre}
          </h1>
          {proyecto.descripcion && <p className="tenue">{proyecto.descripcion}</p>}
          {!esDueno && (
            <p className="tenue compartido">
              <Users aria-hidden="true" />
              Proyecto de {proyecto.dueno}.{' '}
              {puedeEditar ? 'Puedes editarlo.' : 'Solo puedes verlo.'}
            </p>
          )}
        </div>
        <div className="acciones">
          {esDueno ? (
            <>
              {!EN_DEMO && (
                <button
                  type="button"
                  className="boton"
                  onClick={() => setAbierto({ tipo: 'compartir' })}
                >
                  <UserPlus />
                  Compartir
                  {proyecto.miembros > 0 && <small>{proyecto.miembros}</small>}
                </button>
              )}
              <button
                type="button"
                className="boton-icono"
                aria-label="Editar proyecto"
                title="Editar proyecto"
                onClick={() => setAbierto({ tipo: 'editar' })}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="boton-icono"
                aria-label="Borrar proyecto"
                title="Borrar proyecto"
                onClick={() => setAbierto({ tipo: 'borrar' })}
              >
                <Trash2 />
              </button>
            </>
          ) : (
            <button type="button" className="boton" onClick={() => setAbierto({ tipo: 'salir' })}>
              <LogOut />
              Salir del proyecto
            </button>
          )}
        </div>
      </div>

      {proyecto.diagramas.length > 0 && (
        <div className="encabezado subencabezado">
          <h2>
            Diagramas <small>{proyecto.diagramas.length}</small>
          </h2>
          {crear}
        </div>
      )}

      {proyecto.diagramas.length === 0 && (
        <div className="vacio">
          <Miniatura datos={null} />
          <h2>Este proyecto no tiene diagramas</h2>
          {puedeEditar && <p>Empieza en blanco o con un ejemplo que puedas cambiar.</p>}
          {crear}
        </div>
      )}
      <ul className="tarjetas">
        {proyecto.diagramas.map((d) => (
          <li key={d.id} className="tarjeta">
            <Miniatura datos={d.miniatura} />
            <div className="tarjeta-texto">
              <Link to={`/diagramas/${d.id}`}>{d.nombre}</Link>
              <small title={fecha(d.fechaModificacion)}>
                <EtiquetaMotor motor={d.motor} />
                {`${cuantas(d)} · ${haceCuanto(d.fechaModificacion)}`}
              </small>
            </div>
            <div className="tarjeta-acciones">
              {puedeEditar && (
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={`Renombrar ${d.nombre}`}
                  title="Renombrar"
                  onClick={() => setAbierto({ tipo: 'renombrar', diagrama: d })}
                >
                  <Pencil />
                </button>
              )}
              {esDueno && (
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={`Borrar ${d.nombre}`}
                  title="Borrar"
                  onClick={() => setAbierto({ tipo: 'quitar', diagrama: d })}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {abierto?.tipo === 'crear' && (
        <Dialogo titulo="Nuevo diagrama" ancho cerrar={cerrar}>
          <Formulario
            boton="Crear diagrama"
            cancelar={cerrar}
            enviar={async (campos) => {
              const { id } = await pedir<{ id: number }>('POST', `${ruta}/diagramas`, campos);
              navegar(`/diagramas/${id}`);
            }}
          >
            <Campo name="nombre" etiqueta="Nombre" placeholder="Ventas" autoFocus />
            <fieldset className="motores">
              <legend>
                Motor <small>No se puede cambiar después</small>
              </legend>
              {MOTORES.map((m, i) => (
                <label key={m.id}>
                  <input
                    type="radio"
                    name="motor"
                    value={m.id}
                    defaultChecked={i === 0}
                    onChange={() => setMotor(m.id)}
                  />
                  <span>
                    <strong>{m.nombre}</strong>
                    <small>{DESCRIPCION[m.id]}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <Plantillas key={motor} motor={motor} />
          </Formulario>
        </Dialogo>
      )}
      {abierto?.tipo === 'compartir' && <Compartir proyecto={proyecto} cerrar={terminar} />}
      {abierto?.tipo === 'salir' && (
        <Dialogo titulo={`¿Salir de ${proyecto.nombre}?`} cerrar={cerrar}>
          <p>
            Dejas de ver sus diagramas. Para volver, {proyecto.dueno} tiene que invitarte otra vez.
          </p>
          <Formulario
            boton="Salir del proyecto"
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `${ruta}/miembros/${usuario.id}`);
              navegar('/', { replace: true });
            }}
          />
        </Dialogo>
      )}
      {abierto?.tipo === 'editar' && (
        <Dialogo titulo="Editar proyecto" cerrar={cerrar}>
          <Formulario
            boton="Guardar"
            cancelar={cerrar}
            enviar={async (campos) => {
              await pedir('PUT', ruta, campos);
              await terminar();
            }}
          >
            <Campo name="nombre" etiqueta="Nombre" defaultValue={proyecto.nombre} autoFocus />
            <Campo
              name="descripcion"
              etiqueta="Descripción (opcional)"
              defaultValue={proyecto.descripcion}
            />
          </Formulario>
        </Dialogo>
      )}
      {abierto?.tipo === 'borrar' && (
        <Dialogo titulo={`¿Borrar ${proyecto.nombre}?`} cerrar={cerrar}>
          <p>
            Se borran también sus diagramas
            {proyecto.miembros > 0 && ', y lo pierden las personas con quienes lo compartes'}. No se
            puede deshacer.
          </p>
          <Formulario
            boton="Borrar proyecto"
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', ruta);
              navegar('/', { replace: true });
            }}
          />
        </Dialogo>
      )}
      {abierto?.tipo === 'renombrar' && (
        <Dialogo titulo="Renombrar diagrama" cerrar={cerrar}>
          <Formulario
            boton="Guardar"
            cancelar={cerrar}
            enviar={async (campos) => {
              await pedir('PUT', `/diagramas/${abierto.diagrama.id}`, campos);
              await terminar();
            }}
          >
            <Campo
              name="nombre"
              etiqueta="Nombre"
              defaultValue={abierto.diagrama.nombre}
              autoFocus
            />
          </Formulario>
        </Dialogo>
      )}
      {abierto?.tipo === 'quitar' && (
        <Dialogo titulo={`¿Borrar ${abierto.diagrama.nombre}?`} cerrar={cerrar}>
          <p>No se puede deshacer.</p>
          <Formulario
            boton="Borrar diagrama"
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `/diagramas/${abierto.diagrama.id}`);
              await terminar();
            }}
          />
        </Dialogo>
      )}
    </>
  );
}

function Plantillas({ motor }: { motor: Motor }) {
  const opciones = useMemo(
    () => [
      { id: '', nombre: 'En blanco', descripcion: 'Un lienzo vacío', miniatura: null },
      ...PLANTILLAS.filter((p) => p.motor === motor).map((p) => ({
        ...p,
        miniatura: crearMiniatura(p.crear()),
      })),
    ],
    [motor],
  );
  return (
    <fieldset className="plantillas">
      <legend>Empezar con</legend>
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
