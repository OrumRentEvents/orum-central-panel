const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const tareas = require('../lib/tareas');
const { TIPOS } = require('../lib/incidencias');

// Supabase de mentira: tablas en memoria con lo justo que usa esta ruta
function base(datos) {
  let sig = 100;
  return { datos, from(tabla) {
    const filas = () => (datos[tabla] = datos[tabla] || []), filtros = [];
    let accion = 'leer', carga;
    const c = {
      select: () => c, order: () => c, limit: () => c,
      insert: v => { accion = 'insert'; carga = [].concat(v); return c; }, upsert: v => { accion = 'insert'; carga = [].concat(v); return c; },
      update: v => { accion = 'update'; carga = v; return c; }, delete: () => { accion = 'delete'; return c; },
      eq: (k, v) => { filtros.push(f => f[k] === v); return c; }, is: (k, v) => { filtros.push(f => (f[k] ?? null) === v); return c; }, in: (k, v) => { filtros.push(f => v.includes(f[k])); return c; },
      then: (ok, mal) => {
        const son = f => filtros.every(x => x(f));
        let data;
        if (accion === 'insert') { data = carga.map(v => ({ id: sig++, ...v })); filas().push(...data); }
        else { data = filas().filter(son); if (accion === 'update') data.forEach(f => Object.assign(f, carga)); if (accion === 'delete') datos[tabla] = filas().filter(f => !son(f)); }
        return Promise.resolve({ data: data.map(f => ({ ...f })), error: null }).then(ok, mal);
      }
    };
    return c;
  } };
}
async function pedir(datos, id, cuerpo, rol = 'Logistica') {
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.session = { usuario: { usuario: 'ana', nombre: 'Ana', rol } }; next(); });
  tareas.registrar(app, { supabase: base(datos), requiereLogin: (q, r, n) => n(), bcrypt: {} });
  const s = app.listen(0);
  try {
    const r = await fetch('http://127.0.0.1:' + s.address().port + '/api/tareas/' + id + '/incidencia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    return { estado: r.status, ...(await r.json()) };
  } finally { s.close(); }
}
const datos = (mas = {}) => ({
  usuarios: [{ usuario: 'ana', rol: 'Logistica' }, { usuario: 'leo', rol: 'Logistica' }, { usuario: 'mozo', rol: 'Trabajador' }],
  tareas: [{ id: 1, titulo: 'Dashcam', descripcion: 'Poner en la flota', estado: 'en_curso', prioridad: 'urgente', responsables: ['mozo'], areas: ['vehiculos'], archivada: false, incidencia_id: null, ...mas }],
  tareas_adjuntos: [{ id: 5, tarea_id: 1, ruta: '1/a.pdf', nombre: 'a.pdf', usuario: 'ana', bucket: null }], tareas_facturas: [{ tarea_id: 1, file_id: 'F1', usuario: 'ana' }]
});

test('incidencia desde una tarea: enlazada, con sus archivos y facturas', async () => {
  const d = datos(), r = await pedir(d, 1, { tipo: 'vehiculo' });
  assert.equal(r.estado, 200);
  const [i] = d.incidencias;
  assert.equal(d.tareas[0].incidencia_id, i.id);
  assert.equal(i.texto, 'Dashcam\n\nPoner en la flota');
  assert.deepEqual([i.tipo, i.prioridad, i.estado, i.responsables], ['vehiculo', 'urgente', 'en_curso', ['ana']]);
  assert.equal(d.incidencias_adjuntos[0].bucket, 'tareas-adjuntos');
  assert.equal(d.incidencias_facturas[0].file_id, 'F1');
});
test('de Mantenimiento: avisa a los encargados y no crea otra tarea', async () => {
  const d = datos(); await pedir(d, 1, { tipo: 'mantenimiento' });
  assert.deepEqual(d.incidencias[0].responsables, ['ana', 'leo']);
  assert.equal(d.tareas.length, 1);
});
test('no duplica, exige tipo, tarea sin hacer y permiso', async () => {
  let d = datos({ incidencia_id: 7 }), r = await pedir(d, 1, { tipo: 'vehiculo' });
  assert.ok(r.ya_existia); assert.equal(r.incidencia.id, 7); assert.equal((d.incidencias || []).length, 0);
  assert.equal((await pedir(datos(), 1, { tipo: 'nada' })).estado, 400);
  assert.equal((await pedir(datos({ estado: 'hecha' }), 1, { tipo: 'vehiculo' })).estado, 400);
  assert.equal((await pedir(datos(), 1, { tipo: 'vehiculo' }, 'Trabajador')).estado, 403);
});
test('cada área propone un tipo de incidencia que existe', () => {
  for (const a of Object.keys(tareas.AREAS)) assert.ok(TIPOS[tareas.TIPO_DE_AREA[a]], a);
});
