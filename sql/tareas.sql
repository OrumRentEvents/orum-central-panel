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

-- Adjuntos y facturas (14 dic 2026, Sergio):
-- · Imágenes y documentos en el bucket privado tareas-adjuntos (enlace temporal al abrir).
-- · Facturas de proveedor asociadas (facturas_proveedores.file_id): su base sin IVA es el
--   coste de compras de la tarea (las rectificativas restan).
-- · precio_hora: €/hora para pasar las horas reales a coste de tiempo.
-- Coste real total = compras (facturas) + tiempo (horas reales × €/hora) + otros gastos (coste_real).
alter table tareas add column if not exists precio_hora numeric(10,2);
create table if not exists tareas_adjuntos (
  id bigserial primary key,
  tarea_id bigint not null references tareas(id),
  ruta text not null,                     -- ruta dentro del bucket
  nombre text not null,                   -- nombre original del archivo
  mime text,
  tamano integer,
  usuario text not null,
  usuario_nombre text,
  creado_en timestamptz not null default now()
);
create index if not exists tareas_adjuntos_tarea on tareas_adjuntos (tarea_id);
alter table tareas_adjuntos enable row level security;
create table if not exists tareas_facturas (
  id bigserial primary key,
  tarea_id bigint not null references tareas(id),
  file_id text not null,                  -- facturas_proveedores.file_id
  usuario text not null,
  creado_en timestamptz not null default now(),
  unique (tarea_id, file_id)
);
create index if not exists tareas_facturas_file on tareas_facturas (file_id);
alter table tareas_facturas enable row level security;
insert into storage.buckets (id, name, public) values ('tareas-adjuntos', 'tareas-adjuntos', false) on conflict (id) do nothing;

-- Varias áreas y responsables (14 dic 2026, Sergio) + área Mantenimiento.
-- «area» y «responsable» quedan como el primero de cada lista.
alter table tareas drop constraint if exists tareas_area_check;
alter table tareas add constraint tareas_area_check check (area in ('comercial', 'almacen', 'administracion', 'naves', 'sistemas', 'mantenimiento', 'office', 'lavanderia', 'rutas', 'vehiculos', 'personal', 'compras'));
alter table tareas add column if not exists areas text[] not null default '{}';
alter table tareas add column if not exists responsables text[] not null default '{}';
update tareas set areas = array[area] where areas = '{}';
update tareas set responsables = array[responsable] where responsable is not null and responsables = '{}';
create index if not exists tareas_responsables on tareas using gin (responsables);

-- Tarea desde una incidencia (14 dic 2026, Sergio): al registrar una incidencia se
-- pregunta si se crea también una tarea; queda enlazada aquí.
alter table tareas add column if not exists incidencia_id bigint references incidencias(id);
create index if not exists tareas_incidencia on tareas (incidencia_id);
