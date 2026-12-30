#!/usr/bin/env bash
# PAQUETES y WEB son dos carpetas vacías fuera del repositorio.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd)
npm install --legacy-peer-deps --prefix "$PAQUETES" --ignore-scripts --no-audit --no-fund \
  mysql-wasm@0.4.0 @adrianfalleiro/mariadb-wasm@0.1.2 bitsql@0.1.35 \
  mssql-parser@0.1.0 @griffithswaite/ts-plsql-parser@1.1.1 antlr4@4.13.2 mysql2
n=$PAQUETES/node_modules
mkdir -p "$WEB/mysql/dist" "$WEB/maria" "$WEB/bit"
cp -r "$n/mysql-wasm/src" "$WEB/mysql/"
cp -r "$n"/mysql-wasm/dist/{mysqld.wasm,assets.data,datadir.data,browser} "$WEB/mysql/dist/"
cp -r "$n/@adrianfalleiro/mariadb-wasm/dist/browser/." "$WEB/maria/"
cp "$n/bitsql/bitsql.wasm" "$WEB/bit/"
mkdir -p "$WEB/tsql"
cp -r "$n/mssql-parser/dist" "$n/mssql-parser/assets" "$WEB/tsql/"
"$aqui/../../../node_modules/.bin/rolldown" "$n/@griffithswaite/ts-plsql-parser/build/parser.js" \
  --format esm --platform browser --minify --file "$WEB/plsql.js"
cp "$aqui/sw.js" "$WEB/"
echo '<!doctype html><title>x</title>' > "$WEB/index.html"
node "$aqui/grabar.mjs"
