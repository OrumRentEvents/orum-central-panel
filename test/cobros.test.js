const test = require('node:test');
const assert = require('node:assert');
const { seleccion } = require('../public/cobros-glass.js');

const f = (numero_factura, cliente, x = {}) => ({ numero_factura, cliente, importe_con_iva: 100, pendiente_cobro: 0, esta_pagada: 'SI', dias_retraso: null, cuadra_con_cobro: true, formas_pago_reales: [], ...x });
const vencida = f(3, 'Ágora', { esta_pagada: 'NO', pendiente_cobro: 60, dias_retraso: 40, fecha_vencimiento: '14/11/2026', comercial: 'Ana' });
const data = {
  cruce_facturas: [f(1, 'Bodas', { sin_registro_caja: true, cuadra_con_cobro: false }), f(2, 'Cátedra', { esta_pagada: 'NO', pendiente_cobro: 40.1, fecha_vencimiento: '02/01/2027' }), vencida, f(10, 'Bodas', { formas_pago_reales: ['transferencia', 'tpv-monda'] })],
  facturas_vencidas: [vencida],
  cruce_proyectos: [{ numero: 9, cliente: 'Z', valor_proyecto: 500, pendiente_facturar: 0.02, pendiente_cobrar: 0 }, { numero: 10, cliente: 'Y', valor_proyecto: 800, pendiente_facturar: 200, pendiente_cobrar: 300 }],
  cruce_pnc: [{ numero: 1, cuadra: true, valor_esperado: 10 }, { numero: 2, cuadra: false, valor_esperado: 50, diferencia: -5 }]
};
const ver = o => { const r = seleccion(data, { filtro: 'todas', comercial: '', forma: '', estado: '', buscar: '', orden: {}, ...o }); return [r.lista.map(x => x.numero_factura || x.numero), r.total]; };

test('Cobros: por cobrar suma lo pendiente y ordena por vencimiento', () => {
  assert.deepStrictEqual(ver({ vista: 'cobrar' }), [[3, 2], 100.1]);
  assert.deepStrictEqual(ver({ vista: 'cobrar', filtro: 'plazo' }), [[2], 40.1]);
  assert.deepStrictEqual(ver({ vista: 'vencidas', filtro: 'tres' }), [[3], 60]);
});
test('Cobros: filtros de facturas, buscar sin tildes y forma de pago partida', () => {
  assert.deepStrictEqual(ver({ vista: 'facturas' }), [[10, 3, 2, 1], 400]);
  assert.deepStrictEqual(ver({ vista: 'facturas', filtro: 'sinregistro' })[0], [1]);
  assert.deepStrictEqual(ver({ vista: 'facturas', buscar: 'agora' })[0], [3]);
  assert.deepStrictEqual(ver({ vista: 'facturas', forma: 'tpv-monda' })[0], [10]);
  assert.deepStrictEqual(ver({ vista: 'facturas', comercial: 'Ana', orden: { facturas: ['numero_factura', true] } })[0], [3]);
});
test('Cobros: proyectos y no confirmados suman lo del filtro elegido', () => {
  assert.deepStrictEqual(ver({ vista: 'proyectos', filtro: 'facturar' }), [[10], 200]);
  assert.deepStrictEqual(ver({ vista: 'proyectos', filtro: 'cobrar' }), [[10], 300]);
  assert.deepStrictEqual(ver({ vista: 'pnc', filtro: 'descuadre' }), [[2], -5]);
});
