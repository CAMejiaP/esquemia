import {
  borrarObjeto,
  cambiarObjeto,
  escribirObjeto,
  nombreClase,
  type Objeto,
  type Problema,
  renombrarObjeto,
  soltarArmado,
  sqlDe,
  textoArmado,
  tr,
} from '@esquemia/nucleo';
import { CircleAlert, Lightbulb, PencilLine, Trash2 } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ArmarVista } from './ArmarVista.tsx';
import { palabras, useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import { resaltar } from './resaltar.tsx';

// Pesa más que el resto del editor, y solo hace falta aquí.
const EditorCodigo = lazy(() => import('./EditorCodigo.tsx'));

interface Props {
  objeto: Objeto;
  problemas: Problema[];
  cerrar: () => void;
}

export function DialogoObjeto({ objeto: o, problemas, cerrar }: Props) {
  const { motor, contenido, soloVer, aplicar, terminarFusion } = useEditor();
  const clase = nombreClase(o.clase);
  const armado = o.armado;
  return (
    <Dialogo titulo={clase} ancho="maximo" cerrar={cerrar}>
      <div className="objeto">
        <div className="objeto-cabeza">
          <Texto
            etiqueta={tr('Nombre')}
            compacto
            valor={o.nombre}
            clave={`${o.id}:nombre`}
            cambio={(nombre) => (c) => renombrarObjeto(motor, c, o.id, nombre)}
          />
          {motor === 'mongodb' && !armado && (
            <label className="objeto-origen">
              {tr('Lee de la {una}', { una: palabras(motor).una })}
              <select
                value={o.coleccion ?? ''}
                disabled={soloVer}
                onChange={(e) => {
                  const coleccion = e.target.value;
                  aplicar((c) => cambiarObjeto(c, o.id, (x) => ({ ...x, coleccion })));
                }}
              >
                {!contenido.tablas.some((t) => t.id === o.coleccion) && (
                  <option value={o.coleccion ?? ''}>{tr('Elige una')}</option>
                )}
                {contenido.tablas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre || tr('Sin nombre')}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!soloVer && (
            <div className="acciones">
              {armado && (
                <button
                  type="button"
                  className="boton"
                  title={tr('Deja de armarla con el ratón: sigue desde esta consulta')}
                  onClick={() => aplicar((c) => soltarArmado(motor, c, o.id))}
                >
                  <PencilLine />
                  {tr('Escribirla a mano')}
                </button>
              )}
              <button
                type="button"
                className="boton-icono boton-borrar"
                aria-label={tr('Borrar {una}', { una: clase.toLowerCase() })}
                title={tr('Borrar {una}', { una: clase.toLowerCase() })}
                onClick={() => {
                  cerrar();
                  aplicar((c) => borrarObjeto(c, o.id));
                }}
              >
                <Trash2 />
              </button>
            </div>
          )}
        </div>
        {problemas.length > 0 && (
          <ul className="objeto-problemas">
            {problemas.map((p) => (
              <li key={p.mensaje} data-nivel={p.nivel}>
                {p.nivel === 'error' ? <CircleAlert /> : <Lightbulb />}
                <span>{p.mensaje}</span>
                {p.arreglo && !soloVer && (
                  <button
                    type="button"
                    className="enlace"
                    onClick={() => p.arreglo && aplicar(p.arreglo.aplicar)}
                  >
                    {p.arreglo.etiqueta}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {armado ? (
          <div className="objeto-armado">
            <ArmarVista vista={o} armado={armado} />
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado. */}
            <pre tabIndex={0}>
              <code>
                {resaltar(
                  motor === 'mongodb'
                    ? textoArmado(motor, contenido, armado)
                    : sqlDe(motor, contenido, o),
                  motor,
                )}
              </code>
            </pre>
          </div>
        ) : (
          <Suspense fallback={<p className="nota">{tr('Cargando…')}</p>}>
            <EditorCodigo
              motor={motor}
              tablas={contenido.tablas}
              etiqueta={tr('Código')}
              valor={o.sql}
              soloVer={soloVer}
              cambiar={(sql) => aplicar((c) => escribirObjeto(motor, c, o.id, sql), `${o.id}:sql`)}
              alSalir={terminarFusion}
            />
          </Suspense>
        )}
      </div>
    </Dialogo>
  );
}
