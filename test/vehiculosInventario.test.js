const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../lib/vehiculosInventario');

test('stock: suma de movimientos sin los anulados', () => {
  const s = I.stockPorArticulo([
    { articulo_id: 1, cantidad: 3 }, { articulo_id: 1, cantidad: '-1.5' }, { articulo_id: 1, cantidad: -1, anulado_en: 'x' }, { articulo_id: 2, cantidad: 10 }
  ]);
  assert.deepEqual(s, { 1: 1.5, 2: 10 });
});

test('estado: con mínimo 1 solo avisa al agotarse; por debajo del mínimo, reponer', () => {
  assert.equal(I.estadoStock(1, 1), 'ok');
  assert.equal(I.estadoStock(0, 1), 'agotado');
  assert.equal(I.estadoStock(1, 2), 'reponer');
  assert.equal(I.estadoStock(2, '2'), 'ok');
});

test('movimientos: signo, coma decimal y topes', () => {
  assert.deepEqual(I.cantidadMovimiento('entrada', '2,5', 0), { cantidad: 2.5 });
  assert.deepEqual(I.cantidadMovimiento('uso', 2, 3), { cantidad: -2 });
  assert.match(I.cantidadMovimiento('uso', 4, 3).error, /quedan 3/);
  for (const v of ['', 'x', 0, -1]) assert.ok(I.cantidadMovimiento('entrada', v, 0).error, String(v));
  assert.ok(I.cantidadMovimiento('robo', 1, 5).error);
});

test('ajuste: se escribe lo contado y se guarda la diferencia', () => {
  assert.deepEqual(I.cantidadMovimiento('ajuste', 2, 5), { cantidad: -3 });
  assert.deepEqual(I.cantidadMovimiento('ajuste', 0, 5), { cantidad: -5 });
  assert.ok(I.cantidadMovimiento('ajuste', 5, 5).error);
  assert.ok(I.cantidadMovimiento('ajuste', -1, 5).error);
});

test('repuestos de un mantenimiento: une repetidos y rechaza cantidades malas', () => {
  assert.deepEqual(I.unirRepuestos([{ articulo_id: 1, cantidad: 1 }, { articulo_id: '1', cantidad: '0,5' }]).repuestos, [{ articulo_id: 1, cantidad: 1.5 }]);
  assert.deepEqual(I.unirRepuestos(undefined).repuestos, []);
  assert.ok(I.unirRepuestos([{ articulo_id: 1, cantidad: 0 }]).error);
  assert.ok(I.unirRepuestos([{ articulo_id: 'x', cantidad: 1 }]).error);
});
