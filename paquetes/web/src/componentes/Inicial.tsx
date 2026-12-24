/** Círculo con la inicial de una cuenta. El nombre está al lado. */
export const Inicial = ({ nombre }: { nombre: string }) => (
  <span className="inicial" aria-hidden="true">
    {[...nombre.trim()][0]?.toUpperCase() ?? '?'}
  </span>
);
