const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/rotaciones');
const M = { entrada: '06:00', salida: '14:00' }, T = { entrada: '14:00', salida: '22:00' }, L = { libre: true };
const rot = { semanas: [[M, M, M, M, M, L, L], [T, T, T, T, T, L, L]] };
test('la rotación alterna las semanas desde el lunes de inicio', () => {
  const a = { desde: '2027-03-01', semana_inicio: 0 }; // lunes
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-01').entrada, '06:00');
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-08').entrada, '14:00');
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-15').entrada, '06:00');
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-13').libre, true);
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-02-28'), null);
});
test('empezar en la semana 2 y desde un miércoles', () => {
  const a = { desde: '2027-03-03', semana_inicio: 1 };
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-03').entrada, '14:00');
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-08').entrada, '06:00');
  assert.strictEqual(R.turnoDeRotacion(a, rot, '2027-03-08').semana, 1);
});
test('la asignación que vale es la última que ya empezó', () => {
  const as = [{ id: 1, desde: '2027-03-01' }, { id: 2, desde: '2027-04-05' }, { id: 3, desde: '2027-05-03', anulado_en: 'x' }];
  assert.strictEqual(R.asignacionEn(as, '2027-03-20').id, 1);
  assert.strictEqual(R.asignacionEn(as, '2027-06-01').id, 2);
  assert.strictEqual(R.asignacionEn(as, '2027-02-01'), null);
});
test('validar semanas', () => {
  assert.throws(() => R.validarSemanas([]));
  assert.throws(() => R.validarSemanas([[M]]));
  assert.throws(() => R.validarSemanas([[{ entrada: '25:00', salida: '14:00' }, null, null, null, null, null, null]]));
  const v = R.validarSemanas([[M, null, L, { entrada: '08:00', salida: '13:00', entrada2: '15:00', salida2: '18:00' }, null, null, null]]);
  assert.strictEqual(v[0][1], null); assert.strictEqual(v[0][2].libre, true); assert.strictEqual(v[0][3].salida2, '18:00');
});
