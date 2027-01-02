# Colaborar con Esquemia

**Español** · [English](CONTRIBUTING.en.md)

Gracias por ayudar. Se agradecen los reportes de errores, las ideas y los cambios de código.

## Reportar un error o proponer algo

Abre un [issue](https://github.com/CAMejiaP/esquemia/issues). Para un error, cuenta qué hiciste, qué esperabas y qué pasó, con tu versión de Esquemia y tu navegador. Si falla un script generado, incluye el script y el mensaje del motor, con su versión.

Los problemas de seguridad se reportan en privado: lee [SECURITY.md](SECURITY.md).

Antes de escribir un cambio grande, abre un issue para acordar cómo hacerlo.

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

La [versión en línea](https://esquemia.com/app/) es la misma interfaz sin servidor: `paquetes/web/src/demo` contesta en lugar de la API y guarda en el navegador. Si la interfaz usa una ruta nueva de la API, agrégala también ahí. Se compila con `npm run build:demo`. Para que ofrezca entrar a una Esquemia con cuentas y llevarse lo hecho, se compila con `CUENTAS_EN=https://cuenta.ejemplo.com`; en la página publicada es una variable de GitHub Actions con ese nombre, y sin ella no se ve nada. Lo que solo sale con ella está en `docs/index.html` entre marcas `con-cuentas`, y lo que quita, entre marcas `sin-cuentas`. Del otro lado hace falta `VERSION_SIN_CUENTA`.

## Antes de enviar un cambio

```bash
npm run estilo      # `npx biome check --write .` corrige casi todo
npm run tipos
npm test
npm run test:e2e    # la primera vez: npx playwright install chromium
```

- El código y sus comentarios están en español.
- Los textos que ve la gente se escriben en español con `tr('…')` y su traducción se agrega en `paquetes/nucleo/src/en`. Si falta, `npm run tipos` lo dice. `tr` se llama al mostrar el texto, no al cargar el módulo, porque el idioma puede cambiar.
- Los demás idiomas están en `paquetes/nucleo/idiomas`, uno por archivo, con la frase en español y su traducción. No hace falta completarlos en cada cambio: lo que falte sale en inglés, y `npm run idiomas` lo lista. Corregir una traducción es editar ese archivo. Para agregar un idioma, crea su archivo, ponlo en `paquetes/nucleo/src/idioma.ts` y `npm run tipos` dice qué más falta.
- La página, la guía, el README y este documento existen en los dos idiomas: cambia ambos. Si no escribes uno de los dos, dilo en el pull request.
- Todo cambio de comportamiento lleva su prueba.
- Si cambias la base de Esquemia, agrega un archivo nuevo en `paquetes/servidor/migraciones`. No edites los que ya existen.
- Si cambias un generador, ejecuta los scripts en bases reales, que es la única forma de saber que funcionan. Indica una o varias separadas por comas. Cada prueba crea su propia base y la borra, menos en Oracle: ahí **borra todas las tablas del usuario** con el que entra, así que dale uno que solo sirva para probar. SQLite se prueba sin instalar nada:

```bash
docker run -d -p 3306:3306 -e MYSQL_ALLOW_EMPTY_PASSWORD=yes mysql:8.4
docker run -d -p 3307:3306 -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=yes mariadb:11.4
docker run -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust pgvector/pgvector:pg19
docker run -d -p 1433:1433 -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=Esquemia_2026 mcr.microsoft.com/mssql/server:2022-latest
docker run -d -p 1521:1521 -e ORACLE_PASSWORD=Esquemia_2026 -e APP_USER=esquemia -e APP_USER_PASSWORD=Esquemia_2026 gvenzl/oracle-free:slim-faststart
docker run -d -p 27017:27017 mongo:8.0
MYSQL_URLS=mysql://root@127.0.0.1:3306 \
  MARIADB_URLS=mysql://root@127.0.0.1:3307 \
  POSTGRES_URLS=postgres://postgres@127.0.0.1:5432/postgres \
  SQLSERVER_URLS=mssql://sa:Esquemia_2026@127.0.0.1:1433 \
  ORACLE_URLS=oracle://esquemia:Esquemia_2026@127.0.0.1:1521/FREEPDB1 \
  MONGO_URLS=mongodb://127.0.0.1:27017 npm test
```

- Si cambias la entrada con el directorio, pruébala con un Active Directory (Samba) y un OpenLDAP reales:

```bash
docker compose -f paquetes/servidor/test/directorios/compose.yaml up -d --build --wait
AD_URL=ldaps://localhost:3636 AD_URL_STARTTLS=ldap://localhost:3389 OPENLDAP_URL=ldap://localhost:3390 npm test
```

Las pruebas automáticas usan MySQL 5.7, 8.0, 8.4 y 9.7, MariaDB 10.6, 10.11, 11.4 y 12.3, PostgreSQL 14, 16 y 19, SQL Server 2017, 2019, 2022 y 2025, Oracle 18c, 21c y 26ai y MongoDB 7.0, 8.0 y 9.0.

## Publicar una versión

1. Cambia la versión en los cuatro `package.json` y ejecuta `npm install`.
2. Ejecuta `npm run idiomas` y completa lo que falte: con textos sin traducir, la versión no se publica.
3. Espera a que las pruebas de `main` pasen.
4. Crea la etiqueta: `git tag v1.2.3 && git push origin v1.2.3`. Eso publica la imagen en `ghcr.io/camejiap/esquemia`. Si el repositorio tiene la variable `DOCKERHUB_USUARIO` y el secreto `DOCKERHUB_CLAVE`, también la copia a Docker Hub. La descripción de su página está en `.github/docker-hub.md` y se pega a mano.

## Licencia

Tus aportes se publican con la licencia del proyecto, [AGPL-3.0](LICENSE).
