-- Con la revisión activada, sus tablas solo cambian al aprobar una propuesta.
ALTER TABLE diagrama ADD COLUMN protegido INTEGER NOT NULL DEFAULT 0 CHECK (protegido IN (0, 1));
-- Una propuesta se trabaja en una copia, que es otro diagrama: aquí dice de cuál.
ALTER TABLE diagrama ADD COLUMN propuesta_de INTEGER REFERENCES diagrama (id) ON DELETE CASCADE;
CREATE INDEX ix_diagrama_propuesta_de ON diagrama (propuesta_de) WHERE propuesta_de IS NOT NULL;

-- El dueño siempre puede aprobar.
ALTER TABLE miembro ADD COLUMN aprueba INTEGER NOT NULL DEFAULT 0 CHECK (aprueba IN (0, 1));

CREATE TABLE propuesta (
  -- La copia. Se borra con ella, y ella con el diagrama.
  diagrama_id INTEGER PRIMARY KEY REFERENCES diagrama (id) ON DELETE CASCADE,
  -- NULL si ya no tiene cuenta.
  autor_id INTEGER REFERENCES usuario (id) ON DELETE SET NULL,
  titulo TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'borrador'
    CHECK (estado IN ('borrador', 'revision', 'cambios', 'aprobada', 'cerrada')),
  -- El diagrama del que salió la copia. En una aprobada, como estaba justo antes de aprobarla.
  partida TEXT NOT NULL CHECK (json_valid(partida)),
  aprobada_por INTEGER REFERENCES usuario (id) ON DELETE SET NULL,
  fecha_fin TEXT,
  -- Lo que se aprobó y va en el script, para saber cuándo llegó a la base real.
  elementos TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(elementos)),
  en_base INTEGER NOT NULL DEFAULT 0 CHECK (en_base IN (0, 1)),
  fecha_modificacion TEXT NOT NULL
) STRICT;
CREATE INDEX ix_propuesta_autor_id ON propuesta (autor_id);

CREATE TABLE propuesta_revisor (
  propuesta_id INTEGER NOT NULL REFERENCES propuesta (diagrama_id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  PRIMARY KEY (propuesta_id, usuario_id)
) STRICT;
CREATE INDEX ix_propuesta_revisor_usuario_id ON propuesta_revisor (usuario_id);

CREATE TABLE propuesta_comentario (
  id INTEGER PRIMARY KEY,
  propuesta_id INTEGER NOT NULL REFERENCES propuesta (diagrama_id) ON DELETE CASCADE,
  usuario_id INTEGER REFERENCES usuario (id) ON DELETE SET NULL,
  clase TEXT NOT NULL CHECK (clase IN ('comenta', 'pide', 'corregir', 'aprueba', 'cierra')),
  elemento TEXT,
  sobre TEXT NOT NULL DEFAULT '',
  texto TEXT NOT NULL,
  fecha TEXT NOT NULL
) STRICT;
CREATE INDEX ix_propuesta_comentario_propuesta_id ON propuesta_comentario (propuesta_id);
CREATE INDEX ix_propuesta_comentario_usuario_id ON propuesta_comentario (usuario_id);
