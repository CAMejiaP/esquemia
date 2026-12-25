set -euo pipefail

rm -f /etc/samba/smb.conf
# El almacén de atributos en un archivo evita pedir un contenedor con privilegios.
samba-tool domain provision --realm=PRUEBA.TEST --domain=PRUEBA --server-role=dc \
  --host-name=dc --dns-backend=SAMBA_INTERNAL --adminpass='Clave-Admin-1' \
  --option='posix:eadb = /var/lib/samba/private/eadb.tdb'

tls=/var/lib/samba/private/tls
mkdir -p "$tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$tls/key.pem" -out "$tls/cert.pem"
cp "$tls/cert.pem" "$tls/ca.pem"
chmod 600 "$tls/key.pem"

samba-tool domain passwordsettings set --complexity=off --min-pwd-length=8
crear() { samba-tool user create "$@"; }
crear servicio 'Clave-Servicio-1'
crear ana 'Clave-Ana-1' --given-name=Ana --surname='Núñez (TI)' --mail-address=Ana@prueba.test
crear beto 'Clave-Beto-1' --given-name=Beto --surname=Paz
crear carla 'Clave-Carla-1' --mail-address=carla@prueba.test
samba-tool user disable carla
crear dora 'Clave-Dora-1' --mail-address=dora@prueba.test
samba-tool user setexpiry dora --days=0
# Ana llega al grupo a través de otro.
samba-tool group add Sistemas
samba-tool group add 'Admins de Esquemia'
samba-tool group addmembers Sistemas ana
samba-tool group addmembers 'Admins de Esquemia' Sistemas

exec samba --foreground --no-process-group --debug-stdout
