import type { Miembro, Proyecto, RolMiembro } from '@esquemia/nucleo';
import { UserMinus } from 'lucide-react';
import { useId, useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { Inicial } from '../componentes/Inicial.tsx';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

const ROLES: Record<RolMiembro, string> = {
  editor: 'Editor: cambia los diagramas',
  lector: 'Lector: solo ve y exporta',
};

const opciones = Object.entries(ROLES).map(([rol, texto]) => (
  <option key={rol} value={rol}>
    {texto}
  </option>
));

/** Con quién se comparte un proyecto. Solo lo abre su dueño. */
export function Compartir({ proyecto, cerrar }: { proyecto: Proyecto; cerrar: () => void }) {
  const usuario = useUsuario();
  const ruta = `/proyectos/${proyecto.id}/miembros`;
  const { datos, error, recargar } = useDatos<Miembro[]>(ruta);
  const idRol = useId();
  const [fallo, setFallo] = useState('');

  const hacer = async (accion: () => Promise<unknown>) => {
    setFallo('');
    try {
      await accion();
    } catch (e) {
      setFallo((e as Error).message);
    }
    await recargar();
  };
  const problema = fallo || error?.message;

  return (
    <Dialogo titulo={`Compartir ${proyecto.nombre}`} ancho cerrar={cerrar}>
      <Formulario
        boton="Compartir"
        limpiar
        enviar={async (campos) => {
          await pedir('POST', ruta, campos);
          setFallo('');
          await recargar();
        }}
      >
        <div className="invitar">
          <Campo
            name="correo"
            etiqueta="Correo de su cuenta"
            type="email"
            autoComplete="off"
            ayuda="Debe tener una cuenta en este mismo Esquemia."
            autoFocus
          />
          <div className="campo">
            <label htmlFor={idRol}>Qué puede hacer</label>
            <select id={idRol} name="rol">
              {opciones}
            </select>
          </div>
        </div>
      </Formulario>

      {problema && (
        <p className="error" role="alert">
          {problema}
        </p>
      )}
      <ul className="miembros" aria-label="Con acceso">
        <li>
          <Persona nombre={`${usuario.nombre} (tú)`} correo={usuario.correo} />
          <small>Dueño</small>
        </li>
        {datos?.map((m) => (
          <li key={m.id}>
            <Persona nombre={m.nombre} correo={m.correo} />
            <select
              aria-label={`Qué puede hacer ${m.nombre}`}
              value={m.rol}
              onChange={(e) =>
                hacer(() => pedir('PATCH', `${ruta}/${m.id}`, { rol: e.target.value }))
              }
            >
              <option value="editor">Editor</option>
              <option value="lector">Lector</option>
            </select>
            <button
              type="button"
              className="boton-icono"
              aria-label={`Quitar a ${m.nombre}`}
              title="Quitar del proyecto"
              onClick={() => hacer(() => pedir('DELETE', `${ruta}/${m.id}`))}
            >
              <UserMinus />
            </button>
          </li>
        ))}
      </ul>
    </Dialogo>
  );
}

const Persona = ({ nombre, correo }: { nombre: string; correo: string }) => (
  <div className="cuenta">
    <Inicial nombre={nombre} />
    <span>
      <strong>{nombre}</strong>
      <small>{correo}</small>
    </span>
  </div>
);
