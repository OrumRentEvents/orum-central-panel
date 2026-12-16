-- Fichaje (16 dic 2026): ajustes por persona para la tablet de la nave (modo quiosco).
-- descanso_min: minutos de descanso incluidos en su jornada (30 por defecto).
-- El PIN para fichar es el de su usuario de ORUM Central (Sistema → Usuarios).
-- Lo pone Sergio en Fichajes → Quién ficha. Se puede ejecutar más de una vez. Va ANTES de publicar.
create table if not exists fichaje_ajustes (
  clave text primary key, -- la de la Bolsa de horas
  nombre text not null,
  descanso_min integer check (descanso_min between 0 and 180),
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);
alter table fichaje_ajustes enable row level security;
