import {
  analizar,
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
import { CircleAlert, FlaskConical, Lightbulb, PencilLine, Trash2 } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ArmarVista } from './ArmarVista.tsx';
import { palabras, useEditor } from './contexto.ts';
import { Texto } from './controles.tsx';
import { Probar } from './Probar.tsx';
import { resaltar } from './resaltar.tsx';

// Pesa más que el resto del editor, y solo hace falta aquí.
const EditorCodigo = lazy(() => import('./EditorCodigo.tsx'));

interface Props {
  objeto: Objeto;
  /** La línea a la que llevar. */
  linea?: number | undefined;
  problemas: Problema[];
  cerrar: () => void;
}

export function DialogoObjeto({ objeto: o, linea, problemas, cerrar }: Props) {
  const { motor, contenido, soloVer, aplicar, terminarFusion, abrirObjeto } = useEditor();
  const clase = nombreClase(o.clase);
  const armado = o.armado;
  const [probando, setProbando] = useState(false);
  const errores = problemas.some((p) => p.nivel === 'error');
  const { usos, dinamico } = useMemo(() => analizar(motor, contenido, o), [motor, contenido, o]);
  const usadas = contenido.tablas.filter((t) => usos.some((u) => u.tabla === t.id));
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
              <button
                type="button"
                className="boton"
                aria-pressed={probando}
                title={tr('Ejecutarlo en una base de prueba, con filas de ejemplo')}
                onClick={() => setProbando(!probando)}
              >
                <FlaskConical />
                {tr('Probar')}
              </button>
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
        <Texto
          etiqueta={tr('Para qué sirve')}
          marcador={tr('Para qué sirve. Va en la documentación de la base')}
          compacto
          valor={o.descripcion ?? ''}
          clave={`${o.id}:descripcion`}
          maximo={2000}
          cambio={(descripcion) => (c) => cambiarObjeto(c, o.id, (x) => ({ ...x, descripcion }))}
        />
        {problemas.length > 0 && (
          <ul className="objeto-problemas">
            {problemas.map((p) => (
              <li key={p.mensaje} data-nivel={p.nivel}>
                {p.nivel === 'error' ? <CircleAlert /> : <Lightbulb />}
                <span>{p.mensaje}</span>
                {p.linea && (
                  <button
                    type="button"
                    className="enlace"
                    onClick={() => abrirObjeto(o.id, p.linea)}
                  >
                    {tr('Ir')}
                  </button>
                )}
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
        {!armado && (usadas.length > 0 || dinamico !== null) && (
          <p className="nota">
            {usadas.length > 0 &&
              tr('Usa {nombres}.', { nombres: usadas.map((t) => t.nombre).join(', ') })}{' '}
            {dinamico !== null &&
              tr(
                'En la línea {linea} arma una consulta al ejecutarse: no se puede saber qué tablas usa ahí.',
                { linea: dinamico },
              )}
          </p>
        )}
        <div className="objeto-cuerpo" data-probando={probando || undefined}>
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
                linea={linea}
                soloVer={soloVer}
                cambiar={(sql) =>
                  aplicar((c) => escribirObjeto(motor, c, o.id, sql), `${o.id}:sql`)
                }
                alSalir={terminarFusion}
              />
            </Suspense>
          )}
          {probando && !soloVer && <Probar objeto={o} errores={errores} />}
        </div>
      </div>
    </Dialogo>
  );
}
