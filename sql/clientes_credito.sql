-- Clientes con crédito (15 dic 2026). Lo rellena Sergio en Configuración →
-- Clientes con crédito. En Rutas, el punto de pago de sus proyectos sin cobrar
-- sale azul si lo que deben (facturas pendientes) no pasa del límite y morado
-- si lo pasa. Se puede ejecutar más de una vez.
create table if not exists clientes_credito (
  cliente text primary key,               -- mismo nombre que en Rentman (facturas.cliente)
  limite numeric(12,2) not null default 0,
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);
alter table clientes_credito enable row level security;
