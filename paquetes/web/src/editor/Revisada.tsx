import { type FotoBase, type Revision, tr } from '@esquemia/nucleo';
import { RefreshCw } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { pedir } from '../api.ts';
import { avisoLargo } from '../componentes/avisoBase.ts';
import { Campo } from '../componentes/Formulario.tsx';
import { haceCuanto, haceDias } from '../fecha.ts';
import { useUsuario } from '../sesion.tsx';
import { useEditor } from './contexto.ts';
import type { EnRevision } from './useRevision.ts';

interface Props {
  revision: Revision;
  en: EnRevision;
  /** Enseña lo que se leyó, para elegir qué traer. */
  comparar: (foto: FotoBase, conexion: number | null) => void;
}

/** La base de donde salió el diagrama: qué cambió, y volver a revisarla. */
export function Revisada({ revision, en, comparar }: Props) {
  const { id } = useEditor();
  const { conectaBases } = useUsuario();
  const [contrasena, setContrasena] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState('');
  const { conexion, diaria, fecha, enBase, pendientes, pendientesDesde } = revision;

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
    const { foto } = await pedir<{ foto: FotoBase }>('GET', `/diagramas/${id}/revision/foto`);
    comparar(foto, conexion?.id ?? null);
  };
  const revisar = (evento: FormEvent) => {
    evento.preventDefault();
    hacer(() => en.revisar(conexion?.guardada ? null : contrasena));
  };

  return (
    <form className="formulario revisada" onSubmit={revisar}>
      <div>
        <strong>{conexion?.nombre ?? tr('La conexión de este diagrama se borró')}</strong>{' '}
        {fecha && (
          <small>{tr('Revisada {cuando}', { cuando: haceCuanto(fecha).toLowerCase() })}</small>
        )}
      </div>
      {fecha && (
        <ul role="status">
          {enBase > 0 && <li data-clase="base">{avisoLargo({ clase: 'base', n: enBase })}</li>}
          {pendientes > 0 && (
            <li>
              {pendientes === 1
                ? tr('Un cambio del diagrama no está en la base, desde {cuando}.', {
                    cuando: haceDias(pendientesDesde ?? fecha),
                  })
                : tr('{n} cambios del diagrama no están en la base, desde {cuando}.', {
                    n: pendientes,
                    cuando: haceDias(pendientesDesde ?? fecha),
                  })}{' '}
              {tr('Saca el script de «Solo los cambios» y ejecútalo.')}
            </li>
          )}
          {!enBase && !pendientes && <li>{tr('La base y el diagrama son iguales.')}</li>}
        </ul>
      )}
      {revision.fallo && (
        <p className="error">
          {tr('No se pudo revisar {cuando}. {motivo}', {
            cuando: haceCuanto(revision.fallo.fecha).toLowerCase(),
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
      <div className="acciones">
        {conexion && (
          <button type="submit" className="boton boton-principal" disabled={ocupado}>
            <RefreshCw />
            {ocupado ? tr('Leyendo la base…') : tr('Revisar ahora')}
          </button>
        )}
        {enBase + pendientes > 0 && (
          <button type="button" className="boton" disabled={ocupado} onClick={() => hacer(ver)}>
            {tr('Ver las diferencias')}
          </button>
        )}
      </div>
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
    </form>
  );
}
