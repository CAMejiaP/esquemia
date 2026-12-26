import {
  type ClaseObjeto,
  clasesDe,
  crearId,
  esqueleto,
  type Frase,
  momentosDe,
  NOMBRAR,
  nombreClase,
  nombreDeObjeto,
  type Objeto,
  sinAcentos,
  tipoDeParametro,
  tr,
  vistaNueva,
} from '@esquemia/nucleo';
import { useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ICONO_OBJETO, PARA_QUE } from './clases.ts';
import { palabras, useEditor } from './contexto.ts';

interface Props {
  /** La que se pidió. */
  inicial: ClaseObjeto;
  cerrar: () => void;
  crear: (objeto: Omit<Objeto, 'x' | 'y'>) => void;
}

const LO_DEMAS: Record<ClaseObjeto, Frase> = {
  vista: 'De dónde lee y qué muestra se elige en el siguiente paso, al lado del código.',
  funcion: 'Los parámetros y lo que devuelve se ponen en el siguiente paso, al lado del código.',
  procedimiento: 'Los parámetros se ponen en el siguiente paso, al lado del código.',
  trigger: 'La tabla y cuándo se ejecuta se eligen en el siguiente paso, al lado del código.',
};

/** Lo justo para empezar: después se arma o se escribe lo que hace. */
export function NuevoObjeto({ inicial, cerrar, crear }: Props) {
  const { motor, contenido } = useEditor();
  const { tablas } = contenido;
  const clases = clasesDe(motor);
  const [clase, setClase] = useState(inicial);
  const [nombre, setNombre] = useState('');
  const faltaTabla = !tablas.length && (clase === 'trigger' || motor === 'mongodb');

  const enviar = () => {
    const suyo = nombre.trim();
    const [tabla] = tablas;
    if (clase === 'vista' && tabla) {
      const { x, y, ...vista } = vistaNueva(contenido, tabla.id, { x: 0, y: 0 });
      crear({ ...vista, ...(suyo && { nombre: suyo }) });
      return;
    }
    if (motor === 'mongodb') return;
    const final = suyo || nombreDeObjeto(contenido, sinAcentos(nombreClase(clase)));
    const sql =
      clase === 'vista'
        ? `CREATE VIEW ${NOMBRAR[motor](final)} AS\nSELECT `
        : esqueleto(motor, clase, {
            nombre: final,
            tabla: tabla?.nombre ?? '',
            parametros: [],
            devuelve: tipoDeParametro(motor),
            momento: momentosDe(motor).includes('AFTER') ? 'AFTER' : 'BEFORE',
            evento: 'INSERT',
          });
    crear({ id: crearId(), clase, nombre: final, sql });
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
        {faltaTabla && (
          <p className="nota">{tr('Primero crea una {una}.', { una: palabras(motor).una })}</p>
        )}
        {!faltaTabla && <p className="nota">{tr(LO_DEMAS[clase])}</p>}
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
