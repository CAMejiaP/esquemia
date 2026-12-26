import {
  type Armado,
  admiteResumen,
  aliasLibre,
  armadoInicial,
  buscarTabla,
  cambiarObjeto,
  crearId,
  type Objeto,
  puedeFaltarPareja,
  RESUMENES,
  type Resumen,
  rutaCampo,
  tablasDeVista,
  tr,
  unionesDe,
  unionesPosibles,
} from '@esquemia/nucleo';
import { Plus, X } from 'lucide-react';
import { palabras, useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';

export const textoResumen = (r: Resumen) =>
  ({
    contar: tr('Contar'),
    sumar: tr('Sumar'),
    promedio: tr('Promedio'),
    minimo: tr('Mínimo'),
    maximo: tr('Máximo'),
  })[r];

interface Props {
  vista: Objeto;
  armado: Armado;
}

const useArmado = (vista: Objeto) => {
  const { aplicar } = useEditor();
  return (cambio: (a: Armado) => Armado) =>
    aplicar((c) =>
      cambiarObjeto(c, vista.id, (o) => (o.armado ? { ...o, armado: cambio(o.armado) } : o)),
    );
};

const nombre = (t: { nombre: string }) => t.nombre || tr('Sin nombre');

/** De qué tablas lee una vista que se arma con el ratón. */
export function TablasArmadas({ vista, armado }: Props) {
  const { motor, contenido, soloVer } = useEditor();
  const cambiar = useArmado(vista);
  const palabra = palabras(motor);
  const base = buscarTabla(contenido, armado.tabla);
  const uniones = unionesDe(contenido, armado);
  const posibles = unionesPosibles(contenido, armado);
  return (
    <>
      <label className="campo">
        <strong>{tr('Lee de la {una}', { una: palabra.una })}</strong>
        <select
          value={base?.id ?? ''}
          disabled={soloVer}
          onChange={(e) => {
            const { value } = e.target;
            // Con otra tabla, ni los campos ni las uniones de antes sirven.
            cambiar(() => armadoInicial(contenido, value));
          }}
        >
          {!base && <option value="">{tr('Elige una')}</option>}
          {contenido.tablas.map((t) => (
            <option key={t.id} value={t.id}>
              {nombre(t)}
            </option>
          ))}
        </select>
      </label>

      {uniones.length > 0 && (
        <ul className="armar-uniones">
          {uniones.map(({ relacion, tabla, todas }) => (
            <li key={relacion.id}>
              <span>
                {tr('Junto con')} <code>{nombre(tabla)}</code>
              </span>
              <label className="opcion">
                <input
                  type="checkbox"
                  checked={todas}
                  disabled={soloVer}
                  onChange={(e) => {
                    const { checked } = e.target;
                    cambiar((a) => ({
                      ...a,
                      uniones: a.uniones.map((u) =>
                        u.id === relacion.id ? { ...u, todas: checked } : u,
                      ),
                    }));
                  }}
                />
                {tr('Incluir también lo que no tiene {nombre}', { nombre: nombre(tabla) })}
              </label>
              {!soloVer && (
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Quitar {nombre}', { nombre: nombre(tabla) })}
                  onClick={() =>
                    cambiar((a) => {
                      // Las que se sumaban a través de esta también se van.
                      const sin = { ...a, uniones: a.uniones.filter((u) => u.id !== relacion.id) };
                      const quedan = new Set(unionesDe(contenido, sin).map((u) => u.relacion.id));
                      const campos = new Set(
                        tablasDeVista(contenido, sin).flatMap((t) => t.campos.map((x) => x.id)),
                      );
                      return {
                        ...sin,
                        uniones: sin.uniones.filter((u) => quedan.has(u.id)),
                        campos: sin.campos.filter((x) => campos.has(x.campo)),
                      };
                    })
                  }
                >
                  <X />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!soloVer && posibles.length > 0 && (
        <label className="campo">
          <span className="oculto">{tr('Juntar con otra {una}', { una: palabra.una })}</span>
          <select
            value=""
            onChange={(e) => {
              const elegida = posibles.find((p) => p.relacion.id === e.target.value);
              if (!elegida) return;
              const { relacion, tabla } = elegida;
              const todas = puedeFaltarPareja(contenido, relacion, tabla.id);
              cambiar((a) => ({ ...a, uniones: [...a.uniones, { id: relacion.id, todas }] }));
            }}
          >
            <option value="">{tr('Juntar con otra {una}…', { una: palabra.una })}</option>
            {posibles.map(({ relacion, tabla }) => (
              <option key={relacion.id} value={relacion.id}>
                {nombre(tabla)}
                {relacion.pares[0] &&
                  ` (${rutaDe(contenido.tablas, relacion.origen, relacion.pares[0].origen)})`}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

/** Qué campos muestra: la consulta se escribe sola. */
export function CamposArmados({ vista, armado }: Props) {
  const { motor, contenido, soloVer } = useEditor();
  const cambiar = useArmado(vista);
  const tablas = tablasDeVista(contenido, armado);
  const base = buscarTabla(contenido, armado.tabla);
  return (
    <div className="armar">
      {tablas.map((t) => (
        <fieldset key={t.id} className="armar-campos">
          <legend>
            <code>{nombre(t)}</code>
          </legend>
          {t.campos
            // De un documento embebido se toma el documento entero.
            .filter((x) => !x.mongo?.padre)
            .flatMap((x) => {
              const suyas = armado.campos.filter((y) => y.campo === x.id);
              const etiqueta = x.nombre || tr('sin nombre');
              if (!suyas.length) {
                return [
                  <div key={x.id}>
                    <label className="opcion">
                      <input
                        type="checkbox"
                        checked={false}
                        disabled={soloVer}
                        onChange={() =>
                          cambiar((a) => ({
                            ...a,
                            campos: [
                              ...a.campos,
                              {
                                id: crearId(),
                                campo: x.id,
                                alias: aliasLibre(contenido, a, t, x.nombre),
                                resumen: null,
                              },
                            ],
                          }))
                        }
                      />
                      <code>{etiqueta}</code>
                    </label>
                  </div>,
                ];
              }
              return suyas.map((y) => (
                <div key={y.id}>
                  <label className="opcion">
                    <input
                      type="checkbox"
                      checked
                      disabled={soloVer}
                      onChange={() =>
                        cambiar((a) => ({ ...a, campos: a.campos.filter((z) => z.id !== y.id) }))
                      }
                    />
                    <code>{etiqueta}</code>
                  </label>
                  <select
                    aria-label={tr('Qué muestra de {nombre}', { nombre: etiqueta })}
                    value={y.resumen ?? ''}
                    disabled={soloVer}
                    onChange={(e) => {
                      const resumen = (e.target.value || null) as Resumen | null;
                      cambiar((a) => ({
                        ...a,
                        campos: a.campos.map((z) =>
                          z.id === y.id
                            ? {
                                ...z,
                                resumen,
                                alias: aliasLibre(contenido, a, t, x.nombre, resumen, z.id),
                              }
                            : z,
                        ),
                      }));
                    }}
                  >
                    <option value="">{tr('Tal cual')}</option>
                    {RESUMENES.map((r) => (
                      <option key={r} value={r} disabled={!admiteResumen(motor, x, r)}>
                        {textoResumen(r)}
                      </option>
                    ))}
                  </select>
                  <Texto
                    etiqueta={tr('Nombre de {nombre} en la vista', { nombre: etiqueta })}
                    compacto
                    valor={y.alias}
                    marcador={x.nombre}
                    clave={`${y.id}:alias`}
                    cambio={(alias) => (c) =>
                      cambiarObjeto(c, vista.id, (o) =>
                        o.armado
                          ? {
                              ...o,
                              armado: {
                                ...o.armado,
                                campos: o.armado.campos.map((z) =>
                                  z.id === y.id ? { ...z, alias } : z,
                                ),
                              },
                            }
                          : o,
                      )
                    }
                  />
                  {!soloVer && (
                    <button
                      type="button"
                      className="boton-icono"
                      aria-label={tr('Agregar {nombre} otra vez', { nombre: etiqueta })}
                      title={tr('Agregarlo otra vez, para contarlo y sumarlo a la vez')}
                      onClick={() =>
                        cambiar((a) => ({
                          ...a,
                          campos: [
                            ...a.campos,
                            {
                              id: crearId(),
                              campo: x.id,
                              alias: aliasLibre(contenido, a, t, x.nombre, 'contar'),
                              resumen: 'contar',
                            },
                          ],
                        }))
                      }
                    >
                      <Plus />
                    </button>
                  )}
                </div>
              ));
            })}
        </fieldset>
      ))}

      {motor !== 'mongodb' && base && (
        <Texto
          etiqueta={tr('Solo las filas donde…')}
          valor={armado.donde}
          maximo={2000}
          marcador={tr('Opcional, en SQL: {ejemplo}', { ejemplo: `${nombre(base)}.id > 10` })}
          clave={`${vista.id}:donde`}
          cambio={(donde) => (c) =>
            cambiarObjeto(c, vista.id, (o) =>
              o.armado ? { ...o, armado: { ...o.armado, donde } } : o,
            )
          }
        />
      )}
    </div>
  );
}

function rutaDe(
  tablas: { id: string; campos: Parameters<typeof rutaCampo>[0] }[],
  tabla: string,
  campo: string,
) {
  const campos = tablas.find((t) => t.id === tabla)?.campos ?? [];
  const suyo = campos.find((x) => x.id === campo);
  return suyo ? rutaCampo(campos, suyo) : '';
}
