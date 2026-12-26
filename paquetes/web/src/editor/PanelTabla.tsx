import {
  agregarCampo,
  agregarFechas,
  agregarIndice,
  borrarCampo,
  buscarTabla,
  type Campo,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  campoPostgres,
  clavesForaneas,
  crearId,
  esHeredado,
  type Frase,
  type Indice,
  idiomaActual,
  indicePostgres,
  type MetodoIndice,
  type Motor,
  madresDe,
  moverCampo,
  nombreDeTipo,
  type Tabla,
  terminarNombre,
  tieneFechas,
  tiposDe,
  tr,
} from '@esquemia/nucleo';
import { ArrowDown, ArrowUp, CalendarClock, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { HeredaDe } from './Herencia.tsx';
import { Identidad } from './Identidad.tsx';
import { RelacionesDe } from './RelacionesDe.tsx';
import { SelectorTipo } from './SelectorTipo.tsx';
import { UsadaEn } from './UsadaEn.tsx';

const AHORA = 'CURRENT_TIMESTAMP';

/** Valores por defecto que se calculan al guardar cada fila. */
const CALCULADOS: Partial<Record<Motor, Record<string, string[]>>> = {
  mysql: {
    DATETIME: [AHORA, `${AHORA} ON UPDATE ${AHORA}`],
    TIMESTAMP: [AHORA, `${AHORA} ON UPDATE ${AHORA}`],
    UUID: ['UUID()'],
  },
  postgresql: {
    timestamptz: ['now()'],
    timestamp: ['now()'],
    date: ['CURRENT_DATE'],
    time: ['LOCALTIME'],
    uuid: ['gen_random_uuid()'],
  },
  sqlserver: {
    datetime2: [AHORA],
    datetime: [AHORA],
    datetimeoffset: ['SYSDATETIMEOFFSET()'],
    date: ['GETDATE()'],
    time: ['GETDATE()'],
    uniqueidentifier: ['NEWID()'],
  },
  oracle: {
    DATE: ['SYSDATE'],
    TIMESTAMP: ['SYSTIMESTAMP'],
    'TIMESTAMP WITH TIME ZONE': ['SYSTIMESTAMP'],
    'TIMESTAMP WITH LOCAL TIME ZONE': ['SYSTIMESTAMP'],
    RAW: ['SYS_GUID()'],
  },
  sqlite: { DATETIME: [AHORA], DATE: ['CURRENT_DATE'], TIME: ['CURRENT_TIME'] },
};

export function PanelTabla({ tabla: t }: { tabla: Tabla }) {
  const { motor, contenido, aplicar, seleccion, seleccionar } = useEditor();
  const abierto = seleccion.campo;
  const claves = t.campos.filter((c) => c.pk).length;
  const foraneas = clavesForaneas(contenido);
  /** El campo recién agregado, que recibe el foco. */
  const [agregado, setAgregado] = useState('');
  const agregar = () => {
    const id = crearId();
    setAgregado(id);
    aplicar((c) => agregarCampo(c, t.id, { id }));
  };

  const heredados = t.campos.filter(esHeredado);
  const propios = t.campos.filter((c) => !esHeredado(c));
  const madres = madresDe(t).flatMap((id) => buscarTabla(contenido, id)?.nombre ?? []);

  return (
    <>
      <Identidad tabla={t} alEntrar={agregar} />

      {motor === 'postgresql' && <HeredaDe tabla={t} />}
      {heredados.length > 0 && (
        <section>
          <h4>
            {tr('Campos que recibe de {tablas}', {
              tablas: new Intl.ListFormat(idiomaActual()).format(madres),
            })}
          </h4>
          <ul className="campos">
            {heredados.map((campo) => (
              <CampoHeredado
                key={campo.id}
                tablaId={t.id}
                campo={campo}
                unicaClave={campo.pk && claves === 1}
              />
            ))}
          </ul>
          <p className="nota">
            {tr(
              'Se cambian en la tabla de la que vienen. PostgreSQL no hereda las claves: Esquemia repite aquí la clave primaria.',
            )}
          </p>
        </section>
      )}

      <section>
        <h2 className={heredados.length ? 'titulo-campos' : 'oculto'}>
          {heredados.length ? tr('Campos propios') : tr('Campos')}
        </h2>
        <div className="campos-columnas" aria-hidden="true">
          <span>{tr('Campo')}</span>
          <span>{tr('Tipo')}</span>
          <span title={tr('Clave primaria: identifica cada fila')}>PK</span>
          <span title={tr('Acepta NULL: puede quedar vacío')}>NULL</span>
        </div>
        <ul className="campos">
          {propios.map((campo, i) => (
            <EditorCampo
              key={campo.id}
              tablaId={t.id}
              campo={campo}
              unicaClave={campo.pk && claves === 1}
              sigueA={foraneas.get(campo.id)}
              primero={i === 0}
              ultimo={i === propios.length - 1}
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
            title={tr('O pulsa Enter en el nombre de un campo')}
            onClick={agregar}
          >
            <Plus />
            {tr('Agregar campo')}
          </button>
          {!tieneFechas(t) && (
            <button
              type="button"
              className="boton"
              title={tr('Agrega fecha_creacion y fecha_modificacion, que se llenan solas')}
              onClick={() => aplicar((c) => agregarFechas(c, t.id))}
            >
              <CalendarClock />
              {tr('Agregar fechas')}
            </button>
          )}
        </div>
      </section>

      <RelacionesDe tabla={t} />
      <UsadaEn tabla={t} />

      <details>
        <summary>{tr('Índices ({n})', { n: t.indices.length })}</summary>
        <Indices tabla={t} />
      </details>
      <details>
        <summary>{tr('Restricciones CHECK ({n})', { n: t.restricciones.length })}</summary>
        <Restricciones tabla={t} />
      </details>
      <details>
        <summary>{tr('Comentario{resto}', { resto: t.comentario && ' (1)' })}</summary>
        <Texto
          etiqueta={tr('Comentario de la tabla')}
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

/** Es de la tabla madre. Aquí solo se decide lo que PostgreSQL no hereda. */
function CampoHeredado(props: { tablaId: string; campo: Campo; unicaClave: boolean }) {
  const { tablaId, campo, unicaClave } = props;
  const { contenido, soloVer, aplicar } = useEditor();
  const [abierto, setAbierto] = useState(false);
  const nombre = campo.nombre || tr('campo sin nombre');
  const cambiar = (datos: Partial<Campo>) => (c: Parameters<typeof cambiarCampo>[0]) =>
    cambiarCampo(c, tablaId, campo.id, datos);
  const tipo = nombreDeTipo(contenido, campo) ?? campo.tipo;
  const entero = tiposDe('postgresql').find((x) => x.nombre === campo.tipo)?.entero;
  return (
    <li>
      <div className="campo-fila" data-heredado>
        <input type="text" aria-label={tr('Nombre del campo')} value={campo.nombre} disabled />
        <input
          type="text"
          aria-label={tr('Tipo de {nombre}', { nombre })}
          title={tipo}
          value={tipo}
          disabled
        />
        <input
          type="checkbox"
          aria-label={tr('{nombre}: clave primaria', { nombre })}
          title={tr('Clave primaria')}
          checked={campo.pk}
          disabled={soloVer}
          onChange={(e) => aplicar(cambiar({ pk: e.target.checked }))}
        />
        <input
          type="checkbox"
          aria-label={tr('{nombre}: acepta NULL', { nombre })}
          title={tr('Acepta NULL')}
          checked={campo.nulo}
          disabled
        />
        <button
          type="button"
          className="boton-icono"
          aria-expanded={abierto}
          aria-label={tr('Atributos de {nombre}', { nombre })}
          title={tr('Más atributos')}
          onClick={() => setAbierto(!abierto)}
        >
          <ChevronDown />
        </button>
      </div>
      {abierto && (
        <div className="campo-detalle">
          <div className="casillas">
            <Casilla
              etiqueta={tr('Único')}
              valor={campo.unico || unicaClave}
              desactivada={unicaClave}
              cambio={(unico) => cambiar({ unico })}
            />
            {entero && !campoPostgres(campo).lista && campo.postgres?.propio === undefined && (
              <Casilla
                etiqueta={tr('Autoincremento')}
                valor={campo.autoincremento}
                cambio={(autoincremento) => cambiar({ autoincremento })}
              />
            )}
          </div>
        </div>
      )}
    </li>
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
  const { motor, contenido, aplicar, soloVer } = useEditor();
  const enPostgres = motor === 'postgresql';
  const tipos = tiposDe(motor === 'mongodb' ? undefined : motor);
  const tipo = tipos.find((t) => t.nombre === campo.tipo);
  const propias = campoPostgres(campo);
  const propio = nombreDeTipo(contenido, campo);
  const conPropio = propio !== null;
  const nombre = campo.nombre || tr('campo sin nombre');
  const cambiar = (datos: Partial<Campo>) => (c: Parameters<typeof cambiarCampo>[0]) =>
    cambiarCampo(c, tablaId, campo.id, datos);
  const calculados =
    !propias.lista && !conPropio && (CALCULADOS[motor] ?? CALCULADOS.mysql)?.[campo.tipo];

  return (
    <li>
      <div className="campo-fila">
        <Texto
          etiqueta={tr('Nombre del campo')}
          compacto
          valor={campo.nombre}
          clave={`${campo.id}:nombre`}
          enfocar={props.nuevo}
          alEntrar={props.agregar}
          cambio={(nombre) => (c) =>
            cambiarCampo(c, tablaId, campo.id, { nombre }, { escribiendo: true })
          }
          alTerminar={(antes) => (c) => terminarNombre(c, tablaId, campo.id, antes)}
        />
        <SelectorTipo
          etiqueta={tr('Tipo de {nombre}', { nombre })}
          tipo={campo.tipo}
          propio={campo.postgres?.propio}
          desactivado={sigueA !== undefined}
          titulo={sigueA && tr('Sigue a {sigueA}', { sigueA })}
          cambio={(x) =>
            cambiar(
              'tipo' in x
                ? x
                : { autoincremento: false, postgres: { ...propias, actualizar: false, ...x } },
            )
          }
        />
        <input
          type="checkbox"
          aria-label={tr('{nombre}: clave primaria', { nombre })}
          title={tr('Clave primaria')}
          checked={campo.pk}
          disabled={soloVer}
          onChange={(e) => aplicar(cambiar({ pk: e.target.checked }))}
        />
        <input
          type="checkbox"
          aria-label={tr('{nombre}: acepta NULL', { nombre })}
          title={tr('Acepta NULL')}
          checked={campo.nulo}
          disabled={soloVer || campo.pk || campo.autoincremento}
          onChange={(e) => aplicar(cambiar({ nulo: e.target.checked }))}
        />
        <button
          type="button"
          className="boton-icono"
          aria-expanded={abierto}
          aria-label={tr('Atributos de {nombre}', { nombre })}
          title={tr('Más atributos')}
          onClick={props.alternar}
        >
          <ChevronDown />
        </button>
      </div>
      {abierto && (
        <div className="campo-detalle">
          {sigueA && (
            <p className="nota">{tr('Clave foránea: su tipo sigue a {sigueA}.', { sigueA })}</p>
          )}
          {!sigueA &&
            !conPropio &&
            (tipo?.parametros === 'longitud' || tipo?.parametros === 'precision') && (
              <Texto
                etiqueta={
                  tipo.parametros === 'precision'
                    ? tr('Precisión y decimales')
                    : tipo.grupo === 'Fecha y hora'
                      ? tr('Decimales de segundo (0 a 6)')
                      : tr('Longitud')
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
          {!sigueA && !conPropio && tipo?.parametros === 'valores' && (
            <Texto
              etiqueta={tr('Valores permitidos, uno por línea')}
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
              etiqueta={tr('Único')}
              valor={campo.unico || props.unicaClave}
              desactivada={props.unicaClave}
              cambio={(unico) => cambiar({ unico })}
            />
            {tipo && 'sinSigno' in tipo && tipo.sinSigno && (
              <Casilla
                etiqueta="UNSIGNED"
                valor={campo.sinSigno}
                desactivada={sigueA !== undefined}
                cambio={(sinSigno) => cambiar({ sinSigno })}
              />
            )}
            {tipo?.entero && !propias.lista && !conPropio && (
              <Casilla
                etiqueta={tr('Autoincremento')}
                valor={campo.autoincremento}
                desactivada={sigueA !== undefined}
                cambio={(autoincremento) => cambiar({ autoincremento })}
              />
            )}
            {enPostgres && (tipo || conPropio) && !campo.autoincremento && (
              <Casilla
                etiqueta={tr('Lista ({tipo}[])', {
                  tipo: propio?.replace(/\[\]$/, '') ?? campo.tipo,
                })}
                valor={propias.lista}
                desactivada={sigueA !== undefined}
                cambio={(lista) => cambiar({ postgres: { ...propias, lista } })}
              />
            )}
            {tipo && 'fecha' in tipo && tipo.fecha && !propias.lista && (
              <Casilla
                etiqueta={tr('Se actualiza sola')}
                valor={propias.actualizar}
                cambio={(actualizar) => cambiar({ postgres: { ...propias, actualizar } })}
              />
            )}
          </div>
          {!campo.autoincremento && (
            <Texto
              etiqueta={tr('Valor por defecto')}
              valor={campo.porDefecto ?? ''}
              clave={`${campo.id}:defecto`}
              marcador={
                propias.lista ? tr('Sin valor. Por ejemplo {} o {uno,dos}') : tr('Sin valor')
              }
              maximo={2000}
              {...(calculados && { lista: calculados })}
              cambio={(v) => cambiar({ porDefecto: v || null })}
            />
          )}
          <Texto
            etiqueta={tr('Comentario')}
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
              {tr('Subir')}
            </button>
            <button
              type="button"
              className="boton boton-suave"
              disabled={props.ultimo}
              onClick={() => aplicar((c) => moverCampo(c, tablaId, campo.id, 1))}
            >
              <ArrowDown />
              {tr('Bajar')}
            </button>
            <button
              type="button"
              className="boton boton-suave boton-borrar"
              onClick={() => aplicar((c) => borrarCampo(c, tablaId, campo.id))}
            >
              <Trash2 />
              {tr('Borrar campo')}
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
        {tr('Aceleran las búsquedas por esos campos. El orden en que los marcas cuenta.')}
      </p>
      {t.indices.map((indice) => (
        <fieldset key={indice.id} className="ficha">
          <legend className="oculto">{tr('Índice {nombre}', { nombre: indice.nombre })}</legend>
          <Texto
            etiqueta={tr('Nombre del índice')}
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
                  etiqueta={
                    orden
                      ? tr('{nombre} ({orden}.º)', { nombre: campo.nombre, orden })
                      : campo.nombre
                  }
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
              etiqueta={tr('Único: no se repite la combinación')}
              valor={indice.unico}
              cambio={(unico) => (c) => cambiarIndice(c, t.id, indice.id, { unico })}
            />
          )}
          {['postgresql', 'sqlite', 'sqlserver'].includes(motor) && (
            <OpcionesIndice tablaId={t.id} indice={indice} />
          )}
          <button
            type="button"
            className="enlace"
            onClick={() =>
              aplicar((c) =>
                cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== indice.id) }),
              )
            }
          >
            {tr('Borrar índice')}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="boton"
        onClick={() => aplicar((c) => agregarIndice(c, t.id))}
      >
        <Plus />
        {tr('Agregar índice')}
      </button>
    </>
  );
}

const METODOS: Record<MetodoIndice, Frase> = {
  btree: 'B-tree: iguales y en orden',
  gin: 'GIN: dentro de listas y jsonb',
  gist: 'GiST: rangos y puntos',
};

/** Lo que un índice tiene además en PostgreSQL, SQLite y SQL Server. */
function OpcionesIndice({ tablaId, indice }: { tablaId: string; indice: Indice }) {
  const { motor, aplicar, soloVer } = useEditor();
  const opciones = indicePostgres(indice);
  const cambiar = (datos: Partial<typeof opciones>) => (c: Parameters<typeof cambiarIndice>[0]) =>
    cambiarIndice(c, tablaId, indice.id, { postgres: { ...opciones, ...datos } });
  return (
    <>
      {motor === 'postgresql' && (
        <label className="campo">
          <strong>{tr('Clase')}</strong>
          <select
            value={opciones.metodo}
            disabled={soloVer}
            onChange={(e) => aplicar(cambiar({ metodo: e.target.value as MetodoIndice }))}
          >
            {(Object.entries(METODOS) as [MetodoIndice, Frase][]).map(([metodo, texto]) => (
              <option key={metodo} value={metodo}>
                {tr(texto)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Texto
        etiqueta={tr('Solo las filas que cumplan (opcional)')}
        valor={opciones.donde}
        clave={`${indice.id}:donde`}
        marcador={tr("estado = 'pendiente'")}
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
      <p className="nota">
        {tr('Condiciones que cada fila debe cumplir, por ejemplo precio > 0.')}
      </p>
      {t.restricciones.map((r) => (
        <fieldset key={r.id} className="ficha">
          <legend className="oculto">{tr('Restricción {nombre}', { nombre: r.nombre })}</legend>
          {(['nombre', 'expresion'] as const).map((dato) => (
            <Texto
              key={dato}
              etiqueta={dato === 'nombre' ? tr('Nombre (opcional)') : tr('Condición')}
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
            {tr('Borrar restricción')}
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
        {tr('Agregar restricción')}
      </button>
    </>
  );
}
