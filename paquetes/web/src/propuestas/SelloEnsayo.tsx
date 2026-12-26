import { type EnsayoPropuesta, tr } from '@esquemia/nucleo';
import { Circle, CircleAlert, CircleCheck } from 'lucide-react';
import { haceCuanto, momento } from '../fecha.ts';

/** Si alguien ensayó el script de una propuesta, y si sigue siendo ese. */
export function SelloEnsayo({ ensayo: e }: { ensayo: EnsayoPropuesta | null }) {
  if (!e) {
    return (
      <p className="sello-ensayo">
        <Circle />
        {tr('Nadie ha ensayado este script')}
      </p>
    );
  }
  const datos = {
    nombre: e.persona?.nombre ?? tr('alguien que ya no tiene cuenta'),
    cuando: haceCuanto(e.fecha),
  };
  if (!e.vigente) {
    return (
      <p className="sello-ensayo" title={momento(e.fecha)}>
        <Circle />
        {tr('Lo ensayó {nombre}, {cuando}, pero algo cambió desde entonces', datos)}
      </p>
    );
  }
  return (
    <p className="sello-ensayo" data-bien={e.bien} title={momento(e.fecha)}>
      {e.bien ? <CircleCheck /> : <CircleAlert />}
      {e.bien
        ? tr('Ensayado por {nombre}, {cuando}', datos)
        : tr('Falló al ensayarlo {nombre}, {cuando}', datos)}
    </p>
  );
}
