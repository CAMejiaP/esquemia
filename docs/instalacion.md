# Guía de instalación

Todos los comandos se ejecutan en la carpeta donde clonaste Esquemia. Si tu usuario no puede usar Docker directamente, antepón `sudo` a cada `docker`.

- [Instalar](#instalar)
- [Configurar](#configurar)
- [Abrirla a otros equipos con HTTPS](#abrirla-a-otros-equipos-con-https)
- [Actualizar](#actualizar)
- [Copias de seguridad](#copias-de-seguridad)
- [Restaurar una copia](#restaurar-una-copia)
- [Mudarse a otro servidor](#mudarse-a-otro-servidor)
- [Recuperar el acceso sin correo](#recuperar-el-acceso-sin-correo)
- [Desinstalar](#desinstalar)

## Instalar

Necesitas Git y Docker con Docker Compose. Esquemia no necesita MySQL ni MongoDB: solo genera los scripts.

```bash
git clone https://github.com/CAMejiaP/esquemia
cd esquemia
docker compose up -d
```

Docker descarga la imagen publicada. Si no la encuentra, la construye a partir del código, y eso tarda unos minutos.

Abre <http://localhost:3000>. La primera cuenta que se crea es la administradora, así que créala antes de compartir la dirección. Después puedes cerrar el registro en **Administración**.

Al principio solo se entra desde el propio servidor. Para entrar desde otro equipo, lo mejor es [ponerla detrás de HTTPS](#abrirla-a-otros-equipos-con-https). En una red de confianza basta con escribir `PUERTO_WEB=3000` en un archivo `.env`, ejecutar `docker compose up -d` y abrir `http://IP-del-servidor:3000`.

## Configurar

Todo es opcional. Copia `.env.example` como `.env`, ajusta lo que necesites y aplica los cambios:

```bash
cp .env.example .env
docker compose up -d
```

| Variable           | Para qué sirve                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `PUERTO_WEB`       | Puerto en el que se abre. Sin él, `127.0.0.1:3000`: solo desde el propio servidor. Con `3000`, desde toda la red          |
| `URL_PUBLICA`      | Dirección con la que se entra, por ejemplo `https://esquemia.ejemplo.com`. Va en los enlaces                              |
| `CONFIAR_PROXY`    | `si` cuando hay un proxy inverso que envía `X-Forwarded-For`. Sin proxy, déjalo vacío                                     |
| `SMTP_URL`         | Servidor de correo, por ejemplo `smtps://usuario:clave@smtp.ejemplo.com`. También pide `URL_PUBLICA` y `CORREO_REMITENTE` |
| `CORREO_REMITENTE` | Dirección desde la que salen los correos                                                                                  |

Con `SMTP_URL`, Esquemia confirma los correos y envía los enlaces para recuperar contraseñas. Sin él, la persona administradora crea esos enlaces desde **Administración**, y al registrarse se puede saber si un correo ya tiene cuenta.

## Abrirla a otros equipos con HTTPS

Las contraseñas viajan por la red, así que publica Esquemia en internet solo detrás de un proxy con HTTPS. Con [Caddy](https://caddyserver.com) instalado en el mismo servidor, este `Caddyfile` basta:

```
esquemia.ejemplo.com {
  reverse_proxy localhost:3000
}
```

Y en `.env`:

```
PUERTO_WEB=127.0.0.1:3000
URL_PUBLICA=https://esquemia.ejemplo.com
CONFIAR_PROXY=si
```

La edición en vivo usa WebSocket. Caddy y Tailscale Serve lo dejan pasar sin configurar nada; con nginx, agrega esto dentro de su `location`:

```
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

Si el proxy no lo permite se puede seguir trabajando, pero no se ven los cursores y los cambios de los demás tardan unos segundos.

Si cualquiera puede llegar a la dirección, crea tu cuenta y cierra el registro en **Administración**.

## Actualizar

Saca antes una [copia de seguridad](#copias-de-seguridad): la base se pone al día al arrancar, y una versión anterior ya no puede abrirla.

```bash
git pull
docker compose build --pull
docker compose up -d
```

## Copias de seguridad

Este comando guarda todos los datos en un archivo. Esquemia puede seguir en uso.

```bash
docker compose exec -T esquemia esquemia copiar < /dev/null > esquemia-copia.db
```

Termina en unos segundos. Si no termina, córtalo con Ctrl+C y copia la carpeta entera con Esquemia detenida:

```bash
docker compose stop
docker compose cp esquemia:/datos ./copia-datos
docker compose up -d
```

La copia contiene los correos, los hashes de las contraseñas y todos los proyectos. Guárdala fuera del servidor y en un lugar privado, junto con tu `.env`.

Para sacar una cada noche a las 3 y conservar las de los últimos 30 días, crea la carpeta `copias` y agrega esto con `crontab -e`, cambiando la ruta por la tuya:

```
0 3 * * * cd /ruta/a/esquemia && docker compose exec -T esquemia esquemia copiar < /dev/null > copias/$(date +\%F).db && find copias -name '*.db' -mtime +30 -delete
```

## Restaurar una copia

Se reemplazan **todos** los datos por los de la copia.

```bash
docker compose stop
docker compose run --rm -T esquemia esquemia restaurar < esquemia-copia.db
docker compose up -d
```

El comando revisa la copia antes de tocar nada. Los datos que había quedan en el volumen como `esquemia-anterior.db`, hasta la siguiente restauración. Para recuperarlos:

```bash
docker compose run --rm -T esquemia cat /datos/esquemia-anterior.db > anterior.db
```

## Mudarse a otro servidor

1. Saca una copia en el servidor viejo y pásala al nuevo, junto con el `.env`.
2. En el nuevo, clona Esquemia y [restaura la copia](#restaurar-una-copia). No hace falta crear una cuenta antes.

## Recuperar el acceso sin correo

Si nadie puede entrar para crear el enlace desde **Administración**, créalo en el servidor:

```bash
docker compose exec esquemia esquemia enlace ana@ejemplo.com
```

## Desinstalar

`docker compose down` detiene Esquemia y conserva los datos. `docker compose down -v` también **borra todos los datos**.
