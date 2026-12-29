-- Caja dentro de ORUM Central: cobros de proyectos que aún no tienen factura.
-- Solo añade una tabla: no toca datos existentes.
create table if not exists caja_cobros_sin_factura (
  id              bigint generated always as identity primary key,
  proyecto_id     bigint not null,
  numero_proyecto text,
  cliente         text,
  importe         numeric(12,2) not null,
  metodo          text not null,
  caja            text check (caja in ('marbella', 'monda')),
  usuario         text,
  ts              timestamptz not null default now(),
  facturado_en    timestamptz,
  factura_numero  text,
  retirada_id     bigint references caja_retiradas (id)
);
create unique index if not exists caja_sin_factura_una_pendiente
  on caja_cobros_sin_factura (proyecto_id) where facturado_en is null;
alter table caja_cobros_sin_factura enable row level security;
