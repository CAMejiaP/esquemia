import type {
  Ajustes,
  AjustesConexiones,
  CuentaAdministrada,
  EstadoAdministracion,
} from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import { KeyRound, ShieldMinus, ShieldPlus } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { Inicial } from '../componentes/Inicial.tsx';
import { fecha } from '../fecha.ts';
import { useSesion } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

export function Administracion() {
  const { actualizar, hayDirectorio } = useSesion();
  const { datos, error, recargar } = useDatos<EstadoAdministracion>('/administracion');
  const [fallo, setFallo] = useState('');
  const [enlace, setEnlace] = useState<{ nombre: string; url: string } | null>(null);

  const hacer = async (accion: () => Promise<unknown>) => {
    setFallo('');
    try {
      await accion();
    } catch (e) {
      setFallo((e as Error).message);
    }
    await recargar();
  };

  const cambiarAjuste = (cambio: Partial<Ajustes>) =>
    hacer(() => pedir('PUT', '/administracion/ajustes', { ...datos?.ajustes, ...cambio }));

  const cambiarRol = (cuenta: CuentaAdministrada) =>
    hacer(async () => {
      await pedir('PATCH', `/administracion/cuentas/${cuenta.id}`, {
        esAdministrador: !cuenta.esAdministrador,
      });
      await actualizar();
    });

  const crearEnlace = (cuenta: CuentaAdministrada) =>
    hacer(async () => {
      const { ruta } = await pedir<{ ruta: string }>(
        'POST',
        `/administracion/cuentas/${cuenta.id}/enlace`,
      );
      setEnlace({ nombre: cuenta.nombre, url: location.origin + ruta });
    });

  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return null;

  return (
    <>
      <h1>{tr('Administración')}</h1>
      {fallo && (
        <p className="error" role="alert">
          {fallo}
        </p>
      )}

      <section className="seccion">
        <h2>{tr('Acceso')}</h2>
        <label className="ajuste">
          <span>
            <strong>{tr('Cualquiera puede crear una cuenta')}</strong>
            <small>
              {hayDirectorio
                ? tr(
                    'Si lo apagas, solo entran las cuentas que ya existen y las personas de tu organización.',
                  )
                : tr('Si lo apagas, solo entran las cuentas que ya existen.')}
            </small>
          </span>
          <input
            type="checkbox"
            className="interruptor"
            checked={datos.ajustes.registroAbierto}
            onChange={(e) => cambiarAjuste({ registroAbierto: e.target.checked })}
          />
        </label>
        <label className="ajuste">
          <span>
            <strong>{tr('Pedir que confirmen su correo')}</strong>
            <small>
              {datos.hayServidorCorreo
                ? tr('Reciben un enlace antes de poder entrar.')
                : tr('Para activarlo, configura SMTP_URL en el servidor.')}
            </small>
          </span>
          <input
            type="checkbox"
            className="interruptor"
            checked={datos.hayServidorCorreo && datos.ajustes.verificarCorreo}
            disabled={!datos.hayServidorCorreo}
            onChange={(e) => cambiarAjuste({ verificarCorreo: e.target.checked })}
          />
        </label>
      </section>

      <Conexiones />

      <section className="seccion">
        <h2>
          {tr('Cuentas')} <span className="cuenta-total">{datos.cuentas.length}</span>
        </h2>
        <div className="desplazable">
          <table>
            <thead>
              <tr>
                <th>{tr('Cuenta')}</th>
                <th>{tr('Proyectos')}</th>
                <th>{tr('Desde')}</th>
                <th>
                  <span className="oculto">{tr('Acciones')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {datos.cuentas.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="cuenta">
                      <Inicial nombre={c.nombre} />
                      <span>
                        <strong>{c.nombre}</strong>
                        {c.esAdministrador && (
                          <span className="insignia">
                            {c.administraPorGrupo
                              ? tr('Administra por su grupo')
                              : tr('Administra')}
                          </span>
                        )}
                        {c.enDirectorio && <span className="insignia">{tr('Organización')}</span>}
                        {datos.hayServidorCorreo && !c.correoVerificado && (
                          <span className="insignia">{tr('Sin confirmar')}</span>
                        )}
                        <small>{c.correo}</small>
                      </span>
                    </div>
                  </td>
                  <td>{c.proyectos}</td>
                  <td>{fecha(c.fechaCreacion)}</td>
                  <td>
                    <div className="acciones">
                      {(c.conContrasena || !hayDirectorio) && (
                        <button
                          type="button"
                          className="boton boton-suave"
                          title={tr('Crea un enlace para que elija otra contraseña')}
                          onClick={() => crearEnlace(c)}
                        >
                          <KeyRound />
                          {tr('Enlace de contraseña')}
                        </button>
                      )}
                      {!c.administraPorGrupo && (
                        <button
                          type="button"
                          className="boton boton-suave"
                          onClick={() => cambiarRol(c)}
                        >
                          {c.esAdministrador ? <ShieldMinus /> : <ShieldPlus />}
                          {c.esAdministrador
                            ? tr('Quitar administración')
                            : tr('Dar administración')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {enlace && (
        <Dialogo
          titulo={tr('Enlace para {nombre}', { nombre: enlace.nombre })}
          cerrar={() => setEnlace(null)}
        >
          <p>
            {tr(
              'Entrégalo solo a esa persona: permite elegir otra contraseña. Sirve una vez y vence en 24 horas.',
            )}
          </p>
          <input
            aria-label={tr('Enlace')}
            readOnly
            value={enlace.url}
            onFocus={(e) => e.target.select()}
          />
          <div className="acciones">
            <button type="button" className="boton boton-principal" onClick={() => setEnlace(null)}>
              {tr('Listo')}
            </button>
          </div>
        </Dialogo>
      )}
    </>
  );
}

/** A qué servidores se puede conectar Esquemia para leer una base. */
function Conexiones() {
  const { datos, error, recargar } = useDatos<AjustesConexiones>('/administracion/conexiones');
  const [guardado, setGuardado] = useState(false);
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return null;

  const guardar = async (cambio: Partial<AjustesConexiones>) => {
    setGuardado(false);
    await pedir('PUT', '/administracion/conexiones', { ...datos, ...cambio });
    await recargar();
  };

  return (
    <section className="seccion">
      <h2>{tr('Bases reales')}</h2>
      <label className="ajuste">
        <span>
          <strong>{tr('Permitir conectarse a bases de datos')}</strong>
          <small>
            {tr(
              'Cada persona crea sus conexiones, y nadie más las ve. Esquemia solo lee cómo son las tablas.',
            )}
          </small>
        </span>
        <input
          type="checkbox"
          className="interruptor"
          checked={datos.activas}
          onChange={(e) => guardar({ activas: e.target.checked }).catch(recargar)}
        />
      </label>
      {datos.activas && (
        <Formulario
          key={datos.servidores.join()}
          boton={tr('Guardar servidores')}
          enviar={async ({ servidores = '' }) => {
            const lista = servidores.split(/[\n,]/).map((x) => x.trim());
            await guardar({ servidores: lista.filter(Boolean) });
            setGuardado(true);
          }}
        >
          <label className="campo">
            <strong>{tr('Servidores a los que se puede conectar')}</strong>
            <textarea
              name="servidores"
              rows={4}
              spellCheck={false}
              placeholder={'db.local\n10.0.0.0/24\n*.interno.local:5432'}
              defaultValue={datos.servidores.join('\n')}
              onChange={() => setGuardado(false)}
            />
            <small>
              {tr(
                'Uno por línea: un nombre, una dirección o un rango, con su puerto si quieres. Si la lista está vacía, no se puede conectar a ninguno.',
              )}{' '}
              {tr(
                'Si Esquemia corre en Docker, localhost es el contenedor y no tu servidor: usa el nombre o la dirección de la base.',
              )}
            </small>
          </label>
          {guardado && (
            <p className="exito" role="status">
              {tr('Guardado')}
            </p>
          )}
        </Formulario>
      )}
    </section>
  );
}
