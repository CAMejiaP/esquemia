import { cambiosEntre, cambiosMenores, type Propuesta, tr } from '@esquemia/nucleo';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { useDatos } from '../useDatos.ts';
import { resumirCambios, tambienCambia } from './estado.tsx';

/** Le pone título a la propuesta y dice quién la revisa. Se abre con todo ya guardado. */
export function PedirRevision({ id, cerrar }: { id: number; cerrar: () => void }) {
  const { datos, error } = useDatos<Propuesta>(`/propuestas/${id}`);
  return (
    <Dialogo titulo={tr('Pedir revisión')} cerrar={cerrar}>
      {error && (
        <p className="error" role="alert">
          {error.message}
        </p>
      )}
      {datos && <Pedido propuesta={datos} cerrar={cerrar} />}
    </Dialogo>
  );
}

function Pedido({ propuesta: p, cerrar }: { propuesta: Propuesta; cerrar: () => void }) {
  const navegar = useNavigate();
  const cambios = useMemo(() => cambiosEntre(p.diagrama.motor, p.antes, p.despues), [p]);
  const menores = useMemo(
    () => tambienCambia(cambiosMenores(p.diagrama.motor, p.antes, p.despues)),
    [p],
  );
  const [elegidos, setElegidos] = useState(
    () =>
      new Set(
        p.revisores.length
          ? p.revisores.map((r) => r.id)
          : p.posibles.length === 1
            ? p.posibles.map((r) => r.id)
            : [],
      ),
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
      <Formulario
        boton={tr('Enviar')}
        cancelar={cerrar}
        enviar={async ({ titulo, motivo }) => {
          await pedir('POST', `/propuestas/${p.id}/pedir`, {
            titulo,
            motivo,
            revisores: [...elegidos],
          });
          navegar(`/propuestas/${p.id}`);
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
              {p.rol === 'dueno' ? tr('Quién la revisa (opcional)') : tr('Quién la revisa')}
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
