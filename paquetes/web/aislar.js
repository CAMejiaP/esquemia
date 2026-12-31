// En la página de Esquemia no se pueden poner cabeceras, y MySQL y MariaDB necesitan dos para correr
// en el navegador: las que aíslan esta página de las demás. Este archivo las agrega aquí mismo. No
// guarda nada, y lo demás pasa sin tocarlo.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.mode !== 'navigate' && request.destination !== 'worker') return;
  e.respondWith(
    fetch(request).then(async (x) => {
      // Una redirección la sigue el navegador.
      if (!x.status) return x;
      // Safari pregunta si cambió lo que ya tiene, y con un «no cambió» no abre el Worker.
      if (x.status === 304) x = await fetch(request.url);
      const headers = new Headers(x.headers);
      headers.set('cross-origin-opener-policy', 'same-origin');
      headers.set('cross-origin-embedder-policy', 'require-corp');
      headers.set('cross-origin-resource-policy', 'same-origin');
      if (request.destination === 'worker') {
        // Lo que corre aparte para probar código solo puede pedir sus propios archivos.
        const { scope } = self.registration;
        headers.set(
          'content-security-policy',
          `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src ${scope}motores/ ${scope}assets/`,
        );
      }
      return new Response(x.body, { status: x.status, statusText: x.statusText, headers });
    }),
  );
});
