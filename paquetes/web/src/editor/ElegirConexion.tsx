import {
  type Conexion,
  type ConexionNueva,
  type Lectura,
  type ListaConexiones,
  type MotorConConexion,
  nombreMotor,
  tr,
} from '@esquemia/nucleo';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { pedir } from '../api.ts';
import { Campo } from '../componentes/Formulario.tsx';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';
import { FormularioConexion, GuardarContrasena } from './FormularioConexion.tsx';

interface Props {
  motor: MotorConConexion;
  diagrama: number;
  alLeer: (lectura: Lectura, origen: string) => void;
  cerrar: () => void;
}

const donde = (c: Conexion) =>
  `${c.usuario && `${c.usuario}@`}${c.servidor}:${c.puerto}/${c.base}${c.esquema && ` · ${c.esquema}`}`;

/** Elegir una conexión propia, o crearla, y leer la base con ella. */
export function ElegirConexion({ motor, diagrama, alLeer, cerrar }: Props) {
  const { esAdministrador } = useUsuario();
  const { datos, error, recargar } = useDatos<ListaConexiones>('/conexiones');
  const [elegida, setElegida] = useState<number | null>(null);
  /** La que se está cambiando, o `nueva`. */
  const [editando, setEditando] = useState<Conexion | 'nueva' | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [contrasena, setContrasena] = useState('');
  const [guardar, setGuardar] = useState(false);
  const [fallo, setFallo] = useState('');
  const [leyendo, setLeyendo] = useState(false);

  if (error) return <p className="error">{error.message}</p>;
  if (!datos) return null;
  const propias = datos.conexiones.filter((c) => c.motor === motor);
  const actual = propias.find((c) => c.id === elegida) ?? propias[0];

  if (!datos.activas) {
    return (
      <>
        <p>
          {esAdministrador
            ? tr(
                'Las conexiones están apagadas. Actívalas y di a qué servidores se puede conectar Esquemia.',
              )
            : tr(
                'Las conexiones están apagadas. Pídele a quien administra Esquemia que las active.',
              )}
        </p>
        {esAdministrador && (
          <div className="acciones">
            <Link to="/administracion" className="boton boton-principal">
              {tr('Ir a Administración')}
            </Link>
          </div>
        )}
      </>
    );
  }

  const leer = async (id: number, origen: string, escrita: string | null) => {
    setLeyendo(true);
    setFallo('');
    try {
      const lectura = await pedir<Lectura>('POST', `/diagramas/${diagrama}/leer-base`, {
        conexion: id,
        contrasena: escrita,
      });
      alLeer(lectura, origen);
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setLeyendo(false);
    }
  };

  const elegir = (id: number | null) => {
    setElegida(id);
    setBorrando(false);
    setContrasena('');
    setGuardar(false);
    setFallo('');
  };

  if (editando || (!propias.length && !leyendo && !fallo)) {
    const conexion = editando === 'nueva' ? null : editando;
    return (
      <FormularioConexion
        motor={motor}
        conexion={conexion}
        cancelar={() => (propias.length ? setEditando(null) : cerrar())}
        enviar={async (nueva: ConexionNueva, escrita, guardada) => {
          let id = conexion?.id;
          if (id === undefined) {
            id = (await pedir<{ id: number }>('POST', '/conexiones', nueva)).id;
          } else {
            await pedir('PUT', `/conexiones/${id}`, nueva);
            if (conexion?.guardada && !guardada) {
              await pedir('DELETE', `/conexiones/${id}/contrasena`);
            }
          }
          await recargar();
          elegir(id);
          setContrasena(escrita);
          setGuardar(guardada);
          setEditando(null);
          // Al cambiar otra cosa, la contraseña guardada sigue sirviendo.
          await leer(id, nueva.nombre, escrita || !conexion?.guardada ? escrita : null);
        }}
      />
    );
  }

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (!actual) return;
    if (guardar && contrasena) {
      const { id, guardada, ...suya } = actual;
      try {
        await pedir('PUT', `/conexiones/${id}`, { ...suya, contrasena });
      } catch (e) {
        setFallo((e as Error).message);
        return;
      }
      await recargar();
    }
    await leer(actual.id, actual.nombre, actual.guardada ? null : contrasena);
  };

  const hacer = async (accion: () => Promise<unknown>) => {
    try {
      await accion();
      elegir(null);
    } catch (e) {
      setFallo((e as Error).message);
    }
    await recargar();
  };

  return (
    <form className="formulario" onSubmit={enviar}>
      <fieldset className="conexiones">
        <legend>{tr('Tus conexiones de {motor}', { motor: nombreMotor(motor) })}</legend>
        {propias.map((c) => (
          <label key={c.id} className="conexion">
            <input
              type="radio"
              name="conexion"
              checked={c === actual}
              onChange={() => elegir(c.id)}
            />
            <span>
              <strong>{c.nombre}</strong>
              <small>{donde(c)}</small>
            </span>
            {c === actual && (
              <span className="acciones">
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Cambiar {nombre}', { nombre: c.nombre })}
                  title={tr('Cambiar')}
                  onClick={() => setEditando(c)}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Borrar {nombre}', { nombre: c.nombre })}
                  title={tr('Borrar')}
                  onClick={() => setBorrando(true)}
                >
                  <Trash2 />
                </button>
              </span>
            )}
          </label>
        ))}
      </fieldset>
      {borrando && actual ? (
        <div className="confirmar" role="alert">
          <span>{tr('¿Borrar {nombre}?', { nombre: actual.nombre })}</span>
          <button
            type="button"
            className="boton boton-peligro"
            onClick={() => hacer(() => pedir('DELETE', `/conexiones/${actual.id}`))}
          >
            {tr('Borrar')}
          </button>
          <button type="button" className="boton" onClick={() => setBorrando(false)}>
            {tr('Cancelar')}
          </button>
        </div>
      ) : actual?.guardada ? (
        <p className="nota">
          {tr('Se usa la contraseña guardada.')}{' '}
          <button
            type="button"
            className="enlace"
            onClick={() => hacer(() => pedir('DELETE', `/conexiones/${actual.id}/contrasena`))}
          >
            {tr('Dejar de guardarla')}
          </button>
        </p>
      ) : (
        <>
          <Campo
            name="contrasena"
            etiqueta={tr('Contraseña')}
            type="password"
            autoComplete="off"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
          />
          <GuardarContrasena valor={guardar} cambiar={setGuardar} />
        </>
      )}
      {fallo && (
        <p className="error" role="alert">
          {fallo}
        </p>
      )}
      <div className="acciones">
        <button type="submit" className="boton boton-principal" disabled={leyendo || !actual}>
          {leyendo ? tr('Leyendo la base…') : tr('Leer la base')}
        </button>
        <button type="button" className="boton" onClick={() => setEditando('nueva')}>
          <Plus />
          {tr('Nueva conexión')}
        </button>
      </div>
    </form>
  );
}
