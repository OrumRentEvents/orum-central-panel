const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../lib/trabajador');
const A = require('../lib/ausencias');
const HOY = '2026-12-02';

test('solicitud: días naturales, medio descanso y motivo del permiso', () => {
  assert.deepEqual(T.validarSolicitud({ tipo: 'vacaciones', fecha_inicio: '2026-12-21', fecha_fin: '2026-12-24' }, HOY).solicitud,
    { tipo: 'vacaciones', fecha_inicio: '2026-12-21', fecha_fin: '2026-12-24', dias: 4, nota: null });
  const m = T.validarSolicitud({ tipo: 'descanso', medio: true, fecha_inicio: '2026-12-10', fecha_fin: '2026-12-15' }, HOY).solicitud;
  assert.equal(m.dias, 0.5); assert.equal(m.fecha_fin, '2026-12-10');
  assert.equal(T.validarSolicitud({ tipo: 'vacaciones', medio: true, fecha_inicio: '2026-12-10', fecha_fin: '2026-12-11' }, HOY).solicitud.dias, 2);
  assert.match(T.validarSolicitud({ tipo: 'permiso', fecha_inicio: '2026-12-10' }, HOY).error, /motivo/);
});

test('solicitud: fechas y tipos no válidos', () => {
  for (const b of [null, {}, { tipo: 'toString', fecha_inicio: '2026-12-10' }, { tipo: 'vacaciones', fecha_inicio: '2026-12-01' },
    { tipo: 'vacaciones', fecha_inicio: '2026-12-10', fecha_fin: '2026-12-09' }, { tipo: 'vacaciones', fecha_inicio: '2026-02-30' },
    { tipo: 'vacaciones', fecha_inicio: '2027-01-01', fecha_fin: '2027-06-01' }, { tipo: 'permiso', nota: 'x', fecha_inicio: '2026-10-01' }]) {
    assert.ok(T.validarSolicitud(b, HOY).error, JSON.stringify(b));
  }
  assert.ok(T.validarSolicitud({ tipo: 'permiso', nota: 'x', fecha_inicio: '2026-11-25' }, HOY).solicitud);
});

test('solapes: con solicitudes vivas y vacaciones de la Bolsa, no con lo cancelado', () => {
  const s = { fecha_inicio: '2026-12-10', fecha_fin: '2026-12-12' };
  const x = (estado, id) => [{ id, estado, fecha_inicio: '2026-12-12', fecha_fin: '2026-12-14' }];
  assert.ok(T.solapa(s, x('pendiente', 1), []));
  assert.equal(T.solapa(s, x('pendiente', 1), [], 1), null);
  for (const e of ['cancelada', 'rechazada', 'anulada']) assert.equal(T.solapa(s, x(e, 1), []), null);
  assert.ok(T.solapa(s, [], [{ fecha_inicio: '2026-12-01', fecha_fin: '2026-12-10' }]));
  assert.equal(T.solapa(s, [], [{ fecha_inicio: '2026-12-01', fecha_fin: '2026-12-10', anulado_en: 'x' }]), null);
});

test('una aprobada que se anula en la Bolsa deja de estar en vigor', () => {
  const an = { vacaciones: new Set([5]), movimientos: new Set() };
  assert.equal(T.estadoReal({ estado: 'aprobada', vacaciones_id: '5' }, an), 'anulada');
  assert.equal(T.estadoReal({ estado: 'aprobada', vacaciones_id: 6 }, an), 'aprobada');
  assert.equal(T.estadoReal({ estado: 'pendiente' }, an), 'pendiente');
});

test('permisos en las ausencias: sin motivo y sin pisar vacaciones', () => {
  const r = A.ausenciasPorDia({
    desde: '2026-12-01', hasta: '2026-12-31',
    vacaciones: [{ clave: 'a', nombre: 'A', fecha_inicio: '2026-12-10', fecha_fin: '2026-12-10' }],
    permisos: [{ clave: 'a', nombre: 'A', fecha_inicio: '2026-12-10', fecha_fin: '2026-12-11', nota: 'médico' }]
  });
  assert.equal(r['2026-12-10'][0].tipo, 'vacaciones');
  assert.deepEqual(r['2026-12-11'], [{ clave: 'a', nombre: 'A', tipo: 'permiso', medio: false, nota: null }]);
});
