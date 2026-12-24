const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { AREAS, AREA_DE_INCIDENCIA, datosTarea } = require('../lib/tareas');
const { TIPOS } = require('../lib/incidencias');

const leer = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const permitidos = (sql, regla) => [...sql.match(new RegExp('add constraint ' + regla + ' check \\(\\w+ in \\(([^)]*)\\)'))[1].matchAll(/'(\w+)'/g)].map(m => m[1]).sort();

test('áreas nuevas: Office, Lavandería, Rutas, Vehículos, Personal y Compras se aceptan en una tarea', () => {
  const nuevas = ['office', 'lavanderia', 'rutas', 'vehiculos', 'personal', 'compras'];
  assert.deepEqual(datosTarea({ areas: nuevas }).cambios.areas, nuevas);
});
test('la base de datos admite las mismas áreas y tipos que el código', () => {
  for (const f of ['sql/tareas.sql', 'sql/areas_nuevas.sql']) assert.deepEqual(permitidos(leer(f), 'tareas_area_check'), Object.keys(AREAS).sort());
  for (const f of ['sql/incidencias.sql', 'sql/areas_nuevas.sql']) assert.deepEqual(permitidos(leer(f), 'incidencias_tipo_check'), Object.keys(TIPOS).sort());
});
test('cada tipo de incidencia crea su tarea en un área que existe', () => {
  for (const t of Object.keys(TIPOS)) assert.ok(AREAS[AREA_DE_INCIDENCIA[t]], t);
});
test('cada área y cada tipo tiene su color', () => {
  const css = leer('public/pantallas/tareas.css'), js = leer('public/pantallas/incidencias.js');
  for (const a of Object.keys(AREAS)) assert.ok(css.includes('.a-' + a + ' '), a);
  for (const t of Object.keys(TIPOS)) assert.ok(js.includes('  ' + t + ": ['#"), t);
});
