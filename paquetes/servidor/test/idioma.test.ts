import { afterEach, expect, test } from 'vitest';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
afterEach(() => e.cerrar());

const pedir = (idioma: string, url: string, payload: object) =>
  e.app.inject({ method: 'POST', url, payload, headers: { 'accept-language': idioma } });

test('cada petición se contesta en su idioma, aunque lleguen a la vez', async () => {
  e = crearEntorno();
  await e.registrar('Ana', 'ana@x.com');
  const idiomas = ['en', 'es', 'en-US,en;q=0.9', 'es-GT', 'pl', 'fr'];
  const errores = async (cuenta: object) => {
    const respuestas = await Promise.all(idiomas.map((i) => pedir(i, '/api/cuenta', cuenta)));
    return respuestas.map((r) => r.json().error);
  };
  const esperados = (es: string, en: string, fr: string) => [en, es, en, es, en, fr];

  expect(await errores({ nombre: 'Ana', correo: 'ana@x.com', contrasena: CLAVE })).toEqual(
    esperados(
      'Ya hay una cuenta con ese correo.',
      'There is already an account with that email.',
      'Il existe déjà un compte avec cet e-mail.',
    ),
  );
  expect(await errores({ nombre: '' })).toEqual(
    esperados('Escribe tu nombre.', 'Enter your name.', 'Saisissez votre nom.'),
  );
});

test('el correo va en el idioma de quien lo pide', async () => {
  e = crearEntorno({ conCorreo: true });
  await e.registrar('Ana', 'ana@x.com');
  await pedir('es', '/api/cuenta/recuperar', { correo: 'ana@x.com' });
  await expect.poll(() => e.correos.at(-1)?.texto).toContain('contraseña');
  await pedir('en', '/api/cuenta/recuperar', { correo: 'ana@x.com' });
  await expect.poll(() => e.correos.at(-1)?.texto).toContain('password');
  await pedir('ja', '/api/cuenta/recuperar', { correo: 'ana@x.com' });
  await expect.poll(() => e.correos.at(-1)?.texto).toContain('パスワード');
});
