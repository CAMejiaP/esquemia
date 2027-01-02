import { type Proyecto, type ResumenDiagrama, sinAcentos, tr } from '@esquemia/nucleo';
import { FileDown, Pencil, Plus, ShieldCheck, Table2, Trash2, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { avisoCorto, avisoLargo } from '../componentes/avisoBase.ts';
import { Busqueda } from '../componentes/Busqueda.tsx';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Menu, MenuDe } from '../componentes/Menu.tsx';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { type Medidas, Paginas } from '../componentes/Paginas.tsx';
import { esSinAcceso, SinAcceso } from '../componentes/SinAcceso.tsx';
import { Vacio } from '../componentes/Vacio.tsx';
import { palabras } from '../editor/contexto.ts';
import { fecha, haceCuanto } from '../fecha.ts';
import { useSesion } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';
import { Bases } from './Bases.tsx';
import { CambiarProyecto } from './CambiarProyecto.tsx';
import { Compartir } from './Compartir.tsx';
import { cuantosDiagramas, DialogoProyecto, OpcionesProyecto } from './DialogoProyecto.tsx';
import { ImportarDiagrama } from './ImportarDiagrama.tsx';
import { NuevoDiagrama } from './NuevoDiagrama.tsx';
import { Propuestas } from './Propuestas.tsx';

type Abierto =
  | { tipo: 'editar' | 'borrar' | 'compartir' | 'salir' | 'importar' }
  | { tipo: 'crear'; conexion?: number }
  | { tipo: 'renombrar' | 'quitar'; diagrama: ResumenDiagrama };

const cuantas = ({ motor, tablas: n }: ResumenDiagrama) => {
  const { una, varias } = palabras(motor);
  return `${n} ${n === 1 ? una : varias}`;
};

const MEDIDAS: Medidas = { ancho: 19.3, alto: 10.4, hueco: 0.86, minimo: 2 };

/** Cada proyecto empieza de cero: sin la búsqueda ni la página del anterior. */
export function PaginaProyecto() {
  const { id } = useParams();
  return <Contenido key={id} id={Number(id)} />;
}

function Contenido({ id }: { id: number }) {
  const ruta = `/proyectos/${id}`;
  const { datos: proyecto, error, recargar } = useDatos<Proyecto>(ruta);
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const navegar = useNavigate();
  const [parametros] = useSearchParams();
  const { conexiones } = useSesion();
  const pedida = parametros.get('ver');
  const ver = EN_DEMO || (pedida === 'bases' && !conexiones) ? null : pedida;
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(0);
  const cerrar = () => setAbierto(null);
  const terminar = async () => {
    await recargar();
    cerrar();
  };

  if (error && esSinAcceso(error)) return <SinAcceso />;
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!proyecto) return null;

  const esDueno = proyecto.rol === 'dueno';
  const puedeEditar = proyecto.rol !== 'lector';

  const buscado = sinAcentos(texto.trim());
  const visibles = proyecto.diagramas.filter((d) =>
    sinAcentos(`${d.nombre} ${marcaMotor(d.motor)}`).includes(buscado),
  );

  const pestanas = !EN_DEMO && (
    <nav className="pestanas" aria-label={tr('Partes del proyecto')}>
      <Link
        to={`/proyectos/${id}`}
        replace
        aria-current={ver === 'bases' || ver === 'propuestas' ? undefined : 'page'}
      >
        {tr('Diagramas')} <small>{proyecto.diagramas.length}</small>
      </Link>
      {conexiones && (
        <Link
          to={`/proyectos/${id}?ver=bases`}
          replace
          aria-current={ver === 'bases' ? 'page' : undefined}
        >
          {tr('Bases')} <small>{proyecto.bases.length}</small>
        </Link>
      )}
      <Link
        to={`/proyectos/${id}?ver=propuestas`}
        replace
        aria-current={ver === 'propuestas' ? 'page' : undefined}
      >
        {tr('Propuestas')} <small>{proyecto.propuestas.abiertas}</small>
        {proyecto.propuestas.teTocan > 0 && (
          <span className="insignia te-toca">
            {tr('Te tocan {n}', { n: proyecto.propuestas.teTocan })}
          </span>
        )}
      </Link>
    </nav>
  );

  const crear = puedeEditar && (
    <>
      <button type="button" className="boton" onClick={() => setAbierto({ tipo: 'importar' })}>
        <FileDown />
        {tr('Importar')}
      </button>
      <button
        type="button"
        className="boton boton-principal"
        onClick={() => setAbierto({ tipo: 'crear' })}
      >
        <Plus />
        {tr('Nuevo diagrama')}
      </button>
    </>
  );

  return (
    <>
      <div className="barra-lista">
        <Link to="/" className="miga">
          {tr('Proyectos')}
        </Link>
        <span className="tenue" aria-hidden="true">
          /
        </span>
        <h1 title={proyecto.descripcion || undefined}>{proyecto.nombre}</h1>
        <CambiarProyecto actual={proyecto.id} />
        <div className="al-final">
          {!esDueno && (
            <small className="compartido">
              <Users aria-hidden="true" />
              {tr('Proyecto de {dueno}. {resto}', {
                dueno: proyecto.dueno,
                resto: puedeEditar ? tr('Puedes editarlo.') : tr('Solo puedes verlo.'),
              })}
            </small>
          )}
          {esDueno && !EN_DEMO && (
            <button
              type="button"
              className="boton"
              onClick={() => setAbierto({ tipo: 'compartir' })}
            >
              <UserPlus />
              {tr('Compartir')}
              {proyecto.miembros > 0 && <small>{proyecto.miembros}</small>}
            </button>
          )}
          <Menu etiqueta={tr('Opciones del proyecto')}>
            <OpcionesProyecto proyecto={proyecto} elegir={(tipo) => setAbierto({ tipo })} />
          </Menu>
          {crear && (
            <>
              <span className="separador" />
              {crear}
            </>
          )}
        </div>
      </div>
      {proyecto.descripcion && <p className="nota">{proyecto.descripcion}</p>}

      {ver === 'propuestas' ? (
        <Propuestas proyecto={proyecto} pestanas={pestanas} />
      ) : ver === 'bases' ? (
        <Bases
          proyecto={proyecto}
          pestanas={pestanas}
          recargarProyecto={recargar}
          crearDiagrama={(conexion) => setAbierto({ tipo: 'crear', conexion })}
        />
      ) : (
        <>
          <div className="barra-lista">
            {pestanas}
            {proyecto.diagramas.length > 0 && (
              <Busqueda
                etiqueta={tr('Buscar diagrama o motor')}
                valor={texto}
                cambiar={(x) => {
                  setTexto(x);
                  setPagina(0);
                }}
              />
            )}
          </div>
          {proyecto.diagramas.length === 0 && (
            <Vacio icono={Table2} titulo={tr('Este proyecto no tiene diagramas')}>
              {puedeEditar
                ? tr('Crea uno nuevo, o importa el script de una base que ya tienes.')
                : tr('Cuando alguien agregue uno, lo verás aquí.')}
            </Vacio>
          )}
          {proyecto.diagramas.length > 0 &&
            (visibles.length ? (
              <Paginas
                lista={visibles}
                nombre={tr('Diagramas')}
                clase="tarjetas"
                medidas={MEDIDAS}
                total={cuantosDiagramas(visibles.length)}
                pagina={pagina}
                irA={setPagina}
              >
                {(d) => (
                  <li key={d.id} className="tarjeta tarjeta-diagrama">
                    <Miniatura datos={d.miniatura} />
                    {d.aviso && (
                      <span
                        className="insignia aviso-base"
                        data-clase={d.aviso.clase}
                        title={avisoLargo(d.aviso)}
                      >
                        {avisoCorto(d.aviso)}
                      </span>
                    )}
                    <IconoMotor motor={d.motor} />
                    <div className="tarjeta-texto">
                      <Link to={`/diagramas/${d.id}`}>{d.nombre}</Link>
                      <small title={`${marcaMotor(d.motor)}, ${fecha(d.fechaModificacion)}`}>
                        {`${cuantas(d)}, ${haceCuanto(d.fechaModificacion)}`}
                        {d.protegido && (
                          <ShieldCheck
                            className="con-revision"
                            role="img"
                            aria-label={tr('Sus cambios necesitan aprobación')}
                          />
                        )}
                      </small>
                    </div>
                    {puedeEditar && (
                      <MenuDe nombre={d.nombre}>
                        <button
                          type="button"
                          onClick={() => setAbierto({ tipo: 'renombrar', diagrama: d })}
                        >
                          <Pencil />
                          {tr('Renombrar')}
                        </button>
                        {esDueno && (
                          <button
                            type="button"
                            onClick={() => setAbierto({ tipo: 'quitar', diagrama: d })}
                          >
                            <Trash2 />
                            {tr('Borrar')}
                          </button>
                        )}
                      </MenuDe>
                    )}
                  </li>
                )}
              </Paginas>
            ) : (
              <p className="sin-resultados" role="status">
                {tr('No hay diagramas con esa búsqueda.')}
              </p>
            ))}
        </>
      )}

      {abierto?.tipo === 'crear' && (
        <NuevoDiagrama proyecto={proyecto} conexion={abierto.conexion} cerrar={cerrar} />
      )}
      {abierto?.tipo === 'importar' && <ImportarDiagrama proyecto={proyecto.id} cerrar={cerrar} />}
      {abierto?.tipo === 'compartir' && <Compartir proyecto={proyecto} cerrar={terminar} />}
      {(abierto?.tipo === 'salir' || abierto?.tipo === 'editar' || abierto?.tipo === 'borrar') && (
        <DialogoProyecto
          que={abierto.tipo}
          proyecto={proyecto}
          cerrar={cerrar}
          alCambiar={terminar}
          alPerder={async () => navegar('/', { replace: true })}
        />
      )}
      {abierto?.tipo === 'renombrar' && (
        <Dialogo titulo={tr('Renombrar diagrama')} cerrar={cerrar}>
          <Formulario
            boton={tr('Guardar')}
            cancelar={cerrar}
            enviar={async (campos) => {
              await pedir('PUT', `/diagramas/${abierto.diagrama.id}`, campos);
              await terminar();
            }}
          >
            <Campo
              name="nombre"
              etiqueta={tr('Nombre')}
              defaultValue={abierto.diagrama.nombre}
              autoFocus
            />
          </Formulario>
        </Dialogo>
      )}
      {abierto?.tipo === 'quitar' && (
        <Dialogo
          titulo={tr('¿Borrar {nombre}?', { nombre: abierto.diagrama.nombre })}
          cerrar={cerrar}
        >
          <p>{tr('No se puede deshacer.')}</p>
          <Formulario
            boton={tr('Borrar diagrama')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `/diagramas/${abierto.diagrama.id}`);
              await terminar();
            }}
          />
        </Dialogo>
      )}
    </>
  );
}
