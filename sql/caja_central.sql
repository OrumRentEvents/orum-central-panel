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

-- Dinero entregado para compras: queda abierto hasta recibir la vuelta.
create table if not exists caja_entregas (
  id           bigint generated always as identity primary key,
  caja         text not null check (caja in ('marbella', 'monda')),
  persona      text not null,
  motivo       text not null,
  importe      numeric(12,2) not null,
  usuario      text,
  ts           timestamptz not null default now(),
  devuelto     numeric(12,2),
  cerrada_en   timestamptz,
  cerrada_por  text
);
-- Facturas (o tickets) pagados con cada entrega.
create table if not exists caja_entregas_facturas (
  id          bigint generated always as identity primary key,
  entrega_id  bigint not null references caja_entregas (id),
  file_id     text unique,          -- factura de proveedor; null = ticket suelto
  descripcion text not null,
  importe     numeric(12,2) not null,
  usuario     text,
  ts          timestamptz not null default now()
);
alter table caja_entregas          enable row level security;
alter table caja_entregas_facturas enable row level security;

-- Número de operación del terminal en cobros por TPV sin factura.
alter table caja_cobros_sin_factura add column if not exists num_operacion text;

-- Movimientos de TPV y transferencia (cobros, fianzas y devoluciones) para cuadrar con el banco.
create table if not exists caja_tpv (
  id              bigint generated always as identity primary key,
  ts              timestamptz not null default now(),
  caja            text check (caja in ('marbella', 'monda')),
  concepto        text not null check (concepto in ('cobro', 'fianza', 'devolucion')),
  numero_proyecto text,
  cliente         text,
  importe         numeric(12,2) not null,
  num_operacion   text not null default '',
  usuario         text
);
alter table caja_tpv enable row level security;
-- Las transferencias no tienen caja ni número de operación (por si la tabla ya estaba creada).
alter table caja_tpv alter column caja drop not null;
alter table caja_tpv alter column num_operacion set default '';

-- Cierre por sobres: lo contado, lo entregado y el documento firmado de cada cierre.
create table if not exists caja_sobres (
  id        bigint generated always as identity primary key,
  ts        timestamptz not null default now(),
  caja      text not null check (caja in ('marbella', 'monda')),
  estado    text not null check (estado in ('borrador', 'cerrado')),
  usuario   text,
  contados  jsonb not null default '{}',
  claves    jsonb not null default '[]',
  documento jsonb
);
alter table caja_sobres enable row level security;
