import { type ContenidoDiagrama, type TipoPropio, tiposDe, tr } from '@esquemia/nucleo';
import { useEditor } from './contexto.ts';

const PROPIO = 'propio:';

interface Props {
  etiqueta: string;
  tipo: string;
  /** El tipo propio que usa, si no es uno de PostgreSQL. */
  propio?: string | undefined;
  desactivado?: boolean;
  titulo?: string | undefined;
  /** Los tipos propios que no se pueden elegir. */
  sin?: ReadonlySet<string>;
  /** Solo los que ya trae el motor, sin listas de valores. */
  soloDelMotor?: boolean;
  cambio: (
    elegido: { tipo: string } | { propio: string },
  ) => (c: ContenidoDiagrama) => ContenidoDiagrama;
}

/** Los tipos del diagrama van primero, y después los del motor. */
export function SelectorTipo({ etiqueta, tipo, propio, sin, soloDelMotor, ...props }: Props) {
  const { motor, contenido, soloVer, aplicar } = useEditor();
  const tipos = tiposDe(motor === 'mongodb' ? undefined : motor).filter(
    (x) => !(soloDelMotor || sin) || x.parametros !== 'valores',
  );
  const suyos: TipoPropio[] =
    motor === 'postgresql' && !soloDelMotor
      ? (contenido.tipos ?? []).filter((t) => !sin?.has(t.id))
      : [];
  return (
    <select
      aria-label={etiqueta}
      value={propio === undefined ? tipo : `${PROPIO}${propio}`}
      disabled={soloVer || props.desactivado}
      title={props.titulo}
      onChange={({ target: { value } }) =>
        aplicar(
          props.cambio(
            value.startsWith(PROPIO) ? { propio: value.slice(PROPIO.length) } : { tipo: value },
          ),
        )
      }
    >
      {suyos.length > 0 && (
        <optgroup label={tr('Tus tipos')}>
          {suyos.map((t) => (
            <option key={t.id} value={`${PROPIO}${t.id}`}>
              {t.nombre || tr('Sin nombre')}
            </option>
          ))}
        </optgroup>
      )}
      {[...new Set(tipos.map((x) => x.grupo))].map((grupo) => (
        <optgroup key={grupo} label={tr(grupo)}>
          {tipos
            .filter((x) => x.grupo === grupo)
            .map((x) => (
              <option key={x.nombre}>{x.nombre}</option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
