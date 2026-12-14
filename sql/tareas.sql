-- Panel de Tareas (dic 2026). Tablero tipo Trello para todo el equipo:
-- · Columnas por fase: pendiente → en_curso → revision → bloqueada → hecha (se arrastran).
-- · Usan y ven todas las tareas: Dirección, Contabilidad, Logística y Comercial (las tablets no).
-- · Responsable = un usuario del panel (usuarios.usuario), con su nombre y apellido.
-- · Cada tarjeta: área, prioridad, fecha límite, horas y coste (previsto / real), checklist y comentarios.
-- · Borrar = archivar (archivada = true); los comentarios y cambios de fase quedan en tareas_seguimiento.
-- API en lib/tareas.js; pantalla en public/pantallas/tareas.js.
create table if not exists tareas (
  id bigserial primary key,
  titulo text not null,
  descripcion text,
  area text not null default 'administracion' check (area in ('comercial', 'almacen', 'administracion', 'naves', 'sistemas')),
  responsable text,                       -- usuarios.usuario (null = sin asignar)
  prioridad text not null default 'media' check (prioridad in ('baja', 'media', 'alta', 'urgente')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'revision', 'bloqueada', 'hecha')),
  fecha_limite date,
  horas_estimadas numeric(10,2),
  horas_reales numeric(10,2),
  coste_previsto numeric(12,2),
  coste_real numeric(12,2),
  checklist jsonb not null default '[]',  -- [{ "texto": "...", "hecho": false }]
  orden double precision not null default 0, -- posición dentro de su columna
  archivada boolean not null default false,
  creado_por text not null,
  creado_por_nombre text,
  hecha_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists tareas_estado on tareas (archivada, estado, orden);
create index if not exists tareas_responsable on tareas (responsable);
alter table tareas enable row level security;

create table if not exists tareas_seguimiento (
  id bigserial primary key,
  tarea_id bigint not null references tareas(id),
  tipo text not null check (tipo in ('creada', 'comentario', 'estado', 'responsable', 'archivada')),
  texto text,
  usuario text not null,
  nombre text,
  creado_en timestamptz not null default now()
);
create index if not exists tareas_seguimiento_tarea on tareas_seguimiento (tarea_id, id);
alter table tareas_seguimiento enable row level security;

-- Subtareas (14 dic 2026): una tarea grande agrupa varias tareas más pequeñas.
-- Un solo nivel: una subtarea no puede tener subtareas. Cada subtarea es una tarea
-- normal (su fase, responsable, plazo y coste); la grande enseña el avance total.
alter table tareas add column if not exists padre_id bigint references tareas(id);
create index if not exists tareas_padre on tareas (padre_id);
