import {
  agregarCampoMongo,
  borrarCampo,
  type Campo,
  type CampoMongo,
  cambiarCampo,
  cambiarTabla,
  clavesForaneas,
  crearId,
  documentoEjemplo,
  moverCampoMongo,
  opcionesColeccion,
  SIN_LIMITES,
  type Tabla,
  TIPOS_MONGO,
  tipoMongo,
  tr,
} from '@esquemia/nucleo';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { Identidad } from './Identidad.tsx';
import { IndicesMongo } from './IndicesMongo.tsx';
import { RelacionesDe } from './RelacionesDe.tsx';
import { resaltar } from './resaltar.tsx';
import { UsadaEn } from './UsadaEn.tsx';

/** Tipos que no tienen sentido para identificar un documento. */
const NO_IDENTIFICAN = new Set(['object', 'bool', 'double', 'number']);

const padreDe = (c: Campo) => c.mongo?.padre ?? null;

export function PanelColeccion({ coleccion: t }: { coleccion: Tabla }) {
  const { contenido, aplicar, seleccion, seleccionar } = useEditor();
  const foraneas = clavesForaneas(contenido);
  const [agregado, setAgregado] = useState('');
  const { cerrada, accion } = opcionesColeccion(t);
  const agregar = (padre: string | null) => {
    const id = crearId();
    setAgregado(id);
    aplicar((c) => agregarCampoMongo(c, t.id, padre, { id }));
  };

  const filas = (padre: string | null) => {
    const hermanos = t.campos.filter((c) => padreDe(c) === padre);
    return hermanos.map((campo, i) => (
      <li key={campo.id}>
        <EditorCampo
          coleccion={t}
          campo={campo}
          sigueA={foraneas.get(campo.id)}
          primero={i === 0 || !!hermanos[i - 1]?.pk}
          ultimo={i === hermanos.length - 1}
          nuevo={agregado === campo.id}
          agregar={() => agregar(padre)}
          abierto={seleccion.campo === campo.id}
          alternar={() =>
            seleccionar((s) => ({ ...s, campo: s.campo === campo.id ? null : campo.id }))
          }
        />
        {campo.tipo === 'object' && (
          <ul
            className="campos campos-dentro"
            aria-label={tr('Dentro de {nombre}', { nombre: campo.nombre })}
          >
            {filas(campo.id)}
            <li>
              <button type="button" className="boton boton-suave" onClick={() => agregar(campo.id)}>
                <Plus />
                {tr('Campo en {resto}', { resto: campo.nombre || tr('este objeto') })}
              </button>
            </li>
          </ul>
        )}
      </li>
    ));
  };

  return (
    <>
      <Identidad tabla={t} alEntrar={() => agregar(null)} />

      <section>
        <h2 className="oculto">{tr('Campos')}</h2>
        <div className="campos-columnas campos-columnas-mongo" aria-hidden="true">
          <span>{tr('Campo')}</span>
          <span>{tr('Tipo')}</span>
          <span title={tr('Guarda varios valores de ese tipo')}>{tr('Lista')}</span>
          <span title={tr('Obligatorio: todo documento debe tenerlo')}>{tr('Oblig.')}</span>
        </div>
        <ul className="campos">{filas(null)}</ul>
        <div className="acciones">
          <button
            type="button"
            className="boton"
            title={tr('O pulsa Enter en el nombre de un campo')}
            onClick={() => agregar(null)}
          >
            <Plus />
            {tr('Agregar campo')}
          </button>
        </div>
      </section>

      <RelacionesDe tabla={t} />
      <UsadaEn tabla={t} />

      <details>
        <summary>{tr('Documento de ejemplo')}</summary>
        <pre className="ejemplo">
          <code>{resaltar(documentoEjemplo(t), 'mongodb')}</code>
        </pre>
      </details>
      <details>
        <summary>{tr('Índices ({n})', { n: t.indices.length })}</summary>
        <IndicesMongo coleccion={t} />
      </details>
      <details>
        <summary>{tr('Validación')}</summary>
        <Casilla
          etiqueta={tr('Rechazar los campos que no estén en el diagrama')}
          valor={cerrada}
          cambio={(v) => (c) => cambiarTabla(c, t.id, { mongo: { cerrada: v, accion } })}
        />
        <Casilla
          etiqueta={tr(
            'Solo avisar: guardar los documentos inválidos y anotarlo en el registro del servidor',
          )}
          valor={accion === 'warn'}
          cambio={(v) => (c) =>
            cambiarTabla(c, t.id, { mongo: { cerrada, accion: v ? 'warn' : 'error' } })
          }
        />
      </details>
      <details>
        <summary>{tr('Comentario{resto}', { resto: t.comentario && ' (1)' })}</summary>
        <Texto
          etiqueta={tr('Comentario de la colección')}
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
  coleccion: Tabla;
  campo: Campo;
  /** Campo al que apunta, si es una referencia. */
  sigueA: string | undefined;
  primero: boolean;
  ultimo: boolean;
  nuevo: boolean;
  agregar: () => void;
  abierto: boolean;
  alternar: () => void;
}

function EditorCampo(props: PropsCampo) {
  const { coleccion: t, campo, sigueA, abierto } = props;
  const { aplicar, soloVer } = useEditor();
  const m = campo.mongo ?? SIN_LIMITES;
  const nombre = campo.nombre || tr('campo sin nombre');
  const cambiar = (datos: Partial<Campo>) => (c: Parameters<typeof cambiarCampo>[0]) =>
    cambiarCampo(c, t.id, campo.id, datos);
  const limitar = (datos: Partial<CampoMongo>) => cambiar({ mongo: { ...m, ...datos } });
  const tipo = tipoMongo(campo.tipo);
  const esTexto = campo.tipo === 'string';
  const limite = (
    dato: 'minimo' | 'maximo' | 'minElementos' | 'maxElementos',
    etiqueta: string,
  ) => (
    <Texto
      etiqueta={etiqueta}
      valor={m[dato]}
      clave={`${campo.id}:${dato}`}
      marcador={tr('Sin límite')}
      maximo={dato.endsWith('Elementos') ? 9 : 40}
      cambio={(v) => limitar({ [dato]: v })}
    />
  );

  return (
    <>
      <div className="campo-fila campo-fila-mongo">
        {campo.pk ? (
          <code className="campo-fijo" title={tr('MongoDB lo pone en todos los documentos')}>
            _id
          </code>
        ) : (
          <Texto
            etiqueta={tr('Nombre del campo')}
            compacto
            valor={campo.nombre}
            clave={`${campo.id}:nombre`}
            enfocar={props.nuevo}
            alEntrar={props.agregar}
            cambio={(v) => cambiar({ nombre: v })}
          />
        )}
        <select
          aria-label={tr('Tipo de {nombre}', { nombre })}
          value={campo.tipo}
          disabled={soloVer || sigueA !== undefined}
          title={sigueA ? tr('Sigue a {sigueA}', { sigueA }) : tipo && tr(tipo.descripcion)}
          onChange={(e) => aplicar(cambiar({ tipo: e.target.value }))}
        >
          {TIPOS_MONGO.filter((x) => !campo.pk || !NO_IDENTIFICAN.has(x.nombre)).map((x) => (
            <option key={x.nombre} value={x.nombre} title={tr(x.descripcion)}>
              {x.nombre}
            </option>
          ))}
        </select>
        <input
          type="checkbox"
          aria-label={tr('{nombre}: lista', { nombre })}
          title={tr('Guarda una lista de valores')}
          checked={m.lista}
          disabled={soloVer || campo.pk}
          onChange={(e) => aplicar(limitar({ lista: e.target.checked }))}
        />
        <input
          type="checkbox"
          aria-label={tr('{nombre}: obligatorio', { nombre })}
          title={tr('Todo documento debe tenerlo')}
          checked={!campo.nulo}
          disabled={soloVer || campo.pk}
          onChange={(e) => aplicar(cambiar({ nulo: !e.target.checked }))}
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
            <p className="nota">{tr('Referencia: su tipo sigue a {sigueA}.', { sigueA })}</p>
          )}
          {!sigueA && tipo && <p className="nota">{tr(tipo.descripcion)}.</p>}
          {campo.tipo === 'double' && (
            <p className="nota">
              {tr('Desde JavaScript, un 5 sin decimales llega como int. Si te pasa, usa number.')}
            </p>
          )}
          {campo.pk && (
            <p className="nota">
              {tr('Identifica cada documento. MongoDB no deja que se repita ni falte.')}
            </p>
          )}
          {(esTexto || tipo?.numero) && (
            <div className="casillas">
              {limite('minimo', esTexto ? tr('Mínimo de letras') : tr('Mínimo'))}
              {limite('maximo', esTexto ? tr('Máximo de letras') : tr('Máximo'))}
            </div>
          )}
          {esTexto && (
            <>
              <Texto
                etiqueta={tr('Valores permitidos, uno por línea')}
                valor={campo.valores.join('\n')}
                clave={`${campo.id}:valores`}
                marcador={tr('Cualquiera')}
                varias
                maximo={20000}
                cambio={(v) =>
                  cambiar({ valores: v ? v.split('\n').map((x) => x.slice(0, 255)) : [] })
                }
                alSalir={() => {
                  const limpios = [...new Set(campo.valores.map((x) => x.trim()).filter(Boolean))];
                  if (limpios.join('\n') !== campo.valores.join('\n')) {
                    aplicar(cambiar({ valores: limpios }));
                  }
                }}
              />
              <Texto
                etiqueta={tr('Expresión regular que debe cumplir')}
                valor={m.patron}
                clave={`${campo.id}:patron`}
                marcador={tr('Por ejemplo ^[A-Z]{3}$')}
                maximo={1000}
                cambio={(patron) => limitar({ patron })}
              />
            </>
          )}
          {m.lista && (
            <div className="casillas">
              {limite('minElementos', tr('Mínimo de elementos'))}
              {limite('maxElementos', tr('Máximo de elementos'))}
            </div>
          )}
          {!campo.pk && (
            <div className="casillas">
              {campo.tipo !== 'object' && (
                <Casilla
                  etiqueta={tr('Único')}
                  valor={campo.unico}
                  cambio={(unico) => cambiar({ unico })}
                />
              )}
              <Casilla
                etiqueta={tr('Puede valer null')}
                valor={m.aceptaNull}
                cambio={(aceptaNull) => limitar({ aceptaNull })}
              />
              {m.lista && (
                <Casilla
                  etiqueta={tr('Sin repetir dentro de la lista')}
                  valor={m.sinRepetir}
                  cambio={(sinRepetir) => limitar({ sinRepetir })}
                />
              )}
            </div>
          )}
          {!campo.pk && campo.tipo !== 'object' && (
            <>
              <Texto
                etiqueta={tr('Valor por defecto')}
                valor={campo.porDefecto ?? ''}
                clave={`${campo.id}:porDefecto`}
                marcador={tr('Ninguno')}
                maximo={2000}
                cambio={(v) => cambiar({ porDefecto: v || null })}
              />
              {campo.porDefecto && (
                <p className="nota">
                  {tr('MongoDB no lo pone solo: queda anotado en el script para tu aplicación.')}
                </p>
              )}
            </>
          )}
          <Texto
            etiqueta={tr('Comentario')}
            valor={campo.comentario}
            clave={`${campo.id}:comentario`}
            maximo={2000}
            cambio={(comentario) => cambiar({ comentario })}
          />
          {!campo.pk && (
            <div className="acciones">
              <button
                type="button"
                className="boton boton-suave"
                disabled={props.primero}
                onClick={() => aplicar((c) => moverCampoMongo(c, t.id, campo.id, -1))}
              >
                <ArrowUp />
                {tr('Subir')}
              </button>
              <button
                type="button"
                className="boton boton-suave"
                disabled={props.ultimo}
                onClick={() => aplicar((c) => moverCampoMongo(c, t.id, campo.id, 1))}
              >
                <ArrowDown />
                {tr('Bajar')}
              </button>
              <button
                type="button"
                className="boton boton-suave boton-borrar"
                title={
                  campo.tipo === 'object' ? tr('También borra lo que tiene dentro') : undefined
                }
                onClick={() => aplicar((c) => borrarCampo(c, t.id, campo.id))}
              >
                <Trash2 />
                {tr('Borrar campo')}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
