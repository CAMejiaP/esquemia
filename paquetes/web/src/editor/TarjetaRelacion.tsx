import {
  type AccionFk,
  accionesDe,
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
  type Frase,
  invertirRelacion,
  type Motor,
  marcarObligatoria,
  nombreMotor,
  puedeAnidarse,
  puedeCambiarTipo,
  puedeInvertirse,
  puedeSerOpcional,
  type Relacion,
  rutaCampo,
  type TipoRelacion,
  tablasPuente,
  tipoRelacion,
  tr,
} from '@esquemia/nucleo';
import { Position } from '@xyflow/react';
import { ArrowUpDown, Braces, KeyRound, Link2, Trash2, X } from 'lucide-react';
import { trNodos } from '../idioma.tsx';
import { NADA, palabras, useEditor } from './contexto.ts';
import { Casilla } from './controles.tsx';
import { Flotante } from './Flotante.tsx';
import { flecha, pata, salida, trazo } from './trazo.ts';

const EXPLICACION: Record<AccionFk, Frase> = {
  RESTRICT: 'Impedirlo',
  CASCADE: 'Hacer lo mismo aquí',
  'SET NULL': 'Dejar el campo vacío',
  'SET DEFAULT': 'Poner su valor por defecto',
  'NO ACTION': 'Sin acción (en {motor}, igual que impedirlo)',
};

function explicarAccion(motor: Motor, accion: AccionFk) {
  if (accion === 'NO ACTION') {
    if (motor === 'sqlserver' || motor === 'oracle') return tr('Impedirlo');
    if (motor === 'postgresql' || motor === 'sqlite') {
      return tr('Impedirlo, pero se comprueba al final de la orden');
    }
  }
  return tr(EXPLICACION[accion], { motor: nombreMotor(motor) });
}

const EN_SQL: Record<TipoRelacion, Frase> = {
  'uno-uno': 'Uno a uno',
  'uno-muchos': 'Uno a muchos',
  'muchos-muchos': 'Muchos a muchos',
};

const EN_MONGO: Record<TipoRelacion, Frase> = {
  'uno-uno': 'Un _id único',
  'uno-muchos': 'Un _id',
  'muchos-muchos': 'Lista de _id',
};

/** Los tipos, en el orden en que se ofrecen: primero lo más común en cada motor. */
const TIPOS_SQL: TipoRelacion[] = ['uno-uno', 'uno-muchos', 'muchos-muchos'];
const TIPOS_MONGO: TipoRelacion[] = ['uno-muchos', 'uno-uno', 'muchos-muchos'];

const IZQUIERDA = { x: 1, y: 11, lado: Position.Right };
const DERECHA = { x: 55, y: 11, lado: Position.Left };

/** El mismo dibujo que tiene la relación en el lienzo. */
function Dibujo({ motor, tipo }: { motor: Motor; tipo: TipoRelacion }) {
  const doble = tipo === 'muchos-muchos';
  return (
    <svg className="dibujo-relacion" width="56" height="22" viewBox="0 0 56 22" aria-hidden="true">
      <path d={doble ? 'M1 9.5H55M1 12.5H55' : 'M1 11H55'} />
      {motor === 'mongodb' ? (
        <>
          <circle {...salida(IZQUIERDA)} />
          <path className="llena" d={flecha(DERECHA)} />
        </>
      ) : (
        <>
          <path d={pata(IZQUIERDA, doble ? 'muchos' : 'uno').rayas} />
          <path d={pata(DERECHA, tipo === 'uno-uno' ? 'uno' : 'muchos').rayas} />
        </>
      )}
    </svg>
  );
}

function explicar(c: ContenidoDiagrama, r: Relacion, origen: string, destino: string) {
  if (tablasPuente(c).has(r.origen)) {
    return tr('{origen} es la tabla intermedia: une muchos con muchos.', { origen });
  }
  return esUnica(c, r)
    ? tr('Cada registro de {destino} tiene como máximo uno en {origen}.', { destino, origen })
    : tr('Cada registro de {destino} puede tener muchos en {origen}.', { destino, origen });
}

const explicarReferencia = (tipo: TipoRelacion, origen: string, destino: string) =>
  ({
    'uno-muchos': tr('Cada documento de {origen} guarda el _id de uno de {destino}.', {
      origen,
      destino,
    }),
    'uno-uno': tr(
      'Cada documento de {origen} guarda el _id de uno de {destino}, y ninguno se repite.',
      { origen, destino },
    ),
    'muchos-muchos': tr('Cada documento de {origen} guarda varios _id de {destino}.', {
      origen,
      destino,
    }),
  })[tipo];

/** Edita una relación o una referencia junto a ella, en el lienzo. */
export function TarjetaRelacion({ relacion: r }: { relacion: Relacion }) {
  const { motor, contenido, soloVer, aplicar, seleccionar, embeber } = useEditor();
  const { union, Union } = palabras(motor);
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
        {accionesDe(motor)[dato].map((a) => (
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
        <h2>{esMongo ? Union : tr(EN_SQL[tipo])}</h2>
        {!soloVer && (
          <button
            type="button"
            className="boton-icono boton-borrar"
            aria-label={tr('Borrar {union}', { union })}
            title={tr('Borrar {union} (Supr). El campo se conserva en {nombre}.', {
              union,
              nombre: origen.nombre,
            })}
            onClick={() => aplicar((c) => borrarRelacion(c, r.id))}
          >
            <Trash2 />
          </button>
        )}
        <button
          type="button"
          className="boton-icono"
          aria-label={tr('Cerrar')}
          title={tr('Cerrar (Esc)')}
          onClick={() => seleccionar(NADA)}
        >
          <X />
        </button>
      </header>

      <fieldset className="tarjeta-cuerpo" disabled={soloVer}>
        <fieldset className="tipos-relacion">
          <legend className="oculto">{tr('Tipo de {union}', { union })}</legend>
          {(esMongo ? TIPOS_MONGO : TIPOS_SQL).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tipo}
              disabled={t !== tipo && !puedeCambiarTipo(contenido, r, t)}
              onClick={() => elegirTipo(t)}
            >
              <Dibujo motor={motor} tipo={t} />
              {tr((esMongo ? EN_MONGO : EN_SQL)[t])}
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
                    {esMongo ? tr('Apunta a') : clave?.pk ? 'PK' : tr('Única')}
                  </span>
                  <code title={destino.nombre}>{destino.nombre}</code>
                  <select
                    aria-label={tr('{resto} en {nombre}', {
                      resto: esMongo ? tr('Campo referenciado') : tr('Clave'),
                      nombre: destino.nombre,
                    })}
                    value={p.destino}
                    onChange={(e) =>
                      aplicar((c) => cambiarCampoDestino(c, r.id, p.destino, e.target.value))
                    }
                  >
                    {destino.campos
                      .filter((x) => x.tipo !== 'object' && !r.pares.some((q) => q.origen === x.id))
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {rutaCampo(destino.campos, x) || tr('sin nombre')}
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
                  {esMongo ? tr('Se guarda en') : 'FK'}
                </span>
                <code title={origen.nombre}>{origen.nombre}</code>
                <select
                  aria-label={tr('{resto} en {nombre}', {
                    resto: esMongo ? tr('Referencia') : tr('Clave foránea'),
                    nombre: origen.nombre,
                  })}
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
                        {rutaCampo(origen.campos, x) || tr('sin nombre')}
                      </option>
                    ))}
                  <option value="">{tr('+ Crear un campo nuevo')}</option>
                </select>
              </label>
            ))}
          </div>
          {puedeInvertirse(contenido, r) && !soloVer && (
            <button
              type="button"
              className="boton-icono"
              aria-label={tr('Invertir la {union}', { union })}
              title={tr('Invertir: {nombre} guarda {resto} de {origenNombre}', {
                nombre: destino.nombre,
                resto: esMongo ? tr('el _id') : tr('la clave'),
                origenNombre: origen.nombre,
              })}
              onClick={() => aplicar((c) => invertirRelacion(c, r.id))}
            >
              <ArrowUpDown />
            </button>
          )}
        </div>

        <Casilla
          etiqueta={tr('Obligatoria: {nombre} siempre necesita {destinoNombre}', {
            nombre: origen.nombre,
            destinoNombre: destino.nombre,
          })}
          valor={esObligatoria(contenido, r)}
          desactivada={!puedeSerOpcional(contenido, r)}
          cambio={(v) => (c) => marcarObligatoria(c, r.id, v)}
        />
        {!esMongo && (
          <details>
            <summary>
              {trNodos('Al borrar o cambiar {codigo}', { codigo: <code>{destino.nombre}</code> })}
            </summary>
            {accion('alBorrar', tr('Al borrar en {nombre}', { nombre: destino.nombre }))}
            {accionesDe(motor).alActualizar.length > 1 &&
              accion(
                'alActualizar',
                tr('Al cambiar la clave en {nombre}', { nombre: destino.nombre }),
              )}
          </details>
        )}
        {esMongo && (
          <>
            <p className="nota">
              {tr(
                'MongoDB no comprueba que el documento de {nombre} exista: eso le toca a tu aplicación.',
                { nombre: destino.nombre },
              )}
            </p>
            {embebibles.length > 0 && !soloVer && (
              <div className="embeber">
                <h3>{tr('¿Siempre se leen juntos?')}</h3>
                <p className="nota">
                  {tr(
                    'Embebe uno en el otro: los datos quedan en un solo documento, sin referencia.',
                  )}
                </p>
                {embebibles.map(([cual, en]) => (
                  <button
                    key={cual.id}
                    type="button"
                    className="boton"
                    title={tr('{nombre} deja de ser una colección aparte', { nombre: cual.nombre })}
                    onClick={() => embeber(cual.id, en.id)}
                  >
                    <Braces />
                    {tr('Embeber {nombre} en {enNombre}', {
                      nombre: cual.nombre,
                      enNombre: en.nombre,
                    })}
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
