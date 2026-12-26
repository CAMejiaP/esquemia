import {
  borrarTipo,
  type ClaseTipo,
  type ContenidoDiagrama,
  cambiarTipo,
  contienenA,
  type Frase,
  nombreLibre,
  nuevaParte,
  type ParteTipo,
  type TipoPropio,
  tiposDe,
  tr,
  trNombre,
  usosDeTipo,
} from '@esquemia/nucleo';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import { SelectorTipo } from './SelectorTipo.tsx';

/** Cada clase de tipo, con un ejemplo de para qué sirve y lo que se lee a su lado en la lista. */
export const CLASES_DE_TIPO: Record<ClaseTipo, { nombre: Frase; ejemplo: Frase; corto: Frase }> = {
  lista: {
    nombre: 'Lista de valores',
    ejemplo: 'Pendiente, pagado, enviado…',
    corto: 'valores',
  },
  grupo: {
    nombre: 'Grupo de campos',
    ejemplo: 'Calle, ciudad y código, juntos en uno',
    corto: 'campos',
  },
  regla: {
    nombre: 'Tipo con regla',
    ejemplo: 'Un texto que siempre debe ser un correo',
    corto: 'regla',
  },
  otro: { nombre: 'Otro tipo', ejemplo: 'Uno que ya existe en tu base', corto: 'otro' },
};

/** Edita un tipo propio de PostgreSQL. Todos los campos que lo usan cambian a la vez. */
export function PanelTipo({ tipo: t }: { tipo: TipoPropio }) {
  const { contenido, nueva, soloVer, aplicar, ir } = useEditor();
  const usos = usosDeTipo(contenido, t.id);
  const cambiar =
    (datos: Parameters<typeof cambiarTipo>[2]) =>
    (c: ContenidoDiagrama): ContenidoDiagrama =>
      cambiarTipo(c, t.id, datos);

  return (
    <>
      <div className="identidad">
        <Texto
          etiqueta={tr('Nombre del tipo')}
          compacto
          valor={t.nombre}
          clave={`${t.id}:nombre`}
          enfocar={nueva === t.id}
          cambio={(nombre) => cambiar({ nombre })}
        />
        <button
          type="button"
          className="boton-icono boton-borrar"
          aria-label={tr('Borrar tipo')}
          title={usos.length ? tr('Cambia antes los campos que lo usan') : tr('Borrar tipo')}
          disabled={soloVer || usos.length > 0}
          onClick={() => aplicar((c) => borrarTipo(c, t.id))}
        >
          <Trash2 />
        </button>
      </div>

      {t.clase === 'lista' && (
        <Texto
          etiqueta={tr('Valores permitidos, uno por línea')}
          valor={t.valores.join('\n')}
          clave={`${t.id}:valores`}
          varias
          maximo={20000}
          cambio={(v) => cambiar({ valores: v.split('\n').map((x) => x.slice(0, 255)) })}
          alSalir={() => {
            const limpios = [...new Set(t.valores.map((x) => x.trim()).filter(Boolean))];
            if (limpios.join('\n') !== t.valores.join('\n')) {
              aplicar(cambiar({ valores: limpios }));
            }
          }}
        />
      )}
      {t.clase === 'grupo' && <Partes tipo={t} />}
      {t.clase === 'regla' && (
        <>
          <div className="campo">
            <strong>{tr('Tipo del que parte')}</strong>
            <SelectorTipo
              etiqueta={tr('Tipo del que parte')}
              tipo={t.tipo}
              soloDelMotor
              cambio={(x) =>
                cambiar('tipo' in x ? { tipo: x.tipo, parametros: inicial(x.tipo) } : {})
              }
            />
          </div>
          <Parametros
            de={t}
            clave={`${t.id}:parametros`}
            cambio={(parametros) => cambiar({ parametros })}
          />
          <Texto
            etiqueta={tr('Regla que debe cumplir')}
            valor={t.regla}
            clave={`${t.id}:regla`}
            marcador="VALUE ~ '^[^@]+@[^@]+$'"
            maximo={2000}
            cambio={(regla) => cambiar({ regla })}
          />
          <p className="nota">{tr('Escribe VALUE donde va el valor.')}</p>
        </>
      )}
      {t.clase === 'otro' && (
        <>
          <Texto
            etiqueta={tr('Lo que lleva entre paréntesis (opcional)')}
            valor={t.parametros}
            clave={`${t.id}:parametros`}
            marcador="Point,4326"
            maximo={20}
            cambio={(v) => cambiar({ parametros: v.replace(/[^\p{L}\p{N}_ ,.-]/gu, '') })}
          />
          <p className="nota">
            {tr('Escribe el nombre como está en tu base. Esquemia lo usa y no lo crea.')}
          </p>
        </>
      )}
      {t.clase !== 'otro' && (
        <Texto
          etiqueta={tr('Comentario')}
          valor={t.comentario}
          clave={`${t.id}:comentario`}
          maximo={2000}
          cambio={(comentario) => cambiar({ comentario })}
        />
      )}

      <details open>
        <summary>{tr('Lo usan ({n})', { n: usos.length })}</summary>
        {usos.length === 0 ? (
          <p className="nota">{tr('Elígelo como tipo de cualquier campo.')}</p>
        ) : (
          <ul className="indice usada-en">
            {usos.map(({ tabla, tipo, campo }) => (
              <li key={campo.id}>
                <button
                  type="button"
                  onClick={() =>
                    ir(
                      tabla
                        ? { nodos: [tabla.id], relacion: null, campo: campo.id }
                        : { nodos: [], relacion: null, tipo: tipo?.id ?? null },
                    )
                  }
                >
                  <code>{(tabla ?? tipo)?.nombre}</code>
                  <span>{campo.nombre}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
    </>
  );
}

const inicial = (tipo: string) =>
  tiposDe('postgresql').find((x) => x.nombre === tipo)?.inicial ?? '';

/** Cuántas letras, cuántos decimales… de un tipo de PostgreSQL, si los admite. */
function Parametros(props: {
  de: { tipo: string; parametros: string };
  clave: string;
  cambio: (parametros: string) => (c: ContenidoDiagrama) => ContenidoDiagrama;
}) {
  const tipo = tiposDe('postgresql').find((x) => x.nombre === props.de.tipo);
  if (tipo?.parametros !== 'longitud' && tipo?.parametros !== 'precision') return null;
  const conDecimales = tipo.parametros === 'precision';
  return (
    <Texto
      etiqueta={
        conDecimales
          ? tr('Precisión y decimales')
          : tipo.grupo === 'Fecha y hora'
            ? tr('Decimales de segundo (0 a 6)')
            : tr('Longitud')
      }
      valor={props.de.parametros}
      clave={props.clave}
      maximo={10}
      cambio={(v) => props.cambio(v.replace(conDecimales ? /[^\d,]/g : /\D/g, ''))}
    />
  );
}

/** Los campos que lleva dentro un grupo. */
function Partes({ tipo: t }: { tipo: TipoPropio }) {
  const { contenido, soloVer, aplicar } = useEditor();
  const [abierta, setAbierta] = useState('');
  const [agregada, setAgregada] = useState('');
  // Un grupo no puede llevar dentro a otro que ya lo lleva a él.
  const sin = contienenA(contenido.tipos ?? [], t.id);
  const conCampos =
    (cambio: (campos: ParteTipo[]) => ParteTipo[]) =>
    (c: ContenidoDiagrama): ContenidoDiagrama =>
      cambiarTipo(c, t.id, { campos: cambio(c.tipos?.find((x) => x.id === t.id)?.campos ?? []) });
  const cambiar = (id: string, cambio: (p: ParteTipo) => ParteTipo) =>
    conCampos((campos) => campos.map((p) => (p.id === id ? cambio(p) : p)));
  const agregar = () => {
    const nombre = nombreLibre(
      trNombre('campo'),
      t.campos.map((p) => p.nombre),
    );
    const parte = nuevaParte({ nombre });
    setAgregada(parte.id);
    aplicar(conCampos((campos) => [...campos, parte]));
  };
  return (
    <section>
      <h4>{tr('Campos que lleva dentro')}</h4>
      <ul className="campos">
        {t.campos.map((p) => {
          const nombre = p.nombre || tr('campo sin nombre');
          return (
            <li key={p.id}>
              <div className="campo-fila parte">
                <Texto
                  etiqueta={tr('Nombre del campo')}
                  compacto
                  valor={p.nombre}
                  clave={`${p.id}:nombre`}
                  enfocar={p.id === agregada}
                  alEntrar={agregar}
                  cambio={(x) => cambiar(p.id, (y) => ({ ...y, nombre: x }))}
                />
                <SelectorTipo
                  etiqueta={tr('Tipo de {nombre}', { nombre })}
                  tipo={p.tipo}
                  propio={p.propio}
                  sin={sin}
                  cambio={(x) =>
                    cambiar(p.id, ({ propio: _, ...y }) =>
                      'propio' in x
                        ? { ...y, propio: x.propio }
                        : { ...y, tipo: x.tipo, parametros: inicial(x.tipo) },
                    )
                  }
                />
                <button
                  type="button"
                  className="boton-icono"
                  aria-expanded={abierta === p.id}
                  aria-label={tr('Atributos de {nombre}', { nombre })}
                  title={tr('Más atributos')}
                  onClick={() => setAbierta(abierta === p.id ? '' : p.id)}
                >
                  <ChevronDown />
                </button>
              </div>
              {abierta === p.id && (
                <div className="campo-detalle">
                  {p.propio === undefined && (
                    <Parametros
                      de={p}
                      clave={`${p.id}:parametros`}
                      cambio={(parametros) => cambiar(p.id, (y) => ({ ...y, parametros }))}
                    />
                  )}
                  <label className="opcion">
                    <input
                      type="checkbox"
                      checked={p.lista}
                      disabled={soloVer}
                      onChange={(e) => {
                        const lista = e.target.checked;
                        aplicar(cambiar(p.id, (y) => ({ ...y, lista })));
                      }}
                    />
                    {tr('Guarda varios valores')}
                  </label>
                  <div className="acciones">
                    <button
                      type="button"
                      className="boton boton-suave boton-borrar"
                      disabled={soloVer || t.campos.length < 2}
                      onClick={() => aplicar(conCampos((x) => x.filter((y) => y.id !== p.id)))}
                    >
                      <Trash2 />
                      {tr('Borrar campo')}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!soloVer && (
        <div className="acciones">
          <button type="button" className="boton" onClick={agregar}>
            <Plus />
            {tr('Agregar campo')}
          </button>
        </div>
      )}
    </section>
  );
}
