// Albarán o factura recién subidos desde la app móvil: comprobar sus líneas y
// sumarlas al stock. Es lo mismo que «Meter en el almacén» del panel
// (public/almacen.js) con la API de documentos de lib/almacen.js. Solo responsables.
//   abrirAlbaranStock({ tipo, id, titulo, alGuardar(resumen) })
(function () {
  var caja = null, op = null, lineas = [], datos = null, guardando = false;
  var CSS = '.albs{position:fixed;inset:0;z-index:3000;background:#f7f6f2;color:#1a1a18;display:flex;flex-direction:column}' +
    '.albs header{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:calc(12px + env(safe-area-inset-top)) 14px 12px;background:#1a1a18;color:#fff;font-size:16px}' +
    '.albs header button{background:transparent;border:1px solid rgba(255,255,255,.35);color:#fff;border-radius:8px;padding:9px 14px;font-size:14px}' +
    '.albs .cu{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;font-size:14px;line-height:1.4}' +
    '.albs .li{background:#fff;border:1px solid #e2e2de;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '.albs select,.albs .li input{width:100%;padding:11px;font-size:16px;font-family:inherit;border:1px solid #d8d4c8;border-radius:10px;background:#fff;color:#1a1a18}' +
    '.albs .li label{font-size:12px;color:#6b6a64}.albs .dos{display:grid;grid-template-columns:1fr 1fr;gap:10px}.albs .li.no .dos{display:none}.albs .li.no{background:#f4f3ee}' +
    '.albs .av{background:#fdf0d5;border-radius:10px;padding:8px 10px;font-size:13px}.albs .solo{display:flex;gap:10px;align-items:center;font-size:15px}.albs .solo input{width:22px;height:22px;flex-shrink:0}' +
    '.albs footer{padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e2e2de}.albs .err{color:#A32D2D;font-size:14px;font-weight:600}.albs .err:not(:empty){margin-bottom:8px}' +
    '.albs footer button{width:100%;padding:15px;border:0;border-radius:12px;background:#8a6d1e;color:#fff;font-size:16px;font-weight:600}.albs footer button:disabled{opacity:.5}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }
  function api(url, cuerpo) {
    return fetch(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {}).then(function (r) {
      if (r.status === 401) throw new Error('La sesión ha caducado: vuelve a entrar');
      return r.json().catch(function () { return { error: 'El servidor respondió ' + r.status }; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || 'Error'); return d; });
    });
  }
  function q(s) { return caja.querySelector(s); }
  function linea(l, n, opciones) {
    var avisos = (l.avisos || []).map(function (a) { return '<div class="av">⚠ Ya entraron ' + num(a.cantidad) + ' el ' + esc(a.fecha.split('-').reverse().join('/')) + ' ' + esc(a.como) + '. Si es este mismo material, pon Sumar 0.</div>'; }).join('');
    return '<div class="li" data-n="' + n + '"><b>' + esc(l.descripcion) + '</b>' +
      '<div><label for="albs-a' + n + '">En el inventario</label><select class="art" id="albs-a' + n + '"><option value="">No sumar esta línea</option><option value="nuevo">➕ Crear artículo nuevo</option>' + opciones + '</select></div>' + avisos +
      '<div class="dos"><div><label for="albs-c' + n + '">Sumar (pone ' + num(l.cantidad) + (l.ya ? ', ya entraron ' + num(l.ya) : '') + ')</label><input class="can" id="albs-c' + n + '" inputmode="decimal" autocomplete="off" value="' + num(l.sumar) + '"></div>' +
      '<div><label for="albs-p' + n + '">Precio sin IVA</label><input class="pre" id="albs-p' + n + '" inputmode="decimal" autocomplete="off" value="' + (l.precio ? String(l.precio).replace('.', ',') : '') + '"></div></div></div>';
  }
  function pintar(relacionado) {
    var opciones = datos.articulos.slice().sort(function (a, b) { return a.articulo.localeCompare(b.articulo, 'es'); }).map(function (a) { return '<option value="' + a.id + '">' + esc(a.articulo) + '</option>'; }).join('');
    q('.cu').innerHTML = '<p>Comprueba a qué artículo va cada línea y cuánto se suma.</p>' +
      (relacionado || lineas.some(function (l) { return l.ya; }) ? '<div class="av">⚠ Parte de esto ya entró con ' + (op.tipo === 'factura' ? 'su albarán' : 'su factura') + ': ya está descontado de «Sumar». Revísalo.</div>' : '') +
      (lineas.length ? lineas.map(function (l, n) { return linea(l, n, opciones); }).join('') : '<p>No se ha encontrado ninguna línea de producto en el documento.</p>') +
      '<div class="fam" hidden><label for="albs-fam">Familia de los artículos nuevos</label><select id="albs-fam">' + Object.keys(datos.areas).map(function (k) { return '<option value="' + k + '"' + (k === 'almacen' ? ' selected' : '') + '>' + esc(datos.areas[k]) + '</option>'; }).join('') + '</select></div>' +
      (lineas.length ? '<label class="solo"><input type="checkbox"> <span><b>No sumar al stock</b>, solo apuntar proveedor y precio</span></label>' : '');
    lineas.forEach(function (l, n) { if (l.articulo_id) q('#albs-a' + n).value = String(l.articulo_id); });
    estado();
  }
  function solo() { var c = q('.solo input'); return !!c && c.checked; }
  function estado() {
    var hay = false, nuevo = false;
    [].forEach.call(caja.querySelectorAll('.li'), function (e) {
      var v = e.querySelector('.art').value;
      e.classList.toggle('no', !v); hay = hay || !!v; nuevo = nuevo || v === 'nuevo';
      e.querySelector('.can').disabled = solo();
    });
    if (q('.fam')) q('.fam').hidden = !nuevo || solo();
    var b = q('footer button');
    b.disabled = !hay || guardando;
    b.textContent = guardando ? 'Guardando…' : solo() ? 'Guardar precios' : 'Sumar al stock';
  }
  function guardar() {
    var si = solo();
    var envio = lineas.map(function (l, n) { return { descripcion: l.descripcion, articulo_id: q('#albs-a' + n).value, cantidad: q('#albs-c' + n).value.trim(), precio: q('#albs-p' + n).value.trim() }; }).filter(function (l) { return l.articulo_id; });
    if (si) envio.forEach(function (l) { l.cantidad = '0'; });
    guardando = true; q('.err').textContent = ''; estado();
    api(ruta() + '/cargar', { area: q('#albs-fam').value, lineas: envio }).then(function (d) {
      var fin = op.alGuardar;
      guardando = false; cerrar();
      if (fin) fin(si ? 'Precios apuntados, sin sumar al stock' : 'Guardado en el inventario (' + d.lineas + (d.lineas === 1 ? ' línea)' : ' líneas)'));
    }, function (e) { guardando = false; q('.err').textContent = e.message; estado(); });
  }
  function ruta() { return '/api/almacen/documentos/' + op.tipo + '/' + encodeURIComponent(op.id); }
  function cerrar() { if (guardando) return; caja.remove(); caja = null; }
  window.abrirAlbaranStock = function (opciones) {
    if (caja) return;
    op = opciones; lineas = []; guardando = false;
    if (!document.getElementById('albs-css')) { var st = document.createElement('style'); st.id = 'albs-css'; st.textContent = CSS; document.head.appendChild(st); }
    var esta = caja = document.createElement('div');
    caja.className = 'albs';
    caja.innerHTML = '<header><b>' + esc(op.titulo || 'Sumar al stock') + '</b><button data-cerrar>Cerrar</button></header><div class="cu"><p>Leyendo las líneas con la IA, puede tardar un minuto…</p></div><footer><div class="err"></div><button data-guardar disabled>Sumar al stock</button></footer>';
    caja.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if ('cerrar' in b.dataset) cerrar(); else if ('guardar' in b.dataset) guardar();
    });
    caja.addEventListener('change', estado);
    document.body.appendChild(caja);
    Promise.all([api('/api/almacen'), api(ruta() + '/lineas')]).then(function (r) {
      if (caja !== esta) return;
      datos = r[0]; lineas = r[1].lineas; pintar(r[1].relacionado);
    }, function (e) { if (caja === esta) { q('.cu').innerHTML = '<p>No se han podido leer las líneas. Cierra y vuelve a intentarlo.</p>'; q('.err').textContent = e.message; } });
  };
})();
