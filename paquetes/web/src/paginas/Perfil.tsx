import { CONTRASENA_MINIMA, type ProyectoCompartido } from '@esquemia/nucleo';
import { Monitor, Moon, Sun } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';
import { guardarTema, leerTema, type Tema } from '../tema.ts';
import { useDatos } from '../useDatos.ts';

const TEMAS = [
  { id: 'sistema', nombre: 'Automático', Icono: Monitor },
  { id: 'claro', nombre: 'Claro', Icono: Sun },
  { id: 'oscuro', nombre: 'Oscuro', Icono: Moon },
] as const satisfies { id: Tema; nombre: string; Icono: typeof Sun }[];

function Seccion(props: { titulo: string; detalle: ReactNode; children: ReactNode }) {
  return (
    <section className="seccion seccion-doble">
      <div>
        <h2>{props.titulo}</h2>
        <p className="tenue">{props.detalle}</p>
      </div>
      <div className="seccion-control">{props.children}</div>
    </section>
  );
}

export function Perfil() {
  const { actualizar, hayDirectorio } = useSesion();
  const usuario = useUsuario();
  const [avisos, setAvisos] = useState<Record<string, string>>({});
  const [tema, setTema] = useState(leerTema);
  const [borrando, setBorrando] = useState(false);
  const avisar = (seccion: string, texto: string) => setAvisos({ [seccion]: texto });
  const aviso = (seccion: string) =>
    avisos[seccion] && (
      <p className="exito" role="status">
        {avisos[seccion]}
      </p>
    );

  return (
    <>
      <h1>Tu cuenta</h1>

      <Seccion titulo="Apariencia" detalle="Se guarda en este navegador.">
        <fieldset className="segmentos">
          <legend className="oculto">Tema</legend>
          {TEMAS.map(({ id, nombre, Icono }) => (
            <label key={id}>
              <input
                type="radio"
                name="tema"
                checked={tema === id}
                onChange={() => {
                  guardarTema(id);
                  setTema(id);
                }}
              />
              <Icono />
              {nombre}
            </label>
          ))}
        </fieldset>
      </Seccion>

      <Seccion titulo="Nombre" detalle="Así apareces en Esquemia. Se puede repetir entre cuentas.">
        <Formulario
          boton="Guardar nombre"
          enviar={async (campos) => {
            await pedir('PATCH', '/cuenta', campos);
            await actualizar();
            avisar('nombre', 'Nombre guardado.');
          }}
        >
          <Campo
            name="nombre"
            etiqueta="Nombre"
            defaultValue={usuario.nombre}
            autoComplete="name"
          />
        </Formulario>
        {aviso('nombre')}
      </Seccion>

      {usuario.conContrasena ? (
        <>
          <Seccion
            titulo="Correo"
            detalle={
              <>
                Entras con <strong>{usuario.correo}</strong>.
              </>
            }
          >
            <Formulario
              boton="Cambiar correo"
              limpiar
              enviar={async (campos) => {
                const r = await pedir<{ porConfirmar: boolean }>('POST', '/cuenta/correo', campos);
                await actualizar();
                avisar(
                  'correo',
                  r.porConfirmar
                    ? `Te enviamos un enlace a ${campos.correo}. El cambio se hace cuando lo abras.`
                    : 'Correo cambiado.',
                );
              }}
            >
              <Campo name="correo" etiqueta="Correo nuevo" type="email" autoComplete="email" />
              <Campo
                name="contrasena"
                etiqueta="Tu contraseña"
                type="password"
                autoComplete="current-password"
              />
            </Formulario>
            {aviso('correo')}
          </Seccion>

          <Seccion titulo="Contraseña" detalle="Al cambiarla se cierran tus otras sesiones.">
            <Formulario
              boton="Cambiar contraseña"
              limpiar
              enviar={async (campos) => {
                await pedir('POST', '/cuenta/contrasena', campos);
                avisar('contrasena', 'Contraseña cambiada. Cerramos tus otras sesiones.');
              }}
            >
              <Campo
                name="actual"
                etiqueta="Contraseña actual"
                type="password"
                autoComplete="current-password"
              />
              <Campo
                name="nueva"
                etiqueta="Contraseña nueva"
                type="password"
                autoComplete="new-password"
                ayuda={`Al menos ${CONTRASENA_MINIMA} caracteres.`}
              />
            </Formulario>
            {aviso('contrasena')}
          </Seccion>

          {hayDirectorio && (
            <Seccion
              titulo="Usuario de tu organización"
              detalle={
                usuario.enDirectorio
                  ? 'Tu cuenta ya está unida: entras con ese usuario o con tu contraseña de Esquemia. Aquí puedes unirla a otro.'
                  : 'Une tu cuenta para entrar también con ese usuario.'
              }
            >
              <Formulario
                boton="Unir mi cuenta"
                limpiar
                enviar={async (campos) => {
                  await pedir('POST', '/cuenta/directorio', campos);
                  await actualizar();
                  avisar('directorio', 'Cuenta unida. Ya puedes entrar con ese usuario.');
                }}
              >
                <Campo
                  name="usuario"
                  etiqueta="Usuario de tu organización"
                  autoCapitalize="none"
                  autoComplete="off"
                />
                <Campo
                  name="contrasenaDirectorio"
                  etiqueta="Contraseña de tu organización"
                  type="password"
                  autoComplete="off"
                />
                <Campo
                  name="contrasena"
                  etiqueta="Tu contraseña de Esquemia"
                  type="password"
                  autoComplete="current-password"
                />
              </Formulario>
              {aviso('directorio')}
            </Seccion>
          )}
        </>
      ) : (
        <Seccion
          titulo="Correo y contraseña"
          detalle="Entras con el usuario de tu organización, así que se cambian allá."
        >
          <p>{usuario.correo}</p>
        </Seccion>
      )}

      <Seccion
        titulo="Sesiones"
        detalle="Sal de Esquemia en todos los dispositivos, incluido este."
      >
        <Formulario
          boton="Cerrar todas las sesiones"
          enviar={async () => {
            await pedir('DELETE', '/sesiones');
            await actualizar();
          }}
        />
      </Seccion>

      <Seccion
        titulo="Borrar la cuenta"
        detalle="Se borran tu cuenta, tus proyectos y tus diagramas. Lo que compartes se lo puedes dejar a otra persona."
      >
        <button type="button" className="boton boton-peligro" onClick={() => setBorrando(true)}>
          Borrar mi cuenta
        </button>
      </Seccion>

      {borrando && <BorrarCuenta cerrar={() => setBorrando(false)} />}
    </>
  );
}

function BorrarCuenta({ cerrar }: { cerrar: () => void }) {
  const { actualizar } = useSesion();
  const { datos, error, recargar } = useDatos<ProyectoCompartido[]>('/cuenta/compartidos');
  if (!datos && !error) return null;
  return (
    <Dialogo titulo="¿Borrar tu cuenta?" cerrar={cerrar}>
      {error ? (
        <ErrorCarga error={error} reintentar={recargar} />
      ) : (
        <>
          <p>No se puede deshacer. Escribe tu contraseña para continuar.</p>
          <Formulario
            boton="Borrar mi cuenta"
            peligro
            cancelar={cerrar}
            enviar={async ({ contrasena, ...elegidos }) => {
              const proyectos = Object.entries(elegidos).map(([id, a]) => ({
                id: Number(id),
                pasarA: a ? Number(a) : null,
              }));
              try {
                await pedir('POST', '/cuenta/borrar', { contrasena, proyectos });
              } catch (e) {
                // Pudo cambiar con quién se comparte algún proyecto.
                await recargar();
                throw e;
              }
              await actualizar();
            }}
          >
            {!!datos?.length && (
              <fieldset className="heredar">
                <legend>¿Quién se queda con lo que compartes?</legend>
                {datos.map((p) => (
                  <label key={p.id} className="campo">
                    <span>{p.nombre}</span>
                    <select name={`${p.id}`}>
                      {p.miembros.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nombre} ({m.correo})
                        </option>
                      ))}
                      <option value="">Nadie: borrarlo</option>
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
            <Campo
              name="contrasena"
              etiqueta="Tu contraseña"
              type="password"
              autoComplete="current-password"
              autoFocus
            />
          </Formulario>
        </>
      )}
    </Dialogo>
  );
}
