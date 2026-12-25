# Roadmap de Esquemia

[English](ROADMAP.md) · **Español**

Esto es lo que sigue después de la 1.2. Son ideas, no promesas: todavía no hay ninguna empezada, no tienen fecha y el orden puede cambiar con lo que pida la gente que usa Esquemia.

## Regla de cada actualización

En cada actualización, por pequeña que sea, es **obligatorio** hacer un hardening y una revisión de errores antes de publicarla. Sin las dos cosas, no se publica. Los pasos están en [CONTRIBUTING.md](CONTRIBUTING.md#publicar-una-versión).

## Lo que sigue

### 1. Script de cambios

Comparar dos versiones del diagrama y generar solo lo que cambió, con `ALTER TABLE`, en vez de crear la base de cero. Sirve cuando la base ya está en uso, y aprovecha el historial de versiones que Esquemia ya guarda.

- Empezaría por MySQL y PostgreSQL. En MongoDB los cambios son otros (validaciones e índices), así que se verá aparte.
- Debe avisar antes de todo lo que pueda borrar datos, como quitar un campo o cambiar su tipo.

### 2. Documentación automática

Un diccionario de datos hecho desde el diagrama, en PDF o Markdown, con las tablas, los campos y sus comentarios.

### 3. Más motores

MariaDB, SQL Server o SQLite. Falta decidir cuál va primero. Como los actuales, cada motor nuevo tendrá sus propios tipos y su script se probará en bases reales.

## Opinar

¿Te serviría algo de esto, o te falta otra cosa? Cuéntalo en un [issue](https://github.com/CAMejiaP/esquemia/issues). Lo que ya salió está en las [versiones publicadas](https://github.com/CAMejiaP/esquemia/releases).
