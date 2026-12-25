# Contributing to Esquemia

[Español](CONTRIBUTING.md) · **English**

Thank you for helping. Bug reports, ideas and code changes are all welcome, in English or Spanish.

## Report a bug or suggest something

Open an [issue](https://github.com/CAMejiaP/esquemia/issues). For a bug, tell us what you did, what you expected and what happened, with your Esquemia version and your browser. If a generated script fails, include the script and the message from MySQL, PostgreSQL or MongoDB.

Security problems are reported privately: read [SECURITY.md](SECURITY.md#security).

What is planned is in the [roadmap](ROADMAP.md). Before writing a large change, open an issue to agree on how to do it.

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

The [online demo](https://camejiap.github.io/esquemia/demo/) is the same interface without a server: `paquetes/web/src/demo` answers instead of the API and saves in the browser. If the interface uses a new API route, add it there too. Build it with `npm run build:demo`.

## Before sending a change

```bash
npm run estilo      # `npx biome check --write .` fixes almost everything
npm run tipos       # types
npm test
npm run test:e2e    # the first time: npx playwright install chromium
```

- The code and its comments are in Spanish.
- Text that people see is written in Spanish with `tr('…')`, and its translation goes in `paquetes/nucleo/src/en`. If it is missing, `npm run tipos` says so. Call `tr` when the text is shown, not when the module loads, because the language can change.
- The website, the guide, the README, the roadmap and this document exist in both languages: change both. If you do not write one of them, say so in the pull request.
- Every change in behavior comes with its test.
- If you change Esquemia's database, add a new file in `paquetes/servidor/migraciones`. Do not edit the existing ones.
- If you change a generator, run the scripts on real databases, which is the only way to know they work. Give one or several, separated by commas. Each test creates its own database and deletes it:

```bash
docker run -d -p 3306:3306 -e MYSQL_ALLOW_EMPTY_PASSWORD=yes mysql:8.4
docker run -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:19
docker run -d -p 27017:27017 mongo:8.0
MYSQL_URLS=mysql://root@127.0.0.1:3306 \
  POSTGRES_URLS=postgres://postgres@127.0.0.1:5432/postgres \
  MONGO_URLS=mongodb://127.0.0.1:27017 npm test
```

- If you change directory sign-in, test it with a real Active Directory (Samba) and a real OpenLDAP:

```bash
docker compose -f paquetes/servidor/test/directorios/compose.yaml up -d --build --wait
AD_URL=ldaps://localhost:3636 AD_URL_STARTTLS=ldap://localhost:3389 OPENLDAP_URL=ldap://localhost:3390 npm test
```

The automated tests use MySQL 8.4 and 9.7, PostgreSQL 15 and 19, and MongoDB 8.0 and 9.0.

## Release a version

1. Change the version in the four `package.json` files and run `npm install`.
2. **Mandatory for every update, however small:** do the hardening and the bug review below before merging the changes into `main`, because `main` publishes the website and the demo.
3. Wait for the tests on `main` to pass.
4. Create the tag: `git tag v1.2.3 && git push origin v1.2.3`. That publishes the image at `ghcr.io/camejiap/esquemia`.

### Hardening

- Permissions: nobody sees or changes what they should not, even when calling the API directly.
- Data from outside (forms, imported scripts, the directory): it is validated and cannot inject anything into the page or the generated script.
- Dependencies with no known flaws: `npm audit`.
- Passwords, sessions and keys: they do not appear in logs or responses.

### Bug review

- Read every change since the previous version looking for bugs, not only the latest ones.
- Run all the tests, including those on real databases.
- Use what is new and what was already there by hand, in both languages and in the demo.
- Update an installation of the previous version and check that it keeps its accounts and diagrams.

Whatever you find is fixed, with its test, before the release. If something is left that is not a security problem and does not put data at risk, say so in the release notes.

## License

Your contributions are published under the project's license, [AGPL-3.0](LICENSE).
