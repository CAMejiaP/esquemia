import {
  ACCIONES_FK,
  type AccionFk,
  borrarRelacion,
  buscarTabla,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarAcciones,
  cambiarCampoDestino,
  cambiarCampoFk,
  cambiarTipoRelacion,
  esObligatoria,
  esUnica,
  invertirRelacion,
  type Motor,
  marcarObligatoria,
  puedeAnidarse,
  puedeCambiarTipo,
  puedeInvertirse,
  puedeSerOpcional,
  type Relacion,
  rutaCampo,
  type TipoRelacion,
  tablasPuente,
  tipoRelacion,
} from '@esquemia/nucleo';
import { ArrowUpDown, Braces, KeyRound, Link2, Trash2, X } from 'lucide-react';
import { NADA, PALABRAS, useEditor } from './contexto.ts';
import { Casilla } from './controles.tsx';
import { Flotante } from './Flotante.tsx';
import { DISENO, trazo } from './trazo.ts';

const EXPLICACION: Record<AccionFk, string> = {
  RESTRICT: 'Impedirlo',
  CASCADE: 'Hacer lo mismo aquí',
  'SET NULL': 'Dejar el campo vacío',
  'NO ACTION': 'Sin acción (en MySQL, igual que impedirlo)',
};

const explicarAccion = (motor: Motor, accion: AccionFk) =>
  motor === 'postgresql' && accion === 'NO ACTION'
    ? 'Impedirlo, pero se comprueba al final de la orden'
    : EXPLICACION[accion];

const EN_SQL: Record<TipoRelacion, string> = {
  'uno-uno': 'Uno a uno',
  'uno-muchos': 'Uno a muchos',
  'muchos-muchos': 'Muchos a muchos',
};

const NOMBRE_TIPO: Record<Motor, Record<TipoRelacion, string>> = {
  mysql: EN_SQL,
  postgresql: EN_SQL,
  mongodb: {
    'uno-uno': 'Un _id único',
    'uno-muchos': 'Un _id',
    'muchos-muchos': 'Lista de _id',
  },
};

/** Los tipos, en el orden en que se ofrecen: primero lo más común en cada motor. */
const TIPOS: Record<Motor, TipoRelacion[]> = {
  mysql: ['uno-uno', 'uno-muchos', 'muchos-muchos'],
  postgresql: ['uno-uno', 'uno-muchos', 'muchos-muchos'],
  mongodb: ['uno-muchos', 'uno-uno', 'muchos-muchos'],
};

/** El mismo dibujo que tiene la relación en el lienzo. */
function Dibujo({ motor, tipo }: { motor: Motor; tipo: TipoRelacion }) {
  if (motor === 'mongodb') {
    return (
      <span className="dibujo-relacion dibujo-referencia" data-tipo={tipo} aria-hidden="true">
        <i />
      </span>
    );
  }
  const [de, a] = DISENO[motor][tipo].texto.split(':') as [string, string];
  return (
    <span className="dibujo-relacion" data-tipo={tipo} aria-hidden="true">
      <b data-muchos={de !== '1' || undefined}>{de}</b>
      <i />
      <b data-muchos={a !== '1' || undefined}>{a}</b>
    </span>
  );
}

function explicar(c: ContenidoDiagrama, r: Relacion, origen: string, destino: string) {
  if (tablasPuente(c).has(r.origen)) {
    return `${origen} es la tabla intermedia: une muchos con muchos.`;
  }
  return esUnica(c, r)
    ? `Cada registro de ${destino} tiene como máximo uno en ${origen}.`
    : `Cada registro de ${destino} puede tener muchos en ${origen}.`;
}

const explicarReferencia = (tipo: TipoRelacion, origen: string, destino: string) =>
  ({
    'uno-muchos': `Cada documento de ${origen} guarda el _id de uno de ${destino}.`,
    'uno-uno': `Cada documento de ${origen} guarda el _id de uno de ${destino}, y ninguno se repite.`,
    'muchos-muchos': `Cada documento de ${origen} guarda varios _id de ${destino}.`,
  })[tipo];

/** Edita una relación o una referencia junto a ella, en el lienzo. */
export function TarjetaRelacion({ relacion: r }: { relacion: Relacion }) {
  const { motor, contenido, soloVer, aplicar, seleccionar, embeber } = useEditor();
  const { union, Union } = PALABRAS[motor];
  const origen = buscarTabla(contenido, r.origen);
  const destino = buscarTabla(contenido, r.destino);
  if (!origen || !destino) return null;
  const esMongo = motor === 'mongodb';
  const tipo = tipoRelacion(contenido, r);
  const { x, y } = trazo(origen, destino, r);
  const embebibles = esMongo
    ? [[origen, destino] as const, [destino, origen] as const].filter(([cual, en]) =>
        puedeAnidarse(contenido, cual.id, en.id),
      )
    : [];

  const elegirTipo = (nuevo: TipoRelacion) => {
    const con = cambiarTipoRelacion(contenido, r.id, nuevo);
    aplicar(() => con);
    // En los motores SQL, muchos a muchos la cambia por dos: se queda en la primera.
    if (!con.relaciones.some((x) => x.id === r.id)) {
      seleccionar({ nodos: [], relacion: con.relaciones.at(-2)?.id ?? null });
    }
  };

  const accion = (dato: 'alBorrar' | 'alActualizar', etiqueta: string) => (
    <label className="campo">
      {etiqueta}
      <select
        value={r[dato]}
        onChange={(e) => {
          const valor = e.target.value as AccionFk;
          aplicar((c) => cambiarAcciones(c, r.id, { [dato]: valor }));
        }}
      >
        {ACCIONES_FK.map((a) => (
          <option key={a} value={a} disabled={a === 'SET NULL' && !puedeSerOpcional(contenido, r)}>
            {a}: {explicarAccion(motor, a)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Flotante
      x={x}
      y={y}
      debajoSinTapar={[cajaTabla(origen), cajaTabla(destino)]}
      className="tarjeta-relacion"
      etiqueta={Union}
    >
      <header>
        <h2>{esMongo ? Union : EN_SQL[tipo]}</h2>
        {!soloVer && (
          <button
            type="button"
            className="boton-icono boton-borrar"
            aria-label={`Borrar ${union}`}
            title={`Borrar ${union} (Supr). El campo se conserva en ${origen.nombre}.`}
            onClick={() => aplicar((c) => borrarRelacion(c, r.id))}
          >
            <Trash2 />
          </button>
        )}
        <button
          type="button"
          className="boton-icono"
          aria-label="Cerrar"
          title="Cerrar (Esc)"
          onClick={() => seleccionar(NADA)}
        >
          <X />
        </button>
      </header>

      <fieldset className="tarjeta-cuerpo" disabled={soloVer}>
        <fieldset className="tipos-relacion">
          <legend className="oculto">Tipo de {union}</legend>
          {TIPOS[motor].map((t) => (
            <button
              key={t}
              type="button"
              data-color={DISENO[motor][t].color}
              aria-pressed={t === tipo}
              disabled={t !== tipo && !puedeCambiarTipo(contenido, r, t)}
              onClick={() => elegirTipo(t)}
            >
              <Dibujo motor={motor} tipo={t} />
              {NOMBRE_TIPO[motor][t]}
            </button>
          ))}
        </fieldset>
        <p className="nota">
          {esMongo
            ? explicarReferencia(tipo, origen.nombre, destino.nombre)
            : explicar(contenido, r, origen.nombre, destino.nombre)}
        </p>

        <div className="relacion-campos" data-ancha={esMongo || undefined}>
          <div>
            {r.pares.map((p) => {
              const clave = destino.campos.find((x) => x.id === p.destino);
              return (
                <label key={p.destino}>
                  <span className="relacion-clave" data-clave="pk">
                    <KeyRound />
                    {esMongo ? 'Apunta a' : clave?.pk ? 'PK' : 'Única'}
                  </span>
                  <code title={destino.nombre}>{destino.nombre}</code>
                  <select
                    aria-label={`${esMongo ? 'Campo referenciado' : 'Clave'} en ${destino.nombre}`}
                    value={p.destino}
                    onChange={(e) =>
                      aplicar((c) => cambiarCampoDestino(c, r.id, p.destino, e.target.value))
                    }
                  >
                    {destino.campos
                      .filter((x) => x.tipo !== 'object' && !r.pares.some((q) => q.origen === x.id))
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {rutaCampo(destino.campos, x) || 'sin nombre'}
                          {x.pk && !esMongo && ' (PK)'}
                        </option>
                      ))}
                  </select>
                </label>
              );
            })}
            {r.pares.map((p) => (
              <label key={p.origen}>
                <span className="relacion-clave" data-clave="fk">
                  <Link2 />
                  {esMongo ? 'Se guarda en' : 'FK'}
                </span>
                <code title={origen.nombre}>{origen.nombre}</code>
                <select
                  aria-label={`${esMongo ? 'Referencia' : 'Clave foránea'} en ${origen.nombre}`}
                  value={p.origen}
                  onChange={(e) =>
                    aplicar((c) => cambiarCampoFk(c, r.id, p.origen, e.target.value || null))
                  }
                >
                  {origen.campos
                    .filter(
                      (x) =>
                        x.id === p.origen ||
                        (x.tipo !== 'object' &&
                          !(esMongo && x.pk) &&
                          !r.pares.some((q) => q.origen === x.id || q.destino === x.id)),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {rutaCampo(origen.campos, x) || 'sin nombre'}
                      </option>
                    ))}
                  <option value="">+ Crear un campo nuevo</option>
                </select>
              </label>
            ))}
          </div>
          {puedeInvertirse(contenido, r) && !soloVer && (
            <button
              type="button"
              className="boton-icono"
              aria-label={`Invertir la ${union}`}
              title={`Invertir: ${destino.nombre} guarda ${esMongo ? 'el _id' : 'la clave'} de ${origen.nombre}`}
              onClick={() => aplicar((c) => invertirRelacion(c, r.id))}
            >
              <ArrowUpDown />
            </button>
          )}
        </div>

        <Casilla
          etiqueta={`Obligatoria: ${origen.nombre} siempre necesita ${destino.nombre}`}
          valor={esObligatoria(contenido, r)}
          desactivada={!puedeSerOpcional(contenido, r)}
          cambio={(v) => (c) => marcarObligatoria(c, r.id, v)}
        />
        {!esMongo && (
          <details>
            <summary>
              Al borrar o cambiar <code>{destino.nombre}</code>
            </summary>
            {accion('alBorrar', `Al borrar en ${destino.nombre}`)}
            {accion('alActualizar', `Al cambiar la clave en ${destino.nombre}`)}
          </details>
        )}
        {esMongo && (
          <>
            <p className="nota">
              MongoDB no comprueba que el documento de {destino.nombre} exista: eso le toca a tu
              aplicación.
            </p>
            {embebibles.length > 0 && !soloVer && (
              <div className="embeber">
                <h3>¿Siempre se leen juntos?</h3>
                <p className="nota">
                  Embebe uno en el otro: los datos quedan en un solo documento, sin referencia.
                </p>
                {embebibles.map(([cual, en]) => (
                  <button
                    key={cual.id}
                    type="button"
                    className="boton"
                    title={`${cual.nombre} deja de ser una colección aparte`}
                    onClick={() => embeber(cual.id, en.id)}
                  >
                    <Braces />
                    Embeber {cual.nombre} en {en.nombre}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </fieldset>
    </Flotante>
  );
}
