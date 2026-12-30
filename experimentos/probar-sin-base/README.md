# Probar en cualquier motor, sin base detrás

Experimento, no parte de Esquemia. Corre los mismos casos en motores que caben en el navegador y en motores
reales, y los compara. Probado el 2026-12-30.

| Pieza | Contra | Resultado |
|---|---|---|
| mysql-wasm 0.4.0 (MySQL 9.7.4) | MySQL 8.4.13 | 142 de 142 iguales |
| @adrianfalleiro/mariadb-wasm 0.1.2 (11.8.9) | MariaDB 11.8.9 | 142 casos: 134 iguales, 7 con otra línea de error y 1 con otro orden de filas empatadas |
| bitsql 0.1.35 (emulador) | SQL Server 2022 | 71 de 76 casos de uso iguales; en 100 de 101 errores acierta si falla o no |
| mingo 7.2.8 | MongoDB 8.0 | 84 tuberías: 49 iguales, 14 fallan en los dos, 21 distintas |

En MongoDB, 8 de las 21 distintas solo cambian en un número de más de 53 bits. Oracle: no hay pieza que probar.

MySQL, MariaDB y bitsql abren y disparan un trigger en Chromium, Firefox y WebKit. MySQL y MariaDB piden
aislamiento de origen: sin cabeceras del servidor funciona con `navegador/sw.js`, que recarga la página la
primera vez. No se probó en teléfonos.

`node correr.ts <motor> <mysql-wasm|mariadb-wasm|bitsql|VARIABLE_CON_URL> <salida.json> [1/3]` y después
`node comparar.ts <motor> <navegador.json> [real.json]`; `MONGO=mongodb://… node mongo.ts`. Pide Node 24 o
posterior y los paquetes en `PAQUETES` y `MARIADB_WASM`. Para los navegadores, `navegador/preparar.sh`.
