# MySQL y MariaDB en el navegador

Lo de esta carpeta es un programa aparte de Esquemia. Al compilar se copia junto a
[mysql-wasm](https://github.com/benmerckx/mysql-wasm) o
[mariadb-wasm](https://github.com/adrianfalleiro/mariadb-wasm), que tienen licencia GPL-2.0. Esa
licencia no permite formar un solo programa con código AGPL-3.0, como el de Esquemia. Por eso:

- Corre en su propio Worker, sin importar nada de Esquemia. Esquemia tampoco importa nada de aquí.
- Entre los dos solo pasan textos SQL y tablas con lo que contesta el motor, como con un servidor.
- Los archivos de esta carpeta tienen licencia GPL-2.0 o posterior.

## Su código fuente

La GPL-2.0 pide que quien reparte un programa ofrezca también su código fuente completo. El de los dos,
en las versiones exactas que lleva Esquemia, está en las
[publicaciones del repositorio](https://github.com/CAMejiaP/esquemia/releases), en la que empieza con
`fuentes-`. La dirección exacta va en el `FUENTE.txt` que queda al lado de cada motor.

- `fuentes.json` dice qué versión de cada cosa lleva. Al actualizar un motor hay que actualizarlo y
  cambiar la etiqueta: si no coincide, las pruebas fallan.
- `fuentes.ts` junta todo. Lo ejecuta el flujo que publica la página, antes de publicarla.
- Con `MYSQL_EN_NAVEGADOR=no` al compilar, los dos quedan fuera y no se reparten.

Si repartes tu propia versión de Esquemia con estos motores, te toca ofrecer lo mismo.
