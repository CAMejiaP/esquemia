# Esquemia

[English](README.md) · **Español**

Herramienta web autoalojada y de código abierto para diseñar bases de datos en un diagrama y exportar el script que las crea, para MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, SQLite o MongoDB.

[Página de Esquemia](https://esquemia.com/) · [Usarla en línea](https://esquemia.com/app/) · [Instalar](#instalar) · [Docker Hub](https://hub.docker.com/r/esquemia/esquemia) · [Donar](https://ko-fi.com/esquemia)

![Editor de Esquemia con el diagrama de una tienda](docs/editor.png)

- **Todo se dibuja:** creas tablas o colecciones y arrastras de un campo a otro para relacionarlos. La clave foránea, su tipo y su índice se crean solos. En MongoDB eliges entre guardar una referencia o embeber un documento en otro.
- **Empieza con lo que ya tienes:** pegas o abres un script SQL, uno de MongoDB o un archivo de SQLite, y Esquemia reconoce el motor, te enseña cómo queda y dibuja sus tablas, relaciones, vistas y rutinas. Lee lo que escriben mysqldump, phpMyAdmin, MySQL Workbench, pg_dump, SQL Server Management Studio, SQL Developer y `.dump` de SQLite, y te dice qué no se importa.
- **Cambia una base real sin tocarla:** Esquemia se conecta para leer su estructura, dibuja el diagrama y, cuando lo editas, te da el script con los cambios (`ALTER TABLE`) para que lo revises y lo ejecutes tú. En SQLite basta con abrir el archivo.
- **Ensaya el script antes de ejecutarlo:** el que crea todo o el de los cambios corre en una base que se borra al terminar, con filas inventadas. Si falla, ves en qué línea; si funciona, el de los cambios trae también el script que los deshace, ya probado.
- **Vistas, funciones, procedimientos y triggers:** arma una vista eligiendo tablas y campos, o escribe el código con sugerencias de tus tablas y del motor. Los parámetros, y la tabla y los eventos de un trigger, se cambian al lado del código cuando quieras. Esquemia te dice qué usa cada uno y qué se rompería al cambiar una tabla. Los pruebas en una base de usar y tirar con filas inventadas: ves lo que devuelven, lo que cambiaron o la línea que falló. MySQL, MariaDB, PostgreSQL y SQLite corren en tu navegador; en los demás el código se revisa sin ejecutarlo, salvo que enciendas un motor de prueba.
- **Completo por motor:** claves, UNSIGNED, autoincremento, valores por defecto, CHECK e índices en MySQL; listas, `jsonb`, esquemas, tipos propios (enums, compuestos y dominios), herencia e índices GIN, GiST y parciales en PostgreSQL; los tipos y las reglas propias de MariaDB, SQL Server, Oracle y SQLite; campos anidados, listas, validaciones e índices en MongoDB.
- **Scripts probados:** con cada cambio de Esquemia, los que crean la base y los que la modifican se ejecutan en bases reales, de MySQL 5.7 a 9.7, MariaDB 10.6 a 12.3, PostgreSQL 14 a 19, SQL Server 2017 a 2025, Oracle 18c a 26ai, SQLite y MongoDB 7.0 a 9.0. No eliges la versión: el script usa lo que todas entienden, y te avisa si algo necesita una más nueva.
- **Avisa antes de fallar:** la lista de avisos te lleva a lo que haría fallar el script, y aconseja cómo mejorar el diseño: índices que sobran o faltan, dinero en números aproximados, tablas sueltas.
- **Avisa si la base cambió:** si lo activas, compara cada día la base real con el diagrama, y te dice si alguien la modificó o si falta ejecutar tu script.
- **Se documenta sola:** descarga en Markdown un documento que explica la base, con el diagrama, qué guarda cada tabla y cada campo, sus relaciones y el código de las vistas y rutinas. Te dice qué falta por describir y lo escribes ahí mismo.
- **Se lleva a otras herramientas:** exporta el diagrama a PNG, SVG, Mermaid, DBML (el de dbdiagram.io) o a un archivo JSON con todo, que se abre en cualquier otro Esquemia.
- **Con historial:** vuelve a cualquier versión anterior del diagrama, y ponle nombre a las que quieras conservar.
- **En equipo:** compartes un proyecto con otras cuentas de tu instalación, para que lo editen o solo lo vean. Pueden trabajar a la vez en el mismo diagrama, con los cambios y los cursores de cada quien a la vista.
- **Con aprobación:** los cambios se proponen en una copia, otra persona los ve marcados en el diagrama, los comenta y los aprueba. En los diagramas de una base real va siempre así, y puedes exigirlo en los que importan.
- **Tuya:** cuentas propias o de Active Directory y OpenLDAP, varios proyectos y todos los datos en tu servidor. El directorio y el correo se configuran desde la interfaz.
- **En ocho idiomas:** español, inglés, portugués, francés, alemán, italiano, chino y japonés. Usa el idioma de tu navegador, y se cambia arriba, en la barra.

## Usarla en línea

En <https://esquemia.com/app/>, gratis y sin cuenta. Tus diagramas se quedan en tu navegador, y **Guardar copia** los descarga todos en un archivo para tenerlos a salvo o abrirlos en otra computadora. Para compartir, conectarte a bases reales o tener cuentas, instálala.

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

Lee [CONTRIBUTING.md](CONTRIBUTING.md) para preparar el proyecto y enviar cambios.

## Apoyar

Esquemia es gratis. Si te sirve, puedes [donar en Ko-fi](https://ko-fi.com/esquemia).

## Marcas

Los logos de los motores solo dicen de qué base se trata. MySQL y Oracle son marcas de Oracle Corporation; MongoDB® es una marca registrada de MongoDB, Inc.; PostgreSQL y su elefante, de la PostgreSQL Community Association of Canada; MariaDB, de MariaDB; SQLite, de Hipp, Wyrick & Company; y Microsoft SQL Server, de Microsoft. Ninguna respalda ni patrocina Esquemia, y la licencia de Esquemia no cubre sus logos. Los archivos vienen de [Devicon](https://devicon.dev) (MIT) y de `@leafygreen-ui/logo` (Apache-2.0); el icono de SQL Server es propio.

## Licencia

[AGPL-3.0](LICENSE). Si ofreces por red una versión modificada, debes ofrecer su código a quienes la usen.

Para probar en el navegador, Esquemia trae sin cambios los programas de otros, cada uno con su licencia y la dirección de su código en su carpeta de `motores/`: [mysql-wasm](https://www.npmjs.com/package/mysql-wasm) y [mariadb-wasm](https://www.npmjs.com/package/@adrianfalleiro/mariadb-wasm) (GPL-2.0), que son [programas aparte](paquetes/web/aparte/LEEME.md) y cuyo código fuente completo está en las [publicaciones](https://github.com/CAMejiaP/esquemia/releases), y [mssql-parser](https://www.npmjs.com/package/mssql-parser) (MIT).
