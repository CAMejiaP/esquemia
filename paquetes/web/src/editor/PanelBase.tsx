import {
  enMedio,
  type FotoBase,
  type Motor,
  nombreMotor,
  type Revision,
  tr,
} from '@esquemia/nucleo';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { pedir } from '../api.ts';
import { avisoLargo } from '../componentes/avisoBase.ts';
import { Campo } from '../componentes/Formulario.tsx';
import { haceCuanto, haceDias } from '../fecha.ts';
import { useUsuario } from '../sesion.tsx';
import { PanelDerecho } from './PanelDerecho.tsx';
import type { EnRevision } from './useRevision.ts';

interface Props {
  /** El del diagrama, no el de la copia de una propuesta. */
  diagrama: number;
  motor: Motor;
  revision: Revision;
  en: EnRevision;
  cerrar: () => void;
  /** Enseña lo que se leyó, para elegir qué traer. */
  comparar: (foto: FotoBase, conexion: number | null) => void;
  /** Leer otra base, o cambiar la conexión. */
  cambiar: () => void;
}

/** La base de donde salió el diagrama: qué cambió, y volver a revisarla. */
export function PanelBase({ diagrama, motor, revision, en, cerrar, comparar, cambiar }: Props) {
  const { conectaBases } = useUsuario();
  const [contrasena, setContrasena] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState('');
  const formulario = useId();
  const { conexion, diaria, fecha, enBase, pendientes, pendientesDesde } = revision;

  // Entre tanto pudo cambiar el diagrama, aquí o en otra pantalla.
  const { cargar } = en;
  useEffect(() => {
    cargar().catch(() => {});
  }, [cargar]);

  const hacer = async (accion: () => Promise<void>) => {
    setOcupado(true);
    setFallo('');
    try {
      await accion();
    } catch (e) {
      setFallo((e as Error).message);
    }
    setOcupado(false);
  };
  const ver = async () => {
    const { foto } = await pedir<{ foto: FotoBase }>('GET', `/diagramas/${diagrama}/revision/foto`);
    comparar(foto, conexion?.id ?? null);
  };
  const revisar = (evento: FormEvent) => {
    evento.preventDefault();
    hacer(() => en.revisar(conexion?.guardada ? null : contrasena));
  };

  return (
    <PanelDerecho
      titulo={tr('Base real')}
      cerrar={cerrar}
      pie={
        <>
          {enBase + pendientes > 0 && (
            <button
              type="button"
              className="boton ancho"
              disabled={ocupado}
              onClick={() => hacer(ver)}
            >
              {tr('Ver las diferencias')}
            </button>
          )}
          <button type="button" className="boton" disabled={ocupado} onClick={cambiar}>
            {tr('Cambiar de base')}
          </button>
          {conexion && (
            <button type="submit" form={formulario} className="boton" disabled={ocupado}>
              {ocupado ? tr('Leyendo la base…') : tr('Comparar ahora')}
            </button>
          )}
        </>
      }
    >
      <form id={formulario} className="panel-seccion" onSubmit={revisar}>
        <dl className="datos">
          <dt>{tr('Base')}</dt>
          <dd>
            {conexion ? (
              <code>{conexion.nombre}</code>
            ) : (
              tr('La conexión de este diagrama se borró')
            )}
          </dd>
          <dt>{tr('Motor')}</dt>
          <dd>{nombreMotor(motor)}</dd>
          <dt>{tr('Última revisión')}</dt>
          <dd>{fecha ? haceCuanto(fecha) : tr('Nunca')}</dd>
          {fecha && (
            <>
              <dt>{tr('Diferencias')}</dt>
              <dd data-nivel={enBase + pendientes ? 'aviso' : undefined}>
                {enBase + pendientes || tr('Ninguna')}
              </dd>
            </>
          )}
        </dl>
        {fecha && enBase + pendientes > 0 && (
          <div role="status" className="panel-notas">
            {enBase > 0 && <p>{avisoLargo({ clase: 'base', n: enBase })}</p>}
            {pendientes > 0 && (
              <p>
                {pendientes === 1
                  ? tr('Un cambio del diagrama no está en la base, desde {cuando}.', {
                      cuando: haceDias(pendientesDesde ?? fecha),
                    })
                  : tr('{n} cambios del diagrama no están en la base, desde {cuando}.', {
                      n: pendientes,
                      cuando: haceDias(pendientesDesde ?? fecha),
                    })}{' '}
                {tr('Saca el script de «Solo los cambios» y ejecútalo.')}
              </p>
            )}
          </div>
        )}
        {revision.fallo && (
          <p className="error">
            {tr('No se pudo revisar {cuando}. {motivo}', {
              cuando: enMedio(haceCuanto(revision.fallo.fecha)),
              motivo: revision.fallo.motivo,
            })}
          </p>
        )}
        {conexion && !conexion.guardada && (
          <Campo
            name="contrasena"
            etiqueta={tr('Contraseña')}
            type="password"
            autoComplete="off"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
          />
        )}
        {fallo && (
          <p className="error" role="alert">
            {fallo}
          </p>
        )}
      </form>
      <section className="panel-seccion">
        <label className="opcion opcion-con-nota">
          <input
            type="checkbox"
            checked={diaria}
            disabled={ocupado || (!diaria && !(conectaBases && conexion?.guardada))}
            onChange={(e) => {
              const { checked } = e.target;
              hacer(() => en.cadaDia(checked));
            }}
          />
          <span>
            {tr('Revisar cada día')}
            <small>
              {diaria && conexion && !conexion.guardada
                ? avisoLargo({ clase: 'detenida', por: 'contrasena' })
                : !diaria && !conectaBases
                  ? tr('Lo activa quien puede conectar bases.')
                  : !diaria && !conexion?.guardada
                    ? tr('Necesita la contraseña guardada en la conexión.')
                    : tr('Esquemia lee su estructura una vez al día, y avisa si algo cambió.')}
            </small>
          </span>
        </label>
      </section>
    </PanelDerecho>
  );
}
