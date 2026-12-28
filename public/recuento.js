// Inventario desde el móvil: se cuenta tocando las fotos. Tocar la foto suma 1,
// «−» resta, y el número se puede escribir. Nada cambia hasta «Guardar».
// Solo responsables (POST /api/almacen/recuento en lib/almacen.js).
(function () {
  var caja = null, datos = null, nuevos = {}, familia = 'todos', busca = '', guardando = false, aviso = '';
  var ICONO = { todos: '🗂️', office: '🍽️', lavanderia: '🧺', mantenimiento: '🔧', almacen: '📦', uniforme: '👕', herramientas: '🛠️' };
  var CSS = '.rec{position:fixed;inset:0;z-index:3000;background:#f7f6f2;color:#14264a;display:flex;flex-direction:column;font-family:system-ui,sans-serif;text-align:left}' +
    '.rec *{box-sizing:border-box;margin:0;padding:0}.rec button{font:inherit;color:inherit;cursor:pointer;border:1px solid #d9d2bf;background:#fff;border-radius:10px}' +
    '.rec header{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#fff;font-size:19px}.rec header button{padding:8px 14px}' +
    '.rec .fams{display:flex;gap:8px;overflow-x:auto;padding:10px 14px;background:#fff}.rec .fams button{flex:0 0 auto;padding:10px 14px;font-weight:600}.rec .fams button.on{background:#14264a;color:#fff}' +
    '.rec input.busca{margin:0 14px;padding:12px;font-size:16px;border:1px solid #d9d2bf;border-radius:10px;width:calc(100% - 28px);margin-top:10px}' +
    '.rec .rej{flex:1;overflow:auto;padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;align-content:start}' +
    '.rec .art{background:#fff;border:2px solid #e4dcca;border-radius:14px;padding:8px;display:flex;flex-direction:column;gap:6px}.rec .art.cambiado{border-color:#c08a2e;background:#fdf6e8}' +
    '.rec button.foto{border:0;background:#fff;height:120px;display:flex;align-items:center;justify-content:center;font-size:44px;color:#a99f86;overflow:hidden}.rec .foto img{width:100%;height:100%;object-fit:contain}' +
    '.rec .nom{font-size:13px;font-weight:700;line-height:1.25;min-height:33px}' +
    '.rec .cant{display:flex;align-items:center;gap:6px}.rec .cant button{width:46px;height:46px;font-size:26px;font-weight:700}.rec .cant button.mas{background:#14264a;color:#fff}' +
    '.rec .cant input{flex:1;min-width:0;height:46px;text-align:center;font-size:22px;font-weight:700;border:1px solid #d9d2bf;border-radius:10px;color:#14264a}' +
    '.rec .antes{font-size:12px;color:#8a6d1e;min-height:15px;text-align:center}' +
    '.rec .alta{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px}.rec .alta label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:700}' +
    '.rec .alta input:not([type=checkbox]):not([type=file]),.rec .alta select{padding:12px;font-size:16px;border:1px solid #d9d2bf;border-radius:10px;background:#fff;color:#14264a;width:100%}' +
    '.rec .alta label.camara{align-items:center;justify-content:center;min-height:170px;border:2px dashed #b9ae95;border-radius:14px;background:#fff;font-size:17px;cursor:pointer;overflow:hidden}.rec .camara img{max-height:220px;max-width:100%}' +
    '.rec .alta [hidden]{display:none}.rec .alta .fam{display:flex;flex-wrap:wrap;gap:8px}.rec .alta .fam label{flex-direction:row;align-items:center;gap:6px;padding:10px 12px;border:1px solid #d9d2bf;border-radius:10px;background:#fff}' +
    '.rec .err{color:#b3261e;font-size:14px;font-weight:700}.rec button.crear{margin:0 14px 12px;padding:14px;font-size:16px;font-weight:700;border:2px dashed #14264a}' +
    '.rec footer{padding:12px 14px;background:#fff;border-top:1px solid #e4dcca}.rec footer button{width:100%;padding:16px;font-size:18px;font-weight:700;background:#c08a2e;border:0}.rec footer button:disabled{opacity:.45}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }
  function sin(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function art(id) { return datos.articulos.filter(function (a) { return String(a.id) === String(id); })[0]; }
  function hay(a) { return a.id in nuevos ? nuevos[a.id] : a.stock; }
  function poner(a, n) {
    n = Math.max(0, Math.round(n * 100) / 100);
    if (n === a.stock) delete nuevos[a.id]; else nuevos[a.id] = n;
    aviso = ''; pintarUno(a);
  }
  function tarjeta(a) {
    var cambiado = a.id in nuevos;
    return '<div class="art' + (cambiado ? ' cambiado' : '') + '" data-art="' + a.id + '"><button class="foto" data-suma="' + a.id + '" aria-label="Sumar uno">' +
      (a.foto ? '<img data-recortar src="' + esc(a.foto) + '" alt="">' : esc(a.articulo.charAt(0))) + '</button><div class="nom">' + esc(a.articulo) + '</div>' +
      '<div class="cant"><button data-resta="' + a.id + '" aria-label="Restar uno">−</button><input data-num="' + a.id + '" inputmode="decimal" value="' + num(hay(a)) + '"><button class="mas" data-suma="' + a.id + '" aria-label="Sumar uno">+</button></div>' +
      '<div class="antes">' + (cambiado ? 'Antes había ' + num(a.stock) : esc(a.unidad)) + '</div></div>';
  }
  // Solo se repinta la tarjeta tocada (la foto no parpadea y no salta el scroll)
  function pintarUno(a) {
    var t = caja.querySelector('[data-art="' + a.id + '"]'), cambiado = a.id in nuevos;
    t.classList.toggle('cambiado', cambiado);
    t.querySelector('input').value = num(hay(a));
    t.querySelector('.antes').textContent = cambiado ? 'Antes había ' + num(a.stock) : a.unidad;
    pie();
  }
  function pie() {
    var n = Object.keys(nuevos).length, b = caja.querySelector('[data-guardar]');
    b.disabled = !n || guardando;
    b.textContent = guardando ? 'Guardando…' : aviso || (n ? 'Guardar (' + n + (n === 1 ? ' cambio)' : ' cambios)') : 'Sin cambios');
  }
  function filtrar() {
    var q = sin(busca).split(/\s+/).filter(Boolean);
    datos.articulos.forEach(function (a) {
      var t = caja.querySelector('[data-art="' + a.id + '"]'), texto = sin(a.articulo + ' ' + a.categoria + ' ' + (a.proveedor || ''));
      t.style.display = (familia === 'todos' || a.areas.indexOf(familia) !== -1) && q.every(function (p) { return texto.indexOf(p) !== -1; }) ? '' : 'none';
    });
    [].forEach.call(caja.querySelectorAll('[data-fam]'), function (b) { b.className = b.dataset.fam === familia ? 'on' : ''; });
  }
  function pintar() {
    var fams = [['todos', 'Todos']].concat(Object.keys(datos.areas).map(function (k) { return [k, datos.areas[k]]; }));
    caja.innerHTML = '<header><b>Inventario</b><button data-cerrar>Cerrar</button></header>' +
      '<div class="fams">' + fams.map(function (f) { return '<button data-fam="' + f[0] + '">' + (ICONO[f[0]] || '📁') + ' ' + esc(f[1]) + '</button>'; }).join('') + '</div>' +
      '<input class="busca" type="search" placeholder="Buscar…" value="' + esc(busca) + '">' +
      '<div class="rej">' + datos.articulos.map(tarjeta).join('') + '</div><button class="crear" data-nuevo>+ Nuevo artículo (no está en la lista)</button><footer><button data-guardar></button></footer>';
    filtrar(); pie();
  }
  // Alta de algo que aparece contando y no está: foto con la cámara y lo básico
  var foto = null;
  function formulario() {
    foto = null;
    var cats = [...new Set(datos.articulos.map(function (a) { return a.categoria; }).filter(Boolean))].sort(function (a, b) { return a.localeCompare(b, 'es'); });
    var campo = function (id, t, extra) { return '<label>' + t + '<input id="rec-' + id + '" autocomplete="off" ' + (extra || '') + '></label>'; };
    caja.innerHTML = '<header><b>Nuevo artículo</b><button data-volver>Volver</button></header><div class="alta">' +
      '<label class="camara"><span>📷 Hacer foto o elegirla</span><img alt="" hidden><input type="file" accept="image/*" hidden></label>' +
      campo('articulo', 'Nombre', 'value="' + esc(busca) + '"') + '<label>Categoría<select id="rec-categoria"><option value="">Elige una categoría…</option>' + cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
      '<option value="__nueva">➕ Nueva categoría…</option></select><input id="rec-categoria-nueva" autocomplete="off" placeholder="Nombre de la categoría nueva" hidden></label>' + campo('unidad', 'Unidad (garrafa, caja…)', 'value="Unidad"') +
      campo('stock', 'Cuántos hay', 'inputmode="decimal" value="1"') +
      '<div><b style="font-size:13px">Familia</b><div class="fam" style="margin-top:5px">' + Object.keys(datos.areas).map(function (k) { return '<label><input type="checkbox" value="' + k + '"' + (k === familia ? ' checked' : '') + '> ' + (ICONO[k] || '') + ' ' + esc(datos.areas[k]) + '</label>'; }).join('') + '</div></div>' +
      '<div class="err"></div></div><footer><button data-crear>Guardar artículo</button></footer>';
  }
  // Las fotos del móvil pesan mucho: se reducen a 1200 px antes de subirlas
  function elegirFoto(file) {
    if (!file) return;
    createImageBitmap(file).then(function (img) {
      var k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) {
        foto = b;
        var v = caja.querySelector('.camara img'); v.src = URL.createObjectURL(b); v.hidden = false;
        caja.querySelector('.camara span').textContent = 'Cambiar foto';
      }, 'image/jpeg', 0.85);
    }, function () { caja.querySelector('.err').textContent = 'No se puede abrir esa foto'; });
  }
  function respuesta(r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'No se ha podido guardar'); return d; }); }
  function crear(boton) {
    var v = function (id) { return caja.querySelector('#rec-' + id).value.trim(); };
    var body = { articulo: v('articulo'), categoria: v('categoria') === '__nueva' ? v('categoria-nueva') : v('categoria'), unidad: v('unidad'), stock: v('stock'), areas: [].map.call(caja.querySelectorAll('.fam input:checked'), function (x) { return x.value; }) };
    boton.disabled = true;
    fetch('/api/almacen/articulos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(respuesta).then(function (d) {
      if (!foto) return;
      var f = new FormData(); f.append('archivo', foto, 'foto.jpg');
      // El artículo ya está creado: si falla la foto no se repite el alta
      return fetch('/api/almacen/articulos/' + d.id + '/foto', { method: 'POST', body: f }).then(respuesta).catch(function (e) { alert('El artículo se ha creado, pero la foto no: ' + e.message); });
    }).then(cargar).then(function () { if (!caja) return; busca = ''; aviso = ''; pintar(); }, function (e) { boton.disabled = false; caja.querySelector('.err').textContent = e.message; });
  }
  function cargar() {
    return fetch('/api/almacen').then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'No se ha podido cargar'); datos = d; }); });
  }
  function guardar() {
    var lineas = Object.keys(nuevos).map(function (id) { return { articulo_id: Number(id), stock: nuevos[id] }; });
    guardando = true; pie();
    fetch('/api/almacen/recuento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lineas: lineas }) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'No se ha podido guardar'); }); })
      .then(function () { nuevos = {}; return cargar(); })
      .then(function () { guardando = false; aviso = '✓ Guardado'; if (caja) pintar(); }, function (err) { guardando = false; pie(); alert(err.message); });
  }
  function cerrar() {
    if (Object.keys(nuevos).length && !confirm('Hay cambios sin guardar. ¿Salir sin guardarlos?')) return;
    caja.remove(); caja = null;
  }
  window.abrirRecuento = function () {
    if (caja) return;
    if (!document.getElementById('rec-css')) { var st = document.createElement('style'); st.id = 'rec-css'; st.textContent = CSS; document.head.appendChild(st); }
    nuevos = {}; familia = 'todos'; busca = ''; aviso = ''; guardando = false;
    caja = document.createElement('div');
    caja.className = 'rec';
    caja.innerHTML = '<header><b>Cargando…</b><button data-cerrar>Cerrar</button></header>';
    caja.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || guardando) return;
      var d = b.dataset;
      if ('cerrar' in d) return cerrar();
      if ('guardar' in d) return guardar();
      if ('nuevo' in d) return formulario();
      if ('volver' in d) return pintar();
      if ('crear' in d) return crear(b);
      if (d.fam) { familia = d.fam; return filtrar(); }
      var a = art(d.suma || d.resta);
      if (a) poner(a, hay(a) + (d.suma ? 1 : -1));
    });
    caja.addEventListener('input', function (e) { if (e.target.className === 'busca') { busca = e.target.value; filtrar(); } });
    caja.addEventListener('change', function (e) {
      if (e.target.type === 'file') return elegirFoto(e.target.files[0]);
      if (e.target.id === 'rec-categoria') { var nueva = caja.querySelector('#rec-categoria-nueva'); nueva.hidden = e.target.value !== '__nueva'; if (!nueva.hidden) nueva.focus(); return; }
      var a = e.target.dataset.num && art(e.target.dataset.num), v = e.target.value.trim().replace(',', '.'), n = Number(v);
      if (a) poner(a, v !== '' && n >= 0 ? n : hay(a));
    });
    document.body.appendChild(caja);
    cargar().then(function () { if (caja) pintar(); }, function (err) { if (caja) caja.querySelector('header b').textContent = err.message; });
  };
})();
