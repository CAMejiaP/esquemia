import type { ResumenProyecto } from '@esquemia/nucleo';
import { Folder, Plus, Users, Workflow } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { EtiquetaMotor } from '../componentes/EtiquetaMotor.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { Ilustracion } from '../componentes/Ilustracion.tsx';
import { fecha, haceCuanto } from '../fecha.ts';
import { useDatos } from '../useDatos.ts';

/** Diagramas que caben en la carpeta; los demás están al abrirla. */
const A_LA_VISTA = 3;

const cuantos = (n: number) =>
  n === 0 ? 'Sin diagramas' : n === 1 ? '1 diagrama' : `${n} diagramas`;

export function Proyectos() {
  const { datos, error, recargar } = useDatos<ResumenProyecto[]>('/proyectos');
  const [creando, setCreando] = useState(false);
  const navegar = useNavigate();
  const crear = (
    <button type="button" className="boton boton-principal" onClick={() => setCreando(true)}>
      <Plus />
      Nuevo proyecto
    </button>
  );

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Proyectos</h1>
          <p className="tenue">Cada proyecto es una carpeta con sus diagramas.</p>
        </div>
        {datos?.length !== 0 && crear}
      </div>

      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {datos?.length === 0 && (
        <div className="vacio">
          <Ilustracion />
          <h2>Todavía no tienes proyectos</h2>
          <p>Un proyecto junta los diagramas de una misma idea, como tu tienda o tu escuela.</p>
          {crear}
        </div>
      )}
      <ul className="tarjetas carpetas">
        {datos?.map((p) => (
          <li key={p.id} className="tarjeta carpeta">
            <div className="tarjeta-texto">
              <Folder aria-hidden="true" />
              <Link to={`/proyectos/${p.id}`}>{p.nombre}</Link>
              {p.descripcion && <p>{p.descripcion}</p>}
            </div>
            {p.diagramas.length > 0 && (
              <ul aria-label={`Diagramas de ${p.nombre}`}>
                {p.diagramas.slice(0, A_LA_VISTA).map((d) => (
                  <li key={d.id}>
                    <Link to={`/diagramas/${d.id}`} title="Abrir este diagrama">
                      <Workflow aria-hidden="true" />
                      <span>{d.nombre}</span>
                      <EtiquetaMotor motor={d.motor} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <small title={fecha(p.fechaModificacion)}>
              {cuantos(p.diagramas.length)} · {haceCuanto(p.fechaModificacion)}
              {(p.rol !== 'dueno' || p.miembros > 0) && (
                <span className="compartido">
                  <Users aria-hidden="true" />
                  {p.rol === 'dueno' ? `Compartido con ${p.miembros}` : `De ${p.dueno}`}
                </span>
              )}
            </small>
          </li>
        ))}
      </ul>

      {creando && (
        <Dialogo titulo="Nuevo proyecto" cerrar={() => setCreando(false)}>
          <Formulario
            boton="Crear proyecto"
            cancelar={() => setCreando(false)}
            enviar={async (campos) => {
              const { id } = await pedir<{ id: number }>('POST', '/proyectos', campos);
              navegar(`/proyectos/${id}`);
            }}
          >
            <Campo name="nombre" etiqueta="Nombre" placeholder="Tienda en línea" autoFocus />
            <Campo name="descripcion" etiqueta="Descripción (opcional)" />
          </Formulario>
        </Dialogo>
      )}
    </>
  );
}
