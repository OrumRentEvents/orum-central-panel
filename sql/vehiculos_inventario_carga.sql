-- Carga inicial del inventario del garaje (Excel Inventario_Garaje_Flota.xlsx,
-- 27 nov 2026): 37 referencias, 93 unidades. Ejecutar UNA vez tras vehiculos_inventario.sql;
-- si se repite no duplica (salta los códigos que ya existen).
-- Mínimo 1 para todos, salvo REP-006 (anticongelante casi terminado): 2.
with filas(codigo, categoria, subtipo, articulo, referencia, especificacion, unidad, minimo, para_toda, compatible_texto, notas, revisar, stock) as (values
  ('REP-001', 'Aceites y Fluidos', 'Garrafas', 'Aceite motor 15W40', null, '15W40', 'Garrafas', 1, false, '8939LDW (Mercedes Atego) / Motores diésel pesados', null, null, 2),
  ('REP-002', 'Aceites y Fluidos', 'Garrafas', 'Valvulina / Aceite transmisión 75W80 GL5', null, '75W80 GL5', 'Garrafa', 1, false, '7594MPZ (Renault) / 6275MDP (Nissan Interstar) / 7710NHY (Citroën)', null, null, 1),
  ('REP-003', 'Aceites y Fluidos', 'Garrafas', 'Valvulina / Aceite transmisión 75W90 GL5', null, '75W90 GL5', 'Garrafa', 1, false, '6625MYZ (Iveco Daily) / 4424HVB (VW Crafter) / 9063NCW (MAN TGE)', null, null, 1),
  ('REP-004', 'Aceites y Fluidos', 'Garrafas', 'Aceite motor 5W30', null, '5W30 (4L)', 'Garrafas', 1, false, '4424HVB (VW Crafter) / 9063NCW (MAN TGE) / 6625MYZ (Iveco Daily)', '1 abierta/actual + 2 nuevas de 4L', null, 3),
  ('REP-005', 'Aceites y Fluidos', 'Garrafas', 'Aceite motor VK 0W-20', 'VK', '0W-20', 'Garrafa', 1, false, '7710NHY (Citroën C3 Aircross) / Motores modernos', null, null, 1),
  ('REP-006', 'Aceites y Fluidos', 'Garrafas', 'Anticongelante', null, null, 'Garrafa', 2, true, 'Toda la flota (Universal)', 'Casi terminada', null, 1),
  ('REP-007', 'Aceites y Fluidos', 'Garrafas', 'Aceite lubricante DX-11', 'DX-11', null, 'Garrafa', 1, false, 'Dirección asistida / Transmisión Dexron II (Flota)', null, 'Falta indicar a qué vehículos sirve', 1),
  ('REP-008', 'Aceites y Fluidos', 'Botellas', 'Fluido hidráulico Hydractive 3', 'Hydractive 3', 'LDS (PSA S71 2710)', 'Botellas', 1, false, 'Citroën C5 / C6 (Suspensión Hydractive 3)', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 4),
  ('REP-009', 'Aceites y Fluidos', 'Botellas', 'Aceite transmisión ATF II', 'ATF II', 'Dexron II', 'Botella', 1, false, 'Dirección asistida / Cajas automáticas (Flota)', null, 'Falta indicar a qué vehículos sirve', 1),
  ('REP-010', 'Iluminación', 'Ópticas / Faros', 'Faro izquierdo', '611250', null, 'Unidad', 1, false, '7594MPZ (Renault) / Renault Midlum / Master', null, null, 1),
  ('REP-011', 'Iluminación', 'Bombillas 12V', 'Bombilla H7 12V Classic', 'Osram', 'H7 12V', 'Unidades', 1, false, '4424HVB (VW Crafter), 9063NCW (MAN TGE), 6625MYZ (Iveco), 7594MPZ (Renault), 6275MDP (Nissan), 1663HNF (Mercedes), 7710NHY (Citroën)', null, 'Posible duplicado: bombilla H7 12V en REP-011 y REP-021', 2),
  ('REP-012', 'Iluminación', 'Bombillas', 'Bombilla / Portalámparas intermitente', 'FT88903', 'FAST FT88903', 'Unidad', 1, false, '1663HNF (Mercedes Comercial) / Furgonetas comerciales', null, null, 1),
  ('REP-013', 'Iluminación', 'Bombillas 24V', 'Lámpara P21W 24V (Pack 9/10 + 1 suelta)', null, 'P21W 24V', 'Bombillas', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', '1 pack con 9/10 uds + 1 unidad suelta', null, 10),
  ('REP-014', 'Iluminación', 'Bombillas 24V', 'Lámpara P21/5W 24V (Pack completo)', null, 'P21/5W 24V', 'Bombillas', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', '1 pack de 10/10 uds', null, 10),
  ('REP-015', 'Iluminación', 'Bombillas 24V', 'Lámpara R10W 24V (Pack parcial)', null, 'R10W 24V', 'Bombillas', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', '1 pack con 3/10 uds', null, 3),
  ('REP-016', 'Iluminación', 'Bombillas 24V', 'Lámpara 21/5W 24V (Pack 2 uds)', null, '21/5W 24V', 'Bombillas', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', '1 pack de 2 unidades', null, 2),
  ('REP-017', 'Iluminación', 'Bombillas', 'Bombilla halógena H-3', null, 'H3', 'Unidades', 1, true, 'Toda la flota (Antiniebla / Largo alcance)', '1 + 1 anotadas', 'Pone «toda la flota»: comprobar los de 24V', 2),
  ('REP-018', 'Iluminación', 'Bombillas', 'Bombilla halógena H-1', null, 'H1', 'Unidad', 1, true, 'Toda la flota (Faro principal / Largas)', null, 'Pone «toda la flota»: comprobar los de 24V', 1),
  ('REP-019', 'Iluminación', 'Bombillas', 'Cajita luces matrícula / pequeñas', null, null, 'Caja', 1, true, 'Toda la flota (Matrícula / Interior)', 'Luces matrícula / pequeñas', null, 1),
  ('REP-020', 'Iluminación', 'Bombillas 12V', 'Bombilla H4 12V 55W', null, 'H4 12V 55W', 'Unidades', 1, false, 'Furgonetas 12V (6275MDP Nissan Interstar / 7594MPZ Renault)', null, null, 3),
  ('REP-021', 'Iluminación', 'Bombillas 12V', 'Bombilla H7 12V 55W', null, 'H7 12V 55W', 'Unidad', 1, false, 'Furgonetas 12V (4424HVB VW Crafter / 9063NCW MAN TGE / 6625MYZ Iveco)', null, 'Posible duplicado: bombilla H7 12V en REP-011 y REP-021', 1),
  ('REP-022', 'Iluminación', 'Bombillas 12V', 'Bombilla 12V 21W (Posición / Naranjas)', null, '12V 21W', 'Bombillas', 1, false, 'Furgonetas y turismos 12V de la flota', '2 packs de 12 unidades cada uno', 'Falta indicar a qué vehículos sirve', 24),
  ('REP-023', 'Iluminación', 'Bombillas 24V', 'Bombilla T4W 24V 4W', null, 'T4W 24V 4W', 'Unidad', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', null, null, 1),
  ('REP-024', 'Iluminación', 'Bombillas 12V', 'Lámpara miniatura 12V 5W (Pack)', null, '12V 5W', 'Pack', 1, false, 'Furgonetas y turismos 12V de la flota', null, 'Falta indicar a qué vehículos sirve', 1),
  ('REP-025', 'Iluminación', 'Bombillas 24V', 'Bombilla H7 24V 70W', null, 'H7 24V 70W', 'Unidades', 1, false, '8939LDW (Mercedes Atego - Camión 24V)', null, null, 3),
  ('REP-026', 'Filtros', 'Filtro Aire', 'Filtro aire Mann-Filter C14176', 'C14176 (Mann-Filter)', 'Aire', 'Unidad', 1, false, 'Nissan Terrano II / Navara (D22) / Ford Maverick', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 1),
  ('REP-027', 'Filtros', 'Filtro Gasoil', 'Filtro gasoil Purflux FCS722', 'FCS722 (Purflux)', 'Combustible', 'Unidad', 1, false, 'Fiat Ducato / Citroën Jumper / Peugeot Boxer / Opel / Ford', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 1),
  ('REP-028', 'Filtros', 'Filtro Gasoil', 'Filtro gasoil Purflux CS264', 'CS264 (Purflux)', 'Combustible', 'Unidad', 1, false, 'Renault Trucks / Fiat / Alfa Romeo / BMW E30 Diésel', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 1),
  ('REP-029', 'Filtros', 'Filtro Aire', 'Filtro aire Andel ANF0092', 'ANF0092 (Andel)', 'Aire', 'Unidad', 1, false, 'Citroën C5 / Peugeot 407 / 508', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 1),
  ('REP-030', 'Filtros', 'Filtro Gasoil', 'Filtro gasoil Purflux FCS478', 'FCS478 (Purflux)', 'Combustible', 'Unidad', 1, false, 'VW Sharan / SEAT Alhambra / Ford Galaxy (1.9 TDI)', null, 'No coincide con ningún vehículo de la flota: ¿sirve todavía?', 1),
  ('REP-031', 'Filtros', 'Filtro Aceite', 'Filtro aceite Purflux L121', 'L121 (Purflux)', 'Aceite / Hidráulico', 'Unidad', 1, false, '7594MPZ (Renault) / Nissan / Multimarca', null, null, 1),
  ('REP-032', 'Filtros', 'Filtro Aceite', 'Filtro aceite Purflux L1044', 'L1044 (Purflux)', 'Aceite (Cartucho)', 'Unidad', 1, false, '7710NHY (Citroën C3 Aircross 1.5 BlueHDi) / PSA / Toyota', null, null, 1),
  ('REP-033', 'Filtros', 'Filtro Aceite', 'Filtro aceite UFI 2510600', '2510600 (UFI)', 'Aceite (Cartucho)', 'Unidad', 1, false, '4424HVB (VW Crafter) / 9063NCW (MAN TGE) / Grupo VAG TDI', null, null, 1),
  ('REP-034', 'Filtros', 'Filtro Combustible', 'Filtro combustible Andel ANF0038', 'ANF0038 (Andel)', 'Combustible', 'Unidad', 1, false, '7594MPZ (Renault Master) / 6275MDP (Nissan Interstar dCi)', null, null, 1),
  ('REP-035', 'Filtros', 'Filtro Aceite', 'Filtro aceite Bosch P7157', 'P7157 (Bosch)', 'Aceite (Cartucho)', 'Unidad', 1, false, '4424HVB (VW Crafter) / 9063NCW (MAN TGE) (2.0 TDI)', null, null, 1),
  ('REP-036', 'Filtros', 'Filtro Gasoil', 'Filtro gasoil Ridex 9F0811', '9F0811 (Ridex)', 'Combustible', 'Unidad', 1, false, '4424HVB (VW Crafter) / 9063NCW (MAN TGE) (2.0 TDI)', null, null, 1),
  ('REP-037', 'Útiles y Aditivos', 'Aditivo / Limpieza', 'Lavado cárter Liqui Moly', 'Liqui Moly', 'Engine Flush', 'Unidad', 1, true, 'Toda la flota (Motores Diésel y Gasolina)', null, null, 1)
), nuevos as (
  insert into vehiculos_inventario (codigo, categoria, subtipo, articulo, referencia, especificacion, unidad, minimo, para_toda, compatible_texto, notas, revisar, creado_por)
  select codigo, categoria, subtipo, articulo, referencia, especificacion, unidad, minimo, para_toda, compatible_texto, notas, revisar, 'carga Excel' from filas
  on conflict (codigo) do nothing returning id, codigo
), enlaces as (
  insert into vehiculos_inventario_vehiculos (articulo_id, vehiculo_id)
  select n.id, v.id from (values ('REP-001', '8939LDW'), ('REP-002', '7594MPZ'), ('REP-002', '6275MDP'), ('REP-002', '7710NHY'), ('REP-003', '6625MYZ'), ('REP-003', '4424HVB'), ('REP-003', '9063NCW'), ('REP-004', '4424HVB'), ('REP-004', '9063NCW'), ('REP-004', '6625MYZ'), ('REP-005', '7710NHY'), ('REP-010', '7594MPZ'), ('REP-011', '4424HVB'), ('REP-011', '9063NCW'), ('REP-011', '6625MYZ'), ('REP-011', '7594MPZ'), ('REP-011', '6275MDP'), ('REP-011', '1663HNF'), ('REP-011', '7710NHY'), ('REP-012', '1663HNF'), ('REP-013', '8939LDW'), ('REP-014', '8939LDW'), ('REP-015', '8939LDW'), ('REP-016', '8939LDW'), ('REP-020', '6275MDP'), ('REP-020', '7594MPZ'), ('REP-021', '4424HVB'), ('REP-021', '9063NCW'), ('REP-021', '6625MYZ'), ('REP-023', '8939LDW'), ('REP-025', '8939LDW'), ('REP-031', '7594MPZ'), ('REP-032', '7710NHY'), ('REP-033', '4424HVB'), ('REP-033', '9063NCW'), ('REP-034', '7594MPZ'), ('REP-034', '6275MDP'), ('REP-035', '4424HVB'), ('REP-035', '9063NCW'), ('REP-036', '4424HVB'), ('REP-036', '9063NCW')) e(codigo, matricula)
  join nuevos n on n.codigo = e.codigo join vehiculos v on v.matricula = e.matricula
)
insert into vehiculos_inventario_movimientos (articulo_id, tipo, cantidad, nota, registrado_por)
select n.id, 'ajuste', f.stock, 'Stock inicial del Excel (27/11/2026)', 'carga Excel' from nuevos n join filas f on f.codigo = n.codigo;
