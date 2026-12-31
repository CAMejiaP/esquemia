import { tr } from '@esquemia/nucleo';
import { FolderInput } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { subirProyectos } from '../copiaCuenta.ts';
import { leerCopia, type ProyectoCopia } from '../leerCopia.ts';
import type { Llevado, ProyectoLocal } from '../puente.ts';
import { useSesion } from '../sesion.tsx';
import { ofrecer, preguntar, yaPreguntado } from '../traer.ts';
import { cuantosDiagramas } from './DialogoProyecto.tsx';
import { Proyectos } from './Proyectos.tsx';

/** Al entrar, dice que lo hecho sin cuenta se puede traer. Sin nada que traer, no sale. */
export function LoDeAqui() {
  const { sinCuenta } = useSesion();
  const [diagramas, setDiagramas] = useState(0);
  useEffect(() => {
    if (!sinCuenta) return;
    preguntar(sinCuenta, 'lista', null).then(
      (lista) => {
        const suyos = lista.filter((p) => !p.ejemplo);
        ofrecer(suyos.map((p) => p.fecha));
        setDiagramas(suyos.reduce((n, p) => n + p.diagramas, 0));
      },
      // Se puede entrar igual, y después usar un archivo.
      () => {},
    );
  }, [sinCuenta]);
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

/** Quien no quiere una cuenta puede volver a diseñar sin ella. */
export function SeguirSinCuenta() {
  const { sinCuenta } = useSesion();
  return (
    sinCuenta && (
      <p className="pie sin-cuenta">
        <a href={sinCuenta}>{tr('Seguir sin cuenta')}</a>
      </p>
    )
  );
}

export const OpcionTraer = () => {
  const { sinCuenta } = useSesion();
  return (
    sinCuenta && (
      <Link to="/traer">
        <FolderInput />
        {tr('Traer de este navegador')}
      </Link>
    )
  );
};

/** Los proyectos de siempre, con la pregunta encima. */
export function PaginaTraer() {
  const { sinCuenta } = useSesion();
  const navegar = useNavigate();
  const [hecho, setHecho] = useState('');
  if (!sinCuenta) return null;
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
        <Elegir
          sinCuenta={sinCuenta}
          cerrar={() => navegar('/', { replace: true })}
          alTerminar={setHecho}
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

function Elegir({ sinCuenta, cerrar, alTerminar }: Props) {
  const [lista, setLista] = useState<ProyectoLocal[]>();
  const [elegidos, setElegidos] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    preguntar(sinCuenta, 'lista', null).then(
      (l) => {
        yaPreguntado(l.map((p) => p.fecha));
        setElegidos(new Set(l.filter((p) => !p.ejemplo).map((p) => p.id)));
        setLista(l);
      },
      (e: Error) => setError(e.message),
    );
  }, [sinCuenta]);

  const marcar = (id: number) => {
    const nuevos = new Set(elegidos);
    if (!nuevos.delete(id)) nuevos.add(id);
    setElegidos(nuevos);
  };

  const traer = async () => {
    setError('');
    setOcupado(true);
    const llevados: Llevado[] = [];
    try {
      const traidos = await preguntar(sinCuenta, 'proyectos', [...elegidos]);
      const de = new Map<ProyectoCopia, Omit<Llevado, 'cuenta'>>();
      const malos: string[] = [];
      for (const { id, fecha, copia } of traidos) {
        const leida = leerCopia(copia);
        if ('error' in leida) throw new Error(leida.error);
        malos.push(...leida.malos);
        // Con un diagrama que no se pudo leer no está completo allá: no se marca como llevado.
        for (const p of leida.proyectos)
          if (!leida.malos.length) de.set(p, { id, fecha });
          else de.set(p, { id: 0, fecha: '' });
      }
      try {
        await subirProyectos([...de.keys()], (p, cuenta) => {
          const suyo = de.get(p);
          if (suyo?.id) llevados.push({ ...suyo, cuenta });
        });
      } finally {
        // Aunque falle a la mitad, los que ya entraron quedan marcados. Si no se puede, no pasa nada:
        // solo se vuelven a ofrecer, y los iguales no se repiten.
        await preguntar(sinCuenta, 'llevados', llevados).catch(() => {});
      }
      alTerminar(
        [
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
        ].join(' '),
      );
    } catch (e) {
      setError((e as Error).message);
      setOcupado(false);
    }
  };

  const fallo = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  if (!lista?.length) {
    return (
      <Dialogo titulo={tr('Traer de este navegador')} cerrar={cerrar}>
        {fallo || (
          <p role="status">
            {lista
              ? tr('En este navegador no hay proyectos hechos sin cuenta, o ya están todos en una.')
              : tr('Buscando lo que hiciste sin cuenta…')}
          </p>
        )}
        <div className="acciones">
          <button type="button" className="boton" onClick={cerrar}>
            {tr('Cerrar')}
          </button>
        </div>
      </Dialogo>
    );
  }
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
      {fallo}
      <div className="acciones">
        <button type="button" className="boton" onClick={cerrar} disabled={ocupado}>
          {tr('Ahora no')}
        </button>
        <button
          type="button"
          className="boton boton-principal"
          onClick={traer}
          disabled={ocupado || !elegidos.size}
          aria-busy={ocupado}
        >
          {tr('Traer {proyectos}', { proyectos: cuantosProyectos(elegidos.size) })}
        </button>
      </div>
    </Dialogo>
  );
}
