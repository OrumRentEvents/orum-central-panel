// Incidencias: la misma pantalla en el panel (sin iframe) y en la página suelta /incidencias.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("incidencias", "<div class=\"cab\">\n  <div class=\"cab-top\">\n    <button id=\"btn-volver\" class=\"oculto\">&lsaquo; Inicio</button>\n    <h1 id=\"titulo\">Incidencias</h1>\n    <button id=\"btn-nueva\" class=\"nueva oculto\">+ Nueva</button>\n  </div>\n  <div class=\"tabs\" id=\"tabs\"></div>\n</div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>\n<input type=\"file\" id=\"sel-fotos\" accept=\"image/*\" multiple class=\"oculto\">\n<div id=\"visor\" class=\"oculto\"><img alt=\"\"></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Incidencias (oct 2026): crear, asignar y seguir hasta cerrarla. API en
// lib/incidencias.js. Misma pantalla en la app (/incidencias), en el panel
// (?embebido=1) y desde Rutas, Preparación, Mantenimiento y la ficha del
// vehículo, que la abren con ?nueva=1&proyecto=…&vehiculo=…&origen=…&volver=…
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
var VOLVER = PARAMS.get('volver');
var USUARIO = null, OPC = null, LISTA = [], vista = 'abiertas', filtroTipo = PARAMS.get('tipo') || '', filtroTexto = '';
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
  return getJson('/api/incidencias').then(function (d) { LISTA = d.incidencias; pintarLista(); })
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="vacio">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
// Varios responsables (26 oct 2026): i.responsables es la lista de usuarios.
function esMia(i) { return (i.responsables || []).indexOf(OPC.yo) !== -1; }
function enVista(i) {
  if (vista === 'abiertas') return i.estado !== 'resuelta';
  if (vista === 'mias') return i.estado !== 'resuelta' && esMia(i);
  if (vista === 'resueltas') return i.estado === 'resuelta';
  return true;
}
function pintarTabs() {
  var abiertas = LISTA.filter(function (i) { return i.estado !== 'resuelta'; });
  var mias = abiertas.filter(esMia).length;
  var t = function (id, txt, n) { return '<button data-vista="' + id + '"' + (vista === id ? ' class="on"' : '') + '>' + txt + (n ? '<span class="badge">' + n + '</span>' : '') + '</button>'; };
  document.getElementById('tabs').innerHTML = t('abiertas', 'Abiertas', abiertas.length) + t('mias', 'Asignadas a mí', mias) + t('resueltas', 'Resueltas', 0);
}
document.getElementById('tabs').addEventListener('click', function (e) {
  var b = e.target.closest('[data-vista]'); if (!b) return;
  vista = b.getAttribute('data-vista');
  if (pantalla !== 'lista') cargarLista(); else pintarLista();
  window.scrollTo(0, 0);
});
function pintarLista() {
  pintarTabs();
  var tipos = '<option value="">Todos los tipos</option>' + Object.keys(OPC.tipos).map(function (k) { return '<option value="' + k + '"' + (filtroTipo === k ? ' selected' : '') + '>' + esc(OPC.tipos[k]) + '</option>'; }).join('');
  var h = '<div class="filtros"><input id="f-texto" type="search" placeholder="Buscar texto, proyecto o vehículo…" value="' + esc(filtroTexto) + '"><select id="f-tipo">' + tipos + '</select></div>';
  var f = filtroTexto.toLowerCase();
  var lista = LISTA.filter(enVista).filter(function (i) {
    if (filtroTipo && i.tipo !== filtroTipo) return false;
    if (!f) return true;
    return [i.texto, i.proyecto && i.proyecto.numero, i.proyecto && i.proyecto.cliente, i.vehiculo && i.vehiculo.nombre, i.responsable_nombre, i.creado_por_nombre].join(' ').toLowerCase().indexOf(f) !== -1;
  });
  // Urgentes primero entre las que siguen abiertas
  if (vista !== 'resueltas') lista.sort(function (a, b) { return (b.prioridad === 'urgente') - (a.prioridad === 'urgente') || new Date(b.creado_en) - new Date(a.creado_en); });
  if (!lista.length) h += '<div class="vacio">' + (vista === 'resueltas' ? 'Todavía no hay incidencias resueltas.' : vista === 'mias' ? 'No tienes incidencias asignadas pendientes.' : 'No hay incidencias abiertas.') + (OPC.ver_todas ? '' : '<br><br>Aquí salen las que creas tú y las que te asignan.') + '</div>';
  h += lista.map(function (i) {
    var sub = [];
    if (i.proyecto) sub.push('Proyecto ' + txtProyecto(i.proyecto));
    if (i.vehiculo) sub.push(esc(i.vehiculo.nombre));
    return '<div class="tarjeta click' + (i.prioridad === 'urgente' && i.estado !== 'resuelta' ? ' urg' : '') + '" data-id="' + i.id + '">' +
      '<div class="t-top"><div class="t-txt">' + esc(i.texto) + '</div>' + etqEstado(i.estado) + '</div>' +
      (sub.length ? '<div class="t-sub">' + sub.join(' · ') + '</div>' : '') +
      '<div class="t-sub">' + esc(i.creado_por_nombre || i.creado_por) + ' · ' + fecha(i.creado_en) + ' · ' + (i.responsable_nombre ? ((i.responsables || []).length > 1 ? 'Responsables' : 'Responsable') + ': <b>' + esc(i.responsable_nombre) + '</b>' : '<i>Sin responsable</i>') + '</div>' +
      '<div class="etqs"><span class="etq tipo">' + esc(OPC.tipos[i.tipo] || i.tipo) + '</span>' + (i.prioridad === 'urgente' ? '<span class="etq urgente">Urgente</span>' : '') + (i.fotos ? '<span class="etq tipo">📷 ' + i.fotos + '</span>' : '') + '</div></div>';
  }).join('');
  document.getElementById('cuerpo').innerHTML = h;
  var ft = document.getElementById('f-texto');
  ft.oninput = function () { filtroTexto = ft.value; var pos = ft.selectionStart; pintarLista(); var n = document.getElementById('f-texto'); n.focus(); n.setSelectionRange(pos, pos); };
  document.getElementById('f-tipo').onchange = function (e) { filtroTipo = e.target.value; pintarLista(); };
}
document.getElementById('cuerpo').addEventListener('click', function (e) {
  var t = e.target.closest('.tarjeta.click[data-id]');
  if (t && pantalla === 'lista') abrirFicha(Number(t.getAttribute('data-id')));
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
  pantalla = 'nueva';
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
    '<div class="campo"><label>Responsables</label>' + chipsResponsables('n-resp', []) + '<div class="ayuda">Puedes elegir varios. Si no eliges ninguno, lo decide Dirección.</div></div>' +
    '<div class="campo"><label>Fotos (hasta ' + MAX_FOTOS + ')</label><div class="fotos" id="n-fotos"></div></div>' +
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
function fotosHtml(fotos) {
  if (!fotos.length) return '';
  return '<div class="fotos">' + fotos.map(function (f) { var u = '/api/incidencias/foto/' + f.id; return '<div class="mini"><img src="' + u + '" data-ver="' + u + '" alt="" loading="lazy"></div>'; }).join('') + '</div>';
}
function pintarFicha(d) {
  var i = d.incidencia, p = i.permisos;
  var fotosDe = function (segId) { return d.fotos.filter(function (f) { return (f.seguimiento_id || null) === segId; }); };
  var h = '<div class="tarjeta' + (i.prioridad === 'urgente' && i.estado !== 'resuelta' ? ' urg' : '') + '">' +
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
  h += '<div class="sec-tit">Seguimiento</div><div class="hist">' + d.seguimiento.map(function (s) {
    var txt = s.tipo === 'creada' ? 'Ha registrado la incidencia' : s.texto || '';
    return '<div class="h-item ' + s.tipo + '"><div class="h-cab"><b>' + esc(s.nombre || s.usuario) + '</b> · ' + fecha(s.creado_en) + '</div>' + (txt ? '<div class="h-txt">' + esc(txt) + '</div>' : '') + fotosHtml(fotosDe(s.id)) + '</div>';
  }).join('') + '</div>';
  if (p.comentar) {
    h += '<div class="comentar"><textarea id="c-texto" placeholder="Añadir un comentario…" maxlength="2000"></textarea>' +
      '<div class="fila"><div class="fotos" id="c-fotos"></div><button class="btn pri" id="c-enviar">Comentar</button></div><div class="error" id="c-error"></div></div>';
  }
  document.getElementById('cuerpo').innerHTML = h;
  if (p.comentar) { pintarFotos('c-fotos', fotosComentario); document.getElementById('c-enviar').onclick = comentar; }
  var okResp = document.getElementById('f-resp-ok');
  if (okResp) {
    var antes = (i.responsables || []).slice().sort().join('|');
    activarChipsResponsables('f-resp', function (lista) { okResp.classList.toggle('oculto', lista.slice().sort().join('|') === antes); });
    okResp.onclick = function () {
      okResp.disabled = true;
      postJson('/api/incidencias/' + i.id + '/responsable', { responsables: leerResponsables('f-resp') }).then(function () { toast('Responsables guardados'); abrirFicha(i.id); })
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
  document.querySelectorAll('.cuerpo .fotos').forEach(function (c) {
    if (c.id) return;
    c.onclick = function (e) { var v = e.target.closest('[data-ver]'); if (v) verFoto(v.getAttribute('data-ver')); };
  });
}
function cambiarEstado(id, estado, solucion, btn) {
  btn.disabled = true;
  postJson('/api/incidencias/' + id + '/estado', { estado: estado, solucion: solucion }).then(function () {
    toast(estado === 'resuelta' ? 'Incidencia cerrada' : estado === 'en_curso' ? 'En curso' : 'Reabierta');
    abrirFicha(id);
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
  postForm('/api/incidencias/' + fichaId + '/comentario', fd).then(function () { toast('Comentario añadido'); abrirFicha(fichaId); })
    .catch(function (e) { btn.disabled = false; err.textContent = e.message; });
}

// La lista se refresca sola cada 2 minutos si está a la vista y no se está escribiendo
setInterval(function () { if (OPC && pantalla === 'lista' && !document.hidden && !(document.activeElement && document.activeElement.matches('input, select, textarea'))) cargarLista(); }, 120000);
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
