-- Áreas nuevas en Tareas y tipos nuevos en Incidencias (24 dic 2026, Sergio).
-- Ejecutar en Supabase (proyecto orum-central) ANTES de publicar. Solo amplía las
-- listas de valores permitidos: no cambia ni borra ninguna tarea ni incidencia.
begin;
alter table tareas drop constraint if exists tareas_area_check;
alter table tareas add constraint tareas_area_check check (area in ('comercial', 'almacen', 'administracion', 'naves', 'sistemas', 'mantenimiento', 'office', 'lavanderia', 'rutas', 'vehiculos', 'personal', 'compras'));
alter table incidencias drop constraint if exists incidencias_tipo_check;
alter table incidencias add constraint incidencias_tipo_check check (tipo in ('material', 'vehiculo', 'cliente', 'almacen', 'personal', 'facturacion', 'fianza', 'mantenimiento', 'sistema', 'otro', 'office', 'lavanderia', 'rutas'));
commit;
