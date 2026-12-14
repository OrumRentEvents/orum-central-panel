const test = require('node:test');
const assert = require('node:assert/strict');
const t = require('../lib/tareas');

const dir = { usuario: 'sergio', rol: 'Direccion' };
const leo = { usuario: 'leo', rol: 'Logistica' };
const ana = { usuario: 'ana', rol: 'Contabilidad' };
const jose = { usuario: 'jose', rol: 'Direccion', solo_lectura: true };
const tablet = { usuario: 'office', rol: 'Office' };

test('puedeUsar / puedeVer: los cuatro roles; solo consulta mira pero no cambia; tablets no', () => {
  assert.ok(t.puedeUsar(dir) && t.puedeUsar(leo) && t.puedeUsar({ usuario: 'lucas', rol: 'Comercial' }));
  assert.ok(!t.puedeUsar(tablet) && !t.puedeVer(tablet));
  assert.ok(t.puedeVer(jose) && !t.puedeUsar(jose));
});

test('puedeArchivar: creador, responsable o Dirección', () => {
  const tarea = { creado_por: 'ana', responsable: 'leo' };
  assert.ok(t.puedeArchivar(tarea, ana) && t.puedeArchivar(tarea, leo) && t.puedeArchivar(tarea, dir));
  assert.ok(!t.puedeArchivar(tarea, { usuario: 'maria', rol: 'Contabilidad' }));
});

test('datosTarea: valida y limpia', () => {
  const validos = new Set(['leo', 'sergio']);
  assert.equal(t.datosTarea({ titulo: '  ' }, validos, true).error, 'Escribe el título de la tarea');
  assert.ok(t.datosTarea({ titulo: 'x', area: 'luna' }, validos, true).error);
  assert.ok(t.datosTarea({ titulo: 'x', responsable: 'pepe' }, validos, true).error);
  assert.ok(t.datosTarea({ fecha_limite: '14/12/2026' }, validos).error);
  assert.ok(t.datosTarea({ coste_real: '-3' }, validos).error);
  const { cambios } = t.datosTarea({ titulo: ' Mudanza ', responsable: 'leo', coste_previsto: '1.250,5'.replace('.', ''), horas_reales: '', checklist: [{ texto: ' a ', hecho: 1 }, { texto: '' }] }, validos, true);
  assert.equal(cambios.titulo, 'Mudanza');
  assert.equal(cambios.coste_previsto, 1250.5);
  assert.equal(cambios.horas_reales, null);
  assert.deepEqual(cambios.checklist, [{ texto: 'a', hecho: true }]);
  assert.equal(t.datosTarea({ responsable: '' }, validos).cambios.responsable, null);
});

test('aviso: vencida, pronto (≤ 3 días) y hechas sin aviso', () => {
  const hoy = '2026-12-14';
  assert.equal(t.aviso({ estado: 'pendiente', fecha_limite: '2026-12-13' }, hoy), 'vencida');
  assert.equal(t.aviso({ estado: 'en_curso', fecha_limite: '2026-12-17' }, hoy), 'pronto');
  assert.equal(t.aviso({ estado: 'en_curso', fecha_limite: '2026-12-14' }, hoy), 'pronto');
  assert.equal(t.aviso({ estado: 'en_curso', fecha_limite: '2026-12-18' }, hoy), null);
  assert.equal(t.aviso({ estado: 'hecha', fecha_limite: '2026-12-01' }, hoy), null);
  assert.equal(t.aviso({ estado: 'pendiente', fecha_limite: null }, hoy), null);
});

test('resumen: cuenta por fase, avisos y suma costes', () => {
  const r = t.resumen([
    { estado: 'pendiente', fecha_limite: '2026-12-01', coste_previsto: 100, coste_real: 50 },
    { estado: 'hecha', fecha_limite: '2026-12-01', coste_previsto: '20.5', horas_reales: 3 }
  ], '2026-12-14');
  assert.equal(r.por_estado.pendiente, 1);
  assert.equal(r.por_estado.hecha, 1);
  assert.equal(r.vencidas, 1);
  assert.equal(r.coste_previsto, 120.5);
  assert.equal(r.horas_reales, 3);
});

test('progreso: subtareas hechas / total y suma de horas y coste', () => {
  const grande = { id: 1, estado: 'en_curso', coste_previsto: 100, horas_estimadas: 2, checklist: [] };
  const hijas = [
    { estado: 'hecha', coste_previsto: 50, coste_real: 60, horas_reales: 3 },
    { estado: 'en_curso', coste_previsto: 25 },
    { estado: 'pendiente' }, { estado: 'hecha' }
  ];
  const p = t.progreso(grande, hijas);
  assert.equal(p.subtareas, 4); assert.equal(p.hechas, 2); assert.equal(p.porcentaje, 50);
  assert.equal(p.coste_previsto, 175); assert.equal(p.coste_real, 60); assert.equal(p.horas_reales, 3);
  assert.deepEqual(p.por_estado, { hecha: 2, en_curso: 1, pendiente: 1 });
  // Sin subtareas: el avance sale de su checklist
  assert.equal(t.progreso({ estado: 'pendiente', checklist: [{ hecho: true }, { hecho: false }] }, []).porcentaje, 50);
});

test('errorPadre: un solo nivel y sin bucles', () => {
  assert.ok(t.errorPadre(5, null, false));
  assert.ok(t.errorPadre(5, { id: 5, padre_id: null }, false));
  assert.ok(t.errorPadre(5, { id: 2, padre_id: 1 }, false));
  assert.ok(t.errorPadre(5, { id: 2, padre_id: null }, true));
  assert.equal(t.errorPadre(5, { id: 2, padre_id: null }, false), null);
  assert.equal(t.datosTarea({ padre_id: '' }, null).cambios.padre_id, null);
  assert.ok(t.datosTarea({ padre_id: 'x' }, null).error);
});
