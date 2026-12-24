const test = require('node:test');
const assert = require('node:assert');
const { fianzas, leerImporte } = require('../public/contabilidad-glass.js');

const f = (numero_proyecto, estado_fianza_id, importe_fianza, x = {}) => ({ numero_proyecto, cliente: 'Bodas', estado_fianza_id, importe_fianza, importe_devuelto: 0, pendiente_devolver: 0, forma_pago: 'TPV Monda', ...x });
const data = [
  f(4001, '0', 50), f(4002, '1', 300, { pendiente_devolver: 250, importe_devuelto: 50, cliente: 'Ágora' }),
  f(4003, '2', 100, { importe_devuelto: 75.5, num_operacion_tpv_devolucion: '007A' }), f(4050, '0', 1250.5, { forma_pago: 'Efectivo Monda' })
];
const ver = o => { const r = fianzas(data, o); return [r.lista.map(x => x.numero_proyecto), r.total]; };

test('Fianzas: cada botón suma lo suyo', () => {
  assert.deepStrictEqual(ver({ vista: 'porcobrar' }), [[4001, 4050], 1300.5]);
  assert.deepStrictEqual(ver({ vista: 'devolver' }), [[4002], 250]);
  assert.deepStrictEqual(ver({ vista: 'devueltas' }), [[4003], 75.5]);
});
test('Fianzas: el importe exacto mira la fianza y lo devuelto, y el texto cliente, proyecto y operación', () => {
  assert.deepStrictEqual(ver({ vista: 'todas', importe: '50' })[0], [4001, 4002]);
  assert.deepStrictEqual(ver({ vista: 'todas', importe: '1.250,50 €' })[0], [4050]);
  assert.deepStrictEqual(ver({ vista: 'todas', buscar: 'agora' })[0], [4002]);
  assert.deepStrictEqual(ver({ vista: 'todas', buscar: '007a' })[0], [4003]);
  assert.deepStrictEqual(ver({ vista: 'porcobrar', forma: 'Efectivo Monda' })[0], [4050]);
});
test('Fianzas: importes escritos a la española o con punto', () => {
  assert.deepStrictEqual(['75,5', '75.5', '1.250', '1.250,50', '', 'abc'].map(leerImporte), [75.5, 75.5, 1250, 1250.5, null, null]);
});
