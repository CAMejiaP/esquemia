# Probar en cualquier motor, sin base detrás

Experimento, no parte de Esquemia. Corre los casos de `paquetes/nucleo/test` en motores que caben en el
navegador y los compara con motores reales. Probado el 2026-12-30.

| Pieza                                                               | Casos        | Igual que el real                                                                                        |
| ------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------- |
| mysql-wasm 0.4.0 (MySQL 9.7.4), contra MySQL 8.4.13                 | 142          | 142                                                                                                      |
| @adrianfalleiro/mariadb-wasm 0.1.2 (11.8.9), contra MariaDB 11.8.10 | 142          | 134; en 7 cambia el número de línea de un error, en 1 el orden de filas empatadas                        |
| bitsql 0.1.35, contra los errores grabados de SQL Server 2022       | 101 de error | 64; en 26 cambia la línea, en 10 el mensaje, y 1 lo da por bueno y el real falla (subconsulta sin alias) |

Los otros 27 casos de bitsql corren y dan lo esperado a la vista, pero no se compararon con un SQL Server real.
Los tres abrieron en Chromium y dispararon un trigger. MySQL y MariaDB piden aislamiento de origen: sin
cabeceras del servidor funciona con `navegador/sw.js`, que recarga la página la primera vez.

No se probó: MongoDB (mingo), Oracle, Firefox, Safari ni teléfonos.

`node correr.ts <motor> <mysql-wasm|mariadb-wasm|bitsql|VARIABLE_CON_URL> <salida.json>` y después
`node comparar.ts <motor> <navegador.json> [real.json]`. Pide Node 24 o posterior y los paquetes en
`PAQUETES` y `MARIADB_WASM`. Los de `navegador/` llevan escritas las rutas de `/tmp/lab`.
