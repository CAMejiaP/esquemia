-- El dueño no está aquí: es proyecto.usuario_id.
CREATE TABLE miembro (
  proyecto_id INTEGER NOT NULL REFERENCES proyecto (id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  rol TEXT NOT NULL CHECK (rol IN ('editor', 'lector')),
  fecha_creacion TEXT NOT NULL,
  PRIMARY KEY (proyecto_id, usuario_id)
) STRICT;
CREATE INDEX ix_miembro_usuario_id ON miembro (usuario_id);
