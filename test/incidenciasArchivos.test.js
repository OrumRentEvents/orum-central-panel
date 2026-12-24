const test = require('node:test');
const assert = require('node:assert/strict');
const ia = require('../lib/incidenciasArchivos');
const inc = require('../lib/incidencias');

// Supabase falso: guarda cada operación y devuelve lo que diga «datos» por tabla
function falso(datos) {
  const ops = [];
  const sb = {
    ops,
    from(tabla) {
      const op = { tabla, filtros: [] };
      const c = {
        select() { op.tipo = op.tipo || 'select'; return c; },
        insert(f) { op.tipo = 'insert'; op.filas = f; ops.push(op); return c; },
        upsert(f, o) { op.tipo = 'upsert'; op.filas = f; op.opciones = o; ops.push(op); return c; },
        delete() { op.tipo = 'delete'; ops.push(op); return c; },
        eq(k, v) { op.filtros.push([k, v]); return c; }, in(k, v) { op.filtros.push([k, v]); return c; },
        is(k, v) { op.filtros.push([k, v]); return c; }, order() { return c; },
        then(ok) { return Promise.resolve({ data: op.tipo === 'select' || !op.tipo ? (datos[tabla] || []) : [], error: null }).then(ok); }
      };
      return c;
    },
    storage: { from: b => ({ remove: r => { ops.push({ tabla: 'storage:' + b, tipo: 'remove', filas: r }); return Promise.resolve({}); } }) }
  };
  return sb;
}

test('tipologías: Mantenimiento y Sistema nuevas; fianza = Fianzas (24 dic 2026: sin facturas)', () => {
  assert.equal(inc.TIPOS.mantenimiento, 'Mantenimiento');
  assert.equal(inc.TIPOS.sistema, 'Sistema');
  assert.equal(inc.TIPOS.fianza, 'Fianzas');
});

test('facturas: Dirección, Contabilidad y Logística; Comercial no', () => {
  assert.ok(inc.puedeFacturas({ rol: 'Logistica' }));
  assert.ok(!inc.puedeFacturas({ rol: 'Comercial' }));
});

test('un archivo de la incidencia se apunta también en sus tareas (mismo archivo)', async () => {
  const sb = falso({ tareas: [{ id: 7 }, { id: 9 }] });
  await ia.crear(sb).adjuntoATareas(3, { ruta: 'inc-3/a.pdf', nombre: 'a.pdf', mime: 'application/pdf', tamano: 10, usuario: 'leo' });
  const ins = sb.ops.find(o => o.tabla === 'tareas_adjuntos' && o.tipo === 'insert');
  assert.deepEqual(ins.filas.map(f => [f.tarea_id, f.ruta, f.bucket]), [[7, 'inc-3/a.pdf', null], [9, 'inc-3/a.pdf', null]]);
});

test('una foto de la incidencia pasa a la tarea con su bucket', async () => {
  const sb = falso({ tareas: [{ id: 7 }] });
  await ia.crear(sb).adjuntoATareas(3, { ruta: '3/x.jpg', nombre: 'Foto', usuario: 'leo' }, ia.BUCKET_FOTOS);
  assert.equal(sb.ops.find(o => o.tabla === 'tareas_adjuntos').filas[0].bucket, 'incidencias-fotos');
});

test('un archivo subido en la tarea sale en su incidencia; sin incidencia, nada', async () => {
  const sb = falso({});
  const c = ia.crear(sb);
  await c.adjuntoAIncidencia({ id: 7, incidencia_id: null }, { ruta: '7/a.pdf', nombre: 'a.pdf', usuario: 'leo' });
  assert.equal(sb.ops.length, 0);
  await c.adjuntoAIncidencia({ id: 7, incidencia_id: 3 }, { ruta: '7/a.pdf', nombre: 'a.pdf', usuario: 'leo' });
  assert.deepEqual(sb.ops[0].filas, { ruta: '7/a.pdf', nombre: 'a.pdf', mime: null, tamano: null, usuario: 'leo', usuario_nombre: null, incidencia_id: 3, bucket: 'tareas-adjuntos' });
});

test('quitar un archivo lo quita de los dos sitios y del bucket', async () => {
  const sb = falso({});
  await ia.crear(sb).quitarAdjunto('inc-3/a.pdf');
  assert.deepEqual(sb.ops.map(o => o.tabla + ':' + o.tipo), ['incidencias_adjuntos:delete', 'tareas_adjuntos:delete', 'storage:tareas-adjuntos:remove']);
});

test('factura: se asocia a sus tareas sin duplicar y se quita de todas', async () => {
  const sb = falso({ tareas: [{ id: 7 }] });
  const c = ia.crear(sb);
  await c.facturaATareas(3, 'SUP_1', 'leo');
  const up = sb.ops.find(o => o.tipo === 'upsert');
  assert.equal(up.tabla, 'tareas_facturas');
  assert.equal(up.opciones.ignoreDuplicates, true);
  await c.quitarFactura(3, 'SUP_1');
  assert.deepEqual(sb.ops.filter(o => o.tipo === 'delete').map(o => o.tabla), ['incidencias_facturas', 'tareas_facturas']);
});

test('al crear la tarea se le pasan archivos, fotos y facturas de la incidencia', async () => {
  const sb = falso({
    incidencias_adjuntos: [{ ruta: 'inc-3/a.pdf', nombre: 'a.pdf', usuario: 'leo', bucket: 'tareas-adjuntos' }],
    incidencias_fotos: [{ id: 1, ruta: '3/f.jpg', usuario: 'leo' }],
    incidencias_facturas: [{ file_id: 'SUP_1', usuario: 'leo' }]
  });
  await ia.crear(sb).copiarATarea(3, 7);
  const adj = sb.ops.find(o => o.tabla === 'tareas_adjuntos');
  assert.deepEqual(adj.filas.map(f => [f.ruta, f.bucket]), [['inc-3/a.pdf', null], ['3/f.jpg', 'incidencias-fotos']]);
  assert.equal(sb.ops.find(o => o.tabla === 'tareas_facturas').filas[0].file_id, 'SUP_1');
});
