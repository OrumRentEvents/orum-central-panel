-- Servicios Isabella: corregir un servicio ya registrado (4 dic 2026).
-- Quién lo corrigió y cuándo (PUT /api/isabella/servicios/:id en server.js).
alter table isabella_servicios add column if not exists editado_por text;
alter table isabella_servicios add column if not exists editado_en timestamptz;
