import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  tooltips,
} from '@codemirror/view';
import { type ContenidoDiagrama, type Motor, type Objeto, tr } from '@esquemia/nucleo';
import { tags } from '@lezer/highlight';
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react';
import { lenguajeDe } from './dialectos.ts';
import { sugerencias } from './sugerencias.ts';

const COLORES = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.typeName, tags.bool, tags.null], class: 'sql-palabra' },
    { tag: [tags.string, tags.number], class: 'sql-texto' },
    { tag: tags.comment, class: 'sql-comentario' },
    { tag: [tags.special(tags.string), tags.propertyName], class: 'sql-nombre' },
  ]),
);

/** Un trozo que está mal. Sin `hasta`, es la línea entera. */
export interface MarcaCodigo {
  linea: number;
  mensaje: string;
  desde?: number;
  hasta?: number;
}

const ponerMarcas = StateEffect.define<MarcaCodigo[]>();
const MARCAS = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(antes, tr) {
    const efecto = tr.effects.find((e) => e.is(ponerMarcas));
    if (!efecto) return antes.map(tr.changes);
    const { doc } = tr.state;
    const marcas = (efecto.value as MarcaCodigo[]).flatMap((m) => {
      if (m.linea < 1 || m.linea > doc.lines) return [];
      const atributos = { attributes: { title: m.mensaje } };
      const { desde, hasta } = m;
      if (desde === undefined || hasta === undefined) {
        return [
          Decoration.line({ class: 'codigo-mala', ...atributos }).range(doc.line(m.linea).from),
        ];
      }
      if (desde >= hasta || hasta > doc.length) return [];
      return [Decoration.mark({ class: 'codigo-subrayado', ...atributos }).range(desde, hasta)];
    });
    return Decoration.set(marcas, true);
  },
  provide: (campo) => EditorView.decorations.from(campo),
});

/** Pone el cursor en una línea, que queda resaltada y a la vista. */
function llevarA(editor: EditorView, linea: number) {
  const { doc } = editor.state;
  const { from } = doc.line(Math.min(Math.max(linea, 1), doc.lines));
  editor.dispatch({
    selection: { anchor: from },
    effects: EditorView.scrollIntoView(from, { y: 'center' }),
  });
  editor.focus();
}

const lectura = (soloVer: boolean) => EditorState.readOnly.of(soloVer);
const rotulo = (texto: string) =>
  EditorView.contentAttributes.of({ 'aria-label': texto, spellcheck: 'false' });
/** CodeMirror separa las líneas con `\n`, vengan como vengan. */
const enLineas = (x: string) => x.replace(/\r\n?/g, '\n');

export interface ManejoCodigo {
  /** Escribe donde está el cursor. */
  insertar: (texto: string) => void;
  irA: (linea: number) => void;
  /** Lo que hay justo antes del cursor. */
  antes: () => string;
}

interface Props {
  motor: Motor;
  contenido: ContenidoDiagrama;
  objeto: Objeto;
  etiqueta: string;
  valor: string;
  /** A qué línea llevar. Cada pedido es otro objeto, aunque sea a la misma. */
  destino: { linea?: number } | null;
  marcas: MarcaCodigo[];
  soloVer: boolean;
  cambiar: (valor: string) => void;
  alSalir: () => void;
  alMover: (posicion: number) => void;
  manejo: Ref<ManejoCodigo>;
}

export default function EditorCodigo(props: Props) {
  const { motor, valor, destino, marcas, soloVer, etiqueta, manejo } = props;
  const caja = useRef<HTMLDivElement>(null);
  const vista = useRef<EditorView>(null);
  const ahora = useRef(props);
  ahora.current = props;
  const partes = useRef({
    lengua: new Compartment(),
    lectura: new Compartment(),
    rotulo: new Compartment(),
  }).current;

  useImperativeHandle(
    manejo,
    () => ({
      insertar: (texto) => {
        const editor = vista.current;
        if (!editor || editor.state.readOnly) return;
        editor.dispatch(editor.state.replaceSelection(texto), { scrollIntoView: true });
        editor.focus();
      },
      irA: (n) => vista.current && llevarA(vista.current, n),
      antes: () => {
        const estado = vista.current?.state;
        const { from = 0 } = estado?.selection.main ?? {};
        return estado?.sliceDoc(Math.max(from - 200, 0), from) ?? '';
      },
    }),
    [],
  );

  useEffect(() => {
    if (!caja.current) return;
    const { valor, destino, motor, soloVer, etiqueta } = ahora.current;
    const editor = new EditorView({
      parent: caja.current,
      doc: valor,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        closeBrackets(),
        sugerencias(() => ahora.current),
        // La lista sale por encima de lo que rodea al código.
        tooltips({ position: 'fixed' }),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        EditorView.lineWrapping,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        COLORES,
        MARCAS,
        partes.lengua.of(lenguajeDe(motor)),
        partes.lectura.of(lectura(soloVer)),
        partes.rotulo.of(rotulo(etiqueta)),
        EditorView.updateListener.of((u) => {
          const propio = u.transactions.some((t) => t.isUserEvent('externo'));
          if (u.docChanged && !propio) ahora.current.cambiar(u.state.doc.toString());
          if (u.docChanged || u.selectionSet) ahora.current.alMover(u.state.selection.main.head);
          if (u.focusChanged && !u.view.hasFocus) ahora.current.alSalir();
        }),
      ],
    });
    vista.current = editor;
    if (destino?.linea) llevarA(editor, destino.linea);
    else if (!soloVer) {
      // Recién creado, lo que se escriba reemplaza al comentario que dice dónde va.
      const aqui = `-- ${tr('Escribe aquí lo que hace.')}`;
      const donde = editor.state.doc.toString().indexOf(aqui);
      editor.dispatch({
        selection:
          donde < 0
            ? { anchor: editor.state.doc.length }
            : { anchor: donde, head: donde + aqui.length },
      });
      editor.focus();
    }
    return () => {
      vista.current = null;
      editor.destroy();
    };
  }, [partes]);

  useEffect(() => {
    vista.current?.dispatch({
      effects: [
        partes.lengua.reconfigure(lenguajeDe(motor)),
        partes.lectura.reconfigure(lectura(soloVer)),
        partes.rotulo.reconfigure(rotulo(etiqueta)),
      ],
    });
  }, [partes, motor, soloVer, etiqueta]);

  useEffect(() => {
    if (destino?.linea && vista.current) llevarA(vista.current, destino.linea);
  }, [destino]);

  // Lo cambió otra persona, o los datos de la izquierda: se reemplaza solo la parte distinta.
  useEffect(() => {
    const editor = vista.current;
    const actual = editor?.state.doc.toString();
    const nuevo = enLineas(valor);
    if (!editor || actual === undefined || actual === nuevo) return;
    let desde = 0;
    while (desde < nuevo.length && nuevo[desde] === actual[desde]) desde++;
    let cola = 0;
    const tope = Math.min(nuevo.length, actual.length) - desde;
    while (cola < tope && nuevo.at(-1 - cola) === actual.at(-1 - cola)) cola++;
    editor.dispatch({
      changes: {
        from: desde,
        to: actual.length - cola,
        insert: nuevo.slice(desde, nuevo.length - cola),
      },
      userEvent: 'externo',
    });
  }, [valor]);

  // Después de lo anterior: las marcas son del texto nuevo.
  useEffect(() => {
    vista.current?.dispatch({ effects: ponerMarcas.of(marcas) });
  }, [marcas]);

  return (
    <div ref={caja} className="editor-codigo" title={soloVer ? tr('Solo lectura') : undefined} />
  );
}
