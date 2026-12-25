import {
  type ContenidoDiagrama,
  crearTabla,
  diagramaVacio,
  documentar,
  PLANTILLAS,
} from '@esquemia/nucleo';
import { expect, test, vi } from 'vitest';
import { definicionPdf, encajar, sinLetra } from '../src/documentar/definicion.ts';
import { dibujosDe, papelDe } from '../src/documentar/pdf.ts';

// Las letras se miden en un lienzo, que aquí no hay.
vi.hoisted(() => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
});

const datos = (c: ContenidoDiagrama, titulo = 'Ventas') => ({
  documentacion: documentar('mysql', c, {
    titulo,
    conCodigo: true,
    conNotas: true,
    sinAprobar: true,
  }),
  motor: 'mysql' as const,
  dibujos: dibujosDe(c, true, 'A4'),
  firma: 'Ana',
  conMarca: true,
  papel: 'A4' as const,
});

test('el papel es el del país', () => {
  expect(papelDe(['es-GT', 'en-GB'])).toBe('LETTER');
  expect(papelDe(['es-419'])).toBe('LETTER');
  expect(papelDe(['es-ES'])).toBe('A4');
  expect(papelDe([])).toBe('A4');
});

test('el diagrama toma la orientación en que se ve más grande, sin agrandarse', () => {
  expect(encajar({ ancho: 3000, alto: 500 }, 'A4').orientacion).toBe('landscape');
  expect(encajar({ ancho: 500, alto: 3000 }, 'A4').orientacion).toBe('portrait');
  expect(encajar({ ancho: 50, alto: 40 }, 'A4').escala).toBe(1);
});

test('un diagrama que no se leería se reparte en hojas, sin perder tablas', () => {
  const pequeño = PLANTILLAS.find((p) => p.motor === 'mysql')?.crear();
  expect(pequeño && dibujosDe(pequeño, false, 'A4')).toHaveLength(1);

  let c = diagramaVacio('mysql');
  for (let i = 0; i < 60; i++) c = crearTabla(c, (i % 10) * 320, Math.floor(i / 10) * 300, `t${i}`);
  c = { ...c, tablas: c.tablas.map((t, i) => ({ ...t, nombre: `tabla_${i}_` })) };
  const [entero, ...partes] = dibujosDe(c, false, 'A4');
  expect(entero?.titulo).toBe('Diagrama');
  expect(partes.length).toBeGreaterThan(1);
  expect(partes[0]?.titulo).toBe(`Tablas (1 de ${partes.length})`);
  for (const p of partes) expect(encajar(p, 'A4').escala).toBeGreaterThanOrEqual(0.46);
  for (const t of c.tablas) {
    expect(partes.filter((p) => p.svg.includes(`>${t.nombre}<`))).toHaveLength(1);
  }
});

test('avisa de lo que el PDF no puede escribir', () => {
  const c = crearTabla(diagramaVacio('mysql'), 0, 0, 't');
  expect(sinLetra(datos(c, 'Año, ¿qué? «sí» — №'))).toEqual([]);
  expect(sinLetra(datos(c, 'Tienda 😀 漢'))).toEqual(['😀', '漢']);
});

test('nada de lo que se escribe se vuelve un enlace en el PDF', () => {
  const c = {
    ...crearTabla(diagramaVacio('mysql'), 0, 0, 't'),
    descripcion: 'https://malo.example',
  };
  const texto = JSON.stringify(definicionPdf(datos(c)));
  expect(texto).toContain('malo.example');
  expect(texto).not.toMatch(/"link(ToDestination|ToPage)?":/);
});
