-- Cuadrante semanal (16 dic 2026): horarios con nombre para pintar el cuadrante.
-- Los crea, renombra y quita quien puede editar turnos (Leo, Jesús Aguilera, Rafa Pérez, Sergio).
-- Se puede ejecutar más de una vez. Va ANTES de publicar.
create table if not exists turnos_plantillas (
  id bigserial primary key,
  nombre text not null check (length(nombre) between 1 and 40),
  entrada text not null,
  salida text not null,
  entrada2 text,
  salida2 text,
  color text,
  orden integer not null default 100,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_por text,
  actualizado_en timestamptz,
  anulado_en timestamptz,
  anulado_por text
);
alter table turnos_plantillas enable row level security;
insert into turnos_plantillas (nombre, entrada, salida, entrada2, salida2, color, orden, creado_por)
select * from (values
  ('Mañana', '08:00', '16:30', null, null, '#2F6FDB', 1, 'ORUM'),
  ('Tarde', '14:00', '22:00', null, null, '#8E5BD0', 2, 'ORUM'),
  ('Partido', '08:00', '13:00', '15:00', '18:30', '#1D9E75', 3, 'ORUM'),
  ('Noche', '22:00', '06:00', null, null, '#3B3F8F', 4, 'ORUM')
) v(nombre, entrada, salida, entrada2, salida2, color, orden, creado_por)
where not exists (select 1 from turnos_plantillas);
