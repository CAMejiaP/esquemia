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
import { pedir } from '../api.ts';
import { Campo } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { useDatos } from '../useDatos.ts';
import { FormularioConexion, GuardarContrasena } from './FormularioConexion.tsx';
import { donde, leerBase } from './lectura.ts';

interface Props {
  proyecto: number;
  esDueno: boolean;
  /** El del diagrama. Sin él valen las de cualquiera. */
  motor?: MotorConConexion;
  /** La que sale elegida al principio. */
  inicial?: number | undefined;
  alLeer: (lectura: Lectura, conexion: Pick<Conexion, 'nombre' | 'motor'>) => void | Promise<void>;
  cerrar: () => void;
}

/** Elegir una conexión del proyecto, o crearla, y leer la base con ella. */
export function ElegirConexion({ proyecto, esDueno, motor, inicial, alLeer, cerrar }: Props) {
  const ruta = `/proyectos/${proyecto}/conexiones`;
  const { datos, error, recargar } = useDatos<ListaConexiones>(ruta);
  const [elegida, setElegida] = useState<number | null>(inicial ?? null);
  /** La que se está cambiando, o `nueva`. */
  const [editando, setEditando] = useState<Conexion | 'nueva' | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [contrasena, setContrasena] = useState('');
  const [guardar, setGuardar] = useState(false);
  const [fallo, setFallo] = useState('');
  const [leyendo, setLeyendo] = useState(false);

  if (error) return <p className="error">{error.message}</p>;
  // Quien solo puede ver el proyecto no llega aquí.
  if (!datos || datos.puede === 'ver') return null;
  const propias = datos.conexiones.filter((c) => !motor || c.motor === motor);
  const puedeCrear = datos.puede === 'crear';
  const actual = propias.find((c) => c.id === elegida) ?? propias[0];

  if (!propias.length && datos.puede !== 'crear') {
    return (
      <p>
        {motor
          ? tr('Este proyecto no tiene conexiones a {motor}.', { motor: nombreMotor(motor) })
          : tr('Este proyecto no tiene conexiones.')}{' '}
        {tr('Las agrega quien puede conectar bases.')}
      </p>
    );
  }

  const leer = async (
    id: number,
    conexion: Pick<Conexion, 'nombre' | 'motor'>,
    escrita: string | null,
  ) => {
    setLeyendo(true);
    setFallo('');
    try {
      await alLeer(await leerBase(id, escrita), conexion);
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
        boton={conexion ? tr('Guardar y leer') : tr('Conectar y leer')}
        cancelar={() => (propias.length ? setEditando(null) : cerrar())}
        enviar={async (nueva: ConexionNueva, escrita, guardada) => {
          let id = conexion?.id;
          if (id === undefined) {
            id = (await pedir<{ id: number }>('POST', ruta, nueva)).id;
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
          await leer(id, nueva, escrita || !conexion?.guardada ? escrita : null);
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
    await leer(actual.id, actual, actual.guardada ? null : contrasena);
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
        <legend>{tr('Conexiones del proyecto')}</legend>
        {propias.map((c) => (
          <label key={c.id} className="conexion">
            <input
              type="radio"
              name="conexion"
              checked={c === actual}
              onChange={() => elegir(c.id)}
            />
            {!motor && <IconoMotor motor={c.motor} />}
            <span>
              <strong>{c.nombre}</strong>
              <small>{donde(c)}</small>
            </span>
            {c === actual && (puedeCrear || esDueno) && (
              <span className="acciones">
                {puedeCrear && (
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Cambiar {nombre}', { nombre: c.nombre })}
                    title={tr('Cambiar')}
                    onClick={() => setEditando(c)}
                  >
                    <Pencil />
                  </button>
                )}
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
          {(puedeCrear || esDueno) && (
            <button
              type="button"
              className="enlace"
              onClick={() => hacer(() => pedir('DELETE', `/conexiones/${actual.id}/contrasena`))}
            >
              {tr('Dejar de guardarla')}
            </button>
          )}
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
          {puedeCrear && <GuardarContrasena valor={guardar} cambiar={setGuardar} />}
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
        {puedeCrear && (
          <button type="button" className="boton" onClick={() => setEditando('nueva')}>
            <Plus />
            {tr('Nueva conexión')}
          </button>
        )}
      </div>
    </form>
  );
}
