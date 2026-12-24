const test = require('node:test');
const assert = require('node:assert');
const { calcular, porMeses, rango } = require('../public/financiero-resumen.js');

const hoy = new Date(2026, 11, 24);
const f = (fecha_emision, sin, extra = {}) => ({ fecha_emision, importe_sin_iva: sin, importe_con_iva: sin * 1.21, esta_pagada: 'NO', pagos_caja: [], ...extra });
const data = {
  cruce_facturas: [
    f('01/12/2026', 1000, { esta_pagada: 'SI', comercial: 'Ana', pagos_caja: [{ metodo_pago: 'transferencia', importe: 1000 }, { metodo_pago: 'tpv-monda', importe: 210 }] }),
    f('24/12/2026', 200, { comercial: 'Luis' }),
    f('10/12/2026', -100, { comercial: 'Ana', pagos_caja: [{ metodo_pago: 'factura0', importe: 0 }] }),
    f('30/11/2026', 500), f('10/12/2025', 550), f('28/12/2025', 9999)
  ],
  cruce_pnc: [{ fecha_entrega: '05/12/2026 10:00', total_cobrado_formulario: 80 }, { fecha_entrega: '05/11/2026', total_cobrado_formulario: 7 }]
};

test('Resumen: el mes suma sus facturas con los abonos restados y compara con las mismas fechas del año anterior', () => {
  const c = calcular(data, 'mes', hoy);
  assert.deepStrictEqual([c.n, c.facturado, c.antes, c.pnc, c.cobrado], [3, 1100, 550, 80, 1210]);
  assert.deepStrictEqual(c.comerciales, [{ nombre: 'Ana', total: 900 }, { nombre: 'Luis', total: 200 }]);
  assert.deepStrictEqual(c.formas, [{ nombre: 'Transferencia', total: 1000 }, { nombre: 'TPV Monda', total: 210 }]);
});
test('Resumen: mes pasado, año pasado y todo', () => {
  assert.strictEqual(calcular(data, 'pasado', hoy).facturado, 500);
  assert.strictEqual(calcular(data, 'anterior', hoy).facturado, 10549);
  assert.strictEqual(calcular(data, 'todo', hoy).n, 6);
  assert.strictEqual(calcular(data, 'todo', hoy).antes, null);
});
test('Resumen: en enero el mes pasado es diciembre del año anterior', () => {
  const r = rango('pasado', new Date(2027, 0, 3));
  assert.deepStrictEqual([r.desde, r.hasta, r.texto], [new Date(2026, 11, 1), new Date(2027, 0, 1), 'diciembre']);
});
test('Resumen: meses de este año y del anterior por separado', () => {
  const m = porMeses(data, 2026);
  assert.strictEqual(m.este[11], 1100); assert.strictEqual(m.este[10], 500); assert.strictEqual(m.otro[11], 10549);
});
