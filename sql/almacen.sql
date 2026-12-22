-- Inventario del almacén y pedidos de material (dic 2026). Stock COMÚN para
-- Office, Lavandería, limpieza, ropa y EPIs. El stock de cada artículo es la SUMA
-- de sus movimientos sin anular. API en lib/almacen.js. Va ANTES de publicar.
-- Se puede ejecutar más de una vez.
create table if not exists almacen_articulos (
  id bigint generated always as identity primary key,
  articulo text not null,
  categoria text not null default 'Limpieza office',
  unidad text not null default 'Unidad',
  minimo numeric not null default 1 check (minimo >= 0),
  ubicacion text,
  proveedor text,
  areas text[] not null default '{office}',  -- quién lo ve en su tablet
  foto_ruta text,
  activo boolean not null default true,
  creado_por text,
  creado_en timestamptz not null default now()
);
create table if not exists almacen_pedidos (
  id bigint generated always as identity primary key,
  area text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','pedido','recibido','rechazado')),
  nota text,
  solicitado_por text not null,
  creado_en timestamptz not null default now(),
  pedido_por text,
  pedido_en timestamptz,
  cerrado_por text,
  cerrado_en timestamptz,
  albaran_ruta text
);
create table if not exists almacen_pedido_lineas (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references almacen_pedidos(id),
  articulo_id bigint references almacen_articulos(id), -- vacío = no está en la lista
  texto text,
  cantidad numeric not null check (cantidad > 0),
  recibido numeric not null default 0 check (recibido >= 0)
);
create table if not exists almacen_movimientos (
  id bigint generated always as identity primary key,
  articulo_id bigint not null references almacen_articulos(id),
  tipo text not null check (tipo in ('entrada','uso','ajuste')),
  cantidad numeric not null check (cantidad <> 0),
  area text,
  persona text,
  pedido_id bigint references almacen_pedidos(id),
  nota text,
  creado_en timestamptz not null default now(),
  anulado_por text,
  anulado_en timestamptz
);
create index if not exists almacen_movimientos_articulo on almacen_movimientos (articulo_id);
create index if not exists almacen_pedido_lineas_pedido on almacen_pedido_lineas (pedido_id);
alter table almacen_articulos enable row level security;
alter table almacen_pedidos enable row level security;
alter table almacen_pedido_lineas enable row level security;
alter table almacen_movimientos enable row level security;
insert into storage.buckets (id, name, public) values ('almacen', 'almacen', false) on conflict (id) do nothing;
