// Subir una factura de proveedor desde otras pantallas (Tareas, Vehículos), dic 2026.
// Es el MISMO camino que Financiero → Facturas Proveedores y la app («Subir factura»):
// POST /api/facturas-proveedores/subir (lee con la IA, guarda líneas y archivo, detecta
// duplicadas) y después /completar (forma de pago y matrícula). Así se contabiliza igual
// y no hay que volver a subirla en Proveedores.
//   ORUMSubirFactura.subir(file, { proveedor }) → { ok, fileId, proveedor, lectura, es_vehiculo, matricula_sugerida, duplicada, numero }
//   ORUMSubirFactura.completar(fileId, formaPago, matricula)
//   ORUMSubirFactura.FORMAS_PAGO
(function () {
  // Las que puede elegir cada uno las dice el servidor (lib/formasPago.js): Logística
  // y las tablets no ven la Tarjeta Alberto.
  var FORMAS_PAGO = ['Transferencia', 'Tarjeta Sergio', 'Domiciliación', 'Efectivo', 'PayPal', 'Otro'];
  function cargarFormas() {
    return fetch('/api/formas-pago').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.formas) FORMAS_PAGO.splice.apply(FORMAS_PAGO, [0, FORMAS_PAGO.length].concat(d.formas));
      return FORMAS_PAGO;
    }).catch(function () { return FORMAS_PAGO; });
  }
  cargarFormas();

  // Fotos grandes del móvil: se reducen a 2400 px en JPG (igual que la app)
  function preparar(file) {
    if (!/^image\//.test(file.type)) return Promise.resolve(file);
    return new Promise(function (ok, ko) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { ko(new Error('No se puede abrir la foto')); }; i.src = URL.createObjectURL(file); })
      .then(function (img) {
        var escala = Math.min(1, 2400 / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.85); });
      })
      .then(function (blob) { return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }); });
  }
  function json(r) { return r.json().catch(function () { return { error: 'El servidor respondió ' + r.status }; }).then(function (d) { d._status = r.status; return d; }); }

  function subir(file, op) {
    op = op || {};
    return preparar(file).then(function (f) {
      var fd = new FormData();
      fd.append('archivo', f);
      fd.append('proveedor', op.proveedor || '');
      fd.append('tipo', op.tipo || 'factura');
      return fetch('/api/facturas-proveedores/subir', { method: 'POST', body: fd }).then(json);
    }).then(function (d) {
      if (d.duplicada) return d;
      if (d._status === 401) throw new Error('La sesión ha caducado: vuelve a entrar');
      if (d.error || !d.ok) throw new Error(d.error || 'No se ha podido subir');
      return d;
    });
  }
  function completar(fileId, formaPago, matricula) {
    return fetch('/api/facturas-proveedores/' + encodeURIComponent(fileId) + '/completar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ formaPago: formaPago || '', matricula: matricula || '' })
    }).then(json).then(function (d) { if (d.error) throw new Error(d.error); return d; });
  }
  window.ORUMSubirFactura = { subir: subir, completar: completar, preparar: preparar, FORMAS_PAGO: FORMAS_PAGO, cargarFormas: cargarFormas };
})();
