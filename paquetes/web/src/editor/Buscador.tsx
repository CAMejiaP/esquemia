import { type ContenidoDiagrama, nombreClase, rutaCampo, tr } from '@esquemia/nucleo';
import { useState } from 'react';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { palabras, type Seleccion, useEditor } from './contexto.ts';

interface Resultado {
  clave: string;
  titulo: string;
  detalle: string;
  seleccion: Seleccion;
}

const MAXIMO = 50;

const simple = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function buscar(c: ContenidoDiagrama, texto: string, tabla: string): Resultado[] {
  const buscado = simple(texto.trim());
  const coincide = (x: string) => simple(x).includes(buscado);
  const nodo = (id: string, titulo: string, detalle: string): Resultado => ({
    clave: id,
    titulo,
    detalle,
    seleccion: { nodos: [id], relacion: null },
  });
  const resultados = [
    ...c.tablas.filter((t) => coincide(t.nombre)).map((t) => nodo(t.id, t.nombre, tabla)),
    ...(c.areas ?? [])
      .filter((a) => coincide(a.nombre))
      .map((a) => nodo(a.id, a.nombre, tr('Área'))),
    ...(c.objetos ?? [])
      .filter((o) => coincide(o.nombre))
      .map((o) => nodo(o.id, o.nombre, nombreClase(o.clase))),
  ];
  if (buscado) {
    for (const t of c.tablas) {
      for (const x of t.campos.filter((x) => coincide(x.nombre))) {
        resultados.push({
          clave: x.id,
          titulo: rutaCampo(t.campos, x),
          detalle: tr('Campo de {nombre}', { nombre: t.nombre }),
          seleccion: { nodos: [t.id], relacion: null, campo: x.id },
        });
      }
    }
    for (const n of (c.notas ?? []).filter((n) => coincide(n.texto))) {
      resultados.push(nodo(n.id, n.texto.slice(0, 80), tr('Nota')));
    }
  }
  return resultados.slice(0, MAXIMO);
}

const alaVista = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' });

export function Buscador({ cerrar }: { cerrar: () => void }) {
  const { motor, contenido, ir } = useEditor();
  const [texto, setTexto] = useState('');
  const [activo, setActivo] = useState(0);
  const resultados = buscar(contenido, texto, palabras(motor).Una);
  const elegir = (r: Resultado | undefined) => {
    if (!r) return;
    cerrar();
    ir(r.seleccion);
  };
  return (
    <Dialogo titulo={tr('Buscar')} cerrar={cerrar}>
      <form
        className="buscador"
        onSubmit={(e) => {
          e.preventDefault();
          elegir(resultados[activo]);
        }}
      >
        <input
          type="text"
          aria-label={tr('{Una}, campo, área o nota', { Una: palabras(motor).Una })}
          placeholder={tr('{Una}, campo, área o nota', { Una: palabras(motor).Una })}
          autoComplete="off"
          // biome-ignore lint/a11y/noAutofocus: el diálogo se abre para escribir aquí.
          autoFocus
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setActivo(0);
          }}
          onKeyDown={(e) => {
            const paso = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!paso || !resultados.length) return;
            e.preventDefault();
            setActivo((activo + paso + resultados.length) % resultados.length);
          }}
        />
        <ul className="indice">
          {resultados.map((r, i) => (
            <li key={r.clave}>
              <button
                type="button"
                aria-current={i === activo || undefined}
                ref={i === activo ? alaVista : undefined}
                onClick={() => elegir(r)}
              >
                <span>{r.titulo || tr('Sin nombre')}</span> <small>{r.detalle}</small>
              </button>
            </li>
          ))}
        </ul>
        {resultados.length === 0 && <p role="status">{tr('Nada coincide con la búsqueda.')}</p>}
      </form>
    </Dialogo>
  );
}
