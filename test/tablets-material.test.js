const { test } = require('node:test');
const assert = require('node:assert');
const { API_SOLO_MOVIL } = require('../lib/usuariosAdmin');

const pasa = (rol, ruta) => API_SOLO_MOVIL[rol].some(p => ruta === p || (p.endsWith('/') && ruta.startsWith(p)));

test('las tablets llegan a material, averías y tareas', () => {
  for (const rol of ['Lavanderia', 'Office', 'Mantenimiento']) for (const r of ['/api/almacen', '/api/almacen/pin', '/api/almacen/coger', '/api/almacen/pedidos']) assert.ok(pasa(rol, r), rol + ' ' + r);
  assert.ok(pasa('Lavanderia', '/api/averias') && pasa('Office', '/api/averias'));
  assert.ok(pasa('Mantenimiento', '/api/mis-tareas') && pasa('Mantenimiento', '/api/mis-tareas/3/terminar'));
});
test('las tablets no llegan a la gestión del inventario', () => {
  for (const r of ['/api/almacen/pedidos/1/pedir', '/api/almacen/movimientos', '/api/almacen/articulos']) assert.ok(!pasa('Lavanderia', r), r);
  assert.ok(!pasa('Fichaje', '/api/almacen'));
});
