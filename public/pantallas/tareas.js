// Panel de Tareas (dic 2026): tablero tipo Trello para todo el equipo, dentro del panel
// (public/pantallas.js, sin iframe). API en lib/tareas.js; tablas en sql/tareas.sql.
// Columnas por fase (se arrastran las tarjetas), vista de lista con filtros, resumen
// arriba y avisos: rojo = vencida, ámbar = vence en 3 días o menos.
// Subtareas (14 dic 2026): una tarea grande agrupa tareas más pequeñas (padre_id); la
// vista «Por tarea grande» enseña el avance total, las fases de sus subtareas y la suma de horas y coste.
ORUMPantallas.definir('tareas', `
<div class="cab">
  <div class="cab-top">
    <h1>Tareas</h1>
    <button id="tr-actualizar" type="button">Actualizar</button>
    <button id="tr-nueva" type="button" class="nueva oculto">+ Nueva tarea</button>
  </div>
  <div class="tabs" id="tr-tabs">
    <button type="button" data-vista="tablero" class="on">Tablero</button>
    <button type="button" data-vista="grandes">Por tarea grande</button>
    <button type="button" data-vista="lista">Lista</button>
  </div>
</div>
<div class="resumen" id="tr-resumen"></div>
<div class="filtros" id="tr-filtros">
  <input id="tr-buscar" type="search" placeholder="Buscar tarea…">
  <select id="tr-f-resp"><option value="">Todos los responsables</option></select>
  <select id="tr-f-area"><option value="">Todas las áreas</option></select>
  <select id="tr-f-grande"><option value="">Todas las tareas grandes</option></select>
  <label class="chk"><input type="checkbox" id="tr-f-vencidas"> Solo vencidas o por vencer</label>
</div>
<div class="cuerpo" id="tr-cuerpo"><div class="cargando">Cargando…</div></div>
<div id="tr-modal" class="oculto"><div class="velo" data-cerrar="1"></div><div class="ventana" id="tr-ventana"></div></div>
<div id="toast"></div>`, function (raiz, document, setInterval, PARAMS, OPCIONES, CAPA) {

var D = null, vista = 'tablero', orden = { campo: 'fecha_limite', asc: true }, abierta = null, arrastrando = null;
var COLS = ['pendiente', 'en_curso', 'revision', 'bloqueada', 'hecha'];

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function euros(n) { return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }); }
function horas(n) { return Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h'; }
function fechaCorta(f) { if (!f) return ''; var p = f.split('-'); return p[2] + '/' + p[1] + '/' + p[0].slice(2); }
function fechaHora(ts) { return ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }
function iniciales(n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0]; }).join('').toUpperCase(); }
function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2400); }
function api(metodo, url, cuerpo) {
  return fetch(url, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
function $(id) { return document.getElementById(id); }

// ── Carga ──
function cargar() {
  return api('GET', '/api/tareas').then(function (d) {
    var primera = !D;
    D = d;
    if (primera) pintarFiltros();
    pintarFiltroGrande();
    $('tr-nueva').classList.toggle('oculto', !D.permisos.editar);
    pintar();
    if (primera && PARAMS.get('id')) abrir(Number(PARAMS.get('id')));
  }).catch(function (e) { $('tr-cuerpo').innerHTML = '<div class="vacio">No se han podido cargar las tareas: ' + esc(e.message) + '</div>'; });
}
function pintarFiltros() {
  $('tr-f-resp').innerHTML = '<option value="">Todos los responsables</option><option value="__yo">Mis tareas</option><option value="__nadie">Sin responsable</option>' +
    D.usuarios.map(function (u) { return '<option value="' + esc(u.usuario) + '">' + esc(u.nombre) + '</option>'; }).join('');
  $('tr-f-area').innerHTML = '<option value="">Todas las áreas</option>' + Object.keys(D.areas).map(function (k) { return '<option value="' + k + '">' + esc(D.areas[k]) + '</option>'; }).join('');
}
function grandes() { return D.tareas.filter(function (t) { return !t.padre_id && t.progreso && t.progreso.subtareas; }); }
function pintarFiltroGrande() {
  var sel = $('tr-f-grande'), v = sel.value;
  sel.innerHTML = '<option value="">Todas las tareas grandes</option>' + grandes().map(function (t) { return '<option value="' + t.id + '">' + esc(t.titulo) + '</option>'; }).join('');
  if (v && sel.querySelector('option[value="' + v + '"]')) sel.value = v;
}
function filtradas() {
  var txt = $('tr-buscar').value.trim().toLowerCase(), resp = $('tr-f-resp').value, area = $('tr-f-area').value, soloAviso = $('tr-f-vencidas').checked;
  var grande = Number($('tr-f-grande').value) || 0;
  return D.tareas.filter(function (t) {
    if (grande && t.id !== grande && t.padre_id !== grande) return false;
    if (txt && (t.titulo + ' ' + (t.descripcion || '') + ' ' + (t.responsable_nombre || '')).toLowerCase().indexOf(txt) < 0) return false;
    if (resp === '__yo' && t.responsable !== D.yo) return false;
    if (resp === '__nadie' && t.responsable) return false;
    if (resp && resp.indexOf('__') !== 0 && t.responsable !== resp) return false;
    if (area && t.area !== area) return false;
    if (soloAviso && !t.aviso) return false;
    return true;
  });
}

// ── Resumen ──
function pintarResumen(lista) {
  var r = { por: {}, venc: 0, pronto: 0, cp: 0, cr: 0, he: 0, hr: 0 };
  COLS.forEach(function (c) { r.por[c] = 0; });
  lista.forEach(function (t) {
    r.por[t.estado]++; if (t.aviso === 'vencida') r.venc++; else if (t.aviso === 'pronto') r.pronto++;
    r.cp += Number(t.coste_previsto || 0); r.cr += Number(t.coste_real || 0); r.he += Number(t.horas_estimadas || 0); r.hr += Number(t.horas_reales || 0);
  });
  var pasado = r.cp && r.cr > r.cp;
  $('tr-resumen').innerHTML = COLS.map(function (c) { return '<div class="kpi f-' + c + '"><span>' + esc(D.estados[c]) + '</span><b>' + r.por[c] + '</b></div>'; }).join('') +
    '<div class="kpi rojo' + (r.venc ? ' activo' : '') + '"><span>Vencidas</span><b>' + r.venc + '</b></div>' +
    '<div class="kpi ambar' + (r.pronto ? ' activo' : '') + '"><span>Vencen en 3 días</span><b>' + r.pronto + '</b></div>' +
    '<div class="kpi ancho' + (pasado ? ' pasado' : '') + '"><span>Coste real / previsto</span><b>' + euros(r.cr) + ' <small>/ ' + euros(r.cp) + '</small></b></div>' +
    '<div class="kpi ancho"><span>Horas reales / estimadas</span><b>' + horas(r.hr) + ' <small>/ ' + horas(r.he) + '</small></b></div>';
}

// ── Tablero ──
function pintar() {
  var lista = filtradas();
  pintarResumen(lista);
  $('tr-cuerpo').className = 'cuerpo vista-' + vista; // no «tablero»: es la clase de la rejilla de columnas
  $('tr-cuerpo').innerHTML = vista === 'lista' ? htmlLista(lista) : vista === 'grandes' ? htmlGrandes(lista) : htmlTablero(lista);
}
function etiquetaFecha(t) {
  if (!t.fecha_limite) return '';
  return '<span class="fecha ' + (t.aviso || '') + '" title="Fecha límite">' + (t.aviso === 'vencida' ? '⚠ ' : '') + fechaCorta(t.fecha_limite) + '</span>';
}
function htmlTarjeta(t) {
  var ch = t.checklist || [], hechos = ch.filter(function (x) { return x.hecho; }).length;
  return '<div class="tarjeta p-' + t.prioridad + (t.aviso ? ' av-' + t.aviso : '') + '" data-id="' + t.id + '"' + (D.permisos.editar ? ' draggable="true"' : '') + '>' +
    '<div class="t-etqs"><span class="area a-' + t.area + '">' + esc(D.areas[t.area]) + '</span>' + (t.prioridad === 'alta' || t.prioridad === 'urgente' ? '<span class="prio ' + t.prioridad + '">' + esc(D.prioridades[t.prioridad]) + '</span>' : '') + '</div>' +
    (t.padre_titulo ? '<div class="t-padre" title="Subtarea de">↳ ' + esc(t.padre_titulo) + '</div>' : '') +
    '<div class="t-tit">' + esc(t.titulo) + '</div>' +
    (t.progreso && t.progreso.subtareas ? htmlBarra(t.progreso, true) : '') +
    '<div class="t-pie">' +
      (t.responsable ? '<span class="avatar" title="' + esc(t.responsable_nombre) + '">' + esc(iniciales(t.responsable_nombre)) + '</span><span class="resp">' + esc(t.responsable_nombre) + '</span>' : '<span class="resp gris">Sin responsable</span>') +
      '<span class="esp"></span>' + etiquetaFecha(t) +
    '</div>' +
    ((ch.length || t.comentarios || t.coste_previsto || t.coste_real) ? '<div class="t-meta">' +
      (ch.length ? '<span class="' + (hechos === ch.length ? 'ok' : '') + '">☑ ' + hechos + '/' + ch.length + '</span>' : '') +
      (t.comentarios ? '<span>💬 ' + t.comentarios + '</span>' : '') +
      (t.coste_previsto || t.coste_real ? '<span class="' + (t.coste_previsto && Number(t.coste_real) > Number(t.coste_previsto) ? 'pasado' : '') + '">' + euros(t.coste_real) + ' / ' + euros(t.coste_previsto) + '</span>' : '') +
    '</div>' : '') +
  '</div>';
}
function htmlTablero(lista) {
  return '<div class="tablero">' + COLS.map(function (c) {
    var col = lista.filter(function (t) { return t.estado === c; }).sort(function (a, b) { return a.orden - b.orden || a.id - b.id; });
    return '<div class="columna f-' + c + '" data-col="' + c + '"><div class="col-cab"><span>' + esc(D.estados[c]) + '</span><b>' + col.length + '</b>' +
      (D.permisos.editar ? '<button type="button" class="col-mas" data-nueva="' + c + '" title="Añadir tarea en ' + esc(D.estados[c]) + '">+</button>' : '') + '</div>' +
      '<div class="col-lista" data-col="' + c + '">' + (col.map(htmlTarjeta).join('') || '<div class="col-vacia">Sin tareas</div>') + '</div></div>';
  }).join('') + '</div>';
}
// Barra de avance (subtareas hechas / total) con el reparto por fases
function htmlBarra(p, corta) {
  var fases = COLS.map(function (c) { var n = p.por_estado[c] || 0; return n ? '<i class="f-' + c + '" style="width:' + (n * 100 / p.subtareas) + '%" title="' + esc(D.estados[c]) + ': ' + n + '"></i>' : ''; }).join('');
  return '<div class="avance' + (corta ? ' corta' : '') + '"><div class="av-txt"><span>' + p.hechas + '/' + p.total + ' subtareas hechas</span><b>' + p.porcentaje + '%</b></div>' +
    '<div class="av-barra">' + (p.subtareas ? fases : '<i class="f-hecha" style="width:' + p.porcentaje + '%"></i>') + '</div></div>';
}
// ── Por tarea grande: cada una con su avance total y sus subtareas ──
function htmlGrandes(lista) {
  var ids = {}; lista.forEach(function (t) { ids[t.id] = true; });
  var gs = grandes().filter(function (g) { return ids[g.id] || lista.some(function (t) { return t.padre_id === g.id; }); });
  var sueltas = lista.filter(function (t) { return !t.padre_id && !(t.progreso && t.progreso.subtareas); }).length;
  var h = '<div class="nota">Una <b>tarea grande</b> agrupa tareas más pequeñas. Para crear una, abre cualquier tarea y pulsa <b>+ Añadir subtarea</b>, o elige su tarea grande en «Pertenece a».</div>';
  if (!gs.length) return h + '<div class="vacio">Todavía no hay tareas grandes con subtareas.</div>';
  h += gs.map(function (g) {
    var p = g.progreso, hijas = lista.filter(function (t) { return t.padre_id === g.id; }).sort(function (a, b) { return COLS.indexOf(a.estado) - COLS.indexOf(b.estado) || a.orden - b.orden; });
    var pasado = p.coste_previsto && p.coste_real > p.coste_previsto;
    return '<div class="grande' + (g.aviso ? ' av-' + g.aviso : '') + '">' +
      '<div class="g-cab" data-abrir="' + g.id + '"><div class="g-tit"><span class="area a-' + g.area + '">' + esc(D.areas[g.area]) + '</span> <b>' + esc(g.titulo) + '</b></div>' +
        '<div class="g-datos">' + (g.responsable_nombre ? esc(g.responsable_nombre) + ' · ' : '') + '<span class="fase f-' + g.estado + '">' + esc(D.estados[g.estado]) + '</span>' + (g.fecha_limite ? ' · ' + etiquetaFecha(g) : '') + '</div></div>' +
      htmlBarra(p) +
      '<div class="g-totales"><span>Horas: <b>' + horas(p.horas_reales) + '</b> de ' + horas(p.horas_estimadas) + '</span><span class="' + (pasado ? 'pasado' : '') + '">Coste: <b>' + euros(p.coste_real) + '</b> de ' + euros(p.coste_previsto) + '</span>' +
        COLS.map(function (c) { return p.por_estado[c] ? '<span class="g-fase f-' + c + '"><i></i>' + esc(D.estados[c]) + ' ' + p.por_estado[c] + '</span>' : ''; }).join('') + '</div>' +
      '<div class="g-hijas">' + hijas.map(htmlHija).join('') + '</div>' +
      (D.permisos.editar ? '<button type="button" class="g-mas" data-subtarea="' + g.id + '">+ Añadir subtarea</button>' : '') +
    '</div>';
  }).join('');
  if (sueltas) h += '<div class="gris sueltas">Hay ' + sueltas + ' tarea' + (sueltas === 1 ? '' : 's') + ' sin subtareas: se ven en Tablero y Lista.</div>';
  return h;
}
function htmlHija(t) {
  return '<div class="g-hija' + (t.aviso ? ' av-' + t.aviso : '') + (t.estado === 'hecha' ? ' hecha' : '') + '" data-abrir="' + t.id + '"><span class="punto f-' + t.estado + '"></span><span class="h-tit">' + esc(t.titulo) + '</span>' +
    '<span class="h-resp">' + esc(t.responsable_nombre || 'Sin responsable') + '</span><span class="fase f-' + t.estado + '">' + esc(D.estados[t.estado]) + '</span>' + (etiquetaFecha(t) || '<span class="fecha vacia">—</span>') + '</div>';
}
// ── Lista ──
function htmlLista(lista) {
  var c = orden.campo, s = orden.asc ? 1 : -1;
  var PRI = { baja: 0, media: 1, alta: 2, urgente: 3 };
  lista = lista.slice().sort(function (a, b) {
    var va = a[c], vb = b[c];
    if (c === 'prioridad') { va = PRI[va]; vb = PRI[vb]; }
    if (c === 'estado') { va = COLS.indexOf(va); vb = COLS.indexOf(vb); }
    if (va == null || va === '') return 1; if (vb == null || vb === '') return -1;
    if (typeof va === 'string' && isNaN(va)) return va.localeCompare(vb) * s;
    return (Number(va) - Number(vb)) * s;
  });
  if (!lista.length) return '<div class="vacio">No hay tareas con estos filtros.</div>';
  var th = function (campo, txt, cls) { return '<th data-orden="' + campo + '" class="' + (cls || '') + (orden.campo === campo ? ' on' : '') + '">' + txt + (orden.campo === campo ? (orden.asc ? ' ▲' : ' ▼') : '') + '</th>'; };
  return '<div class="tabla-caja"><table class="tabla"><thead><tr>' + th('titulo', 'Tarea') + th('padre_titulo', 'Tarea grande') + th('area', 'Área') + th('responsable_nombre', 'Responsable') + th('prioridad', 'Prioridad') + th('estado', 'Fase') + th('fecha_limite', 'Fecha límite') +
    th('horas_reales', 'Horas (real / est.)', 'num') + th('coste_real', 'Coste (real / prev.)', 'num') + '</tr></thead><tbody>' +
    lista.map(function (t) {
      return '<tr data-id="' + t.id + '" class="' + (t.aviso ? 'av-' + t.aviso : '') + '"><td class="tit">' + esc(t.titulo) + (t.progreso && t.progreso.subtareas ? ' <span class="gris">· ' + t.progreso.porcentaje + '% (' + t.progreso.hechas + '/' + t.progreso.total + ')</span>' : '') + '</td><td class="gris">' + esc(t.padre_titulo || '') + '</td><td><span class="area a-' + t.area + '">' + esc(D.areas[t.area]) + '</span></td>' +
        '<td>' + esc(t.responsable_nombre || '—') + '</td><td><span class="prio ' + t.prioridad + '">' + esc(D.prioridades[t.prioridad]) + '</span></td>' +
        '<td><span class="fase f-' + t.estado + '">' + esc(D.estados[t.estado]) + '</span></td><td>' + (etiquetaFecha(t) || '—') + '</td>' +
        '<td class="num">' + (t.horas_reales != null || t.horas_estimadas != null ? horas(t.horas_reales) + ' / ' + horas(t.horas_estimadas) : '—') + '</td>' +
        '<td class="num' + (t.coste_previsto && Number(t.coste_real) > Number(t.coste_previsto) ? ' pasado' : '') + '">' + (t.coste_real != null || t.coste_previsto != null ? euros(t.coste_real) + ' / ' + euros(t.coste_previsto) : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

// ── Arrastrar entre columnas ──
raiz.addEventListener('dragstart', function (e) {
  var t = e.target.closest && e.target.closest('.tarjeta[data-id]'); if (!t) return;
  arrastrando = Number(t.getAttribute('data-id'));
  t.classList.add('arrastrando');
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', String(arrastrando)); } catch (x) {}
});
raiz.addEventListener('dragend', function () {
  arrastrando = null;
  [].forEach.call(raiz.querySelectorAll('.arrastrando, .sobre'), function (n) { n.classList.remove('arrastrando', 'sobre'); });
  var m = raiz.querySelector('.marcador'); if (m) m.remove();
});
function posicionEn(lista, y) {
  var tarjetas = [].slice.call(lista.querySelectorAll('.tarjeta:not(.arrastrando)'));
  for (var i = 0; i < tarjetas.length; i++) { var r = tarjetas[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return tarjetas[i]; }
  return null;
}
raiz.addEventListener('dragover', function (e) {
  if (arrastrando == null) return;
  var col = e.target.closest && e.target.closest('.columna'); if (!col) return;
  e.preventDefault();
  [].forEach.call(raiz.querySelectorAll('.columna.sobre'), function (n) { if (n !== col) n.classList.remove('sobre'); });
  col.classList.add('sobre');
  var lista = col.querySelector('.col-lista');
  var m = raiz.querySelector('.marcador') || Object.assign(document.createElement('div'), { className: 'marcador' });
  var antes = posicionEn(lista, e.clientY);
  if (antes) lista.insertBefore(m, antes); else lista.appendChild(m);
});
raiz.addEventListener('drop', function (e) {
  if (arrastrando == null) return;
  var col = e.target.closest && e.target.closest('.columna'); if (!col) return;
  e.preventDefault();
  var estado = col.getAttribute('data-col'), lista = col.querySelector('.col-lista');
  var m = lista.querySelector('.marcador');
  // Vecinas alrededor del marcador → orden intermedio
  var prev = m && m.previousElementSibling, next = m && m.nextElementSibling;
  while (prev && !prev.matches('.tarjeta:not(.arrastrando)')) prev = prev.previousElementSibling;
  while (next && !next.matches('.tarjeta:not(.arrastrando)')) next = next.nextElementSibling;
  var porId = function (n) { return n && D.tareas.find(function (t) { return t.id === Number(n.getAttribute('data-id')); }); };
  var a = porId(prev), b = porId(next);
  var nuevoOrden = a && b ? (a.orden + b.orden) / 2 : a ? a.orden + 1 : b ? b.orden - 1 : 1;
  var t = D.tareas.find(function (x) { return x.id === arrastrando; });
  if (!t) return;
  var antes = { estado: t.estado, orden: t.orden };
  if (antes.estado === estado && antes.orden === nuevoOrden) return;
  t.estado = estado; t.orden = nuevoOrden;
  pintar();
  api('PUT', '/api/tareas/' + t.id, { estado: estado, orden: nuevoOrden })
    .then(function () { if (antes.estado !== estado) { toast('Movida a ' + D.estados[estado]); cargar(); } })
    .catch(function (err) { t.estado = antes.estado; t.orden = antes.orden; pintar(); toast(err.message); });
});

// ── Clics ──
raiz.addEventListener('click', function (e) {
  var b;
  if ((b = e.target.closest('[data-vista]'))) {
    vista = b.getAttribute('data-vista');
    [].forEach.call(raiz.querySelectorAll('#tr-tabs button'), function (x) { x.classList.toggle('on', x === b); });
    return pintar();
  }
  if ((b = e.target.closest('[data-nueva]'))) return abrirNueva(b.getAttribute('data-nueva'));
  if ((b = e.target.closest('[data-subtarea]'))) return abrirNueva('pendiente', Number(b.getAttribute('data-subtarea')));
  if ((b = e.target.closest('[data-abrir]'))) return abrir(Number(b.getAttribute('data-abrir')));
  if ((b = e.target.closest('th[data-orden]'))) {
    var c = b.getAttribute('data-orden');
    orden = { campo: c, asc: orden.campo === c ? !orden.asc : true };
    return pintar();
  }
  if ((b = e.target.closest('.tarjeta[data-id], tr[data-id]'))) return abrir(Number(b.getAttribute('data-id')));
});
$('tr-actualizar').onclick = function () { cargar().then(function () { toast('Actualizado'); }); };
$('tr-nueva').onclick = function () { abrirNueva('pendiente'); };
['tr-buscar', 'tr-f-resp', 'tr-f-area', 'tr-f-grande', 'tr-f-vencidas'].forEach(function (id) { $(id).addEventListener(id === 'tr-buscar' ? 'input' : 'change', function () { if (D) pintar(); }); });

// ── Ficha (nueva o existente) ──
var modal = $('tr-modal');
modal.addEventListener('click', function (e) { if (e.target.getAttribute && e.target.getAttribute('data-cerrar')) cerrar(); });
function alTeclado(e) { if (!raiz.isConnected) return window.removeEventListener('keydown', alTeclado); if (e.key === 'Escape' && !modal.classList.contains('oculto')) cerrar(); }
window.addEventListener('keydown', alTeclado);
function cerrar() { modal.classList.add('oculto'); abierta = null; }

function opciones(obj, sel) { return Object.keys(obj).map(function (k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(obj[k]) + '</option>'; }).join(''); }
function abrirNueva(estado, padreId) {
  var padre = padreId && D.tareas.find(function (x) { return x.id === padreId; });
  abierta = { id: null, titulo: '', descripcion: '', area: padre ? padre.area : 'administracion', prioridad: 'media', estado: estado || 'pendiente', responsable: D.yo, checklist: [], padre_id: padre ? padre.id : null };
  pintarFicha();
}
function abrir(id) {
  var t = D.tareas.find(function (x) { return x.id === id; });
  if (!t) return toast('Esa tarea ya no está en el tablero');
  abierta = JSON.parse(JSON.stringify(t));
  pintarFicha();
  api('GET', '/api/tareas/' + id + '/seguimiento').then(function (d) { if (abierta && abierta.id === id) pintarSeguimiento(d.seguimiento); }).catch(function () {});
}
function pintarFicha() {
  var t = abierta, ed = D.permisos.editar, dis = ed ? '' : ' disabled';
  var resp = '<option value="">Sin responsable</option>' + D.usuarios.map(function (u) { return '<option value="' + esc(u.usuario) + '"' + (u.usuario === t.responsable ? ' selected' : '') + '>' + esc(u.nombre) + '</option>'; }).join('');
  var v = function (n) { return n == null ? '' : String(n).replace('.', ','); };
  var hijas = t.id ? D.tareas.filter(function (x) { return x.padre_id === t.id; }) : [];
  // Pertenece a: solo tareas que no son subtareas; si esta tiene subtareas, no puede colgar de otra
  var posibles = D.tareas.filter(function (x) { return !x.padre_id && x.id !== t.id; });
  var selPadre = '<option value="">— Ninguna (tarea principal) —</option>' + posibles.map(function (x) { return '<option value="' + x.id + '"' + (x.id === t.padre_id ? ' selected' : '') + '>' + esc(x.titulo) + '</option>'; }).join('');
  $('tr-ventana').innerHTML =
    '<div class="v-cab"><b>' + (t.id ? 'Tarea' : 'Nueva tarea') + '</b><button type="button" class="x" data-cerrar="1">×</button></div>' +
    '<div class="v-cuerpo">' +
      '<input id="f-titulo" class="titulo" type="text" maxlength="200" placeholder="Título de la tarea" value="' + esc(t.titulo) + '"' + dis + '>' +
      '<div class="rejilla">' +
        '<label>Fase<select id="f-estado"' + dis + '>' + opciones(D.estados, t.estado) + '</select></label>' +
        '<label>Área<select id="f-area"' + dis + '>' + opciones(D.areas, t.area) + '</select></label>' +
        '<label>Responsable<select id="f-resp"' + dis + '>' + resp + '</select></label>' +
        '<label>Prioridad<select id="f-prio"' + dis + '>' + opciones(D.prioridades, t.prioridad) + '</select></label>' +
        '<label>Fecha límite<input id="f-fecha" type="date" value="' + esc(t.fecha_limite || '') + '"' + dis + '></label>' +
        '<label>Horas estimadas<input id="f-he" type="text" inputmode="decimal" value="' + v(t.horas_estimadas) + '"' + dis + '></label>' +
        '<label>Horas reales<input id="f-hr" type="text" inputmode="decimal" value="' + v(t.horas_reales) + '"' + dis + '></label>' +
        '<label>Coste previsto (€)<input id="f-cp" type="text" inputmode="decimal" value="' + v(t.coste_previsto) + '"' + dis + '></label>' +
        '<label>Coste real (€)<input id="f-cr" type="text" inputmode="decimal" value="' + v(t.coste_real) + '"' + dis + '></label>' +
        '<label class="doble">Pertenece a (tarea grande)<select id="f-padre"' + (ed && !hijas.length ? '' : ' disabled') + (hijas.length ? ' title="Tiene subtareas: es una tarea grande"' : '') + '>' + selPadre + '</select></label>' +
      '</div>' +
      (t.id && !t.padre_id ? '<div class="bloque"><div class="sub">Subtareas' + (hijas.length ? '' : ' <span>· conviértela en tarea grande añadiéndole tareas más pequeñas</span>') + '</div>' +
        (hijas.length ? htmlBarra(t.progreso) + '<div class="g-hijas">' + hijas.sort(function (a, b) { return COLS.indexOf(a.estado) - COLS.indexOf(b.estado); }).map(htmlHija).join('') + '</div>' +
          '<div class="gris">Total con subtareas: ' + horas(t.progreso.horas_reales) + ' de ' + horas(t.progreso.horas_estimadas) + ' · ' + euros(t.progreso.coste_real) + ' de ' + euros(t.progreso.coste_previsto) + '</div>' : '') +
        (ed ? '<button type="button" class="g-mas" id="f-sub-add">+ Añadir subtarea</button>' : '') + '</div>' : '') +
      '<label class="bloque">Descripción<textarea id="f-desc" rows="3" placeholder="Detalles, enlaces, notas…"' + dis + '>' + esc(t.descripcion || '') + '</textarea></label>' +
      '<div class="bloque"><div class="sub">Checklist <span id="f-ch-prog"></span></div><div id="f-check"></div>' +
        (ed ? '<div class="ch-nuevo"><input id="f-ch-txt" type="text" placeholder="Añadir subtarea y pulsar Enter"><button type="button" id="f-ch-add">Añadir</button></div>' : '') + '</div>' +
      (t.id ? '<div class="bloque"><div class="sub">Comentarios e historial</div><div id="f-seg" class="seg"><div class="gris">Cargando…</div></div>' +
        (ed ? '<div class="ch-nuevo"><textarea id="f-com" rows="2" placeholder="Escribe un comentario"></textarea><button type="button" id="f-com-add">Comentar</button></div>' : '') + '</div>' : '') +
      (t.id ? '<div class="gris pie-info">Creada por ' + esc(t.creado_por_nombre || t.creado_por) + ' el ' + fechaHora(t.creado_en) + (t.hecha_en ? ' · Hecha el ' + fechaHora(t.hecha_en) : '') + '</div>' : '') +
    '</div>' +
    '<div class="v-pie">' +
      (t.id && t.puede_archivar ? '<button type="button" class="btn peli" id="f-archivar">Archivar</button>' : '') + '<span class="esp"></span>' +
      '<button type="button" class="btn sec" data-cerrar="1">' + (ed ? 'Cancelar' : 'Cerrar') + '</button>' +
      (ed ? '<button type="button" class="btn pri" id="f-guardar">' + (t.id ? 'Guardar' : 'Crear tarea') + '</button>' : '') +
    '</div>';
  modal.classList.remove('oculto');
  [].forEach.call($('tr-ventana').querySelectorAll('[data-abrir]'), function (n) { n.onclick = function () { abrir(Number(n.getAttribute('data-abrir'))); }; });
  pintarChecklist();
  if (ed) {
    $('f-guardar').onclick = guardar;
    $('f-ch-add').onclick = anadirCheck;
    $('f-ch-txt').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); anadirCheck(); } };
    if ($('f-com-add')) $('f-com-add').onclick = comentar;
    if ($('f-archivar')) $('f-archivar').onclick = archivar;
    if ($('f-sub-add')) $('f-sub-add').onclick = function () { abrirNueva('pendiente', abierta.id); };
    if (!t.id) setTimeout(function () { $('f-titulo').focus(); }, 30);
  }
}
function pintarChecklist() {
  var ch = abierta.checklist || [], ed = D.permisos.editar;
  var hechos = ch.filter(function (x) { return x.hecho; }).length;
  $('f-ch-prog').textContent = ch.length ? hechos + '/' + ch.length : '';
  $('f-check').innerHTML = ch.map(function (x, i) {
    return '<div class="ch-item' + (x.hecho ? ' hecho' : '') + '"><input type="checkbox" data-ch="' + i + '"' + (x.hecho ? ' checked' : '') + (ed ? '' : ' disabled') + '><span>' + esc(x.texto) + '</span>' +
      (ed ? '<button type="button" class="ch-quitar" data-ch-quitar="' + i + '" title="Quitar">×</button>' : '') + '</div>';
  }).join('') || '<div class="gris">Sin subtareas.</div>';
  [].forEach.call($('f-check').querySelectorAll('[data-ch]'), function (c) { c.onchange = function () { abierta.checklist[Number(c.getAttribute('data-ch'))].hecho = c.checked; pintarChecklist(); guardarChecklistSiExiste(); }; });
  [].forEach.call($('f-check').querySelectorAll('[data-ch-quitar]'), function (c) { c.onclick = function () { abierta.checklist.splice(Number(c.getAttribute('data-ch-quitar')), 1); pintarChecklist(); guardarChecklistSiExiste(); }; });
}
function anadirCheck() {
  var i = $('f-ch-txt'), txt = i.value.trim(); if (!txt) return;
  abierta.checklist = (abierta.checklist || []).concat({ texto: txt, hecho: false });
  i.value = ''; pintarChecklist(); guardarChecklistSiExiste();
}
// En una tarea ya creada, la checklist se guarda al momento (como en Trello)
function guardarChecklistSiExiste() {
  if (!abierta.id) return;
  var id = abierta.id, lista = abierta.checklist;
  api('PUT', '/api/tareas/' + id, { checklist: lista }).then(function () {
    var t = D.tareas.find(function (x) { return x.id === id; }); if (t) { t.checklist = lista; pintar(); }
  }).catch(function (e) { toast(e.message); });
}
function pintarSeguimiento(filas) {
  var cont = $('f-seg'); if (!cont) return;
  var TXT = { creada: 'creó la tarea', estado: 'cambió la fase', responsable: 'cambió el responsable', archivada: 'la archivó' };
  cont.innerHTML = filas.slice().reverse().map(function (s) {
    if (s.tipo === 'comentario') return '<div class="com"><div class="com-cab"><b>' + esc(s.nombre || s.usuario) + '</b><span>' + fechaHora(s.creado_en) + '</span></div><div class="com-txt">' + esc(s.texto) + '</div></div>';
    return '<div class="evento">' + esc(s.nombre || s.usuario) + ' ' + (TXT[s.tipo] || s.tipo) + (s.texto ? ': <b>' + esc(s.texto) + '</b>' : '') + ' · ' + fechaHora(s.creado_en) + '</div>';
  }).join('') || '<div class="gris">Sin comentarios.</div>';
}
function leerFicha() {
  return {
    titulo: $('f-titulo').value, estado: $('f-estado').value, area: $('f-area').value, responsable: $('f-resp').value, prioridad: $('f-prio').value,
    fecha_limite: $('f-fecha').value, horas_estimadas: $('f-he').value, horas_reales: $('f-hr').value, coste_previsto: $('f-cp').value, coste_real: $('f-cr').value,
    descripcion: $('f-desc').value, checklist: abierta.checklist || [], padre_id: $('f-padre').value
  };
}
function guardar() {
  var b = $('f-guardar'), datos = leerFicha();
  if (!datos.titulo.trim()) return toast('Escribe el título de la tarea');
  b.disabled = true;
  (abierta.id ? api('PUT', '/api/tareas/' + abierta.id, datos) : api('POST', '/api/tareas', datos))
    .then(function () { toast(abierta.id ? 'Guardada' : 'Tarea creada'); cerrar(); cargar(); })
    .catch(function (e) { b.disabled = false; toast(e.message); });
}
function comentar() {
  var i = $('f-com'), txt = i.value.trim(); if (!txt) return;
  var id = abierta.id;
  $('f-com-add').disabled = true;
  api('POST', '/api/tareas/' + id + '/comentarios', { texto: txt })
    .then(function () { i.value = ''; return api('GET', '/api/tareas/' + id + '/seguimiento'); })
    .then(function (d) { pintarSeguimiento(d.seguimiento); var t = D.tareas.find(function (x) { return x.id === id; }); if (t) { t.comentarios++; pintar(); } })
    .catch(function (e) { toast(e.message); })
    .then(function () { var b = $('f-com-add'); if (b) b.disabled = false; });
}
function archivar() {
  var n = D.tareas.filter(function (x) { return x.padre_id === abierta.id; }).length;
  if (!confirm('¿Archivar esta tarea?' + (n ? ' También se archivan sus ' + n + ' subtareas.' : '') + ' Desaparece del tablero (no se borra).')) return;
  api('DELETE', '/api/tareas/' + abierta.id).then(function () { toast('Tarea archivada'); cerrar(); cargar(); }).catch(function (e) { toast(e.message); });
}

cargar();
setInterval(function () { if (modal.classList.contains('oculto') && arrastrando == null) cargar(); }, 60000);
});
