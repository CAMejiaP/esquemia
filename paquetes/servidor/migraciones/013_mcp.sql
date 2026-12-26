-- Las claves con las que otros programas entran por MCP. Del token solo se guarda su hash.
CREATE TABLE clave_mcp (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  hash_token TEXT NOT NULL UNIQUE,
  -- Con 0 solo lee.
  propone INTEGER NOT NULL DEFAULT 0 CHECK (propone IN (0, 1)),
  -- En el que se le contesta: esos programas no dicen cuál quieren.
  idioma TEXT NOT NULL,
  fecha_creacion TEXT NOT NULL,
  fecha_expiracion TEXT NOT NULL,
  ultimo_uso TEXT
) STRICT;
CREATE INDEX ix_clave_mcp_usuario_id ON clave_mcp (usuario_id);

CREATE TABLE clave_mcp_proyecto (
  clave_id INTEGER NOT NULL REFERENCES clave_mcp (id) ON DELETE CASCADE,
  proyecto_id INTEGER NOT NULL REFERENCES proyecto (id) ON DELETE CASCADE,
  PRIMARY KEY (clave_id, proyecto_id)
) STRICT;
CREATE INDEX ix_clave_mcp_proyecto_proyecto_id ON clave_mcp_proyecto (proyecto_id);

-- Quien es dueño puede cerrar su proyecto a todas las claves.
ALTER TABLE proyecto ADD COLUMN mcp INTEGER NOT NULL DEFAULT 1 CHECK (mcp IN (0, 1));
-- El nombre de la clave con la que se hizo. NULL si la hizo una persona.
ALTER TABLE propuesta ADD COLUMN clave_mcp TEXT;
