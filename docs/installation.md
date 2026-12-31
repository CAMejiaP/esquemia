# Installation guide

[Español](instalacion.md) · **English**

Run every command in the folder where you cloned Esquemia. If your user cannot use Docker directly, put `sudo` before each `docker`.

- [Install](#install)
- [Configure](#configure)
- [Sign in with Active Directory or OpenLDAP](#sign-in-with-active-directory-or-openldap)
- [Connect to existing databases](#connect-to-existing-databases)
- [Rehearse the changes and undo them](#rehearse-the-changes-and-undo-them)
- [Approve changes before they go in](#approve-changes-before-they-go-in)
- [Testing on other engines](#testing-on-other-engines)
- [Open it to other machines over HTTPS](#open-it-to-other-machines-over-https)
- [Open it to anyone](#open-it-to-anyone)
- [Update](#update)
- [Backups](#backups)
- [Restore a backup](#restore-a-backup)
- [Move to another server](#move-to-another-server)
- [Recover access without email](#recover-access-without-email)
- [Uninstall](#uninstall)

## Install

You need Git and Docker with Docker Compose. You do not need the engine you are designing for: Esquemia generates the scripts without it.

```bash
git clone https://github.com/CAMejiaP/esquemia
cd esquemia
docker compose up -d
```

Docker downloads the published image. If it cannot find it, it builds it from the code, which takes a few minutes.

Open <http://localhost:3000>. The first account created is the admin, so create it before you share the address. Right after that, Esquemia lets you choose the language, who can create accounts, your organization's directory and the email. Everything is optional and can be changed later in **Administration**.

On a new installation sign-up starts closed: nobody else can create an account until you open it.

At first Esquemia can only be opened from the server itself. To open it from another machine, the best option is to [put it behind HTTPS](#open-it-to-other-machines-over-https). On a trusted network it is enough to write `PUERTO_WEB=3000` in a `.env` file, run `docker compose up -d` and open `http://SERVER-IP:3000`.

## Configure

Everything is optional. Copy `.env.example` as `.env`, adjust what you need and apply the changes. The variable names and the comments in that file are in Spanish; this table explains each one:

```bash
cp .env.example .env
docker compose up -d
```

| Variable                | What it is for                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `PUERTO_WEB`            | Port where it opens. Without it, `127.0.0.1:3000`: only from the server itself. With `3000`, from the whole network      |
| `URL_PUBLICA`           | Address people use to open it, for example `https://esquemia.example.com`. It is used in links                           |
| `CONFIAR_PROXY`         | `yes` when there is a reverse proxy that sends `X-Forwarded-For`. Without a proxy, leave it empty                        |
| `SMTP_URL`              | Mail server, for example `smtps://user:password@smtp.example.com`. It also requires `URL_PUBLICA` and `CORREO_REMITENTE` |
| `CORREO_REMITENTE`      | Address the emails are sent from                                                                                         |
| `IDIOMA`                | Language of the server's commands and logs: `en`, `es`, `pt`, `fr`, `de`, `it`, `zh` or `ja`. Without it, Spanish        |
| `SERVIDORES_PERMITIDOS` | The only servers Esquemia can [connect to for reading a database](#connect-to-existing-databases). Empty means no limit  |

Email can also be set up in **Administration**, with a test message and without a restart. If it is in `.env`, `.env` wins.

With a mail server, Esquemia confirms email addresses and sends the links to recover passwords. Without it, the admin creates those links in **Administration**, and signing up reveals whether an email already has an account.

## Sign in with Active Directory or OpenLDAP

People in your organization can sign in with the user they already have. This is optional, and accounts with an Esquemia password keep working even if the directory does not respond.

Every change to Esquemia is tested with Samba as Active Directory and with OpenLDAP. It has not been tested with Windows Server yet: if you use it, [tell us how it went](https://github.com/CAMejiaP/esquemia/issues).

1. Create the admin account in Esquemia, if it does not exist yet. That one always has its own password.
2. In the directory, create a normal account, without special permissions, for Esquemia to look people up.
3. In Esquemia, open **Administration**, **Your organization’s users**. Type the server and the account, test with someone's user and save. It is used from that moment, without a restart.

The password is stored encrypted and is not shown again. If you change the server, the account or the certificate, you have to type it again.

### Set it up in `.env`

Use this to keep the settings out of the interface: what is in `.env` wins, and it can no longer be changed in **Administration**.

1. Add this to `.env`. The single quotes avoid problems with symbols in the password:

   ```
   LDAP_URL='ldaps://dc.example.com'
   LDAP_BASE='DC=example,DC=com'
   LDAP_USUARIO='esquemia@example.com'
   LDAP_CLAVE='password of that account'
   LDAP_GRUPO_ADMIN='CN=Esquemia Admins,OU=Groups,DC=example,DC=com'
   ```

2. Apply the changes and test with someone's user:

   ```bash
   docker compose up -d
   docker compose exec esquemia esquemia directory ana
   ```

   It shows their name, their email and whether they are an admin or can connect databases, or the reason it did not work. The command also works with what you set up in **Administration**.

| Variable                | What it is for                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `LDAP_URL`              | Directory server. Use the name that appears in its certificate, not the IP                                             |
| `LDAP_TIPO`             | Type of directory: `ad`, the usual one, or `openldap`                                                                  |
| `LDAP_BASE`             | Where to look for people                                                                                               |
| `LDAP_USUARIO`          | Account Esquemia searches with. In OpenLDAP it is its DN, such as `cn=esquemia,dc=example,dc=com`                      |
| `LDAP_CLAVE`            | Password of that account                                                                                               |
| `LDAP_GRUPO_ADMIN`      | DN of the group that administers Esquemia. In Active Directory, groups nested inside it also count                     |
| `LDAP_GRUPO_CONEXIONES` | DN of the group that can [create database connections](#connect-to-existing-databases)                                 |
| `LDAP_FILTRO`           | Condition to sign in, such as `(memberOf=CN=Team,OU=Groups,DC=example,DC=com)`. Without it, the whole organization can |
| `LDAP_CA`               | Content of your authority's certificate, if it is internal. It can take several lines inside the quotes                |
| `LDAP_SIN_CIFRAR`       | `yes` to use `ldap://` without encryption. Passwords travel in plain sight: only for testing                           |

With `ldap://`, Esquemia encrypts the connection with StartTLS.

If the test says the certificate is not trusted, it was signed by an internal authority. On the Windows certificate server, `certutil -ca.cert ca.cer` and `certutil -encode ca.cer ca.pem` leave in `ca.pem` what goes in the certificate field, or in `LDAP_CA`:

```
LDAP_CA='-----BEGIN CERTIFICATE-----
MIID...
-----END CERTIFICATE-----'
```

### How it works

- **Accounts:** they are created the first time someone signs in, even if sign-up is closed. People sign in with their user or their email. The email comes from the directory; in Active Directory, if there is none, the user principal name is used (`ana@example.com`).
- **People who already had an account** with the same email sign in with their Esquemia password and link it to their user in **Your account**.
- **Administration and connections:** each group grants its level at sign-in and removes it when the person leaves the group. People who received it inside Esquemia keep it.
- **Departures:** every hour, the sessions of people who are no longer active in the directory are closed, also when their Active Directory account expired. If someone linked an account that had its own password, that password still works.

If you stop using the directory, choose **Don’t use** in **Administration** or delete `LDAP_URL`. People who only signed in with it need a password link, which is created in **Administration**.

## Connect to existing databases

Esquemia can read a database, draw its diagram and, once you change it, write the script that takes the database to the new design. It only looks at the structure: it does not read the data or change the database. You review the script and run it yourself.

Connections belong to the project. Add them in its **Databases** tab, when you create a diagram, or in **Real database**, at the bottom of one you already have.

The admin decides in **Administration** what each account can do:

| Level              | Uses the databases of their projects | Creates and changes connections | Manages accounts |
| ------------------ | ------------------------------------ | ------------------------------- | ---------------- |
| User               | Yes                                  | No                              | No               |
| Connects databases | Yes                                  | Yes                             | No               |
| Admin              | Yes                                  | Yes                             | Yes              |

New accounts start as **User**. Each person's role in the project also counts: editors and the owner read its databases, and viewers only see their names. The owner can remove any connection from their project.

People who connect databases can make Esquemia connect to any server it reaches on your network, so give that level only to someone you trust. To limit those accounts too, write in `.env` the only allowed servers, separated by commas:

```
SERVIDORES_PERMITIDOS=db.example.com,10.0.0.0/24,*.internal.local:5432
```

- **From Docker**, `localhost` is the Esquemia container and not your server. If the database is on the same machine, write its name or its network address, and check that it accepts connections from there.
- **The database account** does not need permission to read data. When you create the connection, Esquemia shows you the commands to make one that only sees the structure.
- **Encryption** is on and checks the certificate. If your organization signed it, you can paste its certificate in the connection.
- **The password** is saved for the project or typed by each person for each reading: whoever creates the connection chooses. When saved, the others read the database without seeing it. It is encrypted with a key that Esquemia creates in `/datos/esquemia.clave`, outside the database. Anyone who takes the whole server, including that file, could read it.
- **In MongoDB**, write the name of one of the servers. `mongodb+srv://` addresses, like those of Atlas, are not supported.
- **In SQLite** none of this is needed: you open the file and it is read in the browser, without uploading it.

If you come from 1.4.0, your connections appear in each project as **without a project**: only you see them, and from there you move them to the one you want. The server list in Administration is no longer used. If you need it, copy it to `SERVIDORES_PERMITIDOS`: the server log shows it once at startup.

### Notices when something changes

Each diagram remembers which connection it came from. In **Real database** you see when it was last checked, and **Compare now** reads it again and compares it.

With **Check every day**, Esquemia does the same once a day and tells you in the diagram and on its card in the project. It separates two cases:

- **Database changed:** someone modified it on their own. You choose what to bring into the diagram.
- **Script not run yet:** the diagram has had changes for more than a day that the database does not have.

It is off by default. People who can connect databases turn it on, because the server connects by itself, and anyone who edits the diagram can turn it off. It needs the saved password: if the password or the connection is deleted, checking stops and the diagram says so. If the database does not respond, it tries again the next day. Viewers only see that there are differences. There is no daily check in SQLite, because the file is opened in the browser.

### Before you run the changes

Before you run a change script, make a copy of the database and try it there. Anything that deletes data is at the end, commented out.

## Rehearse the changes and undo them

In **Script**, with **Only the changes**, the **Rehearse** button runs the script on an empty database that is deleted when it finishes. Esquemia copies there the structure from the last time your database was read, adds made-up rows, runs the changes, checks that everything matches the diagram, and finally undoes them. If something fails, it marks the line and explains why.

After that, **Undo them** has the script that puts the database back as it was, already tested in that rehearsal. You can also rehearse inside a proposal: its reviewers see who did it, when and how it went. It is there to inform them, and is not required to approve.

- **Where it runs:** PostgreSQL, SQLite, MySQL and MariaDB, in the browser. The others, on the [test engines](#testing-on-other-engines). Your real database is not touched, and its connections are not used.
- **Who can rehearse:** the owner and the editors. On PostgreSQL and SQLite, viewers can too, from the editor.
- **Undoing does not bring data back.** If a change deleted a column, the script creates it again, empty. And removing what is new deletes anything already saved in it, so that part is commented out.
- **What a rehearsal cannot see:** how long it will take with your data, whether some of it does not fit the new type, or what your database has that Esquemia does not draw. It does not rehearse what is commented out at the end of the script either. You still need the backup.
- **Limit:** 60 seconds.

## Approve changes before they go in

Diagrams that were read from a real database, and those with the shield on, do not change directly. You edit as usual, and your first change creates a copy that only you see: the editor tells you, and you go on in the same screen. If you undo everything, the copy goes away by itself.

When you finish, open **Changes**: **Send for approval** asks what changes and who reviews it. You can also **Discard** the copy, or see the **Original** without leaving it. In other diagrams, **Propose a change** opens the copy when you want one.

The reviewer sees the changes marked on the diagram and the script that would have to be run, comments on them and chooses:

- **Approve:** the changes go into the diagram, and the history keeps a version with the title of the proposal. The real database does not change: you run the script yourself.
- **Request changes:** the proposal goes back to the person who made it, with the comment.

They are all in **Proposals**, on the project page, where you also see which ones are waiting for you. Only their author sees the ones that have not been sent yet, and **Withdraw** takes a sent one back to that state. With `SMTP_URL`, whoever has to review or fix one also gets an email.

- **Who approves:** the project owner, and the editors given **Editor, can approve** in **Share**. One is enough. Viewers can look and comment. Whoever can approve can also put their own changes in with **Apply to the diagram**, and it is recorded that nobody else reviewed them.
- **Require it on a diagram:** the owner turns it on with the shield next to its name. From then on nobody changes its tables directly, not even by importing, bringing something from the real database or going back to an earlier version. Moving, coloring, grouping, adding notes and describing the database or its views and routines stays free. It is off by default. In a diagram read from a real database it is always required, except when it is drawn for the first time.
- **If another proposal is approved**, the other copies receive what is new without losing their own changes.
- **If two people change the same thing**, the proposal says so, and the person who made it chooses what to keep before it is approved.
- **When it reaches the database:** when the real database is read after the approval, the proposal becomes "Already in the database", or says that the script still has to be run.

The script of a proposal that is not approved says so on its first line.

## Testing on other engines

Views, functions, procedures and triggers can be tried from the editor, on a throwaway database with made-up data. PostgreSQL and SQLite run in the browser and need nothing. So do MySQL and MariaDB, if Esquemia is opened over HTTPS or from the same computer with `localhost`.

SQL Server, Oracle and MongoDB do not run in a browser. Without a test engine, Esquemia **checks** their code without running it: it finds syntax errors and, in SQL Server and Oracle, wrong names and types too. Checking is not running: the screen says what is left to verify.

To really run any of those five there are separate containers, which you turn on only if you want them. If you turn on the MySQL or the MariaDB one, that one is used instead of the browser's:

| Engine     | Name        | Memory, roughly | Limit  |
| ---------- | ----------- | --------------- | ------ |
| MySQL      | `mysql`     | 250 MB          | 1 GB   |
| MariaDB    | `mariadb`   | 100 MB          | 512 MB |
| SQL Server | `sqlserver` | 800 MB          | 2 GB   |
| MongoDB    | `mongodb`   | 400 MB          | 1 GB   |
| Oracle     | `oracle`    | 2 to 4 GB       | 5 GB   |

Create a password with `openssl rand -hex 24` and write the ones you want in `.env`, separated by commas:

```
COMPOSE_PROFILES=mysql,mongodb
CLAVE_DE_PRUEBAS=the password you got
```

Then run `docker compose up -d`. The first time, they take a moment to be ready. To turn one off, take it out of the list, run `docker compose up -d` again and then `docker compose rm -sf pruebas-mysql`, with its name.

- **If something fails,** you see the line, what happened and how to fix it, next to the engine's original message. When the fix is known, a button writes it.
- **They are also used to rehearse** the scripts of those engines: the one that creates everything and the one with the changes.
- **Who can test:** the project owner and its editors. Viewers see the code but cannot run it.
- **Each test** has its own database and its own account, which cannot reach any other, and both are deleted when it finishes. Anything that takes more than 10 seconds is stopped.
- **Your databases are never used.** The connections of your projects cannot be used for testing, and the test containers are on a network with no way out and no published ports. If Esquemia finds a database there that it did not create, it does not test there.
- **The password** is set the first time each engine is turned on. To change it, turn the engine off and delete its volume, which holds nothing of yours: `docker volume rm esquemia_pruebas-mysql`.
- **SQL Server** only starts if you accept [its license](https://go.microsoft.com/fwlink/?linkid=857698) with `ACCEPT_EULA=Y` in `.env`. The Express edition is used.
- **Oracle** uses the free [gvenzl/oracle-free](https://github.com/gvenzl/oci-oracle-free) image.
- **Processors:** SQL Server only has an image for `amd64`. MongoDB needs AVX, and MySQL 8.4 an `x86-64-v2` processor: computers from before 2011 usually cannot run them.

## Open it to other machines over HTTPS

Passwords travel over the network, so only publish Esquemia on the internet behind a proxy with HTTPS. With [Caddy](https://caddyserver.com) installed on the same server, this `Caddyfile` is enough:

```
esquemia.example.com {
  reverse_proxy localhost:3000
}
```

And in `.env`:

```
PUERTO_WEB=127.0.0.1:3000
URL_PUBLICA=https://esquemia.example.com
CONFIAR_PROXY=yes
```

Live editing uses WebSocket. Caddy and Tailscale Serve let it through without any configuration; with nginx, add this inside its `location`:

```
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

If the proxy does not allow it you can still work, but cursors are not shown and other people's changes take a few seconds.

If anyone can reach the address, create your account first and leave sign-up closed in **Administration**.

## Open it to anyone

All of this is off by default. It’s for when anyone will be able to create an account on your Esquemia:

| Variable                               | What it is for                                                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MB_POR_CUENTA`                        | How many MB each account’s projects can take up, history included. When full, the oldest unnamed versions are deleted first                                                |
| `MAXIMO_CUENTAS`                       | How many accounts fit. If emails are confirmed, only confirmed ones count, and the rest are deleted automatically                                                          |
| `TURNSTILE_SITIO`, `TURNSTILE_SECRETA` | The site key and secret key of [Turnstile](https://developers.cloudflare.com/turnstile/), free on Cloudflare, so a program can’t create accounts or request password links |
| `PUERTO_ADMINISTRACION`                | Another port, like `3001`; administration works only through it                                                                                                            |
| `SIN_CONEXIONES`                       | `yes` so nobody can connect to a real database from here                                                                                                                   |
| `CONTACTO_PRIVACIDAD`                  | Who to write to. Setting it turns on the privacy page                                                                                                                      |
| `DIAS_DE_COPIAS`                       | How many days you keep backups. The privacy page states it                                                                                                                 |
| `PASA_POR_CLOUDFLARE`                  | `yes` when visits arrive through Cloudflare. The privacy page states it                                                                                                    |
| `VERSION_SIN_CUENTA`                   | The address of an online version without accounts, to join it to this one: people bring in what they made there. Both on one domain                                        |

Also set up email and leave **Ask people to confirm their email** on.

With `PUERTO_ADMINISTRACION`, on the public address the administrator’s account is like any other: it sees its projects, but not Administration. The first account can’t be created there either. Don’t publish that port to the internet. With Docker, publish it only to the server itself in a `compose.override.yaml`:

```yaml
services:
  esquemia:
    ports: ["127.0.0.1:3001:3001"]
```

The proxy or tunnel must point only to port 3000.

## Update

Make a [backup](#backups) first: the database is upgraded at startup, and an earlier version can no longer open it.

```bash
git pull
docker compose pull
docker compose up -d
```

Before upgrading the database, Esquemia leaves the previous one in the volume as `esquemia-antes-de-actualizar.db`. It helps if something goes wrong during the update, but it is on the same disk: it does not replace your backup.

## Backups

This command saves all the data in one file. Esquemia can stay in use.

```bash
docker compose exec -T esquemia esquemia backup < /dev/null > esquemia-backup.db
```

It finishes in a few seconds. If it does not, stop it with Ctrl+C and copy the whole folder with Esquemia stopped:

```bash
docker compose stop
docker compose cp esquemia:/datos ./data-backup
docker compose up -d
```

The backup contains the emails, the password hashes and all the projects. Keep it off the server and somewhere private, together with your `.env`.

It does not include the key that encrypts the passwords of the [connections](#connect-to-existing-databases), the directory and the email: after you restore it on another server, everything is still there and those passwords have to be typed again. The whole folder does include that key.

To make one every night at 3 and keep the last 30 days, create the `backups` folder and add this with `crontab -e`, changing the path to yours:

```
0 3 * * * cd /path/to/esquemia && docker compose exec -T esquemia esquemia backup < /dev/null > backups/$(date +\%F).db && find backups -name '*.db' -mtime +30 -delete
```

## Restore a backup

**All** the data is replaced with the data in the backup.

```bash
docker compose stop
docker compose run --rm -T esquemia esquemia restore < esquemia-backup.db
docker compose up -d
```

The command checks the backup before touching anything. It also upgrades it to the version that runs it: to go back to an earlier version, change the image in `compose.yaml` first and then restore. The data that was there stays in the volume as `esquemia-anterior.db`, until the next restore. To recover it:

```bash
docker compose run --rm -T esquemia cat /datos/esquemia-anterior.db > previous.db
```

## Move to another server

1. Make a backup on the old server and copy it to the new one, together with the `.env`.
2. On the new one, clone Esquemia and [restore the backup](#restore-a-backup). There is no need to create an account first.

## Recover access without email

If nobody can sign in to create the link in **Administration**, create it on the server. It also works to give a password to an account that only signs in through the directory:

```bash
docker compose exec esquemia esquemia link ana@example.com
```

## Uninstall

`docker compose down` stops Esquemia and keeps the data. `docker compose down -v` also **deletes all the data**.
