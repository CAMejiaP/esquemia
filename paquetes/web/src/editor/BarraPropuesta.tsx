import {
  type Diagrama,
  type EnPropuesta,
  mismaEstructura,
  type Original,
  tr,
} from '@esquemia/nucleo';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';
import { ListaCambios } from '../propuestas/DetalleCambio.tsx';
import { PedirRevision } from '../propuestas/PedirRevision.tsx';
import type { CambiosPropuesta } from '../propuestas/useCambiosPropuesta.ts';
import { useEditor } from './contexto.ts';
import type { useEnVivo } from './useEnVivo.ts';

/** Lo que se espera antes de dar por deshecha una propuesta: se puede estar por rehacer. */
const ESPERA_VACIA = 800;

type EnVivo = ReturnType<typeof useEnVivo>;

interface Props {
  id: number;
  propuesta: EnPropuesta;
  original: Original;
  cambios: CambiosPropuesta;
  revision: () => number;
  pendiente: boolean;
  guardar: EnVivo['guardar'];
  recargar: () => Promise<void>;
  alVolver: EnVivo['alVolver'];
  estrena: boolean;
  entendido: () => void;
  deshacer: () => void;
  verOriginal: boolean;
  elegirOriginal: (ver: boolean) => void;
  /** Encima del lienzo hay otra cosa: va en una franja, sin taparla. */
  enFranja: boolean;
}

/** La propuesta que se está haciendo: qué lleva, y cómo se envía, se aplica o se descarta. */
export function BarraPropuesta({
  id,
  propuesta: p,
  original,
  cambios: { cambios, menores, vacia, choca },
  revision,
  pendiente,
  guardar,
  recargar,
  alVolver,
  estrena,
  entendido,
  deshacer,
  verOriginal,
  elegirOriginal,
  enFranja,
}: Props) {
  const { avisar, motor } = useEditor();
  const [abierto, setAbierto] = useState<'enviar' | 'descartar' | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cerrar = () => setAbierto(null);
  const enRevision = p.estado === 'revision';
  // En un diagrama protegido empieza sola, y sola se va si se deshace todo.
  const sobra = vacia && original.protegido && p.estado === 'borrador';

  const soltarVacia = async () => {
    alVolver('vacia', original.partida ?? original.contenido);
    try {
      await pedir('POST', `/propuestas/${id}/cerrar`, { vacia: true });
    } catch {
      // Ya tiene algo, o no hay conexión: sigue como estaba.
      alVolver('conservar');
    }
    await recargar();
  };
  const soltar = useRef(soltarVacia);
  soltar.current = soltarVacia;
  useEffect(() => {
    if (!sobra || pendiente || verOriginal) return;
    const espera = setTimeout(() => soltar.current(), ESPERA_VACIA);
    return () => clearTimeout(espera);
  }, [sobra, pendiente, verOriginal]);

  const hacer = async (trabajo: () => Promise<unknown>) => {
    setOcupado(true);
    avisar('');
    try {
      await trabajo();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      await recargar();
      setOcupado(false);
    }
  };

  const aplicar = () =>
    hacer(async () => {
      if (!(await guardar())) return;
      const { propuesta, revision: ultima } = await pedir<Diagrama>('GET', `/diagramas/${id}`);
      const ahora = propuesta?.original;
      // Que alguien moviera una tabla del original no cambia lo que se va a aplicar.
      if (
        !ahora ||
        ultima !== revision() ||
        !mismaEstructura(ahora.contenido, original.contenido)
      ) {
        throw new Error(tr('Algo cambió mientras lo veías. Míralo otra vez.'));
      }
      await pedir('POST', `/propuestas/${id}/aplicar`, {
        revision: ultima,
        revisionDestino: ahora.revision,
      });
    });

  if (sobra) return null;

  const cuantos =
    cambios.length === 1
      ? tr('1 cambio')
      : cambios.length || vacia
        ? tr('{n} cambios', { n: cambios.length })
        : tr('orden o comentarios');
  const clase = `barra-propuesta ${enFranja ? 'en-franja' : ''}`;

  if (estrena && !choca && !verOriginal) {
    return (
      <section className={clase} aria-label={tr('Tu propuesta')}>
        <p role="alert">
          <strong>{tr('El original no cambió. Esto va en tu propuesta.')}</strong>
          <small>
            {p.aplica
              ? tr(
                  'Sigue editando aquí. Al terminar la aplicas tú, o pides que otra persona la revise.',
                )
              : tr(
                  'Sigue editando aquí. Solo tú ves esta copia, hasta que la envíes para aprobación.',
                )}
          </small>
        </p>
        <div className="barra-acciones">
          <button type="button" className="boton boton-suave" onClick={deshacer}>
            {tr('Deshacer')}
          </button>
          <button type="button" className="boton boton-principal" onClick={entendido}>
            {tr('Entendido')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={clase} aria-label={tr('Tu propuesta')} data-estado={p.estado}>
      <p>
        <strong>
          {enRevision
            ? tr('En aprobación · {cuantos}', { cuantos })
            : tr('Tu propuesta · {cuantos}', { cuantos })}
        </strong>
        <small>
          {choca ? (
            <>
              {tr('Choca con lo que cambió en el original.')}{' '}
              <Link to={`/propuestas/${id}`}>{tr('Resolverlo')}</Link>
            </>
          ) : p.corregir ? (
            <Link to={`/propuestas/${id}?ver=comentarios`} title={p.corregir.texto}>
              {tr('{nombre} pidió: {texto}', {
                nombre: p.corregir.nombre || tr('Alguien'),
                texto: p.corregir.texto,
              })}
            </Link>
          ) : enRevision ? (
            p.revisores.length === 1 ? (
              tr('La puede aprobar {nombres}', { nombres: p.revisores[0] })
            ) : p.revisores.length ? (
              tr('La pueden aprobar {nombres}', { nombres: p.revisores.join(', ') })
            ) : (
              tr('La apruebas tú')
            )
          ) : (
            tr('Solo tú la ves')
          )}
        </small>
      </p>
      <div className="barra-acciones">
        <fieldset className="modos">
          <legend className="oculto">{tr('Qué se ve')}</legend>
          {[false, true].map((x) => (
            <label key={String(x)}>
              <input
                type="radio"
                name="que-se-ve"
                checked={verOriginal === x}
                onChange={() => elegirOriginal(x)}
              />
              {x ? tr('Original') : tr('Con mis cambios')}
            </label>
          ))}
        </fieldset>
        {!original.protegido && (
          <Link className="boton boton-suave" to={`/diagramas/${p.diagrama}`}>
            {tr('Volver al diagrama')}
          </Link>
        )}
        {enRevision ? (
          <>
            <Link className="boton boton-suave" to={`/propuestas/${id}`}>
              {tr('Ver cambios')}
            </Link>
            <button
              type="button"
              className="boton boton-suave"
              disabled={ocupado}
              onClick={() => hacer(() => pedir('POST', `/propuestas/${id}/retirar`))}
            >
              {tr('Retirar')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="boton boton-suave texto-peligro"
              disabled={ocupado}
              onClick={() => setAbierto('descartar')}
            >
              {tr('Descartar')}
            </button>
            <button
              type="button"
              className={p.aplica ? 'boton' : 'boton boton-principal'}
              disabled={ocupado || vacia}
              onClick={async () => {
                if (await guardar()) setAbierto('enviar');
              }}
            >
              {p.aplica
                ? tr('Pedir revisión')
                : p.estado === 'cambios'
                  ? tr('Volver a enviar')
                  : tr('Enviar a aprobación')}
            </button>
          </>
        )}
        {p.aplica && (
          <button
            type="button"
            className="boton boton-principal"
            disabled={ocupado || vacia || choca}
            onClick={aplicar}
          >
            {tr('Aplicar al diagrama')}
          </button>
        )}
      </div>
      {abierto === 'enviar' && (
        <PedirRevision
          id={id}
          titulo={p.aplica ? tr('Pedir revisión') : tr('Enviar a aprobación')}
          cerrar={cerrar}
          alEnviar={async () => {
            cerrar();
            await recargar();
          }}
        />
      )}
      {abierto === 'descartar' && (
        <Dialogo titulo={tr('¿Descartar tus cambios?')} cerrar={cerrar}>
          <p>{tr('Se pierden estos cambios. El original sigue igual.')}</p>
          {cambios.length > 0 && <ListaCambios cambios={cambios} motor={motor} />}
          {menores && <p className="nota">{menores}</p>}
          <Formulario
            boton={tr('Descartar')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              alVolver('soltar');
              try {
                await pedir('POST', `/propuestas/${id}/cerrar`);
              } catch (e) {
                alVolver('conservar');
                throw e;
              }
              cerrar();
              await recargar();
            }}
          />
        </Dialogo>
      )}
    </section>
  );
}
