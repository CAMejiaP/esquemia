import {
  agregarCampo,
  agregarFechas,
  agregarIndice,
  borrarCampo,
  type Campo,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  campoPostgres,
  clavesForaneas,
  crearId,
  type Indice,
  indicePostgres,
  type MetodoIndice,
  moverCampo,
  type Tabla,
  TIPOS_MYSQL,
  TIPOS_POSTGRES,
  tipoMysql,
  tipoPostgres,
} from '@esquemia/nucleo';
import { ArrowDown, ArrowUp, CalendarClock, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { Identidad } from './Identidad.tsx';
import { RelacionesDe } from './RelacionesDe.tsx';

const TIPOS = { mysql: TIPOS_MYSQL, postgresql: TIPOS_POSTGRES };
const AHORA = 'CURRENT_TIMESTAMP';

/** Valores por defecto que se calculan al guardar cada fila. */
const CALCULADOS: Record<string, string[]> = {
  DATETIME: [AHORA, `${AHORA} ON UPDATE ${AHORA}`],
  TIMESTAMP: [AHORA, `${AHORA} ON UPDATE ${AHORA}`],
  timestamptz: ['now()'],
  timestamp: ['now()'],
  date: ['CURRENT_DATE'],
  time: ['LOCALTIME'],
  uuid: ['gen_random_uuid()'],
};

export function PanelTabla({ tabla: t }: { tabla: Tabla }) {
  const { contenido, aplicar, seleccion, seleccionar } = useEditor();
  const abierto = seleccion.campo;
  const claves = t.campos.filter((c) => c.pk).length;
  const foraneas = clavesForaneas(contenido);
  const nombres = t.campos.map((c) => c.nombre);
  /** El campo recién agregado, que recibe el foco. */
  const [agregado, setAgregado] = useState('');
  const agregar = () => {
    const id = crearId();
    setAgregado(id);
    aplicar((c) => agregarCampo(c, t.id, { id }));
  };

  return (
    <>
      <Identidad tabla={t} alEntrar={agregar} />

      <section>
        <h2 className="oculto">Campos</h2>
        <div className="campos-columnas" aria-hidden="true">
          <span>Campo</span>
          <span>Tipo</span>
          <span title="Clave primaria: identifica cada fila">PK</span>
          <span title="Acepta NULL: puede quedar vacío">NULL</span>
        </div>
        <ul className="campos">
          {t.campos.map((campo, i) => (
            <EditorCampo
              key={campo.id}
              tablaId={t.id}
              campo={campo}
              unicaClave={campo.pk && claves === 1}
              sigueA={foraneas.get(campo.id)}
              primero={i === 0}
              ultimo={i === t.campos.length - 1}
              nuevo={campo.id === agregado}
              agregar={agregar}
              abierto={abierto === campo.id}
              alternar={() =>
                seleccionar((s) => ({ ...s, campo: s.campo === campo.id ? null : campo.id }))
              }
            />
          ))}
        </ul>
        <div className="acciones">
          <button
            type="button"
            className="boton"
            title="O pulsa Enter en el nombre de un campo"
            onClick={agregar}
          >
            <Plus />
            Agregar campo
          </button>
          {!(nombres.includes('fecha_creacion') && nombres.includes('fecha_modificacion')) && (
            <button
              type="button"
              className="boton"
              title="Agrega fecha_creacion y fecha_modificacion, que se llenan solas"
              onClick={() => aplicar((c) => agregarFechas(c, t.id))}
            >
              <CalendarClock />
              Agregar fechas
            </button>
          )}
        </div>
      </section>

      <RelacionesDe tabla={t} />

      <details>
        <summary>Índices ({t.indices.length})</summary>
        <Indices tabla={t} />
      </details>
      <details>
        <summary>Restricciones CHECK ({t.restricciones.length})</summary>
        <Restricciones tabla={t} />
      </details>
      <details>
        <summary>Comentario{t.comentario && ' (1)'}</summary>
        <Texto
          etiqueta="Comentario de la tabla"
          compacto
          valor={t.comentario}
          clave={`${t.id}:comentario`}
          varias
          maximo={2000}
          cambio={(comentario) => (c) => cambiarTabla(c, t.id, { comentario })}
        />
      </details>
    </>
  );
}

interface PropsCampo {
  tablaId: string;
  campo: Campo;
  /** Es toda la clave primaria, así que ya es único. */
  unicaClave: boolean;
  /** Campo al que apunta, si es clave foránea. */
  sigueA: string | undefined;
  primero: boolean;
  ultimo: boolean;
  nuevo: boolean;
  agregar: () => void;
  abierto: boolean;
  alternar: () => void;
}

function EditorCampo(props: PropsCampo) {
  const { tablaId, campo, sigueA, abierto } = props;
  const { motor, aplicar, soloVer } = useEditor();
  const enPostgres = motor === 'postgresql';
  const tipos = enPostgres ? TIPOS.postgresql : TIPOS.mysql;
  const mysql = enPostgres ? undefined : tipoMysql(campo.tipo);
  const postgres = enPostgres ? tipoPostgres(campo.tipo) : undefined;
  const tipo = postgres ?? mysql;
  const propias = campoPostgres(campo);
  const nombre = campo.nombre || 'campo sin nombre';
  const cambiar = (datos: Partial<Campo>) => (c: Parameters<typeof cambiarCampo>[0]) =>
    cambiarCampo(c, tablaId, campo.id, datos);
  const calculados = !propias.lista && CALCULADOS[campo.tipo];

  return (
    <li>
      <div className="campo-fila">
        <Texto
          etiqueta="Nombre del campo"
          compacto
          valor={campo.nombre}
          clave={`${campo.id}:nombre`}
          enfocar={props.nuevo}
          alEntrar={props.agregar}
          cambio={(v) => cambiar({ nombre: v })}
        />
        <select
          aria-label={`Tipo de ${nombre}`}
          value={campo.tipo}
          disabled={soloVer || sigueA !== undefined}
          title={sigueA && `Sigue a ${sigueA}`}
          onChange={(e) => aplicar(cambiar({ tipo: e.target.value }))}
        >
          {[...new Set(tipos.map((x) => x.grupo))].map((grupo) => (
            <optgroup key={grupo} label={grupo}>
              {tipos
                .filter((x) => x.grupo === grupo)
                .map((x) => (
                  <option key={x.nombre}>{x.nombre}</option>
                ))}
            </optgroup>
          ))}
        </select>
        <input
          type="checkbox"
          aria-label={`${nombre}: clave primaria`}
          title="Clave primaria"
          checked={campo.pk}
          disabled={soloVer}
          onChange={(e) => aplicar(cambiar({ pk: e.target.checked }))}
        />
        <input
          type="checkbox"
          aria-label={`${nombre}: acepta NULL`}
          title="Acepta NULL"
          checked={campo.nulo}
          disabled={soloVer || campo.pk || campo.autoincremento}
          onChange={(e) => aplicar(cambiar({ nulo: e.target.checked }))}
        />
        <button
          type="button"
          className="boton-icono"
          aria-expanded={abierto}
          aria-label={`Atributos de ${nombre}`}
          title="Más atributos"
          onClick={props.alternar}
        >
          <ChevronDown />
        </button>
      </div>
      {abierto && (
        <div className="campo-detalle">
          {sigueA && <p className="nota">Clave foránea: su tipo sigue a {sigueA}.</p>}
          {!sigueA && (tipo?.parametros === 'longitud' || tipo?.parametros === 'precision') && (
            <Texto
              etiqueta={
                tipo.parametros === 'precision'
                  ? 'Precisión y decimales'
                  : tipo.grupo === 'Fecha y hora'
                    ? 'Decimales de segundo (0 a 6)'
                    : 'Longitud'
              }
              valor={campo.parametros}
              clave={`${campo.id}:parametros`}
              maximo={10}
              cambio={(v) =>
                cambiar({
                  parametros: v.replace(tipo.parametros === 'precision' ? /[^\d,]/g : /\D/g, ''),
                })
              }
            />
          )}
          {!sigueA && tipo?.parametros === 'valores' && (
            <Texto
              etiqueta="Valores permitidos, uno por línea"
              valor={campo.valores.join('\n')}
              clave={`${campo.id}:valores`}
              varias
              maximo={20000}
              cambio={(v) => cambiar({ valores: v.split('\n').map((x) => x.slice(0, 255)) })}
              alSalir={() => {
                const limpios = [...new Set(campo.valores.map((x) => x.trim()).filter(Boolean))];
                if (limpios.join('\n') !== campo.valores.join('\n')) {
                  aplicar(cambiar({ valores: limpios }));
                }
              }}
            />
          )}
          <div className="casillas">
            <Casilla
              etiqueta="Único"
              valor={campo.unico || props.unicaClave}
              desactivada={props.unicaClave}
              cambio={(unico) => cambiar({ unico })}
            />
            {mysql?.sinSigno && (
              <Casilla
                etiqueta="UNSIGNED"
                valor={campo.sinSigno}
                desactivada={sigueA !== undefined}
                cambio={(sinSigno) => cambiar({ sinSigno })}
              />
            )}
            {tipo?.entero && !propias.lista && (
              <Casilla
                etiqueta="Autoincremento"
                valor={campo.autoincremento}
                desactivada={sigueA !== undefined}
                cambio={(autoincremento) => cambiar({ autoincremento })}
              />
            )}
            {postgres && !campo.autoincremento && (
              <Casilla
                etiqueta={`Lista (${campo.tipo}[])`}
                valor={propias.lista}
                desactivada={sigueA !== undefined}
                cambio={(lista) => cambiar({ postgres: { ...propias, lista } })}
              />
            )}
            {postgres?.fecha && !propias.lista && (
              <Casilla
                etiqueta="Se actualiza sola"
                valor={propias.actualizar}
                cambio={(actualizar) => cambiar({ postgres: { ...propias, actualizar } })}
              />
            )}
          </div>
          {!campo.autoincremento && (
            <Texto
              etiqueta="Valor por defecto"
              valor={campo.porDefecto ?? ''}
              clave={`${campo.id}:defecto`}
              marcador={propias.lista ? 'Sin valor. Por ejemplo {} o {uno,dos}' : 'Sin valor'}
              maximo={2000}
              {...(calculados && { lista: calculados })}
              cambio={(v) => cambiar({ porDefecto: v || null })}
            />
          )}
          <Texto
            etiqueta="Comentario"
            valor={campo.comentario}
            clave={`${campo.id}:comentario`}
            maximo={2000}
            cambio={(comentario) => cambiar({ comentario })}
          />
          <div className="acciones">
            <button
              type="button"
              className="boton boton-suave"
              disabled={props.primero}
              onClick={() => aplicar((c) => moverCampo(c, tablaId, campo.id, -1))}
            >
              <ArrowUp />
              Subir
            </button>
            <button
              type="button"
              className="boton boton-suave"
              disabled={props.ultimo}
              onClick={() => aplicar((c) => moverCampo(c, tablaId, campo.id, 1))}
            >
              <ArrowDown />
              Bajar
            </button>
            <button
              type="button"
              className="boton boton-suave boton-borrar"
              onClick={() => aplicar((c) => borrarCampo(c, tablaId, campo.id))}
            >
              <Trash2 />
              Borrar campo
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function Indices({ tabla: t }: { tabla: Tabla }) {
  const { motor, aplicar } = useEditor();
  return (
    <>
      <p className="nota">
        Aceleran las búsquedas por esos campos. El orden en que los marcas cuenta.
      </p>
      {t.indices.map((indice) => (
        <fieldset key={indice.id} className="ficha">
          <legend className="oculto">Índice {indice.nombre}</legend>
          <Texto
            etiqueta="Nombre del índice"
            valor={indice.nombre}
            clave={`${indice.id}:nombre`}
            cambio={(nombre) => (c) => cambiarIndice(c, t.id, indice.id, { nombre })}
          />
          <div className="casillas">
            {t.campos.map((campo) => {
              const orden = indice.campos.indexOf(campo.id) + 1;
              return (
                <Casilla
                  key={campo.id}
                  etiqueta={orden ? `${campo.nombre} (${orden}.º)` : campo.nombre}
                  valor={orden > 0}
                  cambio={(v) => (c) =>
                    cambiarIndice(c, t.id, indice.id, {
                      campos: v
                        ? [...indice.campos, campo.id]
                        : indice.campos.filter((x) => x !== campo.id),
                    })
                  }
                />
              );
            })}
          </div>
          {indicePostgres(indice).metodo === 'btree' && (
            <Casilla
              etiqueta="Único: no se repite la combinación"
              valor={indice.unico}
              cambio={(unico) => (c) => cambiarIndice(c, t.id, indice.id, { unico })}
            />
          )}
          {motor === 'postgresql' && <IndicePostgres tablaId={t.id} indice={indice} />}
          <button
            type="button"
            className="enlace"
            onClick={() =>
              aplicar((c) =>
                cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== indice.id) }),
              )
            }
          >
            Borrar índice
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="boton"
        onClick={() => aplicar((c) => agregarIndice(c, t.id))}
      >
        <Plus />
        Agregar índice
      </button>
    </>
  );
}

const METODOS: Record<MetodoIndice, string> = {
  btree: 'B-tree: iguales y en orden',
  gin: 'GIN: dentro de listas y jsonb',
  gist: 'GiST: rangos y puntos',
};

function IndicePostgres({ tablaId, indice }: { tablaId: string; indice: Indice }) {
  const { aplicar, soloVer } = useEditor();
  const opciones = indicePostgres(indice);
  const cambiar = (datos: Partial<typeof opciones>) => (c: Parameters<typeof cambiarIndice>[0]) =>
    cambiarIndice(c, tablaId, indice.id, { postgres: { ...opciones, ...datos } });
  return (
    <>
      <label className="campo">
        <strong>Clase</strong>
        <select
          value={opciones.metodo}
          disabled={soloVer}
          onChange={(e) => aplicar(cambiar({ metodo: e.target.value as MetodoIndice }))}
        >
          {Object.entries(METODOS).map(([metodo, texto]) => (
            <option key={metodo} value={metodo}>
              {texto}
            </option>
          ))}
        </select>
      </label>
      <Texto
        etiqueta="Solo las filas que cumplan (opcional)"
        valor={opciones.donde}
        clave={`${indice.id}:donde`}
        marcador="estado = 'pendiente'"
        maximo={2000}
        cambio={(donde) => cambiar({ donde })}
      />
    </>
  );
}

function Restricciones({ tabla: t }: { tabla: Tabla }) {
  const { aplicar } = useEditor();
  return (
    <>
      <p className="nota">Condiciones que cada fila debe cumplir, por ejemplo precio &gt; 0.</p>
      {t.restricciones.map((r) => (
        <fieldset key={r.id} className="ficha">
          <legend className="oculto">Restricción {r.nombre}</legend>
          {(['nombre', 'expresion'] as const).map((dato) => (
            <Texto
              key={dato}
              etiqueta={dato === 'nombre' ? 'Nombre (opcional)' : 'Condición'}
              valor={r[dato]}
              clave={`${r.id}:${dato}`}
              maximo={dato === 'nombre' ? 200 : 2000}
              cambio={(v) => (c) =>
                cambiarTabla(c, t.id, {
                  restricciones: t.restricciones.map((x) =>
                    x.id === r.id ? { ...x, [dato]: v } : x,
                  ),
                })
              }
            />
          ))}
          <button
            type="button"
            className="enlace"
            onClick={() =>
              aplicar((c) =>
                cambiarTabla(c, t.id, {
                  restricciones: t.restricciones.filter((x) => x.id !== r.id),
                }),
              )
            }
          >
            Borrar restricción
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="boton"
        onClick={() =>
          aplicar((c) =>
            cambiarTabla(c, t.id, {
              restricciones: [...t.restricciones, { id: crearId(), nombre: '', expresion: '' }],
            }),
          )
        }
      >
        <Plus />
        Agregar restricción
      </button>
    </>
  );
}
