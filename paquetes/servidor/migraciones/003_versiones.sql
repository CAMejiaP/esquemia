CREATE TABLE version_diagrama (
  id INTEGER PRIMARY KEY,
  diagrama_id INTEGER NOT NULL REFERENCES diagrama (id) ON DELETE CASCADE,
  -- Las que tienen nombre se conservan siempre.
  nombre TEXT,
  contenido TEXT NOT NULL CHECK (json_valid(contenido)),
  version_formato INTEGER NOT NULL,
  -- Los guardados seguidos se juntan en una sola versión: empieza con el primero y lleva la fecha del último.
  fecha_inicio TEXT NOT NULL,
  fecha TEXT NOT NULL
) STRICT;
CREATE INDEX ix_version_diagrama_diagrama_id ON version_diagrama (diagrama_id);

-- La última versión siempre es el diagrama tal como está.
INSERT INTO version_diagrama (diagrama_id, contenido, version_formato, fecha_inicio, fecha)
SELECT id, contenido, version_formato, fecha_modificacion, fecha_modificacion
FROM diagrama
WHERE json_array_length(contenido, '$.tablas') > 0;
