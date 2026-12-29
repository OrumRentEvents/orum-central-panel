// Caja dentro de ORUM Central (lib/cajaCentral.js)
const test = require('node:test');
const assert = require('node:assert');
const { crear, permisos } = require('../lib/cajaCentral');

// Supabase en memoria: lo justo para lo que usa la Caja.
function falso(tablas) {
  let n = 0;
  const from = nombre => {
    const st = { f: [], nuevo: null, lim: null };
    const t = () => (tablas[nombre] = tablas[nombre] || []);
    const filas = () => t().filter(r => st.f.every(fn => fn(r)));
    const res = () => ({ data: st.nuevo || (st.lim ? filas().slice(0, st.lim) : filas()), error: null });
    const q = {
      select: () => q, order: () => q, range: () => q, gte: () => q, lt: () => q, gt: () => q,
      eq(c, v) { st.f.push(r => String(r[c] ?? false) === String(v)); return q; },
      in(c, v) { st.f.push(r => v.map(String).includes(String(r[c]))); return q; },
      delete() { st.borrar = true; return q; },
      update(c) { st.cambio = c; return q; },
      is(c, v) { st.f.push(r => (r[c] ?? null) === v); return q; },
      limit(x) { st.lim = x; return q; },
      insert(f) { st.nuevo = (Array.isArray(f) ? f : [f]).map(x => ({ id: ++n, ts: '2026-12-29T09:00:00Z', ...x })); t().push(...st.nuevo); return q; },
      single: () => Promise.resolve({ data: st.nuevo[0], error: null }),
      then: (ok, ko) => { if (st.borrar) { const fuera = new Set(filas()); tablas[nombre] = t().filter(x => !fuera.has(x)); return Promise.resolve({ data: null, error: null }).then(ok, ko); } if (st.cambio) filas().forEach(r => Object.assign(r, st.cambio)); return Promise.resolve(res()).then(ok, ko); }
    };
    return q;
  };
  return { from, tablas };
}
function montar({ facturas = [], custom = {}, proyecto = {}, costes = [] } = {}) {
  const db = falso({ proyectos: [{ id: 3285, numero: 2915, nombre: 'Recoge', cliente: 'Cliente', valor: 455.4, es_abrebotellas: false, ...proyecto }] });
  const hecho = { pagos: [], fianzas: [] };
  const rentman = {
    leer: async r => r.startsWith('/projects/') ? { custom } : r.startsWith('/costs') ? costes : facturas,
    pagar: async (id, c) => { hecho.pagos.push({ id, ...c }); return { id: 9000 + hecho.pagos.length }; },
    fianza: async (id, c) => { hecho.fianzas.push({ id, ...c }); }
  };
  return { db, hecho, caja: crear({ supabase: db, rentman, ahora: () => new Date('2026-12-29T09:15:00Z') }) };
}
const leo = { usuario: 'leo', nombre: 'Leo', rol: 'Logistica' };
const sergio = { usuario: 'sergio', nombre: 'Sergio', rol: 'Direccion' };
const factura = [{ id: 2444, number: '262353', outstanding_balance: 551.034 }];
const conFianza = { custom_3: 100, custom_5: '0' };

test('cada uno ve solo sus formas de pago', () => {
  assert.deepEqual(permisos(leo).metodos, ['efectivo-monda', 'tpv-monda']);
  assert.deepEqual(permisos({ usuario: 'danilo', rol: 'Comercial' }).metodos, ['efectivo-marbella', 'tpv-marbella']);
  assert.equal(permisos(sergio).metodos.length, 5);
  assert.deepEqual(permisos({ usuario: 'otro', rol: 'Direccion' }).metodos, []);
  assert.deepEqual(permisos({ ...sergio, solo_lectura: true }).metodos, []);
});

test('cobro con factura: paga en Rentman el pendiente exacto, apunta en Caja y marca la fianza', async () => {
  const { db, hecho, caja } = montar({ facturas: factura, custom: conFianza });
  await caja.cobrar(sergio, { numero: 2915, metodo: 'transferencia', importe: 551.03, fianza: true });
  assert.equal(hecho.pagos[0].amount, 551.034);
  assert.deepEqual(hecho.fianzas[0], { id: 3285, custom_3: 100, custom_4: '0', custom_5: '1' });
  assert.equal(db.tablas.caja_registros[0].metodo_pago, 'transferencia');
  assert.equal((db.tablas.caja_retiradas || []).length, 0);
});

test('no deja cobrar más de lo pendiente ni con una forma ajena', async () => {
  const { hecho, caja } = montar({ facturas: factura });
  await assert.rejects(caja.cobrar(sergio, { numero: 2915, metodo: 'tpv-monda', importe: 600, operacion: '1' }), /pendientes/);
  await assert.rejects(caja.cobrar(leo, { numero: 2915, metodo: 'transferencia', importe: 10 }), /forma de pago/);
  assert.equal(hecho.pagos.length, 0);
});

test('sin factura en efectivo: entra en la caja junto con la fianza y queda pendiente', async () => {
  const { db, hecho, caja } = montar({ custom: conFianza });
  await caja.cobrar(leo, { numero: 2915, metodo: 'efectivo-monda', importe: 551.03, fianza: true });
  assert.equal(hecho.pagos.length, 0);
  const e = await caja.estado(leo);
  assert.equal(e.saldo, 651.03);
  assert.equal(e.sin_factura.length, 1);
  assert.equal(db.tablas.caja_retiradas.length, 2);
  await assert.rejects(caja.cobrar(leo, { numero: 2915, metodo: 'efectivo-monda', importe: 551.03 }), /ya tiene un cobro/);
});

test('no confirmado: importe sin IVA y solo efectivo', async () => {
  const { db, caja } = montar({ proyecto: { es_abrebotellas: true } });
  assert.equal((await caja.proyecto(leo, 2915)).importe, 455.4);
  await assert.rejects(caja.cobrar(leo, { numero: 2915, metodo: 'tpv-monda', importe: 455.4, operacion: '1' }), /efectivo/);
  await caja.cobrar(leo, { numero: 2915, metodo: 'efectivo-monda', importe: 455.4 });
  assert.equal(db.tablas.caja_nc_formulario[0].metodo, 'Efectivo Monda');
});

test('saldo: parte del último cierre, suma entradas y resta salidas', async () => {
  const { db, caja } = montar();
  db.tablas.caja_cierres = [{ caja: 'monda', hasta: '2026-12-28', saldo_final: 1000 }];
  await caja.movimiento(leo, { tipo: 'entrada', caja: 'monda', importe: 50, motivo: 'Cambio' });
  await caja.movimiento(leo, { tipo: 'salida', caja: 'monda', importe: 40, motivo: 'Gasoil' });
  assert.equal((await caja.estado(leo)).saldo, 1010);
  await assert.rejects(caja.movimiento(leo, { tipo: 'salida', caja: 'monda', importe: 5, motivo: ' ' }), /motivo/);
  await assert.rejects(caja.movimiento(leo, { tipo: 'salida', caja: 'marbella', importe: 5, motivo: 'x' }), /permiso/);
});

test('entrega para compra: sale, se vincula la factura y la vuelta entra una sola vez', async () => {
  const { db, caja } = montar();
  db.tablas.facturas_proveedores_lineas = [{ file_id: 'F1', proveedor: 'FERRETERIA', numero_factura: '1043', importe_total: 62.4, forma_pago: 'Efectivo' }];
  await caja.abrirEntrega(leo, { caja: 'monda', persona: 'Cristian', motivo: 'Tornillos', importe: 100 });
  const id = db.tablas.caja_entregas[0].id;
  await caja.vincular(leo, { entrega: id, fileId: 'F1' });
  await assert.rejects(caja.vincular(leo, { entrega: id, fileId: 'F1' }), /ya está/);
  assert.equal((await caja.entregas(leo)).abiertas[0].debe_devolver, 37.6);
  await caja.cerrarEntrega(leo, { entrega: id, devuelto: 37.6 });
  assert.equal((await caja.estado(leo)).saldo, -62.4);
  await assert.rejects(caja.cerrarEntrega(leo, { entrega: id, devuelto: 1 }), /cerrada/);
});

test('al salir la factura se apunta el pago una vez y la caja no cambia', async () => {
  const facturas = [];
  const { db, hecho, caja } = montar({ facturas });
  await caja.cobrar(leo, { numero: 2915, metodo: 'efectivo-monda', importe: 551.03 });
  facturas.push({ id: 2444, number: '262353', outstanding_balance: 551.034 });
  assert.equal(await caja.facturarPendientes(), 1);
  assert.equal(await caja.facturarPendientes(), 0);
  assert.equal(hecho.pagos.length, 1);
  assert.equal(hecho.pagos[0].amount, 551.034);
  assert.equal((await caja.estado(leo)).saldo, 551.03);
  assert.equal(db.tablas.caja_retiradas.length, 0);
});

test('fianza: pedir, autorizar y devolver escribe en Rentman y resta el efectivo', async () => {
  const { db, hecho, caja } = montar({ custom: { custom_3: 100, custom_5: '1' } });
  await assert.rejects(caja.pedirFianza(leo, { numero: 2915, importe: 80, metodo: 'efectivo-monda' }), /motivo/);
  await caja.pedirFianza(leo, { numero: 2915, importe: 80, metodo: 'efectivo-monda', notas: 'Copas rotas' });
  const s = db.tablas.fianza_solicitudes[0]; s.estado = 'PENDIENTE';
  assert.equal(s.requiere_autorizacion, false);
  await caja.devolverFianza(leo, { id: s.id });
  assert.deepEqual(hecho.fianzas[0], { id: 3285, custom_5: '2', custom_6: 80 });
  assert.equal((await caja.estado(leo)).saldo, -80);
});

test('la fianza se puede corregir al cobrarla', async () => {
  const { hecho, caja } = montar({ custom: conFianza });
  await caja.cobrar(leo, { numero: 2915, metodo: 'efectivo-monda', importe: 10, fianza: true, fianza_importe: 150 });
  assert.equal(hecho.fianzas[0].custom_3, 150);
  assert.equal((await caja.estado(leo)).saldo, 160);
});

test('fianza: la devolución sugerida descuenta los costes adicionales con IVA; transferencia sí se autoriza', async () => {
  const { db, caja } = montar({ custom: { custom_3: 100, custom_5: '1' }, costes: [{ name: 'Copa rota', quantity: 2, sale_price: 5 }] });
  const c = await caja.calculoFianza(leo, 2915);
  assert.deepEqual([c.base, c.con_iva, c.a_devolver], [10, 12.1, 87.9]);
  await caja.pedirFianza(sergio, { numero: 2915, importe: 87.9, metodo: 'transferencia', notas: 'Copas' });
  assert.equal(db.tablas.fianza_solicitudes[0].requiere_autorizacion, true);
});

test('TPV: sin número de operación no se cobra ni se devuelve', async () => {
  const { hecho, db, caja } = montar({ custom: conFianza });
  await assert.rejects(caja.cobrar(leo, { numero: 2915, metodo: 'tpv-monda', importe: 10, fianza: true }), /operación/);
  assert.equal(hecho.fianzas.length, 0);
  await caja.cobrar(leo, { numero: 2915, metodo: 'tpv-monda', importe: 10, fianza: true, operacion: '1234' });
  assert.equal(hecho.fianzas[0].custom_10, '1234');
  const otro = montar({ custom: { custom_3: 100, custom_5: '1' } });
  await otro.caja.pedirFianza(leo, { numero: 2915, importe: 100, metodo: 'tpv-monda' });
  const id = otro.db.tablas.fianza_solicitudes[0].id;
  otro.db.tablas.fianza_solicitudes[0].estado = 'PENDIENTE';
  await assert.rejects(otro.caja.devolverFianza(leo, { id }), /operación/);
});

test('TPV: cobro, fianza y devolución quedan en caja con su número de operación', async () => {
  const { db, caja } = montar({ custom: conFianza });
  await caja.cobrar(leo, { numero: 2915, metodo: 'tpv-monda', importe: 10, fianza: true, operacion: '111' });
  assert.deepEqual(db.tablas.caja_tpv.map(t => [t.concepto, t.num_operacion]), [['cobro', '111'], ['fianza', '111']]);
});

test('TPV: factura y fianza pasadas juntas salen en una sola línea con el total', async () => {
  const { caja } = montar({ custom: conFianza });
  await caja.cobrar(leo, { numero: 2915, metodo: 'tpv-monda', importe: 10, fianza: true, operacion: '999' });
  const { tpv } = await caja.estado(leo);
  assert.equal(tpv.length, 1);
  assert.deepEqual([tpv[0].cobro, tpv[0].fianza, tpv[0].total], [10, 100, 110]);
});

test('transferencia: factura y fianza separadas, solo las ven Sergio y María', async () => {
  const { caja } = montar({ custom: conFianza });
  await caja.cobrar(sergio, { numero: 2915, metodo: 'transferencia', importe: 10, fianza: true });
  const transferencias = (await caja.transferencias(sergio)).lista;
  assert.deepEqual([transferencias[0].cobro, transferencias[0].fianza, transferencias[0].total], [10, 100, 110]);
  await assert.rejects(caja.transferencias(leo), /permiso/);
});

test('cierre por sobres: devoluciones en negativo, sin factura aparte, retirada y diferencia', async () => {
  const { db, caja } = montar();
  const reg = (pago, factura, importe) => ({ pago_id: pago, split_idx: 1, factura_id: String(factura), importe, numero: String(factura), metodo_pago: 'efectivo-monda', es_abrebotellas: false, fecha_pago_raw: '28/12/2026 10:00' });
  db.tablas.caja_registros = [reg(1, 10, 351.03), reg(2, 11, -20)];
  db.tablas.facturas = [{ factura_id: 10, proyecto_id: 3285, numero: 262000, importe_con_iva: 351.03 }, { factura_id: 11, proyecto_id: 9, numero: 262001, importe_con_iva: -20 }];
  db.tablas.caja_cobros_sin_factura = [{ id: 7, proyecto_id: 3285, numero_proyecto: '2915', importe: 50, caja: 'monda', metodo: 'efectivo-monda', ts: '2026-12-28T10:00:00Z', facturado_en: null }];
  const d = await caja.sobres(leo, { caja: 'monda', desde: '2026-12-01' });
  assert.equal(d.filas.length, 3);
  const claves = d.filas.filter(f => !f.sin_factura).flatMap(f => f.pagos);
  const datos = { caja: 'monda', desde: '2026-12-01', claves, entrega: 'Leo' };
  await assert.rejects(caja.cerrarSobres(leo, { ...datos, contados: {} }), /Faltan por contar/);
  const { documento } = await caja.cerrarSobres(leo, { ...datos, contados: { P3285: 350 } });
  assert.deepEqual([documento.total, documento.contado, documento.diferencia], [331.03, 330, -1.03]);
  assert.deepEqual(db.tablas.caja_retiradas.map(r => r.importe), [331.03, 1.03]);
  const despues = await caja.sobres(leo, { caja: 'monda', desde: '2026-12-01' });
  assert.deepEqual(despues.filas.map(f => f.sin_factura), [true]);
  await assert.rejects(caja.sobres(leo, { caja: 'marbella' }), /permiso/);
});

test('transferencias: junta el histórico de la Caja antigua sin repetir lo de Central', async () => {
  const { db, caja } = montar({});
  db.tablas.facturas = [{ factura_id: 1, proyecto_id: 3285 }, { factura_id: 2, proyecto_id: 3285 }];
  const reg = (factura_id, metodo_pago, importe, fecha) => ({ factura_id, pago_id: factura_id * 10 + importe, metodo_pago, importe, numero: '26' + factura_id, cliente: 'Cliente', fecha_pago_raw: fecha });
  db.tablas.caja_registros = [reg(1, 'transferencia', 50, '03/06/2026 10:00'), reg(2, 'fianza-transferencia', 20, '04/06/2026 10:00'), reg(1, 'transferencia', 70, '29/12/2026 10:00')];
  db.tablas.caja_tpv = [{ ts: '2026-12-29T09:00:00Z', caja: null, concepto: 'cobro', numero_proyecto: '2915', importe: 70, num_operacion: '' }];
  const { tpv } = await caja.estado(sergio, 'monda');
  const transferencias = (await caja.transferencias(sergio)).lista;
  assert.deepEqual(transferencias.map(t => [t.dia, t.numero, t.total, t.aplicada]), [['2026-12-29', '2915', 70, 0], ['2026-06-04', '2915', 0, 20], ['2026-06-03', '2915', 50, 0]]);
  assert.equal(tpv.length, 0);
  await assert.rejects(caja.transferencias(leo), /permiso/);
});

test('sin entregar: fuera lo que Ana ya marcó; el histórico es de María y Sergio', async () => {
  const { db, caja } = montar({});
  const reg = (pago_id, metodo_pago, importe) => ({ pago_id, split_idx: 1, factura_id: pago_id, metodo_pago, importe, numero: '26' + pago_id, cliente: 'C', fecha_pago_raw: '29/12/2026 09:00', es_abrebotellas: false });
  db.tablas.caja_registros = [reg(1, 'efectivo-monda', 50), reg(2, 'efectivo-monda', 30), reg(3, 'fianza-efectivo-monda', 20)];
  db.tablas.caja_efectivo_recibido = [{ clave: '2' }];
  const antes = await caja.estado(leo, 'monda');
  assert.equal(antes.sin_entregar.reduce((t, f) => t + f.cobrado, 0), 70);
  await assert.rejects(caja.historico(leo), /permiso/);
  const filas = (await caja.sobres(leo, { caja: 'monda' })).filas;
  await caja.cerrarSobres(leo, { caja: 'monda', contados: Object.fromEntries(filas.map(f => [f.clave, f.cobrado])), claves: filas.flatMap(f => f.pagos) });
  assert.equal((await caja.estado(leo, 'monda')).sin_entregar.length, 0);
  const [e] = (await caja.historico(sergio)).entregas;
  assert.equal(e.recibido, null);
  await assert.rejects(caja.recibirEntrega(sergio, { id: e.id }), /Contabilidad/);
  await assert.rejects(caja.verificarEntrega({ usuario: 'maria', rol: 'Direccion' }, { id: e.id }), /Sergio/);
  await caja.verificarEntrega(sergio, { id: e.id });
  assert.equal((await caja.historico(sergio)).entregas[0].verificado.por, 'Sergio');
  const ana = { usuario: 'ana', nombre: 'Ana', rol: 'Contabilidad' };
  await caja.recibirEntrega(ana, { id: e.id, linea: 0 });
  const [a_medias] = (await caja.historico(ana)).entregas;
  assert.deepEqual(a_medias.lineas.map(l => !!l.recibido), [true, false]);
  await assert.rejects(caja.confirmarEntrega(ana, { id: e.id }), /Falta el OK/);
  await caja.recibirEntrega(ana, { id: e.id, linea: 1 });
  assert.equal((await caja.historico({ usuario: 'maria', rol: 'Direccion' })).entregas.length, 0);
  await caja.confirmarEntrega(ana, { id: e.id });
  const final = (await caja.historico(sergio)).entregas[0];
  assert.equal(final.confirmado.por, 'Ana');
  assert.equal(final.lineas[0].recibido.hora, '10:15');
  assert.equal((await caja.historico({ usuario: 'anagonzalez', rol: 'Contabilidad' })).entregas.length, 0);
});

test('PNC: caja aparte con su saldo, su cierre y el OK de Contabilidad', async () => {
  const { db, caja } = montar({});
  const nc = (id_unico, importe, metodo) => ({ id_unico, fecha: '2026-12-28', numero_proyecto: 2915, cliente: 'C', importe, metodo, eliminado_en: null });
  db.tablas.caja_nc_formulario = [nc('a-1', 100, 'Efectivo Monda'), nc('b-2', 40, 'Efectivo Monda'), nc('c-3', 9, 'Efectivo Marbella')];
  await caja.movimiento(leo, { tipo: 'salida', caja: 'monda', importe: 10, motivo: 'Gasoil', pnc: true });
  const antes = await caja.estado(leo, 'monda', true);
  assert.equal(antes.saldo, 130);
  assert.equal((await caja.estado(leo, 'monda')).saldo, 0);
  assert.deepEqual(antes.sin_entregar.map(f => [f.numero, f.cobrado, f.valor]), [['2915', 140, 455.4]]);
  const { filas } = await caja.sobres(leo, { caja: 'monda', pnc: true });
  await caja.cerrarSobres(leo, { caja: 'monda', pnc: true, contados: { N2915: 140 }, claves: filas.flatMap(f => f.pagos) });
  const despues = await caja.estado(leo, 'monda', true);
  assert.equal(despues.saldo, -10);
  assert.equal(despues.sin_entregar.length, 0);
  const ana = { usuario: 'ana', nombre: 'Ana', rol: 'Contabilidad' };
  const [e] = (await caja.historico(ana)).entregas;
  await caja.recibirEntrega(ana, { id: e.id, linea: 0 });
  assert.equal(db.tablas.caja_nc_confirmaciones.length, 2);
  await caja.confirmarEntrega(ana, { id: e.id });
  assert.equal((await caja.historico(sergio)).entregas[0].confirmado.por, 'Ana');
});

test('correcciones: anular solo Sergio, con motivo y registro', async () => {
  const { db, caja } = montar({});
  await caja.movimiento(leo, { tipo: 'salida', caja: 'monda', importe: 10, motivo: 'Gasoil' });
  await assert.rejects(caja.correcciones(leo), /Solo Sergio/);
  const [f] = (await caja.correcciones(sergio)).filas;
  await assert.rejects(caja.corregir({ usuario: 'rafa', rol: 'Logistica' }, { tipo: 'apunte', id: f.id, motivo: 'x' }), /Solo Sergio/);
  await assert.rejects(caja.corregir(sergio, { tipo: 'apunte', id: f.id }), /motivo/);
  await assert.rejects(caja.corregir(leo, { tipo: 'apunte', id: f.id, motivo: 'x' }), /Solo Sergio/);
  await caja.corregir(sergio, { tipo: 'apunte', id: f.id, motivo: 'duplicado' });
  assert.equal((await caja.estado(leo, 'monda')).saldo, 0);
  const { registro } = await caja.correcciones(sergio);
  assert.equal(registro[0].motivo, 'duplicado');
});

test('correcciones: cambiar la forma de pago de un cobro', async () => {
  const { db, caja } = montar({ facturas: factura });
  await caja.cobrar(sergio, { numero: 2915, metodo: 'transferencia', importe: 10 });
  const pago = db.tablas.caja_registros[0].pago_id;
  await assert.rejects(caja.corregir(sergio, { tipo: 'forma', id: pago, metodo: 'tpv-monda', motivo: 'era tarjeta' }), /operación/);
  await caja.corregir(sergio, { tipo: 'forma', id: pago, metodo: 'efectivo-monda', motivo: 'era efectivo' });
  assert.equal(db.tablas.caja_registros[0].metodo_pago, 'efectivo-monda');
});

test('fianza retenida: queda pendiente y la factura se paga con ella sin sumar dos veces', async () => {
  const { db, hecho, caja } = montar({ facturas: factura, custom: { custom_3: 100, custom_5: '1' }, proyecto: { importe_fianza: 100, forma_pago_fianza_id: '4' } });
  db.tablas.fianza_solicitudes = [{ id: 'S1', estado: 'DEVUELTA', proyecto_id: 3285, numero_proyecto: '2915', cliente: 'Cliente', importe: 87.9, fecha_devolucion: '2026-12-29T09:00:00Z' }];
  db.tablas.facturas = [{ factura_id: 2444, proyecto_id: 3285 }];
  db.tablas.caja_retiradas = [{ id: 1, caja: 'monda', es_nc: false, tipo: 'fianza', importe: -100, descripcion: 'Fianza proyecto 2915 · Cliente', cerrada_en: null, ts: '2026-12-20T10:00:00Z' }];
  assert.equal((await caja.fianzas(leo)).retenidas[0].importe, 12.1);
  await caja.pagarConFianza(leo, { numero: 2915 });
  assert.equal(hecho.pagos[0].amount, 12.1);
  assert.equal(db.tablas.caja_registros[0].metodo_pago, 'fianza-efectivo-monda');
  assert.equal(db.tablas.caja_retiradas.length, 1);
  assert.equal((await caja.fianzas(leo)).retenidas.length, 0);
});

test('fianzas: por devolver solo cuando el proyecto está realizado', async () => {
  const una = async estado => (await montar({ proyecto: { importe_fianza: 100, estado_fianza_id: '1', estado } }).caja.listaFianzas(sergio)).lista[0].estado;
  assert.equal(await una('Ejecución realizada'), '1');
  assert.equal(await una('Returned'), '1');
  assert.equal(await una('En curso'), 'curso');
});

test('archivo: movimientos del mes para María y Sergio, con entradas en positivo', async () => {
  const { db, caja } = montar();
  db.tablas.caja_retiradas = [{ id: 1, caja: 'monda', es_nc: false, importe: -50, descripcion: 'Cambio', usuario: 'Leo', ts: '2026-12-10T10:00:00Z' }, { id: 2, caja: 'monda', importe: 20, descripcion: 'Hielo', ts: '2026-11-10T10:00:00Z' }];
  db.tablas.caja_registros = [{ pago_id: 1, metodo_pago: 'efectivo-marbella', importe: 100, numero: '26001', fecha_pago_raw: '05/12/2026 10:00', es_abrebotellas: false }];
  const r = await caja.archivo(sergio, { tipo: 'movimientos', mes: '2026-12' });
  assert.deepEqual(r.filas.map(f => [f.tipo, f.caja, f.importe]), [['Entrada', 'monda', 50], ['Cobro', 'marbella', 100]]);
  await assert.rejects(caja.archivo(leo, { tipo: 'cierres' }), /María y Sergio/);
});
