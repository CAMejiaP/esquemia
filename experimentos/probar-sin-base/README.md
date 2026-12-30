# Probar en cualquier motor, sin base detrás

Experimento, no parte de Esquemia. Corre los mismos casos en motores que caben en el navegador y en motores
reales, y los compara. Probado el 2026-12-30.

| Pieza                                       | Contra          | Resultado                                                                               |
| ------------------------------------------- | --------------- | --------------------------------------------------------------------------------------- |
| mysql-wasm 0.4.0 (MySQL 9.7.4)              | MySQL 8.4.13    | 142 de 142 iguales                                                                      |
| @adrianfalleiro/mariadb-wasm 0.1.2 (11.8.9) | MariaDB 11.8.9  | 142 casos: 134 iguales, 7 con otra línea de error y 1 con otro orden de filas empatadas |
| bitsql 0.1.35 (emulador)                    | SQL Server 2022 | 71 de 76 casos de uso iguales; en 100 de 101 errores acierta si falla o no              |
| mingo 7.2.8                                 | MongoDB 8.0     | 84 tuberías: 49 iguales, 14 fallan en los dos, 21 distintas                             |

En MongoDB, 8 de las 21 distintas solo cambian en un número de más de 53 bits. Oracle: no hay pieza que probar.

MySQL, MariaDB y bitsql abren y disparan un trigger en Chromium, Firefox y WebKit. MySQL y MariaDB piden
aislamiento de origen: sin cabeceras del servidor funciona con `navegador/sw.js`, que recarga la página la
primera vez. No se probó en teléfonos.

`node correr.ts <motor> <mysql-wasm|mariadb-wasm|bitsql|VARIABLE_CON_URL> <salida.json> [1/3]` y después
`node comparar.ts <motor> <navegador.json> [real.json]`; `MONGO=mongodb://… node mongo.ts`. Pide Node 24 o
posterior y los paquetes en `PAQUETES` y `MARIADB_WASM`. Para los navegadores, `navegador/preparar.sh`.

## Encontrar errores sin ejecutar (2026-12-30)

Detectar errores no necesita un motor: basta un analizador que lea el código. Se midió rompiendo al azar
código correcto (quitar, repetir o invertir una pieza, o comerse una letra) y creándolo también en el motor real.
«Sintaxis» es lo que el motor llama error de sintaxis; el resto son nombres, tipos y reglas.

| Motor           | Analizador                                                                                                    | Errores de sintaxis detectados | Misma línea que el motor | Falsas alarmas en código correcto                   |
| --------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------ | --------------------------------------------------- |
| SQL Server 2022 | ScriptDom de Microsoft (`mssql-parser` 0.1.0, MIT, unos 2,7 MB con brotli)                                    | 368 de 368                     | 362                      | 0 de 76, y 0 de 58 rotos que seguían siendo válidos |
| Oracle 23       | Gramática abierta de ANTLR (`@griffithswaite/ts-plsql-parser` 1.1.1, BSD-3, 1 MB con gzip)                    | 333 de 343                     | 298                      | 1 de 46 (`MATCH_RECOGNIZE`), y 0 de 30              |
| MongoDB 8.0     | Revisión propia de prueba con la descripción oficial de operadores (`mongodb/mql-specifications`, Apache-2.0) | 1849 de 2168, de todo tipo     | sin medir                | 0 de 338 ejemplos oficiales, y 32 de 1432           |

- Nombres, tipos y reglas (columna que no existe, GROUP BY, variable sin declarar): con el analizador y lo que Esquemia
  ya revisa se ven 47 de 74 en SQL Server y 36 de 67 en Oracle. Falta una revisión propia sobre el árbol que dan los analizadores.
  `bitsql` no alcanza: de 40 que no vio ScriptDom, vio 16.
- Las 32 falsas alarmas de MongoDB son casi todas valores de otro tipo, que fallan solo si hay datos que lleguen ahí.
- Solo se ven al ejecutar: conversiones con ciertos datos, más de una fila, llaves repetidas, errores que lanza el código,
  y qué filas quedan después de un trigger.
- Los dos analizadores abren en Chromium. `oracle-plsql-parser` no se midió: su autor avisa que marca como malo código válido.

`revisar.ts` usa los errores ya grabados; `mutar.ts`, los motores reales; `revisar-mongo.ts`, MongoDB.

De paso salieron avisos falsos que Esquemia da hoy: `@t` en una función de SQL Server con `RETURNS @t TABLE`,
`INSERT ALL … SELECT` en Oracle y las variables de `MATCH_RECOGNIZE`.
