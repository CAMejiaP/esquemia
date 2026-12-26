import type { ContenidoDiagrama, Motor } from '@esquemia/nucleo';
import { type Editor, NADA } from './contexto.ts';
import { Gente } from './gente.ts';

const nada = () => {};
const SIN_GENTE = new Gente();

/** El mismo lienzo del editor, sin poder cambiar nada. */
export const editorFijo = (
  id: number,
  motor: Motor,
  contenido: ContenidoDiagrama,
  resto: Partial<Editor> = {},
): Editor => ({
  id,
  motor,
  soloVer: true,
  vistaPrevia: true,
  pendiente: false,
  gente: SIN_GENTE,
  contenido,
  aplicar: nada,
  terminarFusion: nada,
  seleccion: NADA,
  seleccionar: nada,
  nueva: null,
  crearTablaEn: nada,
  ir: nada,
  editar: nada,
  abrirObjeto: nada,
  conPanel: false,
  crearTipo: nada,
  crearArea: nada,
  crearTablaEnArea: nada,
  relacionar: nada,
  embeber: nada,
  avisar: nada,
  ...resto,
});
