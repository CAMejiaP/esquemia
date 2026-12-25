import { Search } from 'lucide-react';

interface Props {
  etiqueta: string;
  valor: string;
  cambiar: (valor: string) => void;
  autoFocus?: boolean;
}

export const Busqueda = ({ etiqueta, valor, cambiar, autoFocus }: Props) => (
  <label className="busqueda">
    <Search aria-hidden="true" />
    <input
      type="search"
      aria-label={etiqueta}
      placeholder={etiqueta}
      value={valor}
      onChange={(e) => cambiar(e.target.value)}
      autoComplete="off"
      spellCheck={false}
      // biome-ignore lint/a11y/noAutofocus: solo se pide al abrir algo para buscar.
      autoFocus={autoFocus}
    />
  </label>
);
