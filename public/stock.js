// Stock del almacén con fotos: «Cojo material» y «Pido material», y el estado de
// los pedidos. Lo abre el botón Stock de Preparación (tablets) y «Hacer pedido» del
// panel. API en lib/almacen.js. Cada envío se firma con el PIN personal.
(function () {
  var CSS = '.stk{position:fixed;inset:0;z-index:3000;background:#fff;color:#14264a;display:flex;flex-direction:column;font-family:system-ui,sans-serif;text-align:left}' +
    '.stk *{box-sizing:border-box}.stk button{font:inherit;cursor:pointer;color:inherit;background:#fff;border:1px solid #c9c2b0;border-radius:12px;min-height:48px;padding:8px 14px}' +
    '.stk button.on{background:#14264a;color:#fff;border-color:#14264a}.stk button.ok{background:#e5b55c;border-color:#e5b55c;font-weight:700;font-size:19px}.stk button:disabled{opacity:.45;cursor:default}' +
    '.stk header{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:12px 16px;border-bottom:1px solid #e4dcca}.stk header b{font-size:22px;margin-right:auto}' +
    '.stk-c{flex:1;min-height:0;display:flex}.stk-g{flex:1;overflow:auto;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;align-content:start;grid-auto-rows:max-content}' +
    '.stk .stk-p{display:flex;flex-direction:column;gap:6px;text-align:left;position:relative;border-width:3px}.stk-p img,.stk-sin{width:100%;height:180px;object-fit:contain;border-radius:8px;background:#fff}' +
    '.stk .stk-p{height:326px;overflow:hidden;justify-content:flex-start}.stk-p img,.stk-p .stk-sin{flex:none}.stk-p b{font-size:16px;line-height:20px;height:60px;flex:none;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}.stk-p b+span,.stk-p b+span+span{line-height:20px}' +
    '.stk-sin{display:flex;align-items:center;justify-content:center;font-size:46px;color:#a99f86}.stk-p.sel{border-color:#c08a2e!important}.stk-n{position:absolute;top:4px;right:4px;background:#c08a2e;border-radius:20px;min-width:38px;padding:6px;text-align:center;font-weight:700}' +
    '.stk aside{width:320px;border-left:1px solid #e4dcca;padding:14px;display:flex;flex-direction:column;gap:12px;overflow:auto}.stk-l{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.stk-l span.t{flex:1 0 100%;font-weight:600}' +
    '.stk input{font:inherit;font-size:17px;min-height:46px;border:1px solid #c9c2b0;border-radius:10px;padding:6px 10px;width:100%;color:#14264a;background:#fff}.stk .stk-l input{width:80px;text-align:center}' +
    '.stk-v{position:absolute;inset:0;background:rgba(10,20,40,.6);display:flex;align-items:center;justify-content:center}.stk-pin{background:#fff;border-radius:18px;padding:22px;width:300px;text-align:center}' +
    '.stk-teclas{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:12px}.stk .stk-teclas button{min-height:62px;font-size:24px}.stk-err{color:#b3261e;font-weight:600}' +
    '.stk-ped{flex:1;overflow:auto;padding:14px}.stk-ped div{border:1px solid #e4dcca;border-radius:12px;padding:12px;margin-bottom:10px;line-height:1.5}' +
    '@media(max-width:700px){.stk-c{flex-direction:column}.stk aside{width:auto;max-height:45%;border-left:0;border-top:1px solid #e4dcca}.stk-g{grid-template-columns:repeat(2,1fr)}}';
  var E, caja, area, alCerrar, modo, cat, datos, carro, otros, pin, error, aviso, enviando;
  // En las tablets se pide el PIN al entrar, para saber quién es
  var quien = null, miPin = '', tecleado = '', reloj;
  var INACTIVO_MS = 2 * 60e3;
  function olvidar() { quien = null; miPin = ''; tecleado = ''; }
  function vigilar() {
    clearTimeout(reloj);
    reloj = setTimeout(function () { if (caja && quien) { olvidar(); reiniciar(); aviso = ''; pintar(); } }, INACTIVO_MS);
  }
  function pintarQuien() {
    caja.innerHTML = '<header><b>Material · ' + esc(datos.areas[area] || area) + '</b><button data-cerrar>Cerrar</button></header>' +
      '<div style="flex:1;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;text-align:center">' +
      (aviso ? '<p style="font-size:22px;color:#2c6a3b;font-weight:700">' + esc(aviso) + '</p>' : '') +
      '<b style="font-size:28px">Introduce tu PIN</b><p>Para saber quién eres</p><div style="font-size:40px;letter-spacing:12px">' + '●●●●'.slice(0, tecleado.length) + '○○○○'.slice(tecleado.length) + '</div>' +
      '<div class="stk-teclas" style="width:300px">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(function (n) { return n === '' ? '<span></span>' : '<button data-quien="' + n + '">' + n + '</button>'; }).join('') + '</div>' +
      '<p class="stk-err">' + esc(error) + '</p></div>';
  }
  async function identificar() {
    var probado = tecleado;
    enviando = true;
    try {
      var r = await fetch('/api/almacen/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: probado }) });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se ha podido comprobar');
      quien = d.persona; miPin = probado; aviso = ''; error = ''; vigilar();
    } catch (err) { error = err.message; }
    tecleado = ''; enviando = false;
    if (caja) pintar();
  }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n) { return String(n).replace('.', ','); };
  var ESTADO = { pendiente: 'Pendiente de aprobar', pedido: 'Pedido, en camino', recibido: 'En el almacén', rechazado: 'No aprobado' };

  async function cargar() {
    var r = await fetch('/api/almacen', { cache: 'no-store' });
    var d = await r.json();
    if (!r.ok) throw new Error(d.error || 'No se ha podido cargar');
    datos = d;
  }
  var busca = '';
  function reiniciar() { carro = {}; otros = []; pin = null; error = ''; busca = ''; }
  var articulos = function () { return datos.articulos.filter(function (a) { return a.areas.indexOf(area) !== -1; }); };
  var elegidos = function () { return articulos().filter(function (a) { return carro[a.id]; }); };

  function tarjeta(a) {
    var n = carro[a.id] || 0, agotado = modo === 'coger' && a.stock <= 0;
    var color = a.estado === 'ok' ? '#2c6a3b' : a.estado === 'reponer' ? '#955200' : '#b3261e';
    return '<button class="stk-p' + (n ? ' sel' : '') + '" data-mas="' + a.id + '"' + (agotado ? ' disabled' : '') + '>' +
      (a.foto ? '<img data-recortar src="' + esc(a.foto) + '" alt="">' : '<span class="stk-sin">' + esc(a.articulo.charAt(0)) + '</span>') +
      '<b>' + esc(a.articulo) + '</b><span style="color:' + color + '">' + (a.stock <= 0 ? 'Agotado' : 'Hay ' + num(a.stock) + ' ' + esc(a.unidad)) + '</span>' +
      (a.en_camino ? '<span>En camino: ' + num(a.en_camino) + '</span>' : '') + (n ? '<span class="stk-n">' + num(n) + '</span>' : '') + '</button>';
  }
  function pintar() {
    if (!datos) { caja.innerHTML = '<header><b>Stock</b><button data-cerrar>Cerrar</button></header><p style="padding:20px">' + esc(error || 'Cargando…') + '</p>'; return; }
    if (!datos.responsable && !quien) return pintarQuien();
    var hola = quien ? ' · ' + esc(quien) : '';
    // Al entrar, solo las dos cosas que se pueden hacer, bien grandes
    if (modo === 'inicio') {
      var grande = function (id, icono, titulo, texto, fondo) {
        return '<button data-modo="' + id + '" style="flex:1;max-width:420px;min-height:260px;border-radius:24px;border:3px solid #14264a;background:' + fondo + ';display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px">' +
          '<span style="font-size:80px;line-height:1">' + icono + '</span><b style="font-size:34px">' + titulo + '</b><span style="font-size:18px">' + texto + '</span></button>';
      };
      caja.innerHTML = '<header><b>Stock · ' + esc(datos.areas[area] || area) + hola + '</b><button data-cerrar>Cerrar</button></header>' +
        '<div style="flex:1;display:flex;flex-wrap:wrap;gap:24px;align-items:center;justify-content:center;padding:24px">' +
        grande('coger', '📤', 'COJO', 'Me llevo material', '#f6f2e8') + grande('pedir', '🛒', 'PIDO', 'Falta material', '#f5dfae') + '</div>';
      return;
    }
    var cats = [...new Set(articulos().map(function (a) { return a.categoria; }))];
    var tab = function (id, t) { return '<button data-modo="' + id + '" class="' + (modo === id ? 'on' : '') + '">' + t + '</button>'; };
    var lista = elegidos().map(function (a) {
      return '<div class="stk-l"><span class="t">' + esc(a.articulo) + '</span><button data-menos="' + a.id + '" aria-label="Quitar uno">−</button><input data-cant="' + a.id + '" inputmode="decimal" value="' + num(carro[a.id]) + '" aria-label="Cantidad"><button data-mas="' + a.id + '" aria-label="Añadir uno">+</button><span>' + esc(a.unidad) + '</span></div>';
    }).join('') + otros.map(function (o, i) {
      return '<div class="stk-l"><span class="t">' + esc(o.texto) + '</span><span>' + num(o.cantidad) + '</span><button data-quitar="' + i + '">Quitar</button></div>';
    }).join('');
    var cuerpo;
    if (modo === 'pedidos') {
      var ped = datos.pedidos.filter(function (p) { return p.area === area; });
      cuerpo = '<div class="stk-ped">' + (ped.map(function (p) {
        return '<div><b>' + ESTADO[p.estado] + '</b> · ' + esc(p.solicitado_por) + ' · ' + new Date(p.creado_en).toLocaleDateString('es-ES') + '<br>' +
          p.lineas.map(function (l) { return num(l.cantidad) + ' × ' + esc(l.nombre) + (p.estado === 'pedido' && l.recibido ? ' (han llegado ' + num(l.recibido) + ')' : ''); }).join('<br>') + '</div>';
      }).join('') || '<p>Todavía no hay pedidos.</p>') + '</div>';
    } else {
      cuerpo = '<div class="stk-c"><div class="stk-g">' + (articulos().filter(function (a) { return !cat || a.categoria === cat; }).map(tarjeta).join('') || '<p>No hay artículos todavía.</p>') + '</div>' +
        '<aside><b style="font-size:20px">' + (modo === 'coger' ? 'Vas a coger' : 'Tu pedido') + '</b>' + (lista || '<span>Toca una foto para añadirla.</span>') +
        (modo === 'pedir' ? '<div class="stk-l"><span class="t">¿No está en la lista?</span><input id="stk-otro" placeholder="Escríbelo aquí" style="width:100%;text-align:left"><button data-otro>Añadir</button></div>' : '') +
        '<span class="stk-err">' + esc(pin === null ? error : '') + '</span>' +
        '<button class="ok" data-enviar' + (lista ? '' : ' disabled') + '>' + (modo === 'coger' ? 'Confirmar' : 'Enviar pedido') + '</button></aside></div>';
    }
    var scroll = caja.querySelector('.stk-g'), y = scroll ? scroll.scrollTop : 0;
    caja.innerHTML = '<header><b>Stock · ' + esc(datos.areas[area] || area) + hola + '</b>' + tab('coger', 'Cojo material') + tab('pedir', 'Pido material') + tab('pedidos', 'Pedidos') + '<button data-cerrar>Cerrar</button></header>' +
      (aviso ? '<div style="padding:12px 16px;background:#e4f2e7;font-weight:700">' + esc(aviso) + '</div>' : '') +
      (modo !== 'pedidos' && cats.length > 1 ? '<header>' + [''].concat(cats).map(function (c) { return '<button data-cat="' + esc(c) + '" class="' + (cat === c ? 'on' : '') + '">' + esc(c || 'Todo') + '</button>'; }).join('') + '</header>' : '') +
      '<header><input type="search" data-buscar placeholder="Buscar…" value="' + esc(busca) + '" style="flex:1;font-size:18px;padding:10px 12px;border-radius:8px;border:1px solid #ccc;text-align:left"></header>' +
      cuerpo +
      (pin === null ? '' : '<div class="stk-v"><div class="stk-pin"><b>Marca tu PIN</b><div style="font-size:34px;letter-spacing:8px;min-height:44px">' + '●'.repeat(pin.length) + '</div><div class="stk-err">' + esc(error) + '</div>' +
        '<div class="stk-teclas">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'x', '0', 'b'].map(function (k) { return '<button data-tecla="' + k + '">' + (k === 'x' ? 'Cancelar' : k === 'b' ? '⌫' : k) + '</button>'; }).join('') + '</div></div></div>');
    var nuevo = caja.querySelector('.stk-g'); if (nuevo) nuevo.scrollTop = y;
    ocultar();
  }

  // Esconde lo que no coincide con el buscador (sin repintar, para no perder el teclado)
  function sinTildes(t) { return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function ocultar() {
    var q = sinTildes(busca).split(/\s+/).filter(Boolean);
    caja.querySelectorAll('.stk-p, .stk-ped > div').forEach(function (e) {
      var t = sinTildes(e.textContent);
      e.style.display = q.every(function (p) { return t.indexOf(p) !== -1; }) ? '' : 'none';
    });
  }

  async function enviar() {
    if (enviando) return;
    enviando = true;
    var lineas = elegidos().map(function (a) { return { articulo_id: a.id, cantidad: carro[a.id] }; }).concat(modo === 'pedir' ? otros : []);
    try {
      var r = await fetch(modo === 'coger' ? '/api/almacen/coger' : '/api/almacen/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ area: area, lineas: lineas, pin: miPin || pin || '' }) });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se ha podido guardar');
      aviso = modo === 'coger' ? '✓ Apuntado. Gracias, ' + d.persona + '.' : '✓ Pedido enviado, ' + d.persona + '. Queda pendiente de aprobar.';
      reiniciar();
      // Apuntado: la tablet vuelve a preguntar quién es
      var deTablet = !datos.responsable;
      if (deTablet) olvidar();
      await cargar();
      var mio = aviso;
      setTimeout(function () { if (aviso === mio && caja) { aviso = ''; pintar(); } }, 8000);
    } catch (err) {
      error = err.message;
      if (pin !== null) { if (/PIN/.test(error)) pin = ''; else pin = null; }
    }
    enviando = false;
    if (caja) pintar();
  }

  function cerrar() { if (caja) { caja.remove(); caja = null; datos = null; if (alCerrar) alCerrar(); } }
  function pulsar(e) {
    var b = e.target.closest('button');
    if (!b || enviando) return;
    var d = b.dataset;
    if ('cerrar' in d) return cerrar();
    if (quien) vigilar();
    if (d.quien !== undefined) {
      error = ''; aviso = '';
      if (d.quien === '⌫') tecleado = tecleado.slice(0, -1); else if (tecleado.length < 4) tecleado += d.quien;
      pintar();
      if (tecleado.length === 4) identificar();
      return;
    }
    if (d.tecla) {
      error = '';
      if (d.tecla === 'x') pin = null; else if (d.tecla === 'b') pin = pin.slice(0, -1); else if (pin.length < 4) pin += d.tecla;
      pintar();
      if (pin && pin.length === 4) enviar();
      return;
    }
    if (d.modo) { modo = d.modo; aviso = ''; reiniciar(); }
    else if ('cat' in d) cat = d.cat;
    else if (d.mas || d.menos) {
      var id = d.mas || d.menos, a = articulos().find(function (x) { return String(x.id) === id; });
      var n = (carro[id] || 0) + (d.mas ? 1 : -1);
      if (modo === 'coger') n = Math.min(n, a.stock);
      if (n > 0) carro[id] = n; else delete carro[id];
      aviso = ''; error = '';
    } else if ('otro' in d) {
      var t = caja.querySelector('#stk-otro').value.trim();
      if (t) otros.push({ texto: t, cantidad: 1 });
    } else if (d.quitar) otros.splice(Number(d.quitar), 1);
    else if ('enviar' in d) { error = ''; enviar(); return; }
    pintar();
  }
  function escribir(e) {
    if ('buscar' in e.target.dataset) { busca = e.target.value; ocultar(); return; }
    var id = e.target.dataset.cant;
    if (!id) return;
    var n = Number(e.target.value.replace(',', '.'));
    var a = articulos().find(function (x) { return String(x.id) === id; });
    if (n > 0) carro[id] = modo === 'coger' ? Math.min(n, a.stock) : n; else delete carro[id];
    pintar();
  }

  // op = { area, modo: 'coger' | 'pedir', alCerrar }
  window.abrirStock = function (op) {
    if (caja) return;
    if (!E) { E = document.createElement('style'); E.textContent = CSS; document.head.appendChild(E); }
    area = (op && op.area) || 'office'; modo = (op && op.modo) || 'inicio'; alCerrar = op && op.alCerrar;
    cat = ''; aviso = ''; datos = null; enviando = false; reiniciar(); olvidar();
    caja = document.createElement('div');
    caja.className = 'stk';
    caja.addEventListener('click', pulsar);
    // «change» y no «input»: repintar mientras se escribe quitaría el foco
    caja.addEventListener('change', escribir);
    caja.addEventListener('input', function (e) { if ('buscar' in e.target.dataset) escribir(e); });
    document.body.appendChild(caja);
    pintar();
    cargar().then(function () { if (caja) pintar(); }, function (err) { error = err.message; if (caja) pintar(); });
  };
})();

// Fotos de producto con mucho fondo blanco: cualquier <img data-recortar> se
// recorta al cargar para que el producto se vea más grande (solo en pantalla,
// el archivo guardado no cambia). Si no se puede, se queda la original.
(function () {
  var hechas = {};
  function recortar(src) {
    return fetch(src, { cache: 'reload' }).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); })
      .then(createImageBitmap).then(function (img) {
        var k = Math.min(1, 600 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
        var p = g.getImageData(0, 0, w, h).data, x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
          var i = (y * w + x) * 4;
          if (p[i + 3] > 20 && (p[i] < 240 || p[i + 1] < 240 || p[i + 2] < 240)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 < 0) return src;
        var m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 1;
        x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
        var d = document.createElement('canvas'); d.width = x1 - x0 + 1; d.height = y1 - y0 + 1;
        d.getContext('2d').drawImage(c, x0, y0, d.width, d.height, 0, 0, d.width, d.height);
        return d.toDataURL('image/png');
      });
  }
  document.addEventListener('load', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-recortar') || img.dataset.listo || !/^(https?:|\/)/.test(img.getAttribute('src'))) return;
    img.dataset.listo = '1';
    var src = img.src, clave = src.split('?')[0];
    (hechas[clave] || (hechas[clave] = recortar(src))).then(function (u) { img.src = u; }).catch(function () { delete hechas[clave]; });
  }, true);
})();

// Barra de abajo de las tablets (Office, Lavandería y Mantenimiento): tres
// botones grandes, MATERIAL, CHAT y AVISOS, que no tapan la preparación.
// Sustituye al botón «Chat» de la cabecera y al enlace de avisos.
// La barra se recuerda en el aparato para pintarse nada más abrir, sin esperar al servidor
var CLAVE_BARRA = 'orum_barra_' + location.pathname;
var areaBarra = null;
window.quitarBarraTablet = function () {
  var b = document.getElementById('barra-tablet');
  if (b) b.remove();
  document.body.classList.remove('con-barra');
  try { localStorage.removeItem(CLAVE_BARRA); } catch (e) {}
};
window.barraTablet = function (area) {
  areaBarra = area;
  try { localStorage.setItem(CLAVE_BARRA, area); } catch (e) {}
  var ya = document.getElementById('barra-tablet');
  if (ya) {
    if ((ya.dataset.mant === '1') === (area === 'mantenimiento')) return;
    ya.remove();
  }
  var st = document.createElement('style');
  st.textContent = 'body.con-barra{padding-bottom:124px}body.con-barra .chat-btn,body.con-barra .av-todos{display:none!important}' +
    'html body #barra-tablet{position:fixed;left:0;right:0;bottom:0;z-index:40;display:flex;gap:12px;padding:14px;background:#fff;border-top:1px solid #e6e3da;font-family:system-ui,sans-serif}' +
    'html body #barra-tablet button{flex:1;position:relative;display:flex;align-items:center;justify-content:center;gap:14px;min-height:88px;padding:10px;border:0;border-radius:18px;cursor:pointer;text-align:left;font-family:inherit}' +
    'html body #barra-tablet i{font-size:38px;font-style:normal;line-height:1}html body #barra-tablet b{display:block;font-size:24px}html body #barra-tablet small{font-size:14px}' +
    'html body #barra-tablet em{position:absolute;top:-8px;right:-4px;min-width:34px;height:34px;border-radius:20px;background:#c0261e;color:#fff;font:700 18px/34px system-ui;font-style:normal;text-align:center;padding:0 4px}' +
    '@media(max-width:700px){html body #barra-tablet small,html body #barra-tablet i{display:none}html body #barra-tablet b{font-size:17px}}' +
    '@media(max-width:560px){html body #barra-tablet{gap:6px;padding:8px}html body #barra-tablet button{padding:6px;min-height:64px}html body #barra-tablet b{font-size:12.5px}}';
  document.head.appendChild(st);
  var barra = document.createElement('nav');
  barra.id = 'barra-tablet';
  barra.dataset.mant = area === 'mantenimiento' ? '1' : '';
  function boton(id, icono, titulo, sub, fondo, color, alPulsar) {
    var b = document.createElement('button');
    b.id = id; b.type = 'button'; b.style.background = fondo; b.style.color = color;
    b.innerHTML = '<i>' + icono + '</i><span><b>' + titulo + '</b><small>' + sub + '</small></span>';
    b.onclick = alPulsar;
    barra.appendChild(b);
    return b;
  }
  function numero(b, n) {
    var e = b.querySelector('em');
    if (!n) { if (e) e.remove(); return; }
    if (!e) { e = document.createElement('em'); b.appendChild(e); }
    e.textContent = n;
  }
  var volver = function () { return encodeURIComponent(location.pathname); };
  if (window.abrirAveria) boton('btn-averia-barra', '⚠️', 'INCIDENCIA', 'Avisar', '#c0261e', '#fff', function () { abrirAveria(areaBarra); });
  if (area === 'mantenimiento' && window.abrirMisTareas) boton('btn-tareas-barra', '✅', 'TAREAS', 'Las tuyas', '#2e6b4a', '#fff', function () { abrirMisTareas(); });
  if (area !== 'mantenimiento') boton('btn-stock', '📦', 'MATERIAL', 'Coger o pedir', '#c08a2e', '#10213f', function () { abrirStock({ area: areaBarra }); });
  var chat = boton('btn-chat-barra', '💬', 'CHAT', 'Mensajes', '#14264a', '#fff', function () { location.href = '/chat?volver=' + volver(); });
  var avisos = boton('btn-avisos-barra', '🔔', 'AVISOS', 'Cambios en proyectos', '#f3ead9', '#10213f', function () { location.href = '/avisos?vista=todos&volver=' + volver(); });
  document.body.appendChild(barra);
  document.body.classList.add('con-barra');
  function actualizar() {
    if (document.hidden) return;
    if (window.chatSinLeer) window.chatSinLeer().then(function (n) { numero(chat, n); });
    fetch('/api/avisos?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d) numero(avisos, d.sin_ver); }).catch(function () {});
  }
  actualizar();
  setInterval(actualizar, 30000);
  document.addEventListener('visibilitychange', actualizar);
};
(function () {
  var area = null;
  try { area = localStorage.getItem(CLAVE_BARRA); } catch (e) {}
  if (area && /^\/(preparacion|mantenimiento)$/.test(location.pathname) && !/[?&]embebido=1/.test(location.search)) window.barraTablet(area);
})();
