// Solo 2027 en Holded, y lo de 2026 que se cobra en 2027 contra el saldo inicial.
// Sin tocar Holded, Rentman ni Supabase de verdad: todo va a un fetch simulado.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');

const tablas = {};
const CLAVES = { holded_sync_cobros: ['pago_id', 'split_idx'], holded_sync_facturas: ['rentman_invoice_id'] };
const supabase = {
  from(nombre) {
    const filas = tablas[nombre] = tablas[nombre] || [];
    let f = () => true, op = null, valor, uno = false;
    const y = g => { const a = f; f = r => a(r) && g(r); return q; };
    const q = {
      select: () => q, order: () => q, limit: () => q, range: () => q, or: () => q,
      eq: (c, v) => y(r => String(r[c]) === String(v)), in: (c, l) => y(r => l.map(String).includes(String(r[c]))),
      maybeSingle: () => { uno = true; return q; }, single: () => { uno = true; return q; },
      insert: v => { op = 'insert'; valor = v; return q; }, update: v => { op = 'update'; valor = v; return q; }, upsert: v => { op = 'upsert'; valor = v; return q; },
      then: (ok, ko) => {
        if (op === 'insert') filas.push({ id: filas.length + 1, ...valor });
        if (op === 'update') filas.filter(f).forEach(r => Object.assign(r, valor));
        if (op === 'upsert') { const ya = filas.find(r => CLAVES[nombre].every(k => String(r[k]) === String(valor[k]))); if (ya) Object.assign(ya, valor); else filas.push({ ...valor }); }
        const d = op ? [] : filas.filter(f);
        return Promise.resolve({ data: uno ? d[0] || null : d, error: null }).then(ok, ko);
      }
    };
    return q;
  }
};
const p = require.resolve('../lib/supabaseSource');
require.cache[p] = { id: p, filename: p, loaded: true, exports: { supabase } };
Object.assign(process.env, { HOLDED_API_KEY: 'x', RENTMAN_TOKEN: 'x', HOLDED_FECHA_CORTE: '2026-09-30' });

let envios, saldo430, fallo;
const simulado = async (url, o = {}) => {
  const u = String(url), m = o.method || 'GET';
  const da = (d, status = 200) => ({ ok: status < 300, status, json: async () => d, text: async () => JSON.stringify(d) });
  if (m === 'POST') {
    if (fallo === 'red') { fallo = null; throw new Error('sin conexión'); }
    if (fallo === 'rechazo') { fallo = null; return da({ error: 'no' }, 422); }
    envios.push({ ruta: u.replace(/^.*\/v2/, ''), cuerpo: JSON.parse(o.body) }); return da({ id: 'as' + envios.length });
  }
  if (/rentman/.test(u)) return da(/\/contacts\//.test(u) ? { data: { VAT_code: 'B-1111' } } : { data: /number=/.test(u) ? [{ id: 9, date: '2026-12-31' }] : { id: 9, customer: '/contacts/5' } });
  if (/accounting-accounts/.test(u)) return da({ items: [{ id: 'a', number: 43000007, debit: String(saldo430), credit: '0.00' }, { id: 'b', number: 57200001, debit: '0', credit: '0' }] });
  if (/treasury\/accounts/.test(u)) return da({ items: [{ id: 't1', name: 'BANCO', accounting_account_number: 57200001 }] });
  if (/contacts\?/.test(u)) return da({ items: [{ id: 'c1', name: 'CLIENTE', client_record: { num: 43000007, name: 'CLIENTE' } }] });
  return da({});
};
// holded.js usa node-fetch: se sustituye ANTES de cargarlo para que nada salga de aquí.
const r = require.resolve('node-fetch');
require.cache[r] = { id: r, filename: r, loaded: true, exports: simulado };
global.fetch = simulado;
const h = require('../lib/holded');

beforeEach(() => {
  envios = []; saldo430 = '1000.00'; fallo = null;
  Object.keys(tablas).forEach(k => delete tablas[k]);
  Object.assign(tablas, {
    facturas: [{ factura_id: 9, numero: 262300, cliente: 'CLIENTE', fecha_emision_raw: '20/12/2026' }, { factura_id: 10, numero: 270001, cliente: 'OTRO', fecha_emision_raw: '03/01/2027' }],
    pagos: [{ pago_id: 1, numero_factura: 262300, importe: 600, fecha_pago_raw: '05/01/2027' }],
    caja_registros: [{ pago_id: 1, split_idx: 1, metodo_pago: 'transferencia', importe: 600 }]
  });
});

test('la fecha de corte nunca baja del 31/12/2026, aunque Railway tenga la antigua', () => {
  assert.equal(h.FECHA_CORTE, '2026-12-31');
  [undefined, '', '2026-09-30', 'mal'].forEach(v => assert.equal(h.corteDesde(v), '2026-12-31'));
  assert.equal(h.corteDesde('2027-01-31'), '2027-01-31');
});

test('cobro en 2027 de una factura de 2026: banco contra la 430 del cliente, una sola vez', async () => {
  let r = await h.saldo.enviarCobros('2027-01-06');
  assert.equal(r[0].estado, 'enviado', r[0].motivo);
  assert.equal(envios[0].ruta, '/ledger-entries');
  assert.equal(envios[0].cuerpo.date, '2027-01-05');
  assert.equal(envios[0].cuerpo.contact_id, 'c1');
  assert.deepEqual(envios[0].cuerpo.lines.map(l => [l.account, l.debit, l.credit]), [[57200001, '600.00', '0.00'], [43000007, '0.00', '600.00']]);
  r = await h.saldo.enviarCobros('2027-01-06');
  assert.equal(r.length + envios.length, 1);
});

test('una devolución va al revés', async () => {
  saldo430 = '-600'; tablas.pagos[0].importe = -600; tablas.caja_registros[0].importe = -600;
  await h.saldo.enviarCobros('2027-01-06');
  assert.deepEqual(envios[0].cuerpo.lines.map(l => [l.account, l.debit, l.credit]), [[57200001, '0.00', '600.00'], [43000007, '600.00', '0.00']]);
});

test('sin saldo inicial no se apunta nada, se dice por qué y se reintenta cuando lo hay', async () => {
  saldo430 = '0.00';
  const r = await h.saldo.enviarCobros('2027-01-06');
  assert.match(r[0].motivo, /no cubre/); assert.equal(envios.length, 0);
  saldo430 = '1000.00';
  assert.equal((await h.saldo.enviarCobros('2027-01-06'))[0].estado, 'enviado');
});

test('dos cobros del mismo cliente no pueden pasarse del saldo', async () => {
  tablas.pagos.push({ ...tablas.pagos[0], pago_id: 2 }); tablas.caja_registros.push({ ...tablas.caja_registros[0], pago_id: 2 });
  assert.deepEqual((await h.saldo.enviarCobros('2027-01-06')).map(x => x.estado), ['enviado', 'error']);
});

test('si Holded no contesta no se repite el asiento; si lo rechaza, sí', async () => {
  await h.resolverEmpresa();
  fallo = 'red';
  assert.match((await h.saldo.enviarCobros('2027-01-06'))[0].motivo, /libro diario/);
  assert.equal((await h.saldo.cobros())[0].estado, 'sin_confirmar');
  assert.equal((await h.saldo.enviarCobros('2027-01-06')).length, 0);
  tablas.holded_sync_cobros.length = 0; fallo = 'rechazo';
  await h.saldo.enviarCobros('2027-01-06');
  assert.equal((await h.saldo.enviarCobros('2027-01-06'))[0].estado, 'enviado');
});

test('nada con fecha de 2026: ni cobros, ni anticipos, ni facturas aprobadas en el de prueba', async () => {
  tablas.pagos[0].fecha_pago_raw = '30/12/2026';
  assert.equal((await h.saldo.cobros()).length, 0);
  // Anticipo de diciembre de una factura de enero
  const c = (await h.clasificarCobros([{ pago_id: 1, numero_factura: 270001, importe: 600, fecha_pago_raw: '30/12/2026' }]))[0];
  assert.equal(c.estado, 'sin_cuenta'); assert.match(c.motivo, /saldo inicial/);
  // Fila que quedara del Holded de prueba
  tablas.holded_sync_facturas = [{ rentman_invoice_id: 9, numero: '262300', estado: 'aprobada', holded_invoice_id: 'viejo', fecha_factura: '2026-12-20' }];
  assert.match((await h.aprobarFactura(9)).motivo, /saldo inicial/);
  assert.match((await h.enviarCobros('262300')).motivo, /saldo inicial/);
  assert.deepEqual((await h.facturasDesdeCorte(null)).map(f => f.numero), [270001]);
  assert.equal(envios.length, 0);
});
