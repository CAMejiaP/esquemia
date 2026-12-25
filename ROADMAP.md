# Esquemia roadmap

**English** · [Español](ROADMAP.es.md)

This is what comes after 1.2. These are ideas, not promises: none of them has been started, they have no dates, and the order may change with what people who use Esquemia ask for.

## The rule for every update

Every update, however small, **must** go through hardening and a bug review before it is released. Without both, it is not released. The steps are in [CONTRIBUTING.en.md](CONTRIBUTING.en.md#release-a-version).

## What comes next

### 1. Change script

Compare two versions of the diagram and generate only what changed, with `ALTER TABLE`, instead of creating the database from scratch. It helps when the database is already in use, and it builds on the version history Esquemia already keeps.

- It would start with MySQL and PostgreSQL. In MongoDB the changes are different (validation and indexes), so it will be looked at separately.
- It must warn you before anything that can delete data, such as removing a field or changing its type.

### 2. Automatic documentation

A data dictionary made from the diagram, in PDF or Markdown, with the tables, the fields and their comments.

### 3. More engines

MariaDB, SQL Server or SQLite. Which one goes first is still undecided. Like the current ones, each new engine will have its own types, and its script will be tested on real databases.

## Have your say

Would any of this help you, or is something else missing? Tell us in an [issue](https://github.com/CAMejiaP/esquemia/issues). What is already out is in the [releases](https://github.com/CAMejiaP/esquemia/releases).
