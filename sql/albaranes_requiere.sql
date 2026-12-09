-- «Requiere albarán» por proveedor (9 dic 2026). Las facturas de estos
-- proveedores sin albarán cruzado salen con el aviso «Falta albarán» en
-- Facturas Proveedores. Estar en la tabla = lo requiere (se marca o desmarca
-- desde la ficha de la factura o del albarán). Se puede ejecutar más de una vez.
create table if not exists proveedores_requiere_albaran (
  proveedor text primary key,             -- mismo nombre (en mayúsculas) que en las facturas
  marcado_por text,
  marcado_en timestamptz not null default now()
);
alter table proveedores_requiere_albaran enable row level security;
