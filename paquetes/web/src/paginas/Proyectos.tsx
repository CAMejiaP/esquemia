import { MOTORES, type ResumenProyecto, tr } from '@esquemia/nucleo';
import { Folder, LayoutGrid, List, Plus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir } from '../api.ts';
import { Busqueda } from '../componentes/Busqueda.tsx';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Ilustracion } from '../componentes/Ilustracion.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { type Medidas, Paginas } from '../componentes/Paginas.tsx';
import { fecha, haceCuanto } from '../fecha.ts';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';
import { buscarProyectos, type Filtros, type Hallazgo, motoresDe } from './buscarProyectos.ts';
import { Motores } from './Motores.tsx';

const CLAVE_VISTA = 'esquemia-vista-proyectos';
type Vista = 'tarjetas' | 'lista';

const MEDIDAS: Record<Vista, Medidas> = {
  tarjetas: { ancho: 16, alto: 6.2, hueco: 1, minimo: 2 },
  lista: { ancho: 21, alto: 2.7, hueco: 0.5, minimo: 5 },
};

const vistaGuardada = (): Vista => {
  try {
    return localStorage.getItem(CLAVE_VISTA) === 'lista' ? 'lista' : 'tarjetas';
  } catch {
    return 'tarjetas';
  }
};

interface Estado extends Filtros {
  pagina: number;
}
const INICIO: Estado = { texto: '', motor: null, de: 'todos', orden: 'recientes', pagina: 0 };
/** Al volver de un proyecto se sigue donde se estaba. Es de cada cuenta, no de quien entre después. */
let recuerdo = { cuenta: 0, estado: INICIO };

const cuantos = (n: number) =>
  n === 0 ? tr('Sin diagramas') : n === 1 ? tr('1 diagrama') : tr('{n} diagramas', { n });
const cuantasBases = (n: number) => (n === 1 ? tr('1 base') : tr('{n} bases', { n }));

export function Proyectos() {
  const { datos, error, recargar } = useDatos<ResumenProyecto[]>('/proyectos');
  const [creando, setCreando] = useState(false);
  const navegar = useNavigate();
  const { id: cuenta } = useUsuario();
  const [estado, setEstado] = useState(recuerdo.cuenta === cuenta ? recuerdo.estado : INICIO);
  const [vista, setVista] = useState(vistaGuardada);
  const cambiar = (cambio: Partial<Estado>) => {
    const nuevo = { ...estado, pagina: 0, ...cambio };
    recuerdo = { cuenta, estado: nuevo };
    setEstado(nuevo);
  };
  const verEn = (nueva: Vista) => {
    setVista(nueva);
    cambiar({});
    try {
      localStorage.setItem(CLAVE_VISTA, nueva);
    } catch {
      // Sin permiso para guardar, dura hasta recargar.
    }
  };

  const usados = useMemo(() => new Set(datos?.flatMap(motoresDe)), [datos]);
  const hayAjenos = datos?.some((p) => p.rol !== 'dueno') ?? false;
  // Un filtro que ya no se ofrece no puede seguir escondiendo proyectos.
  const motor = estado.motor && usados.has(estado.motor) ? estado.motor : null;
  const de = hayAjenos ? estado.de : 'todos';
  const { texto, orden } = estado;
  const hallazgos = useMemo(
    () => buscarProyectos(datos ?? [], { texto, motor, de, orden }),
    [datos, texto, motor, de, orden],
  );
  const crear = (
    <button type="button" className="boton boton-principal" onClick={() => setCreando(true)}>
      <Plus />
      {tr('Nuevo proyecto')}
    </button>
  );

  return (
    <>
      <div className="barra-lista">
        <h1>{tr('Proyectos')}</h1>
        {!!datos?.length && (
          <>
            <Busqueda
              etiqueta={tr('Buscar proyecto, diagrama o base')}
              valor={texto}
              cambiar={(x) => cambiar({ texto: x })}
            />
            {hayAjenos && (
              <select
                aria-label={tr('De quién')}
                value={de}
                onChange={(e) => cambiar({ de: e.target.value as Filtros['de'] })}
              >
                <option value="todos">{tr('Todos')}</option>
                <option value="mios">{tr('Míos')}</option>
                <option value="compartidos">{tr('Compartidos conmigo')}</option>
              </select>
            )}
            <select
              aria-label={tr('Orden')}
              value={orden}
              onChange={(e) => cambiar({ orden: e.target.value as Filtros['orden'] })}
            >
              <option value="recientes">{tr('Más recientes')}</option>
              <option value="nombre">{tr('Por nombre')}</option>
            </select>
            <span className="vistas">
              <BotonVista
                nombre={tr('Ver en tarjetas')}
                puesta={vista === 'tarjetas'}
                ver={() => verEn('tarjetas')}
              >
                <LayoutGrid />
              </BotonVista>
              <BotonVista
                nombre={tr('Ver en lista')}
                puesta={vista === 'lista'}
                ver={() => verEn('lista')}
              >
                <List />
              </BotonVista>
            </span>
            {crear}
          </>
        )}
      </div>
      {usados.size > 1 && (
        <fieldset className="filtro-motores">
          <legend className="oculto">{tr('Motor')}</legend>
          <button type="button" aria-pressed={!motor} onClick={() => cambiar({ motor: null })}>
            {tr('Todos los motores')}
          </button>
          {MOTORES.filter((m) => usados.has(m.id)).map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={motor === m.id}
              title={marcaMotor(m.id)}
              onClick={() => cambiar({ motor: m.id })}
            >
              <IconoMotor motor={m.id} />
              <span>{marcaMotor(m.id)}</span>
            </button>
          ))}
        </fieldset>
      )}

      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {datos?.length === 0 && (
        <div className="vacio">
          <Ilustracion />
          <h2>{tr('Todavía no tienes proyectos')}</h2>
          <p>
            {tr('Un proyecto junta los diagramas de una misma idea, como tu tienda o tu escuela.')}
          </p>
          {crear}
        </div>
      )}
      {!!datos?.length &&
        (hallazgos.length ? (
          <Paginas
            lista={hallazgos}
            nombre={tr('Proyectos')}
            clase={vista === 'tarjetas' ? 'carpetas' : 'renglones'}
            medidas={MEDIDAS[vista]}
            pagina={estado.pagina}
            irA={(pagina) => cambiar({ pagina })}
          >
            {(h) =>
              vista === 'tarjetas' ? (
                <Carpeta key={h.proyecto.id} {...h} />
              ) : (
                <Renglon key={h.proyecto.id} {...h} />
              )
            }
          </Paginas>
        ) : (
          <p className="sin-resultados" role="status">
            {tr('No hay proyectos con esos filtros.')}{' '}
            <button
              type="button"
              className="enlace"
              onClick={() => cambiar({ texto: '', motor: null, de: 'todos' })}
            >
              {tr('Quitarlos')}
            </button>
          </p>
        ))}

      {creando && (
        <Dialogo titulo={tr('Nuevo proyecto')} cerrar={() => setCreando(false)}>
          <Formulario
            boton={tr('Crear proyecto')}
            cancelar={() => setCreando(false)}
            enviar={async (campos) => {
              const { id } = await pedir<{ id: number }>('POST', '/proyectos', campos);
              navegar(`/proyectos/${id}`);
            }}
          >
            <Campo
              name="nombre"
              etiqueta={tr('Nombre')}
              placeholder={tr('Tienda en línea')}
              autoFocus
            />
            <Campo name="descripcion" etiqueta={tr('Descripción (opcional)')} />
          </Formulario>
        </Dialogo>
      )}
    </>
  );
}

interface PropsVista {
  nombre: string;
  puesta: boolean;
  ver: () => void;
  children: React.ReactNode;
}

const BotonVista = ({ nombre, puesta, ver, children }: PropsVista) => (
  <button
    type="button"
    className="boton-icono"
    aria-label={nombre}
    title={nombre}
    aria-pressed={puesta}
    onClick={ver}
  >
    {children}
  </button>
);

const Enlace = ({ proyecto: p }: Hallazgo) => (
  <Link to={`/proyectos/${p.id}`} title={p.descripcion || undefined}>
    {p.nombre}
  </Link>
);

/** Si la búsqueda dio con algo de adentro, se dice qué, y se puede abrir de una vez. */
function Coincidencia({ por }: Pick<Hallazgo, 'por'>) {
  if (!por) return null;
  if ('base' in por) return <small>{tr('Base: {nombre}', { nombre: por.base })}</small>;
  return (
    <small className="coincidencia">
      <Link to={`/diagramas/${por.diagrama.id}`} title={tr('Abrir este diagrama')}>
        {tr('Diagrama: {nombre}', { nombre: por.diagrama.nombre })}
      </Link>
    </small>
  );
}

/** Hay propuestas que esperan a quien mira. */
const TeToca = ({ proyecto: { id, propuestas } }: Pick<Hallazgo, 'proyecto'>) =>
  propuestas.teTocan > 0 && (
    <Link
      to={`/proyectos/${id}?ver=propuestas`}
      className="insignia te-toca"
      title={tr('Propuestas que esperan que las revises o las corrijas')}
    >
      {tr('Te tocan {n}', { n: propuestas.teTocan })}
    </Link>
  );

function Carpeta({ proyecto: p, por }: Hallazgo) {
  return (
    <li className="tarjeta carpeta">
      <span className="carpeta-nombre">
        <Folder aria-hidden="true" />
        <Enlace proyecto={p} />
        <TeToca proyecto={p} />
      </span>
      <Motores motores={motoresDe(p)} />
      {por ? (
        <Coincidencia por={por} />
      ) : (
        <small title={fecha(p.fechaModificacion)}>
          {[
            cuantos(p.diagramas.length),
            ...(p.bases.length ? [cuantasBases(p.bases.length)] : []),
            p.rol === 'dueno'
              ? haceCuanto(p.fechaModificacion)
              : tr('De {dueno}', { dueno: p.dueno }),
          ].join(' · ')}
          {p.rol === 'dueno' && p.miembros > 0 && (
            <span
              className="compartido"
              title={tr('Compartido con {miembros}', { miembros: p.miembros })}
            >
              <Users aria-hidden="true" />
              <span className="oculto">
                {tr('Compartido con {miembros}', { miembros: p.miembros })}
              </span>
              <span aria-hidden="true">{p.miembros}</span>
            </span>
          )}
        </small>
      )}
    </li>
  );
}

const Renglon = ({ proyecto: p, por }: Hallazgo) => (
  <li className="tarjeta renglon">
    <Folder aria-hidden="true" />
    <Enlace proyecto={p} />
    <Coincidencia por={por} />
    <TeToca proyecto={p} />
    <Motores motores={motoresDe(p)} />
  </li>
);
