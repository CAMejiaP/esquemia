import { conPruebaRobot } from '@esquemia/nucleo';
import { lazy, Suspense, useEffect } from 'react';
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import { EN_DEMO } from './api.ts';
import { Marco, MarcoAcceso } from './componentes/Marco.tsx';
import { IrSolo } from './demo/IrSolo.tsx';
import { MarcoDemo } from './demo/MarcoDemo.tsx';
import { Confirmar, Entrar, Recuperar, Registro, Restablecer } from './paginas/Acceso.tsx';
import { Administracion } from './paginas/Administracion.tsx';
import { Perfil } from './paginas/Perfil.tsx';
import { Preparar } from './paginas/Preparar.tsx';
import { PaginaPrivacidad } from './paginas/Privacidad.tsx';
import { PaginaProyecto } from './paginas/Proyecto.tsx';
import { Proyectos } from './paginas/Proyectos.tsx';
import { FaltaTraer, PaginaTraer } from './paginas/Traer.tsx';
import { ProveedorSesion, useSesion } from './sesion.tsx';
import { alEntrar } from './traer.ts';
import { anotarVolver, olvidarVolver } from './volver.ts';

/** La página de la demo es un archivo suelto: no hay servidor que conozca otras direcciones. */
const Enrutador = EN_DEMO ? HashRouter : BrowserRouter;

const PaginaDiagrama = lazy(() => import('./paginas/Diagrama.tsx'));
const PaginaPropuesta = lazy(() => import('./paginas/Propuesta.tsx'));

const abiertaConPrueba = conPruebaRobot(location.pathname);

/** Lo que una página puede cargar se decide al abrirla: al entrar o salir de esas, se abre de nuevo. */
function AbrirEntera() {
  const { turnstile } = useSesion();
  const { pathname } = useLocation();
  const cambia = turnstile !== null && conPruebaRobot(pathname) !== abiertaConPrueba;
  useEffect(() => {
    if (cambia) location.reload();
  }, [cambia]);
  return cambia ? null : <Outlet />;
}

function ConSesion() {
  const { usuario, hayCuentas, porPreparar } = useSesion();
  const { pathname, search } = useLocation();
  const dentro = usuario !== null;
  // Ya se llegó, aquí o a otra página: no queda a dónde volver.
  useEffect(() => {
    if (dentro) olvidarVolver();
  }, [dentro]);
  // Antes de dibujar la entrada, que dice a dónde se irá después.
  if (!usuario) anotarVolver(pathname + search);
  if (!usuario) return <Navigate to={hayCuentas ? '/entrar' : '/registro'} replace />;
  if (porPreparar) return <Preparar />;
  return <Outlet />;
}

function SinSesion() {
  const { usuario, sinCuenta } = useSesion();
  return usuario ? <Navigate to={alEntrar(sinCuenta)} replace /> : <Outlet />;
}

export function App() {
  return (
    <Enrutador>
      <ProveedorSesion>
        <Routes>
          <Route element={<AbrirEntera />}>
            <Route element={<ConSesion />}>
              <Route
                element={
                  EN_DEMO ? (
                    <IrSolo>
                      <MarcoDemo />
                    </IrSolo>
                  ) : (
                    <Marco />
                  )
                }
              >
                <Route
                  index
                  element={
                    <>
                      {!EN_DEMO && <FaltaTraer />}
                      <Proyectos />
                    </>
                  }
                />
                <Route path="proyectos/:id" element={<PaginaProyecto />} />
                {!EN_DEMO && (
                  <>
                    <Route path="perfil" element={<Perfil />} />
                    <Route path="administracion" element={<Administracion />} />
                    <Route path="traer" element={<PaginaTraer />} />
                  </>
                )}
              </Route>
              <Route
                path="diagramas/:id"
                element={
                  <Suspense>
                    <PaginaDiagrama />
                  </Suspense>
                }
              />
              {!EN_DEMO && (
                <Route
                  path="propuestas/:id"
                  element={
                    <Suspense>
                      <PaginaPropuesta />
                    </Suspense>
                  }
                />
              )}
            </Route>
            {!EN_DEMO && (
              <Route element={<MarcoAcceso />}>
                <Route element={<SinSesion />}>
                  <Route path="entrar" element={<Entrar />} />
                  <Route path="registro" element={<Registro />} />
                </Route>
                <Route path="recuperar" element={<Recuperar />} />
                <Route path="restablecer" element={<Restablecer />} />
                <Route path="confirmar" element={<Confirmar />} />
                <Route path="privacidad" element={<PaginaPrivacidad />} />
              </Route>
            )}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ProveedorSesion>
    </Enrutador>
  );
}
