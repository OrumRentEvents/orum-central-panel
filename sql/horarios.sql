-- Horarios (16 dic 2026): pantalla única de horarios (Personal → Horarios).
-- 1) Rotaciones: un ciclo de semanas (A, B, C…) con el horario de cada día. Se asigna a
--    una persona desde una fecha y el cuadrante propone el turno que le toca cada día.
-- 2) Ausencias justificadas (baja, cita médica, permiso…) con su justificante, y las
--    faltas que no se justifican. Así ninguna falta queda sin aclarar.
-- Se puede ejecutar más de una vez. Va ANTES de publicar.
create table if not exists horario_rotaciones (
  id bigserial primary key,
  nombre text not null check (length(nombre) between 1 and 60),
  semanas jsonb not null, -- [[{dia:1..7, entrada, salida, entrada2, salida2, libre}, …7], …]
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_por text,
  actualizado_en timestamptz,
  anulado_en timestamptz,
  anulado_por text
);
alter table horario_rotaciones enable row level security;

create table if not exists horario_rotacion_personas (
  id bigserial primary key,
  clave text not null,      -- la de la Bolsa de horas
  nombre text not null,
  rotacion_id bigint not null references horario_rotaciones(id),
  desde date not null,      -- lunes en que empieza con la semana «semana_inicio»
  semana_inicio integer not null default 0,
  registrado_por text,
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por text
);
create index if not exists horario_rotacion_personas_clave on horario_rotacion_personas (clave);
alter table horario_rotacion_personas enable row level security;

create table if not exists horario_ausencias (
  id bigserial primary key,
  clave text not null,
  nombre text not null,
  tipo text not null check (tipo in ('baja', 'medico', 'permiso', 'asuntos', 'falta', 'otro')),
  fecha_inicio date not null,
  fecha_fin date not null,
  medio boolean not null default false,
  nota text,               -- privada: solo la ve quien gestiona los horarios
  registrado_por text,
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por text,
  check (fecha_fin >= fecha_inicio)
);
create index if not exists horario_ausencias_fechas on horario_ausencias (fecha_inicio, fecha_fin);
alter table horario_ausencias enable row level security;

create table if not exists horario_ausencias_archivos (
  id bigserial primary key,
  ausencia_id bigint not null references horario_ausencias(id),
  ruta text not null,
  nombre text not null,
  mime text,
  tamano integer,
  subido_por text,
  creado_en timestamptz not null default now()
);
create index if not exists horario_ausencias_archivos_ausencia on horario_ausencias_archivos (ausencia_id);
alter table horario_ausencias_archivos enable row level security;

insert into storage.buckets (id, name, public) values ('horarios-justificantes', 'horarios-justificantes', false) on conflict (id) do nothing;
