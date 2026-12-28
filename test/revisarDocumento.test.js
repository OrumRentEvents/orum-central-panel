// Subir revisando antes de guardar (lib/revisarDocumento.js) con un Supabase falso en memoria
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'prueba';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'; process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'x';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'x'; process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'x';
const test = require('node:test');
const assert = require('node:assert');
const { registrar, documentoDe, lecturaRevisada } = require('../lib/revisarDocumento');
const { lineasSheet } = require('../lib/lecturaFacturas');
const ID = '11111111-2222-3333-4444-555555555555', ID2 = '21111111-2222-3333-4444-555555555555';
const pdf = [{ buffer: Buffer.from('%PDF-1.4 %%EOF'), mimetype: 'application/pdf', originalname: 'a.pdf' }];

function montar(op = {}) {
  const T = { facturas_proveedores: [], facturas_proveedores_lineas: [], albaranes_proveedores: [] }, archivos = {}, rutas = {};
  let n = 0;
  const from = tabla => {
    const f = []; let acc = 'select', datos;
    const b = { select: () => b, upsert(d) { acc = 'upsert'; datos = d; return b; }, delete() { acc = 'delete'; return b; }, eq(c, v) { f.push(r => r[c] === v); return b; },
      then(ok) {
        if (acc === 'upsert') { T[tabla].push(datos); return Promise.resolve({ data: null, error: null }).then(ok); }
        const l = T[tabla].filter(r => f.every(x => x(r)));
        if (acc === 'delete') T[tabla] = T[tabla].filter(r => !l.includes(r));
        return Promise.resolve({ data: l, error: null }).then(ok);
      } };
    return b;
  };
  registrar({ post: (p, ...h) => { rutas[p] = h.pop(); } }, {
    supabase: { from }, permisos: [], subida: { array: () => () => {} }, lineasSheet,
    leerParaRevisar: async () => op.lectura,
    facturasArchivos: { guardar: async a => { if (op.fallaArchivo) throw new Error('sin sitio'); archivos[a.fileId] = a; }, info: async id => archivos[id] || null, borrar: async id => { delete archivos[id]; } },
    facturasDatos: {
      proveedores: async () => ['FORCH'],
      guardarLineas: async ({ fileId, proveedor, lineas }) => { lineas.forEach(l => T.facturas_proveedores_lineas.push({ id: ++n, file_id: fileId, proveedor, ...l })); return { lineas_guardadas: lineas.length }; },
      actualizarCampo: async (id, campo, valor) => { T.facturas_proveedores_lineas.find(l => l.id === id)[campo] = valor; return { ok: true }; }
    },
    albaranes: {
      proveedorDe: async l => ({ proveedor: l.emisor_nombre.toUpperCase(), nuevo: true }), buscarDuplicado: async (p, l) => T.albaranes_proveedores.find(a => a.numero === l.numero) || null,
      guardar: async a => { const fila = { id: 'alb1', file_id: a.fileId, proveedor: a.proveedor, numero: a.lectura.numero, total: a.lectura.total }; T.albaranes_proveedores.push(fila); return fila; }, resumenParaSubida: async () => null
    },
    proveedorPorNif: async nif => (nif === 'B1' ? 'FORCH' : null), proveedorPorNombre: async () => null, buscarDuplicada: async l => op.duplicada && l.numero === 'F-1' ? op.duplicada : null,
    datosParaCompletar: async () => ({ es_vehiculo: false, matricula_sugerida: '' }), alGuardarFactura() {}
  });
  const llamar = (ruta, datos, files = pdf) => new Promise(ok => {
    const res = { s: 200, status(c) { this.s = c; return this; }, json(d) { ok({ s: this.s, ...d }); } };
    rutas['/api/facturas-proveedores/' + ruta]({ files, body: { datos: JSON.stringify(datos) }, session: { usuario: { nombre: 'Sergio', rol: op.rol || 'Direccion' } } }, res);
  });
  return { T, archivos, llamar };
}
const factura = o => ({ id: ID, tipo: 'factura', proveedor: 'forch', numero: 'F-1', fecha: '2026-12-28', lineas_iva: [{ tipo: 21, base: 100, cuota: 21 }], total: 121, pago: 'pagada', formaPago: 'Tarjeta Sergio', matricula: '', lectura: {}, ...o });

test('leer propone los datos y no guarda nada', async () => {
  const m = montar({ lectura: { tipo: 'factura', lectura: { nif: 'B1', emisor_nombre: 'Forch SL', numero: 'F-1' }, dudosos: ['numero'], matricula: '' } });
  const r = await m.llamar('leer');
  assert.strictEqual(r.proveedor, 'FORCH'); assert.deepStrictEqual(r.dudosos, ['numero']); assert.strictEqual(r.duplicada, null);
  assert.deepStrictEqual([m.T.facturas_proveedores.length, m.T.facturas_proveedores_lineas.length, Object.keys(m.archivos).length], [0, 0, 0]);
});
test('guardar factura: datos corregidos, pago y archivo; repetir el envío no la duplica', async () => {
  const m = montar(), r = await m.llamar('guardar', factura());
  assert.ok(r.ok); assert.strictEqual(r.proveedor, 'FORCH');
  const [l] = m.T.facturas_proveedores_lineas;
  assert.deepStrictEqual([l.importeBase, l.iva, l.importeTotal, l.fecha, l.formaPago], [100, 21, 121, '28/12/2026', 'Tarjeta Sergio']);
  assert.ok(m.archivos['SUP_' + ID]);
  const otra = await m.llamar('guardar', factura());
  assert.ok(otra.ok); assert.strictEqual(otra.fileId, 'SUP_' + ID); assert.strictEqual(m.T.facturas_proveedores_lineas.length, 1);
});
test('sin decir si está pagada, o con una forma que no le toca, no se guarda', async () => {
  const m = montar({ rol: 'Logistica' });
  for (const o of [{ pago: '' }, { formaPago: '' }, { formaPago: 'Tarjeta Alberto' }, { fecha: '2026-02-31' }, { proveedor: ' ' }, { total: '' }, { id: '../x' }]) assert.strictEqual((await m.llamar('guardar', factura(o))).s, 400, JSON.stringify(o));
  assert.strictEqual(m.T.facturas_proveedores.length, 0);
  assert.ok((await m.llamar('guardar', factura({ pago: 'pendiente', formaPago: 'Efectivo' }))).ok);
  assert.strictEqual(m.T.facturas_proveedores_lineas[0].formaPago, '');
});
test('si falla al guardar no queda nada a medias', async () => {
  const m = montar({ fallaArchivo: true }), r = await m.llamar('guardar', factura());
  assert.strictEqual(r.s, 500); assert.strictEqual(m.T.facturas_proveedores.length + m.T.facturas_proveedores_lineas.length, 0);
});
test('repetida: avisa y no guarda; sin archivo, se le puede adjuntar', async () => {
  const m = montar({ duplicada: { fileId: 'VIEJA', nombreArchivo: 'v.pdf' } });
  const r = await m.llamar('guardar', factura());
  assert.strictEqual(r.ok, false); assert.ok(r.duplicada.sin_archivo); assert.strictEqual(m.T.facturas_proveedores_lineas.length, 0);
  assert.ok((await m.llamar('guardar', factura({ adjuntar: true }))).adjuntado); assert.ok(m.archivos.VIEJA);
});
test('albarán: sin precios vale, sin pago, y repetir el envío no lo duplica', async () => {
  const m = montar(), d = { id: ID2, tipo: 'albaran', proveedor: 'Forch', numero: 'A-9', fecha: '2026-12-28', base: '', total: '', lectura: {} };
  const r = await m.llamar('guardar', d);
  assert.ok(r.ok); assert.strictEqual(r.id, 'alb1'); assert.strictEqual(r.proveedor, 'FORCH');
  assert.ok((await m.llamar('guardar', d)).ok); assert.strictEqual(m.T.albaranes_proveedores.length, 1);
  assert.strictEqual((await m.llamar('guardar', { ...d, id: ID })).ok, false);
});
test('varios periodos se respetan salvo que se cambien los importes', () => {
  const periodos = [{ fecha: '2026-11-30', base: 50, iva: 10.5, total: 60.5 }, { fecha: '2026-12-31', base: 50, iva: 10.5, total: 60.5 }];
  assert.strictEqual(lecturaRevisada(factura({ lectura: { periodos } }), 'factura').periodos.length, 2);
  assert.strictEqual(lecturaRevisada(factura({ lectura: { periodos }, importes_cambiados: true }), 'factura').periodos.length, 1);
});
test('varias fotos se juntan en un PDF; un PDF no se junta con fotos', async () => {
  const png = { buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), mimetype: 'image/png', originalname: 'h.png' };
  const d = await documentoDe([png, png]);
  assert.strictEqual(d.mime, 'application/pdf'); assert.strictEqual(d.nombreArchivo, 'h.pdf');
  assert.match(Buffer.from(d.base64, 'base64').toString('latin1'), /\/Count 2/);
  await assert.rejects(documentoDe([pdf[0], png]), /Solo se pueden juntar fotos/);
});
