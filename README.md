# Esquemia

**English** · [Español](README.es.md)

A self-hosted, open source web tool to design databases in a diagram and export the script that creates them, for MySQL, PostgreSQL or MongoDB.

[Website](https://camejiap.github.io/esquemia/en/) · [Try it online](https://camejiap.github.io/esquemia/demo/) · [Install](#install) · [Roadmap](ROADMAP.md) · [Donate](https://ko-fi.com/esquemia)

![Esquemia editor with the diagram of a store](docs/editor-en.png)

- **Everything is drawn:** create tables or collections and drag from one field to another to connect them. The foreign key, its type and its index are created for you. In MongoDB you choose between storing a reference and embedding one document in another.
- **Start from what you already have:** paste or open a MySQL or PostgreSQL script and Esquemia draws its tables and relationships. It reads dumps from mysqldump, phpMyAdmin, MySQL Workbench and pg_dump, and tells you what is not imported.
- **Complete for each engine:** keys, UNSIGNED, auto-increment, default values, CHECK and indexes in MySQL; arrays, `jsonb`, enums, schemas, and GIN, GiST and partial indexes in PostgreSQL; nested fields, arrays, validation and indexes in MongoDB.
- **Tested scripts:** they run on real MySQL 8.4 and 9.7, PostgreSQL 15 and 19, and MongoDB 8.0 and 9.0 with every change to Esquemia.
- **Warns you before it fails:** the problem list takes you to whatever would make the script fail.
- **With history:** go back to any earlier version of the diagram, and name the ones you want to keep.
- **For teams:** share a project with other accounts in your installation, to edit or just to view. People can work on the same diagram at the same time and see each other's changes and cursors.
- **Yours:** its own accounts or those in Active Directory and OpenLDAP, several projects, and all the data on your server.
- **In English and Spanish:** it uses your browser's language, and you can change it at the bottom of the page.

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

The [roadmap](ROADMAP.md) shows what comes next. Read [CONTRIBUTING.en.md](CONTRIBUTING.en.md) to set up the project and send changes.

## Support

Esquemia is free. If it is useful to you, you can [donate on Ko-fi](https://ko-fi.com/esquemia).

## License

[AGPL-3.0](LICENSE). If you offer a modified version over a network, you must offer its code to the people who use it.
