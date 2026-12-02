-- Inventario del garaje (dic 2026): repuestos y consumibles de la flota.
-- El stock de cada artículo es la SUMA de sus movimientos sin anular: entrada
-- (+), uso (−) y ajuste (±). Nada se borra; un movimiento se anula.
-- Se puede ejecutar más de una vez. La carga del Excel va en
-- vehiculos_inventario_carga.sql.
create table if not exists vehiculos_inventario (
  id bigint generated always as identity primary key,
  codigo text unique,
  categoria text not null,
  subtipo text,
  articulo text not null,
  referencia text,
  especificacion text,
  unidad text not null default 'Unidad',
  minimo numeric not null default 1 check (minimo >= 0), -- por debajo: «Reponer»
  ubicacion text,
  para_toda boolean not null default false, -- sirve a toda la flota
  compatible_texto text,                    -- compatibilidad escrita a mano (otros modelos)
  notas text,
  revisar text,                             -- motivo por el que hay que revisar el dato
  foto_ruta text,
  activo boolean not null default true,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);
alter table vehiculos_inventario enable row level security;

create table if not exists vehiculos_inventario_vehiculos (
  articulo_id bigint not null references vehiculos_inventario(id) on delete cascade,
  vehiculo_id bigint not null references vehiculos(id) on delete cascade,
  primary key (articulo_id, vehiculo_id)
);
alter table vehiculos_inventario_vehiculos enable row level security;

create table if not exists vehiculos_inventario_movimientos (
  id bigint generated always as identity primary key,
  articulo_id bigint not null references vehiculos_inventario(id),
  tipo text not null check (tipo in ('entrada', 'uso', 'ajuste')),
  cantidad numeric not null check (cantidad <> 0),
  vehiculo_id bigint references vehiculos(id) on delete set null,
  mantenimiento_id bigint references vehiculos_mantenimientos(id) on delete set null,
  persona text,
  nota text,
  registrado_por text,
  creado_en timestamptz not null default now(),
  anulado_por text,
  anulado_en timestamptz,
  check ((tipo = 'entrada' and cantidad > 0) or (tipo = 'uso' and cantidad < 0) or tipo = 'ajuste')
);
create index if not exists vehiculos_inventario_mov_articulo on vehiculos_inventario_movimientos (articulo_id);
create index if not exists vehiculos_inventario_mov_mant on vehiculos_inventario_movimientos (mantenimiento_id);
alter table vehiculos_inventario_movimientos enable row level security;
