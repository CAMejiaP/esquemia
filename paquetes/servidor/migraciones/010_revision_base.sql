-- De qué conexión salió cada diagrama, y qué se encontró la última vez que se comparó con su base.
CREATE TABLE revision_base (
  diagrama_id INTEGER PRIMARY KEY REFERENCES diagrama (id) ON DELETE CASCADE,
  -- NULL si la conexión se borró.
  conexion_id INTEGER REFERENCES conexion (id) ON DELETE SET NULL,
  diaria INTEGER NOT NULL DEFAULT 0 CHECK (diaria IN (0, 1)),
  -- Cuándo toca la próxima. Cada diagrama conserva su hora.
  proxima TEXT,
  -- La última lectura de la base, aunque nadie la haya visto todavía.
  foto TEXT,
  fecha TEXT,
  -- Por qué no se pudo leer la última vez. NULL si se pudo.
  fallo TEXT,
  fecha_fallo TEXT,
  -- Cuántas cosas cambiaron en la base, y cuántas del diagrama le faltan.
  en_base INTEGER NOT NULL DEFAULT 0,
  pendientes INTEGER NOT NULL DEFAULT 0,
  pendientes_desde TEXT,
  -- Con qué revisión del diagrama se contaron. NULL si hay que volver a contar.
  revision_diagrama INTEGER
) STRICT;
CREATE INDEX ix_revision_base_conexion ON revision_base (conexion_id);
CREATE INDEX ix_revision_base_proxima ON revision_base (proxima) WHERE diaria = 1;
