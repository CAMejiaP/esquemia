import {
  estaAbierta,
  type Proyecto,
  type ResumenPropuesta,
  sinAcentos,
  tr,
} from '@esquemia/nucleo';
import { GitPullRequestArrow } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Busqueda } from '../componentes/Busqueda.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { type Medidas, Paginas } from '../componentes/Paginas.tsx';
import { Vacio } from '../componentes/Vacio.tsx';
import { haceCuanto, momento } from '../fecha.ts';
import { Estado, tituloPropuesta } from '../propuestas/estado.tsx';
import { useDatos } from '../useDatos.ts';

const MEDIDAS: Medidas = { ancho: 32, alto: 3.9, hueco: 0.57, minimo: 4 };

interface Props {
  proyecto: Proyecto;
  pestanas: React.ReactNode;
}

/** Las propuestas de cambio de todos los diagramas del proyecto. */
export function Propuestas({ proyecto, pestanas }: Props) {
  const { datos, error, recargar } = useDatos<ResumenPropuesta[]>(
    `/proyectos/${proyecto.id}/propuestas`,
  );
  const [terminadas, setTerminadas] = useState(false);
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(0);
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  const buscado = sinAcentos(texto.trim());
  const visibles = (datos ?? [])
    .filter((p) => estaAbierta(p.estado) !== terminadas)
    .filter((p) =>
      sinAcentos(`${tituloPropuesta(p)} ${p.diagrama.nombre} ${p.autor?.nombre ?? ''}`).includes(
        buscado,
      ),
    )
    // Primero lo que espera a quien mira.
    .sort((a, b) => Number(b.teToca) - Number(a.teToca));
  return (
    <section aria-label={tr('Propuestas')} className="seccion-bases">
      <div className="barra-lista">
        {pestanas}
        {!!datos?.length && (
          <>
            <Busqueda
              etiqueta={tr('Buscar propuesta, diagrama o persona')}
              valor={texto}
              cambiar={(x) => {
                setTexto(x);
                setPagina(0);
              }}
            />
            <fieldset className="modos">
              <legend className="oculto">{tr('Cuáles')}</legend>
              {[false, true].map((x) => (
                <label key={String(x)}>
                  <input
                    type="radio"
                    name="cuales"
                    checked={terminadas === x}
                    onChange={() => {
                      setTerminadas(x);
                      setPagina(0);
                    }}
                  />
                  {x ? tr('Terminadas') : tr('Abiertas')}
                </label>
              ))}
            </fieldset>
          </>
        )}
      </div>
      {datos?.length === 0 && (
        <Vacio icono={GitPullRequestArrow} titulo={tr('Este proyecto no tiene propuestas')}>
          {tr(
            'Empiezan solas al cambiar un diagrama que pide aprobación. Solo tú ves la tuya hasta que la envías.',
          )}
        </Vacio>
      )}
      {!!datos?.length &&
        (visibles.length ? (
          <Paginas
            lista={visibles}
            nombre={tr('Propuestas')}
            clase="propuestas"
            medidas={MEDIDAS}
            total={
              visibles.length === 1
                ? tr('1 propuesta')
                : tr('{n} propuestas', { n: visibles.length })
            }
            pagina={pagina}
            irA={setPagina}
          >
            {(p) => (
              <li key={p.id} className="tarjeta propuesta">
                <IconoMotor motor={p.diagrama.motor} />
                <div>
                  <Link to={`/propuestas/${p.id}`}>{tituloPropuesta(p)}</Link>
                  <small title={momento(p.fechaModificacion)}>
                    {[p.diagrama.nombre, p.autor?.nombre, haceCuanto(p.fechaModificacion)]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                {p.teToca && <span className="insignia te-toca">{tr('Te toca')}</span>}
                <Estado estado={p.estado} enBase={p.enBase} />
              </li>
            )}
          </Paginas>
        ) : (
          <p className="sin-resultados" role="status">
            {buscado
              ? tr('No hay propuestas con esa búsqueda.')
              : terminadas
                ? tr('Todavía no hay propuestas terminadas.')
                : tr('No hay propuestas abiertas.')}
          </p>
        ))}
    </section>
  );
}
