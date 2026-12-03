-- Fichaje (dic 2026), registro diario de jornada del art. 34.9 del Estatuto de los
-- Trabajadores: entrada, pausa, vuelta y salida de cada persona con ficha.
-- Se puede ejecutar más de una vez. Va ANTES de publicar.
--
-- Reglas:
-- - La hora la pone el servidor, nunca el móvil.
-- - Un fichaje no se borra ni se le cambia la hora: una corrección añade fichajes
--   nuevos y anula los malos, con quién, cuándo y por qué (los triggers de abajo
--   lo impiden también desde la base de datos).
-- - Se conservan al menos 4 años.

create table if not exists fichajes (
  id bigint generated always as identity primary key,
  clave text not null, -- la de la Bolsa de horas
  nombre text not null,
  usuario text, -- quién fichó (o quién corrigió)
  tipo text not null check (tipo in ('entrada', 'pausa', 'vuelta', 'salida')),
  momento timestamptz not null,
  origen text not null check (origen in ('app', 'tablet', 'correccion')),
  dispositivo text,
  ip text,
  correccion_id bigint,
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por text,
  anulado_correccion_id bigint
);
create index if not exists fichajes_clave_momento on fichajes (clave, momento);
create index if not exists fichajes_momento on fichajes (momento);
alter table fichajes enable row level security;

create or replace function fichajes_sin_cambios() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los fichajes no se borran: se anulan con una corrección';
  end if;
  if new.clave is distinct from old.clave or new.tipo is distinct from old.tipo or new.momento is distinct from old.momento
     or new.origen is distinct from old.origen or new.creado_en is distinct from old.creado_en
     or (old.anulado_en is not null and new.anulado_en is distinct from old.anulado_en) then
    raise exception 'Un fichaje no se cambia: se anula y se añade otro con una corrección';
  end if;
  return new;
end $$;
drop trigger if exists fichajes_sin_cambios on fichajes;
create trigger fichajes_sin_cambios before update or delete on fichajes
  for each row execute function fichajes_sin_cambios();

-- Correcciones: las pide el trabajador (pendiente → aprueba Sergio, o Leo para
-- Logística) o las hace directamente un responsable (aprobada al momento).
-- cambios = { "anadir": [{ "tipo", "momento" }], "quitar": [id de fichajes] }
create table if not exists fichaje_correcciones (
  id bigint generated always as identity primary key,
  clave text not null,
  nombre text not null,
  fecha date not null,
  cambios jsonb not null,
  motivo text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  pedido_por text,
  pedido_usuario text,
  creado_en timestamptz not null default now(),
  revisado_por text,
  revisado_en timestamptz,
  respuesta text
);
create index if not exists fichaje_correcciones_clave on fichaje_correcciones (clave, fecha);
create index if not exists fichaje_correcciones_estado on fichaje_correcciones (estado);
alter table fichaje_correcciones enable row level security;

-- Quien no tiene que fichar (decide Sergio). Sin fila: ficha.
create table if not exists fichaje_exentos (
  clave text primary key,
  nombre text not null,
  motivo text,
  registrado_por text,
  creado_en timestamptz not null default now()
);
alter table fichaje_exentos enable row level security;

-- Horas de más de un día frente a su turno: Sergio las pasa a la Bolsa o las descarta.
-- Una fila por persona y día, para no contarlas dos veces.
create table if not exists fichaje_bolsa (
  clave text not null,
  fecha date not null,
  nombre text not null,
  minutos integer not null,
  decision text not null check (decision in ('bolsa', 'descartada')),
  movimiento_id bigint references bolsa_movimientos(id) on delete set null,
  decidido_por text,
  decidido_en timestamptz not null default now(),
  primary key (clave, fecha)
);
alter table fichaje_bolsa enable row level security;
