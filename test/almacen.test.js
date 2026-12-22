const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/almacen');

test('limpiarLineas suma repetidos y admite texto solo en pedidos', () => {
  assert.deepStrictEqual(A.limpiarLineas([{ articulo_id: 1, cantidad: '2' }, { articulo_id: 1, cantidad: 1 }], false).lineas, [{ articulo_id: 1, texto: null, cantidad: 3 }]);
  assert.ok(A.limpiarLineas([{ texto: 'Bayetas', cantidad: 1 }], true).lineas);
  assert.ok(A.limpiarLineas([{ texto: 'Bayetas', cantidad: 1 }], false).error);
  assert.ok(A.limpiarLineas([{ articulo_id: 1, cantidad: 0 }], true).error);
  assert.ok(A.limpiarLineas([], true).error);
});

test('enCamino cuenta solo lo que falta de pedidos aprobados', () => {
  const pedidos = [{ id: 1, estado: 'pedido' }, { id: 2, estado: 'pendiente' }];
  const lineas = [{ pedido_id: 1, articulo_id: 7, cantidad: 5, recibido: 2 }, { pedido_id: 2, articulo_id: 7, cantidad: 9, recibido: 0 }];
  assert.deepStrictEqual(A.enCamino(pedidos, lineas), { 7: 3 });
});

test('solo los responsables aprueban; la tablet de Office puede ver', () => {
  assert.ok(A.esResponsable({ usuario: 'Leo' }));
  assert.ok(!A.esResponsable({ usuario: 'leo', solo_lectura: true }));
  assert.ok(!A.esResponsable({ usuario: 'office', rol: 'Office' }));
  assert.ok(A.puedeVer({ rol: 'Office' }));
  assert.ok(!A.puedeVer({ rol: 'Comercial' }));
});

test('datosCompra pide proveedor y precio, y admite coma decimal', () => {
  assert.strictEqual(A.datosCompra({ proveedor: 'X', precio: '2,35' }).compra.precio, 2.35);
  assert.ok(A.datosCompra({ precio: 1 }).error);
  assert.ok(A.datosCompra({ proveedor: 'X', precio: '' }).error);
});
