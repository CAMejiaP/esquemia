# Directorios de prueba: un Active Directory (Samba) y un OpenLDAP con las mismas personas.
FROM ubuntu:26.04 AS ad
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  samba-ad-dc samba-ad-provision winbind ldap-utils openssl && rm -rf /var/lib/apt/lists/*
COPY ad.sh /
CMD ["bash", "/ad.sh"]

FROM ubuntu:26.04 AS openldap
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  slapd ldap-utils && rm -rf /var/lib/apt/lists/*
COPY openldap.sh /
CMD ["bash", "/openldap.sh"]
