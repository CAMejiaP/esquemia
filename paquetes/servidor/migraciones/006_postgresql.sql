-- La lista de motores la valida la API: así sumar uno no cambia la base. Se cambia la columna, y no
-- la tabla entera, porque borrar la tabla se llevaría en cascada lo que depende de cada diagrama.
ALTER TABLE diagrama ADD COLUMN motor_nuevo TEXT NOT NULL DEFAULT 'mysql';
UPDATE diagrama SET motor_nuevo = motor;
ALTER TABLE diagrama DROP COLUMN motor;
ALTER TABLE diagrama RENAME COLUMN motor_nuevo TO motor;
