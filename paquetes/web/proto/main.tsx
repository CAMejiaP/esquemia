import type { EstadoSesion } from '@esquemia/nucleo';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, Navigate, Outlet, RouterProvider } from 'react-router';
import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import { Marco, MarcoAcceso } from '../src/componentes/Marco.tsx';
import '../src/estilos.css';
import './proto.css';
import { iniciarIdioma, useIdioma } from '../src/idioma.tsx';
import { Registro } from '../src/paginas/Acceso.tsx';
import { Administracion } from '../src/paginas/Administracion.tsx';
import { Perfil } from '../src/paginas/Perfil.tsx';
import { cambiar, leerEstado, Preparar, reiniciar } from '../src/paginas/Preparar.tsx';
import { Proyectos } from '../src/paginas/Proyectos.tsx';
import { ProveedorSesion, useSesion } from '../src/sesion.tsx';
import { aplicarTema } from '../src/tema.ts';

const ejemplo = { id: 1, nombre: 'César', correo: 'cesar@ejemplo.com', esAdministrador: true, conectaBases: true, conContrasena: true, enDirectorio: false };
let usuario: EstadoSesion['usuario'] = null;
const responder = (ruta: string, metodo: string, cuerpo: Record<string, string & boolean>) => {
  const e = leerEstado();
  if (metodo === 'GET')
    return {
      '/sesion': { usuario, registroAbierto: !usuario || e.registro, hayCuentas: !!usuario, hayServidorCorreo: e.correo, hayDirectorio: false, motoresDePrueba: [] },
      '/proyectos': [],
      '/administracion': {
        cuentas: [{ ...ejemplo, ...usuario, correoVerificado: true, fechaCreacion: new Date().toISOString(), proyectos: 0, administraPorGrupo: false, conectaPorGrupo: false, unicaAdministradora: true, conexiones: 0 }],
        ajustes: { registroAbierto: e.registro, verificarCorreo: e.confirmar },
        hayServidorCorreo: e.correo,
      },
    }[ruta];
  if (ruta === '/cuenta' && metodo === 'POST') {
    usuario = { ...ejemplo, nombre: cuerpo.nombre?.trim() || ejemplo.nombre, correo: cuerpo.correo?.trim() || ejemplo.correo };
    return { porConfirmar: false };
  }
  if (ruta === '/sesion' && metodo === 'DELETE') {
    usuario = null;
    reiniciar();
    return {};
  }
  if (ruta === '/administracion/ajustes') {
    cambiar({ registro: cuerpo.registroAbierto, confirmar: cuerpo.verificarCorreo });
    return {};
  }
  return undefined;
};
window.fetch = async (url, o) => {
  const r = responder(String(url).replace(/^\/api/, ''), o?.method ?? 'GET', o?.body ? JSON.parse(String(o.body)) : {});
  return r
    ? new Response(JSON.stringify(r))
    : new Response(JSON.stringify({ error: 'Es un prototipo: esto no funciona aquí.' }), { status: 400 });
};

const LUGARES = [
  ['/registro', 'Crear la cuenta'],
  ['/preparar', 'Preparar'],
  ['/', 'Proyectos'],
  ['/administracion', 'Administración'],
] as const;

/** Escribe en cada campo vacío su ejemplo, como si lo hiciera una persona. */
function rellenar() {
  const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  const valores: Record<string, string> = { nombre: 'César', correo: 'cesar@ejemplo.com' };
  for (const i of document.querySelectorAll<HTMLInputElement>('#raiz form input')) {
    if (i.value || /radio|checkbox/.test(i.type) || i.closest('details:not([open])')) continue;
    poner?.call(i, i.type === 'password' ? 'clave-de-ejemplo' : (valores[i.name] ?? i.placeholder));
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function Barra() {
  const [aqui, setAqui] = useState('/registro');
  rutas.subscribe((s) => setAqui(s.location.pathname));
  return (
    <div className="proto">
      <strong>Prototipo</strong>
      <nav aria-label="Pantallas del prototipo">
        {LUGARES.map(([ruta, nombre]) => (
          <button
            key={ruta}
            type="button"
            aria-current={aqui === ruta || undefined}
            onClick={async () => {
              usuario = ruta === '/registro' ? null : (usuario ?? { ...ejemplo });
              if (ruta === '/registro') reiniciar();
              if (ruta === '/preparar') cambiar({ paso: 0 });
              await actualizarSesion?.();
              rutas.navigate(ruta);
            }}
          >
            {nombre}
          </button>
        ))}
      </nav>
      <button type="button" className="proto-rellenar" onClick={rellenar}>
        Rellenar con un ejemplo
      </button>
    </div>
  );
}

let actualizarSesion: (() => Promise<void>) | undefined;
function Dentro() {
  const { usuario: u, actualizar } = useSesion();
  actualizarSesion = actualizar;
  return <Outlet key={u ? 1 : 0} />;
}
const ConSesion = () => (useSesion().usuario ? <Outlet /> : <Navigate to="/registro" replace />);
const SinSesion = () => (useSesion().usuario ? <Navigate to="/preparar" replace /> : <Outlet />);

const rutas = createMemoryRouter(
  [
    {
      element: (
        <ProveedorSesion>
          <Dentro />
        </ProveedorSesion>
      ),
      children: [
        { element: <SinSesion />, children: [{ element: <MarcoAcceso />, children: [{ path: '/registro', element: <Registro /> }] }] },
        {
          element: <ConSesion />,
          children: [
            { path: '/preparar', element: <Preparar /> },
            {
              element: <Marco />,
              children: [
                { path: '/', element: <Proyectos /> },
                { path: '/administracion', element: <Administracion /> },
                { path: '/perfil', element: <Perfil /> },
              ],
            },
          ],
        },
        { path: '*', element: <Navigate to="/" replace /> },
      ],
    },
  ],
  { initialEntries: ['/registro'] },
);

const App = () => <RouterProvider key={useIdioma()} router={rutas} />;
aplicarTema();
iniciarIdioma().then(() => {
  createRoot(document.getElementById('proto') as HTMLElement).render(<Barra />);
  createRoot(document.getElementById('raiz') as HTMLElement).render(<App />);
});
