import { idiomaActual, tr } from '@esquemia/nucleo';
import { useContext, useEffect, useRef, useState } from 'react';
import { useSesion } from '../sesion.tsx';
import { leerTema } from '../tema.ts';
import { ErrorDe } from './Formulario.tsx';

const GUION = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface Turnstile {
  render(donde: HTMLElement, opciones: Record<string, unknown>): string | undefined;
  reset(cual: string): void;
  remove(cual: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let cargando: Promise<Turnstile> | null = null;

function cargar(): Promise<Turnstile> {
  cargando ??= new Promise<Turnstile>((listo, fallar) => {
    const guion = document.createElement('script');
    guion.src = GUION;
    guion.onload = () => (window.turnstile ? listo(window.turnstile) : fallar(new Error()));
    guion.onerror = () => {
      guion.remove();
      fallar(new Error());
    };
    document.head.append(guion);
  }).catch((error) => {
    // Se vuelve a intentar la próxima vez que se abra el formulario.
    cargando = null;
    throw error;
  });
  return cargando;
}

/** Lo que comprueba que es una persona. No sale si la instalación no lo usa. */
export function PruebaRobot() {
  const { turnstile: sitio } = useSesion();
  const error = useContext(ErrorDe);
  const donde = useRef<HTMLDivElement>(null);
  const cual = useRef<string>(undefined);
  const [ficha, setFicha] = useState('');
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!sitio) return;
    let vivo = true;
    cargar().then(
      (turnstile) => {
        if (!vivo || !donde.current) return;
        const tema = leerTema();
        cual.current = turnstile.render(donde.current, {
          sitekey: sitio,
          theme: tema === 'sistema' ? 'auto' : tema === 'claro' ? 'light' : 'dark',
          language: idiomaActual(),
          size: 'flexible',
          'response-field': false,
          callback: (nueva: string) => {
            setFicha(nueva);
            setFallo(false);
          },
          'expired-callback': () => setFicha(''),
          'error-callback': () => {
            setFicha('');
            setFallo(true);
          },
        });
      },
      () => vivo && setFallo(true),
    );
    return () => {
      vivo = false;
      if (cual.current) window.turnstile?.remove(cual.current);
      cual.current = undefined;
    };
  }, [sitio]);

  // Cada ficha sirve una vez: tras cualquier error del formulario hace falta otra.
  useEffect(() => {
    if (!error || !cual.current) return;
    setFicha('');
    window.turnstile?.reset(cual.current);
  }, [error]);

  if (!sitio) return null;
  return (
    <div className="campo">
      <div ref={donde} />
      <input type="hidden" name="robot" value={ficha} />
      {fallo && (
        <small className="error" role="alert">
          {tr(
            'No se pudo cargar la comprobación de Cloudflare. Revisa si algo la bloquea, y recarga la página.',
          )}
        </small>
      )}
    </div>
  );
}
