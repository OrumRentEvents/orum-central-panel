-- Vehículos: nº de bastidor y compañía del seguro en la ficha (4 dic 2026). Aplicado en Supabase.
alter table vehiculos add column if not exists bastidor text, add column if not exists seguro_compania text;
