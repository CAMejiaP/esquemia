import {
  type ClaseObjeto,
  clasesDe,
  crearId,
  type DatosObjeto,
  EVENTOS,
  esqueleto,
  momentosDe,
  NOMBRAR,
  nombreClase,
  nombreDeObjeto,
  type Objeto,
  sinAcentos,
  tipoDeParametro,
  tiposDeParametro,
  tr,
  vistaNueva,
} from '@esquemia/nucleo';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ICONO_OBJETO, PARA_QUE } from './clases.ts';
import { palabras, useEditor } from './contexto.ts';

interface Props {
  cerrar: () => void;
  crear: (objeto: Omit<Objeto, 'x' | 'y'>) => void;
}

/** Lo justo para empezar: después se arma o se escribe lo que hace. */
export function NuevoObjeto({ cerrar, crear }: Props) {
  const { motor, contenido } = useEditor();
  const { tablas } = contenido;
  const clases = clasesDe(motor);
  const [clase, setClase] = useState<ClaseObjeto>('vista');
  const [nombre, setNombre] = useState('');
  const [tabla, setTabla] = useState(tablas[0]?.id ?? '');
  const [datos, setDatos] = useState<Pick<DatosObjeto, 'parametros' | 'devuelve'>>({
    parametros: [],
    devuelve: tipoDeParametro(motor),
  });
  const [momento, setMomento] = useState(momentosDe(motor).at(-1) ?? 'AFTER');
  const [evento, setEvento] = useState(EVENTOS[0] ?? 'INSERT');
  const tipos = useId();
  const palabra = palabras(motor);
  const conParametros = clase === 'funcion' || clase === 'procedimiento';
  const faltaTabla = !tablas.length && (clase === 'trigger' || motor === 'mongodb');

  const cambiarParametro = (id: string, cambio: { nombre?: string; tipo?: string }) =>
    setDatos((d) => ({
      ...d,
      parametros: d.parametros.map((p) => (p.id === id ? { ...p, ...cambio } : p)),
    }));

  const enviar = () => {
    const id = crearId();
    const suyo = nombre.trim();
    if (clase === 'vista' && tabla) {
      const { x, y, ...vista } = vistaNueva(contenido, tabla, { x: 0, y: 0 });
      crear({ ...vista, ...(suyo && { nombre: suyo }) });
      return;
    }
    if (motor === 'mongodb') return;
    const final = suyo || nombreDeObjeto(contenido, sinAcentos(nombreClase(clase)));
    if (clase === 'vista') {
      crear({ id, clase, nombre: final, sql: `CREATE VIEW ${NOMBRAR[motor](final)} AS\nSELECT ` });
      return;
    }
    const sql = esqueleto(motor, clase, {
      ...datos,
      nombre: final,
      tabla: tablas.find((t) => t.id === tabla)?.nombre ?? '',
      momento,
      evento,
    });
    crear({ id, clase, nombre: final, sql });
  };

  return (
    <Dialogo
      titulo={motor === 'mongodb' ? tr('Nueva vista') : tr('Nuevo objeto')}
      ancho
      cerrar={cerrar}
    >
      <form
        className="formulario"
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        {clases.length > 1 && (
          <fieldset className="clases-objeto">
            <legend className="oculto">{tr('Qué quieres crear')}</legend>
            {clases.map((x) => {
              const Icono = ICONO_OBJETO[x];
              return (
                <label key={x}>
                  <input
                    type="radio"
                    name="clase"
                    checked={clase === x}
                    onChange={() => setClase(x)}
                  />
                  <Icono />
                  <span>
                    <strong>{nombreClase(x)}</strong>
                    <small>{tr(PARA_QUE[x])}</small>
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
        <div className="en-fila">
          <label className="campo">
            <strong>{tr('Nombre')}</strong>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              placeholder={tr('Opcional: se puede cambiar después')}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </label>
          {(clase === 'vista' || clase === 'trigger') && tablas.length > 0 && (
            <label className="campo">
              <strong>
                {clase === 'vista'
                  ? tr('Lee de la {una}', { una: palabra.una })
                  : tr('Vigila la {una}', { una: palabra.una })}
              </strong>
              <select value={tabla} onChange={(e) => setTabla(e.target.value)}>
                {tablas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre || tr('Sin nombre')}
                  </option>
                ))}
              </select>
            </label>
          )}
          {clase === 'funcion' && (
            <label className="campo">
              <strong>{tr('Devuelve')}</strong>
              <input
                type="text"
                list={tipos}
                autoComplete="off"
                spellCheck={false}
                value={datos.devuelve}
                onChange={(e) => setDatos({ ...datos, devuelve: e.target.value })}
              />
            </label>
          )}
        </div>
        {clase === 'trigger' && !faltaTabla && (
          <div className="en-fila">
            <label className="campo">
              <strong>{tr('Se ejecuta')}</strong>
              <select
                value={momento}
                onChange={(e) => setMomento(e.target.value as typeof momento)}
              >
                {momentosDe(motor).map((x) => (
                  <option key={x} value={x}>
                    {x === 'BEFORE' ? tr('Antes de guardar') : tr('Después de guardar')} ({x})
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <strong>{tr('Cuando se')}</strong>
              <select value={evento} onChange={(e) => setEvento(e.target.value as typeof evento)}>
                {EVENTOS.map((x) => (
                  <option key={x} value={x}>
                    {
                      {
                        INSERT: tr('agrega una fila'),
                        UPDATE: tr('cambia una fila'),
                        DELETE: tr('borra una fila'),
                      }[x]
                    }{' '}
                    ({x})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {conParametros && (
          <fieldset className="parametros">
            <legend>{tr('Parámetros')}</legend>
            {datos.parametros.map((p) => (
              <div key={p.id}>
                <input
                  type="text"
                  aria-label={tr('Nombre del parámetro')}
                  placeholder={tr('nombre')}
                  autoComplete="off"
                  spellCheck={false}
                  // biome-ignore lint/a11y/noAutofocus: se acaba de agregar para escribirlo.
                  autoFocus
                  value={p.nombre}
                  onChange={(e) => cambiarParametro(p.id, { nombre: e.target.value })}
                />
                <input
                  type="text"
                  aria-label={tr('Tipo del parámetro')}
                  list={tipos}
                  autoComplete="off"
                  spellCheck={false}
                  value={p.tipo}
                  onChange={(e) => cambiarParametro(p.id, { tipo: e.target.value })}
                />
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Quitar el parámetro')}
                  onClick={() =>
                    setDatos({ ...datos, parametros: datos.parametros.filter((x) => x !== p) })
                  }
                >
                  <X />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="boton boton-suave"
              onClick={() =>
                setDatos({
                  ...datos,
                  parametros: [
                    ...datos.parametros,
                    { id: crearId(), nombre: '', tipo: tipoDeParametro(motor) },
                  ],
                })
              }
            >
              <Plus />
              {tr('Agregar parámetro')}
            </button>
          </fieldset>
        )}
        <datalist id={tipos}>
          {tiposDeParametro(motor).map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        {faltaTabla && (
          <p className="nota">{tr('Primero crea una {una}.', { una: palabra.una })}</p>
        )}
        <div className="acciones">
          <button type="submit" className="boton boton-principal" disabled={faltaTabla}>
            {tr('Crear')}
          </button>
          <button type="button" className="boton" onClick={cerrar}>
            {tr('Cancelar')}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
