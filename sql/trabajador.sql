-- Perfil del trabajador, fase 1 (dic 2026): cada usuario se enlaza con su ficha de
-- la Bolsa de horas y pide vacaciones, descansos y permisos. Aprueba solo Sergio.
-- Se puede ejecutar más de una vez. Va ANTES de publicar: el servidor lee
-- usuarios.trabajador_clave.
alter table usuarios add column if not exists trabajador_clave text;
create unique index if not exists usuarios_trabajador_clave on usuarios (trabajador_clave) where trabajador_clave is not null;

create table if not exists trabajador_solicitudes (
  id bigint generated always as identity primary key,
  clave text not null, -- la de la Bolsa de horas
  nombre text not null,
  tipo text not null check (tipo in ('vacaciones', 'descanso', 'permiso')),
  fecha_inicio date not null,
  fecha_fin date not null,
  dias numeric not null check (dias > 0), -- naturales, ambos incluidos; 0,5 = medio día de descanso
  nota text, -- motivo: solo lo ven quien lo pide y Sergio
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada', 'anulada')),
  usuario text,
  creado_en timestamptz not null default now(),
  revisado_por text,
  revisado_en timestamptz,
  respuesta text,
  vacaciones_id bigint references bolsa_vacaciones(id) on delete set null,
  movimiento_id bigint references bolsa_movimientos(id) on delete set null,
  check (fecha_fin >= fecha_inicio)
);
create index if not exists trabajador_solicitudes_clave on trabajador_solicitudes (clave, fecha_inicio);
create index if not exists trabajador_solicitudes_estado on trabajador_solicitudes (estado);
alter table trabajador_solicitudes enable row level security;
