-- El último ensayo del script de una propuesta: quién lo hizo, cuándo y si salió bien.
ALTER TABLE propuesta ADD COLUMN ensayo_por INTEGER REFERENCES usuario (id) ON DELETE SET NULL;
ALTER TABLE propuesta ADD COLUMN ensayo_fecha TEXT;
ALTER TABLE propuesta ADD COLUMN ensayo_bien INTEGER NOT NULL DEFAULT 0 CHECK (ensayo_bien IN (0, 1));
-- Con qué se ensayó: si algo de esto cambió, el script ya es otro.
ALTER TABLE propuesta ADD COLUMN ensayo_revision INTEGER;
ALTER TABLE propuesta ADD COLUMN ensayo_revision_destino INTEGER;
ALTER TABLE propuesta ADD COLUMN ensayo_foto TEXT;
CREATE INDEX ix_propuesta_ensayo_por ON propuesta (ensayo_por);
