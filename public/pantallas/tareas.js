// Panel de Tareas (dic 2026): tablero tipo Trello para todo el equipo, dentro del panel
// (public/pantallas.js, sin iframe). API en lib/tareas.js; tablas en sql/tareas.sql.
// Columnas por fase (se arrastran las tarjetas), vista de lista con filtros, resumen
// arriba y avisos: rojo = vencida, ámbar = vence en 3 días o menos.
// Subtareas (14 dic 2026): una tarea grande agrupa tareas más pequeñas (padre_id); la
// vista «Por tarea grande» enseña el avance total, las fases de sus subtareas y la suma de horas y coste.
// 14 dic 2026: botón ✓ Completada en un clic, crear tarea grande desde «Pertenece a», adjuntos,
// facturas de proveedor asociadas (coste real = compras + horas × €/hora + otros gastos) y móvil
// (una columna cada vez con pestañas de fase; misma pantalla en /tareas para la app).
// 14 dic 2026 (2): varias áreas y responsables (chips), subtarea rápida (escribir + Enter),
// el tablero no enseña las tareas grandes (solo sus subtareas), tareas grandes plegables,
// la nueva sale arriba de su columna y las fases del resumen filtran al pulsarlas.
// Subir factura desde la tarea (14 dic 2026): mismo camino que Facturas Proveedores
// (public/subir-factura.js → /api/facturas-proveedores/subir + /completar); queda asociada sola.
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

var D = null, filtroEstado = '', filtroAviso = '', plegadas = leerPlegadas(), colMovil = 'pendiente', vista = 'tablero', orden = { campo: 'fecha_limite', asc: true }, abierta = null, arrastrando = null;
var COLS = ['pendiente', 'en_curso', 'revision', 'bloqueada', 'hecha'];

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function euros(n) { return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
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
var esMovil = function () { return window.matchMedia('(max-width: 700px)').matches; };
function leerPlegadas() { try { return JSON.parse(localStorage.getItem('orum_tareas_plegadas') || '[]'); } catch (e) { return []; } }
function guardarPlegadas() { try { localStorage.setItem('orum_tareas_plegadas', JSON.stringify(plegadas)); } catch (e) {} }
var esGrande = function (t) { return !t.padre_id && t.progreso && t.progreso.subtareas > 0; };
var respDe = function (t) { return t.responsables && t.responsables.length ? t.responsables : (t.responsable ? [t.responsable] : []); };
var areasDe = function (t) { return t.areas && t.areas.length ? t.areas : (t.area ? [t.area] : []); };
function htmlAreas(t) { return areasDe(t).map(function (a) { return '<span class="area a-' + a + '">' + esc(D.areas[a] || a) + '</span>'; }).join(''); }
// Selector de varias opciones con chips (áreas, responsables)
function htmlChips(id, opciones, elegidos, desactivado) {
  return '<div class="chips" id="' + id + '">' + opciones.map(function (o) {
    return '<button type="button" class="chip' + (elegidos.indexOf(o.v) >= 0 ? ' on' : '') + (o.cls ? ' ' + o.cls : '') + '" data-v="' + esc(o.v) + '"' + (desactivado ? ' disabled' : '') + '>' + esc(o.t) + '</button>';
  }).join('') + '</div>';
}
function leerChips(id) { return [].map.call($(id).querySelectorAll('.chip.on'), function (b) { return b.getAttribute('data-v'); }); }
var costeDe = function (t) { return Number(t.coste_total != null ? t.coste_total : t.coste_real || 0); };
function tamano(b) { return b > 1048576 ? (b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
// Entrada en la página suelta (/tareas, app móvil): sesión o la llave del dispositivo
function entrar() {
  if (OPCIONES.panel) return cargar();
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return cargar();
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return location.replace('/movil');
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) cargar(); else location.replace('/movil'); })
      .catch(function () { location.replace('/movil'); });
  });
}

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
    var rs = respDe(t);
    if (resp === '__yo' && rs.indexOf(D.yo) < 0) return false;
    if (resp === '__nadie' && rs.length) return false;
    if (resp && resp.indexOf('__') !== 0 && rs.indexOf(resp) < 0) return false;
    if (area && areasDe(t).indexOf(area) < 0) return false;
    if (soloAviso && !t.aviso) return false;
    if (filtroAviso && t.aviso !== filtroAviso) return false;
    return true;
  });
}

// ── Resumen ──
function pintarResumen(lista) {
  var r = { por: {}, venc: 0, pronto: 0, cp: 0, cr: 0, he: 0, hr: 0 };
  COLS.forEach(function (c) { r.por[c] = 0; });
  lista.forEach(function (t) {
    if (!esGrande(t)) r.por[t.estado]++;
    if (t.aviso === 'vencida') r.venc++; else if (t.aviso === 'pronto') r.pronto++;
    r.cp += Number(t.coste_previsto || 0); r.cr += costeDe(t); r.he += Number(t.horas_estimadas || 0); r.hr += Number(t.horas_reales || 0);
  });
  var pasado = r.cp && r.cr > r.cp;
  // Las fases y los avisos se pulsan para ver solo esas tareas (otra vez para quitar el filtro)
  $('tr-resumen').innerHTML = COLS.map(function (c) { return '<button type="button" class="kpi clic f-' + c + (filtroEstado === c ? ' elegido' : '') + '" data-fase="' + c + '" title="Ver solo ' + esc(D.estados[c]) + '"><span>' + esc(D.estados[c]) + '</span><b>' + r.por[c] + '</b></button>'; }).join('') +
    '<button type="button" class="kpi clic rojo' + (r.venc ? ' activo' : '') + (filtroAviso === 'vencida' ? ' elegido' : '') + '" data-aviso="vencida"><span>Vencidas</span><b>' + r.venc + '</b></button>' +
    '<button type="button" class="kpi clic ambar' + (r.pronto ? ' activo' : '') + (filtroAviso === 'pronto' ? ' elegido' : '') + '" data-aviso="pronto"><span>Vencen en 3 días</span><b>' + r.pronto + '</b></button>' +
    '<div class="kpi ancho' + (pasado ? ' pasado' : '') + '"><span>Coste real / previsto</span><b>' + euros(r.cr) + ' <small>/ ' + euros(r.cp) + '</small></b></div>' +
    '<div class="kpi ancho"><span>Horas reales / estimadas</span><b>' + horas(r.hr) + ' <small>/ ' + horas(r.he) + '</small></b></div>';
}

// ── Tablero ──
function pintar() {
  var todas = filtradas();
  pintarResumen(todas);
  var lista = filtroEstado ? todas.filter(function (t) { return t.estado === filtroEstado || (vista === 'grandes' && esGrande(t)); }) : todas;
  if (filtroEstado) colMovil = filtroEstado;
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
    (D.permisos.editar ? btnCompletar(t) : '') +
    '<div class="t-etqs">' + htmlAreas(t) + (t.prioridad === 'alta' || t.prioridad === 'urgente' ? '<span class="prio ' + t.prioridad + '">' + esc(D.prioridades[t.prioridad]) + '</span>' : '') + '</div>' +
    (t.padre_titulo ? '<div class="t-padre" title="Subtarea de">↳ ' + esc(t.padre_titulo) + '</div>' : '') +
    (t.incidencia_id ? '<div class="t-padre" title="Enlazada con una incidencia">⚠ Incidencia #' + t.incidencia_id + '</div>' : '') +
    '<div class="t-tit">' + esc(t.titulo) + '</div>' +
    (t.progreso && t.progreso.subtareas ? htmlBarra(t.progreso, true) : '') +
    '<div class="t-pie">' +
      (respDe(t).length ? '<span class="avatares">' + (t.responsables_nombres || [t.responsable_nombre]).slice(0, 4).map(function (n) { return '<span class="avatar" title="' + esc(n) + '">' + esc(iniciales(n)) + '</span>'; }).join('') + '</span><span class="resp">' + esc(respDe(t).length > 1 ? respDe(t).length + ' responsables' : t.responsable_nombre) + '</span>' : '<span class="resp gris">Sin responsable</span>') +
      '<span class="esp"></span>' + etiquetaFecha(t) +
    '</div>' +
    ((ch.length || t.comentarios || t.coste_previsto || costeDe(t) || t.n_adjuntos || t.n_facturas) ? '<div class="t-meta">' +
      (ch.length ? '<span class="' + (hechos === ch.length ? 'ok' : '') + '">☑ ' + hechos + '/' + ch.length + '</span>' : '') +
      (t.comentarios ? '<span>💬 ' + t.comentarios + '</span>' : '') +
      (t.n_adjuntos ? '<span title="Adjuntos">📎 ' + t.n_adjuntos + '</span>' : '') +
      (t.n_facturas ? '<span title="Facturas asociadas">🧾 ' + t.n_facturas + '</span>' : '') +
      (t.coste_previsto || costeDe(t) ? '<span class="' + (t.coste_previsto && costeDe(t) > Number(t.coste_previsto) ? 'pasado' : '') + '">' + euros(costeDe(t)) + ' / ' + euros(t.coste_previsto) + '</span>' : '') +
    '</div>' : '') +
  '</div>';
}
function btnCompletar(t) {
  var hecha = t.estado === 'hecha';
  return '<button type="button" class="ok-btn' + (hecha ? ' on' : '') + '" data-completar="' + t.id + '" title="' + (hecha ? 'Hecha · pulsa para reabrirla' : 'Marcar como completada') + '" aria-label="' + (hecha ? 'Reabrir' : 'Completada') + '">✓</button>';
}
function htmlTablero(lista) {
  // Las tareas grandes no salen en el tablero: salen sus subtareas (la grande, en «Por tarea grande»)
  lista = lista.filter(function (t) { return !esGrande(t); });
  var cols = filtroEstado ? [filtroEstado] : COLS;
  // En el móvil, una columna cada vez: se elige con las pestañas de fase
  var pest = '<div class="fases-movil">' + COLS.map(function (c) {
    var n = lista.filter(function (t) { return t.estado === c; }).length;
    return '<button type="button" data-colmovil="' + c + '" class="f-' + c + (c === colMovil ? ' on' : '') + '">' + esc(D.estados[c]) + ' <b>' + n + '</b></button>';
  }).join('') + '</div>';
  return pest + '<div class="tablero' + (filtroEstado ? ' una' : '') + '">' + cols.map(function (c) {
    var col = lista.filter(function (t) { return t.estado === c; }).sort(function (a, b) { return a.orden - b.orden || a.id - b.id; });
    return '<div class="columna f-' + c + (c === colMovil ? ' movil-on' : '') + '" data-col="' + c + '"><div class="col-cab"><span>' + esc(D.estados[c]) + '</span><b>' + col.length + '</b>' +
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
  var h = '<div class="g-barra-sup"><div class="nota">Una <b>tarea grande</b> agrupa tareas más pequeñas. Escribe una subtarea debajo de cualquiera y pulsa Enter, o elige su tarea grande en «Pertenece a».</div>' +
    (gs.length ? '<button type="button" class="g-todas" data-plegar-todas="1">Contraer todas</button><button type="button" class="g-todas" data-plegar-todas="0">Expandir todas</button>' : '') + '</div>';
  if (!gs.length) return h + '<div class="vacio">Todavía no hay tareas grandes con subtareas.</div>';
  h += gs.map(function (g) {
    var p = g.progreso, hijas = lista.filter(function (t) { return t.padre_id === g.id; }).sort(function (a, b) { return COLS.indexOf(a.estado) - COLS.indexOf(b.estado) || a.orden - b.orden; });
    var pasado = p.coste_previsto && p.coste_real > p.coste_previsto;
    var plegada = plegadas.indexOf(g.id) >= 0;
    return '<div class="grande' + (plegada ? ' plegada' : '') + (g.aviso ? ' av-' + g.aviso : '') + '">' +
      '<div class="g-cab"><button type="button" class="g-plegar" data-plegar="' + g.id + '" title="' + (plegada ? 'Expandir' : 'Contraer') + '">' + (plegada ? '▸' : '▾') + '</button><div class="g-tit" data-abrir="' + g.id + '">' + htmlAreas(g) + ' <b>' + esc(g.titulo) + '</b></div>' +
        '<div class="g-datos">' + (g.responsable_nombre ? esc(g.responsable_nombre) + ' · ' : '') + '<span class="fase f-' + g.estado + '">' + esc(D.estados[g.estado]) + '</span>' + (g.fecha_limite ? ' · ' + etiquetaFecha(g) : '') + '</div></div>' +
      htmlBarra(p) +
      '<div class="g-totales"><span>Horas: <b>' + horas(p.horas_reales) + '</b> de ' + horas(p.horas_estimadas) + '</span><span class="' + (pasado ? 'pasado' : '') + '">Coste: <b>' + euros(p.coste_real) + '</b> de ' + euros(p.coste_previsto) + '</span>' +
        COLS.map(function (c) { return p.por_estado[c] ? '<span class="g-fase f-' + c + '"><i></i>' + esc(D.estados[c]) + ' ' + p.por_estado[c] + '</span>' : ''; }).join('') + '</div>' +
      (plegada ? '' : '<div class="g-hijas">' + hijas.map(htmlHija).join('') + '</div>' +
        (D.permisos.editar ? htmlRapida(g.id) : '')) +
    '</div>';
  }).join('');
  if (sueltas) h += '<div class="gris sueltas">Hay ' + sueltas + ' tarea' + (sueltas === 1 ? '' : 's') + ' sin subtareas: se ven en Tablero y Lista.</div>';
  return h;
}
// Subtarea rápida: escribir y Enter (hereda áreas y responsables de la tarea grande)
function htmlRapida(padreId) {
  return '<div class="rapida"><input type="text" data-rapida="' + padreId + '" placeholder="+ Añadir subtarea: escribe y pulsa Enter" maxlength="200"><button type="button" data-rapida-btn="' + padreId + '">Añadir</button></div>';
}
function crearRapida(padreId, input) {
  var txt = input.value.trim(); if (!txt) return Promise.resolve();
  var p = D.tareas.find(function (x) { return x.id === padreId; }) || {};
  input.disabled = true;
  return api('POST', '/api/tareas', { titulo: txt, padre_id: padreId, areas: areasDe(p), responsables: respDe(p), prioridad: 'media', estado: 'pendiente' })
    .then(function () { input.value = ''; toast('Subtarea añadida'); return cargar(); })
    .catch(function (e) { toast(e.message); })
    .then(function () { input.disabled = false; });
}
raiz.addEventListener('keydown', function (e) {
  var i = e.target.closest && e.target.closest('[data-rapida]');
  if (i && e.key === 'Enter') { e.preventDefault(); var id = Number(i.getAttribute('data-rapida')); crearRapida(id, i).then(function () { var n = raiz.querySelector('[data-rapida="' + id + '"]'); if (n) n.focus(); }); }
});
function htmlHija(t) {
  return '<div class="g-hija' + (t.aviso ? ' av-' + t.aviso : '') + (t.estado === 'hecha' ? ' hecha' : '') + '" data-abrir="' + t.id + '">' + (D.permisos.editar ? btnCompletar(t) : '<span class="punto f-' + t.estado + '"></span>') + '<span class="h-tit">' + esc(t.titulo) + '</span>' +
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
    th('horas_reales', 'Horas (real / est.)', 'num') + th('coste_total', 'Coste (real / prev.)', 'num') + '</tr></thead><tbody>' +
    lista.map(function (t) {
      return '<tr data-id="' + t.id + '" class="' + (t.aviso ? 'av-' + t.aviso : '') + '"><td class="tit">' + (D.permisos.editar ? btnCompletar(t) : '') + esc(t.titulo) + (t.progreso && t.progreso.subtareas ? ' <span class="gris">· ' + t.progreso.porcentaje + '% (' + t.progreso.hechas + '/' + t.progreso.total + ')</span>' : '') + '</td><td class="gris">' + esc(t.padre_titulo || '') + '</td><td>' + htmlAreas(t) + '</td>' +
        '<td>' + esc(t.responsable_nombre || '—') + '</td><td><span class="prio ' + t.prioridad + '">' + esc(D.prioridades[t.prioridad]) + '</span></td>' +
        '<td><span class="fase f-' + t.estado + '">' + esc(D.estados[t.estado]) + '</span></td><td>' + (etiquetaFecha(t) || '—') + '</td>' +
        '<td class="num">' + (t.horas_reales != null || t.horas_estimadas != null ? horas(t.horas_reales) + ' / ' + horas(t.horas_estimadas) : '—') + '</td>' +
        '<td class="num' + (t.coste_previsto && costeDe(t) > Number(t.coste_previsto) ? ' pasado' : '') + '">' + (costeDe(t) || t.coste_previsto != null ? euros(costeDe(t)) + ' / ' + euros(t.coste_previsto) : '—') + '</td></tr>';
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
  if ((b = e.target.closest('[data-completar]'))) { e.stopPropagation(); return completar(Number(b.getAttribute('data-completar'))); }
  if ((b = e.target.closest('[data-colmovil]'))) { colMovil = b.getAttribute('data-colmovil'); if (filtroEstado) filtroEstado = colMovil; return pintar(); }
  if ((b = e.target.closest('[data-fase]'))) { var f = b.getAttribute('data-fase'); filtroEstado = filtroEstado === f ? '' : f; return pintar(); }
  if ((b = e.target.closest('[data-aviso]'))) { var a = b.getAttribute('data-aviso'); filtroAviso = filtroAviso === a ? '' : a; return pintar(); }
  if ((b = e.target.closest('[data-plegar]'))) {
    var gid = Number(b.getAttribute('data-plegar'));
    plegadas = plegadas.indexOf(gid) >= 0 ? plegadas.filter(function (x) { return x !== gid; }) : plegadas.concat(gid);
    guardarPlegadas(); return pintar();
  }
  if ((b = e.target.closest('[data-plegar-todas]'))) { plegadas = b.getAttribute('data-plegar-todas') === '1' ? grandes().map(function (g) { return g.id; }) : []; guardarPlegadas(); return pintar(); }
  if ((b = e.target.closest('[data-rapida-btn]'))) { var idr = b.getAttribute('data-rapida-btn'); return crearRapida(Number(idr), raiz.querySelector('[data-rapida="' + idr + '"]')); }
  if (e.target.closest('[data-rapida]')) return;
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

// ✓ Completada en un clic (si ya está hecha, vuelve a En curso)
function completar(id, desdeFicha) {
  var t = D.tareas.find(function (x) { return x.id === id; }); if (!t) return;
  var antes = t.estado, nuevo = antes === 'hecha' ? 'en_curso' : 'hecha';
  t.estado = nuevo; pintar();
  return api('PUT', '/api/tareas/' + id, { estado: nuevo })
    .then(function () { toast(nuevo === 'hecha' ? '✓ Completada' : 'Reabierta: vuelve a En curso'); return cargar(); })
    .then(function () { if (desdeFicha && abierta) abrir(abierta.id); })
    .catch(function (e) { t.estado = antes; pintar(); toast(e.message); });
}
// ── Ficha (nueva o existente) ──
var modal = $('tr-modal');
modal.addEventListener('click', function (e) { if (e.target.getAttribute && e.target.getAttribute('data-cerrar')) cerrar(); });
function alTeclado(e) { if (!raiz.isConnected) return window.removeEventListener('keydown', alTeclado); if (e.key === 'Escape' && !modal.classList.contains('oculto')) cerrar(); }
window.addEventListener('keydown', alTeclado);
// Modo «solo» (14 dic 2026, Sergio): desde una incidencia se abre solo esa tarea en una
// ventana encima; al cerrarla se vuelve a Incidencias (OPCIONES.alCerrar).
var SOLO = PARAMS.get('solo') === '1';
function cerrar() {
  modal.classList.add('oculto'); abierta = null;
  if (SOLO && OPCIONES.alCerrar) { var f = OPCIONES.alCerrar; OPCIONES.alCerrar = null; f(); }
}

function opciones(obj, sel) { return Object.keys(obj).map(function (k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(obj[k]) + '</option>'; }).join(''); }
function abrirNueva(estado, padreId) {
  var padre = padreId && D.tareas.find(function (x) { return x.id === padreId; });
  abierta = { id: null, titulo: '', descripcion: '', areas: padre ? areasDe(padre) : ['administracion'], prioridad: 'media', estado: estado || 'pendiente', responsables: padre ? respDe(padre) : [D.yo], checklist: [], padre_id: padre ? padre.id : null };
  pintarFicha();
}
function abrir(id) {
  var t = D.tareas.find(function (x) { return x.id === id; });
  if (!t) { toast('Esa tarea ya no está en el tablero'); if (SOLO) cerrar(); return; }
  abierta = JSON.parse(JSON.stringify(t));
  pintarFicha();
  api('GET', '/api/tareas/' + id + '/seguimiento').then(function (d) { if (abierta && abierta.id === id) pintarSeguimiento(d.seguimiento); }).catch(function () {});
  cargarExtras(id);
}
function pintarFicha() {
  var t = abierta, ed = D.permisos.editar, dis = ed ? '' : ' disabled';
  var chipsAreas = htmlChips('f-areas', Object.keys(D.areas).map(function (k) { return { v: k, t: D.areas[k] }; }), areasDe(t), !ed);
  var chipsResp = htmlChips('f-resps', D.usuarios.map(function (u) { return { v: u.usuario, t: u.nombre }; }), respDe(t), !ed);
  var v = function (n) { return n == null ? '' : String(n).replace('.', ','); };
  var hijas = t.id ? D.tareas.filter(function (x) { return x.padre_id === t.id; }) : [];
  // Pertenece a: solo tareas que no son subtareas; si esta tiene subtareas, no puede colgar de otra
  var posibles = D.tareas.filter(function (x) { return !x.padre_id && x.id !== t.id; });
  var selPadre = '<option value="">— Ninguna (tarea principal) —</option>' + (ed && !hijas.length ? '<option value="__nueva">+ Crear tarea grande nueva…</option>' : '') + posibles.map(function (x) { return '<option value="' + x.id + '"' + (x.id === t.padre_id ? ' selected' : '') + '>' + esc(x.titulo) + '</option>'; }).join('');
  $('tr-ventana').innerHTML =
    '<div class="v-cab"><b>' + (t.id ? 'Tarea' : 'Nueva tarea') + '</b><button type="button" class="x" data-cerrar="1">×</button></div>' +
    '<div class="v-cuerpo">' +
      '<input id="f-titulo" class="titulo" type="text" maxlength="200" placeholder="Título de la tarea" value="' + esc(t.titulo) + '"' + dis + '>' +
      '<div class="rejilla">' +
        '<label>Fase<select id="f-estado"' + dis + '>' + opciones(D.estados, t.estado) + '</select></label>' +
        '<div class="doble campo-chips"><span class="lbl">Áreas <small>(una o varias)</small></span>' + chipsAreas + '</div>' +
        '<div class="doble campo-chips"><span class="lbl">Responsables <small>(uno o varios)</small></span>' + chipsResp + '</div>' +
        '<label>Prioridad<select id="f-prio"' + dis + '>' + opciones(D.prioridades, t.prioridad) + '</select></label>' +
        '<label>Fecha límite<input id="f-fecha" type="date" value="' + esc(t.fecha_limite || '') + '"' + dis + '></label>' +
        '<label>Horas estimadas<input id="f-he" type="text" inputmode="decimal" value="' + v(t.horas_estimadas) + '"' + dis + '></label>' +
        '<label>Horas reales<input id="f-hr" type="text" inputmode="decimal" value="' + v(t.horas_reales) + '"' + dis + '></label>' +
        '<label>Coste previsto (€)<input id="f-cp" type="text" inputmode="decimal" value="' + v(t.coste_previsto) + '"' + dis + '></label>' +
        '<label>€ por hora<input id="f-ph" type="text" inputmode="decimal" placeholder="Para el coste del tiempo" value="' + v(t.precio_hora) + '"' + dis + '></label>' +
        '<label>Otros gastos (€)<input id="f-cr" type="text" inputmode="decimal" title="Gastos sin factura asociada" value="' + v(t.coste_real) + '"' + dis + '></label>' +
        '<label class="doble">Pertenece a (tarea grande)<select id="f-padre"' + (ed && !hijas.length ? '' : ' disabled') + (hijas.length ? ' title="Tiene subtareas: es una tarea grande"' : '') + '>' + selPadre + '</select><span id="f-padre-nueva" class="padre-nueva oculto"><input id="f-padre-txt" type="text" placeholder="Nombre de la tarea grande"><button type="button" id="f-padre-crear">Crear</button></span></label>' +
      '</div>' +
      (t.id && !t.padre_id ? '<div class="bloque"><div class="sub">Subtareas' + (hijas.length ? '' : ' <span>· conviértela en tarea grande añadiéndole tareas más pequeñas</span>') + '</div>' +
        (hijas.length ? htmlBarra(t.progreso) + '<div class="g-hijas">' + hijas.sort(function (a, b) { return COLS.indexOf(a.estado) - COLS.indexOf(b.estado); }).map(htmlHija).join('') + '</div>' +
          '<div class="gris">Total con subtareas: ' + horas(t.progreso.horas_reales) + ' de ' + horas(t.progreso.horas_estimadas) + ' · coste real ' + euros(t.progreso.coste_real) + ' de ' + euros(t.progreso.coste_previsto) + ' previsto</div>' : '') +
        (ed ? htmlRapida(t.id) + '<button type="button" class="enlace" id="f-sub-add">o crear subtarea con todos los datos…</button>' : '') + '</div>' : '') +
      (t.id ? '<div class="bloque coste-caja" id="f-coste">' + htmlCoste(t.coste) + '</div>' : '') +
      '<label class="bloque">Descripción<textarea id="f-desc" rows="3" placeholder="Detalles, enlaces, notas…"' + dis + '>' + esc(t.descripcion || '') + '</textarea></label>' +
      '<div class="bloque"><div class="sub">Checklist <span id="f-ch-prog"></span></div><div id="f-check"></div>' +
        (ed ? '<div class="ch-nuevo"><input id="f-ch-txt" type="text" placeholder="Añadir subtarea y pulsar Enter"><button type="button" id="f-ch-add">Añadir</button></div>' : '') + '</div>' +
      (t.id ? '<div class="bloque"><div class="sub">Adjuntos <span>· imágenes y documentos</span></div><div id="f-adj" class="adjuntos"><div class="gris">Cargando…</div></div>' +
        (ed ? '<label class="subir">📎 Añadir archivos<input id="f-adj-input" type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.zip"></label>' : '') + '</div>' : '') +
      (t.id && D.permisos.facturas ? '<div class="bloque"><div class="sub">Facturas de proveedor <span>· su base sin IVA suma como compras</span></div><div id="f-fact" class="facturas"><div class="gris">Cargando…</div></div>' +
        (ed && window.ORUMSubirFactura ? '<div class="fact-subir"><label class="subir prim">📷 Subir factura nueva<input id="f-fact-subir" type="file" multiple accept="image/*,application/pdf"></label>' +
          '<label class="fp">Forma de pago <select id="f-fact-fp"><option value="">Pendiente de pago</option>' + ORUMSubirFactura.FORMAS_PAGO.map(function (f) { return '<option>' + f + '</option>'; }).join('') + '</select></label></div>' +
          '<div class="gris nota-subir">Se lee y se contabiliza igual que en Facturas Proveedores: no hace falta subirla otra vez allí.</div><div id="f-fact-subidas" class="fact-subidas"></div>' : '') +
        (ed ? '<div class="ch-nuevo"><input id="f-fact-q" type="search" placeholder="O busca una ya subida: proveedor, nº o concepto"><button type="button" id="f-fact-buscar">Buscar</button></div><div id="f-fact-res" class="fact-res"></div>' : '') + '</div>' : '') +
      (t.id ? '<div class="bloque" id="f-inc"></div>' : '') +
      (t.id ? '<div class="bloque"><div class="sub">Comentarios e historial</div><div id="f-seg" class="seg"><div class="gris">Cargando…</div></div>' +
        (ed ? '<div class="ch-nuevo"><textarea id="f-com" rows="2" placeholder="Escribe un comentario"></textarea><button type="button" id="f-com-add">Comentar</button></div>' : '') + '</div>' : '') +
      (t.id ? '<div class="gris pie-info">Creada por ' + esc(t.creado_por_nombre || t.creado_por) + ' el ' + fechaHora(t.creado_en) + (t.hecha_en ? ' · Hecha el ' + fechaHora(t.hecha_en) : '') + '</div>' : '') +
    '</div>' +
    '<div class="v-pie">' +
      (t.id && t.puede_archivar ? '<button type="button" class="btn peli" id="f-archivar">Archivar</button>' : '') + '<span class="esp"></span>' +
      (t.id && ed ? '<button type="button" class="btn ' + (t.estado === 'hecha' ? 'sec' : 'ok') + '" id="f-completar">' + (t.estado === 'hecha' ? 'Reabrir' : '✓ Completada') + '</button>' : '') +
      '<button type="button" class="btn sec" data-cerrar="1">' + (ed ? 'Cancelar' : 'Cerrar') + '</button>' +
      (ed ? '<button type="button" class="btn pri" id="f-guardar">' + (t.id ? 'Guardar' : 'Crear tarea') + '</button>' : '') +
    '</div>';
  modal.classList.remove('oculto');
  [].forEach.call($('tr-ventana').querySelectorAll('[data-abrir]'), function (n) { n.onclick = function (e) {
    var c = e.target.closest('[data-completar]');
    if (c) { var padre = abierta.id; return completar(Number(c.getAttribute('data-completar'))).then(function () { abrir(padre); }); }
    abrir(Number(n.getAttribute('data-abrir')));
  }; });
  pintarChecklist();
  pintarIncidencia();
  if (ed) {
    $('f-guardar').onclick = guardar;
    $('f-ch-add').onclick = anadirCheck;
    $('f-ch-txt').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); anadirCheck(); } };
    if ($('f-com-add')) $('f-com-add').onclick = comentar;
    if ($('f-archivar')) $('f-archivar').onclick = archivar;
    if ($('f-sub-add')) $('f-sub-add').onclick = function () { abrirNueva('pendiente', abierta.id); };
    // Chips: pulsar para marcar o desmarcar (área: al menos una)
    [].forEach.call($('tr-ventana').querySelectorAll('.chips .chip'), function (c) { c.onclick = function () {
      if (c.classList.contains('on') && c.parentNode.id === 'f-areas' && c.parentNode.querySelectorAll('.chip.on').length === 1) return toast('Deja al menos un área');
      c.classList.toggle('on');
    }; });
    var rap = $('tr-ventana').querySelector('[data-rapida]');
    if (rap) {
      var crearEnFicha = function () { var id = abierta.id; crearRapida(id, rap).then(function () { if (abierta && abierta.id === id) { abrir(id); setTimeout(function () { var n = $('tr-ventana').querySelector('[data-rapida]'); if (n) n.focus(); }, 60); } }); };
      rap.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); crearEnFicha(); } };
      $('tr-ventana').querySelector('[data-rapida-btn]').onclick = crearEnFicha;
    }
    if ($('f-completar')) $('f-completar').onclick = function () { this.disabled = true; completar(abierta.id, true); };
    $('f-padre').onchange = function () { var n = this.value === '__nueva'; $('f-padre-nueva').classList.toggle('oculto', !n); if (n) $('f-padre-txt').focus(); };
    $('f-padre-crear').onclick = crearPadre;
    $('f-padre-txt').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); crearPadre(); } };
    if ($('f-adj-input')) $('f-adj-input').onchange = subirAdjuntos;
    if ($('f-fact-subir')) $('f-fact-subir').onchange = subirFacturas;
    if ($('f-fact-buscar')) { $('f-fact-buscar').onclick = buscarFacturas; $('f-fact-q').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); buscarFacturas(); } }; }
    if (!t.id) setTimeout(function () { $('f-titulo').focus(); }, 30);
  }
}
// Incidencia enlazada (24 dic 2026, Sergio): la que ya tiene, o crearla desde la tarea
function pintarIncidencia(eligiendo) {
  var c = $('f-inc'), t = abierta; if (!c) return;
  var crear = !t.incidencia_id && D.permisos.editar && t.estado !== 'hecha';
  if (!t.incidencia_id && !crear) { c.innerHTML = ''; return; }
  var tipos = D.tipos_incidencia, propuesto = D.tipo_de_area[areasDe(t)[0]];
  c.innerHTML = '<div class="sub">Incidencia <span>· al completar una se cierra también la otra</span></div>' +
    (t.incidencia_id ? '<div class="gris">⚠ Incidencia #' + t.incidencia_id + '</div>' + (SOLO ? '' : '<button type="button" class="enlace" id="f-inc-abrir">Abrir incidencia</button>')
      : !eligiendo ? '<button type="button" class="btn sec" id="f-inc-nueva">⚠ Crear incidencia</button>'
      : '<div class="gris">¿De qué tipo es? Se crea con el título y la descripción guardados de esta tarea.</div><div style="height:8px"></div>' +
        htmlChips('f-inc-tipo', Object.keys(tipos).map(function (k) { return { v: k, t: tipos[k] }; }), [propuesto], false) +
        '<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn pri" id="f-inc-ok">Crear incidencia</button><button type="button" class="btn sec" id="f-inc-no">Cancelar</button></div>');
  if ($('f-inc-abrir')) $('f-inc-abrir').onclick = function () {
    if (typeof window.cargarIncidencias === 'function') { var id = t.incidencia_id; cerrar(); return window.cargarIncidencias({ id: id }); }
    location.href = '/incidencias?id=' + t.incidencia_id + '&volver=/tareas';
  };
  if ($('f-inc-nueva')) $('f-inc-nueva').onclick = function () { pintarIncidencia(true); };
  if (!$('f-inc-ok')) return;
  var chips = c.querySelectorAll('.chip');
  [].forEach.call(chips, function (b) { b.onclick = function () { [].forEach.call(chips, function (x) { x.classList.toggle('on', x === b); }); }; });
  $('f-inc-no').onclick = function () { pintarIncidencia(); };
  $('f-inc-ok').onclick = function () {
    var b = this; b.disabled = true;
    api('POST', '/api/tareas/' + t.id + '/incidencia', { tipo: leerChips('f-inc-tipo')[0] }).then(function (d) {
      toast(d.ya_existia ? 'Ya tenía la incidencia #' + d.incidencia.id : 'Incidencia #' + d.incidencia.id + ' creada');
      t.incidencia_id = d.incidencia.id;
      if (abierta === t) pintarIncidencia();
      cargar();
    }).catch(function (e) { b.disabled = false; toast(e.message); });
  };
}
// Desglose del coste real: compras (facturas) + tiempo (horas × €/h) + otros gastos
function htmlCoste(c) {
  if (!c) return '';
  return '<div class="sub">Coste real <b>' + euros(c.total) + '</b></div><div class="coste-partes">' +
    '<span>🧾 Compras <b>' + euros(c.compras) + '</b></span><span>⏱ Tiempo <b>' + euros(c.tiempo) + '</b></span><span>Otros <b>' + euros(c.otros) + '</b></span></div>';
}
// Crear una tarea grande nueva desde «Pertenece a» y elegirla
function crearPadre() {
  var txt = $('f-padre-txt').value.trim();
  if (!txt) return toast('Escribe el nombre de la tarea grande');
  $('f-padre-crear').disabled = true;
  api('POST', '/api/tareas', { titulo: txt, areas: leerChips('f-areas'), responsables: leerChips('f-resps'), prioridad: 'media', estado: 'en_curso' }).then(function (d) {
    var t = d.tarea;
    D.tareas.push(Object.assign({ progreso: { subtareas: 0, hechas: 0, total: 0, porcentaje: 0, por_estado: {} }, comentarios: 0 }, t));
    var sel = $('f-padre'), op = document.createElement('option');
    op.value = t.id; op.textContent = t.titulo; sel.appendChild(op); sel.value = String(t.id);
    $('f-padre-nueva').classList.add('oculto'); $('f-padre-txt').value = '';
    toast('Tarea grande creada. Guarda para dejar esta tarea dentro.');
  }).catch(function (e) { toast(e.message); }).then(function () { var b = $('f-padre-crear'); if (b) b.disabled = false; });
}
function cargarExtras(id) {
  return api('GET', '/api/tareas/' + id + '/extras').then(function (d) {
    if (!abierta || abierta.id !== id) return;
    pintarAdjuntos(d.adjuntos); pintarFacturas(d.facturas);
    if ($('f-coste')) $('f-coste').innerHTML = htmlCoste(d.coste);
  }).catch(function (e) { if ($('f-adj')) $('f-adj').innerHTML = '<div class="gris">' + esc(e.message) + '</div>'; });
}
function pintarAdjuntos(lista) {
  var c = $('f-adj'); if (!c) return;
  c.innerHTML = lista.map(function (a) {
    var img = /^image\//.test(a.mime || '') && a.url;
    return '<div class="adj">' + '<a href="' + esc(a.url || '#') + '" target="_blank" rel="noopener" class="adj-vista">' + (img ? '<img src="' + esc(a.url) + '" alt="">' : '<span class="adj-ico">' + (/pdf/.test(a.mime || '') ? 'PDF' : '📄') + '</span>') + '</a>' +
      '<div class="adj-info"><a href="' + esc(a.url || '#') + '" target="_blank" rel="noopener">' + esc(a.nombre) + '</a><small>' + (a.tamano ? tamano(a.tamano) + ' · ' : '') + esc(a.usuario_nombre) + '</small></div>' +
      (a.puede_quitar ? '<button type="button" class="ch-quitar" data-quitar-adj="' + a.id + '" title="Quitar">×</button>' : '') + '</div>';
  }).join('') || '<div class="gris">Sin adjuntos.</div>';
  [].forEach.call(c.querySelectorAll('[data-quitar-adj]'), function (b) { b.onclick = function () {
    if (!confirm('¿Quitar este archivo?')) return;
    var id = abierta.id;
    api('DELETE', '/api/tareas/' + id + '/adjuntos/' + b.getAttribute('data-quitar-adj')).then(function () { cargarExtras(id); cargar(); }).catch(function (e) { toast(e.message); });
  }; });
}
function subirAdjuntos() {
  var inp = $('f-adj-input'), fs = inp.files; if (!fs || !fs.length) return;
  var fd = new FormData(); [].forEach.call(fs, function (f) { fd.append('archivos', f); });
  var id = abierta.id;
  toast('Subiendo ' + fs.length + ' archivo' + (fs.length === 1 ? '' : 's') + '…');
  fetch('/api/tareas/' + id + '/adjuntos', { method: 'POST', body: fd })
    .then(function (r) { return r.json().then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); })
    .then(function () { inp.value = ''; toast('Archivos subidos'); cargarExtras(id); cargar(); })
    .catch(function (e) { inp.value = ''; toast(e.message); });
}
function htmlFactura(f, quitar) {
  return '<div class="fact"><div class="fact-info"><b>' + esc(f.proveedor || '—') + '</b><small>' + esc([f.numero, f.fecha ? fechaCorta(f.fecha) : '', f.concepto].filter(Boolean).join(' · ')) + '</small></div>' +
    '<span class="fact-imp' + (f.base < 0 ? ' neg' : '') + '" title="Base sin IVA' + (f.total ? ' · total ' + euros(f.total) : '') + '">' + euros(f.base) + '</span>' +
    '<a class="fact-ver" href="/api/facturas-proveedores/' + encodeURIComponent(f.file_id) + '/archivo" target="_blank" rel="noopener">Ver</a>' +
    (quitar ? (D.permisos.editar ? '<button type="button" class="ch-quitar" data-quitar-fact="' + esc(f.file_id) + '" title="Quitar">×</button>' : '') : '<button type="button" class="fact-add" data-add-fact="' + esc(f.file_id) + '">Asociar</button>') + '</div>';
}
function pintarFacturas(lista) {
  var c = $('f-fact'); if (!c) return;
  abierta._facturas = lista.map(function (f) { return f.file_id; });
  c.innerHTML = lista.map(function (f) { return htmlFactura(f, true); }).join('') || '<div class="gris">Sin facturas asociadas.</div>';
  [].forEach.call(c.querySelectorAll('[data-quitar-fact]'), function (b) { b.onclick = function () {
    var id = abierta.id;
    api('DELETE', '/api/tareas/' + id + '/facturas/' + encodeURIComponent(b.getAttribute('data-quitar-fact'))).then(function () { cargarExtras(id); cargar(); }).catch(function (e) { toast(e.message); });
  }; });
}
// Sube facturas nuevas por el camino de Proveedores y las asocia a la tarea
function subirFacturas() {
  var inp = $('f-fact-subir'), files = [].slice.call(inp.files || []); if (!files.length) return;
  var id = abierta.id, fp = $('f-fact-fp').value, caja = $('f-fact-subidas');
  inp.value = '';
  var asociar = function (fileId) { return api('POST', '/api/tareas/' + id + '/facturas', { file_id: fileId }).catch(function (e) { if (!/ya está asociada/.test(e.message)) throw e; }); };
  var siguiente = Promise.resolve();
  files.forEach(function (f) {
    var fila = document.createElement('div'); fila.className = 'fact-subida'; fila.innerHTML = '<b>' + esc(f.name) + '</b><span>Subiendo y leyendo con la IA…</span>';
    caja.appendChild(fila);
    var estado = function (txt, cls) { fila.querySelector('span').innerHTML = txt; if (cls) fila.classList.add(cls); };
    siguiente = siguiente.then(function () {
      return ORUMSubirFactura.subir(f).then(function (d) {
        if (d.duplicada) {
          // Ya estaba subida: se busca la que hay y se asocia esa
          return api('GET', '/api/tareas/facturas/buscar?q=' + encodeURIComponent(d.numero || '')).then(function (b) {
            var o = b.facturas.find(function (x) { return String(x.numero || '') === String(d.numero || '') && String(x.proveedor || '') === String(d.proveedor || ''); });
            if (!o) return estado('Ya estaba subida (' + esc(d.proveedor) + ' nº ' + esc(d.numero || '') + '). Búscala abajo para asociarla.', 'aviso');
            return asociar(o.file_id).then(function () { estado('Ya estaba subida: se ha asociado la que había (' + esc(d.proveedor) + ' nº ' + esc(d.numero || '') + ')', 'ok'); });
          });
        }
        var l = d.lectura || {};
        return asociar(d.fileId).then(function () {
          var mat = d.es_vehiculo ? (d.matricula_sugerida || '') : '';
          return d.adjuntado ? null : ORUMSubirFactura.completar(d.fileId, fp, mat);
        }).then(function () {
          estado('✔ <b>' + esc(d.proveedor) + '</b>' + (d.proveedor_nuevo ? ' (nuevo)' : '') + ' · nº ' + esc(l.numero || '—') + (l.total ? ' · ' + euros(l.total) : '') + ' · ' + esc(fp || 'pendiente de pago') +
            (l.confianza === 'baja' ? '<br>⚠ Lectura dudosa: revísala en Facturas Proveedores' : '') + (d.es_vehiculo && !d.matricula_sugerida ? '<br>Es de vehículo: pon la matrícula en Facturas Proveedores' : ''), 'ok');
        });
      }).catch(function (e) { estado('✖ ' + esc(e.message), 'mal'); });
    });
  });
  siguiente.then(function () { if (abierta && abierta.id === id) cargarExtras(id); cargar(); });
}
function buscarFacturas() {
  var q = $('f-fact-q').value.trim(), res = $('f-fact-res');
  res.innerHTML = '<div class="gris">Buscando…</div>';
  api('GET', '/api/tareas/facturas/buscar?q=' + encodeURIComponent(q)).then(function (d) {
    var ya = abierta._facturas || [];
    var lista = d.facturas.filter(function (f) { return ya.indexOf(f.file_id) < 0; });
    res.innerHTML = lista.map(function (f) { return htmlFactura(f, false); }).join('') || '<div class="gris">No encuentro facturas con eso.</div>';
    [].forEach.call(res.querySelectorAll('[data-add-fact]'), function (b) { b.onclick = function () {
      var id = abierta.id; b.disabled = true;
      api('POST', '/api/tareas/' + id + '/facturas', { file_id: b.getAttribute('data-add-fact') })
        .then(function () { b.closest('.fact').remove(); toast('Factura asociada'); cargarExtras(id); cargar(); })
        .catch(function (e) { b.disabled = false; toast(e.message); });
    }; });
  }).catch(function (e) { res.innerHTML = '<div class="gris">' + esc(e.message) + '</div>'; });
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
    titulo: $('f-titulo').value, estado: $('f-estado').value, areas: leerChips('f-areas'), responsables: leerChips('f-resps'), prioridad: $('f-prio').value,
    fecha_limite: $('f-fecha').value, horas_estimadas: $('f-he').value, horas_reales: $('f-hr').value, coste_previsto: $('f-cp').value, coste_real: $('f-cr').value,
    descripcion: $('f-desc').value, checklist: abierta.checklist || [], padre_id: $('f-padre').value === '__nueva' ? (abierta.padre_id || '') : $('f-padre').value, precio_hora: $('f-ph').value
  };
}
function guardar() {
  var b = $('f-guardar'), datos = leerFicha();
  if (!datos.titulo.trim()) return toast('Escribe el título de la tarea');
  if (!datos.areas.length) return toast('Elige al menos un área');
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

entrar();
setInterval(function () { if (modal.classList.contains('oculto') && arrastrando == null) cargar(); }, 60000);
});
