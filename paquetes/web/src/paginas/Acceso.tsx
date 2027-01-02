import { CONTRASENA_MINIMA, tr } from '@esquemia/nucleo';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { pedir } from '../api.ts';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { PruebaRobot } from '../componentes/PruebaRobot.tsx';
import { trNodos } from '../idioma.tsx';
import { useSesion } from '../sesion.tsx';
import { alEntrar } from '../traer.ts';
import { dejarParaElCorreo, destinoDe, volverA } from '../volver.ts';
import { LoDeAqui, LoDelEnlace, SeguirSinCuenta } from './Traer.tsx';

const ayudaContrasena = () =>
  tr('Al menos {minimo} caracteres. Una frase corta funciona bien.', { minimo: CONTRASENA_MINIMA });

/** El token va después de `#` para que no llegue a los registros del servidor. */
const useToken = () => new URLSearchParams(useLocation().hash.slice(1)).get('token') ?? '';

function Mensaje({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <>
      <h1>{titulo}</h1>
      <div role="status">{children}</div>
    </>
  );
}

export function Entrar() {
  const { actualizar, registroAbierto, hayDirectorio } = useSesion();
  return (
    <>
      <h1>{tr('Iniciar sesión')}</h1>
      {hayDirectorio && (
        <p className="tenue">{tr('Usa el usuario de tu organización o tu cuenta de Esquemia.')}</p>
      )}
      <LoDelEnlace />
      <LoDeAqui />
      <Formulario
        boton={tr('Iniciar sesión')}
        enviar={async (datos) => {
          await pedir('POST', '/sesion', datos);
          await actualizar();
        }}
      >
        <Campo
          name="correo"
          etiqueta={hayDirectorio ? tr('Usuario o correo') : tr('Correo')}
          type={hayDirectorio ? 'text' : 'email'}
          autoCapitalize="none"
          autoComplete="username"
          autoFocus
        />
        <Campo
          name="contrasena"
          etiqueta={tr('Contraseña')}
          type="password"
          autoComplete="current-password"
        />
      </Formulario>
      <p className="pie">
        <Link to="/recuperar">{tr('Olvidé mi contraseña')}</Link>
        {registroAbierto && <Link to="/registro">{tr('Crear cuenta')}</Link>}
      </p>
      <SeguirSinCuenta />
    </>
  );
}

export function Registro() {
  const { actualizar, hayCuentas, registroAbierto, sinLugar, privacidad } = useSesion();
  const [porConfirmar, setPorConfirmar] = useState('');

  if (porConfirmar) {
    return (
      <Mensaje titulo={tr('Revisa tu correo')}>
        <p>
          {trNodos(
            'Enviamos un enlace a {destacado}. Ábrelo para terminar de crear tu cuenta. Si no llega, mira en el correo no deseado.',
            { destacado: <strong>{porConfirmar}</strong> },
          )}
        </p>
      </Mensaje>
    );
  }
  if (sinLugar) {
    return (
      <Mensaje titulo={tr('Por ahora no caben más cuentas')}>
        <p>{tr('Vuelve a intentarlo otro día: se abre un lugar cuando alguien borra la suya.')}</p>
        <p className="pie">
          <Link to="/entrar">{tr('Ya tengo cuenta')}</Link>
        </p>
      </Mensaje>
    );
  }
  if (!registroAbierto) {
    return (
      <Mensaje titulo={tr('El registro está cerrado')}>
        <p>{tr('Pide acceso a quien administra Esquemia.')}</p>
        <p className="pie">
          <Link to="/entrar">{tr('Ya tengo cuenta')}</Link>
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>{tr('Crear cuenta')}</h1>
      {!hayCuentas && (
        <p className="tenue">
          {tr('Es la primera de esta instalación, así que será la administradora.')}
        </p>
      )}
      <LoDelEnlace />
      <LoDeAqui />
      <Formulario
        boton={tr('Crear cuenta')}
        enviar={async (datos) => {
          const r = await pedir<{ porConfirmar: boolean }>('POST', '/cuenta', datos);
          if (r.porConfirmar) {
            dejarParaElCorreo();
            setPorConfirmar(datos.correo ?? '');
          } else await actualizar();
        }}
      >
        <Campo name="nombre" etiqueta={tr('Nombre')} autoComplete="name" autoFocus />
        <Campo name="correo" etiqueta={tr('Correo')} type="email" autoComplete="username" />
        <Campo
          name="contrasena"
          etiqueta={tr('Contraseña')}
          type="password"
          autoComplete="new-password"
          ayuda={ayudaContrasena()}
        />
        <PruebaRobot />
      </Formulario>
      {privacidad && (
        <p className="tenue">
          {trNodos('Qué guardamos de ti y cómo borrarlo: {enlace}.', {
            enlace: <Link to="/privacidad">{tr('Privacidad')}</Link>,
          })}
        </p>
      )}
      {hayCuentas && (
        <p className="pie">
          <Link to="/entrar">{tr('Ya tengo cuenta')}</Link>
        </p>
      )}
    </>
  );
}

export function Recuperar() {
  const { hayServidorCorreo, hayDirectorio } = useSesion();
  const nota = hayDirectorio && (
    <p className="tenue">
      {tr('Si entras con el usuario de tu organización, la contraseña se cambia allá.')}
    </p>
  );
  const [enviado, setEnviado] = useState(false);

  if (!hayServidorCorreo) {
    return (
      <Mensaje titulo={tr('Recuperar la contraseña')}>
        <p>
          {tr(
            'Esta instalación no envía correos. Pide a quien administra Esquemia un enlace para elegir otra contraseña.',
          )}
        </p>
        {nota}
        <p className="pie">
          <Link to="/entrar">{tr('Volver a iniciar sesión')}</Link>
        </p>
      </Mensaje>
    );
  }
  if (enviado) {
    return (
      <Mensaje titulo={tr('Revisa tu correo')}>
        <p>{tr('Si hay una cuenta con ese correo, recibirás un enlace que vence en una hora.')}</p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>{tr('Recuperar la contraseña')}</h1>
      {nota}
      <Formulario
        boton={tr('Enviar enlace')}
        enviar={async (datos) => {
          await pedir('POST', '/cuenta/recuperar', datos);
          dejarParaElCorreo();
          setEnviado(true);
        }}
      >
        <Campo
          name="correo"
          etiqueta={tr('Correo')}
          type="email"
          autoComplete="username"
          autoFocus
        />
        <PruebaRobot />
      </Formulario>
      <p className="pie">
        <Link to="/entrar">{tr('Volver a iniciar sesión')}</Link>
      </p>
    </>
  );
}

export function Restablecer() {
  return <ElegirContrasena token={useToken()} titulo={tr('Elegir otra contraseña')} />;
}

function ElegirContrasena({
  token,
  titulo,
  children,
}: {
  token: string;
  titulo: string;
  children?: ReactNode;
}) {
  const { actualizar } = useSesion();
  const [listo, setListo] = useState(false);

  if (listo) {
    return (
      <Mensaje titulo={tr('Contraseña cambiada')}>
        <p>{tr('Cerramos las sesiones que tenías abiertas.')}</p>
        <p className="pie">
          <Link to="/entrar">{tr('Entrar con la nueva')}</Link>
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>{titulo}</h1>
      {children}
      <Formulario
        boton={tr('Cambiar contraseña')}
        enviar={async ({ contrasena }) => {
          await pedir('POST', '/cuenta/restablecer', { token, contrasena });
          await actualizar();
          setListo(true);
        }}
      >
        <Campo
          name="contrasena"
          etiqueta={tr('Contraseña nueva')}
          type="password"
          autoComplete="new-password"
          ayuda={ayudaContrasena()}
          autoFocus
        />
      </Formulario>
    </>
  );
}

/** Pide un clic porque algunos filtros de correo abren los enlaces antes que la persona. */
export function Confirmar() {
  const token = useToken();
  const { usuario, sinCuenta, actualizar } = useSesion();
  const [listo, setListo] = useState(false);
  const [elegir, setElegir] = useState<string | null>(null);

  if (elegir) {
    return (
      <ElegirContrasena token={elegir} titulo={tr('Correo confirmado')}>
        <p>
          {tr('Esta cuenta se intentó crear con más de una contraseña. Elige la que vas a usar.')}
        </p>
      </ElegirContrasena>
    );
  }
  if (listo) {
    return (
      <Mensaje titulo={tr('Correo confirmado')}>
        <p className="pie">
          {usuario ? (
            <Link to={alEntrar(sinCuenta)}>
              {destinoDe(volverA()) ? tr('Abrir mi enlace') : tr('Ir a mis proyectos')}
            </Link>
          ) : (
            <Link to="/entrar">{tr('Iniciar sesión')}</Link>
          )}
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>{tr('Confirmar tu correo')}</h1>
      <Formulario
        boton={tr('Confirmar correo')}
        enviar={async () => {
          const { elegir } = await pedir<{ elegir: string | null }>('POST', '/cuenta/confirmar', {
            token,
          });
          await actualizar();
          if (elegir) setElegir(elegir);
          else setListo(true);
        }}
      />
    </>
  );
}
