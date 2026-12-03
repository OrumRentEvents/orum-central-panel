-- Albaranes de proveedores (3 dic 2026). Algunos proveedores entregan con
-- albarán y facturan a final de mes. El albarán se sube como una factura
-- (foto o PDF, lo lee la IA) y queda PENDIENTE hasta cruzarlo con su factura.
-- Tabla aparte a propósito: un albarán no cuenta como gasto (ni en el
-- resumen del mes, ni en Holded, ni en vehículos). Solo cuenta la factura.
-- Se puede ejecutar más de una vez.

create table if not exists albaranes_proveedores (
  id uuid primary key default gen_random_uuid(),
  file_id text not null unique,              -- ALB_<uuid>: archivo en facturas_proveedores_archivos
  proveedor text,
  nif text,
  emisor_nombre text,
  numero text,
  fecha date,
  concepto text,
  base numeric(12,2),
  total numeric(12,2),                       -- con IVA si el albarán lo trae; si no, igual que la base
  matricula text,
  confianza text,
  dudas text,
  notas text,
  nombre_archivo text,
  factura_file_id text,                      -- null = pendiente de factura
  cruzado_por text,
  cruzado_en timestamptz,
  subido_por text,
  creado_en timestamptz not null default now()
);
create index if not exists albaranes_proveedores_pendientes on albaranes_proveedores (proveedor) where factura_file_id is null;
create index if not exists albaranes_proveedores_factura on albaranes_proveedores (factura_file_id);
alter table albaranes_proveedores enable row level security;

-- Números de albarán que cita la factura (los lee la IA) para proponer el cruce.
alter table facturas_proveedores add column if not exists albaranes text[];

-- El archivo del albarán se guarda con origen 'albaran' (aplicado el 3 dic 2026
-- tras el primer intento real: la comprobación solo admitía 'panel' y 'drive').
alter table facturas_proveedores_archivos drop constraint if exists facturas_proveedores_archivos_origen_check;
alter table facturas_proveedores_archivos add constraint facturas_proveedores_archivos_origen_check
  check (origen = any (array['panel'::text, 'drive'::text, 'albaran'::text]));
