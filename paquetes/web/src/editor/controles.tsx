import { COLORES, type Color, tr } from '@esquemia/nucleo';
import { type FocusEvent, useId, useRef } from 'react';
import { useEditor } from './contexto.ts';
import type { Cambio } from './documento.ts';

interface PropsTexto {
  etiqueta: string;
  valor: string;
  /** Identifica el dato: lo escrito de corrido se deshace de una vez. */
  clave: string;
  cambio: (valor: string) => Cambio;
  /** Solo muestra la etiqueta a los lectores de pantalla. */
  compacto?: boolean;
  varias?: boolean;
  enfocar?: boolean;
  lista?: string[];
  maximo?: number;
  marcador?: string;
  alSalir?: () => void;
  /** Lo que hay que hacer una sola vez al terminar de escribir, con lo que decía antes. */
  alTerminar?: (antes: string) => Cambio;
  /** Al pulsar Enter, para seguir sin soltar el teclado. */
  alEntrar?: () => void;
}

export function Texto(props: PropsTexto) {
  const { etiqueta, valor, clave, cambio, compacto, varias, lista, alSalir } = props;
  const { aplicar, terminarFusion, soloVer } = useEditor();
  const id = useId();
  const antes = useRef(valor);
  const atributos = {
    id,
    value: valor,
    readOnly: soloVer,
    maxLength: props.maximo ?? 200,
    placeholder: props.marcador,
    'aria-label': compacto ? etiqueta : undefined,
    // Una tabla nueva se crea para ponerle nombre.
    autoFocus: props.enfocar,
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      antes.current = valor;
      if (props.enfocar) e.target.select();
    },
    onBlur: () => {
      if (props.alTerminar && valor !== antes.current) {
        aplicar(props.alTerminar(antes.current), clave);
      }
      terminarFusion();
      alSalir?.();
    },
    onChange: (e: { target: { value: string } }) => aplicar(cambio(e.target.value), clave),
  };
  const control = varias ? (
    <textarea rows={3} {...atributos} />
  ) : (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      list={lista && `${id}-lista`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) props.alEntrar?.();
      }}
      {...atributos}
    />
  );
  return (
    <div className="campo">
      {!compacto && <label htmlFor={id}>{etiqueta}</label>}
      {control}
      {lista && (
        <datalist id={`${id}-lista`}>
          {lista.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </div>
  );
}

interface PropsCasilla {
  etiqueta: string;
  valor: boolean;
  cambio: (valor: boolean) => Cambio;
  desactivada?: boolean;
}

export function Casilla({ etiqueta, valor, cambio, desactivada }: PropsCasilla) {
  const { aplicar, soloVer } = useEditor();
  return (
    <label className="opcion">
      <input
        type="checkbox"
        checked={valor}
        disabled={desactivada || soloVer}
        onChange={(e) => aplicar(cambio(e.target.checked))}
      />
      {etiqueta}
    </label>
  );
}

interface PropsColores {
  /** Distingue este grupo de otros en la página. */
  nombre: string;
  valor: Color;
  cambio: (color: Color) => Cambio;
}

export function Colores({ nombre, valor, cambio }: PropsColores) {
  const { aplicar } = useEditor();
  return (
    <fieldset className="colores">
      <legend className="oculto">{tr('Color')}</legend>
      {COLORES.map((color) => (
        <label key={color} data-color={color} title={tr(color)}>
          <input
            type="radio"
            name={`color-${nombre}`}
            aria-label={tr(color)}
            checked={valor === color}
            onChange={() => aplicar(cambio(color))}
          />
        </label>
      ))}
    </fieldset>
  );
}
