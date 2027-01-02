# Guía de instalación

**Español** · [English](installation.md)

Todos los comandos se ejecutan en la carpeta donde clonaste Esquemia. Si tu usuario no puede usar Docker directamente, antepón `sudo` a cada `docker`.

- [Instalar](#instalar)
- [Configurar](#configurar)
- [Entrar con Active Directory u OpenLDAP](#entrar-con-active-directory-u-openldap)
- [Conectarse a bases que ya existen](#conectarse-a-bases-que-ya-existen)
- [Ensayar los cambios y deshacerlos](#ensayar-los-cambios-y-deshacerlos)
- [Aprobar los cambios antes de que lleguen](#aprobar-los-cambios-antes-de-que-lleguen)
- [Probar en otros motores](#probar-en-otros-motores)
- [Abrirla a otros equipos con HTTPS](#abrirla-a-otros-equipos-con-https)
- [Abrirla a cualquiera](#abrirla-a-cualquiera)
- [Actualizar](#actualizar)
- [Copias de seguridad](#copias-de-seguridad)
- [Restaurar una copia](#restaurar-una-copia)
- [Mudarse a otro servidor](#mudarse-a-otro-servidor)
- [Recuperar el acceso sin correo](#recuperar-el-acceso-sin-correo)
- [Desinstalar](#desinstalar)

## Instalar

Necesitas Git y Docker con Docker Compose. No hace falta tener instalado el motor que vas a diseñar: Esquemia genera los scripts sin él.

```bash
git clone https://github.com/CAMejiaP/esquemia
cd esquemia
docker compose up -d
```

Docker descarga la imagen publicada. Si no la encuentra, la construye a partir del código, y eso tarda unos minutos.

Abre <http://localhost:3000>. La primera cuenta que se crea es la administradora, así que créala antes de compartir la dirección. Enseguida, Esquemia te deja elegir el idioma, quién puede crear cuentas, el directorio de tu organización y el correo. Todo es opcional y se cambia después en **Administración**.

En una instalación nueva el registro empieza cerrado: nadie más crea una cuenta hasta que lo abras.

Al principio solo se entra desde el propio servidor. Para entrar desde otro equipo, lo mejor es [ponerla detrás de HTTPS](#abrirla-a-otros-equipos-con-https). En una red de confianza basta con escribir `PUERTO_WEB=3000` en un archivo `.env`, ejecutar `docker compose up -d` y abrir `http://IP-del-servidor:3000`.

## Configurar

Todo es opcional. Copia `.env.example` como `.env`, ajusta lo que necesites y aplica los cambios:

```bash
cp .env.example .env
docker compose up -d
```

| Variable                | Para qué sirve                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `PUERTO_WEB`            | Puerto en el que se abre. Sin él, `127.0.0.1:3000`: solo desde el propio servidor. Con `3000`, desde toda la red            |
| `URL_PUBLICA`           | Dirección con la que se entra, por ejemplo `https://esquemia.ejemplo.com`. Va en los enlaces                                |
| `CONFIAR_PROXY`         | `si` cuando hay un proxy inverso que envía `X-Forwarded-For`. Sin proxy, déjalo vacío                                       |
| `SMTP_URL`              | Servidor de correo, por ejemplo `smtps://usuario:clave@smtp.ejemplo.com`. También pide `URL_PUBLICA` y `CORREO_REMITENTE`   |
| `CORREO_REMITENTE`      | Dirección desde la que salen los correos                                                                                    |
| `IDIOMA`                | Idioma de los comandos y del registro del servidor: `es`, `en`, `pt`, `fr`, `de`, `it`, `zh` o `ja`. Vacío es español       |
| `SERVIDORES_PERMITIDOS` | Los únicos servidores a los que se puede [conectar para leer una base](#conectarse-a-bases-que-ya-existen). Vacío no limita |

El correo también se configura en **Administración**, con una prueba de envío y sin reiniciar. Si está en `.env`, manda lo de `.env`.

Con un servidor de correo, Esquemia confirma los correos y envía los enlaces para recuperar contraseñas. Sin él, la persona administradora crea esos enlaces desde **Administración**, y al registrarse se puede saber si un correo ya tiene cuenta.

## Entrar con Active Directory u OpenLDAP

Las personas de tu organización pueden entrar con su usuario de siempre. Es opcional, y las cuentas con contraseña de Esquemia siguen funcionando aunque el directorio no responda.

Cada cambio de Esquemia se prueba con Samba como Active Directory y con OpenLDAP. Todavía no se ha probado con un Windows Server: si lo usas, [cuéntanos cómo te fue](https://github.com/CAMejiaP/esquemia/issues).

1. Crea la cuenta administradora en Esquemia, si aún no existe. Esa siempre tiene contraseña propia.
2. En el directorio, crea una cuenta normal, sin permisos especiales, para que Esquemia busque a las personas.
3. En Esquemia, abre **Administración**, **Usuarios de tu organización**. Escribe el servidor y la cuenta, prueba con el usuario de alguien y guarda. Se usa desde ese momento, sin reiniciar.

La contraseña se guarda cifrada y no se vuelve a mostrar. Si cambias el servidor, la cuenta o el certificado, hay que escribirla otra vez.

### Configurarlo en `.env`

Sirve para dejar la configuración fuera de la interfaz: lo que está en `.env` manda, y en **Administración** ya no se puede cambiar.

1. Agrega esto a `.env`. Las comillas simples evitan problemas con los símbolos de la contraseña:

   ```
   LDAP_URL='ldaps://dc.ejemplo.com'
   LDAP_BASE='DC=ejemplo,DC=com'
   LDAP_USUARIO='esquemia@ejemplo.com'
   LDAP_CLAVE='clave de esa cuenta'
   LDAP_GRUPO_ADMIN='CN=Admins de Esquemia,OU=Grupos,DC=ejemplo,DC=com'
   ```

2. Aplica los cambios y prueba con el usuario de alguien:

   ```bash
   docker compose up -d
   docker compose exec esquemia esquemia directorio ana
   ```

   Muestra su nombre, su correo y si administra o conecta bases, o el motivo por el que no se pudo. El comando también sirve con lo configurado en **Administración**.

| Variable                | Para qué sirve                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `LDAP_URL`              | Servidor del directorio. Usa el nombre que aparece en su certificado, no la IP                                      |
| `LDAP_TIPO`             | `ad`, que es lo normal, u `openldap`                                                                                |
| `LDAP_BASE`             | Dónde buscar a las personas                                                                                         |
| `LDAP_USUARIO`          | Cuenta con la que busca Esquemia. En OpenLDAP es su DN, como `cn=esquemia,dc=ejemplo,dc=com`                        |
| `LDAP_CLAVE`            | Contraseña de esa cuenta                                                                                            |
| `LDAP_GRUPO_ADMIN`      | DN del grupo que administra Esquemia. En Active Directory también cuentan los grupos que están dentro               |
| `LDAP_GRUPO_CONEXIONES` | DN del grupo que puede [crear conexiones a bases](#conectarse-a-bases-que-ya-existen)                               |
| `LDAP_FILTRO`           | Condición para entrar, como `(memberOf=CN=Equipo,OU=Grupos,DC=ejemplo,DC=com)`. Sin ella entra toda la organización |
| `LDAP_CA`               | Contenido del certificado de tu autoridad, si es interna. Puede ocupar varias líneas dentro de las comillas         |
| `LDAP_SIN_CIFRAR`       | `si` para usar `ldap://` sin cifrar. Las contraseñas viajan a la vista: solo para pruebas                           |

Con `ldap://`, Esquemia cifra la conexión con StartTLS.

Si la prueba dice que el certificado no es de confianza, lo firmó una autoridad interna. En el servidor de certificados de Windows, `certutil -ca.cert ca.cer` y `certutil -encode ca.cer ca.pem` dejan en `ca.pem` lo que va en el campo del certificado, o en `LDAP_CA`:

```
LDAP_CA='-----BEGIN CERTIFICATE-----
MIID...
-----END CERTIFICATE-----'
```

### Cómo funciona

- **Cuentas:** se crean solas la primera vez que alguien entra, aunque el registro esté cerrado. Se entra con el usuario o con el correo. El correo sale del directorio; en Active Directory, si no hay, se usa el nombre principal (`ana@ejemplo.com`).
- **Quien ya tenía cuenta** con el mismo correo entra con su contraseña de Esquemia y la une a su usuario en **Tu cuenta**.
- **Administración y conexiones:** cada grupo da su nivel al entrar y lo quita al salir de él. Quien lo recibió dentro de Esquemia lo conserva.
- **Bajas:** cada hora se cierran las sesiones de quienes ya no están activos en el directorio, también si su cuenta de Active Directory venció. Si alguien unió una cuenta que tenía contraseña propia, esa contraseña sigue sirviendo.

Si dejas de usar el directorio, elige **No usar** en **Administración** o borra `LDAP_URL`. Quienes solo entraban con él necesitan un enlace de contraseña, que se crea en **Administración**.

## Conectarse a bases que ya existen

Esquemia puede leer una base, dibujar su diagrama y, cuando lo cambies, escribir el script que lleva la base a como quedó. Solo mira la estructura: no lee los datos ni cambia la base. El script lo revisas y lo ejecutas tú.

Las conexiones son del proyecto. Se agregan en su pestaña **Bases**, al crear un diagrama o en **Base real**, abajo, en uno que ya tengas.

Quien administra decide en **Administración** qué puede hacer cada cuenta:

| Nivel         | Usa las bases de sus proyectos | Crea y cambia conexiones | Maneja las cuentas |
| ------------- | ------------------------------ | ------------------------ | ------------------ |
| Usuario       | Sí                             | No                       | No                 |
| Conecta bases | Sí                             | Sí                       | No                 |
| Administra    | Sí                             | Sí                       | Sí                 |

Las cuentas nuevas empiezan como **Usuario**. Además cuenta el papel de cada quien en el proyecto: los editores y el dueño leen sus bases, y los lectores solo ven cómo se llaman. El dueño puede quitar cualquier conexión de su proyecto.

Quien conecta bases puede hacer que Esquemia se conecte a cualquier servidor que alcance en tu red, así que dale ese nivel solo a alguien de confianza. Para limitar también a esas cuentas, escribe en `.env` los únicos servidores permitidos, separados por comas:

```
SERVIDORES_PERMITIDOS=db.ejemplo.com,10.0.0.0/24,*.interno.local:5432
```

- **Desde Docker**, `localhost` es el contenedor de Esquemia y no tu servidor. Si la base está en el mismo equipo, escribe su nombre o su dirección en la red, y revisa que acepte conexiones desde ahí.
- **La cuenta de la base** no necesita permiso para leer datos. Al crear la conexión, Esquemia te muestra los comandos para hacer una que solo vea la estructura.
- **El cifrado** está activado y comprueba el certificado. Si lo firmó tu organización, puedes pegar el suyo en la conexión.
- **La contraseña** se guarda para el proyecto o la escribe cada persona en cada lectura: lo elige quien crea la conexión. Guardada, los demás leen la base sin verla. Queda cifrada con una clave que Esquemia crea en `/datos/esquemia.clave`, fuera de la base de datos. Quien se lleve el servidor entero, con ese archivo, podría leerla.
- **En MongoDB**, escribe el nombre de uno de los servidores. Las direcciones `mongodb+srv://`, como las de Atlas, no se admiten.
- **En SQLite** no hace falta nada de esto: se abre el archivo y se lee en el navegador, sin subirlo.

Si vienes de la 1.4.0, tus conexiones salen en cada proyecto como **sin proyecto**: solo las ves tú, y desde ahí las pasas al que quieras. La lista de servidores de Administración ya no se usa. Si la necesitas, cópiala en `SERVIDORES_PERMITIDOS`: al arrancar, el registro del servidor la muestra una vez.

### Avisos cuando algo cambia

Cada diagrama recuerda de qué conexión salió. En **Base real** ves cuándo se revisó, y **Comparar ahora** la vuelve a leer y la compara.

Con **Revisar cada día**, Esquemia hace lo mismo una vez al día y avisa en el diagrama y en su tarjeta del proyecto. Separa dos casos:

- **La base cambió:** alguien la modificó por su cuenta. Eliges qué traer al diagrama.
- **Falta ejecutar el script:** el diagrama lleva más de un día con cambios que la base no tiene.

Viene apagado. Lo activa quien puede conectar bases, porque el servidor se conecta solo, y cualquiera que edite el diagrama puede apagarlo. Necesita la contraseña guardada: si se borra, o se borra la conexión, la revisión se detiene y el diagrama lo dice. Si la base no responde, lo intenta otra vez al día siguiente. Los lectores solo ven que hay diferencias. En SQLite no hay revisión diaria, porque el archivo se abre en el navegador.

### Antes de ejecutar los cambios

Antes de ejecutar un script de cambios, haz una copia de la base y pruébalo en ella. Lo que borra datos va al final, comentado.

## Ensayar los cambios y deshacerlos

En **Script**, con **Solo los cambios**, el botón **Ensayar** ejecuta el script en una base vacía que se borra al terminar. Esquemia copia ahí la estructura de la última lectura de tu base, pone filas inventadas, ejecuta los cambios, mira si todo quedó como en el diagrama y al final los deshace. Si algo falla, marca la línea y explica por qué.

Después, **Deshacerlos** tiene el script que deja la base como estaba, ya probado en ese ensayo. También se puede ensayar dentro de una propuesta: quienes la revisan ven quién lo hizo, cuándo y cómo salió. Es un aviso para ellos, y no hace falta para aprobar.

- **Dónde corre:** PostgreSQL, SQLite, MySQL y MariaDB, en el navegador. Los demás, en los [motores de prueba](#probar-en-otros-motores). Tu base real no se toca, ni se usan sus conexiones.
- **Quién ensaya:** el dueño y los editores. En PostgreSQL y SQLite, también los lectores desde el editor.
- **Deshacer no recupera datos.** Si un cambio borró una columna, el script la vuelve a crear vacía. Y quitar lo nuevo borra lo que ya se haya guardado ahí, así que esa parte va comentada.
- **Lo que un ensayo no puede ver:** cuánto tardará con tus datos, si alguno no cabe en el tipo nuevo, ni lo que tu base tiene y Esquemia no dibuja. Tampoco ensaya lo que va comentado al final del script. La copia de seguridad sigue haciendo falta.
- **Límite:** 60 segundos.

## Aprobar los cambios antes de que lleguen

Los diagramas que se leyeron de una base real, y los que tienen el escudo encendido, no cambian directamente. Editas como siempre, y tu primer cambio crea una copia que solo ves tú: el editor te avisa y sigues en la misma pantalla. Si lo deshaces todo, la copia se va sola.

Al terminar, abre **Cambios**: con **Enviar a aprobación** dices qué cambia y quién lo revisa. También puedes **Descartar** la copia, o ver el **Original** sin salir de ella. En los demás diagramas, **Proponer un cambio** abre la copia cuando la quieras.

Quien revisa ve los cambios marcados en el diagrama y el script que habría que ejecutar, los comenta y elige:

- **Aprobar:** los cambios pasan al diagrama, y en el historial queda una versión con el título de la propuesta. La base real no cambia: ejecutas el script tú.
- **Pedir cambios:** la propuesta vuelve a quien la hizo, con el comentario.

Todas están en **Propuestas**, en la página del proyecto, y ahí se ve cuáles te tocan. Las que alguien todavía no envía solo las ve esa persona, y **Retirar** devuelve a ese estado una que ya envió. Con `SMTP_URL` llega además un correo a quien tiene que revisar o corregir.

- **Quién aprueba:** el dueño del proyecto y los editores a quienes elija **Editor, y aprueba** en **Compartir**. Basta con uno. Los lectores ven y comentan. Quien puede aprobar también puede pasar lo suyo con **Aplicar al diagrama**, y queda anotado que nadie más lo revisó.
- **Exigirla en un diagrama:** el dueño la activa con el escudo que está junto al nombre. Desde ahí nadie cambia sus tablas directamente, tampoco al importar, al traer algo de la base real o al volver a una versión anterior. Mover, colorear, agrupar, anotar y describir la base o sus vistas y rutinas sigue siendo libre. Viene apagada. En un diagrama leído de una base real siempre se exige, menos al dibujarla por primera vez.
- **Si se aprueba otra propuesta**, las demás copias reciben lo nuevo sin perder lo suyo.
- **Si dos cambian lo mismo**, la propuesta lo dice, y quien la hizo elige con qué quedarse antes de que se apruebe.
- **Cuándo llegó a la base:** al leer la base real después de aprobar, la propuesta pasa a «Ya está en la base», o avisa que falta ejecutar el script.

El script de una propuesta sin aprobar lo dice en su primera línea.

## Probar en otros motores

Las vistas, funciones, procedimientos y triggers se pueden probar desde el editor, en una base de usar y tirar con datos inventados. PostgreSQL y SQLite corren en el navegador y no necesitan nada. MySQL y MariaDB también, si Esquemia se abre con HTTPS o desde el mismo equipo con `localhost`.

SQL Server, Oracle y MongoDB no corren en un navegador. Sin un motor de prueba, Esquemia **revisa** su código sin ejecutarlo: encuentra errores de sintaxis y, en SQL Server y Oracle, también nombres y tipos equivocados. Revisar no es ejecutar: la pantalla dice qué queda por comprobar.

Para ejecutar de verdad en cualquiera de esos cinco hay contenedores aparte, que enciendes solo si los vas a usar. Si enciendes el de MySQL o el de MariaDB, se usa ese y no el del navegador:

| Motor      | Nombre      | Memoria, más o menos | Límite |
| ---------- | ----------- | -------------------- | ------ |
| MySQL      | `mysql`     | 250 MB               | 1 GB   |
| MariaDB    | `mariadb`   | 100 MB               | 512 MB |
| SQL Server | `sqlserver` | 800 MB               | 2 GB   |
| MongoDB    | `mongodb`   | 400 MB               | 1 GB   |
| Oracle     | `oracle`    | 2 a 4 GB             | 5 GB   |

Crea una clave con `openssl rand -hex 24` y escribe en `.env` los que quieras, separados por comas:

```
COMPOSE_PROFILES=mysql,mongodb
CLAVE_DE_PRUEBAS=la clave que salió
```

Después ejecuta `docker compose up -d`. La primera vez tardan un momento en estar listos. Para apagar uno, quítalo de la lista, ejecuta otra vez `docker compose up -d` y después `docker compose rm -sf pruebas-mysql`, con su nombre.

- **Si algo falla,** se ve en qué línea, qué pasó y cómo se arregla, junto al mensaje original del motor. Cuando se sabe la corrección, un botón la escribe.
- **También sirven para ensayar** los scripts de esos motores: el que crea todo y el de cambios.
- **Prueban** el dueño del proyecto y los editores. Los lectores ven el código, pero no lo ejecutan.
- **Cada prueba** tiene su propia base y su propia cuenta, que no llega a ninguna otra, y las dos se borran al terminar. Lo que tarde más de 10 segundos se corta.
- **Nunca se usan tus bases.** Las conexiones de tus proyectos no sirven para probar, y los contenedores de prueba están en una red sin salida y sin puertos publicados. Si Esquemia encuentra en ellos una base que no creó, no prueba ahí.
- **La clave** se fija la primera vez que se enciende cada motor. Para cambiarla, apaga el motor y borra su volumen, que no guarda nada tuyo: `docker volume rm esquemia_pruebas-mysql`.
- **SQL Server** solo arranca si aceptas [su licencia](https://go.microsoft.com/fwlink/?linkid=857698) con `ACCEPT_EULA=Y` en `.env`. Se usa la edición Express.
- **Oracle** usa la imagen gratuita de [gvenzl/oracle-free](https://github.com/gvenzl/oci-oracle-free).
- **Procesadores:** SQL Server solo tiene imagen para `amd64`. MongoDB necesita AVX, y MySQL 8.4 un procesador `x86-64-v2`: los equipos de antes de 2011 no suelen poder con ellos.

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

Si cualquiera puede llegar a la dirección, crea tu cuenta antes y deja cerrado el registro en **Administración**.

## Abrirla a cualquiera

Todo esto viene apagado. Sirve si cualquiera va a poder crear una cuenta en tu Esquemia:

| Variable                               | Para qué sirve                                                                                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MB_POR_CUENTA`                        | Lo que pueden ocupar los proyectos de cada cuenta, con su historial. Al llenarse, primero se borran las versiones más viejas sin nombre                               |
| `MAXIMO_CUENTAS`                       | Cuántas cuentas caben. Si se confirma el correo, solo cuentan las confirmadas, y las demás se borran solas                                                            |
| `TURNSTILE_SITIO`, `TURNSTILE_SECRETA` | Las dos claves de [Turnstile](https://developers.cloudflare.com/turnstile/), gratis en Cloudflare, para que un programa no cree cuentas ni pida enlaces de contraseña |
| `PUERTO_ADMINISTRACION`                | Otro puerto, como `3001`, y solo por él se administra                                                                                                                 |
| `SIN_CONEXIONES`                       | `si` para que nadie pueda conectarse a una base real desde aquí                                                                                                       |
| `CONTACTO_PRIVACIDAD`                  | A quién escribir. Con él aparece la página de privacidad                                                                                                              |
| `DIAS_DE_COPIAS`                       | Cuántos días guardas las copias de seguridad. Lo dice la página de privacidad                                                                                         |
| `PASA_POR_CLOUDFLARE`                  | `si` cuando las visitas llegan por Cloudflare. Lo dice la página de privacidad                                                                                        |
| `VERSION_SIN_CUENTA`                   | La dirección de una versión en línea sin cuentas, para unirla a esta: al entrar se trae lo hecho ahí. Van en el mismo dominio                                         |

Además, configura el correo y deja encendido **Pedir que confirmen su correo**.

Con `PUERTO_ADMINISTRACION`, por la dirección pública la cuenta que administra es una más: ve sus proyectos, pero no Administración. Tampoco se puede crear por ahí la primera cuenta. No publiques ese puerto en internet. Con Docker, publícalo solo para el propio servidor en un `compose.override.yaml`:

```yaml
services:
  esquemia:
    ports: ["127.0.0.1:3001:3001"]
```

El proxy o el túnel debe apuntar solo al puerto 3000.

## Actualizar

Saca antes una [copia de seguridad](#copias-de-seguridad): la base se pone al día al arrancar, y una versión anterior ya no puede abrirla.

```bash
git pull
docker compose pull
docker compose up -d
```

Antes de poner la base al día, Esquemia deja la anterior en el volumen como `esquemia-antes-de-actualizar.db`. Sirve si algo sale mal al actualizar, pero está en el mismo disco: no reemplaza a tu copia.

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

No incluye la clave con la que se cifran las contraseñas de las [conexiones](#conectarse-a-bases-que-ya-existen), del directorio y del correo: al restaurarla en otro servidor, todo sigue ahí y hay que volver a escribir esas contraseñas. En cambio, la carpeta entera sí trae esa clave.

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

El comando revisa la copia antes de tocar nada. También la pone al día con la versión que lo ejecuta: para volver a una versión anterior, cambia primero la imagen en `compose.yaml` y después restaura. Los datos que había quedan en el volumen como `esquemia-anterior.db`, hasta la siguiente restauración. Para recuperarlos:

```bash
docker compose run --rm -T esquemia cat /datos/esquemia-anterior.db > anterior.db
```

## Mudarse a otro servidor

1. Saca una copia en el servidor viejo y pásala al nuevo, junto con el `.env`.
2. En el nuevo, clona Esquemia y [restaura la copia](#restaurar-una-copia). No hace falta crear una cuenta antes.

## Recuperar el acceso sin correo

Si nadie puede entrar para crear el enlace desde **Administración**, créalo en el servidor. También sirve para darle una contraseña propia a una cuenta que solo entra con el directorio:

```bash
docker compose exec esquemia esquemia enlace ana@ejemplo.com
```

## Desinstalar

`docker compose down` detiene Esquemia y conserva los datos. `docker compose down -v` también **borra todos los datos**.
