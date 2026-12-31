# Esquemia

**English** · [Español](README.es.md)

A self-hosted, open source web tool to design databases in a diagram and export the script that creates them, for MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, SQLite or MongoDB.

[Website](https://esquemia.com/en/) · [Use it online](https://esquemia.com/app/) · [Install](#install) · [Docker Hub](https://hub.docker.com/r/esquemia/esquemia) · [Donate](https://ko-fi.com/esquemia)

![Esquemia editor with the diagram of a store](docs/editor-en.png)

- **Everything is drawn:** create tables or collections and drag from one field to another to connect them. The foreign key, its type and its index are created for you. In MongoDB you choose between storing a reference and embedding one document in another.
- **Start from what you already have:** paste or open an SQL script, a MongoDB one or a SQLite file, and Esquemia recognizes the engine, shows you the result and draws its tables, relationships, views and routines. It reads what mysqldump, phpMyAdmin, MySQL Workbench, pg_dump, SQL Server Management Studio, SQL Developer and SQLite's `.dump` write, and tells you what is not imported.
- **Change a real database without touching it:** Esquemia connects to read its structure, draws the diagram and, once you edit it, gives you the script with the changes (`ALTER TABLE`) for you to review and run. In SQLite you just open the file.
- **Rehearse the script before you run it:** the one that creates everything or the one with the changes runs on a database that is deleted when it finishes, with made-up rows. If it fails, you see the line; if it works, the one with the changes also comes with the script that undoes it, already tested.
- **Views, functions, procedures and triggers:** build a view by choosing tables and fields, or write the code with suggestions from your tables and the engine. Parameters, and the table and events of a trigger, can be changed next to the code at any time. Esquemia tells you what each one uses and what would break when you change a table. Try them on a throwaway database with made-up rows: you see what they return, what they changed, or the line that failed. MySQL, MariaDB, PostgreSQL and SQLite run in your browser; on the others the code is checked without running it, unless you turn on a test engine.
- **Complete for each engine:** keys, UNSIGNED, auto-increment, default values, CHECK and indexes in MySQL; arrays, `jsonb`, schemas, custom types (enums, composites and domains), inheritance, and GIN, GiST and partial indexes in PostgreSQL; the types and rules of MariaDB, SQL Server, Oracle and SQLite; nested fields, arrays, validation and indexes in MongoDB.
- **Tested scripts:** with every change to Esquemia, the ones that create the database and the ones that modify it run on real databases, from MySQL 5.7 to 9.7, MariaDB 10.6 to 12.3, PostgreSQL 14 to 19, SQL Server 2017 to 2025, Oracle 18c to 26ai, SQLite, and MongoDB 7.0 to 9.0. You do not choose a version: the script uses what all of them understand, and tells you if something needs a newer one.
- **Warns you before it fails:** the warning list takes you to whatever would make the script fail, and suggests how to improve the design: indexes that are missing or not needed, money in approximate numbers, tables with no relationships.
- **Tells you if the database changed:** if you turn it on, it compares the real database with the diagram every day, and tells you if someone modified it or if your script has not been run.
- **Documents itself:** download a Markdown document that explains the database, with the diagram, what each table and field holds, their relationships, and the code of views and routines. It tells you what still needs a description, and you write it right there.
- **Works with other tools:** export the diagram to PNG, SVG, Mermaid, DBML (the dbdiagram.io format) or a JSON file with everything, which opens in any other Esquemia.
- **With history:** go back to any earlier version of the diagram, and name the ones you want to keep.
- **For teams:** share a project with other accounts in your installation, to edit or just to view. People can work on the same diagram at the same time and see each other's changes and cursors.
- **With approval:** changes are proposed on a copy; someone else sees them marked on the diagram, comments and approves. Diagrams of a real database always work this way, and you can require it on the ones that matter.
- **Yours:** its own accounts or those in Active Directory and OpenLDAP, several projects, and all the data on your server. The directory and the mail server are set up from the interface.
- **In eight languages:** English, Spanish, Portuguese, French, German, Italian, Chinese and Japanese. It uses your browser's language, and you can change it at the top of the page.

## Use it online

At <https://esquemia.com/app/>, free and with no account. Your diagrams stay in your browser, and **Save a copy** downloads them all to one file, to keep them safe or open them on another computer. To share, connect to real databases or have accounts, install it.

## Install

You need Git and Docker with Docker Compose.

```bash
git clone https://github.com/CAMejiaP/esquemia
cd esquemia
docker compose up -d
```

Open <http://localhost:3000>. The first account created is the admin, so create it before you share the address. At first Esquemia can only be opened from the server itself; the guide explains how to open it to other machines.

The [installation guide](docs/installation.md) explains how to configure it, open it over HTTPS, update it and back it up.

## Contribute

Read [CONTRIBUTING.en.md](CONTRIBUTING.en.md) to set up the project and send changes.

## Support

Esquemia is free. If it is useful to you, you can [donate on Ko-fi](https://ko-fi.com/esquemia).

## Trademarks

The engine logos only say which database is meant. MySQL and Oracle are trademarks of Oracle Corporation; MongoDB® is a registered trademark of MongoDB, Inc.; PostgreSQL and its elephant, of the PostgreSQL Community Association of Canada; MariaDB, of MariaDB; SQLite, of Hipp, Wyrick & Company; and Microsoft SQL Server, of Microsoft. None of them endorses or sponsors Esquemia, and Esquemia's license does not cover their logos. The files come from [Devicon](https://devicon.dev) (MIT) and `@leafygreen-ui/logo` (Apache-2.0); the SQL Server icon is our own.

## License

[AGPL-3.0](LICENSE). If you offer a modified version over a network, you must offer its code to the people who use it.

To test in the browser, Esquemia ships other people's programs unchanged, each with its license and the address of its code in its `motores/` folder: [mysql-wasm](https://www.npmjs.com/package/mysql-wasm) and [mariadb-wasm](https://www.npmjs.com/package/@adrianfalleiro/mariadb-wasm) (GPL-2.0), which run as [separate programs](paquetes/web/aparte/LEEME.md) and whose complete source code is in the [releases](https://github.com/CAMejiaP/esquemia/releases), and [mssql-parser](https://www.npmjs.com/package/mssql-parser) (MIT).
