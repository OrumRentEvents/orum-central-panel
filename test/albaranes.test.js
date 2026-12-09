// Albaranes de proveedores (lib/albaranes.js) con un Supabase falso en memoria
const test = require('node:test');
const nodeAssert = require('node:assert');
const path = require('path').join(__dirname, '..', 'lib', 'albaranes.js');
const T = {
  albaranes_proveedores: [], proveedores_requiere_albaran: [],
  facturas_proveedores: [{ file_id: 'SUP_F1', proveedor: 'BIGMAT GUERRERO', nif: 'B111', fecha: '2026-11-30', total: 300, albaranes: ['A-0055', '57', 'X999'] }],
  facturas_proveedores_lineas: [{ id: 1, file_id: 'SUP_F1', proveedor: 'BIGMAT GUERRERO', fecha: '30/11/2026', importe_total: 300, numero_factura: 'F-12' }]
};
let uid = 0;
function q(tabla) {
  let filas = () => T[tabla];
  const f = []; let op = 'select', datos = null, uno = null, lim = null, conSelect = false;
  const b = {
    select() { conSelect = true; return b; }, insert(d) { op = 'insert'; datos = d; return b; }, upsert(d) { op = 'upsert'; datos = d; return b; }, update(d) { op = 'update'; datos = d; return b; }, delete() { op = 'delete'; return b; },
    eq(c, v) { f.push(r => r[c] === v); return b; }, is(c, v) { f.push(r => (r[c] ?? null) === v); return b; },
    not(c, o, v) { f.push(r => (r[c] ?? null) !== v); return b; }, in(c, l) { f.push(r => l.includes(r[c])); return b; },
    ilike(c, v) { f.push(r => String(r[c] || '').toLowerCase() === String(v).toLowerCase()); return b; },
    order() { return b; }, limit(n) { lim = n; return b; }, range() { return b; },
    maybeSingle() { uno = 'maybe'; return b; }, single() { uno = 'single'; return b; },
    then(ok, ko) { return Promise.resolve(run()).then(ok, ko); }
  };
  function run() {
    if (op === 'insert') { const r = { id: 'id' + (++uid), creado_en: '2026-12-03T10:00:00Z', factura_file_id: null, ...datos }; T[tabla].push(r); return { data: uno ? r : [r], error: null }; }
    if (op === 'upsert') { const i = T[tabla].findIndex(r => r.proveedor === datos.proveedor); if (i >= 0) T[tabla][i] = { ...T[tabla][i], ...datos }; else T[tabla].push({ ...datos }); return { data: null, error: null }; }
    let l = filas().filter(r => f.every(fn => fn(r)));
    if (op === 'update') { l.forEach(r => Object.assign(r, datos)); }
    if (op === 'delete') { T[tabla] = T[tabla].filter(r => !l.includes(r)); }
    if (lim) l = l.slice(0, lim);
    if (uno) return { data: l[0] ? { ...l[0] } : null, error: null };
    return { data: l.map(r => ({ ...r })), error: null };
  }
  return b;
}
const supabase = { from: q };
const rutas = {};
const app = { get: (p, ...h) => rutas['GET ' + p] = h.pop(), post: (p, ...h) => rutas['POST ' + p] = h.pop(), delete: (p, ...h) => rutas['DELETE ' + p] = h.pop() };
let lecturaSig;
const m = require(path)(app, {
  supabase, requiereLogin() {}, bloquearComercial() {}, soloLecturaLogistica() {},
  facturasArchivos: { guardar: async () => 'ruta', borrar: async () => {} },
  lecturaFacturas: { leerAlbaran: async () => lecturaSig },
  proveedorPorNif: async nif => nif === 'B111' ? 'BIGMAT GUERRERO' : null, proveedorPorNombre: async () => null
});
const llamar = (ruta, { params = {}, body = {}, query = {}, rol = 'Direccion' } = {}) => new Promise(ok => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, ...d }); } };
  rutas[ruta]({ params, body, query, session: { usuario: { nombre: 'Sergio', rol } } }, res);
});
const assert = (c, t) => nodeAssert.ok(c, t);
const lect = (o) => ({ es_factura: false, emisor_nombre: 'BIGMAT GUERRERO SL', nif: 'B111', numero: '55', fecha: '2026-11-10', concepto: 'Cemento', base: 82.64, total: 100, matricula: '', confianza: 'alta', dudas: '', ...o });

test('albaranes: subir, proponer, cruzar, soltar, editar y borrar', async () => {
  lecturaSig = lect(); let r = await m.subir({ base64: '', mime: 'application/pdf', nombreArchivo: 'a55.pdf', proveedorElegido: '', usuario: 'Leo' });
  assert(r.body.ok && r.body.proveedor === 'BIGMAT GUERRERO', 'sube albarán 55 y detecta el proveedor por NIF');
  lecturaSig = lect({ numero: '0057', fecha: '2026-11-20', total: 150 }); await m.subir({ base64: '', mime: 'application/pdf', nombreArchivo: 'a57.pdf', proveedorElegido: '', usuario: 'Leo' });
  lecturaSig = lect({ numero: '60', fecha: '2026-12-02', total: 40 }); await m.subir({ base64: '', mime: 'application/pdf', nombreArchivo: 'a60.pdf', proveedorElegido: '', usuario: 'Leo' });
  lecturaSig = lect({ numero: '055' }); r = await m.subir({ base64: '', mime: 'application/pdf', nombreArchivo: 'otra.pdf', proveedorElegido: '', usuario: 'Leo' });
  assert(r.body.duplicada, 'el mismo albarán otra vez sale como duplicado');
  lecturaSig = lect({ es_factura: true }); r = await m.subir({ base64: '', mime: 'application/pdf', nombreArchivo: 'f.pdf', proveedorElegido: '', usuario: 'Leo' });
  assert(r.status === 422, 'una factura subida como albarán se rechaza');
  lecturaSig = lect({ nif: 'B999', emisor_nombre: 'Ferretería Nueva', numero: '1' }); r = await m.subir({ base64: '', mime: 'image/jpeg', nombreArchivo: 'x.jpg', proveedorElegido: '', usuario: 'Leo' });
  assert(r.body.proveedor_nuevo && r.body.proveedor === 'FERRETERÍA NUEVA', 'proveedor nuevo en mayúsculas');

  let s = await llamar('GET /api/albaranes/factura/:fileId', { params: { fileId: 'SUP_F1' } });
  assert(s.sugeridos.length === 3, 'propone los 3 pendientes de Bigmat (no el de otro proveedor)');
  const pre = s.sugeridos.filter(a => a.preseleccionado).map(a => a.numero);
  assert(pre.join() === '55,0057', 'preselecciona los que cita la factura (A-0055 → 55, 57 → 0057): ' + pre);
  assert(s.citados_sin_subir.join() === 'X999', 'avisa del albarán citado que no se ha subido');
  assert(s.total_factura === 300, 'total de la factura 300');

  const r2 = await m.resumenParaSubida('SUP_F1');
  assert(r2 && r2.ids.length === 2 && r2.suma === 250 && r2.por_numero, 'resumen al subir la factura: 2 albaranes, 250 €');

  r = await llamar('POST /api/albaranes/cruzar', { body: { fileId: 'SUP_F1', ids: r2.ids } });
  assert(r.cruzados === 2, 'cruza 2 albaranes');
  s = await llamar('GET /api/albaranes/factura/:fileId', { params: { fileId: 'SUP_F1' } });
  assert(s.vinculados.length === 2 && s.sugeridos.length === 1, 'después: 2 cruzados y 1 pendiente');
  let l = await llamar('GET /api/albaranes', { query: { estado: 'pendiente' } });
  assert(l.albaranes.length === 2, 'quedan 2 pendientes en total (Bigmat 60 y Ferretería)');
  l = await llamar('GET /api/albaranes', {});
  assert(l.facturas.SUP_F1 && l.facturas.SUP_F1.numero === 'F-12', 'el listado trae el nº de la factura cruzada');

  const id55 = T.albaranes_proveedores.find(a => a.numero === '55').id;
  r = await llamar('DELETE /api/albaranes/:id', { params: { id: id55 } });
  assert(r.status === 409, 'no deja borrar un albarán cruzado');
  r = await llamar('DELETE /api/albaranes/:id', { params: { id: id55 }, rol: 'Logistica' });
  assert(r.status === 403, 'Logística no puede borrar');
  r = await llamar('POST /api/albaranes/:id/soltar', { params: { id: id55 } });
  assert(T.albaranes_proveedores.find(a => a.id === id55).factura_file_id === null, 'soltar lo deja pendiente');

  r = await llamar('POST /api/albaranes/:id/editar', { params: { id: id55 }, body: { campo: 'total', valor: '101,5' } });
  assert(r.albaran.total === 101.5, 'editar importe con coma');
  r = await llamar('POST /api/albaranes/:id/editar', { params: { id: id55 }, body: { campo: 'fecha', valor: '05/11/2026' } });
  assert(r.albaran.fecha === '2026-11-05', 'editar fecha dd/mm/aaaa');
  r = await llamar('POST /api/albaranes/:id/editar', { params: { id: id55 }, body: { campo: 'factura_file_id', valor: 'x' } });
  assert(r.status === 400, 'no deja editar campos no permitidos');
  r = await llamar('POST /api/albaranes/:id/editar', { params: { id: id55 }, body: { campo: 'confianza', valor: 'baja' } });
  assert(r.albaran.confianza === 'alta', 'marcar como revisado deja la confianza en alta (sea cual sea el valor enviado)');

  await m.soltarDeFactura('SUP_F1');
  assert(T.albaranes_proveedores.every(a => !a.factura_file_id), 'al borrar la factura sus albaranes vuelven a pendientes');
  r = await llamar('DELETE /api/albaranes/:id', { params: { id: id55 } });
  assert(r.ok && !T.albaranes_proveedores.some(a => a.id === id55), 'borra un albarán pendiente');

  // Factura que no cita números: preselecciona los de fecha anterior
  T.facturas_proveedores[0].albaranes = []; T.facturas_proveedores[0].fecha = '2026-11-30';
  s = await llamar('GET /api/albaranes/factura/:fileId', { params: { fileId: 'SUP_F1' } });
  assert(s.sugeridos.filter(a => a.preseleccionado).map(a => a.numero).join() === '0057', 'sin números citados: marca los anteriores a la factura (no el del 2 dic)');
});

test('albaranes: «requiere albarán» por proveedor', async () => {
  let r = await llamar('POST /api/albaranes/requiere', { body: { proveedor: ' bigmat guerrero ', requiere: true } });
  assert(r.ok && r.requieren.join() === 'BIGMAT GUERRERO', 'marca el proveedor (en mayúsculas)');
  r = await llamar('POST /api/albaranes/requiere', { body: { proveedor: 'BIGMAT GUERRERO', requiere: true } });
  assert(r.requieren.length === 1, 'marcarlo dos veces no lo duplica');
  const l = await llamar('GET /api/albaranes', {});
  assert(l.requieren.join() === 'BIGMAT GUERRERO', 'el listado trae los proveedores que requieren albarán');
  r = await llamar('POST /api/albaranes/requiere', { body: { proveedor: 'BIGMAT GUERRERO', requiere: false } });
  assert(r.requieren.length === 0, 'desmarcar lo quita');
  r = await llamar('POST /api/albaranes/requiere', { body: { proveedor: '' , requiere: true } });
  assert(r.status === 400, 'sin proveedor da error');
});
