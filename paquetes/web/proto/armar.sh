set -e
cd "$(dirname "$0")"; S=${1:?carpeta de salida}
SALIDA=$S npx vite build --config "$PWD/vite.config.ts" --logLevel warn
cp ../public/icono.svg "$S/"
cat > "$S/index.html" <<'H'
<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Esquemia: preparar la instalación</title>
<meta name="claude:search" content="Prototipo de Esquemia para probar lo que se ve tras crear la primera cuenta: idioma, tema, quién puede entrar, Active Directory u OpenLDAP y correo. También muestra el idioma en la barra de arriba y Administración dentro del menú del usuario. Asistente de configuración inicial, en verde y menta.">
<link rel="stylesheet" href="p.css"></head><body>
<div id="proto"></div><div id="raiz"></div>
<script src="p.js"></script></body></html>
H
