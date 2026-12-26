import {
  agregarCampo,
  borrarNodos,
  type CambioDiagrama,
  type ContenidoDiagrama,
  cambiarTabla,
  crearTabla,
  diagramaVacio,
  diferencia,
  estaVacio,
  mezclar,
  moverNodos,
} from '@esquemia/nucleo';
import { expect, test } from 'vitest';
import { Documento } from '../src/editor/documento.ts';

/** Lo mismo que hace el servidor con cada envío, sin la red. */
class Servidor {
  revision = 1;
  cambios: CambioDiagrama[] = [];
  contenido: ContenidoDiagrama;

  constructor(contenido: ContenidoDiagrama) {
    this.contenido = contenido;
  }

  enviar({ desde, envio, parche }: NonNullable<ReturnType<Documento['tomarEnvio']>>) {
    if (!this.cambios.some((c) => c.envio === envio)) {
      const nuevo = mezclar(this.contenido, JSON.parse(JSON.stringify(parche)));
      const efectivo = diferencia(this.contenido, nuevo);
      if (!estaVacio(efectivo)) {
        this.revision++;
        this.cambios.push({ revision: this.revision, envio, parche: efectivo });
        this.contenido = nuevo;
      }
    }
    return { cambios: this.cambios.filter((c) => c.revision > desde) };
  }
}

const base = crearTabla(crearTabla(diagramaVacio(), 0, 0, 'a'), 400, 0, 'b');
const nombrar = (id: string, nombre: string) => (c: ContenidoDiagrama) =>
  cambiarTabla(c, id, { nombre });
const nombre = (d: Documento, id: string) =>
  d.estado().contenido.tablas.find((t) => t.id === id)?.nombre;

function guardar(d: Documento, s: Servidor) {
  for (let e = d.tomarEnvio(); e; e = d.tomarEnvio()) d.recibir(s.enviar(e), e.envio);
}

test('dos personas a la vez terminan viendo lo mismo', () => {
  const s = new Servidor(base);
  const [ana, beto] = [new Documento(base, 1), new Documento(base, 1)];
  ana.aplicar(nombrar('a', 'cliente'));
  const enCamino = ana.tomarEnvio();
  // Sigue escribiendo mientras el envío va en camino, y Beto se adelanta.
  ana.aplicar((c) => agregarCampo(c, 'a', { nombre: 'correo' }));
  beto.aplicar(nombrar('b', 'pedido'));
  beto.aplicar((c) => moverNodos(c, { a: { x: 9, y: 9 } }));
  guardar(beto, s);
  ana.recibir({ cambios: s.cambios });
  expect(nombre(ana, 'b')).toBe('pedido');
  expect(nombre(ana, 'a')).toBe('cliente');
  expect(ana.estado().pendiente).toBe(true);

  if (!enCamino) throw new Error('No había nada que enviar');
  ana.recibir(s.enviar(enCamino), enCamino.envio);
  guardar(ana, s);
  beto.recibir({ cambios: s.cambios });
  expect(ana.estado().contenido).toEqual(s.contenido);
  expect(beto.estado().contenido).toEqual(s.contenido);
  expect(ana.estado().pendiente).toBe(false);
  expect(s.contenido.tablas[0]).toMatchObject({ nombre: 'cliente', x: 9 });
  expect(s.contenido.tablas[0]?.campos.map((c) => c.nombre)).toEqual(['id', 'correo']);
});

test('deshacer solo revierte lo propio', () => {
  const s = new Servidor(base);
  const [ana, beto] = [new Documento(base, 1), new Documento(base, 1)];
  ana.aplicar(nombrar('a', 'cliente'));
  guardar(ana, s);
  beto.recibir({ cambios: s.cambios });
  beto.aplicar(nombrar('b', 'pedido'));
  guardar(beto, s);
  ana.recibir({ cambios: s.cambios });

  ana.deshacer();
  expect([nombre(ana, 'a'), nombre(ana, 'b')]).toEqual([base.tablas[0]?.nombre, 'pedido']);
  ana.rehacer();
  expect([nombre(ana, 'a'), nombre(ana, 'b')]).toEqual(['cliente', 'pedido']);
  beto.aplicar((c) => borrarNodos(c, ['a']));
  guardar(beto, s);
  ana.recibir({ cambios: s.cambios });
  ana.deshacer();
  guardar(ana, s);
  expect(s.contenido.tablas.map((t) => t.id)).toEqual(['b']);
});

test('escribir de corrido se deshace de una vez, salvo lo que otra persona hizo en medio', () => {
  const s = new Servidor(base);
  const [ana, beto] = [new Documento(base, 1), new Documento(base, 1)];
  for (const n of ['c', 'cl', 'cli']) ana.aplicar(nombrar('a', n), 'a:nombre');
  guardar(ana, s);
  // La confirmación de lo propio no corta la escritura ni vuelve a dibujar.
  const antes = ana.estado().contenido;
  ana.recibir({ cambios: s.cambios });
  expect(ana.estado().contenido).toBe(antes);
  ana.aplicar(nombrar('a', 'clie'), 'a:nombre');
  beto.recibir({ cambios: s.cambios });
  beto.aplicar(nombrar('b', 'pedido'));
  guardar(beto, s);
  ana.recibir({ cambios: s.cambios });
  ana.aplicar(nombrar('a', 'cliente'), 'a:nombre');
  ana.deshacer();
  expect([nombre(ana, 'a'), nombre(ana, 'b')]).toEqual(['clie', 'pedido']);
  ana.deshacer();
  expect([nombre(ana, 'a'), nombre(ana, 'b')]).toEqual([base.tablas[0]?.nombre, 'pedido']);
});

test('se recupera de respuestas perdidas, de huecos y de cambios rechazados', () => {
  const s = new Servidor(base);
  const [ana, beto] = [new Documento(base, 1), new Documento(base, 1)];
  ana.aplicar(nombrar('a', 'cliente'));
  const envio = ana.tomarEnvio();
  if (!envio) throw new Error('No había nada que enviar');
  s.enviar(envio);
  // La respuesta se perdió: se manda el mismo y no se aplica dos veces.
  expect(ana.tomarEnvio()).toEqual(envio);
  guardar(ana, s);
  expect(s.revision).toBe(2);

  ana.aplicar(nombrar('a', 'persona'));
  guardar(ana, s);
  expect(beto.recibir({ cambios: s.cambios.slice(1) })).toBe(false);
  expect(nombre(beto, 'a')).toBe(base.tablas[0]?.nombre);
  beto.aplicar(nombrar('b', 'pedido'));
  beto.recibir({ revision: s.revision, contenido: s.contenido });
  expect([nombre(beto, 'a'), nombre(beto, 'b')]).toEqual(['persona', 'pedido']);
  beto.descartar();
  expect(beto.estado()).toEqual({
    contenido: s.contenido,
    pendiente: false,
    puedeDeshacer: false,
    puedeRehacer: false,
  });
});

test('al pasar a la copia no se pierde lo que se escribe mientras tanto, y se puede deshacer', () => {
  const d = new Documento(base, 7);
  d.aplicar(nombrar('a', 'cl'));
  // Va en camino, el original no lo acepta, y sigue escribiendo.
  d.tomarEnvio();
  d.aplicar(nombrar('a', 'cliente'));
  // La copia ya trae algo que cambió otra persona.
  const copia = new Servidor(nombrar('b', 'pedido')(base));
  d.mudar(copia.contenido, copia.revision);
  expect([nombre(d, 'a'), nombre(d, 'b')]).toEqual(['cliente', 'pedido']);
  expect(d.estado().pendiente).toBe(true);
  guardar(d, copia);
  expect(copia.contenido).toEqual(d.estado().contenido);
  expect(d.estado().pendiente).toBe(false);
  d.deshacer();
  d.deshacer();
  guardar(d, copia);
  expect(copia.contenido).toEqual(nombrar('b', 'pedido')(base));
});

test('al volver al original se queda lo que solo se movió, o nada si se descarta', () => {
  const copia = new Servidor(base);
  const d = new Documento(base, 1);
  d.aplicar(nombrar('a', 'x'));
  d.aplicar((c) => moverNodos(c, { b: { x: 50, y: 50 } }));
  d.aplicar(nombrar('a', base.tablas[0]?.nombre ?? ''));
  guardar(d, copia);
  // Mientras tanto otra persona cambió el original: no se le revierte.
  const original = new Servidor(nombrar('b', 'pedido')(base));
  d.mudar(original.contenido, 1, base);
  guardar(d, original);
  expect(original.contenido.tablas[1]).toMatchObject({ x: 50, y: 50, nombre: 'pedido' });

  d.aplicar(nombrar('a', 'y'));
  d.descartar();
  d.mudar(original.contenido, original.revision);
  expect(d.estado()).toMatchObject({ pendiente: false, puedeDeshacer: false, puedeRehacer: false });
  expect(d.estado().contenido).toEqual(original.contenido);
});
