import { MAXIMO_TRAER } from '@esquemia/nucleo';
import { deDireccion, enDireccion, type Respuesta } from '../puente.ts';
import { enTransaccion } from './base.ts';
import { CUENTAS } from './cuentas.ts';
import { CLAVE_COPIA, listarLocales, paraTraer } from './llevar.ts';

/**
 * La versión con cuentas manda aquí a la persona, y de aquí vuelve con lo que pidió. Siempre vuelve a
 * la misma dirección, y allá no se guarda nada que no haya pedido esa pestaña.
 */

/** Sin haber diseñado nada, abrir la base la dejaría creada y sin los ejemplos. */
async function hayBase(): Promise<boolean> {
  // En un navegador que no dice cuáles hay, lo dice la marca que se pone al crearla.
  if (!indexedDB.databases) return localStorage.getItem(CLAVE_COPIA) !== null;
  return (await indexedDB.databases()).some((x) => x.name === 'esquemia-demo');
}

/** Un formulario de texto llega tal cual: `x=` y los datos en un renglón. */
function mandar(texto: string) {
  const formulario = document.createElement('form');
  formulario.method = 'post';
  formulario.enctype = 'text/plain';
  formulario.action = `${CUENTAS}/traer`;
  const campo = document.createElement('input');
  campo.type = 'hidden';
  campo.name = 'x';
  campo.value = texto;
  formulario.append(campo);
  document.body.append(formulario);
  formulario.submit();
}

async function contestar() {
  const pedido = deDireccion(location.hash);
  if (!CUENTAS || !pedido || parent !== window) {
    location.replace('./');
    return;
  }
  // Al volver atrás no se pide otra vez: aquí ya no queda nada, y se va a los proyectos.
  history.replaceState(null, '', location.pathname);
  const pase = String(pedido.pase);
  const { ids } = pedido;
  const volver = (r: Respuesta) => location.replace(`${CUENTAS}/traer${enDireccion(r)}`);
  try {
    const hay = await hayBase();
    if (!Array.isArray(ids)) {
      volver({
        pase,
        lista: hay ? await enTransaccion('readonly', undefined, listarLocales) : [],
      });
      return;
    }
    const proyectos = hay
      ? await enTransaccion('readonly', undefined, (op) => paraTraer(op, ids))
      : [];
    const texto = JSON.stringify({ pase, proyectos } satisfies Respuesta);
    if (new Blob([texto]).size > MAXIMO_TRAER - 100) volver({ pase, error: true });
    else mandar(texto);
  } catch {
    volver({ pase, error: true });
  }
}

contestar();
