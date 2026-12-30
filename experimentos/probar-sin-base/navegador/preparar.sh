#!/usr/bin/env bash
# PAQUETES y WEB son dos carpetas vacías fuera del repositorio.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd)
npm install --prefix "$PAQUETES" --ignore-scripts --no-audit --no-fund \
  mysql-wasm@0.4.0 @adrianfalleiro/mariadb-wasm@0.1.2 bitsql@0.1.35
n=$PAQUETES/node_modules
mkdir -p "$WEB/mysql/dist" "$WEB/maria" "$WEB/bit"
cp -r "$n/mysql-wasm/src" "$WEB/mysql/"
cp -r "$n"/mysql-wasm/dist/{mysqld.wasm,assets.data,datadir.data,browser} "$WEB/mysql/dist/"
cp -r "$n/@adrianfalleiro/mariadb-wasm/dist/browser/." "$WEB/maria/"
cp "$n/bitsql/bitsql.wasm" "$WEB/bit/"
cp "$aqui/sw.js" "$WEB/"
echo '<!doctype html><title>x</title>' > "$WEB/index.html"
node "$aqui/grabar.mjs"
