-- Luz separada por nave (28 dic 2026). Se puede ejecutar mas de una vez.
insert into cuentas_gasto (numero, nombre, activa, actualizado_por, actualizado_en) values
  (62800002, 'LUZ - C/ MERCURIO', true, 'luz por nave', now()),
  (62800003, 'LUZ - LA VEGA LOCAL 18', true, 'luz por nave', now()),
  (62800007, 'LUZ - NAVE 13-14 SÓTANO', true, 'luz por nave', now()),
  (62800008, 'LUZ - NAVE 13-14 MONDA', true, 'luz por nave', now())
on conflict (numero) do update set nombre = excluded.nombre, activa = true, actualizado_por = excluded.actualizado_por, actualizado_en = now();
