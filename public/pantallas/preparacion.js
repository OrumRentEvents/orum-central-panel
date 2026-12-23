// Preparación: la misma pantalla en el panel (sin iframe) y en la página suelta /preparacion.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("preparacion", "<div id=\"pin-screen\" style=\"display:none;\">\n  <div class=\"pin-box\">\n    <div class=\"pin-logo\">ORUM</div>\n    <div class=\"pin-subtitle\">Introduce tu PIN de acceso</div>\n    <div class=\"pin-dots\">\n      <div class=\"pin-dot\" id=\"d0\"></div>\n      <div class=\"pin-dot\" id=\"d1\"></div>\n      <div class=\"pin-dot\" id=\"d2\"></div>\n      <div class=\"pin-dot\" id=\"d3\"></div>\n    </div>\n    <div class=\"pin-error\" id=\"pin-error\"></div>\n    <div class=\"pin-keypad\" id=\"keypad\"></div>\n  </div>\n</div>\n\n<div id=\"app\" style=\"display:none;\">\n  <div class=\"app-header\">\n    <div class=\"app-header-top\">\n      <button class=\"btn-recargar\" id=\"btn-inicio\" style=\"display:none;margin-right:10px;\">&lsaquo; Inicio</button>\n      <h1 id=\"app-titulo\" style=\"flex:1;\">ORUM</h1>\n      <button class=\"btn-recargar\" id=\"btn-salir\" style=\"display:none;margin-right:8px;\">Salir</button>\n      <button class=\"btn-recargar\" id=\"btn-recargar\">Recargar</button>\n    </div>\n    <div class=\"ultima-actualizacion\" id=\"ultima-act\">Cargando...</div>\n    <div class=\"tabs\" id=\"tabs-container\"></div>\n  </div>\n  <div class=\"prep-layout\">\n    <aside class=\"zonas-col\"><div class=\"zonas\" id=\"zonas\"></div><div class=\"zonas-pie\" id=\"zonas-pie\"></div></aside>\n    <section class=\"prep-main\">\n      <div class=\"vistas\" id=\"vistas\"></div>\n      <div class=\"buscador-wrap\" id=\"buscador-wrap\" style=\"display:none;\">\n    <input type=\"text\" id=\"buscador\" placeholder=\"Buscar cliente o nº de proyecto...\">\n  </div>\n        <div id=\"app-body\"><div class=\"loading\">Cargando datos...</div></div>\n    </section>\n  </div>\n</div>\n\n<div id=\"modal-overlay\">\n  <div id=\"modal-box\">\n    <div class=\"modal-header\">\n      <div>\n        <div class=\"modal-numero\" id=\"modal-numero\"></div>\n        <div class=\"modal-titulo\" id=\"modal-titulo\"></div>\n      </div>\n      <button class=\"modal-close\" id=\"modal-close-btn\">X</button>\n    </div>\n    <div class=\"modal-body\" id=\"modal-body\"></div>\n  </div>\n</div>\n\n<!-- Lista de personas de cada zona (Logística y Dirección) -->\n<div id=\"personas-overlay\" class=\"quien-overlay-gen\">\n  <div class=\"quien-box-gen\">\n    <h3>Personas que preparan</h3>\n    <p>Salen en «¿Quién prepara?» de cada tablet. Nombre y apellido, con tilde.</p>\n    <div id=\"personas-zonas\"></div>\n    <div class=\"quien-acc\"><button class=\"ok\" id=\"personas-cerrar\">Cerrar</button></div>\n  </div>\n</div>\n\n<!-- ¿Quién ha preparado? Sale solo al marcar el último artículo de la zona -->\n<div id=\"quien-overlay\">\n  <div id=\"quien-box\">\n    <h3 id=\"quien-titulo\">¿Quién ha preparado el proyecto?</h3>\n    <p id=\"quien-sub\">Toca los nombres de quienes lo han preparado.</p>\n    <div class=\"quien-chips\" id=\"quien-chips\"></div>\n    <div class=\"quien-otro\">\n      <input type=\"text\" id=\"quien-otro-txt\" placeholder=\"Otra persona: nombre y apellido\">\n      <button class=\"btn-sec\" id=\"quien-otro-btn\">Añadir</button>\n    </div>\n    <div class=\"quien-acc\">\n      <button class=\"btn-sec\" id=\"quien-cancelar\">Más tarde</button>\n      <button class=\"ok\" id=\"quien-guardar\">Guardar</button>\n    </div>\n  </div>\n</div>\n\n<div id=\"toast\">Copiado</div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
var PINES = {
  '1111': { token: 'ORUMx2026Lav', nombre: 'Lavandería', tabs: ['lavanderia'] },
  '2222': { token: 'ORUMx2026Off', nombre: 'Office', tabs: ['office'] },
  '3333': { token: 'ORUMx2026Alm', nombre: 'Almacén', tabs: ['almacen'] }
};
var TAB_NOMBRES = { lavanderia: 'Lavandería', office: 'Office', almacen: 'Almacén' };
// Nombre en pantalla de las subpestañas (la clave interna sigue sin tilde)
var SUBTAB_NOMBRES = { 'Por dia': 'Por día', 'Logistica': 'Logística', 'Historico': 'Histórico' };
var TAB_SUBTABS = {
  lavanderia: ['Por proyecto', 'Por material', 'Por dia', 'Historico'],
  office: ['Por proyecto', 'Por material', 'Por dia', 'Historico'],
  almacen: ['Por proyecto', 'Por material', 'Por dia', 'Servicios', 'Logistica', 'Historico']
};
var CON_BUSCADOR = { 'Por proyecto': 'Buscar cliente o nº de proyecto...', 'Por material': 'Buscar material (p. ej. silla, mantel, copa)...', 'Por dia': 'Buscar material o cliente...', 'Historico': 'Buscar cliente o nº de proyecto (también pedidos antiguos)...' };
var ICONO_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>';
var diaElegido = null; // 'YYYY-MM-DD'

// Desde la app móvil (/movil) se entra con la sesión de la persona, sin estos
// PIN: Dirección y Logística ven las tres zonas; las tablets de Lavandería y
// Office (roles del mismo nombre) solo la suya. Los PIN de arriba siguen
// valiendo mientras se pasa todo el mundo a la app.
var TABS_POR_ROL = { Lavanderia: ['lavanderia'], Office: ['office'] };
var ROLES_TABLET = ['Lavanderia', 'Office'];
var CLAVE_DISPOSITIVO = 'orum_movil_dispositivo';

var pinActual = '';
var perfilActivo = null;
var tabActiva = null;
var subtabActiva = 'Por proyecto';
var datosCache = {};
var equipmentCache = {};
var filtroTexto = '';
var CONTENEDORES = []; // [{id, nombre}] — los manda el servidor
var PERSONAL = { lavanderia: [], office: [] }; // plantilla de cada zona, para "¿Quién ha preparado?"

function initKeypad() {
  var kp = document.getElementById('keypad');
  var keys = ['1','2','3','4','5','6','7','8','9','','0','del'];
  keys.forEach(function(k) {
    var btn = document.createElement('button');
    if (k === '') {
      btn.className = 'pin-key empty';
    } else if (k === 'del') {
      btn.className = 'pin-key delete';
      btn.textContent = '<<';
      btn.addEventListener('click', function() { pinBorrar(); });
    } else {
      btn.className = 'pin-key';
      btn.textContent = k;
      (function(num) {
        btn.addEventListener('click', function() { pinKey(num); });
      })(k);
    }
    kp.appendChild(btn);
  });
}

function pinKey(n) {
  if (pinActual.length >= 4) return;
  pinActual += n;
  actualizarDots(false);
  if (pinActual.length === 4) validarPin();
}

function pinBorrar() {
  pinActual = pinActual.slice(0, -1);
  document.getElementById('pin-error').textContent = '';
  actualizarDots(false);
}

function actualizarDots(error) {
  for (var i = 0; i < 4; i++) {
    var d = document.getElementById('d' + i);
    d.className = 'pin-dot';
    if (error) d.classList.add('error');
    else if (i < pinActual.length) d.classList.add('filled');
  }
}

function validarPin() {
  var perfil = PINES[pinActual];
  if (!perfil) {
    document.getElementById('pin-error').textContent = 'PIN incorrecto';
    actualizarDots(true);
    setTimeout(function() {
      pinActual = '';
      actualizarDots(false);
      document.getElementById('pin-error').textContent = '';
    }, 800);
    return;
  }
  perfilActivo = perfil;
  tabActiva = perfil.tabs[0];
  document.getElementById('pin-screen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('app-titulo').textContent = 'ORUM - ' + perfil.nombre;
  construirTabs();
  cargarDatos(tabActiva);
}

// Zonas (dic 2026, opción B del usuario): una tarjeta por departamento con su progreso
// del día y sus avisos sin ver. En el panel van en una columna a la izquierda; en el
// móvil, en una fila que se desliza. Quien solo tiene una zona (tablets) ve una barra
// grande con cómo va el día.
var ZONA_AVISO = { almacen: 'logistica', lavanderia: 'lavanderia', office: 'office' };
var AVISOS_ZONA = {};
function progresoZona(tab) {
  var d = datosCache[tab];
  if (!d) return null;
  var res = {}; (d.resumen_periodos || []).forEach(function(r) { res[r.periodo] = r; });
  var orden = d.orden_periodos || [];
  var per = orden.filter(function(x) { return res[x] && res[x].total > 0; })[0] || orden[0];
  var r = res[per] || { listos: 0, total: 0 };
  return { periodo: per, listos: r.listos, total: r.total };
}
function nombrePeriodo(x) { x = String(x || 'Hoy').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); }
function construirTabs() {
  document.getElementById('tabs-container').innerHTML = '';
  var cont = document.getElementById('zonas');
  var una = perfilActivo.tabs.length === 1;
  cont.classList.toggle('una', una);
  cont.innerHTML = perfilActivo.tabs.map(function(tab) {
    var pr = progresoZona(tab), av = AVISOS_ZONA[tab] || 0;
    var pct = pr && pr.total ? Math.round(pr.listos / pr.total * 100) : 0;
    var color = !pr || !pr.total ? '' : pr.listos === pr.total ? ' ok' : pct >= 50 ? ' medio' : ' bajo';
    var txt = !pr ? 'Cargando…' : !pr.total ? 'Nada pendiente' : una ? pr.listos + ' de ' + pr.total + ' listos' : nombrePeriodo(pr.periodo) + ' · ' + pr.listos + '/' + pr.total;
    var titulo = una ? (pr && pr.total ? nombrePeriodo(pr.periodo) : 'Hoy') : TAB_NOMBRES[tab];
    return '<button class="zona' + (!una && tab === tabActiva ? ' on' : '') + '" data-zona="' + tab + '"' + (una ? ' tabindex="-1"' : '') + '>' +
      '<span class="zona-cab"><b>' + esc(titulo) + '</b>' + (una ? '<span>' + txt + '</span>' : '') + '</span>' +
      '<span class="zona-barra' + color + '"><i style="width:' + pct + '%"></i></span>' +
      (una ? '' : '<span class="zona-pie">' + txt + '</span>') +
      (av ? '<span class="zona-avisos">' + av + (av === 1 ? ' aviso sin ver' : ' avisos sin ver') + '</span>' : '') +
      '</button>';
  }).join('');
}
document.getElementById('zonas').addEventListener('click', function(e) {
  var b = e.target.closest('[data-zona]');
  if (b && perfilActivo && perfilActivo.tabs.length > 1 && b.getAttribute('data-zona') !== tabActiva) cambiarTab(b.getAttribute('data-zona'));
});
function urlZona(tab) {
  return perfilActivo.sesion ? '/api/preparacion?vista=' + tab + '&t=' + Date.now() : '/api/preparacion-publica?token=' + perfilActivo.token + '&vista=' + tab + '&t=' + Date.now();
}
// El progreso de las otras zonas (solo quien ve varias)
function cargarOtrasZonas() {
  if (!perfilActivo || perfilActivo.tabs.length < 2) return;
  perfilActivo.tabs.forEach(function(tab) {
    if (tab === tabActiva) return;
    fetch(urlZona(tab)).then(function(r) { return r.ok ? r.json() : null; }).then(function(d) {
      if (!d || d.error || tab === tabActiva) return;
      datosCache[tab] = d;
      construirTabs();
    }).catch(function() {});
  });
}
// Avisos sin ver de cada zona (los mismos de la banda de avisos)
function contarAvisos() {
  if (!perfilActivo || !perfilActivo.sesion) return;
  fetch('/api/avisos?t=' + Date.now()).then(function(r) { return r.ok ? r.json() : null; }).then(function(d) {
    if (!d || !d.ok) return;
    AVISOS_ZONA = {};
    (d.proyectos || []).forEach(function(g) {
      (g.avisos || []).forEach(function(a) {
        if (a.visto_en) return;
        Object.keys(ZONA_AVISO).forEach(function(z) { if (ZONA_AVISO[z] === a.area) AVISOS_ZONA[z] = (AVISOS_ZONA[z] || 0) + 1; });
      });
    });
    construirTabs();
  }).catch(function() {});
}
// Al pulsar «Visto» en la banda, se actualiza el contador de la zona
document.addEventListener('click', function(e) { if (e.target.closest('[data-av-visto]')) setTimeout(contarAvisos, 1500); });

function cambiarTab(tab) {
  tabActiva = tab;
  ponerBarra();
  subtabActiva = 'Por proyecto';
  filtroTexto = '';
  var b = document.getElementById('buscador');
  if (b) b.value = '';
  construirTabs();
  if (datosCache[tab]) { guardarDatos(tab, datosCache[tab]); renderizar(datosCache[tab]); }
  else cargarDatos(tab);
}

function cargarDatos(tab) {
  ponerBarra();
  document.getElementById('app-body').innerHTML = '<div class="loading">Cargando...</div>';
  document.getElementById('buscador-wrap').style.display = 'none';
  var primera = !Object.keys(datosCache).length;
  fetch(urlZona(tab)).then(function(r) {
    // Sesión caducada (p. ej. tras publicar una versión nueva): se vuelve a entrar con la llave del dispositivo
    if (r.status === 401 && perfilActivo.sesion) { location.reload(); return new Promise(function() {}); }
    return r.json();
  }).then(function(data) {
    if (data.error) { document.getElementById('app-body').innerHTML = '<div class="loading">Error: ' + data.error + '</div>'; return; }
    guardarDatos(tab, data);
    renderizar(data);
    construirTabs();
    if (primera) { cargarOtrasZonas(); contarAvisos(); }
    document.getElementById('ultima-act').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-ES', {hour:'2-digit',minute:'2-digit'});
  }).catch(function() {
    document.getElementById('app-body').innerHTML = '<div class="loading">Error de conexión</div>';
  });
}

function recargar() { datosCache = {}; histCache = {}; cargarDatos(tabActiva); }
var buscadorAbierto = window.innerWidth >= 900; // en pantallas grandes el buscador está abierto

function renderizar(data) {
  // Vistas (Por proyecto, Por material…) como pestañas subrayadas; la lupa abre el buscador
  var v = '<div class="vistas-tabs">' + TAB_SUBTABS[tabActiva].map(function(st) {
    return '<button class="vista-btn' + (st === subtabActiva ? ' active' : '') + '" data-st="' + st + '">' + (SUBTAB_NOMBRES[st] || st) + '</button>';
  }).join('') + '</div>';
  if (CON_BUSCADOR[subtabActiva]) v += '<button class="btn-lupa' + (buscadorAbierto || filtroTexto ? ' on' : '') + '" id="btn-lupa" title="Buscar" aria-label="Buscar"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></button>';
  document.getElementById('vistas').innerHTML = v;
  var html = '';
  document.getElementById('buscador-wrap').style.display = CON_BUSCADOR[subtabActiva] && (buscadorAbierto || filtroTexto) ? 'block' : 'none';
  if (CON_BUSCADOR[subtabActiva]) document.getElementById('buscador').placeholder = CON_BUSCADOR[subtabActiva];
  if (subtabActiva === 'Por proyecto') html += renderPorProyecto(data);
  else if (subtabActiva === 'Por material') html += renderPorMaterial(data);
  else if (subtabActiva === 'Por dia') html += renderPorDia(data);
  else if (subtabActiva === 'Servicios') html += renderServicios(data);
  else if (subtabActiva === 'Logistica') html += renderLogistica(data);
  else if (subtabActiva === 'Historico') html += renderHistorico();
  document.getElementById('app-body').innerHTML = html;
}
document.getElementById('vistas').addEventListener('click', function(e) {
  var b = e.target.closest('[data-st]');
  if (b) return cambiarSubtab(b.getAttribute('data-st'));
  if (e.target.closest('#btn-lupa')) {
    buscadorAbierto = !(buscadorAbierto || filtroTexto);
    var inp = document.getElementById('buscador');
    if (!buscadorAbierto && filtroTexto) { filtroTexto = ''; inp.value = ''; }
    if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
    if (buscadorAbierto) inp.focus();
  }
});

function cambiarSubtab(st) {
  subtabActiva = st;
  filtroTexto = '';
  var b = document.getElementById('buscador');
  if (b) b.value = '';
  if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
}

function esListo(estado) {
  var e = (estado || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return ['returned','cargado','marbella','on location','controlado','preparado','ejecucion realizada','redondeado'].some(function(x) { return e.indexOf(x) !== -1; });
}

function estadoBadge(estado) {
  var e = (estado || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (['returned','cargado','marbella','on location','controlado','preparado','ejecucion realizada','redondeado'].some(function(x) { return e.indexOf(x) !== -1; }))
    return '<span class="badge-estado badge-listo">' + estado + '</span>';
  if (['pending','concept','inquiry'].some(function(x) { return e.indexOf(x) !== -1; }))
    return '<span class="badge-estado badge-warning">' + estado + '</span>';
  return '<span class="badge-estado badge-confirmado">' + estado + '</span>';
}

function renderPorProyecto(data) {
  var resumen = {};
  (data.resumen_periodos || []).forEach(function(r) { resumen[r.periodo] = r; });
  var html = '';
  (data.orden_periodos || []).forEach(function(periodo) {
    var r = resumen[periodo] || { listos: 0, total: 0 };
    var pp = data.por_proyecto[periodo] || { confirmado: [], preparado: [] };
    pp.confirmado.forEach(function(p) { p._listo = false; });
    pp.preparado.forEach(function(p) { p._listo = true; });
    var todos = pp.confirmado.concat(pp.preparado);
    if (filtroTexto) {
      todos = todos.filter(function(p) {
        return (p.cliente || '').toLowerCase().indexOf(filtroTexto) !== -1 || String(p.numero || '').indexOf(filtroTexto) !== -1;
      });
    }
    if (!filtroTexto && r.total === 0) return;
    if (filtroTexto && !todos.length) return;
    var pct = r.total > 0 ? Math.round((r.listos / r.total) * 100) : 0;
    html += '<div class="periodo-header">' + periodo + '</div>';
    if (!filtroTexto) html += '<div class="periodo-progress"><div class="progress-bar-bg"><div class="progress-bar-fill" style="width:' + pct + '%"></div></div><span class="progress-text">' + r.listos + '/' + r.total + '</span></div>';
    var porFecha = function(a, b) { return fechaOrden(a) .localeCompare(fechaOrden(b)); };
    var pend = todos.filter(function(p) { return !p._listo; }).sort(porFecha);
    var prep = todos.filter(function(p) { return p._listo; }).sort(porFecha);
    html += '<div class="columnas"><div><div class="col-titulo pend">Pendiente de preparar (' + pend.length + ')</div>' + (pend.map(tarjetaProyecto).join('') || '<div class="col-vacia">Nada pendiente</div>') + '</div>';
    html += '<div><div class="col-titulo prep">Preparado (' + prep.length + ')</div>' + (prep.map(tarjetaProyecto).join('') || '<div class="col-vacia">Nada preparado todavía</div>') + '</div></div>';
  });
  if (!html) return '<div class="loading">No hay proyectos</div>';
  return html;
}

// ── Histórico (incidencia #37): pedidos que ya salieron, por fecha de recogida,
// para comprobar las devoluciones. Solo consulta. Con búsqueda (2+ letras) el
// servidor busca en todos los pedidos antiguos.
var histCache = {};      // 'zona|búsqueda' -> respuesta
var histAbiertos = {};   // id de proyecto -> true/false (desplegado a mano)
var histCargando = {}, histTimer = null;
var NOMBRES_GRUPO_HIST = { 'VUELVE HOY': 'Vuelve hoy', 'VUELVE MAÑANA': 'Vuelve mañana', 'PRÓXIMOS DÍAS': 'Vuelve en los próximos días', 'VOLVIÓ AYER': 'Volvió ayer', 'ÚLTIMOS 7 DÍAS': 'Volvió en los últimos 7 días', 'HACE MÁS DE UNA SEMANA': 'Volvió hace más de una semana' };
function urlHistorico(tab, q) {
  var base = perfilActivo.sesion ? '/api/preparacion/historico?vista=' + tab : '/api/preparacion-publica/historico?token=' + perfilActivo.token + '&vista=' + tab;
  return base + '&q=' + encodeURIComponent(q) + '&t=' + Date.now();
}
function busquedaHistorico() { var q = (filtroTexto || '').trim(); return q.length >= 2 ? q : ''; }
function cargarHistorico(tab, q) {
  var k = tab + '|' + q;
  if (histCargando[k]) return;
  histCargando[k] = true;
  fetch(urlHistorico(tab, q)).then(function(r) { return r.json(); }).then(function(d) {
    histCargando[k] = false;
    d._t = Date.now();
    histCache[k] = d;
    if (tab === tabActiva && subtabActiva === 'Historico' && busquedaHistorico() === q) pintarHistorico();
  }).catch(function() { histCargando[k] = false; histCache[k] = { error: 'Error de conexión' }; if (subtabActiva === 'Historico') pintarHistorico(); });
}
function pintarHistorico() { if (subtabActiva === 'Historico') document.getElementById('app-body').innerHTML = renderHistorico(); }
function fechaCorta(f) { var p = String(f || '').split(' ')[0].split('/'); return p.length === 3 ? p[0] + '/' + p[1] : (f || ''); }
function renderHistorico() {
  var q = busquedaHistorico(), k = tabActiva + '|' + q, d = histCache[k];
  if (!d) {
    // Mientras se escribe se espera un momento antes de buscar en el servidor
    clearTimeout(histTimer);
    var tab = tabActiva;
    if (q) histTimer = setTimeout(function() { cargarHistorico(tab, q); }, 350); else cargarHistorico(tab, q);
    return '<div class="loading">' + (q ? 'Buscando…' : 'Cargando histórico…') + '</div>';
  }
  if (d.error) return '<div class="loading">Error: ' + esc(d.error) + '</div>';
  // Pasados 5 minutos se vuelve a pedir por detrás (se sigue viendo lo que había)
  if (d._t && Date.now() - d._t > 300000) cargarHistorico(tabActiva, q);
  var lista = d.proyectos || [];
  if (!lista.length) return '<div class="loading">' + (q ? 'No hay pedidos que coincidan con «' + esc(q) + '»' : 'No hay pedidos recientes') + '</div>';
  var h = '<div class="hist-info">' + (q ? d.total + ' pedido' + (d.total === 1 ? '' : 's') + ' encontrado' + (d.total === 1 ? '' : 's') + (d.total > lista.length ? ' (se ven los ' + lista.length + ' más recientes)' : '')
    : 'Pedidos que ya salieron, según cuándo vuelven. Busca por cliente o nº para ver pedidos más antiguos.') + '</div>';
  (d.grupos || []).forEach(function(g) {
    var delGrupo = lista.filter(function(p) { return p.grupo === g; });
    if (!delGrupo.length) return;
    h += '<div class="periodo-header">' + esc(NOMBRES_GRUPO_HIST[g] || g) + ' (' + delGrupo.length + ')</div>';
    delGrupo.forEach(function(p) {
      var abierto = histAbiertos[p.id] !== undefined ? histAbiertos[p.id] : (p.dias === 0 || (q && lista.length <= 3));
      h += tarjetaHistorico(p, abierto, d.contenedores_office || CONTENEDORES);
    });
  });
  return h;
}
function contenedoresTexto(pz, catalogo) {
  var partes = [];
  Object.keys(pz || {}).forEach(function(z) {
    var c = (pz[z] && pz[z].contenedores) || {};
    (catalogo || []).forEach(function(t) { if (+c[t.id]) partes.push(t.nombre + ': ' + c[t.id]); });
  });
  return partes.join(' · ');
}
function tarjetaHistorico(p, abierto, catalogo) {
  var num = String(p.numero || ''), pz = p.prep_zona || {};
  var vuelta = (p.dias >= 0 ? 'Vuelve ' : 'Volvió ') + fechaCorta(p.recogida_fecha);
  var h = '<div class="hist-card' + (abierto ? ' abierta' : '') + '" data-hist="' + esc(p.id) + '">';
  h += '<div class="hist-top"><span class="card-numero">#' + esc(num) + '</span><button class="copy-btn" data-num="' + esc(num) + '">copiar</button>';
  h += '<span class="hist-fechas">Salió ' + esc(fechaCorta(p.entrega_fecha)) + ' · ' + esc(vuelta) + (p.recogida_hora ? ' ' + esc(p.recogida_hora) : '') + '</span></div>';
  h += '<div class="card-cliente">' + esc(p.cliente || '-') + '</div>';
  var nArt = p.lineas.length, cont = contenedoresTexto(pz, catalogo);
  if (!abierto) {
    h += '<div class="hist-resumen">' + nArt + ' artículo' + (nArt === 1 ? '' : 's') + (cont ? ' · ' + esc(cont) : '') + ' · ver detalle ›</div>';
  } else {
    var fam = null;
    h += '<table class="hist-tabla">';
    p.lineas.forEach(function(l) {
      if (!zonaActual() && l.familia !== fam) { fam = l.familia; h += '<tr class="hist-fam"><td colspan="2">' + esc(fam) + '</td></tr>'; }
      h += '<tr><td>' + esc(l.articulo) + '</td><td class="hist-cant">' + esc(l.cantidad) + '</td></tr>';
    });
    h += '</table>';
    if (cont) h += '<div class="hist-cont">' + esc(cont) + '</div>';
  }
  h += quienTexto(p) + '</div>';
  return h;
}
function alternarHistorico(id) {
  var d = histCache[tabActiva + '|' + busquedaHistorico()];
  var p = d && (d.proyectos || []).filter(function(x) { return String(x.id) === String(id); })[0];
  if (!p) return;
  var q = busquedaHistorico(), lista = d.proyectos || [];
  var abierto = histAbiertos[p.id] !== undefined ? histAbiertos[p.id] : (p.dias === 0 || (q && lista.length <= 3));
  histAbiertos[p.id] = !abierto;
  pintarHistorico();
}

function fechaOrden(p) { return (p.fecha_entrega || '').split('/').reverse().join('-') + ' ' + (p.entrega_hora || ''); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function tarjetaProyecto(p) {
  var num = String(p.numero || '');
  var pid = JSON.stringify(p).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  var h = '<div class="proyecto-card' + (p._listo ? ' listo' : '') + '" data-p="' + pid + '">';
  h += '<div class="card-top"><div style="flex:1">';
  h += '<div class="card-numero-wrap"><span class="card-numero">#' + num + '</span>';
  h += '<button class="copy-btn" data-num="' + num + '">copiar</button></div>';
  h += '<div class="card-cliente">' + esc(p.cliente || '-') + '</div>';
  h += '</div>' + (p.zona_preparada ? '<span class="badge-estado badge-listo">Preparado</span>' : estadoBadge(p.estado)) + '</div>';
  h += '<div class="card-meta">';
  if (p.fecha_entrega) h += '<span>Fecha: ' + p.fecha_entrega + (p.entrega_hora ? ' ' + p.entrega_hora : '') + '</span>';
  if (p.localizacion) h += '<span>Loc: ' + esc(p.localizacion) + '</span>';
  if (p.notas && p.notas.length) h += '<span class="notas-chip" title="Notas">💬 ' + p.notas.length + '</span>';
  if (zonaActual() && p.zona_total) h += '<span class="zona-prog' + (p.zona_preparada ? ' ok' : '') + '">' + p.zona_marcados + '/' + p.zona_total + ' marcados</span>';
  h += '</div>' + zonasTexto(p) + quienTexto(p) + '</div>';
  return h;
}

// "Preparado por ..." en la tarjeta (en Almacén, de cada zona)
function quienTexto(p) {
  var pz = p.prep_zona || {}, partes = [];
  (zonaActual() ? [zonaActual()] : ['lavanderia', 'office']).forEach(function(z) {
    var n = (pz[z] && pz[z].preparadores) || [];
    // Mientras no se ha cerrado la zona, se ve quién lo está preparando
    if (!n.length && pz[z] && pz[z].preparando) n = [pz[z].preparando + ' (preparando)'];
    if (n.length) partes.push((zonaActual() ? '' : TAB_NOMBRES[z] + ': ') + n.join(', '));
  });
  return partes.length ? '<div class="card-quien">' + esc(partes.join(' · ')) + '</div>' : '';
}

// En Almacén: cómo van Lavandería y Office con ese proyecto
function zonasTexto(p) {
  if (zonaActual() || !p.zonas) return '';
  var partes = [];
  ['lavanderia', 'office'].forEach(function(z) {
    var pr = p.zonas[z];
    if (!pr || !pr.total) return;
    var ok = pr.marcados === pr.total;
    partes.push('<span class="zona-chip' + (ok ? ' ok' : pr.marcados ? ' parcial' : '') + '">' + TAB_NOMBRES[z] + ' ' + (ok ? '✓ ' : '') + pr.marcados + '/' + pr.total + '</span>');
  });
  return partes.length ? '<div class="zona-chips">' + partes.join('') + '</div>' : '';
}

// ── Checks por artículo (Lavandería y Office) ──
function zonaActual() { return (tabActiva === 'lavanderia' || tabActiva === 'office') ? tabActiva : null; }
function puedeMarcar() {
  if (!zonaActual() || !perfilActivo || !perfilActivo.sesion) return false;
  var propia = TABS_POR_ROL[perfilActivo.rol];
  return propia ? propia[0] === tabActiva : ['Direccion', 'Logistica'].indexOf(perfilActivo.rol) !== -1;
}
function botonCheck(pid, articulo, check) {
  if (!check) return '';
  if (!zonaActual()) return '<span class="chk solo-ver' + (check.marcado ? ' on' : '') + '" title="' + (check.marcado ? 'Preparado en ' : 'Pendiente en ') + TAB_NOMBRES[check.zona] + '">' + ICONO_CHECK + '</span>';
  var on = check.marcado;
  var attrs = puedeMarcar() ? ' data-chk="1" data-pid="' + esc(pid) + '" data-art="' + esc(articulo) + '" data-on="' + (on ? 1 : 0) + '"' : '';
  return '<button class="chk' + (on ? ' on' : '') + (puedeMarcar() ? '' : ' solo-ver') + '"' + attrs + ' aria-label="' + (on ? 'Preparado' : 'Marcar como preparado') + '">' + ICONO_CHECK + '</button>';
}
function textoCheck(check) {
  if (!check) return '';
  if (check.marcado && check.usuario) {
    var h = check.marcado_en ? new Date(check.marcado_en).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return '<span class="quien">' + esc(check.usuario) + (h ? ' · ' + h : '') + '</span>';
  }
  if (check.cambio) return '<span class="aviso-cambio">Cantidad cambiada en Rentman: ' + check.cambio.antes + ' → ' + check.cambio.ahora + '. Vuelve a marcar</span>';
  return '';
}
var proyectoModal = null;
// La tablet entra con un usuario compartido. Cada proyecto guarda (en el servidor,
// sql/preparacion_zona.sql) quién lo está preparando en esa zona: se elige una vez
// y se queda, aunque se cierre la ficha o se abra en otra tablet, hasta que alguien
// pulse «Cambiar». Pueden ser varias personas a la vez; lo que se marque en ese
// proyecto va a nombre de todas («Juan Morales, Jorge Cuesta»).
function personaProyecto(p, zona) { return (p && datosZona(p, zona).preparando) || ''; }
function personasProyecto(p, zona) { return personaProyecto(p, zona).split(', ').filter(Boolean); }
function elegirPersona(p, zona, despues) {
  abrirQuien(p, zona, { equipo: true, despues: function(nombres) {
    guardarZona(p.id, zona, { preparando: nombres }).then(function() {
      if (proyectoModal) abrirModal(proyectoModal); else if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
      if (despues) despues();
    }).catch(function(err) { mostrarToast(err.message); });
  } });
}

function marcarArticulo(btn) {
  if (btn.classList.contains('guardando')) return;
  var marcado = btn.getAttribute('data-on') !== '1';
  var pid = btn.getAttribute('data-pid'), art = btn.getAttribute('data-art');
  var proyecto = proyectoModal && String(proyectoModal.id) === String(pid) ? proyectoModal : buscarProyecto(pid);
  var persona = personaProyecto(proyecto, tabActiva);
  // Proyecto sin persona todavía: primero se pregunta quién lo prepara y luego se marca
  if (marcado && !persona && proyecto) { elegirPersona(proyecto, tabActiva, function() { marcarArticulo(btn); }); return; }
  btn.classList.add('guardando');
  fetch('/api/preparacion/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proyecto_id: pid, area: tabActiva, articulo: art, marcado: marcado, persona: persona }) })
    .then(function(r) { return r.json().then(function(d) { d._ok = r.ok; return d; }); })
    .then(function(d) {
      btn.classList.remove('guardando');
      if (!d._ok || d.error) { mostrarToast(d.error || 'No se ha podido guardar'); return; }
      // Se aplica en lo que ya hay en pantalla y se recargan los datos en segundo plano
      aplicarCheckLocal(pid, art, d.check);
      if (proyectoModal) abrirModal(proyectoModal);
      else if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
      mostrarToast(marcado ? 'Marcado como preparado' : 'Desmarcado');
      // Último artículo de la zona: se pregunta quién lo ha preparado (si nadie lo ha dicho aún)
      if (marcado && proyecto && zonaCompletaLocal(pid, tabActiva) && !preparadoresDe(proyecto, tabActiva).length) abrirQuien(proyecto, tabActiva);
      recargarSilencioso();
    })
    .catch(function() { btn.classList.remove('guardando'); mostrarToast('Sin conexión'); });
}
function aplicarCheckLocal(pid, art, check) {
  var d = datosCache[tabActiva];
  if (!d) return;
  (equipmentCache[String(pid)] || []).forEach(function(e) { if (e.articulo === art) e.check = check; });
  (d.lineas_dia || []).forEach(function(l) { if (String(l.proyecto_id) === String(pid) && l.articulo === art) l.check = check; });
  (d.por_material || []).forEach(function(f) { f.articulos.forEach(function(a) { if (a.articulo === art) a.detalle.forEach(function(x) { if (String(x.proyecto_id) === String(pid)) x.check = check; }); }); });
}
function recargarSilencioso() {
  var tab = tabActiva;
  fetch(urlZona(tab)).then(function(r) { return r.ok ? r.json() : null; }).then(function(data) {
    if (!data || data.error || tab !== tabActiva) return;
    guardarDatos(tab, data);
    // No se repinta con el detalle de un proyecto abierto ni mientras se escribe en el buscador
    if (!proyectoModal && document.activeElement !== document.getElementById('buscador') && document.activeElement !== document.getElementById('dia-input')) renderizar(data);
    else if (proyectoModal && !document.activeElement.matches('#nota-txt, #nota-edit-txt, #cont-cant, #cont-tipo') && notaEditando === null) {
      var todos = [];
      (data.orden_periodos || []).forEach(function(per) { var pp = data.por_proyecto[per]; if (pp) todos = todos.concat(pp.confirmado, pp.preparado); });
      var nuevo = todos.filter(function(p) { return String(p.id) === String(proyectoModal.id); })[0];
      if (nuevo) { proyectoModal = nuevo; abrirModal(nuevo); }
    }
    construirTabs();
    document.getElementById('ultima-act').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-ES', {hour:'2-digit',minute:'2-digit'});
  }).catch(function() {});
  cargarOtrasZonas(); contarAvisos();
}
function guardarDatos(tab, data) {
  datosCache[tab] = data;
  if (data.contenedores_office) CONTENEDORES = data.contenedores_office;
  if (data.personal) PERSONAL = data.personal;
  equipmentCache = {};
  (data.equipment_detalle || []).forEach(function(e) {
    var pid = String(e.proyecto_id);
    if (!equipmentCache[pid]) equipmentCache[pid] = [];
    equipmentCache[pid].push(e);
  });
}

// ── Notas por proyecto (las ven todas las zonas) ──
var ZONA_NOTA = { almacen: 'Almacén', lavanderia: 'Lavandería', office: 'Office' };
var notaEditando = null;
function htmlNotas(p) {
  var notas = p.notas || [];
  var h = '<div class="modal-seccion">Notas' + (notas.length ? ' (' + notas.length + ')' : '') + '</div><div class="notas-lista">';
  notas.forEach(function(n) {
    var mia = perfilActivo && perfilActivo.sesion && n.usuario === perfilActivo.usuario;
    var puedeBorrar = mia || (perfilActivo && ['Direccion', 'Logistica'].indexOf(perfilActivo.rol) !== -1);
    var cuando = new Date(n.creado_en).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    h += '<div class="nota"><div class="nota-cab"><b>' + esc(n.autor) + '</b><span class="zona">' + (ZONA_NOTA[n.zona] || n.zona) + '</span><span>' + cuando + (n.editado_en ? ' · editada' : '') + '</span>' +
      '<span class="acc">' + (mia ? '<button data-nota-editar="' + n.id + '">Editar</button>' : '') + (puedeBorrar ? '<button data-nota-borrar="' + n.id + '">Borrar</button>' : '') + '</span></div>';
    h += notaEditando === n.id
      ? '<div class="nota-nueva"><textarea id="nota-edit-txt" maxlength="1000">' + esc(n.texto) + '</textarea><button data-nota-guardar="' + n.id + '">Guardar</button></div>'
      : '<div class="nota-texto">' + esc(n.texto) + '</div>';
    h += '</div>';
  });
  h += '</div>';
  if (perfilActivo && perfilActivo.sesion) h += '<div class="nota-nueva"><textarea id="nota-txt" maxlength="1000" placeholder="Escribe un aviso para los demás…"></textarea><button data-nota-nueva="' + p.id + '">Añadir</button></div>';
  return h;
}
function peticionNota(metodo, url, cuerpo) {
  return fetch(url, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    .then(function(r) { return r.json().catch(function() { return {}; }).then(function(d) { if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status); return d; }); });
}
function accionNota(el) {
  if (!proyectoModal) return;
  var p = proyectoModal;
  var listo = function(msg) { notaEditando = null; mostrarToast(msg); abrirModal(p); recargarSilencioso(); };
  var fallo = function(e) { el.disabled = false; mostrarToast(e.message); };
  if (el.hasAttribute('data-nota-nueva')) {
    var txt = document.getElementById('nota-txt').value.trim();
    if (!txt) return;
    el.disabled = true;
    peticionNota('POST', '/api/preparacion/notas', { proyecto_id: p.id, texto: txt, zona: tabActiva })
      .then(function(d) { p.notas = (p.notas || []).concat(d.nota); listo('Nota guardada'); }).catch(fallo);
  } else if (el.hasAttribute('data-nota-editar')) {
    notaEditando = Number(el.getAttribute('data-nota-editar')); abrirModal(p);
  } else if (el.hasAttribute('data-nota-guardar')) {
    var id = Number(el.getAttribute('data-nota-guardar')), nuevo = document.getElementById('nota-edit-txt').value.trim();
    if (!nuevo) return;
    el.disabled = true;
    peticionNota('PUT', '/api/preparacion/notas/' + id, { texto: nuevo })
      .then(function() { p.notas.forEach(function(n) { if (n.id === id) { n.texto = nuevo; n.editado_en = new Date().toISOString(); } }); listo('Nota guardada'); }).catch(fallo);
  } else if (el.hasAttribute('data-nota-borrar')) {
    var idb = Number(el.getAttribute('data-nota-borrar'));
    if (!confirm('¿Borrar esta nota?')) return;
    peticionNota('DELETE', '/api/preparacion/notas/' + idb)
      .then(function() { p.notas = p.notas.filter(function(n) { return n.id !== idb; }); listo('Nota borrada'); }).catch(fallo);
  }
}

// ── Por día: el material de un día concreto, agrupado por familia ──
function isoDia(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function sumarDias(iso, n) { var p = iso.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return isoDia(d); }
function renderPorDia(data) {
  var hoy = isoDia(new Date());
  if (!diaElegido) diaElegido = sumarDias(hoy, 1);
  var min = sumarDias(hoy, -3), max = sumarDias(hoy, 30);
  var p = diaElegido.split('-');
  var nombre = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  var html = '<div class="dia-barra"><button data-dia="-1" aria-label="Día anterior">‹</button><input type="date" id="dia-input" value="' + diaElegido + '" min="' + min + '" max="' + max + '"><button data-dia="1" aria-label="Día siguiente">›</button></div>';
  html += '<div class="dia-rapidos">' + [['Hoy', hoy], ['Mañana', sumarDias(hoy, 1)], ['Pasado mañana', sumarDias(hoy, 2)]].map(function(x) { return '<button data-ir="' + x[1] + '"' + (x[1] === diaElegido ? ' class="active"' : '') + '>' + x[0] + '</button>'; }).join('') + '</div>';
  html += '<div class="dia-titulo">' + nombre.charAt(0).toUpperCase() + nombre.slice(1) + '</div>';
  var lineas = (data.lineas_dia || []).filter(function(l) { return l.dia === diaElegido; });
  if (filtroTexto) lineas = lineas.filter(function(l) { return (l.articulo + ' ' + l.familia + ' ' + l.cliente + ' ' + l.numero).toLowerCase().indexOf(filtroTexto) !== -1; });
  if (!lineas.length) return html + '<div class="loading">' + (filtroTexto ? 'Nada coincide ese día' : 'No sale material ese día') + '</div>';
  // familia → artículo → { total, proyectos }
  var fams = {};
  lineas.forEach(function(l) {
    var f = fams[l.familia] = fams[l.familia] || {};
    var a = f[l.articulo] = f[l.articulo] || { total: 0, proyectos: {} };
    a.total += l.cantidad;
    var pr = a.proyectos[l.proyecto_id] = a.proyectos[l.proyecto_id] || { numero: l.numero, cliente: l.cliente, hora: l.hora, cantidad: 0, check: l.check, proyecto_id: l.proyecto_id };
    pr.cantidad += l.cantidad;
  });
  Object.keys(fams).sort().forEach(function(fam, fi) {
    var arts = fams[fam];
    // Desplegadas desde el principio: se ve de un vistazo todo lo que sale ese día
    html += '<div class="familia-header" data-fi="d' + fi + '"><span class="familia-nombre">' + esc(fam) + '</span><span class="familia-chevron open" id="chev-d' + fi + '">v</span></div>';
    html += '<div class="familia-body open" id="fam-d' + fi + '">';
    Object.keys(arts).sort().forEach(function(art) {
      var a = arts[art];
      html += '<div class="articulo-row"><div class="articulo-top"><span class="articulo-nombre">' + esc(art) + '</span><span class="articulo-total">' + Math.round(a.total * 100) / 100 + '</span></div><div style="margin-top:4px;">';
      Object.keys(a.proyectos).map(function(k) { return a.proyectos[k]; }).sort(function(x, y) { return (x.hora || '').localeCompare(y.hora || ''); }).forEach(function(d) {
        var on = d.check && d.check.marcado;
        html += '<div class="articulo-proy-item' + (on ? ' on' : '') + '">' + botonCheck(d.proyecto_id, art, d.check) + '<span style="flex:1;">#' + d.numero + ' ' + esc(d.cliente || '') + textoCheck(d.check) + '</span><span style="color:#9a988f;font-size:11px;margin:0 8px;">' + esc(d.hora || '') + '</span><span style="font-weight:500;">x' + Math.round(d.cantidad * 100) / 100 + '</span></div>';
      });
      html += '</div></div>';
    });
    html += '</div>';
  });
  return html;
}

function renderPorMaterial(data) {
  var familias = data.por_material || [];
  if (!familias.length) return '<div class="loading">Sin artículos en este periodo</div>';
  var html = '';
  familias.forEach(function(f, fi) {
    // Con texto en el buscador: solo los artículos que coinciden (o toda la familia si coincide su nombre), desplegados
    var articulos = !filtroTexto || f.familia.toLowerCase().indexOf(filtroTexto) !== -1 ? f.articulos
      : f.articulos.filter(function(a) { return a.articulo.toLowerCase().indexOf(filtroTexto) !== -1; });
    if (!articulos.length) return;
    var abierta = filtroTexto ? ' open' : '';
    html += '<div class="familia-header" data-fi="' + fi + '"><span class="familia-nombre">' + esc(f.familia) + (filtroTexto ? ' <span style="color:#9a988f;font-weight:400;">(' + articulos.length + ')</span>' : '') + '</span><span class="familia-chevron' + abierta + '" id="chev-' + fi + '">v</span></div>';
    html += '<div class="familia-body' + abierta + '" id="fam-' + fi + '">';
    articulos.forEach(function(a) {
      html += '<div class="articulo-row"><div class="articulo-top"><span class="articulo-nombre">' + esc(a.articulo) + '</span><span class="articulo-total">' + a.total + '</span></div>';
      if (a.detalle && a.detalle.length) {
        var sorted = a.detalle.slice().sort(function(x, y) {
          var fx = x.fecha_entrega ? x.fecha_entrega.split('/').reverse().join('-') : '';
          var fy = y.fecha_entrega ? y.fecha_entrega.split('/').reverse().join('-') : '';
          return fx.localeCompare(fy);
        });
        html += '<div style="margin-top:4px;">';
        sorted.forEach(function(d) {
          var on = d.check && d.check.marcado;
          html += '<div class="articulo-proy-item' + (on ? ' on' : '') + '">' + botonCheck(d.proyecto_id, a.articulo, d.check) + '<span style="flex:1;">#' + d.proyecto_numero + ' ' + esc(d.cliente || '') + textoCheck(d.check) + '</span><span style="color:#9a988f;font-size:11px;margin:0 8px;">' + (d.fecha_entrega || '') + '</span><span style="font-weight:500;">x' + d.cantidad + '</span></div>';
        });
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div>';
  });
  if (!html) return '<div class="loading">Ningún material coincide con "' + esc(filtroTexto) + '"</div>';
  return html;
}

function renderServicios(data) {
  if (!data.servicios) return '<div class="loading">Sin datos de servicios</div>';
  var grupos = data.servicios.por_tipo || [];
  if (!grupos.length) return '<div class="loading">Sin servicios en los próximos 14 días</div>';
  var html = '';
  grupos.forEach(function(g) {
    html += '<div class="servicio-grupo"><div class="servicio-grupo-header">' + g.tipo + '</div>';
    g.items.forEach(function(s) {
      html += '<div class="servicio-item"><span style="flex:1;">' + (s.cliente || '#' + s.proyecto_numero) + '</span><span style="color:#6b6a64;font-size:12px;">' + (s.fecha_entrega || '') + '</span><span style="font-weight:500;margin-left:10px;">x' + s.cantidad + '</span></div>';
    });
    html += '</div>';
  });
  return html;
}

function renderLogistica(data) {
  if (!data.logistica) return '<div class="loading">Sin datos de logística</div>';
  var html = '';
  ['lavanderia', 'office'].forEach(function(sec) {
    var items = data.logistica[sec] || [];
    html += '<div class="logistica-seccion"><div class="logistica-titulo">' + TAB_NOMBRES[sec] + ' - ' + items.length + ' proyectos</div>';
    if (!items.length) {
      html += '<div class="proyecto-card" style="color:#6b6a64;font-size:13px;">Sin proyectos en los próximos 14 días</div>';
    } else {
      items.forEach(function(p) {
        // Al tocarla se abre la ficha con todo el material, lo preparado y quién lo ha preparado
        var pid = JSON.stringify(p).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        // Con material de Lavandería/Office manda lo marcado en las tablets; si no, el estado de Rentman
        var listo = p.zonas && Object.keys(p.zonas).length ? p.zona_preparada : esListo(p.estado);
        html += '<div class="proyecto-card' + (listo ? ' listo' : '') + '" data-p="' + pid + '">';
        html += '<div class="card-top"><div style="flex:1"><div class="card-numero-wrap"><span class="card-numero">#' + p.numero + '</span><button class="copy-btn" data-num="' + String(p.numero) + '">copiar</button></div><div class="card-cliente">' + esc(p.cliente || '-') + '</div></div>' + (p.zona_preparada ? '<span class="badge-estado badge-listo">Preparado</span>' : estadoBadge(p.estado)) + '</div>';
        if (p.fecha_entrega) html += '<div class="card-meta"><span>' + p.fecha_entrega + (p.entrega_hora ? ' ' + p.entrega_hora : '') + '</span>' + (p.notas && p.notas.length ? '<span class="notas-chip" title="Notas">💬 ' + p.notas.length + '</span>' : '') + '</div>';
        html += zonasTexto(p) + quienTexto(p) + '</div>';
      });
    }
    html += '</div>';
  });
  return html;
}

// ── Quién ha preparado y contenedores (por zona, sql/preparacion_zona.sql) ──
function buscarProyecto(pid) {
  var d = datosCache[tabActiva], todos = [];
  if (!d) return null;
  (d.orden_periodos || []).forEach(function(per) { var pp = d.por_proyecto[per]; if (pp) todos = todos.concat(pp.confirmado, pp.preparado); });
  if (d.logistica) todos = todos.concat(d.logistica.lavanderia || [], d.logistica.office || []);
  return todos.filter(function(p) { return String(p.id) === String(pid); })[0] || null;
}
function datosZona(p, zona) { return (p.prep_zona && p.prep_zona[zona]) || { preparadores: [], contenedores: {} }; }
function preparadoresDe(p, zona) { return datosZona(p, zona).preparadores || []; }
// Con lo que hay en pantalla (incluido lo que se acaba de marcar): ¿está todo marcado en esa zona?
function zonaCompletaLocal(pid, zona) {
  var lineas = (equipmentCache[String(pid)] || []).filter(function(e) { return e.check && e.check.zona === zona; });
  return lineas.length > 0 && lineas.every(function(e) { return e.check.marcado; });
}
function progresoLocal(pid, zona) {
  var porArt = {};
  (equipmentCache[String(pid)] || []).forEach(function(e) { if (e.check && e.check.zona === zona) porArt[e.articulo] = e.check.marcado; });
  var arts = Object.keys(porArt);
  return { total: arts.length, marcados: arts.filter(function(a) { return porArt[a]; }).length };
}
function textoContenedores(cont) {
  return CONTENEDORES.filter(function(c) { return cont && cont[c.id]; }).map(function(c) { return cont[c.id] + ' ' + c.nombre; }).join(', ');
}
// En la ficha: en Lavandería/Office, su zona (editable si la tablet es de esa zona);
// en Almacén (responsable), un resumen de cada zona que lleva material.
function htmlPrepZona(p) {
  var zonas = zonaActual() ? [zonaActual()] : ['lavanderia', 'office'];
  var h = '';
  zonas.forEach(function(z) {
    var pr = progresoLocal(p.id, z);
    if (!pr.total) return;
    var completa = pr.marcados === pr.total, dz = datosZona(p, z), nombres = dz.preparadores || [];
    var editable = zonaActual() === z && puedeMarcar();
    h += '<div class="prep-bloque">';
    h += '<div class="fila"><span class="zona-nom">' + TAB_NOMBRES[z] + '</span>' + (completa ? '<span class="zona-chip ok">✓ Preparado</span>' : '<span class="zona-chip' + (pr.marcados ? ' parcial' : '') + '">' + pr.marcados + '/' + pr.total + ' marcados</span>') + '</div>';
    if (nombres.length) h += '<div class="fila">Preparado por <span class="nombres">' + esc(nombres.join(', ')) + '</span>' + (editable ? ' <button class="btn-sec" data-quien="' + z + '">Cambiar</button>' : '') + '</div>';
    else if (completa) h += '<div class="fila"><span class="falta">Falta indicar quién lo ha preparado</span>' + (editable ? ' <button class="btn-sec" data-quien="' + z + '">Indicar</button>' : '') + '</div>';
    if (z === 'office' && CONTENEDORES.length) {
      var cont = dz.contenedores || {}, lineas = dz.contenedores_lineas || [];
      if (editable) {
        // Se apunta poco a poco (3 racks, luego 5, luego 15) y se van sumando debajo
        h += '<div class="fila" style="font-weight:600;">Contenedores</div>';
        h += '<div class="cont-form"><select id="cont-tipo" aria-label="Contenedor">' + CONTENEDORES.map(function(c) { return '<option value="' + c.id + '"' + (c.id === contTipoElegido ? ' selected' : '') + '>' + esc(c.nombre) + '</option>'; }).join('') + '</select>' +
          '<input type="number" id="cont-cant" inputmode="numeric" min="1" max="999" placeholder="Cantidad" aria-label="Cantidad">' +
          '<button class="btn-ok" data-cont-anadir="1">Añadir</button></div>';
        if (lineas.length) {
          h += '<div class="cont-lineas">' + lineas.map(function(l, i) {
            var hora = l.en ? new Date(l.en).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
            return '<div class="cont-linea"><b>+' + l.cantidad + '</b><span>' + esc(nombreContenedor(l.tipo)) + '</span><span class="cont-quien">' + esc([l.persona, hora].filter(Boolean).join(' · ')) + '</span><button data-cont-quitar="' + i + '" aria-label="Quitar esta anotación">✕</button></div>';
          }).join('') + '</div>';
        }
      }
      if (textoContenedores(cont)) h += '<div class="fila cont-total">Total: ' + esc(textoContenedores(cont)) + '</div>';
    }
    h += '</div>';
  });
  return h;
}

function guardarZona(pid, zona, cambios) {
  var cuerpo = Object.assign({ proyecto_id: pid, area: zona }, cambios);
  return fetch('/api/preparacion/zona', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    .then(function(r) { return r.json().then(function(d) { d._ok = r.ok; return d; }); })
    .then(function(d) {
      if (!d._ok || d.error) throw new Error(d.error || 'No se ha podido guardar');
      // Se apunta en todas las copias del proyecto que hay en pantalla
      [proyectoModal, buscarProyecto(pid)].forEach(function(p) {
        if (p && String(p.id) === String(pid)) { p.prep_zona = p.prep_zona || {}; p.prep_zona[zona] = d.zona; }
      });
      return d.zona;
    });
}

// Contenedores de Office: cada «Añadir» es una anotación que se suma al total
var contTipoElegido = null;
function nombreContenedor(id) { var c = CONTENEDORES.filter(function(x) { return x.id === id; })[0]; return c ? c.nombre : id; }
function anadirContenedor() {
  var p = proyectoModal;
  if (!p) return;
  var tipo = document.getElementById('cont-tipo').value, inp = document.getElementById('cont-cant');
  var cantidad = parseInt(inp.value, 10);
  if (!(cantidad >= 1 && cantidad <= 999)) { mostrarToast('Escribe una cantidad entre 1 y 999'); inp.focus(); return; }
  contTipoElegido = tipo;
  guardarZona(p.id, 'office', { anadir_contenedor: { tipo: tipo, cantidad: cantidad } })
    .then(function() { mostrarToast('Añadidos ' + cantidad + ' ' + nombreContenedor(tipo)); abrirModal(proyectoModal); })
    .catch(function(err) { mostrarToast(err.message); });
}
function quitarContenedor(i) {
  var p = proyectoModal, l = p && (datosZona(p, 'office').contenedores_lineas || [])[i];
  if (!l || !confirm('¿Quitar la anotación de ' + l.cantidad + ' ' + nombreContenedor(l.tipo) + '?')) return;
  guardarZona(p.id, 'office', { quitar_contenedor: i })
    .then(function() { mostrarToast('Anotación quitada'); abrirModal(proyectoModal); })
    .catch(function(err) { mostrarToast(err.message); });
}

// Ventana "¿Quién ha preparado?"
// opciones.equipo: elegir quién está preparando el proyecto (una o varias personas)
// y llamar a opciones.despues(nombres)
var quienCtx = null;
function abrirQuien(p, zona, opciones) {
  opciones = opciones || {};
  var elegidos;
  if (opciones.equipo) elegidos = personasProyecto(p, zona);
  else {
    elegidos = preparadoresDe(p, zona).slice();
    // Si aún no se ha dicho, se proponen los que han ido marcando los artículos
    if (!elegidos.length) (equipmentCache[String(p.id)] || []).forEach(function(e) {
      if (e.check && e.check.zona === zona && e.check.marcado && e.check.persona) e.check.persona.split(', ').forEach(function(n) { if (n && elegidos.indexOf(n) === -1) elegidos.push(n); });
    });
  }
  var lista = (PERSONAL[zona] || []).slice();
  elegidos.forEach(function(n) { if (lista.indexOf(n) === -1) lista.push(n); });
  quienCtx = { pid: p ? p.id : null, zona: zona, lista: lista, elegidos: elegidos, equipo: !!opciones.equipo, despues: opciones.despues };
  document.getElementById('quien-titulo').textContent = opciones.equipo ? '¿Quién prepara #' + p.numero + ' en ' + TAB_NOMBRES[zona] + '?' : '¿Quién ha preparado #' + p.numero + ' en ' + TAB_NOMBRES[zona] + '?';
  document.getElementById('quien-sub').textContent = opciones.equipo ? 'Toca tu nombre, o los de todos si lo preparáis entre varios. Se queda guardado en este proyecto hasta que alguien pulse «Cambiar».' : 'Toca los nombres de quienes lo han preparado.';
  document.getElementById('quien-guardar').textContent = 'Guardar';
  document.getElementById('quien-otro-txt').value = '';
  pintarQuien();
  document.getElementById('quien-overlay').classList.add('open');
}
function pintarQuien() {
  var c = quienCtx;
  document.getElementById('quien-chips').innerHTML = c.lista.map(function(n, i) {
    return '<button class="quien-chip' + (c.elegidos.indexOf(n) !== -1 ? ' on' : '') + '" data-quien-i="' + i + '">' + esc(n) + '</button>';
  }).join('') || '<p>No hay nadie en la lista: escribe el nombre abajo.</p>';
  document.getElementById('quien-guardar').disabled = !c.elegidos.length;
}
function cerrarQuien() { quienCtx = null; document.getElementById('quien-overlay').classList.remove('open'); }
document.getElementById('quien-chips').addEventListener('click', function(e) {
  var b = e.target.closest('[data-quien-i]');
  if (!b || !quienCtx) return;
  var n = quienCtx.lista[+b.getAttribute('data-quien-i')], i = quienCtx.elegidos.indexOf(n);
  if (i === -1) quienCtx.elegidos.push(n); else quienCtx.elegidos.splice(i, 1);
  pintarQuien();
});
document.getElementById('quien-otro-btn').addEventListener('click', function() {
  var inp = document.getElementById('quien-otro-txt'), n = inp.value.trim().replace(/\s+/g, ' ');
  if (!n || !quienCtx) return;
  if (n.split(' ').length < 2) { mostrarToast('Escribe nombre y apellido'); return; }
  if (quienCtx.lista.indexOf(n) === -1) quienCtx.lista.push(n);
  if (quienCtx.elegidos.indexOf(n) === -1) quienCtx.elegidos.push(n);
  inp.value = '';
  pintarQuien();
});
document.getElementById('quien-cancelar').addEventListener('click', cerrarQuien);
document.getElementById('quien-guardar').addEventListener('click', function() {
  var c = quienCtx, btn = this;
  if (!c || !c.elegidos.length) return;
  if (c.equipo) { cerrarQuien(); if (c.despues) c.despues(c.elegidos.slice()); return; }
  btn.disabled = true;
  guardarZona(c.pid, c.zona, { preparadores: c.elegidos }).then(function() {
    btn.disabled = false;
    cerrarQuien();
    mostrarToast('Guardado quién lo ha preparado');
    if (proyectoModal) abrirModal(proyectoModal); else if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
  }).catch(function(err) { btn.disabled = false; mostrarToast(err.message); });
});

// Material de la ficha: por zona (en Almacén: Office, Lavandería y el resto) y,
// dentro, por familia con su avance y quién la ha preparado.
function htmlMaterial(p, items) {
  var grupos = {};
  items.forEach(function(e) {
    var z = e.check ? e.check.zona : 'otros', fam = e.familia || 'Sin familia';
    var g = grupos[z] = grupos[z] || {}, f = g[fam] = g[fam] || {};
    // Un artículo puede venir en varias líneas (subproyectos): una fila por artículo con la suma
    var a = f[e.articulo] = f[e.articulo] || { articulo: e.articulo, cantidad: 0, check: e.check };
    a.cantidad += e.cantidad || 0;
  });
  var zonas = ['office', 'lavanderia', 'otros'].filter(function(z) { return grupos[z]; });
  var h = '';
  zonas.forEach(function(z) {
    if (zonas.length > 1) h += '<div class="mat-zona">' + (z === 'otros' ? 'Resto del material' : TAB_NOMBRES[z]) + '</div>';
    Object.keys(grupos[z]).sort(function(a, b) { return a.localeCompare(b, 'es'); }).forEach(function(fam) {
      var arts = Object.keys(grupos[z][fam]).map(function(k) { return grupos[z][fam][k]; })
        .sort(function(a, b) { return String(a.articulo || '').localeCompare(String(b.articulo || ''), 'es'); });
      var conCheck = arts.filter(function(a) { return a.check; });
      var hechos = conCheck.filter(function(a) { return a.check.marcado; });
      var nombres = [];
      hechos.forEach(function(a) { if (a.check.usuario && nombres.indexOf(a.check.usuario) === -1) nombres.push(a.check.usuario); });
      h += '<div class="fam-bloque"><div class="fam-cab"><span class="fam-nom">' + esc(fam) + '</span>';
      if (conCheck.length) h += '<span class="zona-chip' + (hechos.length === conCheck.length ? ' ok' : hechos.length ? ' parcial' : '') + '">' + (hechos.length === conCheck.length ? '✓ ' : '') + hechos.length + '/' + conCheck.length + '</span>';
      h += '</div>';
      if (nombres.length) h += '<div class="fam-quien">Preparado por ' + esc(nombres.join(', ')) + '</div>';
      arts.forEach(function(e) {
        var on = e.check && e.check.marcado;
        h += '<div class="modal-item' + (on ? ' on' : '') + '">' + botonCheck(p.id, e.articulo, e.check) + '<span class="art-nom">' + esc(e.articulo || '') + textoCheck(e.check) + '</span><span class="art-cant">' + Math.round(e.cantidad * 100) / 100 + '</span></div>';
      });
      h += '</div>';
    });
  });
  return h;
}

// ── Lista de personas por zona (botón «Personas», Logística y Dirección) ──
function abrirPersonas() { pintarPersonas(); document.getElementById('personas-overlay').classList.add('open'); }
function pintarPersonas() {
  document.getElementById('personas-zonas').innerHTML = ['office', 'lavanderia'].map(function(z) {
    var lista = PERSONAL[z] || [];
    return '<div class="pers-zona"><h4>' + TAB_NOMBRES[z] + '</h4><div class="pers-lista">' +
      (lista.map(function(n) { return '<span class="pers-chip">' + esc(n) + '<button data-pers-quitar="' + z + '" data-nombre="' + esc(n) + '" aria-label="Quitar ' + esc(n) + '">✕</button></span>'; }).join('') || '<span style="font-size:13px;color:#9a988f;">Nadie todavía</span>') +
      '</div><div class="quien-otro"><input type="text" id="pers-nuevo-' + z + '" placeholder="Nombre y apellido"><button class="btn-sec" data-pers-anadir="' + z + '">Añadir</button></div></div>';
  }).join('');
}
function cambiarPersonas(metodo, area, nombre) {
  return fetch('/api/preparacion/personas', { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ area: area, nombre: nombre }) })
    .then(function(r) { return r.json().then(function(d) { d._ok = r.ok; return d; }); })
    .then(function(d) {
      if (!d._ok || d.error) { mostrarToast(d.error || 'No se ha podido guardar'); return; }
      PERSONAL = d.personal;
      Object.keys(datosCache).forEach(function(t) { datosCache[t].personal = d.personal; });
      pintarPersonas();
    })
    .catch(function() { mostrarToast('Sin conexión'); });
}
document.getElementById('personas-zonas').addEventListener('click', function(e) {
  var quitar = e.target.closest('[data-pers-quitar]');
  if (quitar) {
    var n = quitar.getAttribute('data-nombre');
    if (confirm('¿Quitar a ' + n + ' de la lista?')) cambiarPersonas('DELETE', quitar.getAttribute('data-pers-quitar'), n);
    return;
  }
  var anadir = e.target.closest('[data-pers-anadir]');
  if (anadir) {
    var z = anadir.getAttribute('data-pers-anadir'), inp = document.getElementById('pers-nuevo-' + z);
    var nombre = inp.value.trim().replace(/\s+/g, ' ');
    if (!nombre) return;
    if (nombre.split(' ').length < 2 && !confirm('Mejor con nombre y apellido. ¿Añadir «' + nombre + '» igualmente?')) return;
    cambiarPersonas('POST', z, nombre);
  }
});
document.getElementById('personas-cerrar').addEventListener('click', function() { document.getElementById('personas-overlay').classList.remove('open'); });

function abrirModal(p) {
  proyectoModal = p;
  if (window.registrarVista) registrarVista('ficha', 'proyecto en Preparación', 'proyecto ' + p.numero);
  document.getElementById('modal-numero').textContent = '#' + p.numero;
  document.getElementById('modal-titulo').textContent = p.cliente || '-';
  var body = document.getElementById('modal-body');
  var html = '';
  if (window.INCIDENCIAS_OK) html += '<button class="inc-btn" onclick="nuevaIncidencia({ proyecto: ' + (parseInt(p.numero) || 0) + ', origen: &quot;preparacion&quot; })">&#9888; Registrar incidencia</button>';
  if (p.fecha_entrega) html += '<div style="font-size:13px;color:#6b6a64;margin-bottom:8px;">Fecha: ' + p.fecha_entrega + (p.entrega_hora ? ' ' + p.entrega_hora : '') + (p.localizacion ? '  Loc: ' + p.localizacion : '') + '</div>';
  html += p.zona_preparada ? '<span class="badge-estado badge-listo">Preparado</span>' : estadoBadge(p.estado);
  if (zonaActual() && p.zona_total) html += ' <span class="zona-prog' + (p.zona_preparada ? ' ok' : '') + '" style="margin-left:6px;">' + p.zona_marcados + '/' + p.zona_total + ' marcados</span>';
  if (puedeMarcar()) {
    html += '<div style="font-size:12px;color:#6b6a64;margin-top:8px;">Marca cada artículo cuando esté preparado. Con todo marcado, el proyecto pasa a Preparado.</div>';
    var yo = personasProyecto(p, tabActiva);
    var yoTxt = yo.length > 1 ? yo.slice(0, -1).join(', ') + ' y ' + yo[yo.length - 1] : yo.join('');
    html += yo.length ? '<div class="persona-bar">Preparando este proyecto: <b>' + esc(yoTxt) + '</b><button class="btn-sec" data-persona="1">Cambiar</button></div>'
      : '<div class="persona-bar falta"><b>¿Quién prepara este proyecto?</b><button class="btn-sec" data-persona="1">Elegir</button></div>';
  }
  html += htmlPrepZona(p);
  html += htmlNotas(p);
  var items = equipmentCache[String(p.id)] || [];
  html += '<div class="modal-seccion">Material</div>';
  html += items.length ? htmlMaterial(p, items) : '<div style="font-size:13px;color:#9a988f;padding:8px 0;">Sin artículos cargados</div>';
  body.innerHTML = html;
  document.getElementById('modal-overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function cerrarModal() {
  proyectoModal = null;
  notaEditando = null;
  if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
  document.getElementById('modal-overlay').classList.remove('open');
  document.body.style.overflow = '';
}

function mostrarToast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function() { t.classList.remove('show'); }, 1500);
}

document.addEventListener('click', function(e) {
  var histCard = e.target.closest('[data-hist]');
  if (histCard && !e.target.closest('.copy-btn')) { alternarHistorico(histCard.getAttribute('data-hist')); return; }
  var card = e.target.closest('.proyecto-card');
  var copyBtn = e.target.closest('.copy-btn');
  var famHeader = e.target.closest('.familia-header');
  var modalOverlay = e.target.closest('#modal-overlay');
  var modalBox = e.target.closest('#modal-box');
  var botonNota = e.target.closest('[data-nota-nueva],[data-nota-editar],[data-nota-guardar],[data-nota-borrar]');
  if (botonNota) { e.stopPropagation(); accionNota(botonNota); return; }
  var chk = e.target.closest('[data-chk]');
  if (chk) { e.stopPropagation(); marcarArticulo(chk); return; }
  if (e.target.closest('[data-cont-anadir]')) { e.stopPropagation(); anadirContenedor(); return; }
  var contQuitar = e.target.closest('[data-cont-quitar]');
  if (contQuitar) { e.stopPropagation(); quitarContenedor(+contQuitar.getAttribute('data-cont-quitar')); return; }
  if (e.target.closest('[data-persona]') && proyectoModal) { e.stopPropagation(); elegirPersona(proyectoModal, tabActiva); return; }
  var quien = e.target.closest('[data-quien]');
  if (quien && proyectoModal) { e.stopPropagation(); abrirQuien(proyectoModal, quien.getAttribute('data-quien')); return; }
  var flecha = e.target.closest('[data-dia]');
  if (flecha) { diaElegido = sumarDias(diaElegido, +flecha.getAttribute('data-dia')); renderizar(datosCache[tabActiva]); return; }
  var rapido = e.target.closest('[data-ir]');
  if (rapido) { diaElegido = rapido.getAttribute('data-ir'); renderizar(datosCache[tabActiva]); return; }

  if (copyBtn) {
    e.stopPropagation();
    var num = copyBtn.getAttribute('data-num');
    if (navigator.clipboard) navigator.clipboard.writeText(num).catch(function(){});
    mostrarToast('Nº ' + num + ' copiado');
    return;
  }
  if (card) {
    var pData = card.getAttribute('data-p');
    if (pData) { try { abrirModal(JSON.parse(pData)); } catch(err) {} }
    return;
  }
  if (famHeader) {
    var fi = famHeader.getAttribute('data-fi');
    var fb = document.getElementById('fam-' + fi);
    var chev = document.getElementById('chev-' + fi);
    if (fb) fb.classList.toggle('open');
    if (chev) chev.classList.toggle('open');
    return;
  }
  if (modalOverlay && !modalBox) { cerrarModal(); }
});

document.getElementById('modal-close-btn').addEventListener('click', cerrarModal);
// Intro en la cantidad de contenedores = Añadir
document.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.id === 'cont-cant') { e.preventDefault(); anadirContenedor(); } });
document.addEventListener('change', function(e) {
  if (e.target.id === 'cont-tipo') contTipoElegido = e.target.value;
  if (e.target.id === 'dia-input' && e.target.value) { diaElegido = e.target.value; renderizar(datosCache[tabActiva]); }
});
// Se actualiza solo cada minuto (lo que marquen otros, cambios de Rentman) si la pantalla está a la vista
setInterval(function() { if (perfilActivo && !document.hidden && datosCache[tabActiva]) recargarSilencioso(); }, 60000);
document.getElementById('btn-recargar').addEventListener('click', recargar);
// Recargar y Personas como iconos (dic 2026)
var ICONO_RECARGAR = '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>';
var ICONO_PERSONAS = '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>';
document.getElementById('btn-recargar').innerHTML = ICONO_RECARGAR;
document.getElementById('btn-recargar').title = 'Recargar';
document.getElementById('btn-recargar').setAttribute('aria-label', 'Recargar');
document.getElementById('buscador') && document.getElementById('buscador').addEventListener('input', function() {
  filtroTexto = this.value.toLowerCase();
  if (datosCache[tabActiva]) renderizar(datosCache[tabActiva]);
});

initKeypad();

// Dentro del panel de escritorio (Logística → Preparación) va en un iframe con ?embebido=1
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
function ponerBarra() {
  if (EMBEBIDO || !window.barraTablet) return;
  if (tabActiva === 'office' || tabActiva === 'lavanderia') barraTablet(tabActiva); else quitarBarraTablet();
}
function entrarConSesion(u) {
  var tabs = TABS_POR_ROL[u.rol] || ['almacen', 'lavanderia', 'office'];
  perfilActivo = { sesion: true, rol: u.rol, usuario: u.usuario, nombre: tabs.length === 1 ? TAB_NOMBRES[tabs[0]] : 'Preparación', tabs: tabs };
  tabActiva = tabs.indexOf(PARAMS.get('vista')) !== -1 ? PARAMS.get('vista') : tabs[0];
  document.getElementById('app').style.display = 'block';
  document.getElementById('app-titulo').textContent = perfilActivo.nombre;
  var tablet = ROLES_TABLET.indexOf(u.rol) !== -1;
  document.getElementById('btn-inicio').style.display = tablet || EMBEBIDO ? 'none' : '';
  document.getElementById('btn-salir').style.display = tablet && !EMBEBIDO ? '' : 'none';
  // Stock (public/stock.js): en las tablets, barra de abajo (material, chat, avisos); en el panel, uno pequeño.
  // La barra de abajo sale en las tablets y en cualquier usuario que esté viendo Office o Lavandería
  ponerBarra();
  if (!(tablet && !EMBEBIDO) && window.abrirStock && !document.getElementById('btn-stock')) {
    var bs = document.createElement('button');
    bs.className = 'btn-recargar'; bs.id = 'btn-stock'; bs.textContent = 'Stock';
    bs.style.fontWeight = '700';
    bs.onclick = function () { abrirStock({ area: tabActiva }); };
    document.querySelector('.app-header-top').insertBefore(bs, document.getElementById('btn-recargar'));
  }
  // Botón Chat (public/chat-boton.js): solo si el usuario tiene algún chat
  if (window.ponerBotonChat) ponerBotonChat(document.querySelector('.app-header-top'), { antesDe: document.getElementById('btn-salir'), enPanel: true });
  // Botón «?» de la Ayuda (en el panel ya está en el menú)
  if (!EMBEBIDO) {
    var ayuda = document.createElement('button');
    ayuda.className = 'btn-recargar'; ayuda.textContent = '?'; ayuda.title = 'Ayuda';
    ayuda.onclick = function () { location.href = '/ayuda?pantalla=' + encodeURIComponent('Preparación ' + (TAB_NOMBRES[tabActiva] || '')) + '&volver=' + encodeURIComponent('/preparacion'); };
    document.querySelector('.app-header-top').insertBefore(ayuda, document.getElementById('btn-recargar'));
  }
  // Botón «Personas»: la lista de «¿Quién prepara?» la cambian Logística y Dirección
  if (['Direccion', 'Logistica'].indexOf(u.rol) !== -1 && !document.getElementById('btn-personas')) {
    var bp = document.createElement('button');
    bp.className = 'btn-recargar'; bp.id = 'btn-personas'; bp.innerHTML = ICONO_PERSONAS; bp.title = 'Personas que preparan'; bp.setAttribute('aria-label', 'Personas que preparan');
    bp.onclick = abrirPersonas;
    document.querySelector('.app-header-top').insertBefore(bp, document.getElementById('btn-recargar'));
  }
  // Botón "⚠ Incidencia" en la ficha de cada proyecto (no para las tablets)
  if (window.prepararIncidencias) prepararIncidencias();
  // Avisos de cambios en proyectos con el botón «Visto» (public/avisos-banda.js)
  if (window.ponerBandaAvisos) ponerBandaAvisos(document.getElementById('vistas'));
  // En el panel no hay cabecera: la hora y los botones van debajo de las zonas
  if (EMBEBIDO) ['ultima-act', 'btn-stock', 'btn-personas', 'btn-recargar'].forEach(function(id) { var el = document.getElementById(id); if (el) document.getElementById('zonas-pie').appendChild(el); });
  construirTabs();
  cargarDatos(tabActiva);
}
function sinSesion() { if (window.quitarBarraTablet) quitarBarraTablet(); document.getElementById('pin-screen').style.display = 'flex'; }
document.getElementById('btn-inicio').addEventListener('click', function() { location.href = '/movil'; });
document.getElementById('btn-salir').addEventListener('click', function() {
  if (!confirm('¿Salir? Habrá que volver a teclear el PIN en esta tablet.')) return;
  var llave = ''; try { llave = localStorage.getItem(CLAVE_DISPOSITIVO) || ''; localStorage.removeItem(CLAVE_DISPOSITIVO); } catch (e) {}
  fetch('/api/movil/salir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
    .catch(function() {}).then(function() { location.href = '/movil'; });
});
// Arranque: sesión abierta, o dispositivo recordado por la app móvil; si no, el PIN de siempre.
fetch('/api/sesion').then(function(r) { return r.ok ? r.json() : null; }).catch(function() { return null; }).then(function(d) {
  if (d && d.usuario && d.usuario.rol !== 'Comercial') return entrarConSesion(d.usuario);
  var llave = ''; try { llave = localStorage.getItem(CLAVE_DISPOSITIVO) || ''; } catch (e) {}
  if (!llave) return sinSesion();
  fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
    .then(function(r) { return r.json(); })
    .then(function(r) { if (r.ok && r.usuario.rol !== 'Comercial') entrarConSesion(r.usuario); else sinSesion(); })
    .catch(sinSesion);
});
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
