import type { Motor } from '@esquemia/nucleo';
import {
  Blocks,
  Braces,
  Database,
  FileBox,
  Landmark,
  type LucideIcon,
  Server,
  WavesHorizontal,
} from 'lucide-react';

/** Iconos genéricos, no los logos: casi todas estas marcas piden permiso para usar el suyo. */
const ICONOS: Record<Motor, LucideIcon> = {
  mysql: Database,
  mariadb: WavesHorizontal,
  postgresql: Blocks,
  sqlserver: Server,
  oracle: Landmark,
  sqlite: FileBox,
  mongodb: Braces,
};

/** Es decorativo: el nombre está al lado. */
export function IconoMotor({ motor }: { motor: Motor }) {
  const Icono = ICONOS[motor];
  return (
    <span className="icono-motor" data-motor={motor} aria-hidden="true">
      <Icono />
    </span>
  );
}
