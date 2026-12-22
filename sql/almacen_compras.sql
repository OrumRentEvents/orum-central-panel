-- Lo que se paga por cada artículo (ficha del inventario). Vale para el almacén y
-- para el inventario de vehículos. Precios por unidad, sin IVA. Va ANTES de publicar.
create table if not exists inventario_compras (
  id bigint generated always as identity primary key,
  origen text not null check (origen in ('almacen','vehiculos')),
  articulo_id bigint not null,
  fecha date not null default current_date,
  proveedor text not null,
  precio numeric(12,4) not null check (precio >= 0),
  cantidad numeric,
  nota text,
  registrado_por text,
  creado_en timestamptz not null default now(),
  anulado_por text,
  anulado_en timestamptz
);
create index if not exists inventario_compras_articulo on inventario_compras (origen, articulo_id);
alter table inventario_compras enable row level security;
