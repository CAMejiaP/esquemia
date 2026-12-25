import { CONTRASENA_MINIMA } from '@esquemia/nucleo';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { pedir } from '../api.ts';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { useSesion } from '../sesion.tsx';

const AYUDA_CONTRASENA = `Al menos ${CONTRASENA_MINIMA} caracteres. Una frase corta funciona bien.`;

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
      <h1>Entrar</h1>
      {hayDirectorio && (
        <p className="tenue">Usa el usuario de tu organización o tu cuenta de Esquemia.</p>
      )}
      <Formulario
        boton="Entrar"
        enviar={async (datos) => {
          await pedir('POST', '/sesion', datos);
          await actualizar();
        }}
      >
        <Campo
          name="correo"
          etiqueta={hayDirectorio ? 'Usuario o correo' : 'Correo'}
          type={hayDirectorio ? 'text' : 'email'}
          autoCapitalize="none"
          autoComplete="username"
          autoFocus
        />
        <Campo
          name="contrasena"
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
        />
      </Formulario>
      <p className="pie">
        <Link to="/recuperar">Olvidé mi contraseña</Link>
        {registroAbierto && <Link to="/registro">Crear una cuenta</Link>}
      </p>
    </>
  );
}

export function Registro() {
  const { actualizar, hayCuentas, registroAbierto } = useSesion();
  const [porConfirmar, setPorConfirmar] = useState('');

  if (porConfirmar) {
    return (
      <Mensaje titulo="Revisa tu correo">
        <p>
          Enviamos un enlace a <strong>{porConfirmar}</strong>. Ábrelo para terminar de crear tu
          cuenta. Si no llega, mira en el correo no deseado.
        </p>
      </Mensaje>
    );
  }
  if (!registroAbierto) {
    return (
      <Mensaje titulo="El registro está cerrado">
        <p>Pide acceso a quien administra Esquemia.</p>
        <p className="pie">
          <Link to="/entrar">Ya tengo cuenta</Link>
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>Crear una cuenta</h1>
      {!hayCuentas && (
        <p className="tenue">Es la primera de esta instalación, así que será la administradora.</p>
      )}
      <Formulario
        boton="Crear cuenta"
        enviar={async (datos) => {
          const r = await pedir<{ porConfirmar: boolean }>('POST', '/cuenta', datos);
          if (r.porConfirmar) setPorConfirmar(datos.correo ?? '');
          else await actualizar();
        }}
      >
        <Campo name="nombre" etiqueta="Nombre" autoComplete="name" autoFocus />
        <Campo name="correo" etiqueta="Correo" type="email" autoComplete="username" />
        <Campo
          name="contrasena"
          etiqueta="Contraseña"
          type="password"
          autoComplete="new-password"
          ayuda={AYUDA_CONTRASENA}
        />
      </Formulario>
      {hayCuentas && (
        <p className="pie">
          <Link to="/entrar">Ya tengo cuenta</Link>
        </p>
      )}
    </>
  );
}

export function Recuperar() {
  const { hayServidorCorreo, hayDirectorio } = useSesion();
  const nota = hayDirectorio && (
    <p className="tenue">
      Si entras con el usuario de tu organización, la contraseña se cambia allá.
    </p>
  );
  const [enviado, setEnviado] = useState(false);

  if (!hayServidorCorreo) {
    return (
      <Mensaje titulo="Recuperar la contraseña">
        <p>
          Esta instalación no envía correos. Pide a quien administra Esquemia un enlace para elegir
          otra contraseña.
        </p>
        {nota}
        <p className="pie">
          <Link to="/entrar">Volver a entrar</Link>
        </p>
      </Mensaje>
    );
  }
  if (enviado) {
    return (
      <Mensaje titulo="Revisa tu correo">
        <p>Si hay una cuenta con ese correo, recibirás un enlace que vence en una hora.</p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>Recuperar la contraseña</h1>
      {nota}
      <Formulario
        boton="Enviar enlace"
        enviar={async (datos) => {
          await pedir('POST', '/cuenta/recuperar', datos);
          setEnviado(true);
        }}
      >
        <Campo name="correo" etiqueta="Correo" type="email" autoComplete="username" autoFocus />
      </Formulario>
      <p className="pie">
        <Link to="/entrar">Volver a entrar</Link>
      </p>
    </>
  );
}

export function Restablecer() {
  const token = useToken();
  const { actualizar } = useSesion();
  const [listo, setListo] = useState(false);

  if (listo) {
    return (
      <Mensaje titulo="Contraseña cambiada">
        <p>Cerramos las sesiones que tenías abiertas.</p>
        <p className="pie">
          <Link to="/entrar">Entrar con la nueva</Link>
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>Elegir otra contraseña</h1>
      <Formulario
        boton="Cambiar contraseña"
        enviar={async ({ contrasena }) => {
          await pedir('POST', '/cuenta/restablecer', { token, contrasena });
          await actualizar();
          setListo(true);
        }}
      >
        <Campo
          name="contrasena"
          etiqueta="Contraseña nueva"
          type="password"
          autoComplete="new-password"
          ayuda={AYUDA_CONTRASENA}
          autoFocus
        />
      </Formulario>
    </>
  );
}

/** Pide un clic porque algunos filtros de correo abren los enlaces antes que la persona. */
export function Confirmar() {
  const token = useToken();
  const { usuario, actualizar } = useSesion();
  const [listo, setListo] = useState(false);

  if (listo) {
    return (
      <Mensaje titulo="Correo confirmado">
        <p className="pie">
          {usuario ? <Link to="/">Ir a mis proyectos</Link> : <Link to="/entrar">Entrar</Link>}
        </p>
      </Mensaje>
    );
  }
  return (
    <>
      <h1>Confirmar tu correo</h1>
      <Formulario
        boton="Confirmar correo"
        enviar={async () => {
          await pedir('POST', '/cuenta/confirmar', { token });
          await actualizar();
          setListo(true);
        }}
      />
    </>
  );
}
