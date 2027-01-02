import { type Frase, tr } from '@esquemia/nucleo';
import { FolderInput, Link2, Monitor } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { subirProyectos } from '../copiaCuenta.ts';
import { leerCopia, type ProyectoCopia } from '../leerCopia.ts';
import {
  AQUI,
  DE_AQUI,
  type Llevado,
  type ProyectoLocal,
  type ProyectoParaTraer,
} from '../puente.ts';
import { useSesion } from '../sesion.tsx';
import {
  avisarLlevados,
  FALLO,
  loDeAqui,
  loQueLlego,
  nadaAqui,
  olvidarLlegada,
  pedir,
  yaPreguntado,
} from '../traer.ts';
import { type Destino, destinoDe, volverA } from '../volver.ts';
import { cuantosDiagramas } from './DialogoProyecto.tsx';
import { Proyectos } from './Proyectos.tsx';

/** Al entrar, dice que lo hecho sin cuenta se puede traer. Sin nada que traer, no sale. */
export function LoDeAqui() {
  const { sinCuenta } = useSesion();
  const diagramas = (sinCuenta && loDeAqui()?.diagramas) || 0;
  if (!diagramas) return null;
  return (
    <p className="lo-de-aqui">
      <FolderInput />
      <span>
        {diagramas === 1
          ? tr('El diagrama que hiciste sin cuenta lo puedes traer al entrar.')
          : tr('Los {n} diagramas que hiciste sin cuenta los puedes traer al entrar.', {
              n: diagramas,
            })}
      </span>
    </p>
  );
}

const DESPUES: Record<Destino, Frase> = {
  diagramas: 'Después se abre el diagrama de tu enlace.',
  proyectos: 'Después se abre el proyecto de tu enlace.',
  propuestas: 'Después se abre la propuesta de tu enlace.',
};

/** A quien abrió un enlace sin sesión se le dice que no lo perdió. */
export function LoDelEnlace() {
  const destino = destinoDe(volverA());
  return (
    destino && (
      <p className="lo-de-aqui">
        <Link2 />
        <span>{tr(DESPUES[destino])}</span>
      </p>
    )
  );
}

/** Quien llegó desde la versión sin cuenta, y dejó allá algo que no está aquí. */
export function FaltaTraer() {
  const { sinCuenta } = useSesion();
  const { hash } = useLocation();
  const diagramas = (sinCuenta && hash === DE_AQUI && loDeAqui()?.diagramas) || 0;
  if (!sinCuenta || !diagramas) return null;
  return (
    <div className="aviso-copia">
      <p>
        <strong>
          {diagramas === 1
            ? tr('Hay 1 diagrama que no está en tu cuenta.')
            : tr('Hay {n} diagramas que no están en tu cuenta.', { n: diagramas })}
        </strong>{' '}
        {tr('Siguen en este navegador.')}
      </p>
      <Link to="/" replace className="boton boton-suave">
        {tr('Ahora no')}
      </Link>
      <a href={sinCuenta + AQUI} className="boton">
        {tr('Verlos sin cuenta')}
      </a>
      <Link to="/traer" className="boton boton-principal">
        {tr('Traer')}
      </Link>
    </div>
  );
}

/** Quien no quiere una cuenta puede volver a diseñar sin ella. */
export function SeguirSinCuenta() {
  const { sinCuenta } = useSesion();
  return (
    sinCuenta && (
      <p className="pie sin-cuenta">
        <a href={sinCuenta + AQUI}>{tr('Seguir sin cuenta')}</a>
      </p>
    )
  );
}

export const OpcionesSinCuenta = () => {
  const { sinCuenta } = useSesion();
  return (
    sinCuenta && (
      <>
        <Link to="/traer">
          <FolderInput />
          {tr('Traer de este navegador')}
        </Link>
        <a href={sinCuenta + AQUI}>
          <Monitor />
          {tr('Abrir la versión sin cuenta')}
        </a>
      </>
    )
  );
};

/** Los proyectos de siempre, con la pregunta encima. */
export function PaginaTraer() {
  // Pedirlo otra vez desde el menú, ya en esta página, empieza de nuevo.
  const { key } = useLocation();
  return <TraerUnaVez key={key} />;
}

function TraerUnaVez() {
  const { sinCuenta } = useSesion();
  const navegar = useNavigate();
  const [hecho, setHecho] = useState('');
  if (!sinCuenta) return <Navigate to="/" replace />;
  return (
    <>
      {hecho && (
        <div className="aviso-copia">
          <p role="status">{hecho}</p>
          <Link to="/" className="boton boton-suave">
            {tr('Entendido')}
          </Link>
        </div>
      )}
      {/* Se cargan otra vez con lo que llegó. */}
      <Proyectos key={hecho} />
      {!hecho && (
        <Traer
          sinCuenta={sinCuenta}
          cerrar={() => {
            olvidarLlegada();
            navegar('/', { replace: true });
          }}
          alTerminar={(aviso) => {
            olvidarLlegada();
            setHecho(aviso);
          }}
        />
      )}
    </>
  );
}

interface Props {
  sinCuenta: string;
  cerrar: () => void;
  alTerminar: (aviso: string) => void;
}

const cuantosProyectos = (n: number) => (n === 1 ? tr('1 proyecto') : tr('{n} proyectos', { n }));

/** Los agrega a la cuenta y los deja marcados allá. Devuelve lo que hay que decir. */
async function guardar(sinCuenta: string, traidos: ProyectoParaTraer[]): Promise<string> {
  const llevados: Llevado[] = [];
  /** De dónde salió cada uno, o nulo si no se pudo leer completo: ese no se marca como llevado. */
  const de = new Map<ProyectoCopia, Omit<Llevado, 'cuenta'> | null>();
  const malos: string[] = [];
  for (const { id, fecha, copia } of traidos) {
    const leida = leerCopia(copia);
    if ('error' in leida) throw new Error(leida.error);
    malos.push(...leida.malos);
    for (const p of leida.proyectos) de.set(p, leida.malos.length ? null : { id, fecha });
  }
  try {
    await subirProyectos([...de.keys()], (p, cuenta) => {
      const suyo = de.get(p);
      if (suyo) llevados.push({ ...suyo, cuenta });
    });
  } finally {
    // Aunque falle a la mitad, los que ya entraron quedan marcados.
    avisarLlevados(sinCuenta, llevados);
  }
  nadaAqui(sinCuenta);
  return [
    de.size === 1
      ? tr('Listo: 1 proyecto en tu cuenta. En este navegador queda una copia.')
      : tr('Listo: {n} proyectos en tu cuenta. En este navegador queda una copia.', {
          n: de.size,
        }),
    ...(malos.length
      ? [
          tr(
            'No se pueden abrir, porque están dañados o son de una versión más nueva: {nombres}.',
            { nombres: malos.join(', ') },
          ),
        ]
      : []),
  ].join(' ');
}

/** Lo que ya se está guardando: si la página se dibuja otra vez, no se guarda dos veces. */
let guardando: Promise<string> | undefined;

function Traer({ sinCuenta, cerrar, alTerminar }: Props) {
  const llego = loQueLlego();
  const [error, setError] = useState(llego && 'error' in llego ? tr(FALLO) : '');
  const terminar = useEffectEvent(alTerminar);
  const ocupado = !error && llego !== null && 'proyectos' in llego;

  useEffect(() => {
    if (!llego) pedir(sinCuenta);
    else if ('lista' in llego) yaPreguntado(llego.lista.map((p) => p.fecha));
    else if ('proyectos' in llego) {
      guardando ??= guardar(sinCuenta, llego.proyectos);
      guardando.then(terminar, (e: Error) => setError(e.message));
    }
  }, [sinCuenta, llego]);

  if (llego && 'lista' in llego && llego.lista.length) {
    return <Elegir sinCuenta={sinCuenta} lista={llego.lista} cerrar={cerrar} />;
  }
  return (
    <Dialogo titulo={tr('Traer de este navegador')} cerrar={ocupado ? () => {} : cerrar}>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : (
        <p role="status">
          {!llego
            ? tr('Buscando lo que hiciste sin cuenta…')
            : 'proyectos' in llego
              ? tr('Guardando…')
              : tr(
                  'En este navegador no hay proyectos hechos sin cuenta, o ya están todos en una.',
                )}
        </p>
      )}
      <div className="acciones">
        <button type="button" className="boton" onClick={cerrar} disabled={ocupado}>
          {tr('Cerrar')}
        </button>
      </div>
    </Dialogo>
  );
}

interface PropsElegir {
  sinCuenta: string;
  lista: ProyectoLocal[];
  cerrar: () => void;
}

function Elegir({ sinCuenta, lista, cerrar }: PropsElegir) {
  const [elegidos, setElegidos] = useState<ReadonlySet<number>>(
    () => new Set(lista.filter((p) => !p.ejemplo).map((p) => p.id)),
  );
  const [ocupado, setOcupado] = useState(false);
  const marcar = (id: number) => {
    const nuevos = new Set(elegidos);
    if (!nuevos.delete(id)) nuevos.add(id);
    setElegidos(nuevos);
  };
  return (
    <Dialogo titulo={tr('¿Traer lo que hiciste sin cuenta?')} cerrar={ocupado ? () => {} : cerrar}>
      <p>{tr('Está guardado en este navegador. Elige qué quieres en tu cuenta.')}</p>
      <ul className="copia-lista traer-lista">
        {lista.map((p) => (
          <li key={p.id}>
            <label>
              <input
                type="checkbox"
                checked={elegidos.has(p.id)}
                disabled={ocupado}
                onChange={() => marcar(p.id)}
              />
              <span>{p.nombre}</span>
            </label>
            <small>{p.ejemplo ? tr('Ejemplo, sin cambios') : cuantosDiagramas(p.diagramas)}</small>
          </li>
        ))}
      </ul>
      <p className="tenue">
        {tr(
          'Aquí no se borra nada. Si este equipo no es tuyo, deja sin marcar lo de otra persona.',
        )}{' '}
        {tr('La copia no lleva el historial de versiones.')}
      </p>
      <div className="acciones">
        <button type="button" className="boton" onClick={cerrar} disabled={ocupado}>
          {tr('Ahora no')}
        </button>
        <button
          type="button"
          className="boton boton-principal"
          onClick={() => {
            setOcupado(true);
            pedir(sinCuenta, [...elegidos]);
          }}
          disabled={ocupado || !elegidos.size}
          aria-busy={ocupado}
        >
          {tr('Traer {proyectos}', { proyectos: cuantosProyectos(elegidos.size) })}
        </button>
      </div>
    </Dialogo>
  );
}
