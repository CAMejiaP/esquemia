# Esquemia

[English](README.md) · **Español**

Herramienta web autoalojada y de código abierto para diseñar bases de datos en un diagrama y exportar el script que las crea, para MySQL, PostgreSQL o MongoDB.

[Página de Esquemia](https://camejiap.github.io/esquemia/) · [Probar en línea](https://camejiap.github.io/esquemia/demo/) · [Instalar](#instalar) · [Roadmap](ROADMAP.es.md) · [Donar](https://ko-fi.com/esquemia)

![Editor de Esquemia con el diagrama de una tienda](docs/editor.png)

- **Todo se dibuja:** creas tablas o colecciones y arrastras de un campo a otro para relacionarlos. La clave foránea, su tipo y su índice se crean solos. En MongoDB eliges entre guardar una referencia o embeber un documento en otro.
- **Empieza con lo que ya tienes:** pegas o abres un script de MySQL o PostgreSQL y Esquemia dibuja sus tablas y relaciones. Lee las copias de mysqldump, phpMyAdmin, MySQL Workbench y pg_dump, y te dice qué no se importa.
- **Completo por motor:** claves, UNSIGNED, autoincremento, valores por defecto, CHECK e índices en MySQL; listas, `jsonb`, enums, esquemas e índices GIN, GiST y parciales en PostgreSQL; campos anidados, listas, validaciones e índices en MongoDB.
- **Scripts probados:** se ejecutan en MySQL 8.4 y 9.7, PostgreSQL 15 y 19 y MongoDB 8.0 y 9.0 reales con cada cambio de Esquemia.
- **Avisa antes de fallar:** la lista de problemas te lleva a lo que haría fallar el script.
- **Con historial:** vuelve a cualquier versión anterior del diagrama, y ponle nombre a las que quieras conservar.
- **En equipo:** compartes un proyecto con otras cuentas de tu instalación, para que lo editen o solo lo vean. Pueden trabajar a la vez en el mismo diagrama, con los cambios y los cursores de cada quien a la vista.
- **Tuya:** cuentas propias o de Active Directory y OpenLDAP, varios proyectos y todos los datos en tu servidor.
- **En español y en inglés:** usa el idioma de tu navegador, y se cambia al pie de la página.

## Instalar

Necesitas Git y Docker con Docker Compose.

```bash
git clone https://github.com/CAMejiaP/esquemia
cd esquemia
docker compose up -d
```

Abre <http://localhost:3000>. La primera cuenta que se crea es la administradora, así que créala antes de compartir la dirección. Al principio solo se entra desde el propio servidor; la guía explica cómo abrirla a otros equipos.

La [guía de instalación](docs/instalacion.md) explica cómo configurarla, abrirla con HTTPS, actualizarla y sacar copias de seguridad.

## Colaborar

El [roadmap](ROADMAP.es.md) muestra lo que sigue. Lee [CONTRIBUTING.md](CONTRIBUTING.md) para preparar el proyecto y enviar cambios.

## Apoyar

Esquemia es gratis. Si te sirve, puedes [donar en Ko-fi](https://ko-fi.com/esquemia).

## Licencia

[AGPL-3.0](LICENSE). Si ofreces por red una versión modificada, debes ofrecer su código a quienes la usen.
