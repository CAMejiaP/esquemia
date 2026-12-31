import { tr } from '@esquemia/nucleo';
import { Eye, EyeOff } from 'lucide-react';
import {
  createContext,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ErrorPeticion } from '../api.ts';

export const ErrorDe = createContext<{ campo?: string | undefined; mensaje: string } | null>(null);

interface PropsFormulario {
  enviar: (datos: Record<string, string>) => Promise<unknown>;
  boton: string;
  peligro?: boolean;
  /** Todavía falta algo para poder enviar. */
  bloqueado?: boolean;
  /** Agrega un botón Cancelar. */
  cancelar?: () => void;
  /** Vacía los campos después de enviar bien. */
  limpiar?: boolean;
  children?: ReactNode;
}

export function Formulario(props: PropsFormulario) {
  const [error, setError] = useState<{ campo?: string | undefined; mensaje: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const alEnviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const datos = Object.fromEntries(new FormData(formulario)) as Record<string, string>;
    setOcupado(true);
    setError(null);
    try {
      await props.enviar(datos);
      if (props.limpiar) formulario.reset();
    } catch (e) {
      const campo = e instanceof ErrorPeticion ? e.campo : undefined;
      const control = campo ? formulario.elements.namedItem(campo) : null;
      const visible = control instanceof HTMLElement && !control.matches('[type=hidden]');
      setError({ campo: visible ? campo : undefined, mensaje: (e as Error).message });
      if (visible) control.focus();
    } finally {
      setOcupado(false);
    }
  };

  return (
    <form className="formulario" onSubmit={alEnviar} noValidate>
      <ErrorDe value={error}>{props.children}</ErrorDe>
      {error && !error.campo && (
        <p className="error" role="alert">
          {error.mensaje}
        </p>
      )}
      <div className="acciones">
        <button
          type="submit"
          className={`boton ${props.peligro ? 'boton-peligro' : 'boton-principal'}`}
          aria-busy={ocupado}
          disabled={ocupado || props.bloqueado}
        >
          {props.boton}
        </button>
        {props.cancelar && (
          <button type="button" className="boton" onClick={props.cancelar}>
            {tr('Cancelar')}
          </button>
        )}
      </div>
    </form>
  );
}

interface PropsCampo extends InputHTMLAttributes<HTMLInputElement> {
  name: string;
  etiqueta: string;
  ayuda?: string;
}

export function Campo({ etiqueta, ayuda, name, ...input }: PropsCampo) {
  const id = useId();
  const error = useContext(ErrorDe);
  const [visible, setVisible] = useState(false);
  const control = useRef<HTMLInputElement>(null);
  // Un diálogo, al abrirse, le da el foco a lo primero que tenga.
  useEffect(() => {
    if (input.autoFocus) control.current?.focus();
  }, [input.autoFocus]);
  const mensaje = error?.campo === name ? error.mensaje : null;
  const nota = mensaje ?? ayuda;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <div className="campo-control">
        <input
          ref={control}
          id={id}
          name={name}
          aria-invalid={mensaje ? true : undefined}
          aria-describedby={nota ? `${id}-nota` : undefined}
          {...input}
          type={visible ? 'text' : input.type}
        />
        {input.type === 'password' && (
          <button
            type="button"
            className="boton-icono"
            aria-label={visible ? tr('Ocultar lo escrito') : tr('Mostrar lo escrito')}
            title={visible ? tr('Ocultar') : tr('Mostrar')}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        )}
      </div>
      {nota && (
        <small id={`${id}-nota`} className={mensaje ? 'error' : undefined}>
          {nota}
        </small>
      )}
    </div>
  );
}
