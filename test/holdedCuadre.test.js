const test = require('node:test');
const assert = require('node:assert');
const { cuadrar, comprobarEnHolded } = require('../lib/holdedCuadre');

const base = { facturas: [], sync: {}, cobros: [], gastos: [], compras: [], hasta: '2027-01-14' };

test('ventas: cuenta lo que está en Holded, lo que falta y por qué', () => {
  const { ventas } = cuadrar({
    ...base,
    facturas: [
      { numero: 1, cliente: 'A', fecha: '2026-12-30', importe_con_iva: 121 },
      { numero: 2, cliente: 'B', fecha: '2027-01-10', importe_con_iva: -50 },
      { numero: 3, cliente: 'C', fecha: '2027-01-11', importe_con_iva: 10 },
      { numero: 4, cliente: 'D', fecha: '2027-01-15', importe_con_iva: 20 }
    ],
    sync: { 1: { estado: 'aprobada', total_holded: 121.01 }, 2: { estado: 'aprobada', total_enviado: 50 }, 3: { estado: 'bloqueada', error: 'Falta el NIF' } }
  });
  assert.deepStrictEqual([ventas.total, ventas.dentro, ventas.importe_total, ventas.importe_dentro], [4, 2, 101, 71.01]);
  assert.deepStrictEqual(ventas.faltan.map(f => [f.numero, f.motivo]), [[3, 'Falta el NIF'], [4, 'De hoy: entra esta noche']]);
  assert.strictEqual(ventas.meses['2027-01'].total, 3);
});

test('cobros: los de 0 € no cuentan y se explica cada uno que falta', () => {
  const { cobros } = cuadrar({
    ...base, sync: { 1: { estado: 'aprobada' } },
    cobros: [
      { numero_factura: 1, importe: 100, fecha: '2027-01-02', estado: 'enviado' },
      { numero_factura: 1, importe: 0, fecha: '2027-01-02', estado: 'sin_cuenta' },
      { numero_factura: 1, importe: 5, fecha: '2027-01-02', estado: 'sin_clasificar' },
      { numero_factura: 9, importe: 7, fecha: '2027-01-02', estado: 'listo' }
    ]
  });
  assert.deepStrictEqual([cobros.total, cobros.dentro, cobros.importe_dentro], [3, 1, 100]);
  assert.deepStrictEqual(cobros.faltan.map(f => f.motivo), ['Falta decir cómo pagaron', 'Su factura todavía no está en Holded']);
});

test('gastos: también sale lo que aún no se ha traído, y los abonos restan', () => {
  const { gastos } = cuadrar({
    ...base,
    gastos: [
      { fileId: 'a', proveedor: 'P', numero: '1', fecha: '2027-01-02', neto: 60 },
      { fileId: 'b', proveedor: 'P', numero: '2', fecha: '2027-01-03', neto: -10 },
      { fileId: 'c', proveedor: 'P', numero: '3', fecha: '2027-01-04', neto: 5 },
      { fileId: 'd', proveedor: 'P', numero: '4', fecha: '', neto: 5 }
    ],
    compras: [{ file_id: 'a', total: 60, holded_purchase_id: 'x' }, { file_id: 'b', total: 10, holded_purchase_id: 'y' }, { file_id: 'c', total: 5, estado: 'por_aprobar' }]
  });
  assert.deepStrictEqual([gastos.total, gastos.dentro, gastos.importe_dentro], [4, 2, 50]);
  assert.deepStrictEqual(gastos.faltan.map(f => f.file_id), ['c', 'd']);
  assert.strictEqual(gastos.faltan[0].motivo, 'Por aprobar');
});

test('comprobar en Holded: solo falta lo que Holded confirma que no existe', async () => {
  const docs = ['1', '2', '3', '4'].map(id => ({ tipo: 'F', id }));
  const r = await comprobarEnHolded(docs, { listar: async () => [{ id: '1' }], existe: async ruta => ({ '/invoices/2': true, '/invoices/3': false })[ruta] ?? null });
  assert.strictEqual(r.comprobados, 2);
  assert.deepStrictEqual(r.no_estan.map(d => d.id), ['3']);
  assert.strictEqual(r.sin_comprobar, 1);
});
