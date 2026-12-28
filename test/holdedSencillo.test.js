// Holded sencillo (24 dic 2026): cuentas por vehículo, leasing siempre desglosado,
// dos tarjetas de empresa. Sin tocar Holded ni Supabase de verdad.
const { test } = require('node:test');
const assert = require('node:assert');
const veh = require('../lib/holdedVehiculos');
const { formasPagoDe, errorFormaPago } = require('../lib/formasPago');
const { cuentas: PLAN, equivalencias } = require('../lib/holdedPlan.json');

// ---- Supabase en memoria: lo que usan estas librerías ----
function falso(tablas) {
  const CLAVE = { holded_sync_compras: 'file_id', holded_proveedores: 'proveedor', cuentas_gasto: 'numero', holded_leasing: 'contrato' };
  return {
    tablas,
    from(nombre) {
      const filas = tablas[nombre] = tablas[nombre] || [];
      let f = () => true, op = null, valor, uno = false;
      const y = g => { const a = f; f = r => a(r) && g(r); return q; };
      const q = {
        select: () => q, order: () => q, range: () => q, limit: () => q,
        eq: (c, v) => y(r => String(r[c]) === String(v)), neq: (c, v) => y(r => String(r[c]) !== String(v)),
        in: (c, l) => y(r => l.map(String).includes(String(r[c]))), not: (c, o, v) => y(r => r[c] != v),
        maybeSingle: () => { uno = true; return q; },
        insert: v => { op = 'insert'; valor = v; return q; }, update: v => { op = 'update'; valor = v; return q; }, upsert: v => { op = 'upsert'; valor = v; return q; },
        then: (ok, ko) => {
          if (op === 'insert') filas.push({ id: filas.length + 1, ...valor });
          if (op === 'update') filas.filter(f).forEach(r => Object.assign(r, valor));
          if (op === 'upsert') { const k = CLAVE[nombre], ya = filas.find(r => String(r[k]) === String(valor[k])); if (ya) Object.assign(ya, valor); else filas.push({ ...valor }); }
          const d = filas.filter(f);
          return Promise.resolve({ data: uno ? d[0] || null : d, error: null }).then(ok, ko);
        }
      };
      return q;
    }
  };
}

// ---- holdedCompras con Holded simulado ----
const llamadas = [], asientos = [];
let enHolded;
const db = falso({});
const poner = (ruta, exports) => { const p = require.resolve(ruta); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
poner('../lib/supabaseSource', { supabase: db });
poner('../lib/holded', {
  FECHA_CORTE: '2026-12-31', contactosCreados: {}, numHolded: Number, fechaFila: (a, b) => b, ayerMadrid: () => '2027-01-15', hoyMadrid: () => '2027-01-16',
  saldo: { leerSaldos: async () => ({}), prepararAsiento: async a => { asientos.push(a); return a.importe > 5000 ? { motivo: 'no cubre' } : { cuerpo: a }; }, enviar: async (a, apuntar) => { await apuntar({ estado: 'enviando' }); await apuntar({ estado: 'enviado', id: 'as1' }); return { ok: true, id: 'as1' }; } },
  buscarContactoHolded: async () => ({ id: 'c1' }), tesoreriaDeMetodo: async k => 'tes-' + k,
  holded: async (m, ruta, cuerpo) => {
    llamadas.push({ m, ruta, cuerpo });
    if (m === 'GET' && ruta.startsWith('/accounting-accounts')) return enHolded;
    if (m === 'POST' && ruta === '/accounting-accounts') { const c = { id: 'id' + cuerpo.number, number: cuerpo.number, name: cuerpo.name }; enHolded.push(c); return c; }
    if (m === 'GET') return { total: 1404.23 };
    return { id: 'compra1' };
  }
});
const hc = require('../lib/holdedCompras');
const campos = [];
const EX = { nif: 'B12345674', numero: 'L-1', fecha: '2027-01-10', total: 1404.23, emisor_nombre: 'BANCO', concepto: 'Cuota', lineas_iva: [{ tipo: 21, base: 1160.52, cuota: 243.71 }],
  leasing: { contrato: '0182 4135 0501 00000001792798', bien: 'IVECO', amortizacion: 1038.11, intereses: 98.29, seguro: 24.12, otros: 0 } };
function preparar(ex, formaPago = 'Domiciliación', extra = {}) {
  llamadas.length = 0; campos.length = 0; enHolded = [{ id: 'id62900001', number: 62900001, name: 'MATERIAL DE OFICINA' }];
  Object.keys(db.tablas).forEach(k => delete db.tablas[k]);
  Object.assign(db.tablas, {
    cuentas_gasto: PLAN.map(c => ({ ...c, activa: true })), holded_proveedores: [{ proveedor: 'BANCO', nif: 'B12345674', cuenta_gasto: null }],
    holded_sync_compras: [{ file_id: 'f1', proveedor: 'BANCO', nif: 'B12345674', estado: 'por_aprobar', extraccion: ex }],
    facturas_proveedores: [{ file_id: 'f1', ...ex, leido_en: '2027-01-11' }],
    facturas_proveedores_lineas: [{ file_id: 'f1', ...extra }]
  });
  hc.configurar({ archivo: async () => ({ base64: '', mime: 'application/pdf' }), datos: {
    listado: async () => [{ fileId: 'f1', proveedor: 'BANCO', nombreArchivo: 'f1.pdf', numeroFactura: ex.numero, fecha: ex.fecha, importeTotal: ex.total, formaPago, fila: 7 }],
    reparto: async () => [], actualizarCampo: async (...a) => { campos.push(a); return { ok: true }; } } });
}
const pago = { pagoFecha: '2027-01-10' };
const crea = () => llamadas.find(l => l.m === 'POST' && l.ruta === '/purchases');

test('una cuota de leasing no se acepta sin desglose, ni sin vehículo, ni si no cuadra', async () => {
  preparar(EX);
  let r = await hc.aceptar('f1', { ...pago, cuenta: 62900001 }, 'María');
  assert.match(r.motivo, /confirma el desglose/);
  const reparto = [{ tipo: 'amortizacion', importe: 1038.11 }, { tipo: 'intereses', importe: 98.29 }, { tipo: 'seguro', importe: 24.12 }];
  r = await hc.aceptar('f1', { ...pago, reparto }, 'María');
  assert.match(r.motivo, /de qué vehículo/);
  r = await hc.aceptar('f1', { ...pago, leasingFinal: 1, reparto: reparto.slice(0, 2) }, 'María');
  assert.match(r.motivo, /suma/);
  assert.ok(!crea());
});

test('el leasing va a las cuentas del vehículo y el contrato queda recordado', async () => {
  preparar(EX);
  const r = await hc.aceptar('f1', { ...pago, leasingFinal: 1, reparto: [{ tipo: 'amortizacion', importe: 1038.11, cuenta: 62900001 }, { tipo: 'intereses', importe: 98.29 }, { tipo: 'seguro', importe: 24.12 }] }, 'María');
  assert.equal(r.estado, 'aprobada', r.motivo);
  assert.deepEqual(crea().cuerpo.items.map(i => [i.account, i.price]), [['id52410001', 1038.11], ['id66231001', 98.29], ['id62510001', 24.12]]);
  assert.equal(enHolded.find(c => c.number === 52410001).name, 'LEASING - IVECO DAILY - 6625MYZ');
  assert.equal(db.tablas.holded_leasing[0].contrato, '1792798');
  // La cuota siguiente ya llega con el vehículo puesto
  Object.assign(db.tablas.holded_sync_compras[0], { estado: 'por_aprobar', holded_purchase_id: null });
  const x = (await hc.estadoGastos()).por_aprobar[0];
  assert.equal(x.reparto.final, 1);
  assert.deepEqual(x.reparto.lineas.map(l => l.cuenta), [52410001, 66231001, 62510001]);
});

test('sin desglose leído se pide a mano; y se puede decir que no es leasing', async () => {
  const ex = { ...EX, leasing: null, concepto: 'Comisión de leasing' };
  assert.ok(hc.leasingDe(ex).sin_desglose);
  assert.equal(hc.leasingDe({ ...ex, concepto: 'Material de oficina' }), null);
  preparar(ex);
  const r = await hc.aceptar('f1', { ...pago, cuenta: 62900001, noEsLeasing: true }, 'María');
  assert.equal(r.estado, 'aprobada', r.motivo);
});

test('«Tarjeta» a secas obliga a elegir cuál y la deja escrita', async () => {
  const ex = { ...EX, leasing: null };
  preparar(ex, 'Tarjeta');
  assert.match((await hc.aceptar('f1', { ...pago, cuenta: 62900001 }, 'María')).motivo, /desde dónde/);
  const r = await hc.aceptar('f1', { ...pago, cuenta: 62900001, pagoTesoreria: 'tarjeta-alberto' }, 'María');
  assert.equal(r.estado, 'aprobada', r.motivo);
  assert.equal(llamadas.find(l => /payments$/.test(l.ruta)).cuerpo.treasury_id, 'tes-tarjeta-alberto');
  assert.ok(campos.some(c => c[1] === 'formaPago' && c[2] === 'Tarjeta Alberto'));
});

test('un gasto con matrícula propone la cuenta de ese vehículo; sin ella, la pide', async () => {
  const ex = { ...EX, leasing: null };
  preparar(ex, 'Transferencia', { matricula: '6625 MYZ', gasto_vehiculo: 'combustible' });
  assert.equal((await hc.estadoGastos()).por_aprobar[0].cuenta_propuesta, 62920001);
  preparar(ex, 'Transferencia', { gasto_vehiculo: 'reparacion' });
  const x = (await hc.estadoGastos()).por_aprobar[0];
  assert.equal(x.cuenta_propuesta, null); assert.equal(x.serie_vehiculo, 'reparaciones');
});

test('las cuentas de Sage se traducen al plan nuevo y se juntan', () => {
  const plan = Object.fromEntries(PLAN.map(c => [c.numero, c.nombre]));
  const r = hc.traducirCuentasSage([{ cuenta: '62800006', apuntes: 3, importe: 10 }, { cuenta: 62800003, apuntes: 2, importe: 5 }], plan);
  assert.deepEqual(r.map(c => [c.cuenta, c.apuntes, c.importe]), [[62800003, 5, 15]]);
  Object.values(equivalencias).forEach(n => assert.ok(plan[n], 'falta ' + n));
  // Con el plan antiguo todavía cargado no se cambia nada
  assert.equal(hc.traducirCuentasSage([{ cuenta: 62800008, nombre: 'X' }], {})[0].cuenta, 62800008);
});

test('vehículo nuevo: siguiente final en todas las series y nombre CONCEPTO - MODELO - MATRÍCULA', async () => {
  const plan = PLAN.concat([{ numero: 52410012, nombre: 'LEASING - CALANDRA' }]);
  const p = veh.planVehiculo(plan, { modelo: 'Ford  Transit', matricula: '1234-abc', propiedad: 'leasing' });
  assert.equal(p.final, 13); // 11 y 12 son lavadora y calandra; 99 es «otros»
  assert.equal(p.crear.length, 8);
  assert.deepEqual(p.crear[0], { serie: 'combustible', numero: 62920013, nombre: 'COMBUSTIBLE - FORD TRANSIT - 1234ABC' });
  // Uno que ya existe solo recibe lo que le falta, con su mismo final
  const q = veh.planVehiculo(PLAN, { modelo: 'x', matricula: '7710NHY', propiedad: 'leasing' });
  assert.deepEqual(q.crear.map(c => c.numero), [52410008, 17410008, 66231008]);
  assert.throws(() => veh.planVehiculo(PLAN, { modelo: 'x', matricula: '', propiedad: 'propio' }), /matrícula/);
});

test('si falla una cuenta se avisa y al repetir solo se crea la que falta', async () => {
  const s = falso({ cuentas_gasto: PLAN.map(c => ({ ...c, activa: true })), vehiculos: [] });
  const creadas = []; let falla = true;
  const m = veh.crear({ supabase: s, planCuentas: async () => s.tablas.cuentas_gasto, todasHolded: async () => creadas,
    crearCuentaHolded: async (numero, nombre) => { if (falla && numero === 62510013) throw new Error('corte'); creadas.push({ numero, nombre }); } });
  const datos = { modelo: 'Ford Transit', matricula: '1234ABC', propiedad: 'propio' };
  const r = await m.anadir(datos, 'María');
  assert.equal(r.ok, false); assert.equal(r.creadas.length, 4);
  falla = false;
  const r2 = await m.anadir(datos, 'María');
  assert.deepEqual(r2.creadas.map(c => c.numero), [62510013]);
  await assert.rejects(m.anadir(datos, 'María'), /ya tiene todas/);
});

test('Logística y las tablets solo pueden usar la tarjeta de Sergio', () => {
  for (const rol of ['Logistica', 'Mantenimiento', 'Office', undefined]) {
    assert.ok(formasPagoDe(rol).includes('Tarjeta Sergio')); assert.ok(!formasPagoDe(rol).includes('Tarjeta Alberto'));
    assert.match(errorFormaPago('Tarjeta Alberto', rol), /administración/);
  }
  assert.equal(errorFormaPago('Tarjeta Alberto', 'Contabilidad'), null);
  assert.equal(errorFormaPago('', 'Logistica'), null);
  assert.match(errorFormaPago('Tarjeta', 'Direccion'), /qué tarjeta/);
});

test('una factura de 2026 no se acepta ni se enseña, y un pago de 2026 tampoco', async () => {
  const ex = { ...EX, leasing: null, fecha: '2026-12-30' };
  preparar(ex);
  assert.match((await hc.aceptar('f1', { ...pago, cuenta: 62900001 }, 'María')).motivo, /anterior al corte/);
  db.tablas.holded_sync_compras[0] = { file_id: 'f1', estado: 'por_aprobar', fecha: '2026-12-30', extraccion: ex };
  const g = await hc.estadoGastos();
  assert.equal(g.por_aprobar.length + g.pendientes.length + g.pendientes_pago.length, 0);
  preparar({ ...EX, leasing: null });
  assert.match((await hc.aceptar('f1', { pagoFecha: '2026-12-31', cuenta: 62900001 }, 'María')).motivo, /saldo inicial/);
  assert.ok(!crea());
});

test('factura de 2026 pagada en 2027: asiento contra el saldo del proveedor, una sola vez', async () => {
  asientos.length = 0;
  preparar({ ...EX, leasing: null, fecha: '2026-12-20' }, '');
  assert.equal((await hc.pagosDelSaldo()).length, 1);
  assert.match((await hc.pagarDelSaldo('f1', { formaPago: 'Transferencia', pagoFecha: '2026-12-31' }, 'María')).motivo, /antes de 2027/);
  assert.match((await hc.pagarDelSaldo('f1', { formaPago: 'Transferencia', pagoFecha: '2027-02-01' }, 'María')).motivo, /no ha llegado/);
  const r = await hc.pagarDelSaldo('f1', { formaPago: 'Transferencia', pagoFecha: '2027-01-15' }, 'María');
  assert.ok(r.ok, r.motivo);
  assert.deepEqual([asientos[0].lado, asientos[0].nif, asientos[0].importe, asientos[0].metodo, asientos[0].fecha], ['proveedor', 'B12345674', 1404.23, 'transferencia', '2027-01-15']);
  assert.ok(campos.some(c => c[1] === 'formaPago' && c[2] === 'Transferencia'));
  assert.equal((await hc.pagosDelSaldo()).length, 0);
  assert.ok(!(await hc.pagarDelSaldo('f1', { formaPago: 'Transferencia', pagoFecha: '2027-01-15' }, 'María')).ok);
  assert.equal(asientos.length, 1);
});

test('de 2026 solo salen las no pagadas o que vencen en 2027, y «ya estaba pagada» no apunta nada', async () => {
  asientos.length = 0;
  preparar({ ...EX, leasing: null, fecha: '2026-12-20' }, 'Domiciliación');
  assert.equal((await hc.pagosDelSaldo()).length, 0);
  preparar({ ...EX, leasing: null, fecha: '2026-12-20', vencimiento: '2027-01-20' }, 'Domiciliación');
  assert.equal((await hc.pagosDelSaldo()).length, 1);
  assert.ok((await hc.pagarDelSaldo('f1', { yaPagada: true }, 'María')).quitada);
  assert.equal((await hc.pagosDelSaldo()).length + asientos.length, 0);
});

test('luz: si la cuenta habitual es de una nave, se pide preguntar la nave', async () => {
  preparar({ ...EX, leasing: null });
  db.tablas.holded_proveedores[0].cuenta_gasto = 62800003;
  assert.equal((await hc.estadoGastos()).por_aprobar[0].pide_nave, true);
  db.tablas.holded_proveedores[0].cuenta_gasto = 62900001;
  assert.equal((await hc.estadoGastos()).por_aprobar[0].pide_nave, false);
});
