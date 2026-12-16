const test = require('node:test');
const assert = require('node:assert');
const F = require('../lib/fichaje');

const iso = (f, h) => F.deMadrid(f, h);
const ev = (id, tipo, f, h) => ({ id, tipo, momento: iso(f, h) });

test('hora de Madrid en invierno y en verano', () => {
  assert.strictEqual(iso('2026-12-03', '08:00'), '2026-12-03T07:00:00.000Z');
  assert.strictEqual(iso('2026-07-01', '08:00'), '2026-07-01T06:00:00.000Z');
  assert.deepStrictEqual(F.madrid('2026-12-03T23:30:00Z'), { fecha: '2026-12-04', hora: '00:30' });
  assert.strictEqual(iso('2026-03-29', '02:30'), null); // no existe (cambio de hora)
  assert.strictEqual(iso('2026-12-03', '25:00'), null);
});

test('jornada con pausa: la pausa no cuenta', () => {
  const evs = [ev(1, 'entrada', '2026-12-01', '08:00'), ev(2, 'pausa', '2026-12-01', '13:00'), ev(3, 'vuelta', '2026-12-01', '14:00'), ev(4, 'salida', '2026-12-01', '17:00')];
  const { jornadas, errores } = F.jornadas(evs, iso('2026-12-02', '10:00'));
  assert.strictEqual(errores.length, 0);
  assert.strictEqual(jornadas.length, 1);
  assert.strictEqual(jornadas[0].trabajado, 8 * 60);
  assert.strictEqual(jornadas[0].pausa, 60);
  assert.deepStrictEqual(jornadas[0].ids, [1, 2, 3, 4]);
});

test('estado y acciones permitidas', () => {
  const ahora = iso('2026-12-01', '10:00');
  assert.deepStrictEqual(F.estadoActual([], ahora).acciones, ['entrada']);
  const dentro = [ev(1, 'entrada', '2026-12-01', '08:00')];
  assert.strictEqual(F.estadoActual(dentro, ahora).estado, 'dentro');
  assert.deepStrictEqual(F.estadoActual(dentro, ahora).acciones, ['pausa', 'salida']);
  const pausa = dentro.concat(ev(2, 'pausa', '2026-12-01', '09:30'));
  assert.strictEqual(F.estadoActual(pausa, ahora).estado, 'pausa');
  assert.strictEqual(F.estadoActual(pausa, ahora).jornada.trabajado, 90);
});

test('turno de noche: la jornada es del día de la entrada', () => {
  const evs = [ev(1, 'entrada', '2026-12-01', '22:00'), ev(2, 'salida', '2026-12-02', '06:00')];
  const j = F.jornadas(evs, iso('2026-12-02', '12:00')).jornadas[0];
  assert.strictEqual(j.fecha, '2026-12-01');
  assert.strictEqual(j.trabajado, 8 * 60);
});

test('una entrada olvidada de hace más de 16 h deja fichar la entrada', () => {
  const evs = [ev(1, 'entrada', '2026-12-01', '08:00')];
  const e = F.estadoActual(evs, iso('2026-12-02', '07:55'));
  assert.strictEqual(e.estado, 'fuera');
  const js = F.controles(F.jornadas(evs.concat(ev(2, 'entrada', '2026-12-02', '07:55')), iso('2026-12-02', '08:00')).jornadas);
  assert.deepStrictEqual(js[0].avisos, ['sin_salida']);
  assert.strictEqual(js[0].trabajado, null);
  assert.strictEqual(js[1].abierta, true);
});

test('fichajes que no encajan salen como error', () => {
  const evs = [ev(1, 'pausa', '2026-12-01', '08:00'), ev(2, 'entrada', '2026-12-01', '08:05'), ev(3, 'vuelta', '2026-12-01', '09:00')];
  const { errores } = F.jornadas(evs, iso('2026-12-01', '10:00'));
  assert.deepStrictEqual(errores.map(e => e.id), [1, 3]);
});

test('avisos: más de 9 h, sin pausa y descanso corto', () => {
  const evs = [
    ev(1, 'entrada', '2026-12-01', '07:00'), ev(2, 'salida', '2026-12-01', '17:00'),
    ev(3, 'entrada', '2026-12-02', '04:00'), ev(4, 'salida', '2026-12-02', '08:00')
  ];
  const js = F.controles(F.jornadas(evs, iso('2026-12-03', '10:00')).jornadas);
  assert.deepStrictEqual(js[0].avisos, ['mas_de_9h', 'sin_pausa']);
  assert.deepStrictEqual(js[1].avisos, ['descanso_corto']);
});

test('minutos del turno y horas de más', () => {
  assert.strictEqual(F.minutosTurno(null), null);
  assert.strictEqual(F.minutosTurno({ libre: true }), 0);
  assert.strictEqual(F.minutosTurno({ entrada: '08:00', salida: '14:00', entrada2: '15:00', salida2: '17:00' }), 480);
  assert.strictEqual(F.minutosTurno({ entrada: '22:00', salida: '06:00' }), 480);
  const js = F.jornadas([ev(1, 'entrada', '2026-12-01', '08:00'), ev(2, 'salida', '2026-12-01', '17:30')], iso('2026-12-02', '10:00')).jornadas;
  assert.deepStrictEqual(F.deMasDelDia(js, { entrada: '08:00', salida: '16:00' }), { trabajado: 570, turno: 480, minutos: 90 });
  assert.deepStrictEqual(F.deMasDelDia(js, null), { motivo: 'sin_turno' });
  assert.deepStrictEqual(F.deMasDelDia([], null), { motivo: 'sin_fichajes' });
});

test('validar una corrección', () => {
  const ahora = iso('2026-12-03', '10:00');
  const ok = F.validarCorreccion({ fecha: '2026-12-02', anadir: [{ tipo: 'salida', hora: '17:00' }], quitar: [5], motivo: 'Se me olvidó' }, [5, 6], ahora);
  assert.deepStrictEqual(ok.correccion, { fecha: '2026-12-02', anadir: [{ tipo: 'salida', momento: iso('2026-12-02', '17:00') }], quitar: [5], motivo: 'Se me olvidó' });
  assert.ok(F.validarCorreccion({ fecha: '2026-12-02', anadir: [{ tipo: 'salida', hora: '17:00' }], motivo: '' }, [], ahora).error);
  assert.ok(F.validarCorreccion({ fecha: '2026-12-04', anadir: [{ tipo: 'salida', hora: '17:00' }], motivo: 'abc' }, [], ahora).error);
  assert.ok(F.validarCorreccion({ fecha: '2026-12-03', anadir: [{ tipo: 'salida', hora: '11:00' }], motivo: 'abc' }, [], ahora).error); // futuro
  assert.ok(F.validarCorreccion({ fecha: '2026-12-02', quitar: [9], motivo: 'abc' }, [5], ahora).error);
  assert.ok(F.validarCorreccion({ fecha: '2026-12-02', motivo: 'abc' }, [5], ahora).error);
  assert.ok(F.validarCorreccion({ fecha: '2026-12-01', anadir: [{ tipo: 'salida', fecha: '2026-12-03', hora: '06:00' }], motivo: 'abc' }, [], ahora).error);
  assert.ok(F.validarCorreccion({ fecha: '2026-12-01', anadir: [{ tipo: 'salida', fecha: '2026-12-02', hora: '06:00' }], motivo: 'abc' }, [], ahora).correccion);
});

test('simular una corrección detecta lo que no cuadra', () => {
  const ahora = iso('2026-12-03', '10:00');
  const evs = [ev(1, 'entrada', '2026-12-02', '08:00'), ev(2, 'salida', '2026-12-02', '17:00')];
  const bien = F.simular(evs, { anadir: [{ tipo: 'pausa', momento: iso('2026-12-02', '13:00') }, { tipo: 'vuelta', momento: iso('2026-12-02', '14:00') }], quitar: [] }, ahora);
  assert.strictEqual(bien.errores.length, 0);
  const mal = F.simular(evs, { anadir: [{ tipo: 'vuelta', momento: iso('2026-12-02', '14:00') }], quitar: [] }, ahora);
  assert.strictEqual(mal.errores.length, 1);
  const sinEntrada = F.simular(evs, { anadir: [], quitar: [1] }, ahora);
  assert.strictEqual(sinEntrada.errores.length, 1);
});

test('quién ve a quién', () => {
  assert.strictEqual(F.alcance('ana'), null);
  assert.ok(F.veA(F.alcance('Sergio'), { area: 'Office' }));
  assert.ok(F.veA(F.alcance('leo'), { area: 'Logística' }));
  assert.ok(!F.veA(F.alcance('leo'), { area: 'Office' }));
});

test('CSV con BOM, punto y coma y comillas', () => {
  const s = F.csv([['a;b', 'c"d', 'e']]);
  assert.strictEqual(s, '﻿"a;b";"c""d";e\r\n');
});

test('tablet: turno de hoy y horas esperadas con el descanso incluido', () => {
  assert.strictEqual(F.turnoTablet(null, 30), null);
  assert.deepStrictEqual(F.turnoTablet({ libre: true }, 30), { texto: 'Libre', libre: true, objetivo: 0 });
  const seguido = F.turnoTablet({ entrada: '08:00', salida: '16:30' }, 30);
  assert.strictEqual(seguido.texto, '08:00–16:30');
  assert.strictEqual(seguido.objetivo, 8 * 60);
  // Turno partido: el hueco entre tramos ya es el descanso
  const partido = F.turnoTablet({ entrada: '08:00', salida: '13:00', entrada2: '15:00', salida2: '18:00' }, 60);
  assert.strictEqual(partido.objetivo, 8 * 60);
  assert.strictEqual(partido.texto, '08:00–13:00 y 15:00–18:00');
});
