import { tr } from '@esquemia/nucleo';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Marco } from '../componentes/Marco.tsx';
import { esSinAcceso, SinAcceso } from '../componentes/SinAcceso.tsx';
import { Editor } from '../editor/Editor.tsx';
import { useAbierto } from '../useAbierto.ts';

export default function PaginaDiagrama() {
  const id = Number(useParams().id);
  return <Cargar key={id} id={id} />;
}

function Cargar({ id }: { id: number }) {
  const { diagrama, error, recargar, poner, aprobada, olvidarAprobada } = useAbierto(
    id,
    useLocation().state?.aprobada ?? null,
  );
  if (!diagrama) {
    if (error && esSinAcceso(error)) {
      return (
        <Marco>
          <SinAcceso />
        </Marco>
      );
    }
    return error ? (
      <main className="contenido">
        <ErrorCarga error={error} reintentar={recargar} />
        <Link to="/">{tr('Volver a los proyectos')}</Link>
      </main>
    ) : null;
  }
  // En una propuesta ajena, o ya terminada, no hay nada que editar.
  if (diagrama.propuesta && diagrama.rol === 'lector') {
    return <Navigate to={`/propuestas/${id}`} replace />;
  }
  // Se entró por la dirección de la copia, y terminó: queda el original en la suya.
  if (!diagrama.propuesta && diagrama.id !== id) {
    return <Navigate to={`/diagramas/${diagrama.id}`} replace state={{ aprobada }} />;
  }
  return (
    <Editor
      key={diagrama.rol === 'lector' ? 'lector' : 'editor'}
      diagrama={diagrama}
      recargar={recargar}
      seguirEn={poner}
      aprobada={aprobada}
      olvidarAprobada={olvidarAprobada}
    />
  );
}
