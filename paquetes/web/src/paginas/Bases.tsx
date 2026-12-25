import type { Conexion, ConexionNueva, ListaConexiones, Proyecto } from '@esquemia/nucleo';
import { nombreMotor, tr } from '@esquemia/nucleo';
import { FolderInput, Pencil, Plus, Trash2, Workflow } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { FormularioConexion } from '../conexiones/FormularioConexion.tsx';
import { donde, leerBase } from '../conexiones/lectura.ts';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

type Abierto =
  | { tipo: 'nueva' }
  | { tipo: 'cambiar' | 'borrar' | 'pasar' | 'borrar suelta'; conexion: Conexion };

interface Props {
  proyecto: Proyecto;
  crearDiagrama: (conexion: number) => void;
}

/** Las conexiones a bases reales del proyecto. Las usan todos los que lo pueden editar. */
export function Bases({ proyecto, crearDiagrama }: Props) {
  const ruta = `/proyectos/${proyecto.id}/conexiones`;
  const { datos, error, recargar } = useDatos<ListaConexiones>(ruta);
  const { datos: sueltas = [], recargar: recargarSueltas } = useDatos<Conexion[]>('/conexiones');
  const { conectaBases } = useUsuario();
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const cerrar = () => setAbierto(null);
  const terminar = async () => {
    await Promise.all([recargar(), recargarSueltas()]);
    cerrar();
  };

  if (error) return <p className="error">{error.message}</p>;
  if (!datos) return null;
  const puedeCrear = datos.puede === 'crear';
  const esDueno = proyecto.rol === 'dueno';
  const conSueltas = datos.puede !== 'ver' && sueltas.length > 0;
  if (!datos.conexiones.length && !puedeCrear && !conSueltas) return null;

  return (
    <section aria-labelledby="bases">
      <div className="encabezado subencabezado">
        <h2 id="bases">
          {tr('Bases')} {datos.conexiones.length > 0 && <small>{datos.conexiones.length}</small>}
        </h2>
        {puedeCrear && (
          <button type="button" className="boton" onClick={() => setAbierto({ tipo: 'nueva' })}>
            <Plus />
            {tr('Nueva conexión')}
          </button>
        )}
      </div>
      {!datos.conexiones.length && puedeCrear && (
        <p className="nota">
          {tr(
            'Conecta una base que ya existe para dibujarla y sacar los cambios. Quienes puedan editar el proyecto también podrán usarla.',
          )}
        </p>
      )}
      <ul className="bases">
        {datos.puede === 'ver'
          ? datos.conexiones.map((c) => (
              <li key={c.id} className="conexion">
                <IconoMotor motor={c.motor} />
                <span>
                  <strong>{c.nombre}</strong>
                  <small>{nombreMotor(c.motor)}</small>
                </span>
              </li>
            ))
          : datos.conexiones.map((c) => (
              <Fila key={c.id} conexion={c}>
                <button
                  type="button"
                  className="boton boton-suave"
                  aria-label={tr('Crear un diagrama desde {nombre}', { nombre: c.nombre })}
                  onClick={() => crearDiagrama(c.id)}
                >
                  <Workflow />
                  <span className="solo-ancho">{tr('Crear diagrama')}</span>
                </button>
                {puedeCrear && (
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={tr('Cambiar {nombre}', { nombre: c.nombre })}
                    title={tr('Cambiar')}
                    onClick={() => setAbierto({ tipo: 'cambiar', conexion: c })}
                  >
                    <Pencil />
                  </button>
                )}
                {(puedeCrear || esDueno) && (
                  <BotonBorrar
                    nombre={c.nombre}
                    borrar={() => setAbierto({ tipo: 'borrar', conexion: c })}
                  />
                )}
              </Fila>
            ))}
      </ul>

      {conSueltas && (
        <>
          <p className="nota">
            {conectaBases
              ? tr(
                  'Tus conexiones sin proyecto. Las creaste antes de la versión 1.4.1 y nadie más las ve: para usarlas, pásalas a un proyecto.',
                )
              : tr(
                  'Tus conexiones sin proyecto. Las creaste antes de la versión 1.4.1 y nadie más las ve. Para pasarlas a un proyecto, pídele a quien administra Esquemia que te deje conectar bases.',
                )}
          </p>
          <ul className="bases">
            {sueltas.map((c) => (
              <Fila key={c.id} conexion={c}>
                {conectaBases && (
                  <button
                    type="button"
                    className="boton boton-suave"
                    aria-label={tr('Pasar {nombre} a este proyecto', { nombre: c.nombre })}
                    onClick={() => setAbierto({ tipo: 'pasar', conexion: c })}
                  >
                    <FolderInput />
                    <span className="solo-ancho">{tr('Pasar a este proyecto')}</span>
                  </button>
                )}
                <BotonBorrar
                  nombre={c.nombre}
                  borrar={() => setAbierto({ tipo: 'borrar suelta', conexion: c })}
                />
              </Fila>
            ))}
          </ul>
        </>
      )}

      {(abierto?.tipo === 'nueva' || abierto?.tipo === 'cambiar') && (
        <EditarConexion
          ruta={ruta}
          conexion={abierto.tipo === 'cambiar' ? abierto.conexion : null}
          recargar={recargar}
          cerrar={cerrar}
        />
      )}
      {(abierto?.tipo === 'borrar' || abierto?.tipo === 'borrar suelta') && (
        <Dialogo
          titulo={tr('¿Borrar {nombre}?', { nombre: abierto.conexion.nombre })}
          cerrar={cerrar}
        >
          <p>
            {abierto.tipo === 'borrar'
              ? tr('Nadie del proyecto podrá volver a leerla. Los diagramas y la base no cambian.')
              : tr('Los diagramas y la base no cambian.')}
          </p>
          <Formulario
            boton={tr('Borrar conexión')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `/conexiones/${abierto.conexion.id}`);
              await terminar();
            }}
          />
        </Dialogo>
      )}
      {abierto?.tipo === 'pasar' && (
        <Dialogo
          titulo={tr('Pasar {nombre} a este proyecto', { nombre: abierto.conexion.nombre })}
          cerrar={cerrar}
        >
          <p>
            {tr(
              'Quienes puedan editar {proyecto} podrán usarla para leer la estructura de la base.',
              {
                proyecto: proyecto.nombre,
              },
            )}
          </p>
          <Formulario
            boton={tr('Pasarla')}
            cancelar={cerrar}
            enviar={async (campos) => {
              await pedir('PUT', `/conexiones/${abierto.conexion.id}/proyecto`, {
                proyecto: proyecto.id,
                conContrasena: campos.conContrasena === 'on',
              });
              await terminar();
            }}
          >
            {abierto.conexion.guardada && (
              <label className="opcion opcion-con-nota">
                <input type="checkbox" name="conContrasena" />
                <span>
                  {tr('Pasar también su contraseña')}
                  <small>
                    {tr(
                      'Podrán leer la base sin escribirla ni verla. Si no, cada persona la escribe.',
                    )}
                  </small>
                </span>
              </label>
            )}
          </Formulario>
        </Dialogo>
      )}
    </section>
  );
}

const Fila = ({ conexion: c, children }: { conexion: Conexion; children: React.ReactNode }) => (
  <li className="conexion">
    <IconoMotor motor={c.motor} />
    <span>
      <strong>{c.nombre}</strong>
      <small>
        {donde(c)}
        {!c.guardada && ` · ${tr('Pide la contraseña')}`}
      </small>
    </span>
    <span className="acciones">{children}</span>
  </li>
);

const BotonBorrar = ({ nombre, borrar }: { nombre: string; borrar: () => void }) => (
  <button
    type="button"
    className="boton-icono"
    aria-label={tr('Borrar {nombre}', { nombre })}
    title={tr('Borrar')}
    onClick={borrar}
  >
    <Trash2 />
  </button>
);

interface PropsEditar {
  ruta: string;
  conexion: Conexion | null;
  recargar: () => Promise<void>;
  cerrar: () => void;
}

/** Guarda la conexión y la prueba. Si no responde se queda guardada, para corregirla aquí mismo. */
function EditarConexion({ ruta, conexion, recargar, cerrar }: PropsEditar) {
  const [id, setId] = useState(conexion?.id);

  const enviar = async (nueva: ConexionNueva, escrita: string, guardar: boolean) => {
    let suya = id;
    if (suya === undefined) {
      suya = (await pedir<{ id: number }>('POST', ruta, nueva)).id;
      setId(suya);
    } else {
      await pedir('PUT', `/conexiones/${suya}`, nueva);
      if (!guardar) await pedir('DELETE', `/conexiones/${suya}/contrasena`);
    }
    await recargar();
    // Sin contraseña a mano no se puede probar, y a veces no la tiene quien crea la conexión.
    if (escrita || (conexion?.guardada && guardar)) {
      try {
        await leerBase(suya, escrita || null);
      } catch (e) {
        throw new Error(
          tr('La conexión quedó guardada, pero no se pudo leer la base. {motivo}', {
            motivo: (e as Error).message,
          }),
        );
      }
    }
    cerrar();
  };

  return (
    <Dialogo
      titulo={conexion ? tr('Cambiar la conexión') : tr('Nueva conexión')}
      ancho
      cerrar={cerrar}
    >
      <FormularioConexion
        conexion={conexion}
        boton={tr('Guardar y probar')}
        enviar={enviar}
        cancelar={cerrar}
      />
    </Dialogo>
  );
}
