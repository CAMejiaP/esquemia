CREATE TABLE usuario (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  -- El servidor lo guarda en minúsculas; NOCASE evita duplicados si algo se le escapa.
  correo TEXT NOT NULL COLLATE NOCASE UNIQUE,
  hash_contrasena TEXT NOT NULL,
  correo_verificado INTEGER NOT NULL DEFAULT 0 CHECK (correo_verificado IN (0, 1)),
  es_administrador INTEGER NOT NULL DEFAULT 0 CHECK (es_administrador IN (0, 1)),
  fecha_creacion TEXT NOT NULL
) STRICT;

CREATE TABLE sesion (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  hash_token TEXT NOT NULL UNIQUE,
  fecha_expiracion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_sesion_usuario_id ON sesion (usuario_id);

CREATE TABLE token_correo (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  uso TEXT NOT NULL CHECK (uso IN ('verificar', 'recuperar')),
  hash_token TEXT NOT NULL UNIQUE,
  fecha_expiracion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_token_correo_usuario_id ON token_correo (usuario_id);

CREATE TABLE proyecto (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  fecha_creacion TEXT NOT NULL,
  fecha_modificacion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_proyecto_usuario_id ON proyecto (usuario_id);

CREATE TABLE diagrama (
  id INTEGER PRIMARY KEY,
  proyecto_id INTEGER NOT NULL REFERENCES proyecto (id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  motor TEXT NOT NULL CHECK (motor IN ('mysql', 'mongodb')),
  contenido TEXT NOT NULL CHECK (json_valid(contenido)),
  version_formato INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  fecha_modificacion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_diagrama_proyecto_id ON diagrama (proyecto_id);
