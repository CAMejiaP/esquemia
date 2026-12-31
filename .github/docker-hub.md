# Esquemia

**Design SQL and MongoDB databases in a diagram, and export the script that creates them.** Free, open source and self-hosted.

[Use it online](https://esquemia.com/app/) · [Website](https://esquemia.com/en/) · [GitHub](https://github.com/CAMejiaP/esquemia) · [Installation guide](https://github.com/CAMejiaP/esquemia/blob/main/docs/installation.md) · [Guía en español](https://github.com/CAMejiaP/esquemia/blob/main/docs/instalacion.md)

![Esquemia editor with the diagram of a store](https://raw.githubusercontent.com/CAMejiaP/esquemia/main/docs/editor-en.png)

## What it does

- **Draw everything:** create tables or collections and drag from one field to another to connect them. The foreign key and its index are created for you.
- **Start from what you have:** import an SQL or MongoDB script or a SQLite file, or connect to a database to read its structure.
- **Change a database safely:** edit the diagram and get the `ALTER TABLE` script. Esquemia never runs it on your database: you review it and run it.
- **Rehearse it first:** the script runs on a throwaway database, and you also get the script that undoes it, already tested.
- **Views, functions, procedures and triggers:** write them with help and try them on a throwaway database. MySQL, MariaDB, PostgreSQL and SQLite run in your browser.
- **Take it with you:** export to PNG, SVG, Mermaid, DBML or JSON, and document the database in Markdown.
- **Work as a team:** share projects, edit the same diagram at the same time, and approve changes before they go in.
- **Keep it yours:** all the data stays on your server. It has its own accounts, and can also use Active Directory or OpenLDAP.

The interface is in English, Spanish, Portuguese, French, German, Italian, Chinese and Japanese.

## Supported databases

MySQL · MariaDB · PostgreSQL · SQL Server · Oracle · SQLite · MongoDB

You do not need any of them installed to design and export.

## Install

You need Docker with Docker Compose 2.24 or later.

**1. Create a folder** and save this in it as `compose.yaml`:

```yaml
services:
  esquemia:
    image: esquemia/esquemia:2
    restart: unless-stopped
    ports:
      - "${PUERTO_WEB:-127.0.0.1:3000}:3000"
    env_file:
      - path: .env
        required: false
    volumes:
      - datos:/datos
    init: true
    read_only: true
    tmpfs: /tmp
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]

volumes:
  datos:
```

**2. Start Esquemia** from that folder. If your user cannot use Docker directly, put `sudo` before `docker`.

```bash
docker compose up -d
```

**3. Open <http://localhost:3000>** and create your account. The first account is the admin, so create it before you share the address. Esquemia then offers to set up the language, who can sign up, Active Directory or OpenLDAP, and email. You can skip it.

## Your first diagram

1. Select **New project** and give it a name.
2. Select **New diagram**, choose the database engine, and start blank or with an example such as **Online store**.
3. Select **+ Table** and add its fields.
4. Drag from one field to another to connect two tables.
5. Check that the bottom line says **No warnings**, then select **Script** to copy or download the script.

Do you already have a database? Use **Import an SQL script**, in the **⋯** menu, or **Real database**, at the bottom, to read its structure.

## Configure

Everything is optional. Create a file named `.env` next to `compose.yaml` with the settings you need, then run `docker compose up -d` again.

| Variable                | What it is for                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `PUERTO_WEB`            | Port where it opens. By default, `127.0.0.1:3000`: only from the same machine. With `3000`, from the whole network    |
| `URL_PUBLICA`           | Address people use to open it, for example `https://esquemia.example.com`                                             |
| `CONFIAR_PROXY`         | `yes` when it is behind a reverse proxy that sends `X-Forwarded-For`                                                  |
| `SMTP_URL`              | Mail server, for example `smtps://user:password@smtp.example.com`. It also needs `URL_PUBLICA` and `CORREO_REMITENTE` |
| `CORREO_REMITENTE`      | Address the emails are sent from                                                                                      |
| `IDIOMA`                | `en` for the server's commands and logs to be in English                                                              |
| `SERVIDORES_PERMITIDOS` | The only servers it can connect to for reading a database, separated by commas                                        |

Email and signing in with Active Directory or OpenLDAP can also be set up from the interface, in **Administration**. See [the guide](https://github.com/CAMejiaP/esquemia/blob/main/docs/installation.md#sign-in-with-active-directory-or-openldap).

## Open it to other people

Passwords travel over the network, so put Esquemia behind HTTPS. With [Caddy](https://caddyserver.com) on the same server, this `Caddyfile` is enough:

```
esquemia.example.com {
  reverse_proxy localhost:3000
}
```

And this in `.env`:

```
PUERTO_WEB=127.0.0.1:3000
URL_PUBLICA=https://esquemia.example.com
CONFIAR_PROXY=yes
```

If anyone can reach the address, keep sign-up closed in **Administration**. New installations start that way.

## Back up and restore

Save all the data in one file, without stopping Esquemia:

```bash
docker compose exec -T esquemia esquemia backup < /dev/null > esquemia-backup.db
```

Keep it somewhere private: it contains the emails, the password hashes and all the projects.

To restore it, which replaces **all** the current data:

```bash
docker compose stop
docker compose run --rm -T esquemia esquemia restore < esquemia-backup.db
docker compose up -d
```

## Update

Make a backup first: an earlier version cannot open the data after an update.

```bash
docker compose pull
docker compose up -d
```

## If you cannot sign in

Create a link to set a new password, with the email of the account:

```bash
docker compose exec esquemia esquemia link ana@example.com
```

The [full guide](https://github.com/CAMejiaP/esquemia/blob/main/docs/installation.md) also covers nightly backups, moving to another server and [testing routines on other engines](https://github.com/CAMejiaP/esquemia/blob/main/docs/installation.md#testing-on-other-engines).

## Tags

| Tag      | What you get                                         |
| -------- | ---------------------------------------------------- |
| `2`      | The latest version 2. Recommended                    |
| `2.x`    | The latest fixes for one minor version               |
| `2.x.y`  | Exactly that version                                 |
| `latest` | The latest version, even if the major number changes |

The numbers of every version are in the [releases](https://github.com/CAMejiaP/esquemia/releases).

Every tag works on `linux/amd64` and `linux/arm64`. The same image is on GitHub as `ghcr.io/camejiap/esquemia`.

## En español

Esquemia es una herramienta gratuita y de código abierto para diseñar bases de datos SQL y MongoDB en un diagrama y exportar el script que las crea. Se instala en tu propio servidor y tus datos se quedan ahí.

Para instalarla, guarda el `compose.yaml` de arriba, ejecuta `docker compose up -d` y abre <http://localhost:3000>. La primera cuenta que se crea es la administradora.

[Usarla en línea](https://esquemia.com/app/) · [Página](https://esquemia.com/) · [Guía de instalación](https://github.com/CAMejiaP/esquemia/blob/main/docs/instalacion.md)

## Help and license

Report a problem or suggest an idea in [GitHub Issues](https://github.com/CAMejiaP/esquemia/issues). If Esquemia is useful to you, you can [donate on Ko-fi](https://ko-fi.com/esquemia).

Esquemia is licensed under [AGPL-3.0](https://github.com/CAMejiaP/esquemia/blob/main/LICENSE).
