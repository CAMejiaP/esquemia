set -euo pipefail

mkdir -p /tmp/ldap/base
cat > /tmp/ldap/slapd.conf <<'CONF'
include /etc/ldap/schema/core.schema
include /etc/ldap/schema/cosine.schema
include /etc/ldap/schema/inetorgperson.schema
modulepath /usr/lib/ldap
moduleload back_mdb
database mdb
suffix "dc=prueba,dc=test"
rootdn "cn=admin,dc=prueba,dc=test"
rootpw Clave-Admin-1
directory /tmp/ldap/base
access to attrs=userPassword by anonymous auth by * none
access to * by users read by * none
CONF
slapadd -f /tmp/ldap/slapd.conf <<'LDIF'
dn: dc=prueba,dc=test
objectClass: dcObject
objectClass: organization
o: Prueba

dn: uid=servicio,dc=prueba,dc=test
objectClass: inetOrgPerson
cn: Servicio
sn: Servicio
userPassword: Clave-Servicio-1

dn: uid=ana,dc=prueba,dc=test
objectClass: inetOrgPerson
cn: Ana Nunez (TI)
sn: Nunez
mail: Ana@prueba.test
userPassword: Clave-Ana-1

dn: uid=beto,dc=prueba,dc=test
objectClass: inetOrgPerson
cn: Beto Paz
sn: Paz
userPassword: Clave-Beto-1

dn: cn=Admins de Esquemia,dc=prueba,dc=test
objectClass: groupOfNames
member: uid=ana,dc=prueba,dc=test
LDIF
exec slapd -f /tmp/ldap/slapd.conf -h ldap://0.0.0.0:389 -d 0
