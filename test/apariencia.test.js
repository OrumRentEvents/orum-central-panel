const test = require('node:test');
const assert = require('node:assert');
const A = require('../public/apariencia');

test('desdeTokens: sin nada guardado, la apariencia de siempre', () => {
  assert.deepEqual(A.desdeTokens([]), A.POR_DEFECTO);
  assert.deepEqual(A.desdeTokens(null), A.POR_DEFECTO);
  assert.equal(A.POR_DEFECTO.modo, 'claro');
  assert.equal(A.POR_DEFECTO.fondo, 'foto');
});

test('desdeTokens: respeta las palabras de la interfaz nueva de noviembre', () => {
  const p = A.desdeTokens(['oscuro', 'plegado', 'clasica']);
  assert.equal(p.modo, 'oscuro');
  assert.equal(p.menu, 'plegado');
});

test('desdeTokens: lee cada opción y descarta valores desconocidos', () => {
  const p = A.desdeTokens(['fondo-salvia', 'letra-atkinson', 'tam-xl', 'compacto', 'acento-burdeos', 'sin-animaciones', 'fondo-fucsia', 'tam-gigante', 42]);
  assert.equal(p.fondo, 'salvia');
  assert.equal(p.letra, 'atkinson');
  assert.equal(p.tamano, 'xl');
  assert.equal(p.densidad, 'compacta');
  assert.equal(p.acento, 'burdeos');
  assert.equal(p.animaciones, 'no');
});

test('aTokens: conserva lo que no es de apariencia y no guarda los valores de siempre', () => {
  const t = A.aTokens(Object.assign({}, A.POR_DEFECTO, { modo: 'oscuro', fondo: 'menta' }), ['clasica', 'fondo-rosa', 'tam-l']);
  assert.deepEqual(t.sort(), ['clasica', 'fondo-menta', 'oscuro'].sort());
  assert.deepEqual(A.aTokens(A.POR_DEFECTO, ['clasica']), ['clasica']);
});

test('aTokens y desdeTokens son inversos', () => {
  const p = { modo: 'oscuro', fondo: 'cielo', letra: 'nunito', tamano: 's', densidad: 'compacta', acento: 'azul', menu: 'plegado', animaciones: 'no' };
  assert.deepEqual(A.desdeTokens(A.aTokens(p, [])), p);
});

test('aTokens: todas las palabras pasan la validación del servidor (/api/mis-accesos)', () => {
  const valida = t => /^[a-z0-9-]{1,40}$/.test(t);
  Object.entries(A.OPCIONES).forEach(([clave, valores]) => valores.forEach(v => {
    A.aTokens(Object.assign({}, A.POR_DEFECTO, { [clave]: v }), []).forEach(t => assert.ok(valida(t), t));
  }));
});

test('estilo: clases y variables para <html>', () => {
  const nada = A.estilo(A.POR_DEFECTO);
  assert.deepEqual(nada, { oscuro: false, clases: [], vars: {} });
  const e = A.estilo({ modo: 'oscuro', fondo: 'arena', tamano: 'l', acento: 'verde', letra: 'inter' });
  assert.equal(e.oscuro, true);
  assert.deepEqual(e.clases.sort(), ['ap-acento', 'ap-fondo', 'ap-letra', 'ap-tam'].sort());
  assert.equal(e.vars['--ap-fondo-claro'], A.FONDOS.arena.claro);
  assert.equal(e.vars['--ap-zoom'], '1.1');
  assert.equal(e.vars['--ap-acento'], A.ACENTOS.verde.color);
});
