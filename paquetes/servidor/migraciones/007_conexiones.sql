-- Conexiones a bases reales. Son de quien las crea, y nadie más las ve ni las usa.
CREATE TABLE conexion (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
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
CREATE INDEX ix_conexion_usuario ON conexion (usuario_id);

-- Lo que tenía la base real la última vez que se leyó, para comparar y escribir el script de cambios.
CREATE TABLE foto_base (
  diagrama_id INTEGER PRIMARY KEY REFERENCES diagrama (id) ON DELETE CASCADE,
  contenido TEXT NOT NULL
) STRICT;
