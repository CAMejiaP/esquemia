# Contributing to Esquemia

[Español](CONTRIBUTING.md) · **English**

Thank you for helping. Bug reports, ideas and code changes are all welcome, in English or Spanish.

## Report a bug or suggest something

Open an [issue](https://github.com/CAMejiaP/esquemia/issues). For a bug, tell us what you did, what you expected and what happened, with your Esquemia version and your browser. If a generated script fails, include the script and the message from the engine, with its version.

Security problems are reported privately: read [SECURITY.md](SECURITY.md#security).

Before writing a large change, open an issue to agree on how to do it.

## Set up the project

You need Node.js 26 or later.

```bash
npm install
npm run dev:servidor   # API at http://localhost:3000
npm run dev:web        # interface at http://localhost:5173
```

| Folder              | Content                                                              |
| ------------------- | -------------------------------------------------------------------- |
| `paquetes/nucleo`   | Model, validation and script generators. Does not depend on the rest |
| `paquetes/servidor` | API, accounts, commands and storage in SQLite                        |
| `paquetes/web`      | Interface                                                            |

The [online version](https://esquemia.com/app/) is the same interface without a server: `paquetes/web/src/demo` answers instead of the API and saves in the browser. If the interface uses a new API route, add it there too. Build it with `npm run build:demo`. To offer signing in to an Esquemia with accounts and taking the work along, build it with `CUENTAS_EN=https://account.example.com`; on the published page it is a GitHub Actions variable with that name, and without it nothing shows. What only appears with it is in `docs/index.html` between `con-cuentas` marks, and what it removes, between `sin-cuentas` marks. The other side needs `VERSION_SIN_CUENTA`.

## Before sending a change

```bash
npm run estilo      # `npx biome check --write .` fixes almost everything
npm run tipos       # types
npm test
npm run test:e2e    # the first time: npx playwright install chromium
```

- The code and its comments are in Spanish.
- Text that people see is written in Spanish with `tr('…')`, and its translation goes in `paquetes/nucleo/src/en`. If it is missing, `npm run tipos` says so. Call `tr` when the text is shown, not when the module loads, because the language can change.
- The other languages are in `paquetes/nucleo/idiomas`, one per file, with the Spanish phrase and its translation. You do not have to complete them in every change: whatever is missing shows in English, and `npm run idiomas` lists it. To fix a translation, edit that file. To add a language, create its file, add it to `paquetes/nucleo/src/idioma.ts`, and `npm run tipos` says what else is missing.
- The website, the guide, the README and this document exist in both languages: change both. If you do not write one of them, say so in the pull request.
- Every change in behavior comes with its test.
- If you change Esquemia's database, add a new file in `paquetes/servidor/migraciones`. Do not edit the existing ones.
- If you change a generator, run the scripts on real databases, which is the only way to know they work. Give one or several, separated by commas. Each test creates its own database and deletes it, except in Oracle: there it **drops every table of the user** it signs in with, so give it one that is only for testing. SQLite is tested without installing anything:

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

- If you change directory sign-in, test it with a real Active Directory (Samba) and a real OpenLDAP:

```bash
docker compose -f paquetes/servidor/test/directorios/compose.yaml up -d --build --wait
AD_URL=ldaps://localhost:3636 AD_URL_STARTTLS=ldap://localhost:3389 OPENLDAP_URL=ldap://localhost:3390 npm test
```

The automated tests use MySQL 5.7, 8.0, 8.4 and 9.7, MariaDB 10.6, 10.11, 11.4 and 12.3, PostgreSQL 14, 16 and 19, SQL Server 2017, 2019, 2022 and 2025, Oracle 18c, 21c and 26ai, and MongoDB 7.0, 8.0 and 9.0.

## Release a version

1. Change the version in the four `package.json` files and run `npm install`.
2. Run `npm run idiomas` and complete whatever is missing: a version with untranslated text is not published.
3. Wait for the tests on `main` to pass.
4. Create the tag: `git tag v1.2.3 && git push origin v1.2.3`. That publishes the image at `ghcr.io/camejiap/esquemia`. If the repository has the `DOCKERHUB_USUARIO` variable and the `DOCKERHUB_CLAVE` secret, it also copies it to Docker Hub. The description of its page is in `.github/docker-hub.md` and is pasted by hand.

## License

Your contributions are published under the project's license, [AGPL-3.0](LICENSE).
