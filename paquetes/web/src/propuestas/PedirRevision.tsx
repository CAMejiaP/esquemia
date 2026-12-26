import { cambiosEntre, cambiosMenores, type Propuesta, tr } from '@esquemia/nucleo';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { useDatos } from '../useDatos.ts';
import { ListaCambios } from './DetalleCambio.tsx';
import { resumirCambios, tambienCambia } from './estado.tsx';

/** Le pone título a la propuesta y dice quién la revisa. Se abre con todo ya guardado. */
export function PedirRevision({
  id,
  titulo,
  ...resto
}: {
  id: number;
  titulo: string;
  cerrar: () => void;
  alEnviar: () => Promise<void>;
}) {
  const { datos, error } = useDatos<Propuesta>(`/propuestas/${id}`);
  return (
    <Dialogo titulo={titulo} cerrar={resto.cerrar}>
      {error && (
        <p className="error" role="alert">
          {error.message}
        </p>
      )}
      {datos && <Pedido propuesta={datos} {...resto} />}
    </Dialogo>
  );
}

interface PropsPedido {
  propuesta: Propuesta;
  cerrar: () => void;
  alEnviar: () => Promise<void>;
}

function Pedido({ propuesta: p, cerrar, alEnviar }: PropsPedido) {
  const cambios = useMemo(() => cambiosEntre(p.diagrama.motor, p.antes, p.despues), [p]);
  const menores = useMemo(
    () => tambienCambia(cambiosMenores(p.diagrama.motor, p.antes, p.despues)),
    [p],
  );
  const [elegidos, setElegidos] = useState(
    () => new Set((p.revisores.length ? p.revisores : p.posibles).map((r) => r.id)),
  );

  if (p.choques.length) {
    return (
      <>
        <p>
          {tr(
            'Mientras trabajabas, el diagrama cambió en lo mismo que tú. Elige primero con qué quedarte.',
          )}
        </p>
        <div className="acciones">
          <Link className="boton boton-principal" to={`/propuestas/${p.id}`}>
            {tr('Ver lo que choca')}
          </Link>
        </div>
      </>
    );
  }
  if (!cambios.length && !menores) {
    return <p>{tr('Todavía no cambias nada en esta propuesta.')}</p>;
  }
  return (
    <>
      <p>{[cambios.length > 0 && resumirCambios(cambios), menores].filter(Boolean).join(' ')}</p>
      {cambios.length > 0 && <ListaCambios cambios={cambios} motor={p.diagrama.motor} />}
      <Formulario
        boton={tr('Enviar')}
        cancelar={cerrar}
        enviar={async ({ titulo, motivo }) => {
          await pedir('POST', `/propuestas/${p.id}/pedir`, {
            titulo,
            motivo,
            revisores: [...elegidos],
          });
          await alEnviar();
        }}
      >
        <Campo
          name="titulo"
          etiqueta={tr('Título')}
          defaultValue={p.titulo}
          maxLength={120}
          placeholder={tr('Direcciones de envío')}
          autoFocus
        />
        <label className="campo">
          <strong>{tr('Por qué (opcional)')}</strong>
          <textarea name="motivo" rows={2} maxLength={4000} defaultValue={p.motivo} />
        </label>
        {p.posibles.length > 0 ? (
          <fieldset className="revisores">
            <legend>
              {p.rol === 'dueno' ? tr('Quién la aprueba (opcional)') : tr('Quién la aprueba')}
            </legend>
            {p.posibles.map((x) => (
              <label key={x.id} className="opcion">
                <input
                  type="checkbox"
                  checked={elegidos.has(x.id)}
                  onChange={(e) => {
                    const nuevos = new Set(elegidos);
                    if (e.target.checked) nuevos.add(x.id);
                    else nuevos.delete(x.id);
                    setElegidos(nuevos);
                  }}
                />
                {x.nombre}
              </label>
            ))}
            {p.posibles.length > 1 && (
              <p className="nota">
                {tr('Son quienes tienen ese permiso en el proyecto. Basta con una persona.')}
              </p>
            )}
          </fieldset>
        ) : (
          <p className="nota">
            {tr(
              'Nadie más puede aprobar en este proyecto: la revisas tú. Para que lo haga otra persona, dale permiso en Compartir.',
            )}
          </p>
        )}
      </Formulario>
    </>
  );
}
