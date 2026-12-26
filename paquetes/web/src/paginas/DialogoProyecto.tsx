import { type ResumenProyecto, tr } from '@esquemia/nucleo';
import { LogOut, Pencil, Trash2 } from 'lucide-react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';

export type QueProyecto = 'editar' | 'borrar' | 'salir';

type Suyo = Pick<
  ResumenProyecto,
  'id' | 'nombre' | 'descripcion' | 'dueno' | 'miembros' | 'rol' | 'mcp'
>;

export const cuantosDiagramas = (n: number) =>
  n === 0 ? tr('Sin diagramas') : n === 1 ? tr('1 diagrama') : tr('{n} diagramas', { n });

interface PropsOpciones {
  proyecto: Pick<Suyo, 'rol'>;
  elegir: (que: QueProyecto) => void;
}

/** Lo que va en el menú de un proyecto, en la lista y en su página. */
export const OpcionesProyecto = ({ proyecto, elegir }: PropsOpciones) =>
  proyecto.rol === 'dueno' ? (
    <>
      <button type="button" onClick={() => elegir('editar')}>
        <Pencil />
        {tr('Editar proyecto')}
      </button>
      <button type="button" onClick={() => elegir('borrar')}>
        <Trash2 />
        {tr('Borrar proyecto')}
      </button>
    </>
  ) : (
    <button type="button" onClick={() => elegir('salir')}>
      <LogOut />
      {tr('Salir del proyecto')}
    </button>
  );

interface Props {
  que: QueProyecto;
  proyecto: Suyo;
  cerrar: () => void;
  alCambiar: () => Promise<void>;
  /** Se borró, o quien mira salió de él. */
  alPerder: () => Promise<void>;
}

export function DialogoProyecto({ que, proyecto, cerrar, alCambiar, alPerder }: Props) {
  const usuario = useUsuario();
  const { hayMcp } = useSesion();
  const ruta = `/proyectos/${proyecto.id}`;
  if (que === 'salir') {
    return (
      <Dialogo titulo={tr('¿Salir de {nombre}?', { nombre: proyecto.nombre })} cerrar={cerrar}>
        <p>
          {tr('Dejas de ver sus diagramas. Para volver, {dueno} tiene que invitarte otra vez.', {
            dueno: proyecto.dueno,
          })}
        </p>
        <Formulario
          boton={tr('Salir del proyecto')}
          peligro
          cancelar={cerrar}
          enviar={async () => {
            await pedir('DELETE', `${ruta}/miembros/${usuario.id}`);
            await alPerder();
          }}
        />
      </Dialogo>
    );
  }
  if (que === 'borrar') {
    return (
      <Dialogo titulo={tr('¿Borrar {nombre}?', { nombre: proyecto.nombre })} cerrar={cerrar}>
        <p>
          {proyecto.miembros > 0
            ? tr(
                'Se borran también sus diagramas, y lo pierden las personas con quienes lo compartes. No se puede deshacer.',
              )
            : tr('Se borran también sus diagramas. No se puede deshacer.')}
        </p>
        <Formulario
          boton={tr('Borrar proyecto')}
          peligro
          cancelar={cerrar}
          enviar={async () => {
            await pedir('DELETE', ruta);
            await alPerder();
          }}
        />
      </Dialogo>
    );
  }
  return (
    <Dialogo titulo={tr('Editar proyecto')} cerrar={cerrar}>
      <Formulario
        boton={tr('Guardar')}
        cancelar={cerrar}
        enviar={async ({ mcp, ...campos }) => {
          await pedir('PUT', ruta, { ...campos, ...(hayMcp && { mcp: mcp !== undefined }) });
          await alCambiar();
        }}
      >
        <Campo name="nombre" etiqueta={tr('Nombre')} defaultValue={proyecto.nombre} autoFocus />
        <Campo
          name="descripcion"
          etiqueta={tr('Descripción (opcional)')}
          defaultValue={proyecto.descripcion}
        />
        {hayMcp && (
          <label className="ajuste">
            <span>
              <strong>{tr('Permitir conexiones MCP')}</strong>
              <small>
                {tr('Si lo apagas, ninguna clave llega a este proyecto, tampoco las que ya hay.')}
              </small>
            </span>
            <input
              type="checkbox"
              name="mcp"
              className="interruptor"
              defaultChecked={proyecto.mcp}
            />
          </label>
        )}
      </Formulario>
    </Dialogo>
  );
}
