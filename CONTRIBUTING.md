# Colaborar con Esquemia

**Español** · [English](CONTRIBUTING.en.md)

Gracias por ayudar. Se agradecen los reportes de errores, las ideas y los cambios de código.

## Reportar un error o proponer algo

Abre un [issue](https://github.com/CAMejiaP/esquemia/issues). Para un error, cuenta qué hiciste, qué esperabas y qué pasó, con tu versión de Esquemia y tu navegador. Si falla un script generado, incluye el script y el mensaje de MySQL, PostgreSQL o MongoDB.

Los problemas de seguridad se reportan en privado: lee [SECURITY.md](SECURITY.md).

Lo que se piensa hacer está en el [roadmap](ROADMAP.es.md). Antes de escribir un cambio grande, abre un issue para acordar cómo hacerlo.

## Preparar el proyecto

Necesitas Node.js 26 o posterior.

```bash
npm install
npm run dev:servidor   # API en http://localhost:3000
npm run dev:web        # interfaz en http://localhost:5173
```

| Carpeta             | Contenido                                                                |
| ------------------- | ------------------------------------------------------------------------ |
| `paquetes/nucleo`   | Modelo, validación y generadores de scripts. No depende de los otros dos |
| `paquetes/servidor` | API, cuentas, comandos y guardado en SQLite                              |
| `paquetes/web`      | Interfaz                                                                 |

La [demo en línea](https://camejiap.github.io/esquemia/demo/) es la misma interfaz sin servidor: `paquetes/web/src/demo` contesta en lugar de la API y guarda en el navegador. Si la interfaz usa una ruta nueva de la API, agrégala también ahí. Se compila con `npm run build:demo`.

## Antes de enviar un cambio

```bash
npm run estilo      # `npx biome check --write .` corrige casi todo
npm run tipos
npm test
npm run test:e2e    # la primera vez: npx playwright install chromium
```

- El código y sus comentarios están en español.
- Los textos que ve la gente se escriben en español con `tr('…')` y su traducción se agrega en `paquetes/nucleo/src/en`. Si falta, `npm run tipos` lo dice. `tr` se llama al mostrar el texto, no al cargar el módulo, porque el idioma puede cambiar.
- La página, la guía, el README, el roadmap y este documento existen en los dos idiomas: cambia ambos. Si no escribes uno de los dos, dilo en el pull request.
- Todo cambio de comportamiento lleva su prueba.
- Si cambias la base de Esquemia, agrega un archivo nuevo en `paquetes/servidor/migraciones`. No edites los que ya existen.
- Si cambias un generador, ejecuta los scripts en bases reales, que es la única forma de saber que funcionan. Indica una o varias separadas por comas. Cada prueba crea su propia base y la borra:

```bash
docker run -d -p 3306:3306 -e MYSQL_ALLOW_EMPTY_PASSWORD=yes mysql:8.4
docker run -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:19
docker run -d -p 27017:27017 mongo:8.0
MYSQL_URLS=mysql://root@127.0.0.1:3306 \
  POSTGRES_URLS=postgres://postgres@127.0.0.1:5432/postgres \
  MONGO_URLS=mongodb://127.0.0.1:27017 npm test
```

- Si cambias la entrada con el directorio, pruébala con un Active Directory (Samba) y un OpenLDAP reales:

```bash
docker compose -f paquetes/servidor/test/directorios/compose.yaml up -d --build --wait
AD_URL=ldaps://localhost:3636 AD_URL_STARTTLS=ldap://localhost:3389 OPENLDAP_URL=ldap://localhost:3390 npm test
```

Las pruebas automáticas usan MySQL 8.4 y 9.7, PostgreSQL 15 y 19 y MongoDB 8.0 y 9.0.

## Publicar una versión

1. Cambia la versión en los cuatro `package.json` y ejecuta `npm install`.
2. **Obligatorio en cada actualización, por pequeña que sea:** haz el hardening y la revisión de errores de abajo antes de unir los cambios a `main`, porque `main` publica la página y la demo.
3. Espera a que las pruebas de `main` pasen.
4. Crea la etiqueta: `git tag v1.2.3 && git push origin v1.2.3`. Eso publica la imagen en `ghcr.io/camejiap/esquemia`.

### Hardening

- Permisos: nadie ve ni cambia lo que no le toca, tampoco llamando directo a la API.
- Datos que llegan de fuera (formularios, scripts importados, directorio): se validan y no pueden inyectar nada en la página ni en el script generado.
- Dependencias sin fallos conocidos: `npm audit`.
- Contraseñas, sesiones y claves: no aparecen en los registros ni en las respuestas.

### Revisión de errores

- Lee todos los cambios desde la versión anterior buscando errores, no solo los últimos.
- Ejecuta todas las pruebas, también con las bases reales.
- Usa a mano lo nuevo y lo que ya existía, en los dos idiomas y en la demo.
- Actualiza una instalación de la versión anterior y comprueba que conserva sus cuentas y diagramas.

Lo que encuentres se corrige con su prueba antes de publicar. Si queda algo pendiente que no sea de seguridad ni ponga datos en riesgo, dilo en las notas de la versión.

## Licencia

Tus aportes se publican con la licencia del proyecto, [AGPL-3.0](LICENSE).
