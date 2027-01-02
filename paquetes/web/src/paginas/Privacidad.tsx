import { tr } from '@esquemia/nucleo';
import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router';
import { trNodos } from '../idioma.tsx';
import { useSesion } from '../sesion.tsx';

const Parte = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section>
    <h2>{titulo}</h2>
    {children}
  </section>
);

/** Qué guarda una instalación abierta a cualquiera. Solo dice lo que Esquemia hace de verdad. */
export function PaginaPrivacidad() {
  const { privacidad, usuario, hayServidorCorreo, sinCuenta } = useSesion();
  if (!privacidad) return <Navigate to="/" replace />;
  const { contacto, diasDeCopias, turnstile, cloudflare } = privacidad;
  return (
    <div className="privacidad">
      <h1>{tr('Privacidad')}</h1>
      <Parte titulo={tr('Qué se guarda')}>
        <p>
          {tr(
            'Tu nombre, tu correo, tu contraseña cifrada de forma que nadie puede leerla, y los proyectos y diagramas que haces, con su historial.',
          )}{' '}
          {tr('Las sesiones abiertas vencen a los 30 días.')}
        </p>
        <p>
          {tr(
            'No pongas en un diagrama datos reales de personas ni contraseñas: es para diseñar la base, no para guardar lo que lleva dentro.',
          )}
        </p>
      </Parte>
      <Parte titulo={tr('Quién lo ve')}>
        <p>
          {tr(
            'Tú y las personas con quienes compartes cada proyecto. Ellas ven también tu nombre y tu correo. Quien administra el servidor ve las cuentas, y podría llegar a los datos porque están en su equipo. No se venden ni se usan para publicidad.',
          )}
        </p>
      </Parte>
      <Parte titulo={tr('Lo que pasa por otros')}>
        <p>
          {sinCuenta
            ? tr(
                'No hay publicidad ni herramientas de análisis. Las cookies solo sirven para que sigas dentro y para unir esta página con la versión sin cuenta: dicen que entraste, cuántos diagramas hay en este navegador y cuáles ya trajiste.',
              )
            : tr(
                'No hay publicidad ni herramientas de análisis. Solo se usa una cookie, para que sigas dentro.',
              )}{' '}
          {sinCuenta &&
            tr(
              'Lo que haces sin cuenta se queda en tu navegador, y solo llega aquí si eliges traerlo.',
            )}{' '}
          {tr('El servidor anota la dirección IP de cada visita, para detectar abusos.')}{' '}
          {cloudflare &&
            tr(
              'Todo lo que envías y recibes pasa por Cloudflare, que protege el servidor y podría verlo en el camino.',
            )}{' '}
          {hayServidorCorreo &&
            tr(
              'Los mensajes a tu correo salen por un servicio de correo, que ve tu dirección y lo que dicen.',
            )}{' '}
          {turnstile &&
            tr(
              'Al crear una cuenta o recuperar la contraseña, Cloudflare comprueba que eres una persona, y para eso recibe tu dirección IP y datos de tu navegador.',
            )}
        </p>
      </Parte>
      <Parte titulo={tr('Llevártelo o borrarlo')}>
        <p>
          {tr(
            'En Tu cuenta descargas todos tus proyectos en un archivo, y borras la cuenta con todo lo tuyo en el momento.',
          )}{' '}
          {diasDeCopias !== null &&
            tr('De las copias de seguridad, que están cifradas, desaparece en {n} días.', {
              n: diasDeCopias,
            })}
        </p>
      </Parte>
      <Parte titulo={tr('Preguntas')}>
        <p>
          {trNodos('Escribe a {contacto}.', {
            contacto: contacto.includes('@') ? (
              <a href={`mailto:${contacto}`}>{contacto}</a>
            ) : (
              contacto
            ),
          })}
        </p>
      </Parte>
      <p className="pie">
        <Link to="/">{usuario ? tr('Ir a mis proyectos') : tr('Volver')}</Link>
      </p>
    </div>
  );
}
