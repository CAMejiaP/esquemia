import { type Proyecto, type ResumenDiagrama, sinAcentos, tr } from '@esquemia/nucleo';
import {
  ChevronRight,
  Database,
  FolderOpen,
  GitPullRequestArrow,
  LogOut,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Workflow,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { EN_DEMO, pedir } from '../api.ts';
import { avisoCorto, avisoLargo } from '../componentes/avisoBase.ts';
import { Busqueda } from '../componentes/Busqueda.tsx';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { Miniatura } from '../componentes/Miniatura.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';
import { type Medidas, Paginas } from '../componentes/Paginas.tsx';
import { palabras } from '../editor/contexto.ts';
import { fecha, haceCuanto } from '../fecha.ts';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';
import { Bases } from './Bases.tsx';
import { CambiarProyecto } from './CambiarProyecto.tsx';
import { Compartir } from './Compartir.tsx';
import { NuevoDiagrama } from './NuevoDiagrama.tsx';
import { Propuestas } from './Propuestas.tsx';

type Abierto =
  | { tipo: 'editar' | 'borrar' | 'compartir' | 'salir' }
  | { tipo: 'crear'; conexion?: number }
  | { tipo: 'renombrar' | 'quitar'; diagrama: ResumenDiagrama };

const cuantas = ({ motor, tablas: n }: ResumenDiagrama) => {
  const { una, varias } = palabras(motor);
  return `${n} ${n === 1 ? una : varias}`;
};

const MEDIDAS: Medidas = { ancho: 16, alto: 9.2, hueco: 0.8, minimo: 2 };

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
  const usuario = useUsuario();
  const [parametros] = useSearchParams();
  const ver = EN_DEMO ? null : parametros.get('ver');
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(0);
  const cerrar = () => setAbierto(null);
  const terminar = async () => {
    await recargar();
    cerrar();
  };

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
        <Workflow aria-hidden="true" />
        {tr('Diagramas')} <small>{proyecto.diagramas.length}</small>
      </Link>
      <Link
        to={`/proyectos/${id}?ver=bases`}
        replace
        aria-current={ver === 'bases' ? 'page' : undefined}
      >
        <Database aria-hidden="true" />
        {tr('Bases')} <small>{proyecto.bases.length}</small>
      </Link>
      <Link
        to={`/proyectos/${id}?ver=propuestas`}
        replace
        aria-current={ver === 'propuestas' ? 'page' : undefined}
      >
        <GitPullRequestArrow aria-hidden="true" />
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
    <button
      type="button"
      className="boton boton-principal"
      onClick={() => setAbierto({ tipo: 'crear' })}
    >
      <Plus />
      {tr('Nuevo diagrama')}
    </button>
  );

  return (
    <>
      <div className="encabezado">
        <div>
          <p className="migas">
            <Link to="/">{tr('Proyectos')}</Link>
            <ChevronRight aria-hidden="true" />
          </p>
          <div className="titulo-proyecto">
            <FolderOpen aria-hidden="true" />
            <h1>{proyecto.nombre}</h1>
            <CambiarProyecto actual={proyecto.id} />
          </div>
          {proyecto.descripcion && <p className="tenue">{proyecto.descripcion}</p>}
          {!esDueno && (
            <p className="tenue compartido">
              <Users aria-hidden="true" />
              {tr('Proyecto de {dueno}. {resto}', {
                dueno: proyecto.dueno,
                resto: puedeEditar ? tr('Puedes editarlo.') : tr('Solo puedes verlo.'),
              })}
            </p>
          )}
        </div>
        <div className="acciones">
          {esDueno ? (
            <>
              {!EN_DEMO && (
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
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Editar proyecto')}
                title={tr('Editar proyecto')}
                onClick={() => setAbierto({ tipo: 'editar' })}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Borrar proyecto')}
                title={tr('Borrar proyecto')}
                onClick={() => setAbierto({ tipo: 'borrar' })}
              >
                <Trash2 />
              </button>
            </>
          ) : (
            <button type="button" className="boton" onClick={() => setAbierto({ tipo: 'salir' })}>
              <LogOut />
              {tr('Salir del proyecto')}
            </button>
          )}
        </div>
      </div>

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
              <>
                <Busqueda
                  etiqueta={tr('Buscar diagrama o motor')}
                  valor={texto}
                  cambiar={(x) => {
                    setTexto(x);
                    setPagina(0);
                  }}
                />
                {crear}
              </>
            )}
          </div>
          {proyecto.diagramas.length === 0 && (
            <div className="vacio">
              <Miniatura datos={null} />
              <h2>{tr('Este proyecto no tiene diagramas')}</h2>
              {puedeEditar && <p>{tr('Empieza en blanco o con un ejemplo que puedas cambiar.')}</p>}
              {crear}
            </div>
          )}
          {proyecto.diagramas.length > 0 &&
            (visibles.length ? (
              <Paginas
                lista={visibles}
                nombre={tr('Diagramas')}
                clase="tarjetas"
                medidas={MEDIDAS}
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
                      <small
                        title={`${fecha(d.fechaModificacion)} (${haceCuanto(d.fechaModificacion)})`}
                      >
                        {`${marcaMotor(d.motor)} · ${cuantas(d)}`}
                        {d.protegido && (
                          <ShieldCheck
                            className="con-revision"
                            role="img"
                            aria-label={tr('Sus cambios necesitan aprobación')}
                          />
                        )}
                      </small>
                    </div>
                    <div className="tarjeta-acciones">
                      {puedeEditar && (
                        <button
                          type="button"
                          className="boton-icono"
                          aria-label={tr('Renombrar {nombre}', { nombre: d.nombre })}
                          title={tr('Renombrar')}
                          onClick={() => setAbierto({ tipo: 'renombrar', diagrama: d })}
                        >
                          <Pencil />
                        </button>
                      )}
                      {esDueno && (
                        <button
                          type="button"
                          className="boton-icono"
                          aria-label={tr('Borrar {nombre}', { nombre: d.nombre })}
                          title={tr('Borrar')}
                          onClick={() => setAbierto({ tipo: 'quitar', diagrama: d })}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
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
      {abierto?.tipo === 'compartir' && <Compartir proyecto={proyecto} cerrar={terminar} />}
      {abierto?.tipo === 'salir' && (
        <Dialogo titulo={tr('¿Salir de {nombre}?', { nombre: proyecto.nombre })} cerrar={cerrar}>
          <p>
            {tr('Dejas de ver sus diagramas. Para volver, {dueno} tiene que invitarte otra vez.', {
              dueno: proyecto.dueno,
            })}
          </p>
          <Formulario
            boton={tr('Salir del proyecto')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `${ruta}/miembros/${usuario.id}`);
              navegar('/', { replace: true });
            }}
          />
        </Dialogo>
      )}
      {abierto?.tipo === 'editar' && (
        <Dialogo titulo={tr('Editar proyecto')} cerrar={cerrar}>
          <Formulario
            boton={tr('Guardar')}
            cancelar={cerrar}
            enviar={async (campos) => {
              await pedir('PUT', ruta, campos);
              await terminar();
            }}
          >
            <Campo name="nombre" etiqueta={tr('Nombre')} defaultValue={proyecto.nombre} autoFocus />
            <Campo
              name="descripcion"
              etiqueta={tr('Descripción (opcional)')}
              defaultValue={proyecto.descripcion}
            />
          </Formulario>
        </Dialogo>
      )}
      {abierto?.tipo === 'borrar' && (
        <Dialogo titulo={tr('¿Borrar {nombre}?', { nombre: proyecto.nombre })} cerrar={cerrar}>
          <p>
            {proyecto.miembros > 0
              ? tr(
                  'Se borran también sus diagramas, y lo pierden las personas con quienes lo compartes. No se puede deshacer.',
                )
              : tr('Se borran también sus diagramas. No se puede deshacer.')}
          </p>
          <Formulario
            boton={tr('Borrar proyecto')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', ruta);
              navegar('/', { replace: true });
            }}
          />
        </Dialogo>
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
