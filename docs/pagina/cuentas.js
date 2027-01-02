// Solo se carga cuando la página ofrece cuentas. Ver paquetes/web/pagina.ts.
{
  const avisar = document.getElementById('cuentas-caidas');
  const entrar = document.querySelector('header .entrar');
  // La pone la versión con cuentas al entrar. No dice de quién es la sesión.
  if (document.cookie.split('; ').some((x) => x.startsWith('esquemia_cuenta='))) {
    entrar.textContent = entrar.dataset.dentro;
  }
  const { origin } = new URL(entrar.href);
  for (const enlace of document.querySelectorAll(`a[href^="${origin}/"]`)) {
    enlace.addEventListener('click', async (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      avisar.textContent = '';
      // Si no contesta, se dice aquí: allá solo habría una página de error.
      const responde = await fetch(`${origin}/api/salud`, {
        credentials: 'omit',
        signal: AbortSignal.timeout(6000),
      }).then(
        (r) => r.ok,
        () => false,
      );
      if (responde) {
        location.assign(enlace.href);
        return;
      }
      avisar.textContent = avisar.dataset.texto;
      avisar.scrollIntoView({ block: 'center' });
    });
  }
}
