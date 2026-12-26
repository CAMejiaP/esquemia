import type { Ajustes, CuentaAdministrada, EstadoAdministracion, Nivel } from '@esquemia/nucleo';
import { type Frase, NIVELES, tr } from '@esquemia/nucleo';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { Inicial } from '../componentes/Inicial.tsx';
import { fecha } from '../fecha.ts';
import { useSesion } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

const NOMBRES: Record<Nivel, Frase> = {
  usuario: 'Usuario',
  conecta: 'Conecta bases',
  administra: 'Administra',
};

const EXPLICACION: Record<Nivel, Frase> = {
  usuario: 'Crea proyectos y diagramas, y usa las bases de los proyectos que puede editar.',
  conecta: 'Además, crea y cambia las conexiones a bases en esos proyectos.',
  administra:
    'Además, maneja las cuentas y los ajustes. No entra a los proyectos de otras personas.',
};

const nivelDe = (c: CuentaAdministrada): Nivel =>
  c.esAdministrador ? 'administra' : c.conectaBases ? 'conecta' : 'usuario';

export function Administracion() {
  const { actualizar, hayDirectorio } = useSesion();
  const { datos, error, recargar } = useDatos<EstadoAdministracion>('/administracion');
  const [fallo, setFallo] = useState('');
  const [cambio, setCambio] = useState<{ cuenta: CuentaAdministrada; nivel: Nivel } | null>(null);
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
    hacer(async () => {
      await pedir('PUT', '/administracion/ajustes', { ...datos?.ajustes, ...cambio });
      // Lo que hay encendido decide qué se ve en las demás páginas.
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

      <section className="seccion">
        <h2>{tr('Otros programas')}</h2>
        <label className="ajuste">
          <span>
            <strong>{tr('Permitir conexiones MCP')}</strong>
            <small>
              {tr(
                'Cada persona puede crear claves en su cuenta para que otro programa lea sus diagramas o proponga cambios. Lo que ese programa lee sale de Esquemia. Si lo apagas, ninguna clave entra.',
              )}
            </small>
          </span>
          <input
            type="checkbox"
            className="interruptor"
            checked={datos.ajustes.mcp}
            onChange={(e) => cambiarAjuste({ mcp: e.target.checked })}
          />
        </label>
      </section>

      <section className="seccion">
        <h2>
          {tr('Cuentas')} <span className="cuenta-total">{datos.cuentas.length}</span>
        </h2>
        <div className="desplazable">
          <table>
            <thead>
              <tr>
                <th>{tr('Cuenta')}</th>
                <th>{tr('Nivel')}</th>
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
                        {c.enDirectorio && <span className="insignia">{tr('Organización')}</span>}
                        {datos.hayServidorCorreo && !c.correoVerificado && (
                          <span className="insignia">{tr('Sin confirmar')}</span>
                        )}
                        <small>{c.correo}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <select
                      aria-label={tr('Nivel de {nombre}', { nombre: c.nombre })}
                      value={nivelDe(c)}
                      disabled={c.administraPorGrupo || c.unicaAdministradora}
                      aria-describedby={c.unicaAdministradora ? 'unica-administradora' : undefined}
                      onChange={(e) => setCambio({ cuenta: c, nivel: e.target.value as Nivel })}
                    >
                      {NIVELES.map((n) => (
                        <option key={n} value={n} disabled={c.conectaPorGrupo && n === 'usuario'}>
                          {tr(NOMBRES[n])}
                        </option>
                      ))}
                    </select>
                    {(c.administraPorGrupo || c.conectaPorGrupo) && (
                      <small>{tr('Por su grupo')}</small>
                    )}
                    {c.unicaAdministradora && !c.administraPorGrupo && (
                      <small id="unica-administradora">
                        {hayDirectorio
                          ? tr(
                              'Debe quedar al menos una cuenta administradora que no dependa del directorio.',
                            )
                          : tr('Siempre debe quedar alguien que administre.')}{' '}
                        {tr('Para cambiarla, nombra antes a otra.')}
                      </small>
                    )}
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
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="seccion niveles">
        <h2>{tr('Qué puede hacer cada nivel')}</h2>
        <dl>
          {NIVELES.map((n) => (
            <div key={n}>
              <dt>{tr(NOMBRES[n])}</dt>
              <dd>{tr(EXPLICACION[n])}</dd>
            </div>
          ))}
        </dl>
      </section>

      {cambio && (
        <CambiarNivel
          {...cambio}
          cerrar={() => setCambio(null)}
          terminar={async () => {
            setCambio(null);
            await Promise.all([recargar(), actualizar()]);
          }}
        />
      )}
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

interface PropsNivel {
  cuenta: CuentaAdministrada;
  nivel: Nivel;
  cerrar: () => void;
  terminar: () => Promise<void>;
}

function CambiarNivel({ cuenta, nivel, cerrar, terminar }: PropsNivel) {
  const [borrar, setBorrar] = useState(false);
  const { nombre, conexiones } = cuenta;
  const conConexiones = nivel === 'usuario' && conexiones > 0;
  return (
    <Dialogo
      titulo={tr('¿Pasar a {nombre} a «{nivel}»?', { nombre, nivel: tr(NOMBRES[nivel]) })}
      cerrar={cerrar}
    >
      <p>
        {nivel === 'usuario'
          ? tr(
              'Deja de poder crear conexiones y administrar. Sigue usando las bases de sus proyectos.',
            )
          : tr(
              'Podrá hacer que Esquemia se conecte a cualquier servidor que alcance en tu red. Dáselo solo a alguien de confianza.',
            )}
        {nivel === 'administra' && ` ${tr('También podrá manejar todas las cuentas.')}`}
      </p>
      <Formulario
        boton={tr('Cambiar nivel')}
        cancelar={cerrar}
        enviar={async () => {
          await pedir('PATCH', `/administracion/cuentas/${cuenta.id}`, {
            nivel,
            borrarConexiones: conConexiones && borrar,
          });
          await terminar();
        }}
      >
        {conConexiones && (
          <label className="opcion opcion-con-nota">
            <input type="checkbox" checked={borrar} onChange={(e) => setBorrar(e.target.checked)} />
            <span>
              {tr('Borrar también las conexiones que creó ({n})', { n: conexiones })}
              <small>{tr('Si no, se quedan en sus proyectos y siguen funcionando.')}</small>
            </span>
          </label>
        )}
      </Formulario>
    </Dialogo>
  );
}
