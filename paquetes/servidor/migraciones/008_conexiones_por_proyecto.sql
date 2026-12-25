-- Quién puede crear conexiones a bases reales. Las cuentas administradoras siempre pueden.
ALTER TABLE usuario ADD COLUMN conecta_bases INTEGER NOT NULL DEFAULT 0
  CHECK (conecta_bases IN (0, 1));
-- 1 cuando lo da su grupo del directorio, y no alguien en Esquemia.
ALTER TABLE usuario ADD COLUMN ldap_conecta INTEGER NOT NULL DEFAULT 0
  CHECK (ldap_conecta IN (0, 1));

-- Las conexiones pasan a ser del proyecto. Las que ya existían no tienen, y solo las ve quien las
-- creó hasta que las pase a uno.
CREATE TABLE conexion_nueva (
  id INTEGER PRIMARY KEY,
  proyecto_id INTEGER REFERENCES proyecto (id) ON DELETE CASCADE,
  -- Quien la creó. Sin esa cuenta, la conexión se queda en el proyecto.
  usuario_id INTEGER REFERENCES usuario (id) ON DELETE SET NULL,
  nombre TEXT NOT NULL,
  motor TEXT NOT NULL,
  servidor TEXT NOT NULL,
  puerto INTEGER NOT NULL,
  base TEXT NOT NULL,
  esquema TEXT NOT NULL,
  usuario TEXT NOT NULL,
  cifrado TEXT NOT NULL,
  ca TEXT NOT NULL,
  -- Cifrada con la clave de esquemia.clave, que no está en esta base. NULL si no se guardó.
  contrasena TEXT,
  fecha_modificacion TEXT NOT NULL
) STRICT;
INSERT INTO conexion_nueva
  (id, usuario_id, nombre, motor, servidor, puerto, base, esquema, usuario, cifrado, ca, contrasena,
   fecha_modificacion)
SELECT id, usuario_id, nombre, motor, servidor, puerto, base, esquema, usuario, cifrado, ca,
       contrasena, fecha_modificacion
FROM conexion;
DROP TABLE conexion;
ALTER TABLE conexion_nueva RENAME TO conexion;
CREATE INDEX ix_conexion_proyecto ON conexion (proyecto_id);
CREATE INDEX ix_conexion_usuario ON conexion (usuario_id);

-- Las que no llegaron a ningún proyecto se van con la cuenta: nadie más podría verlas ni borrarlas.
CREATE TRIGGER tr_usuario_conexiones BEFORE DELETE ON usuario
BEGIN
  DELETE FROM conexion WHERE usuario_id = OLD.id AND proyecto_id IS NULL;
END;
