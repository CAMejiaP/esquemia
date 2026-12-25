import {
  type Cifrado,
  type Conexion,
  type ConexionNueva,
  cuentaDeLectura,
  type MotorConConexion,
  nombreMotor,
  PUERTOS,
  tr,
} from '@esquemia/nucleo';
import { useState } from 'react';
import { Campo, Formulario } from '../componentes/Formulario.tsx';

/** Cómo se llama lo que cada motor pone entre la base y sus tablas. En MySQL no hay nada. */
const esquemaDe = (motor: MotorConConexion) => {
  const esquemas: Partial<Record<MotorConConexion, [etiqueta: string, inicial: string]>> = {
    postgresql: [tr('Esquema'), 'public'],
    sqlserver: [tr('Esquema'), 'dbo'],
    oracle: [tr('Esquema'), tr('el de la cuenta')],
    mongodb: [tr('Base de la cuenta'), 'admin'],
  };
  return esquemas[motor];
};

interface Props {
  motor: MotorConConexion;
  /** La que se va a cambiar, o nada para crear una. */
  conexion: Conexion | null;
  /** Recibe la contraseña aunque no se guarde, para poder leer la base enseguida. */
  enviar: (datos: ConexionNueva, contrasena: string, guardar: boolean) => Promise<void>;
  cancelar: () => void;
}

export function FormularioConexion({ motor, conexion, enviar, cancelar }: Props) {
  const [base, setBase] = useState(conexion?.base ?? '');
  const [cifrado, setCifrado] = useState<Cifrado>(conexion?.cifrado ?? 'verificar');
  const [acepta, setAcepta] = useState(conexion?.cifrado === 'no');
  const [guardar, setGuardar] = useState(conexion?.guardada ?? false);
  const esquema = esquemaDe(motor);

  return (
    <Formulario
      boton={conexion ? tr('Guardar y leer') : tr('Conectar y leer')}
      cancelar={cancelar}
      enviar={async (d) => {
        if (cifrado === 'no' && !acepta) {
          throw new Error(tr('Para conectarte sin cifrar, marca que lo aceptas.'));
        }
        const contrasena = d.contrasena ?? '';
        const datos: ConexionNueva = {
          nombre: d.nombre?.trim() || `${d.base?.trim()} (${d.servidor?.trim()})`.slice(0, 100),
          motor,
          servidor: d.servidor ?? '',
          puerto: Number(d.puerto),
          base: d.base ?? '',
          esquema: d.esquema ?? '',
          usuario: d.usuario ?? '',
          cifrado,
          ca: cifrado === 'verificar' ? (d.ca ?? '') : '',
          contrasena: guardar && contrasena ? contrasena : null,
        };
        await enviar(datos, contrasena, guardar);
      }}
    >
      <div className="dos-columnas">
        <div className="con-puerto">
          <Campo
            name="servidor"
            etiqueta={tr('Servidor')}
            placeholder="db.local"
            defaultValue={conexion?.servidor}
            autoFocus={!conexion}
            autoComplete="off"
            spellCheck={false}
            maxLength={253}
          />
          <Campo
            name="puerto"
            etiqueta={tr('Puerto')}
            type="number"
            min={1}
            max={65535}
            defaultValue={conexion?.puerto ?? PUERTOS[motor]}
          />
        </div>
        <Campo
          name="base"
          etiqueta={motor === 'oracle' ? tr('Servicio') : tr('Base')}
          value={base}
          onChange={(e) => setBase(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={128}
        />
        <Campo
          name="usuario"
          etiqueta={tr('Usuario')}
          defaultValue={conexion?.usuario}
          autoComplete="off"
          spellCheck={false}
          maxLength={128}
        />
        <Campo
          name="contrasena"
          etiqueta={tr('Contraseña')}
          type="password"
          placeholder={conexion?.guardada ? tr('La que está guardada') : ''}
          autoComplete="new-password"
          maxLength={1000}
        />
        {esquema && (
          <Campo
            name="esquema"
            etiqueta={esquema[0]}
            placeholder={esquema[1]}
            defaultValue={conexion?.esquema}
            autoComplete="off"
            spellCheck={false}
            maxLength={128}
          />
        )}
        <Campo
          name="nombre"
          etiqueta={tr('Nombre para reconocerla')}
          placeholder={tr('Opcional')}
          defaultValue={conexion?.nombre}
          autoComplete="off"
          maxLength={100}
        />
        <label className="campo">
          <strong>{tr('Cifrado')}</strong>
          <select value={cifrado} onChange={(e) => setCifrado(e.target.value as Cifrado)}>
            <option value="verificar">{tr('Cifrar y comprobar el certificado')}</option>
            <option value="sin verificar">{tr('Cifrar sin comprobar el certificado')}</option>
            <option value="no">{tr('Sin cifrar')}</option>
          </select>
        </label>
      </div>
      <GuardarContrasena valor={guardar} cambiar={setGuardar} />
      {cifrado === 'sin verificar' && (
        <p className="nota">
          {tr('Alguien en medio de la red podría hacerse pasar por tu servidor sin que se note.')}
        </p>
      )}
      {cifrado === 'no' && (
        <label className="opcion">
          <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
          {tr('Acepto que la contraseña y lo que se lea viajen sin cifrar por la red.')}
        </label>
      )}
      {cifrado === 'verificar' && (
        <details className="desplegable">
          <summary>{tr('El certificado lo firmó mi organización')}</summary>
          <label className="campo">
            <span className="nota">
              {tr('Pega aquí, en formato PEM, el certificado de quien firmó el del servidor.')}
            </span>
            <textarea
              name="ca"
              rows={3}
              spellCheck={false}
              placeholder="-----BEGIN CERTIFICATE-----"
              defaultValue={conexion?.ca}
            />
          </label>
        </details>
      )}
      <details className="desplegable">
        <summary>{tr('Crear una cuenta que solo vea la estructura')}</summary>
        <p className="nota">
          {tr(
            'Con ella, Esquemia no puede leer ni cambiar tus datos. Quien administra {motor} ejecuta esto, con otra contraseña:',
            { motor: nombreMotor(motor) },
          )}
        </p>
        <pre>
          <code>{cuentaDeLectura(motor, base.trim())}</code>
        </pre>
      </details>
    </Formulario>
  );
}

/** Como en otros programas, guardarla la decide cada quien, y se dice qué implica. */
export const GuardarContrasena = ({
  valor,
  cambiar,
}: {
  valor: boolean;
  cambiar: (x: boolean) => void;
}) => (
  <label className="opcion opcion-con-nota">
    <input type="checkbox" checked={valor} onChange={(e) => cambiar(e.target.checked)} />
    <span>
      {tr('Guardar la contraseña')}
      <small>
        {valor
          ? tr(
              'Queda cifrada en el servidor de Esquemia. Quien se lleve ese servidor entero podría leerla.',
            )
          : tr('Si no, la escribes cada vez que leas la base.')}
      </small>
    </span>
  </label>
);
