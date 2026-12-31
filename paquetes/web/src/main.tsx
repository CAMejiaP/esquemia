import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import { App } from './App.tsx';
import { EN_DEMO } from './api.ts';
import './estilos.css';
import { iniciarIdioma, useIdioma } from './idioma.tsx';
import { aplicarTema } from './tema.ts';

aplicarTema();
if (EN_DEMO) await (await import('./demo/aislar.ts')).aislar();
await iniciarIdioma();

/** Al cambiar de idioma se dibuja todo de nuevo: así los textos se leen con `tr`, sin más. */
const Raiz = () => <App key={useIdioma()} />;

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('Falta el elemento #raiz');
createRoot(raiz).render(
  <StrictMode>
    <Raiz />
  </StrictMode>,
);
