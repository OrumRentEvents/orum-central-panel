// Incidencias: la misma pantalla en el panel (sin iframe) y en la página suelta /incidencias.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("incidencias", "<div class=\"cab\">\n  <div class=\"cab-top\">\n    <button id=\"btn-volver\" class=\"oculto\">&lsaquo; Inicio</button>\n    <h1 id=\"titulo\">Incidencias</h1>\n    <button id=\"btn-nueva\" class=\"nueva oculto\">+ Nueva</button>\n  </div>\n  <div class=\"tabs\" id=\"tabs\"></div>\n</div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>\n<input type=\"file\" id=\"sel-fotos\" accept=\"image/*\" multiple class=\"oculto\">\n<div id=\"visor\" class=\"oculto\"><img alt=\"\"></div>\n<div id=\"visor-doc\" class=\"oculto\"><div class=\"vd-caja\"><div class=\"vd-barra\"><b id=\"vd-tit\"></b><a id=\"vd-abrir\" target=\"_blank\" rel=\"noopener\">Abrir aparte</a><button type=\"button\" id=\"vd-cerrar\">Cerrar</button></div><div id=\"vd-cuerpo\"></div></div></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Incidencias (oct 2026): crear, asignar y seguir hasta cerrarla. API en
// lib/incidencias.js. Misma pantalla en la app (/incidencias), en el panel
// (?embebido=1) y desde Rutas, Preparación, Mantenimiento y la ficha del
// vehículo, que la abren con ?nueva=1&proyecto=…&vehiculo=…&origen=…&volver=…
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
var VOLVER = PARAMS.get('volver');
var USUARIO = null, OPC = null, LISTA = [], vista = 'pend', filtroTipo = PARAMS.get('tipo') || '', filtroTexto = '';
// Rediseño (14 dic 2026, Sergio, opción «B2»): tira de tipologías arriba, filtros, lista y,
// en pantallas anchas, la incidencia abierta al lado para gestionarla sin salir de la lista.
var filtroResp = '', filtroUrg = false, filtroSin = false, modoAncho = false, archivosNueva = [];
var TIPO_VIS = {
  material: ['#B5651D', 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7'],
  vehiculo: ['#2E6DA4', 'M3 13h18v4H3zM5 13l2-5h10l2 5M7 17v2M17 17v2'],
  cliente: ['#8E44AD', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6'],
  almacen: ['#6D7F3A', 'M3 10l9-6 9 6v10H3zM8 20v-6h8v6'],
  office: ['#17839B', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  lavanderia: ['#5560C0', 'M5 3h14v18H5zM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM8 6h2'],
  rutas: ['#A87B0C', 'M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7'],
  personal: ['#1F8A7A', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 11a3 3 0 1 0 0-6M3 20c.7-3 3-5 6-5s5.3 2 6 5M15 15c3 0 5 2 6 5'],
  facturacion: ['#B8956A', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'],
  fianza: ['#C0392B', 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z'],
  mantenimiento: ['#7A5C3E', 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z'],
  sistema: ['#3D5A80', 'M3 4h18v12H3zM8 20h8M12 16v4'],
  otro: ['#6A645C', 'M12 8v4M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z']
};
function icoTipo(t) { var v = TIPO_VIS[t] || TIPO_VIS.otro; return '<span class="ico-t" style="background:' + v[0] + '"><svg viewBox="0 0 24 24"><path d="' + v[1] + '"/></svg></span>'; }
function esAncho() { return raiz.getBoundingClientRect().width >= 980; }
var pantalla = 'lista', fichaId = null, desdeAcceso = false;
var fotosNueva = [], fotosComentario = [], destinoFotos = null, nueva = null;
var MAX_FOTOS = 5;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function fecha(ts) { return ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }
function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2200); }
function leerJson(r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); }
function getJson(url) { return fetch(url).then(leerJson); }
function postJson(url, cuerpo) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo || {}) }).then(leerJson); }
function postForm(url, fd) { return fetch(url, { method: 'POST', body: fd }).then(leerJson); }
function etqEstado(e) { return '<span class="etq ' + e + '">' + esc(OPC.estados[e] || e) + '</span>'; }
function txtProyecto(p) { return p ? '#' + esc(p.numero) + (p.cliente ? ' · ' + esc(p.cliente) : '') : ''; }

// ── Entrada: sesión abierta o la llave del dispositivo de la app ──
function entrar() {
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return arrancar(d.usuario);
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return location.replace(EMBEBIDO ? '/' : '/movil');
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) arrancar(r.usuario); else location.replace('/movil'); })
      .catch(function () { location.replace('/movil'); });
  });
}
function arrancar(u) {
  USUARIO = u;
  if (!EMBEBIDO) {
    var b = document.getElementById('btn-volver');
    b.classList.remove('oculto');
    if (VOLVER && VOLVER.charAt(0) === '/') b.innerHTML = '&lsaquo; Volver';
    b.onclick = function () { location.href = VOLVER && VOLVER.charAt(0) === '/' ? VOLVER : '/movil'; };
  }
  getJson('/api/incidencias/opciones').then(function (d) {
    OPC = d;
    document.getElementById('btn-nueva').classList.remove('oculto');
    if (PARAMS.get('nueva') === '1') {
      desdeAcceso = true;
      abrirNueva({ proyecto: PARAMS.get('proyecto') || '', vehiculo_id: PARAMS.get('vehiculo') || '', tipo: PARAMS.get('tipo') || '', texto: PARAMS.get('texto') || '', origen: PARAMS.get('origen') || '' });
    } else if (parseInt(PARAMS.get('id'))) abrirFicha(parseInt(PARAMS.get('id')));
    else cargarLista();
  }).catch(function (e) {
    document.getElementById('cuerpo').innerHTML = '<div class="vacio">' + esc(e.message === 'No autorizado para este apartado' ? 'Tu usuario no tiene acceso a Incidencias.' : 'No se ha podido cargar: ' + e.message) + '</div>';
  });
}
document.getElementById('btn-nueva').onclick = function () { abrirNueva({ tipo: filtroTipo }); };

// ── Lista ──
function cargarLista() {
  pantalla = 'lista'; fichaId = null;
  document.getElementById('titulo').textContent = 'Incidencias';
  document.getElementById('btn-nueva').classList.remove('oculto');
  if (!document.getElementById('b2-izq')) { modoAncho = false; document.getElementById('cuerpo').classList.remove('ancho'); }
  return getJson('/api/incidencias').then(function (d) { LISTA = d.incidencias; pintarLista(); })
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="vacio">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
// Varios responsables (26 oct 2026): i.responsables es la lista de usuarios.
function esMia(i) { return (i.responsables || []).indexOf(OPC.yo) !== -1; }
function enVista(i) {
  if (vista === 'pend') return i.estado !== 'resuelta';
  if (vista === 'mias') return i.estado !== 'resuelta' && esMia(i);
  if (vista === 'todas') return true;
  return i.estado === vista;
}
// Todos los filtros menos la tipología (para contar en la tira de tipos)
function pasaFiltros(i) {
  if (!enVista(i)) return false;
  if (filtroUrg && i.prioridad !== 'urgente') return false;
  if (filtroSin && (i.responsables || []).length) return false;
  if (filtroResp && (i.responsables || []).indexOf(filtroResp) === -1) return false;
  var f = filtroTexto.toLowerCase();
  if (!f) return true;
  return [i.id, i.texto, i.proyecto && i.proyecto.numero, i.proyecto && i.proyecto.cliente, i.vehiculo && i.vehiculo.nombre, i.responsable_nombre, i.creado_por_nombre].join(' ').toLowerCase().indexOf(f) !== -1;
}
function pintarTabs() {
  var abiertas = LISTA.filter(function (i) { return i.estado !== 'resuelta'; });
  var n = function (e) { return LISTA.filter(function (i) { return i.estado === e; }).length; };
  var t = function (id, txt, num, rojo) { return '<button data-vista="' + id + '"' + (vista === id ? ' class="on"' : '') + '>' + txt + (num ? '<span class="badge' + (rojo ? '' : ' gris') + '">' + num + '</span>' : '') + '</button>'; };
  document.getElementById('tabs').innerHTML = t('pend', 'Pendientes', abiertas.length, true) + t('mias', 'Asignadas a mí', abiertas.filter(esMia).length, true) +
    t('abierta', 'Abiertas', n('abierta')) + t('en_curso', 'En curso', n('en_curso')) + t('resuelta', 'Resueltas', 0) + t('todas', 'Todas', 0);
}
document.getElementById('tabs').addEventListener('click', function (e) {
  var b = e.target.closest('[data-vista]'); if (!b) return;
  vista = b.getAttribute('data-vista');
  if (pantalla !== 'lista') cargarLista(); else pintarLista();
  if (!modoAncho) window.scrollTo(0, 0);
});
function tarjetaHtml(i) {
  var sub = ['#' + i.id];
  if (i.proyecto) sub.push('Proyecto ' + txtProyecto(i.proyecto));
  if (i.vehiculo) sub.push(esc(i.vehiculo.nombre));
  sub.push(esc(i.creado_por_nombre || i.creado_por) + ' · ' + fecha(i.creado_en));
  var extras = (i.fotos ? '<span title="Fotos">📷 ' + i.fotos + '</span>' : '') + (i.adjuntos ? '<span title="Archivos">📎 ' + i.adjuntos + '</span>' : '') +
    (i.facturas ? '<span title="Facturas">🧾 ' + i.facturas + '</span>' : '') + (i.tarea_id ? '<span title="Tiene tarea en Tareas">📋 Tarea</span>' : '');
  return '<div class="tarjeta click fila-inc' + (i.prioridad === 'urgente' && i.estado !== 'resuelta' ? ' urg' : '') + (modoAncho && fichaId === i.id ? ' sel' : '') + '" data-id="' + i.id + '">' + icoTipo(i.tipo) +
    '<div class="fi-cuerpo"><div class="t-txt">' + esc(i.texto) + '</div>' +
    '<div class="t-sub">' + sub.join(' · ') + '</div>' +
    '<div class="t-sub">' + (i.responsable_nombre ? ((i.responsables || []).length > 1 ? 'Responsables' : 'Responsable') + ': <b>' + esc(i.responsable_nombre) + '</b>' : '<i>Sin responsable</i>') + (extras ? ' <span class="t-extras">' + extras + '</span>' : '') + '</div></div>' +
    '<div class="fi-etqs">' + etqEstado(i.estado) + (i.prioridad === 'urgente' ? '<span class="etq urgente">Urgente</span>' : '') + '</div></div>';
}
function pintarLista() {
  pintarTabs();
  var ancho = esAncho(), cuerpo = document.getElementById('cuerpo');
  if (ancho !== modoAncho || (ancho && !document.getElementById('b2-izq'))) {
    modoAncho = ancho;
    cuerpo.classList.toggle('ancho', ancho);
    cuerpo.innerHTML = ancho ? '<div class="b2"><div id="b2-izq"></div><div id="b2-lado" class="b2-lado"></div></div>' : '';
  }
  var destino = modoAncho ? document.getElementById('b2-izq') : cuerpo;
  var base = LISTA.filter(pasaFiltros);
  var lista = base.filter(function (i) { return !filtroTipo || i.tipo === filtroTipo; });
  if (vista !== 'resuelta') lista.sort(function (a, b) { return (b.prioridad === 'urgente' && b.estado !== 'resuelta') - (a.prioridad === 'urgente' && a.estado !== 'resuelta') || new Date(b.creado_en) - new Date(a.creado_en); });
  var resp = '<option value="">Todos los responsables</option>' + OPC.usuarios.map(function (u) { return '<option value="' + esc(u.usuario) + '"' + (filtroResp === u.usuario ? ' selected' : '') + '>' + esc(u.nombre) + (u.usuario === OPC.yo ? ' (yo)' : '') + '</option>'; }).join('');
  var h = '<div class="filtros"><input id="f-texto" type="search" placeholder="Buscar texto, nº, proyecto, vehículo o persona…" value="' + esc(filtroTexto) + '">' +
    '<select id="f-filtro-resp" aria-label="Responsable">' + resp + '</select>' +
    // Píldoras que se encienden y apagan (14 dic 2026: Sergio no quería casillas)
    '<button type="button" class="f-pill urg' + (filtroUrg ? ' on' : '') + '" id="f-urg" aria-pressed="' + filtroUrg + '"><span class="pt"></span>Urgentes</button>' +
    '<button type="button" class="f-pill' + (filtroSin ? ' on' : '') + '" id="f-sin" aria-pressed="' + filtroSin + '"><span class="pt"></span>Sin responsable</button></div>';
  // Tira de tipologías: «Todas» + cada tipo con su número (y urgentes en rojo)
  h += '<div class="tira-tipos"><button type="button" data-tipo-f=""' + (filtroTipo ? '' : ' class="on"') + '><span class="ico-t todas"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg></span>Todas <b>' + base.length + '</b></button>' +
    Object.keys(OPC.tipos).map(function (k) {
      var de = base.filter(function (i) { return i.tipo === k; });
      var urg = de.filter(function (i) { return i.prioridad === 'urgente' && i.estado !== 'resuelta'; }).length;
      return '<button type="button" data-tipo-f="' + k + '"' + (filtroTipo === k ? ' class="on"' : '') + '>' + icoTipo(k) + esc(OPC.tipos[k]) + ' <b>' + de.length + '</b>' + (urg ? '<span class="urg-n" title="Urgentes">' + urg + '!</span>' : '') + '</button>';
    }).join('') + '</div>';
  h += '<div class="lista-cab">' + lista.length + ' incidencia' + (lista.length === 1 ? '' : 's') + (filtroTipo ? ' de <b>' + esc(OPC.tipos[filtroTipo] || filtroTipo) + '</b>' : '') +
    (filtroTipo ? ' · <button type="button" class="enlace" data-nueva-tipo="' + filtroTipo + '">+ Nueva de ' + esc(OPC.tipos[filtroTipo] || filtroTipo) + '</button>' : '') + '</div>';
  if (!lista.length) h += '<div class="vacio">' + (filtroTipo === 'mantenimiento' && !LISTA.some(function (i) { return i.tipo === 'mantenimiento'; }) ? 'Todavía no hay incidencias de Mantenimiento: instalaciones y maquinaria.' : vista === 'mias' ? 'No tienes incidencias asignadas pendientes.' : 'No hay incidencias con estos filtros.') + (OPC.ver_todas ? '' : '<br><br>Aquí salen las que creas tú y las que te asignan.') + '</div>';
  h += lista.map(tarjetaHtml).join('');
  destino.innerHTML = h;
  var ft = document.getElementById('f-texto');
  ft.oninput = function () { filtroTexto = ft.value; var pos = ft.selectionStart; pintarLista(); var n = document.getElementById('f-texto'); n.focus(); n.setSelectionRange(pos, pos); };
  document.getElementById('f-filtro-resp').onchange = function (e) { filtroResp = e.target.value; pintarLista(); };
  document.getElementById('f-urg').onclick = function () { filtroUrg = !filtroUrg; pintarLista(); };
  document.getElementById('f-sin').onclick = function () { filtroSin = !filtroSin; pintarLista(); };
  var tipoOn = destino.querySelector('.tira-tipos button.on');
  if (tipoOn && filtroTipo) tipoOn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // En ancho: la ficha al lado (la primera de la lista si no hay ninguna elegida)
  if (modoAncho) {
    if (!fichaId && lista.length) fichaId = lista[0].id;
    var lado = document.getElementById('b2-lado');
    if (!fichaId) lado.innerHTML = '<div class="vacio">Elige una incidencia</div>';
    else if (Number(lado.getAttribute('data-id')) !== fichaId) cargarLado(fichaId);
  }
}
document.getElementById('cuerpo').addEventListener('click', function (e) {
  var tf = e.target.closest('[data-tipo-f]');
  if (tf) { filtroTipo = tf.getAttribute('data-tipo-f'); pintarLista(); return; }
  var nt = e.target.closest('[data-nueva-tipo]');
  if (nt) { abrirNueva({ tipo: nt.getAttribute('data-nueva-tipo') }); return; }
  var t = e.target.closest('.tarjeta.click[data-id]');
  if (t && pantalla === 'lista') abrirFicha(Number(t.getAttribute('data-id')));
});
// Al cambiar el ancho (girar la tablet, abrir el menú…) se recoloca la lista
var anchoAntes = null;
window.addEventListener('resize', function () {
  if (!OPC || pantalla !== 'lista' || !raiz.isConnected) return;
  var a = esAncho(); if (a !== anchoAntes) { anchoAntes = a; if (a !== modoAncho) pintarLista(); }
});

// ── Nueva incidencia ──
// Responsables: botones que se marcan y desmarcan (se pueden elegir varios).
function chipsResponsables(id, sel) {
  return '<div class="chips" id="' + id + '">' + OPC.usuarios.map(function (u) {
    return '<button type="button" aria-pressed="' + (sel.indexOf(u.usuario) !== -1) + '" data-resp="' + esc(u.usuario) + '"' + (sel.indexOf(u.usuario) !== -1 ? ' class="on"' : '') + '>' + esc(u.nombre) + (u.usuario === OPC.yo ? ' (yo)' : '') + '</button>';
  }).join('') + '</div>';
}
function activarChipsResponsables(id, alCambiar) {
  document.getElementById(id).onclick = function (e) {
    var b = e.target.closest('[data-resp]'); if (!b) return;
    var on = !b.classList.contains('on');
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    if (alCambiar) alCambiar(leerResponsables(id));
  };
}
function leerResponsables(id) {
  return [].map.call(document.querySelectorAll('#' + id + ' [data-resp].on'), function (b) { return b.getAttribute('data-resp'); });
}
function abrirNueva(pre) {
  pantalla = 'nueva'; modoAncho = false; archivosNueva = [];
  document.getElementById('cuerpo').classList.remove('ancho');
  nueva = { tipo: OPC.tipos[pre.tipo] ? pre.tipo : pre.vehiculo_id ? 'vehiculo' : '', prioridad: 'normal', origen: pre.origen || (EMBEBIDO ? 'panel' : 'app'), proyectoOk: null };
  fotosNueva = [];
  document.getElementById('titulo').textContent = 'Nueva incidencia';
  document.getElementById('btn-nueva').classList.add('oculto');
  document.getElementById('tabs').innerHTML = '';
  var vehs = '<option value="">Ninguno</option>' + OPC.vehiculos.map(function (v) { return '<option value="' + v.id + '"' + (String(v.id) === String(pre.vehiculo_id) ? ' selected' : '') + '>' + esc(v.nombre) + '</option>'; }).join('');
  var h = '<div class="campo"><label for="n-texto">¿Qué ha pasado?</label><textarea id="n-texto" placeholder="Describe la incidencia…" maxlength="2000">' + esc(pre.texto || '') + '</textarea></div>' +
    '<div class="campo"><label>Tipo</label><div class="chips" id="n-tipo">' + Object.keys(OPC.tipos).map(function (k) { return '<button type="button" data-tipo="' + k + '"' + (nueva.tipo === k ? ' class="on"' : '') + '>' + esc(OPC.tipos[k]) + '</button>'; }).join('') + '</div></div>' +
    '<div class="campo"><label>Prioridad</label><div class="chips" id="n-prio"><button type="button" data-prio="normal" class="on">Normal</button><button type="button" data-prio="urgente" class="urg">Urgente</button></div></div>' +
    '<div class="campo"><label for="n-proy">Proyecto (opcional)</label><input type="text" id="n-proy" inputmode="numeric" placeholder="Nº de proyecto, p. ej. 2456" value="' + esc(pre.proyecto || '') + '"><div class="ayuda" id="n-proy-ayuda"></div></div>' +
    '<div class="campo"><label for="n-veh">Vehículo (opcional)</label><select id="n-veh">' + vehs + '</select></div>' +
    '<div class="campo"><label>Responsables</label>' + chipsResponsables('n-resp', [OPC.yo]) + '<div class="ayuda">Puedes elegir varios. Quien la registra queda siempre como responsable.</div></div>' +
    '<div class="campo"><label>Fotos (hasta ' + MAX_FOTOS + ')</label><div class="fotos" id="n-fotos"></div></div>' +
    '<div class="campo"><label>Archivos (PDF, documentos…)</label><div id="n-archivos" class="arch-lista"></div><label class="subir">📎 Añadir archivos<input id="n-arch-input" type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.zip"></label><div class="ayuda">Las facturas de proveedor se suben o se asocian desde la incidencia, una vez registrada.</div></div>' +
    // Dic 2026: ¿crear también una tarea en el panel de Tareas? (misma descripción, responsables y prioridad)
    '<div class="campo"><label>¿Crear también una tarea?</label><div class="chips" id="n-tarea"><button type="button" data-tarea="no" class="on">No</button><button type="button" data-tarea="si">Sí, crear tarea</button></div><div class="ayuda">Se crea en Tareas con esta descripción, sus responsables y su prioridad, enlazada a la incidencia.</div></div>' +
    '<div class="error" id="n-error"></div>' +
    '<button class="btn peli ancho" id="n-guardar">Registrar incidencia</button>' +
    '<div style="height:8px"></div><button class="btn sec ancho" id="n-cancelar">Cancelar</button>';
  document.getElementById('cuerpo').innerHTML = h;
  window.scrollTo(0, 0);
  pintarFotos('n-fotos', fotosNueva);
  document.getElementById('n-tipo').onclick = function (e) {
    var b = e.target.closest('[data-tipo]'); if (!b) return;
    nueva.tipo = b.getAttribute('data-tipo');
    [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
  };
  document.getElementById('n-prio').onclick = function (e) {
    var b = e.target.closest('[data-prio]'); if (!b) return;
    nueva.prioridad = b.getAttribute('data-prio');
    [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
  };
  nueva.crearTarea = false;
  document.getElementById('n-tarea').onclick = function (e) {
    var b = e.target.closest('[data-tarea]'); if (!b) return;
    nueva.crearTarea = b.getAttribute('data-tarea') === 'si';
    [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
  };
  activarChipsResponsables('n-resp');
  var pintarArchNueva = function () {
    document.getElementById('n-archivos').innerHTML = archivosNueva.map(function (f, n) { return '<div class="arch"><span class="arch-ico">' + (/pdf/.test(f.type) ? 'PDF' : '📄') + '</span><span class="arch-nom">' + esc(f.name) + '</span><button type="button" class="arch-quitar" data-quitar-arch="' + n + '" aria-label="Quitar">×</button></div>'; }).join('');
  };
  document.getElementById('n-arch-input').onchange = function () { [].push.apply(archivosNueva, [].slice.call(this.files || [])); this.value = ''; pintarArchNueva(); };
  document.getElementById('n-archivos').onclick = function (e) { var b = e.target.closest('[data-quitar-arch]'); if (b) { archivosNueva.splice(Number(b.getAttribute('data-quitar-arch')), 1); pintarArchNueva(); } };
  var proy = document.getElementById('n-proy');
  proy.onchange = comprobarProyecto;
  proy.onblur = comprobarProyecto;
  if (pre.proyecto) comprobarProyecto();
  document.getElementById('n-guardar').onclick = guardarNueva;
  document.getElementById('n-cancelar').onclick = cancelarNueva;
  if (!pre.texto) document.getElementById('n-texto').focus();
}
function cancelarNueva() {
  if (desdeAcceso && VOLVER && VOLVER.charAt(0) === '/' && !EMBEBIDO) { location.href = VOLVER; return; }
  desdeAcceso = false; cargarLista();
}
function comprobarProyecto() {
  var v = document.getElementById('n-proy').value.trim(), ay = document.getElementById('n-proy-ayuda');
  if (!v) { nueva.proyectoOk = null; ay.textContent = ''; ay.className = 'ayuda'; return Promise.resolve(); }
  if (nueva.proyectoOk && String(nueva.proyectoOk.numero) === v) return Promise.resolve();
  ay.textContent = 'Buscando…'; ay.className = 'ayuda';
  return getJson('/api/incidencias/proyecto/' + encodeURIComponent(v)).then(function (d) {
    nueva.proyectoOk = d.proyecto;
    ay.textContent = '✓ ' + (d.proyecto.cliente || '') + (d.proyecto.nombre ? ' · ' + d.proyecto.nombre : ''); ay.className = 'ayuda ok';
  }).catch(function (e) { nueva.proyectoOk = null; ay.textContent = e.message; ay.className = 'ayuda mal'; });
}
function guardarNueva() {
  var btn = document.getElementById('n-guardar'), err = document.getElementById('n-error');
  var texto = document.getElementById('n-texto').value.trim(), proy = document.getElementById('n-proy').value.trim();
  err.textContent = '';
  if (!texto) { err.textContent = 'Describe qué ha pasado'; return; }
  if (!nueva.tipo) { err.textContent = 'Elige el tipo'; return; }
  btn.disabled = true; btn.textContent = 'Guardando…';
  comprobarProyecto().then(function () {
    if (proy && !nueva.proyectoOk) throw new Error('Revisa el número de proyecto');
    var fd = new FormData();
    fd.append('texto', texto); fd.append('tipo', nueva.tipo); fd.append('prioridad', nueva.prioridad); fd.append('origen', nueva.origen);
    if (proy) fd.append('proyecto_numero', proy);
    fd.append('vehiculo_id', document.getElementById('n-veh').value);
    fd.append('responsables', JSON.stringify(leerResponsables('n-resp')));
    fotosNueva.forEach(function (f, n) { fd.append('fotos', f.blob, 'foto' + n + '.jpg'); });
    return postForm('/api/incidencias', fd);
  }).then(function (d) {
    if (!nueva.crearTarea) return d;
    return fetch('/api/tareas/desde-incidencia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ incidencia_id: d.incidencia.id }) })
      .then(function (r) { return r.json().then(function (x) { if (!r.ok || x.error) throw new Error(x.error || ('Error ' + r.status)); d.tareaCreada = true; return d; }); })
      .catch(function (e) { d.tareaError = e.message; return d; });
  }).then(function (d) {
    // Archivos: después de crear la tarea, así salen también en ella
    if (!archivosNueva.length) return d;
    var fd = new FormData(); archivosNueva.forEach(function (f) { fd.append('archivos', f); });
    return postForm('/api/incidencias/' + d.incidencia.id + '/adjuntos', fd).then(function () { return d; })
      .catch(function (e) { d.tareaError = (d.tareaError ? d.tareaError + '; ' : '') + 'archivos: ' + e.message; return d; });
  }).then(function (d) {
    toast(d.tareaCreada ? 'Incidencia registrada y tarea creada' : d.tareaError ? 'Incidencia registrada, pero la tarea no: ' + d.tareaError : 'Incidencia registrada');
    if (desdeAcceso && VOLVER && VOLVER.charAt(0) === '/' && !EMBEBIDO) { setTimeout(function () { location.href = VOLVER; }, 900); return; }
    desdeAcceso = false; abrirFicha(d.incidencia.id);
  }).catch(function (e) { btn.disabled = false; btn.textContent = 'Registrar incidencia'; err.textContent = e.message; });
}

// ── Fotos (se reducen antes de subir, como en el chat) ──
function pintarFotos(idCont, lista) {
  var c = document.getElementById(idCont); if (!c) return;
  c.innerHTML = lista.map(function (f, n) { return '<div class="mini"><img src="' + f.url + '" data-ver="' + f.url + '" alt=""><button type="button" data-quitar="' + n + '" aria-label="Quitar foto">✕</button></div>'; }).join('') +
    (lista.length < MAX_FOTOS ? '<button type="button" class="anadir" data-anadir="1"><b>+</b>Foto</button>' : '');
  c.onclick = function (e) {
    var q = e.target.closest('[data-quitar]');
    if (q) { lista.splice(Number(q.getAttribute('data-quitar')), 1); pintarFotos(idCont, lista); return; }
    if (e.target.closest('[data-anadir]')) { destinoFotos = { id: idCont, lista: lista }; document.getElementById('sel-fotos').click(); return; }
    var v = e.target.closest('[data-ver]'); if (v) verFoto(v.getAttribute('data-ver'));
  };
}
document.getElementById('sel-fotos').onchange = function () {
  var files = [].slice.call(this.files || []), d = destinoFotos; this.value = '';
  if (!d) return;
  var hueco = MAX_FOTOS - d.lista.length;
  if (files.length > hueco) toast('Como mucho ' + MAX_FOTOS + ' fotos');
  Promise.all(files.slice(0, hueco).map(function (f) { return reducirFoto(f).catch(function () { return null; }); })).then(function (blobs) {
    blobs.forEach(function (b) { if (b) d.lista.push({ blob: b, url: URL.createObjectURL(b) }); });
    pintarFotos(d.id, d.lista);
  });
};
// Lado largo 1600 px en JPEG: las fotos del móvil pesan mucho y no hace falta tanto
function reducirFoto(file) {
  return new Promise(function (ok, ko) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = ko; i.src = URL.createObjectURL(file); }).then(function (img) {
    var e = Math.min(1, 1600 / Math.max(img.width, img.height));
    var c = document.createElement('canvas'); c.width = Math.round(img.width * e); c.height = Math.round(img.height * e);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.85); });
  });
}
function verFoto(url) { var v = document.getElementById('visor'); v.querySelector('img').src = url; v.classList.remove('oculto'); }
document.getElementById('visor').onclick = function () { this.classList.add('oculto'); };

// ── Ficha y seguimiento ──
function abrirFicha(id) {
  // Pantalla ancha: la ficha se abre al lado de la lista
  if (pantalla === 'lista' && modoAncho && document.getElementById('b2-lado')) {
    fichaId = id;
    [].forEach.call(document.querySelectorAll('.fila-inc[data-id]'), function (c) { c.classList.toggle('sel', Number(c.getAttribute('data-id')) === id); });
    return cargarLado(id);
  }
  pantalla = 'ficha'; fichaId = id; fotosComentario = [];
  if (window.registrarVista) registrarVista('ficha', 'incidencia', 'incidencia ' + id);
  document.getElementById('titulo').textContent = 'Incidencia #' + id;
  document.getElementById('btn-nueva').classList.add('oculto');
  document.getElementById('tabs').innerHTML = '<button class="on" data-vista="' + vista + '">&lsaquo; Todas las incidencias</button>';
  document.getElementById('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  window.scrollTo(0, 0);
  return getJson('/api/incidencias/' + id).then(pintarFicha)
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
}
function cargarLado(id) {
  var lado = document.getElementById('b2-lado'); if (!lado) return Promise.resolve();
  fotosComentario = [];
  lado.setAttribute('data-id', id);
  lado.innerHTML = '<div class="cargando">Cargando…</div>';
  if (window.registrarVista) registrarVista('ficha', 'incidencia', 'incidencia ' + id);
  return getJson('/api/incidencias/' + id).then(function (d) { if (fichaId === id) pintarFicha(d); })
    .catch(function (e) { lado.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
}
// Tras un cambio: en ancho se refrescan la lista y la ficha; si no, la ficha
function recargar(id) {
  if (modoAncho && document.getElementById('b2-lado')) {
    fichaId = id;
    return getJson('/api/incidencias').then(function (d) { LISTA = d.incidencias; document.getElementById('b2-lado').removeAttribute('data-id'); pintarLista(); });
  }
  return abrirFicha(id);
}
function contFicha() { return (modoAncho && document.getElementById('b2-lado')) || document.getElementById('cuerpo'); }
function fotosHtml(fotos) {
  if (!fotos.length) return '';
  return '<div class="fotos">' + fotos.map(function (f) { var u = '/api/incidencias/foto/' + f.id; return '<div class="mini"><img src="' + u + '" data-ver="' + u + '" alt="" loading="lazy"></div>'; }).join('') + '</div>';
}
function pintarFicha(d) {
  var i = d.incidencia, p = i.permisos;
  var fotosDe = function (segId) { return d.fotos.filter(function (f) { return (f.seguimiento_id || null) === segId; }); };
  var h = (modoAncho && pantalla === 'lista' ? '<div class="lado-cab">' + icoTipo(i.tipo) + '<b>Incidencia #' + i.id + '</b></div>' : '') +
    '<div class="tarjeta' + (i.prioridad === 'urgente' && i.estado !== 'resuelta' ? ' urg' : '') + '">' +
    '<div class="etqs" style="margin:0 0 10px;">' + etqEstado(i.estado) + '<span class="etq tipo">' + esc(OPC.tipos[i.tipo] || i.tipo) + '</span>' + (i.prioridad === 'urgente' ? '<span class="etq urgente">Urgente</span>' : '') + '</div>' +
    '<div class="ficha-txt">' + esc(i.texto) + '</div>' +
    (fotosDe(null).length ? '<div style="margin-top:10px;">' + fotosHtml(fotosDe(null)) + '</div>' : '') +
    '<dl class="datos">' +
    '<dt>Creada</dt><dd>' + esc(i.creado_por_nombre || i.creado_por) + ' · ' + fecha(i.creado_en) + '</dd>' +
    (i.proyecto ? '<dt>Proyecto</dt><dd>' + txtProyecto(i.proyecto) + '</dd>' : '') +
    (i.vehiculo ? '<dt>Vehículo</dt><dd>' + esc(i.vehiculo.nombre) + '</dd>' : '') +
    '<dt>Responsables</dt><dd>' + (p.responsable ? chipsResponsables('f-resp', i.responsables || []) + '<button class="btn pri oculto" id="f-resp-ok" style="margin-top:8px;">Guardar responsables</button>' : esc(i.responsable_nombre || 'Sin asignar')) + '</dd>' +
    '</dl>' +
    (i.estado === 'resuelta' ? '<div class="solucion"><b>Resuelta</b> por ' + esc(i.resuelta_por_nombre || '') + ' · ' + fecha(i.resuelta_en) + '<br>' + esc(i.solucion || '') + '</div>' : '');
  if (p.estado) {
    h += '<div class="acciones">';
    if (i.estado === 'abierta') h += '<button class="btn sec" data-estado="en_curso">Empezar · En curso</button>';
    if (i.estado !== 'resuelta') h += '<button class="btn pri" data-estado="resuelta">Marcar resuelta</button>';
    else h += '<button class="btn sec" data-estado="abierta">Reabrir</button>';
    h += '</div><div id="caja-solucion" class="oculto" style="margin-top:10px;"><textarea id="f-solucion" placeholder="¿Cómo se ha resuelto?" style="width:100%;min-height:70px;padding:10px 12px;font-size:16px;border:0.5px solid #d8d4c8;border-radius:10px;"></textarea><div class="acciones" style="margin-top:8px;"><button class="btn sec" id="f-sol-cancelar">Cancelar</button><button class="btn pri" id="f-sol-ok">Cerrar incidencia</button></div></div>';
  } else if (i.estado !== 'resuelta') {
    h += '<div class="t-sub" style="margin-top:10px;">El estado lo cambian los responsables o Dirección.</div>';
  }
  h += '</div>';
  // Tarea enlazada, archivos y facturas (se cargan aparte)
  h += '<div id="f-extras"><div class="cargando" style="padding:1rem">Cargando archivos…</div></div>';
  h += '<div class="sec-tit">Seguimiento</div><div class="hist">' + d.seguimiento.map(function (s) {
    var txt = s.tipo === 'creada' ? 'Ha registrado la incidencia' : s.texto || '';
    return '<div class="h-item ' + s.tipo + '"><div class="h-cab"><b>' + esc(s.nombre || s.usuario) + '</b> · ' + fecha(s.creado_en) + '</div>' + (txt ? '<div class="h-txt">' + esc(txt) + '</div>' : '') + fotosHtml(fotosDe(s.id)) + '</div>';
  }).join('') + '</div>';
  if (p.comentar) {
    h += '<div class="comentar"><textarea id="c-texto" placeholder="Añadir un comentario…" maxlength="2000"></textarea>' +
      '<div class="fila"><div class="fotos" id="c-fotos"></div><button class="btn pri" id="c-enviar">Comentar</button></div><div class="error" id="c-error"></div></div>';
  }
  contFicha().innerHTML = h;
  cargarExtras(i);
  if (p.comentar) { pintarFotos('c-fotos', fotosComentario); document.getElementById('c-enviar').onclick = comentar; }
  var okResp = document.getElementById('f-resp-ok');
  if (okResp) {
    var antes = (i.responsables || []).slice().sort().join('|');
    activarChipsResponsables('f-resp', function (lista) { okResp.classList.toggle('oculto', lista.slice().sort().join('|') === antes); });
    okResp.onclick = function () {
      okResp.disabled = true;
      postJson('/api/incidencias/' + i.id + '/responsable', { responsables: leerResponsables('f-resp') }).then(function () { toast('Responsables guardados'); recargar(i.id); })
        .catch(function (e) { okResp.disabled = false; toast(e.message); });
    };
  }
  [].forEach.call(document.querySelectorAll('[data-estado]'), function (b) {
    if (b.closest('#tabs')) return;
    b.onclick = function () {
      var e = b.getAttribute('data-estado');
      if (e === 'resuelta') { document.getElementById('caja-solucion').classList.remove('oculto'); document.getElementById('f-solucion').focus(); return; }
      if (e === 'abierta' && !confirm('¿Reabrir la incidencia?')) return;
      cambiarEstado(i.id, e, '', b);
    };
  });
  var cs = document.getElementById('f-sol-cancelar');
  if (cs) {
    cs.onclick = function () { document.getElementById('caja-solucion').classList.add('oculto'); };
    document.getElementById('f-sol-ok').onclick = function () {
      var s = document.getElementById('f-solucion').value.trim();
      if (!s) { toast('Escribe cómo se ha resuelto'); return; }
      cambiarEstado(i.id, 'resuelta', s, this);
    };
  }
  contFicha().querySelectorAll('.fotos').forEach(function (c) {
    if (c.id) return;
    c.onclick = function (e) { var v = e.target.closest('[data-ver]'); if (v) verFoto(v.getAttribute('data-ver')); };
  });
}
function cambiarEstado(id, estado, solucion, btn) {
  btn.disabled = true;
  postJson('/api/incidencias/' + id + '/estado', { estado: estado, solucion: solucion }).then(function () {
    toast(estado === 'resuelta' ? 'Incidencia cerrada' : estado === 'en_curso' ? 'En curso' : 'Reabierta');
    recargar(id);
  }).catch(function (e) { btn.disabled = false; toast(e.message); });
}
function comentar() {
  var btn = document.getElementById('c-enviar'), err = document.getElementById('c-error');
  var texto = document.getElementById('c-texto').value.trim();
  err.textContent = '';
  if (!texto && !fotosComentario.length) { err.textContent = 'Escribe algo o adjunta una foto'; return; }
  var fd = new FormData();
  fd.append('texto', texto);
  fotosComentario.forEach(function (f, n) { fd.append('fotos', f.blob, 'foto' + n + '.jpg'); });
  btn.disabled = true;
  postForm('/api/incidencias/' + fichaId + '/comentario', fd).then(function () { toast('Comentario añadido'); recargar(fichaId); })
    .catch(function (e) { btn.disabled = false; err.textContent = e.message; });
}

// ── Tarea enlazada, archivos y facturas (14 dic 2026, Sergio) ──
// Como en Tareas y compartidos con su tarea: lo que se sube o asocia aquí sale también allí.
function euros(n) { return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }); }
function tamano(b) { return b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function fechaCorta(f) { var p = String(f || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : esc(f || ''); }
function cargarExtras(inc) {
  var id = inc.id;
  return getJson('/api/incidencias/' + id + '/extras').then(function (d) {
    var c = document.getElementById('f-extras'); if (!c || fichaId !== id) return;
    pintarExtras(inc, d);
  }).catch(function (e) { var c = document.getElementById('f-extras'); if (c) c.innerHTML = '<div class="t-sub">No se han podido cargar los archivos: ' + esc(e.message) + '</div>'; });
}
function pintarExtras(inc, d) {
  var c = document.getElementById('f-extras'), p = inc.permisos;
  var h = '<div class="sec-tit">Tarea</div><div class="bloque-x">' +
    (d.tareas.length ? d.tareas.map(function (t) { return '<div class="x-fila"><span class="x-ico">📋</span><div class="x-info"><b>' + esc(t.titulo) + '</b><small>En Tareas · ' + esc(({ pendiente: 'Pendiente', en_curso: 'En curso', revision: 'En revisión', bloqueada: 'Bloqueada', hecha: 'Hecha' })[t.estado] || t.estado) + ' · los archivos y facturas se comparten</small></div><button type="button" class="x-btn" data-abrir-tarea="' + t.id + '">Abrir</button></div>'; }).join('')
      : '<div class="x-fila"><div class="x-info"><small>Esta incidencia no tiene tarea.</small></div>' + (p.comentar ? '<button type="button" class="x-btn" id="x-crear-tarea">Crear tarea</button>' : '') + '</div>') + '</div>';
  h += '<div class="sec-tit">Archivos</div><div class="bloque-x"><div class="arch-lista">' + (d.adjuntos.map(function (a) {
    var img = /^image\//.test(a.mime || '') && a.url;
    return '<div class="arch"><button type="button" class="arch-vista" data-ver-adj="' + a.id + '">' + (img ? '<img src="' + esc(a.url) + '" alt="">' : '<span class="arch-ico">' + (/pdf/.test(a.mime || '') ? 'PDF' : '📄') + '</span>') + '</button>' +
      '<button type="button" class="arch-nom" data-ver-adj="' + a.id + '">' + esc(a.nombre) + '<small>' + (a.tamano ? tamano(a.tamano) + ' · ' : '') + esc(a.usuario_nombre || '') + '</small></button>' +
      (a.puede_quitar ? '<button type="button" class="arch-quitar" data-quitar-adj="' + a.id + '" aria-label="Quitar">×</button>' : '') + '</div>';
  }).join('') || '<div class="t-sub">Sin archivos.</div>') + '</div>' +
    (p.comentar ? '<label class="subir">📎 Añadir archivos<input id="x-adj-input" type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.zip"></label>' : '') + '</div>';
  if (d.permisos.facturas) {
    h += '<div class="sec-tit">Facturas de proveedor</div><div class="bloque-x"><div class="arch-lista">' + (d.facturas.map(function (f) { return htmlFactura(f, p.comentar); }).join('') || '<div class="t-sub">Sin facturas asociadas.</div>') + '</div>';
    if (p.comentar) {
      h += (window.ORUMSubirFactura ? '<div class="fact-subir"><label class="subir prim">📷 Subir factura nueva<input id="x-fact-subir" type="file" multiple accept="image/*,application/pdf"></label>' +
        '<label class="fp">Forma de pago <select id="x-fact-fp"><option value="">Pendiente de pago</option>' + ORUMSubirFactura.FORMAS_PAGO.map(function (f) { return '<option>' + f + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="t-sub">Se lee y se contabiliza igual que en Facturas Proveedores: no hace falta subirla otra vez allí.</div><div id="x-fact-subidas" class="fact-subidas"></div>' : '') +
        '<div class="x-buscar"><input id="x-fact-q" type="search" placeholder="O busca una ya subida: proveedor, nº o concepto"><button type="button" class="x-btn" id="x-fact-buscar">Buscar</button></div><div id="x-fact-res" class="arch-lista"></div>';
    }
    h += '</div>';
  }
  c.innerHTML = h;
  var ADJ = {}; d.adjuntos.forEach(function (a) { ADJ[a.id] = a; });
  var YA = d.facturas.map(function (f) { return f.file_id; });
  var recargarExtras = function () { cargarExtras(inc); };
  c.onclick = function (e) {
    var b;
    if ((b = e.target.closest('[data-abrir-tarea]'))) return abrirTarea(Number(b.getAttribute('data-abrir-tarea')));
    if ((b = e.target.closest('#x-crear-tarea'))) {
      b.disabled = true;
      return postJson('/api/tareas/desde-incidencia', { incidencia_id: inc.id }).then(function () { toast('Tarea creada en Tareas'); recargar(inc.id); })
        .catch(function (er) { b.disabled = false; toast(er.message); });
    }
    if ((b = e.target.closest('[data-ver-adj]'))) {
      var a = ADJ[b.getAttribute('data-ver-adj')]; if (!a || !a.url) return;
      if (/^image\//.test(a.mime || '')) return verFoto(a.url);
      if (/pdf/.test(a.mime || '')) return verDoc(a.nombre, a.url, a.mime);
      return window.open(a.url, '_blank', 'noopener');
    }
    if ((b = e.target.closest('[data-quitar-adj]'))) {
      if (!confirm('¿Quitar este archivo? Se quita también de su tarea.')) return;
      return fetch('/api/incidencias/' + inc.id + '/adjuntos/' + b.getAttribute('data-quitar-adj'), { method: 'DELETE' }).then(leerJson).then(function () { toast('Archivo quitado'); recargarExtras(); }).catch(function (er) { toast(er.message); });
    }
    if ((b = e.target.closest('[data-ver-fact]'))) {
      var fid = b.getAttribute('data-ver-fact');
      return getJson('/api/facturas-proveedores/' + encodeURIComponent(fid) + '/archivo?info=1').then(function (r) { verDoc(b.getAttribute('data-tit') || 'Factura', r.url, r.mime); })
        .catch(function () { verDoc('Factura', '/api/facturas-proveedores/' + encodeURIComponent(fid) + '/archivo', ''); });
    }
    if ((b = e.target.closest('[data-quitar-fact]'))) {
      return fetch('/api/incidencias/' + inc.id + '/facturas/' + encodeURIComponent(b.getAttribute('data-quitar-fact')), { method: 'DELETE' }).then(leerJson).then(function () { toast('Factura quitada'); recargarExtras(); }).catch(function (er) { toast(er.message); });
    }
    if ((b = e.target.closest('[data-add-fact]'))) {
      b.disabled = true;
      return postJson('/api/incidencias/' + inc.id + '/facturas', { file_id: b.getAttribute('data-add-fact') }).then(function () { toast('Factura asociada'); recargarExtras(); })
        .catch(function (er) { b.disabled = false; toast(er.message); });
    }
    if (e.target.closest('#x-fact-buscar')) return buscarFacturas(YA);
  };
  var ai = document.getElementById('x-adj-input');
  if (ai) ai.onchange = function () {
    var fs = [].slice.call(ai.files || []); ai.value = ''; if (!fs.length) return;
    var fd = new FormData(); fs.forEach(function (f) { fd.append('archivos', f); });
    toast('Subiendo ' + fs.length + ' archivo' + (fs.length === 1 ? '' : 's') + '…');
    postForm('/api/incidencias/' + inc.id + '/adjuntos', fd).then(function () { toast('Archivos subidos'); recargarExtras(); }).catch(function (er) { toast(er.message); });
  };
  var fq = document.getElementById('x-fact-q');
  if (fq) fq.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); buscarFacturas(YA); } };
  var fsu = document.getElementById('x-fact-subir');
  if (fsu) fsu.onchange = function () { subirFacturas(inc, fsu, recargarExtras); };
}
function htmlFactura(f, quitar, asociar) {
  var tit = (f.proveedor || 'Factura') + (f.numero ? ' nº ' + f.numero : '');
  return '<div class="arch fact"><button type="button" class="arch-vista" data-ver-fact="' + esc(f.file_id) + '" data-tit="' + esc(tit) + '"><span class="arch-ico">🧾</span></button>' +
    '<button type="button" class="arch-nom" data-ver-fact="' + esc(f.file_id) + '" data-tit="' + esc(tit) + '">' + esc(f.proveedor || '—') + '<small>' + esc([f.numero, f.fecha ? fechaCorta(f.fecha) : '', f.concepto].filter(Boolean).join(' · ')) + '</small></button>' +
    '<span class="fact-imp' + (f.base < 0 ? ' neg' : '') + '" title="Base sin IVA' + (f.total ? ' · total ' + euros(f.total) : '') + '">' + euros(f.base) + '</span>' +
    (asociar ? '<button type="button" class="x-btn ok" data-add-fact="' + esc(f.file_id) + '">Asociar</button>' : quitar ? '<button type="button" class="arch-quitar" data-quitar-fact="' + esc(f.file_id) + '" aria-label="Quitar">×</button>' : '') + '</div>';
}
function buscarFacturas(ya) {
  var q = document.getElementById('x-fact-q').value.trim(), res = document.getElementById('x-fact-res');
  res.innerHTML = '<div class="t-sub">Buscando…</div>';
  getJson('/api/tareas/facturas/buscar?q=' + encodeURIComponent(q)).then(function (d) {
    var lista = d.facturas.filter(function (f) { return ya.indexOf(f.file_id) < 0; });
    res.innerHTML = lista.map(function (f) { return htmlFactura(f, false, true); }).join('') || '<div class="t-sub">No encuentro facturas con eso.</div>';
  }).catch(function (e) { res.innerHTML = '<div class="t-sub">' + esc(e.message) + '</div>'; });
}
// Sube facturas nuevas por el camino de Proveedores (public/subir-factura.js) y las asocia
function subirFacturas(inc, inp, alTerminar) {
  var files = [].slice.call(inp.files || []); inp.value = ''; if (!files.length) return;
  var fp = document.getElementById('x-fact-fp').value, caja = document.getElementById('x-fact-subidas');
  var asociar = function (fileId) { return postJson('/api/incidencias/' + inc.id + '/facturas', { file_id: fileId }).catch(function (e) { if (!/ya está asociada/.test(e.message)) throw e; }); };
  var siguiente = Promise.resolve();
  files.forEach(function (f) {
    var fila = document.createElement('div'); fila.className = 'fact-subida'; fila.innerHTML = '<b>' + esc(f.name) + '</b><span>Subiendo y leyendo con la IA…</span>';
    caja.appendChild(fila);
    var estado = function (txt, cls) { fila.querySelector('span').innerHTML = txt; if (cls) fila.classList.add(cls); };
    siguiente = siguiente.then(function () {
      return ORUMSubirFactura.subir(f).then(function (d) {
        if (d.duplicada) {
          return getJson('/api/tareas/facturas/buscar?q=' + encodeURIComponent(d.numero || '')).then(function (b) {
            var o = b.facturas.find(function (x) { return String(x.numero || '') === String(d.numero || '') && String(x.proveedor || '') === String(d.proveedor || ''); });
            if (!o) return estado('Ya estaba subida (' + esc(d.proveedor) + ' nº ' + esc(d.numero || '') + '). Búscala abajo para asociarla.', 'aviso');
            return asociar(o.file_id).then(function () { estado('Ya estaba subida: se ha asociado la que había (' + esc(d.proveedor) + ' nº ' + esc(d.numero || '') + ')', 'ok'); });
          });
        }
        var l = d.lectura || {};
        return asociar(d.fileId).then(function () {
          return d.adjuntado ? null : ORUMSubirFactura.completar(d.fileId, fp, d.es_vehiculo ? (d.matricula_sugerida || '') : '');
        }).then(function () {
          estado('✔ <b>' + esc(d.proveedor) + '</b>' + (d.proveedor_nuevo ? ' (nuevo)' : '') + ' · nº ' + esc(l.numero || '—') + (l.total ? ' · ' + euros(l.total) : '') + ' · ' + esc(fp || 'pendiente de pago') +
            (l.confianza === 'baja' ? '<br>⚠ Lectura dudosa: revísala en Facturas Proveedores' : ''), 'ok');
        });
      }).catch(function (e) { estado('✖ ' + esc(e.message), 'mal'); });
    });
  });
  siguiente.then(function () { if (fichaId === inc.id) alTerminar(); });
}
// Visor de documentos encima (facturas y PDF): imagen ajustada o el PDF dentro
function verDoc(titulo, url, mime) {
  var v = document.getElementById('visor-doc');
  document.getElementById('vd-tit').textContent = titulo || '';
  document.getElementById('vd-abrir').href = url;
  document.getElementById('vd-cuerpo').innerHTML = /^image\//.test(mime || '') ? '<img src="' + esc(url) + '" alt="">' : '<iframe src="' + esc(url) + '" title="' + esc(titulo || 'Documento') + '"></iframe>';
  v.classList.remove('oculto');
}
document.getElementById('vd-cerrar').onclick = function () { document.getElementById('visor-doc').classList.add('oculto'); document.getElementById('vd-cuerpo').innerHTML = ''; };
document.getElementById('visor-doc').onclick = function (e) { if (e.target === this) document.getElementById('vd-cerrar').onclick(); };
// Abrir su tarea (14 dic 2026, Sergio): solo esa tarea, en una ventana encima; al cerrarla
// se sigue en Incidencias. Es la ficha de Tareas (public/pantallas/tareas.js, modo «solo»)
// montada en un contenedor oculto: su ventana va en la capa flotante de la página.
function abrirTarea(id) {
  var d = window.document, cont = d.createElement('div');
  cont.style.display = 'none';
  d.body.appendChild(cont);
  window.ORUMPantallas.montar('tareas', cont, { panel: true, params: { id: String(id), solo: '1' }, alCerrar: function () {
    setTimeout(function () { cont.remove(); }, 1500);   // deja ver el aviso «Guardada»
    if (fichaId) recargar(fichaId);
  } });
}

// La lista se refresca sola cada 2 minutos si está a la vista y no se está escribiendo
setInterval(function () { if (OPC && pantalla === 'lista' && !document.hidden && !(document.activeElement && document.activeElement.matches('input, select, textarea'))) cargarLista(); }, 120000);
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
