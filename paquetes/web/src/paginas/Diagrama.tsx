import type { Diagrama } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Editor } from '../editor/Editor.tsx';
import { esperarGuardado } from '../editor/useEnVivo.ts';
import { useDatos } from '../useDatos.ts';

export default function PaginaDiagrama() {
  const id = Number(useParams().id);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    esperarGuardado(id).then(() => setListo(true));
  }, [id]);
  return listo ? <Cargar key={id} id={id} /> : null;
}

function Cargar({ id }: { id: number }) {
  const { datos, error, recargar } = useDatos<Diagrama>(`/diagramas/${id}`);
  if (error) {
    return (
      <main className="contenido">
        <ErrorCarga error={error} reintentar={recargar} />
        <Link to="/">{tr('Volver a los proyectos')}</Link>
      </main>
    );
  }
  if (!datos) return null;
  // En una propuesta ajena, o ya terminada, no hay nada que editar.
  if (datos.propuesta && datos.rol === 'lector') {
    return <Navigate to={`/propuestas/${id}`} replace />;
  }
  return (
    <Editor
      key={datos.rol === 'lector' ? 'lector' : 'editor'}
      diagrama={datos}
      recargar={recargar}
    />
  );
}
