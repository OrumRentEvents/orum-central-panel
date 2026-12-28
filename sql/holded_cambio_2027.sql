-- ================================================================
-- Paso al Holded definitivo: solo 2027 (28 dic 2026)
-- ================================================================
-- Sustituye a holded_vaciar_sync.sql para este cambio. Quita de ORUM Central lo
-- que apuntaba al Holded de prueba y los gastos de 2026 que estaban preparados.
-- No borra facturas, cobros ni proveedores: solo el registro de envios a Holded.
-- Antes de borrar copia todo a tablas *_bak_<fecha>.
--
-- Orden: 1) version de ORUM Central con el corte fijo en 31/12/2026 publicada;
-- 2) este script; 3) HOLDED_API_KEY nueva en Railway. Ejecutar UNA vez, antes de
-- enviar nada al Holded definitivo. Si ya hay algo enviado de 2027, se para solo.

begin;
do $$ begin
  if exists (select 1 from holded_sync_facturas where holded_invoice_id is not null and fecha_factura > '2026-12-31')
     or exists (select 1 from holded_sync_compras where holded_purchase_id is not null and fecha > '2026-12-31') then
    raise exception 'Ya hay facturas de 2027 enviadas a Holded: no se borra nada. Avisa antes de seguir.';
  end if;
end $$;

do $$
declare sufijo text := to_char(now() at time zone 'Europe/Madrid', 'YYYYMMDD_HH24MI');
begin
  execute format('create table holded_sync_facturas_bak_%s as table holded_sync_facturas', sufijo);
  execute format('create table holded_sync_cobros_bak_%s as table holded_sync_cobros', sufijo);
  execute format('create table holded_sync_ejecuciones_bak_%s as table holded_sync_ejecuciones', sufijo);
  execute format('create table holded_sync_compras_bak_%s as table holded_sync_compras', sufijo);
  execute format('create table holded_proveedores_bak_%s as table holded_proveedores', sufijo);
  -- (24 nov 2026) Las copias nacen sin seguridad por filas: sin esto se podían
  -- leer y modificar con la clave pública. El servidor entra con la de servicio.
  execute format('alter table holded_sync_facturas_bak_%s enable row level security', sufijo);
  execute format('alter table holded_sync_cobros_bak_%s enable row level security', sufijo);
  execute format('alter table holded_sync_ejecuciones_bak_%s enable row level security', sufijo);
  execute format('alter table holded_sync_compras_bak_%s enable row level security', sufijo);
  execute format('alter table holded_proveedores_bak_%s enable row level security', sufijo);
end $$;

-- Ventas y cobros: desde cero (entran las de 2027).
truncate holded_sync_cobros, holded_sync_facturas, holded_sync_ejecuciones;

-- Gastos: fuera lo enviado al de prueba y todo lo de 2026 (y lo que no tiene
-- fecha, que se vuelve a preparar solo). Lo de 2027 sin enviar se conserva.
delete from holded_sync_compras
 where estado = 'aprobada' or holded_purchase_id is not null or fecha is null or fecha <= '2026-12-31';

-- Proveedores: el contacto de Holded se vuelve a buscar por NIF.
update holded_proveedores set holded_contact_id = null where holded_contact_id is not null;
commit;

-- Comprobacion: las tres primeras cifras tienen que ser 0.
select (select count(*) from holded_sync_facturas) as facturas,
       (select count(*) from holded_sync_cobros) as cobros,
       (select count(*) from holded_sync_compras where fecha <= '2026-12-31' or holded_purchase_id is not null) as gastos_2026,
       (select count(*) from holded_sync_compras) as gastos_2027_por_preparar;
