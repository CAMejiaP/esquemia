import {
  type AntesDeBorrar,
  CONTRASENA_MINIMA,
  type Espacio,
  type Frase,
  idiomaActual,
  tr,
} from '@esquemia/nucleo';
import { Download, Monitor, Moon, Sun } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { pedir } from '../api.ts';
import { descargarCopia } from '../componentes/AbrirCopia.tsx';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { SubirCopia } from '../componentes/SubirCopia.tsx';
import { bajarCopia } from '../copiaCuenta.ts';
import { SelectorIdioma, trNodos } from '../idioma.tsx';
import { useSesion, useUsuario } from '../sesion.tsx';
import { guardarTema, leerTema, type Tema } from '../tema.ts';
import { useDatos } from '../useDatos.ts';

export const TEMAS = [
  { id: 'sistema', nombre: 'Automático', Icono: Monitor },
  { id: 'claro', nombre: 'Claro', Icono: Sun },
  { id: 'oscuro', nombre: 'Oscuro', Icono: Moon },
] as const satisfies { id: Tema; nombre: Frase; Icono: typeof Sun }[];

/** Se guarda al elegirlo. */
export function ElegirTema(props: { tema: Tema; alElegir: (tema: Tema) => void }) {
  return (
    <fieldset className="segmentos">
      <legend className="oculto">{tr('Tema')}</legend>
      {TEMAS.map(({ id, nombre, Icono }) => (
        <label key={id}>
          <input
            type="radio"
            name="tema"
            checked={props.tema === id}
            onChange={() => {
              guardarTema(id);
              props.alElegir(id);
            }}
          />
          <Icono />
          {tr(nombre)}
        </label>
      ))}
    </fieldset>
  );
}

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
      <h1>{tr('Tu cuenta')}</h1>

      <Seccion titulo={tr('Apariencia')} detalle={tr('Se guarda en este navegador.')}>
        <ElegirTema tema={tema} alElegir={setTema} />
        <SelectorIdioma />
      </Seccion>

      <Seccion
        titulo={tr('Nombre')}
        detalle={tr('Así apareces en Esquemia. Se puede repetir entre cuentas.')}
      >
        <Formulario
          boton={tr('Guardar nombre')}
          enviar={async (campos) => {
            await pedir('PATCH', '/cuenta', campos);
            await actualizar();
            avisar('nombre', tr('Nombre guardado.'));
          }}
        >
          <Campo
            name="nombre"
            etiqueta={tr('Nombre')}
            defaultValue={usuario.nombre}
            autoComplete="name"
          />
        </Formulario>
        {aviso('nombre')}
      </Seccion>

      {usuario.conContrasena ? (
        <>
          <Seccion
            titulo={tr('Correo')}
            detalle={trNodos('Entras con {destacado}.', {
              destacado: <strong>{usuario.correo}</strong>,
            })}
          >
            <Formulario
              boton={tr('Cambiar correo')}
              limpiar
              enviar={async (campos) => {
                const r = await pedir<{ porConfirmar: boolean }>('POST', '/cuenta/correo', campos);
                await actualizar();
                avisar(
                  'correo',
                  r.porConfirmar
                    ? tr('Te enviamos un enlace a {correo}. El cambio se hace cuando lo abras.', {
                        correo: campos.correo,
                      })
                    : tr('Correo cambiado.'),
                );
              }}
            >
              <Campo
                name="correo"
                etiqueta={tr('Correo nuevo')}
                type="email"
                autoComplete="email"
              />
              <Campo
                name="contrasena"
                etiqueta={tr('Tu contraseña')}
                type="password"
                autoComplete="current-password"
              />
            </Formulario>
            {aviso('correo')}
          </Seccion>

          <Seccion
            titulo={tr('Contraseña')}
            detalle={tr('Al cambiarla se cierran tus otras sesiones.')}
          >
            <Formulario
              boton={tr('Cambiar contraseña')}
              limpiar
              enviar={async (campos) => {
                await pedir('POST', '/cuenta/contrasena', campos);
                avisar('contrasena', tr('Contraseña cambiada. Cerramos tus otras sesiones.'));
              }}
            >
              <Campo
                name="actual"
                etiqueta={tr('Contraseña actual')}
                type="password"
                autoComplete="current-password"
              />
              <Campo
                name="nueva"
                etiqueta={tr('Contraseña nueva')}
                type="password"
                autoComplete="new-password"
                ayuda={tr('Al menos {minimo} caracteres.', { minimo: CONTRASENA_MINIMA })}
              />
            </Formulario>
            {aviso('contrasena')}
          </Seccion>

          {hayDirectorio && (
            <Seccion
              titulo={tr('Usuario de tu organización')}
              detalle={
                usuario.enDirectorio
                  ? tr(
                      'Tu cuenta ya está unida: entras con ese usuario o con tu contraseña de Esquemia. Aquí puedes unirla a otro.',
                    )
                  : tr('Une tu cuenta para entrar también con ese usuario.')
              }
            >
              <Formulario
                boton={tr('Unir mi cuenta')}
                limpiar
                enviar={async (campos) => {
                  await pedir('POST', '/cuenta/directorio', campos);
                  await actualizar();
                  avisar('directorio', tr('Cuenta unida. Ya puedes entrar con ese usuario.'));
                }}
              >
                <Campo
                  name="usuario"
                  etiqueta={tr('Usuario de tu organización')}
                  autoCapitalize="none"
                  autoComplete="off"
                />
                <Campo
                  name="contrasenaDirectorio"
                  etiqueta={tr('Contraseña de tu organización')}
                  type="password"
                  autoComplete="off"
                />
                <Campo
                  name="contrasena"
                  etiqueta={tr('Tu contraseña de Esquemia')}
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
          titulo={tr('Correo y contraseña')}
          detalle={tr('Entras con el usuario de tu organización, así que se cambian allá.')}
        >
          <p>{usuario.correo}</p>
        </Seccion>
      )}

      <TusProyectos />

      <Seccion
        titulo={tr('Sesiones')}
        detalle={tr('Sal de Esquemia en todos los dispositivos, incluido este.')}
      >
        <Formulario
          boton={tr('Cerrar todas las sesiones')}
          enviar={async () => {
            await pedir('DELETE', '/sesiones');
            await actualizar();
          }}
        />
      </Seccion>

      <Seccion
        titulo={tr('Borrar la cuenta')}
        detalle={tr(
          'Se borran tu cuenta, tus proyectos y tus diagramas. Lo que compartes se lo puedes dejar a otra persona.',
        )}
      >
        <button type="button" className="boton boton-peligro" onClick={() => setBorrando(true)}>
          {tr('Borrar mi cuenta')}
        </button>
      </Seccion>

      {borrando && <BorrarCuenta cerrar={() => setBorrando(false)} />}
    </>
  );
}

function TusProyectos() {
  const { datos: espacio, recargar } = useDatos<Espacio>('/cuenta/espacio');
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const bajar = async () => {
    setAviso('');
    setError('');
    setOcupado(true);
    try {
      descargarCopia(await bajarCopia());
      setAviso(tr('Copia descargada. Guárdala donde no se te pierda.'));
    } catch (e) {
      setError((e as Error).message);
    }
    setOcupado(false);
  };

  return (
    <Seccion
      titulo={tr('Tus proyectos')}
      detalle={tr(
        'Llévate en un archivo todos los que son tuyos, o trae los que guardaste en otro sitio. La copia no lleva el historial de versiones ni las propuestas.',
      )}
    >
      {espacio && <Ocupado {...espacio} />}
      <div className="acciones">
        <button
          type="button"
          className="boton"
          onClick={bajar}
          disabled={ocupado}
          aria-busy={ocupado}
        >
          <Download />
          {tr('Descargar todo')}
        </button>
        <SubirCopia
          alTerminar={(texto) => {
            setError('');
            setAviso(texto);
            recargar();
          }}
        />
      </div>
      {aviso && (
        <p className="exito" role="status">
          {aviso}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Seccion>
  );
}

function Ocupado({ usado, maximo }: Espacio) {
  const megas = (bytes: number) =>
    (bytes / 1024 / 1024).toLocaleString(idiomaActual(), { maximumFractionDigits: 1 });
  if (maximo === null) return <p>{tr('Ocupan {usado} MB.', { usado: megas(usado) })}</p>;
  return (
    <div className="ocupado">
      <span id="espacio-usado">
        {tr('Ocupan {usado} de {maximo} MB, con su historial.', {
          usado: megas(usado),
          maximo: megas(maximo),
        })}
      </span>
      <meter
        aria-labelledby="espacio-usado"
        max={maximo}
        high={maximo * 0.9}
        optimum={0}
        value={Math.min(usado, maximo)}
      />
      {usado > maximo * 0.9 && (
        <small>
          {tr('Queda poco. Las versiones más viejas se borran solas para dejar lugar a lo nuevo.')}
        </small>
      )}
    </div>
  );
}

function BorrarCuenta({ cerrar }: { cerrar: () => void }) {
  const { actualizar } = useSesion();
  const { datos, error, recargar } = useDatos<AntesDeBorrar>('/cuenta/borrar');
  if (!datos && !error) return null;
  return (
    <Dialogo titulo={tr('¿Borrar tu cuenta?')} cerrar={cerrar}>
      {error ? (
        <ErrorCarga error={error} reintentar={recargar} />
      ) : datos?.unicaAdministradora ? (
        <>
          <p>{tr('Eres la única cuenta administradora fija. Nombra a otra antes de borrarla.')}</p>
          <div className="acciones">
            <button type="button" className="boton" onClick={cerrar}>
              {tr('Cancelar')}
            </button>
            <Link className="boton boton-principal" to="/administracion">
              {tr('Administración')}
            </Link>
          </div>
        </>
      ) : (
        <>
          {datos?.ultimaCuenta && (
            <p className="aviso">
              {tr(
                'Es la única cuenta, así que Esquemia queda vacía. La primera persona que cree una cuenta después será la administradora, sea quien sea.',
              )}
            </p>
          )}
          <p>{tr('No se puede deshacer. Escribe tu contraseña para continuar.')}</p>
          <Formulario
            boton={tr('Borrar mi cuenta')}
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
            {!!datos?.compartidos.length && (
              <fieldset className="heredar">
                <legend>{tr('¿Quién se queda con lo que compartes?')}</legend>
                {datos.compartidos.map((p) => (
                  <label key={p.id} className="campo">
                    <span>{p.nombre}</span>
                    <select name={`${p.id}`}>
                      {p.miembros.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nombre} ({m.correo})
                        </option>
                      ))}
                      <option value="">{tr('Nadie: borrarlo')}</option>
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
            <Campo
              name="contrasena"
              etiqueta={tr('Tu contraseña')}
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
