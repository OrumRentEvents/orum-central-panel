// «Mis tareas» de mantenimiento: ventana a pantalla completa para tablet y móvil.
(function () {
  var caja, datos, vista, quien = {}, compartida = false;
  // Dibujo de cada tarea según lo que diga el título
  var ICONOS = [[/puerta|cerradura|llave|persiana/i, '🚪'], [/luz|l[aá]mpara|fluorescente|bombilla|el[eé]ctr|enchufe/i, '💡'],
    [/pint/i, '🎨'], [/veh[ií]culo|furgo|cami[oó]n|rueda/i, '🚚'], [/\blimpi/i, '🧽'], [/carpa|lona|toldo/i, '⛺']];
  function icono(t) { var x = ICONOS.filter(function (i) { return i[0].test(t); })[0]; return x ? x[1] : '🔧'; }
  var corto = function (n) { return String(n).split(' ')[0]; };
  function chips() {
    return '<div class="mt-chips" id="mt-quien">' + datos.equipo.map(function (u) {
      var on = quien[vista].indexOf(u.usuario) !== -1;
      return '<button data-v="' + esc(u.usuario) + '" class="' + (on ? 'on' : '') + '">' + (on ? '✓ ' : '') + esc(corto(u.nombre)) + '</button>';
    }).join('') + '</div>';
  }
  function alTocarQuien() {
    caja.querySelectorAll('#mt-quien button').forEach(function (b) {
      b.onclick = function () {
        var l = quien[vista], i = l.indexOf(b.dataset.v);
        if (i === -1) l.push(b.dataset.v); else l.splice(i, 1);
        b.classList.toggle('on', i === -1);
        b.textContent = (i === -1 ? '✓ ' : '') + b.textContent.replace('✓ ', '');
      };
    });
  }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function api(url, cuerpo) {
    var op = cuerpo === undefined ? {} : cuerpo instanceof FormData ? { method: 'POST', body: cuerpo } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) };
    return fetch('/api/mis-tareas' + url, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { pantallaPin(); throw new Error(''); }
        if (!r.ok) throw new Error(d.error || 'No se ha podido');
        return d;
      });
    });
  }
  function error(e) { var c = caja.querySelector('.mt-error'); if (c) c.textContent = e.message || ''; }
  function pintar(html, atras) {
    caja.innerHTML = '<header><button id="mt-atras">' + (atras ? '‹ Volver' : '✕ Cerrar') + '</button></header><main>' + html + '<div class="mt-error"></div></main>';
    // La barra de la tablet sigue a la vista debajo
    var barra = document.getElementById('barra-tablet');
    caja.style.bottom = barra ? barra.offsetHeight + 'px' : '0';
    caja.scrollTop = 0;
    caja.querySelector('#mt-atras').onclick = atras || cerrar;
  }
  function cerrar() { api('/salir', {}).catch(function () {}); caja.remove(); caja = null; }

  function pantallaPin() {
    var pin = '';
    pintar('<h2>Tareas</h2><p>Pon tu PIN</p><div class="mt-puntos"></div><div class="mt-teclado">' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(function (n) { return n === '' ? '<span></span>' : '<button data-n="' + n + '">' + n + '</button>'; }).join('') + '</div>');
    var puntos = caja.querySelector('.mt-puntos');
    var ver = function () { puntos.textContent = '●●●●'.slice(0, pin.length) + '○○○○'.slice(pin.length); };
    ver();
    caja.querySelectorAll('[data-n]').forEach(function (b) {
      b.onclick = function () {
        pin = b.dataset.n === '⌫' ? pin.slice(0, -1) : (pin + b.dataset.n).slice(0, 4);
        ver(); error({});
        if (pin.length === 4) api('/entrar', { pin: pin }).then(lista).catch(function (e) { pin = ''; ver(); error(e); });
      };
    });
  }

  function lista() {
    api('').then(function (d) {
      pintar('<h2>Tareas de ' + esc(d.nombre) + '</h2><button class="mt-grande pedir" id="mt-pedir">🛒 Pedir material</button>' + (d.tareas.map(function (t) {
        return '<button class="mt-tarea" data-id="' + t.id + '"><b>' + icono(t.titulo) + ' ' + esc(t.titulo) + '</b><small>' + esc(t.prioridad.charAt(0).toUpperCase() + t.prioridad.slice(1)) + (t.fecha_limite ? ' · ' + t.fecha_limite.split('-').reverse().slice(0, 2).join('/') : '') + (t.con.length ? ' · con ' + esc(t.con.map(corto).join(', ')) : '') + (t.estado === 'en_curso' ? ' · ▶ empezada' : '') + '</small></button>';
      }).join('') || '<p>No tienes tareas pendientes 🎉</p>'));
      caja.querySelector('#mt-pedir').onclick = pedirMaterial;
      caja.querySelectorAll('.mt-tarea').forEach(function (b) { b.onclick = function () { abrir(b.dataset.id); }; });
    }).catch(error);
  }

  // La pantalla de pedir de siempre (fotos, cantidad y PIN), encima de las tareas
  function pedirMaterial() {
    caja.style.display = 'none';
    abrirStock({ area: 'mantenimiento', modo: 'pedir', alCerrar: function () { if (caja) caja.style.display = ''; } });
  }

  function abrir(id) {
    api('/' + id).then(function (d) {
      datos = d; vista = id;
      var t = d.tarea;
      if (!quien[id]) quien[id] = d.equipo.filter(function (u) { return u.asignado; }).map(function (u) { return u.usuario; });
      pintar('<h2>' + esc(t.titulo) + '</h2>' + (t.descripcion ? '<p>' + esc(t.descripcion) + '</p>' : '') +
        (t.estado === 'en_curso' && d.minutos !== null ? '<button class="mt-grande verde" disabled>⏱ Empezada · llevan ' + d.minutos + ' min</button>' : '<button class="mt-grande verde" id="mt-empezar">▶ Empezar</button>') +
        '<h3>¿Quién está trabajando?</h3>' + chips() +
        '<h3>Material usado</h3>' + d.material.map(function (m) { return '<div class="mt-fila"><span>' + esc(m.articulo) + '</span><b>' + m.cantidad + '</b></div>'; }).join('') +
        '<button class="mt-grande" id="mt-material">+ Coger material</button>' +
        '<h3>Notas y fotos</h3>' + d.notas.filter(function (n) { return !/^(📦|📷)/.test(n.texto); }).map(function (n) { return '<div class="mt-nota">' + esc(n.texto) + '<small>' + esc(n.nombre) + '</small></div>'; }).join('') +
        '<div class="mt-fotos">' + d.fotos.map(function (u) { return '<a href="' + esc(u) + '" target="_blank"><img src="' + esc(u) + '"></a>'; }).join('') + '</div>' +
        '<textarea id="mt-texto" placeholder="Escribe una nota…"></textarea>' +
        '<label class="mt-grande">📷 Añadir foto<input type="file" accept="image/*" capture="environment" id="mt-foto" hidden></label>' +
        '<button class="mt-grande oscuro" id="mt-terminar">✓ Terminar tarea</button>' +
        '<button class="mt-enlace" id="mt-pedir">🛒 ¿Falta material? Pedirlo</button>', lista);
      var q = function (s) { return caja.querySelector(s); };
      alTocarQuien();
      if (q('#mt-empezar')) q('#mt-empezar').onclick = function () { api('/' + id + '/empezar', {}).then(function () { abrir(id); }).catch(error); };
      // La nota se guarda sola al salir del cuadro
      q('#mt-texto').onchange = function () {
        var campo = this, texto = campo.value.trim();
        if (!texto) return;
        campo.value = '';
        api('/' + id + '/nota', { texto: texto }).then(function () {
          var n = document.createElement('div');
          n.className = 'mt-nota';
          n.innerHTML = esc(texto) + '<small>Guardada</small>';
          campo.parentNode.insertBefore(n, campo);
        }).catch(function (e) { campo.value = texto; error(e); });
      };
      q('#mt-pedir').onclick = pedirMaterial;
      q('#mt-foto').onchange = function () {
        var f = this.files[0];
        if (!f) return;
        error({ message: 'Subiendo la foto…' });
        reducir(f).then(function (blob) {
          var fd = new FormData(); fd.append('foto', blob, 'foto.jpg');
          return api('/' + id + '/foto', fd);
        }).then(function () { abrir(id); }).catch(error);
      };
      q('#mt-material').onclick = material;
      q('#mt-terminar').onclick = terminar;
    }).catch(error);
  }

  // Las fotos del móvil pesan mucho: se suben a 1600 px como máximo
  function reducir(archivo) {
    return createImageBitmap(archivo).then(function (im) {
      var f = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * f); c.height = Math.round(im.height * f);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.85); });
    });
  }

  function material() {
    var volver = function () { abrir(vista); };
    fetch('/api/almacen').then(function (r) { return r.json(); }).then(function (d) {
      var sin = function (s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
      var arts = (d.articulos || []).filter(function (a) { return a.stock > 0 && a.activo !== false; });
      pintar('<h2>Coger material</h2><input id="mt-buscar" placeholder="🔍 Buscar…"><div id="mt-arts"></div>', volver);
      var buscar = caja.querySelector('#mt-buscar');
      var ver = function () {
        var p = sin(buscar.value).split(/\s+/);
        caja.querySelector('#mt-arts').innerHTML = arts.filter(function (a) { return p.every(function (x) { return sin(a.articulo).indexOf(x) !== -1; }); }).map(function (a) {
          return '<button class="mt-art" data-id="' + a.id + '">' + (a.foto ? '<img src="' + esc(a.foto) + '" data-recortar>' : '<i>📦</i>') + '<b>' + esc(a.articulo) + '</b><small>quedan ' + a.stock + '</small></button>';
        }).join('');
        caja.querySelectorAll('.mt-art').forEach(function (b) { b.onclick = function () { cuantas(arts.filter(function (a) { return String(a.id) === b.dataset.id; })[0]); }; });
      };
      buscar.oninput = ver; ver();
    }).catch(error);
  }
  function cuantas(a) {
    var n = 1;
    pintar('<h2>' + esc(a.articulo) + '</h2><p>¿Cuántas? (quedan ' + a.stock + ')</p><div class="mt-cuantas"><button id="mt-menos">−</button><b id="mt-n">1</b><button id="mt-mas">+</button></div><button class="mt-grande oscuro" id="mt-coger">Coger</button>', material);
    var poner = function (v) { n = Math.max(1, Math.min(a.stock, v)); caja.querySelector('#mt-n').textContent = n; };
    poner(1);
    caja.querySelector('#mt-menos').onclick = function () { poner(n - 1); };
    caja.querySelector('#mt-mas').onclick = function () { poner(n + 1); };
    caja.querySelector('#mt-coger').onclick = function () {
      this.disabled = true;
      var b = this;
      api('/' + vista + '/material', { articulo_id: a.id, cantidad: n }).then(function () { abrir(vista); }).catch(function (e) { b.disabled = false; error(e); });
    };
  }

  function terminar() {
    var min = datos.minutos || 0;
    if (!(min > 0 && min <= 600)) min = 30;
    var texto = function (m) { return m >= 60 && m % 60 === 0 ? m / 60 + ' h' : m + ' min'; };
    var opciones = [min, min === 60 ? 120 : 60];
    var desde = datos.inicio ? 'Empezada ' + new Date(datos.inicio).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) + ' · llevan ' + datos.minutos + ' min' : '';
    pintar('<h2>Terminar tarea</h2>' + (desde ? '<p class="mt-gris">' + desde + '</p>' : '') + '<h3>¿Tiempo correcto?</h3><div class="mt-chips" id="mt-min">' +
      opciones.map(function (m, i) { return '<button data-v="' + m + '" class="' + (i ? '' : 'on') + '">' + texto(m) + '</button>'; }).join('') +
      '<button id="mt-mas-tiempo">Otro</button></div><input id="mt-otro" inputmode="numeric" placeholder="Escribe los minutos" hidden>' +
      '<h3>¿Qué se ha hecho?</h3><textarea id="mt-hizo"></textarea>' +
      (compartida ? '<h3>Tu PIN</h3><input id="mt-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off">' : '') +
      '<button class="mt-grande oscuro" id="mt-fin">✓ Tarea resuelta</button>', function () { abrir(vista); });
    var otro = caja.querySelector('#mt-otro');
    caja.querySelectorAll('#mt-min button').forEach(function (b) {
      b.onclick = function () {
        caja.querySelectorAll('#mt-min button').forEach(function (x) { x.classList.toggle('on', x === b); });
        otro.hidden = b.id !== 'mt-mas-tiempo';
        if (!otro.hidden) otro.focus();
      };
    });
    caja.querySelector('#mt-fin').onclick = function () {
      var b = this, m = caja.querySelector('#mt-min .on'), pin = caja.querySelector('#mt-pin');
      b.disabled = true;
      api('/' + vista + '/terminar', {
        quien: quien[vista], minutos: m.id === 'mt-mas-tiempo' ? otro.value : m.dataset.v,
        resolucion: caja.querySelector('#mt-hizo').value, pin: pin ? pin.value : undefined
      }).then(function () { delete quien[vista]; lista(); }).catch(function (e) { b.disabled = false; error(e); });
    };
  }

  window.abrirMisTareas = function () {
    if (caja) return;
    if (!document.getElementById('mt-estilo')) {
      var st = document.createElement('style');
      st.id = 'mt-estilo';
      var B = 'html body #mis-tareas ';
      st.textContent = '#mis-tareas{position:fixed;inset:0;z-index:39;overflow:auto;background:#ece8e0;color:#1d1b18;font:18px Arial,sans-serif;text-align:left}' +
        B + '*{box-sizing:border-box;font-family:inherit}' + B + 'header{padding:12px 16px}' + B + 'header button{border:0;background:#fff;color:#1d1b18;border-radius:12px;padding:12px 18px;font-size:17px;font-weight:700}' +
        B + 'main{max-width:600px;margin:0 auto 24px;padding:22px;background:#fff;border-radius:22px;box-shadow:0 8px 24px #0002}' + B + 'h2{font-size:26px;margin:4px 0 12px}' + B + 'h3{font-size:18px;font-weight:400;margin:20px 0 8px}' +
        B + 'button,' + B + 'label.mt-grande{cursor:pointer;color:#1d1b18}' +
        B + '.mt-tarea,' + B + '.mt-grande{display:block;width:100%;margin:10px 0;padding:18px;border:2px solid #d9d2c4;border-radius:16px;background:#fff;font-size:19px;font-weight:700;text-align:center}' +
        B + '.mt-tarea{text-align:left}' + B + '.mt-tarea:nth-of-type(2){border-color:#1d1b18;background:#f6f3ec}' + B + '.mt-grande.pedir{background:#c08a2e;border-color:#c08a2e;color:#10213f}' + B + '.mt-tarea small{display:block;margin-top:4px;font-weight:400;color:#6b665c}' +
        B + '.verde{background:#2e6b4a;border-color:#2e6b4a;color:#fff}' + B + '.oscuro{background:#1d1b18;border-color:#1d1b18;color:#fff}' + B + 'button:disabled{opacity:.5}' +
        B + 'input,' + B + 'textarea{width:100%;padding:14px;border:2px solid #d9d2c4;border-radius:12px;background:#fff;color:#1d1b18;font-size:18px}' + B + 'textarea{min-height:90px}' +
        B + '.mt-fila{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #ddd}' + B + '.mt-curso{font-weight:700;color:#2e6b4a}' +
        B + '.mt-nota{background:#fff;border-radius:12px;padding:10px 14px;margin:6px 0}' + B + '.mt-nota small{display:block;color:#6b665c;font-size:13px}' +
        B + '.mt-fotos{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}' + B + '.mt-fotos img{width:100px;height:100px;object-fit:cover;border-radius:12px}' +
        B + '.mt-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}' + B + '.mt-chips button{padding:14px 18px;border:2px solid #d9d2c4;border-radius:12px;background:#fff;font-size:17px;font-weight:700}' + B + '.mt-chips button.on{background:#1d1b18;border-color:#1d1b18;color:#fff}' +
        B + '#mt-arts{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:12px}' + B + '.mt-art{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px;border:2px solid #d9d2c4;border-radius:14px;background:#fff;font-size:15px}' + B + '.mt-art img{width:100%;height:110px;object-fit:contain}' + B + '.mt-art i{font-size:60px;font-style:normal;height:110px}' + B + '.mt-art small{color:#6b665c}' +
        B + '.mt-puntos{text-align:center;font-size:40px;letter-spacing:14px;margin:10px 0}' + B + '.mt-teclado{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-width:340px;margin:0 auto}' + B + '.mt-teclado button{padding:20px;border:0;border-radius:16px;background:#fff;font-size:28px;font-weight:700}' +
        B + '.mt-cuantas{display:flex;justify-content:center;align-items:center;gap:30px}' + B + '.mt-cuantas button{width:80px;height:80px;border:2px solid #d9d2c4;border-radius:18px;background:#fff;font-size:36px}' + B + '.mt-cuantas b{font-size:48px}' +
        B + '.mt-enlace{display:block;margin:6px auto 0;border:0;background:none;color:#6b665c;font-size:16px;text-decoration:underline}' + B + '.mt-gris{color:#6b665c;font-size:15px}' +
        B + '.mt-error{color:#b3261e;font-weight:700;text-align:center;margin-top:10px}';
      document.head.appendChild(st);
    }
    caja = document.createElement('div');
    caja.id = 'mis-tareas';
    document.body.appendChild(caja);
    pintar('<p>Cargando…</p>');
    // En la tablet compartida siempre se empieza por el PIN
    fetch('/api/sesion').then(function (r) { return r.json(); }).then(function (s) {
      var u = s.usuario || s;
      compartida = u.rol === 'Mantenimiento';
      if (!compartida) return lista();
      return api('/salir', {}).then(pantallaPin);
    }).catch(error);
  };
})();
