import {
  acceptCompletion,
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  closeCompletion,
  completionKeymap,
  completionStatus,
  selectedCompletion,
  selectedCompletionIndex,
} from '@codemirror/autocomplete';
import { type Extension, Prec } from '@codemirror/state';
import { type EditorView, keymap } from '@codemirror/view';
import {
  type ContenidoDiagrama,
  type Motor,
  type MotorSql,
  type Objeto,
  PALABRAS,
  type Sugerencia,
  sugerir,
  tr,
  USUALES,
} from '@esquemia/nucleo';
import { DIALECTO } from './dialectos.ts';

/** De qué se sacan las sugerencias en cada momento. */
export interface Fuente {
  motor: Motor;
  contenido: ContenidoDiagrama;
  objeto: Objeto;
}

const lista = (x = '') => x.split(/\s+/).filter(Boolean);
/** `USUALES` va de la más usada a la menos. */
const PUESTO = new Map([...USUALES].map((x, i) => [x.toUpperCase(), i]));
const guardadas = new Map<string, Completion[]>();

/** Las palabras reservadas y los tipos del motor. */
function palabrasDe(motor: MotorSql, cuales: 'todas' | 'tipos'): Completion[] {
  const clave = `${motor}:${cuales}`;
  const lista_ = guardadas.get(clave);
  if (lista_) return lista_;
  const { keywords, types } = DIALECTO[motor].spec;
  const tipos = new Set(lista(types).map((x) => x.toUpperCase()));
  const todas = new Set([
    ...tipos,
    ...(cuales === 'todas' ? [...PALABRAS[motor], ...lista(keywords)] : []),
  ]);
  const opciones = [...todas].map((x): Completion => {
    const palabra = x.toUpperCase();
    const puesto = PUESTO.get(palabra);
    return {
      label: palabra,
      type: 'keyword',
      detail: tipos.has(palabra) ? tr('tipo') : '',
      boost:
        cuales === 'tipos'
          ? 0
          : puesto !== undefined
            ? -10 - puesto / 5
            : tipos.has(palabra)
              ? -50
              : -40,
    };
  });
  guardadas.set(clave, opciones);
  return opciones;
}

/** Al elegir una función, el cursor queda entre sus paréntesis. */
function poner(editor: EditorView, x: Sugerencia, desde: number, hasta: number) {
  const abre = x.poner.endsWith('(');
  const yaAbierto = abre && editor.state.sliceDoc(hasta, hasta + 1) === '(';
  const texto = yaAbierto ? x.poner.slice(0, -1) : abre ? `${x.poner})` : x.poner;
  editor.dispatch({
    changes: { from: desde, to: hasta, insert: texto },
    selection: { anchor: desde + x.poner.length },
    userEvent: 'input.complete',
  });
}

const COMILLA = /^["'`[]/;

/**
 * La lista de sugerencias. Lo que se ofrece lo decide `sugerir`, que lee la consulta en la que está el
 * cursor; aquí se le suman las palabras del motor.
 */
export function sugerencias(fuente: () => Fuente): Extension {
  /** Dónde empieza lo que se está completando. */
  let inicio = 0;

  const buscar = (contexto: CompletionContext): CompletionResult | null => {
    const { motor, contenido, objeto } = fuente();
    const { pos, explicit } = contexto;
    const sql = contexto.state.doc.toString();
    const { armado, ...resto } = objeto;
    const o = { ...resto, sql, ...(armado && { coleccion: armado.tabla }) };
    const hay = sugerir(motor, contenido, o, pos);
    if (!hay) return null;
    const escrito = sql.slice(hay.desde, pos);
    if (!explicit && !escrito && !hay.solas) return null;
    inicio = hay.desde;
    const opciones = hay.opciones.map(
      (x): Completion => ({
        label: x.texto,
        detail: x.detalle,
        type: x.clase,
        boost: x.orden * 6,
        apply: (editor, _, desde, hasta) => poner(editor, x, desde, hasta),
      }),
    );
    if (hay.palabras !== 'ninguna' && motor !== 'mongodb') {
      const suyas = new Set(opciones.map((x) => x.label.toUpperCase()));
      opciones.push(...palabrasDe(motor, hay.palabras).filter((x) => !suyas.has(x.label)));
    }
    if (!COMILLA.test(escrito)) {
      return { from: hay.desde, to: hay.hasta, options: opciones };
    }
    // La comilla no es parte del nombre: se busca sin ella.
    const buscado = escrito.slice(1).toLowerCase();
    const options = opciones.filter((x) => x.label.toLowerCase().includes(buscado));
    return options.length ? { from: hay.desde, to: hay.hasta, options, filter: false } : null;
  };

  /**
   * Enter es un salto de línea si no se ha escrito ni elegido nada, o si la palabra ya está completa.
   * Con las sugerencias abiertas solas, aceptar la primera estorbaría.
   */
  const entrar = (editor: EditorView) => {
    if (completionStatus(editor.state) !== 'active') return false;
    const escrito = editor.state.sliceDoc(inicio, editor.state.selection.main.head);
    const elegida = selectedCompletion(editor.state);
    const sinElegir = !escrito && selectedCompletionIndex(editor.state) === 0;
    if (sinElegir || elegida?.label.toLowerCase() === escrito.toLowerCase()) {
      closeCompletion(editor);
      return false;
    }
    return acceptCompletion(editor);
  };

  return [
    autocompletion({
      override: [buscar],
      icons: false,
      defaultKeymap: false,
      maxRenderedOptions: 60,
      optionClass: (x) => `de-${x.type}`,
    }),
    Prec.highest(
      keymap.of([
        { key: 'Enter', run: entrar },
        { key: 'Tab', run: acceptCompletion },
        ...completionKeymap.filter((x) => x.key !== 'Enter'),
      ]),
    ),
  ];
}
