CREATE TABLE ajuste (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
) STRICT;

-- La tabla no se usaba todavía: se recrea para admitir el cambio de correo.
DROP TABLE token_correo;
CREATE TABLE token_correo (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  uso TEXT NOT NULL CHECK (uso IN ('verificar', 'recuperar', 'cambiar')),
  correo_nuevo TEXT CHECK ((uso = 'cambiar') = (correo_nuevo IS NOT NULL)),
  hash_token TEXT NOT NULL UNIQUE,
  fecha_expiracion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_token_correo_usuario_id ON token_correo (usuario_id);
