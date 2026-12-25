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
} from '@esquemia/nucleo';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';
import { Identidad } from './Identidad.tsx';
import { IndicesMongo } from './IndicesMongo.tsx';
import { RelacionesDe } from './RelacionesDe.tsx';
import { resaltar } from './resaltar.tsx';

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
          <ul className="campos campos-dentro" aria-label={`Dentro de ${campo.nombre}`}>
            {filas(campo.id)}
            <li>
              <button type="button" className="boton boton-suave" onClick={() => agregar(campo.id)}>
                <Plus />
                Campo en {campo.nombre || 'este objeto'}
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
        <h2 className="oculto">Campos</h2>
        <div className="campos-columnas campos-columnas-mongo" aria-hidden="true">
          <span>Campo</span>
          <span>Tipo</span>
          <span title="Guarda varios valores de ese tipo">Lista</span>
          <span title="Obligatorio: todo documento debe tenerlo">Oblig.</span>
        </div>
        <ul className="campos">{filas(null)}</ul>
        <div className="acciones">
          <button
            type="button"
            className="boton"
            title="O pulsa Enter en el nombre de un campo"
            onClick={() => agregar(null)}
          >
            <Plus />
            Agregar campo
          </button>
        </div>
      </section>

      <RelacionesDe tabla={t} />

      <details>
        <summary>Documento de ejemplo</summary>
        <pre className="ejemplo">
          <code>{resaltar(documentoEjemplo(t), 'mongodb')}</code>
        </pre>
      </details>
      <details>
        <summary>Índices ({t.indices.length})</summary>
        <IndicesMongo coleccion={t} />
      </details>
      <details>
        <summary>Validación</summary>
        <Casilla
          etiqueta="Rechazar los campos que no estén en el diagrama"
          valor={cerrada}
          cambio={(v) => (c) => cambiarTabla(c, t.id, { mongo: { cerrada: v, accion } })}
        />
        <Casilla
          etiqueta="Solo avisar: guardar los documentos inválidos y anotarlo en el registro del servidor"
          valor={accion === 'warn'}
          cambio={(v) => (c) =>
            cambiarTabla(c, t.id, { mongo: { cerrada, accion: v ? 'warn' : 'error' } })
          }
        />
      </details>
      <details>
        <summary>Comentario{t.comentario && ' (1)'}</summary>
        <Texto
          etiqueta="Comentario de la colección"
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
  const nombre = campo.nombre || 'campo sin nombre';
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
      marcador="Sin límite"
      maximo={dato.endsWith('Elementos') ? 9 : 40}
      cambio={(v) => limitar({ [dato]: v })}
    />
  );

  return (
    <>
      <div className="campo-fila campo-fila-mongo">
        {campo.pk ? (
          <code className="campo-fijo" title="MongoDB lo pone en todos los documentos">
            _id
          </code>
        ) : (
          <Texto
            etiqueta="Nombre del campo"
            compacto
            valor={campo.nombre}
            clave={`${campo.id}:nombre`}
            enfocar={props.nuevo}
            alEntrar={props.agregar}
            cambio={(v) => cambiar({ nombre: v })}
          />
        )}
        <select
          aria-label={`Tipo de ${nombre}`}
          value={campo.tipo}
          disabled={soloVer || sigueA !== undefined}
          title={sigueA ? `Sigue a ${sigueA}` : tipo?.descripcion}
          onChange={(e) => aplicar(cambiar({ tipo: e.target.value }))}
        >
          {TIPOS_MONGO.filter((x) => !campo.pk || !NO_IDENTIFICAN.has(x.nombre)).map((x) => (
            <option key={x.nombre} value={x.nombre} title={x.descripcion}>
              {x.nombre}
            </option>
          ))}
        </select>
        <input
          type="checkbox"
          aria-label={`${nombre}: lista`}
          title="Guarda una lista de valores"
          checked={m.lista}
          disabled={soloVer || campo.pk}
          onChange={(e) => aplicar(limitar({ lista: e.target.checked }))}
        />
        <input
          type="checkbox"
          aria-label={`${nombre}: obligatorio`}
          title="Todo documento debe tenerlo"
          checked={!campo.nulo}
          disabled={soloVer || campo.pk}
          onChange={(e) => aplicar(cambiar({ nulo: !e.target.checked }))}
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
          {sigueA && <p className="nota">Referencia: su tipo sigue a {sigueA}.</p>}
          {!sigueA && tipo && <p className="nota">{tipo.descripcion}.</p>}
          {campo.tipo === 'double' && (
            <p className="nota">
              Desde JavaScript, un 5 sin decimales llega como int. Si te pasa, usa number.
            </p>
          )}
          {campo.pk && (
            <p className="nota">
              Identifica cada documento. MongoDB no deja que se repita ni falte.
            </p>
          )}
          {(esTexto || tipo?.numero) && (
            <div className="casillas">
              {limite('minimo', esTexto ? 'Mínimo de letras' : 'Mínimo')}
              {limite('maximo', esTexto ? 'Máximo de letras' : 'Máximo')}
            </div>
          )}
          {esTexto && (
            <>
              <Texto
                etiqueta="Valores permitidos, uno por línea"
                valor={campo.valores.join('\n')}
                clave={`${campo.id}:valores`}
                marcador="Cualquiera"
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
                etiqueta="Expresión regular que debe cumplir"
                valor={m.patron}
                clave={`${campo.id}:patron`}
                marcador="Por ejemplo ^[A-Z]{3}$"
                maximo={1000}
                cambio={(patron) => limitar({ patron })}
              />
            </>
          )}
          {m.lista && (
            <div className="casillas">
              {limite('minElementos', 'Mínimo de elementos')}
              {limite('maxElementos', 'Máximo de elementos')}
            </div>
          )}
          {!campo.pk && (
            <div className="casillas">
              {campo.tipo !== 'object' && (
                <Casilla
                  etiqueta="Único"
                  valor={campo.unico}
                  cambio={(unico) => cambiar({ unico })}
                />
              )}
              <Casilla
                etiqueta="Puede valer null"
                valor={m.aceptaNull}
                cambio={(aceptaNull) => limitar({ aceptaNull })}
              />
              {m.lista && (
                <Casilla
                  etiqueta="Sin repetir dentro de la lista"
                  valor={m.sinRepetir}
                  cambio={(sinRepetir) => limitar({ sinRepetir })}
                />
              )}
            </div>
          )}
          {!campo.pk && campo.tipo !== 'object' && (
            <>
              <Texto
                etiqueta="Valor por defecto"
                valor={campo.porDefecto ?? ''}
                clave={`${campo.id}:porDefecto`}
                marcador="Ninguno"
                maximo={2000}
                cambio={(v) => cambiar({ porDefecto: v || null })}
              />
              {campo.porDefecto && (
                <p className="nota">
                  MongoDB no lo pone solo: queda anotado en el script para tu aplicación.
                </p>
              )}
            </>
          )}
          <Texto
            etiqueta="Comentario"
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
                Subir
              </button>
              <button
                type="button"
                className="boton boton-suave"
                disabled={props.ultimo}
                onClick={() => aplicar((c) => moverCampoMongo(c, t.id, campo.id, 1))}
              >
                <ArrowDown />
                Bajar
              </button>
              <button
                type="button"
                className="boton boton-suave boton-borrar"
                title={campo.tipo === 'object' ? 'También borra lo que tiene dentro' : undefined}
                onClick={() => aplicar((c) => borrarCampo(c, t.id, campo.id))}
              >
                <Trash2 />
                Borrar campo
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
