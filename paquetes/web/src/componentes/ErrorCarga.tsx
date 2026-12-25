import { tr } from '@esquemia/nucleo';
import { RotateCw } from 'lucide-react';

export function ErrorCarga({ error, reintentar }: { error: Error; reintentar: () => void }) {
  return (
    <div className="aviso" role="alert">
      <p>{error.message}</p>
      <button type="button" className="boton" onClick={reintentar}>
        <RotateCw />
        {tr('Reintentar')}
      </button>
    </div>
  );
}
