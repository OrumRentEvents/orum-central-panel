-- Fichaje (16 dic 2026): enlaces de fichaje. /fichaje/<llave> abre solo la pantalla
-- de fichar de la tablet, sin entrar en ORUM Central. Se guarda la huella (SHA-256)
-- de la llave, nunca la llave. Los crea y anula Sergio en Fichajes → Quién ficha.
-- Se puede ejecutar más de una vez. Va ANTES de publicar.
create table if not exists fichaje_enlaces (
  id bigint generated always as identity primary key,
  nombre text not null,
  llave_huella text not null unique,
  creado_por text,
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por text
);
alter table fichaje_enlaces enable row level security;
