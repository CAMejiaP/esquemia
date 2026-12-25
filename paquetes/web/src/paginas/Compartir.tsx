import type { Miembro, Proyecto, RolMiembro } from '@esquemia/nucleo';
import { type Frase, tr } from '@esquemia/nucleo';
import { UserMinus } from 'lucide-react';
import { useId, useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { Inicial } from '../componentes/Inicial.tsx';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

const ROLES: Record<RolMiembro, Frase> = {
  editor: 'Editor: cambia los diagramas',
  lector: 'Lector: solo ve y exporta',
};

/** Quien aprueba también edita: es un solo menú, y no se puede elegir algo sin sentido. */
const PERMISOS = {
  editor: { rol: 'editor', aprueba: false },
  aprueba: { rol: 'editor', aprueba: true },
  lector: { rol: 'lector', aprueba: false },
} as const;

const opciones = () =>
  (Object.entries(ROLES) as [RolMiembro, Frase][]).map(([rol, texto]) => (
    <option key={rol} value={rol}>
      {tr(texto)}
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
    <Dialogo titulo={tr('Compartir {nombre}', { nombre: proyecto.nombre })} ancho cerrar={cerrar}>
      <Formulario
        boton={tr('Compartir')}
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
            etiqueta={tr('Correo de su cuenta')}
            type="email"
            autoComplete="off"
            ayuda={tr('Debe tener una cuenta en este mismo Esquemia.')}
            autoFocus
          />
          <div className="campo">
            <label htmlFor={idRol}>{tr('Qué puede hacer')}</label>
            <select id={idRol} name="rol">
              {opciones()}
            </select>
          </div>
        </div>
      </Formulario>

      {problema && (
        <p className="error" role="alert">
          {problema}
        </p>
      )}
      <ul className="miembros" aria-label={tr('Con acceso')}>
        <li>
          <Persona
            nombre={tr('{nombre} (tú)', { nombre: usuario.nombre })}
            correo={usuario.correo}
          />
          <small>{tr('Dueño')}</small>
        </li>
        {datos?.map((m) => (
          <li key={m.id}>
            <Persona nombre={m.nombre} correo={m.correo} />
            <select
              aria-label={tr('Qué puede hacer {nombre}', { nombre: m.nombre })}
              value={m.aprueba ? 'aprueba' : m.rol}
              onChange={(e) =>
                hacer(() =>
                  pedir(
                    'PATCH',
                    `${ruta}/${m.id}`,
                    PERMISOS[e.target.value as keyof typeof PERMISOS],
                  ),
                )
              }
            >
              <option value="editor">{tr('Editor')}</option>
              <option value="aprueba">{tr('Editor, y aprueba')}</option>
              <option value="lector">{tr('Lector')}</option>
            </select>
            <button
              type="button"
              className="boton-icono"
              aria-label={tr('Quitar a {nombre}', { nombre: m.nombre })}
              title={tr('Quitar del proyecto')}
              onClick={() => hacer(() => pedir('DELETE', `${ruta}/${m.id}`))}
            >
              <UserMinus />
            </button>
          </li>
        ))}
      </ul>
      {!!datos?.length && (
        <p className="nota">
          {tr('Quien aprueba puede aceptar los cambios que otra persona propone en un diagrama.')}
        </p>
      )}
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
