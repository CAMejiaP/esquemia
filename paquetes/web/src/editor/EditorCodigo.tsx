import { autocompletion, closeBrackets, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import {
  MariaSQL,
  MSSQL,
  MySQL,
  PLSQL,
  PostgreSQL,
  type SQLDialect,
  SQLite,
  sql,
} from '@codemirror/lang-sql';
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { type Motor, type MotorSql, NOMBRAR, type Tabla, tr } from '@esquemia/nucleo';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

const DIALECTO: Record<MotorSql, SQLDialect> = {
  mysql: MySQL,
  mariadb: MariaSQL,
  postgresql: PostgreSQL,
  sqlite: SQLite,
  sqlserver: MSSQL,
  oracle: PLSQL,
};

const COLORES = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.typeName, tags.bool, tags.null], class: 'sql-palabra' },
    { tag: [tags.string, tags.number], class: 'sql-texto' },
    { tag: tags.comment, class: 'sql-comentario' },
    { tag: [tags.special(tags.string), tags.propertyName], class: 'sql-nombre' },
  ]),
);

/** Sugiere las tablas y, después de un punto, sus campos. */
function lenguaje(motor: Motor, tablas: Tabla[]): Extension {
  if (motor === 'mongodb') return javascript();
  const nombrar = NOMBRAR[motor];
  const sugerencia = (nombre: string, type: string, detail?: string) => ({
    label: nombre,
    apply: nombrar(nombre),
    type,
    ...(detail && { detail }),
  });
  return sql({
    dialect: DIALECTO[motor],
    upperCaseKeywords: true,
    schema: tablas
      .filter((t) => t.nombre)
      .map((t) => ({
        self: sugerencia(t.nombre, 'class'),
        children: t.campos
          .filter((x) => x.nombre)
          .map((x) => sugerencia(x.nombre, 'property', x.tipo)),
      }))
      .reduce<
        Record<
          string,
          { self: ReturnType<typeof sugerencia>; children: ReturnType<typeof sugerencia>[] }
        >
      >(
        (todo, x) => Object.assign(todo, { [x.self.label.replaceAll('.', '\\.')]: x }),
        Object.create(null),
      ),
  });
}

/** Pone el cursor en una línea, que queda resaltada y a la vista. */
function llevarA(editor: EditorView, linea: number) {
  const { doc } = editor.state;
  const { from } = doc.line(Math.min(linea, doc.lines));
  editor.dispatch({
    selection: { anchor: from },
    effects: EditorView.scrollIntoView(from, { y: 'center' }),
  });
  editor.focus();
}

interface Props {
  motor: Motor;
  tablas: Tabla[];
  etiqueta: string;
  valor: string;
  /** Dónde poner el cursor al abrir. Si no, al final. */
  linea?: number | undefined;
  soloVer: boolean;
  cambiar: (valor: string) => void;
  alSalir: () => void;
}

export default function EditorCodigo({
  motor,
  tablas,
  valor,
  linea,
  soloVer,
  etiqueta,
  ...props
}: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const vista = useRef<EditorView>(null);
  const avisos = useRef(props);
  avisos.current = props;
  const [lengua] = useRef([new Compartment()]).current;
  const inicial = useRef({ valor, linea, motor, tablas, soloVer, etiqueta });

  useEffect(() => {
    if (!caja.current || !lengua) return;
    const { valor, linea, motor, tablas, soloVer, etiqueta } = inicial.current;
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
        autocompletion({ icons: false }),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        EditorState.readOnly.of(soloVer),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': etiqueta, spellcheck: 'false' }),
        // Al completar, Escape cierra la lista y no el diálogo.
        keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        COLORES,
        lengua.of(lenguaje(motor, tablas)),
        EditorView.updateListener.of((u) => {
          const propio = u.transactions.some((t) => t.isUserEvent('externo'));
          if (u.docChanged && !propio) avisos.current.cambiar(u.state.doc.toString());
          if (u.focusChanged && !u.view.hasFocus) avisos.current.alSalir();
        }),
      ],
    });
    vista.current = editor;
    if (!soloVer) {
      editor.focus();
    }
    if (linea) llevarA(editor, linea);
    else if (!soloVer) editor.dispatch({ selection: { anchor: editor.state.doc.length } });
    return () => editor.destroy();
  }, [lengua]);

  useEffect(() => {
    if (lengua) vista.current?.dispatch({ effects: lengua.reconfigure(lenguaje(motor, tablas)) });
  }, [lengua, motor, tablas]);

  useEffect(() => {
    if (linea && vista.current) llevarA(vista.current, linea);
  }, [linea]);

  // Lo cambió otra persona, o el nombre de arriba: se reemplaza solo la parte distinta.
  useEffect(() => {
    const editor = vista.current;
    const actual = editor?.state.doc.toString();
    if (!editor || actual === undefined || actual === valor) return;
    let desde = 0;
    while (desde < valor.length && valor[desde] === actual[desde]) desde++;
    let cola = 0;
    const tope = Math.min(valor.length, actual.length) - desde;
    while (cola < tope && valor.at(-1 - cola) === actual.at(-1 - cola)) cola++;
    editor.dispatch({
      changes: {
        from: desde,
        to: actual.length - cola,
        insert: valor.slice(desde, valor.length - cola),
      },
      userEvent: 'externo',
    });
  }, [valor]);

  return (
    <div ref={caja} className="editor-codigo" title={soloVer ? tr('Solo lectura') : undefined} />
  );
}
