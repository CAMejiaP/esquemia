import type { Revisado } from '@esquemia/nucleo/revisar';
import { useCallback, useState } from 'react';

/** Los avisos que la persona dijo que no son un error. Se quedan en este navegador. */
const CLAVE = 'esquemia-no-es-error';
const MAXIMO = 500;

const leer = (): string[] => {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? '[]');
    return Array.isArray(guardado) ? guardado : [];
  } catch {
    return [];
  }
};

/** Con el texto de la línea y no con su número: si la línea cambia, el aviso vuelve. */
const marca = (diagrama: number, objeto: string, sql: string, x: Revisado) =>
  [diagrama, objeto, x.que, sql.split('\n')[x.linea - 1]?.trim() ?? ''].join('\u0000');

/** Los que ya se quitaron de un objeto. */
export function leerDescartados(diagrama: number, objeto: string, sql: string) {
  const lista = leer();
  return (x: Revisado) => lista.includes(marca(diagrama, objeto, sql, x));
}

export function useDescartados(diagrama: number, objeto: string, sql: string) {
  const [lista, setLista] = useState(leer);
  const cambiar = useCallback((hacer: (antes: string[]) => string[]) => {
    const nueva = hacer(leer()).slice(-MAXIMO);
    setLista(nueva);
    try {
      localStorage.setItem(CLAVE, JSON.stringify(nueva));
    } catch {
      // Sin sitio donde guardarlo, vale hasta que se cierre la página.
    }
  }, []);
  return {
    descartado: (x: Revisado) => lista.includes(marca(diagrama, objeto, sql, x)),
    descartar: (x: Revisado) => cambiar((antes) => [...antes, marca(diagrama, objeto, sql, x)]),
    recuperar: () =>
      cambiar((antes) => antes.filter((x) => !x.startsWith(`${diagrama}\u0000${objeto}\u0000`))),
  };
}
