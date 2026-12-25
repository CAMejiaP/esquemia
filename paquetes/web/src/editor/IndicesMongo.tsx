import {
  agregarIndiceMongo,
  type Campo,
  cambiarIndice,
  cambiarTabla,
  type Indice,
  idiomaIndice,
  opcionesIndice,
  rutaCampo,
  type Tabla,
  tr,
} from '@esquemia/nucleo';
import { ArrowDown01, ArrowDown10, Plus } from 'lucide-react';
import { useEditor } from './contexto.ts';
import { Casilla, Texto } from './controles.tsx';

export function IndicesMongo({ coleccion: t }: { coleccion: Tabla }) {
  const { aplicar } = useEditor();
  return (
    <>
      <p className="nota">
        {tr(
          'Aceleran las búsquedas. El orden en que marcas los campos cuenta. Los campos únicos y las referencias ya tienen el suyo.',
        )}
      </p>
      {t.indices.map((indice) => (
        <FichaIndice key={indice.id} coleccion={t} indice={indice} />
      ))}
      <button
        type="button"
        className="boton"
        onClick={() => aplicar((c) => agregarIndiceMongo(c, t.id))}
      >
        <Plus />
        {tr('Agregar índice')}
      </button>
    </>
  );
}

function FichaIndice({ coleccion: t, indice }: { coleccion: Tabla; indice: Indice }) {
  const { aplicar } = useEditor();
  const opciones = opcionesIndice(indice);
  const cambiar =
    (datos: Partial<Omit<Indice, 'id' | 'mongo'>> & { mongo?: Partial<typeof opciones> }) =>
    (c: Parameters<typeof cambiarIndice>[0]) =>
      cambiarIndice(c, t.id, indice.id, { ...datos, mongo: { ...opciones, ...datos.mongo } });

  const elegido = (campo: Campo) => {
    const orden = indice.campos.indexOf(campo.id) + 1;
    const ruta = rutaCampo(t.campos, campo);
    const baja = opciones.descendentes.includes(campo.id);
    return (
      <div key={campo.id} className="indice-campo">
        <Casilla
          etiqueta={orden ? tr('{nombre} ({orden}.º)', { nombre: ruta, orden }) : ruta}
          valor={orden > 0}
          cambio={(v) =>
            cambiar({
              campos: v
                ? [...indice.campos, campo.id]
                : indice.campos.filter((x) => x !== campo.id),
            })
          }
        />
        {orden > 0 && !opciones.texto && (
          <button
            type="button"
            className="boton-icono"
            aria-label={tr('{ruta}: de mayor a menor', { ruta })}
            aria-pressed={baja}
            title={baja ? tr('De mayor a menor') : tr('De menor a mayor')}
            onClick={() =>
              aplicar(
                cambiar({
                  mongo: {
                    descendentes: baja
                      ? opciones.descendentes.filter((x) => x !== campo.id)
                      : [...opciones.descendentes, campo.id],
                  },
                }),
              )
            }
          >
            {baja ? <ArrowDown10 /> : <ArrowDown01 />}
          </button>
        )}
      </div>
    );
  };

  return (
    <fieldset className="ficha">
      <legend className="oculto">{tr('Índice {nombre}', { nombre: indice.nombre })}</legend>
      <Texto
        etiqueta={tr('Nombre del índice')}
        valor={indice.nombre}
        clave={`${indice.id}:nombre`}
        cambio={(nombre) => cambiar({ nombre })}
      />
      <div>{t.campos.filter((c) => !c.pk).map(elegido)}</div>
      <Casilla
        etiqueta={tr('Único: no se repite la combinación')}
        valor={indice.unico}
        desactivada={opciones.texto}
        cambio={(unico) => cambiar({ unico })}
      />
      <Casilla
        etiqueta={tr('De texto: para buscar palabras')}
        valor={opciones.texto}
        cambio={(texto) => cambiar({ mongo: { texto, idioma: idiomaIndice() } })}
      />
      {!opciones.texto && (
        <Texto
          etiqueta={tr('Borrar el documento tantos segundos después de esa fecha')}
          valor={opciones.caduca}
          clave={`${indice.id}:caduca`}
          marcador={tr('Nunca')}
          maximo={10}
          cambio={(caduca) => cambiar({ mongo: { caduca } })}
        />
      )}
      <button
        type="button"
        className="enlace"
        onClick={() =>
          aplicar((c) =>
            cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== indice.id) }),
          )
        }
      >
        {tr('Borrar índice')}
      </button>
    </fieldset>
  );
}
