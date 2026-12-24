const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { TIPOS, TIPOS_TABLET } = require('../lib/incidencias');
const { API_SOLO_MOVIL } = require('../lib/usuariosAdmin');

test('cada tablet avisa solo de lo suyo: nada de facturas, fianzas ni rutas', () => {
  for (const [area, tipos] of Object.entries(TIPOS_TABLET)) for (const t of tipos) {
    assert.ok(TIPOS[t], t);
    assert.ok(!['facturacion', 'fianza', 'rutas', 'personal', 'cliente', 'sistema'].includes(t), area + ' ' + t);
  }
  for (const a of ['lavanderia', 'office']) assert.ok(!TIPOS_TABLET[a].includes('vehiculo'));
});
test('los botones de la tablet son los mismos que admite el servidor', () => {
  const js = fs.readFileSync(path.join(__dirname, '../public/averia.js'), 'utf8');
  const TIPOS_WEB = vm.runInNewContext('(function(){' + js.match(/var AVERIA[\s\S]*?\n  };/)[0] + 'return JSON.stringify(TIPOS)})()');
  for (const [a, lista] of Object.entries(JSON.parse(TIPOS_WEB))) assert.deepEqual(lista.map(x => x[0]), TIPOS_TABLET[a]);
});
test('la tablet de Mantenimiento también puede avisar', () => assert.ok(API_SOLO_MOVIL.Mantenimiento.includes('/api/averias')));
