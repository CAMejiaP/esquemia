-- Las cuentas que solo entran con el directorio (Active Directory u OpenLDAP) no tienen contraseña.
ALTER TABLE usuario ALTER COLUMN hash_contrasena DROP NOT NULL;

-- Identificador fijo de la persona en el directorio: no cambia si le cambian el nombre o el correo.
ALTER TABLE usuario ADD COLUMN ldap_id TEXT;
CREATE UNIQUE INDEX ux_usuario_ldap_id ON usuario (ldap_id);

-- 1 cuando administra por su grupo del directorio, y no porque alguien le dio el rol en Esquemia.
ALTER TABLE usuario ADD COLUMN ldap_administra INTEGER NOT NULL DEFAULT 0
  CHECK (ldap_administra IN (0, 1));
