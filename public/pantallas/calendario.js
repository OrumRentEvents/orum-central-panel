// Calendario: la misma pantalla en el panel (sin iframe) y en la página suelta /calendario.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("calendario", "<div class=\"cab\">\n  <div class=\"cab-top\">\n    <button id=\"btn-volver\" class=\"oculto\">&lsaquo; Inicio</button>\n    <h1>Calendario</h1>\n    <button id=\"btn-actualizar\">Actualizar</button>\n  </div>\n  <div class=\"tabs oculto\" id=\"tabs\"><button data-pest=\"calendario\" class=\"on\">Calendario</button><button data-pest=\"cuadrante\">Cuadrante</button><button data-pest=\"turnos\">Horario habitual</button></div>\n</div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>\n<div id=\"ventana-cont\"></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Calendario (nov 2026). Reuniones y visitas vienen de Google Calendar de cada
// usuario (se crean en Google; aquí solo se ven), vacaciones y descansos de la
// Bolsa de horas, turnos de las tablas de turnos y citas de taller de Vehículos.
// API en lib/calendario.js. Misma pantalla en la app (/calendario) y en el panel (?embebido=1).
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
var TIPOS = {
  reunion: { nombre: 'Reuniones', corto: 'Reunión', color: 'var(--reunion)' },
  visita: { nombre: 'Visitas comerciales', corto: 'Visita', color: 'var(--visita)' },
  vacaciones: { nombre: 'Vacaciones', corto: 'Vacaciones', color: 'var(--vacaciones)' },
  descanso: { nombre: 'Descansos', corto: 'Descanso', color: 'var(--descanso)' },
  permiso: { nombre: 'Permisos', corto: 'Permiso', color: 'var(--permiso)' },
  turno: { nombre: 'Turnos', corto: 'Turno', color: 'var(--turno)' },
  taller: { nombre: 'Citas de taller', corto: 'Taller', color: 'var(--taller)' }
};
var DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
var USUARIO = null, D = null, pestana = 'calendario';
var vista = window.innerWidth < 700 ? 'semana' : 'mes';
var ancla = hoyISO(); // un día dentro del mes o la semana que se ve
var activos = null;   // tipos marcados en los filtros
var persona = '';     // filtro por persona ('' = todas)
var T = null;         // datos de la pestaña Turnos

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2600); }
function pedir(url, metodo, cuerpo) {
  return fetch(url, { method: metodo || 'GET', headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
// Fechas como 'YYYY-MM-DD' en hora local
function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function hoyISO() { return iso(new Date()); }
function deISO(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function sumar(s, n) { var d = deISO(s); d.setDate(d.getDate() + n); return iso(d); }
function lunesDe(s) { var d = deISO(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return iso(d); }
function mayus(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
function textoDia(s, conAnio) { return mayus(deISO(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: conAnio ? 'numeric' : undefined })); }
function horaDe(ts) { return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }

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
  if (!EMBEBIDO) { var b = document.getElementById('btn-volver'); b.classList.remove('oculto'); b.onclick = function () { location.href = '/movil'; }; }
  var g = PARAMS.get('google');
  if (g) {
    toast(g === 'conectado' ? 'Google Calendar conectado' : g === 'cancelado' ? 'No se ha conectado Google' : 'No se ha podido conectar Google. Inténtalo otra vez.');
    if (!EMBEBIDO) history.replaceState(null, '', location.pathname); // en el panel la dirección la limpia el propio panel
  }
  try { var f = JSON.parse(localStorage.getItem('orum_calendario_filtros') || 'null'); if (f && Array.isArray(f.activos)) { activos = f.activos; if (!f.permisos && activos.length) activos.push('permiso'); } } catch (e) {}
  // Dentro de la pantalla Horarios (?pestana=cuadrante|turnos&solo=1): solo esa parte, sin cabecera ni pestañas
  var p = PARAMS.get('pestana');
  if (PARAMS.get('solo') === '1') document.querySelector('.cab').classList.add('oculto');
  if (p === 'cuadrante' || p === 'turnos') { pestana = p; return p === 'turnos' ? cargarTurnos() : cargarCuadrante(); }
  cargar();
}
document.getElementById('btn-actualizar').onclick = function () { pestana === 'turnos' ? cargarTurnos() : pestana === 'cuadrante' ? cargarCuadrante() : cargar(); };
document.getElementById('tabs').addEventListener('click', function (e) {
  var b = e.target.closest('[data-pest]'); if (!b) return;
  pestana = b.getAttribute('data-pest');
  [].forEach.call(document.querySelectorAll('#tabs button'), function (x) { x.classList.toggle('on', x === b); });
  pestana === 'turnos' ? cargarTurnos() : pestana === 'cuadrante' ? cargarCuadrante() : pintar();
});

// ── Rango que se ve ──
function rango() {
  if (vista === 'semana') { var l = lunesDe(ancla); return { desde: l, hasta: sumar(l, 6) }; }
  var d = deISO(ancla), primero = iso(new Date(d.getFullYear(), d.getMonth(), 1)), ultimo = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  var desde = lunesDe(primero), hasta = sumar(lunesDe(ultimo), 6);
  return { desde: desde, hasta: hasta };
}
function cargar() {
  var r = rango();
  if (!D) document.getElementById('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  return pedir('/api/calendario?desde=' + r.desde + '&hasta=' + r.hasta).then(function (d) {
    D = d;
    if (!activos) activos = d.tipos.slice();
    activos = activos.filter(function (t) { return d.tipos.indexOf(t) !== -1; });
    document.getElementById('tabs').classList.toggle('oculto', d.tipos.indexOf('turno') === -1);
    if (pestana === 'calendario') pintar();
  }).catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="cargando">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function mover(n) {
  if (vista === 'semana') ancla = sumar(ancla, 7 * n);
  else { var d = deISO(ancla); ancla = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
  D = D && { ...D, eventos: [] };
  cargar();
}
function guardarFiltros() { try { localStorage.setItem('orum_calendario_filtros', JSON.stringify({ activos: activos, permisos: true })); } catch (e) {} }

// ── Eventos por día ──
// Día local de inicio y fin de un evento (los de hora se pasan a la hora de aquí)
function diasDe(ev) {
  if (ev.todo_el_dia) return { ini: ev.inicio.slice(0, 10), fin: (ev.fin || ev.inicio).slice(0, 10) };
  var ini = iso(new Date(ev.inicio)), finD = new Date(ev.fin || ev.inicio);
  // Si acaba justo a medianoche, el último día es el anterior
  if (finD.getHours() === 0 && finD.getMinutes() === 0 && +finD > +new Date(ev.inicio)) finD = new Date(+finD - 60000);
  return { ini: ini, fin: iso(finD) };
}
function visibles() {
  return (D.eventos || []).filter(function (e) { return activos.indexOf(e.tipo) !== -1 && (!persona || e.persona === persona); });
}
function porDia(lista, desde, hasta) {
  var out = {};
  lista.forEach(function (e) {
    var r = diasDe(e), f = r.ini < desde ? desde : r.ini, fin = r.fin > hasta ? hasta : r.fin, i = 0;
    while (f <= fin && i++ < 62) { (out[f] = out[f] || []).push(e); f = sumar(f, 1); }
  });
  var orden = { vacaciones: 0, descanso: 1, permiso: 1, taller: 2, reunion: 3, visita: 3, turno: 4 };
  Object.keys(out).forEach(function (k) {
    out[k].sort(function (a, b) {
      return (a.todo_el_dia === b.todo_el_dia ? 0 : a.todo_el_dia ? -1 : 1) || (orden[a.tipo] - orden[b.tipo]) ||
        String(a.todo_el_dia ? '' : a.inicio).localeCompare(String(b.todo_el_dia ? '' : b.inicio)) || String(a.persona || '').localeCompare(String(b.persona || ''), 'es');
    });
  });
  return out;
}
function etiquetaEvento(e) {
  // En reuniones y visitas el nombre solo sale si no son mías (Dirección ve las de todos)
  var quien = e.persona && (e.tipo !== 'reunion' && e.tipo !== 'visita' || (USUARIO && e.usuario !== String(USUARIO.usuario).toLowerCase())) ? e.persona : '';
  if (e.tipo === 'turno') return (quien ? nombreCorto(quien) + ' ' : '') + e.titulo;
  if (e.tipo === 'vacaciones' || e.tipo === 'descanso' || e.tipo === 'permiso') return nombreCorto(e.persona) + (e.medio ? ' · ½' : '');
  return (e.todo_el_dia ? '' : horaDe(e.inicio) + ' ') + e.titulo + (quien ? ' · ' + nombreCorto(quien) : '');
}
// «AGUILERA MARTIN, JESUS» → «Jesus Aguilera»; otros nombres, tal cual
function nombreCorto(n) {
  n = String(n || '');
  var m = n.match(/^([^,]+),\s*(.+)$/);
  if (!m) return n;
  var cap = function (s) { return s.toLowerCase().replace(/(^|\s)\S/g, function (x) { return x.toUpperCase(); }); };
  return cap(m[2].split(' ')[0]) + ' ' + cap(m[1].split(' ')[0]);
}

// ── Pintar ──
function pintar() {
  if (!D) return;
  var r = rango(), h = '';
  (D.avisos || []).forEach(function (a) { h += '<div class="aviso">' + esc(a) + '</div>'; });
  h += cajaGoogle();
  var corta = function (f) { return deISO(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', ''); };
  var titulo = vista === 'semana' ? 'Semana del ' + corta(r.desde) + ' al ' + corta(r.hasta)
    : mayus(deISO(ancla).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
  h += '<div class="barra"><button class="btn" onclick="mover(-1)">&lsaquo;</button><button class="btn" onclick="ancla=hoyISO();cargar()">Hoy</button><button class="btn" onclick="mover(1)">&rsaquo;</button>' +
    '<div class="titulo">' + esc(titulo) + '</div>' +
    '<div class="seg"><button class="' + (vista === 'mes' ? 'on' : '') + '" onclick="cambiarVista(\'mes\')">Mes</button><button class="' + (vista === 'semana' ? 'on' : '') + '" onclick="cambiarVista(\'semana\')">Semana</button></div></div>';
  h += filtros();
  var lista = visibles();
  h += vista === 'mes' ? pintarMes(r, lista) : pintarSemana(r, lista);
  document.getElementById('cuerpo').innerHTML = h;
}
function cambiarVista(v) { if (v === vista) return; vista = v; cargar(); }
function filtros() {
  var h = '<div class="filtros">';
  var todos = D.tipos.every(function (t) { return activos.indexOf(t) !== -1; });
  h += '<button class="chip' + (todos ? ' on' : '') + '" onclick="filtroTodos()">Todo</button>';
  D.tipos.forEach(function (t) {
    h += '<button class="chip' + (activos.indexOf(t) !== -1 ? ' on' : '') + '" onclick="filtroTipo(\'' + t + '\')"><span class="pt" style="background:' + TIPOS[t].color + '"></span>' + TIPOS[t].nombre + '</button>';
  });
  var personas = {};
  (D.eventos || []).forEach(function (e) { if (e.persona) personas[e.persona] = 1; });
  var ps = Object.keys(personas).sort(function (a, b) { return nombreCorto(a).localeCompare(nombreCorto(b), 'es'); });
  if (ps.length > 1 || persona) h += '<select onchange="persona=this.value;pintar()"><option value="">Todas las personas</option>' + ps.map(function (p) { return '<option value="' + esc(p) + '"' + (p === persona ? ' selected' : '') + '>' + esc(nombreCorto(p)) + '</option>'; }).join('') + '</select>';
  return h + '</div>';
}
function filtroTodos() { activos = D.tipos.every(function (t) { return activos.indexOf(t) !== -1; }) ? [] : D.tipos.slice(); guardarFiltros(); pintar(); }
function filtroTipo(t) {
  var i = activos.indexOf(t);
  if (i === -1) activos.push(t); else activos.splice(i, 1);
  guardarFiltros(); pintar();
}

function chipEvento(e) {
  var claro = e.tipo === 'turno';
  return '<div class="ev' + (claro ? ' claro' : '') + '" style="' + (claro ? 'border-color:' : 'background:') + TIPOS[e.tipo].color + '" title="' + esc(etiquetaEvento(e)) + '">' + esc(etiquetaEvento(e)) + '</div>';
}
function pintarMes(r, lista) {
  var dias = porDia(lista, r.desde, r.hasta), mesActual = deISO(ancla).getMonth(), hoy = hoyISO();
  var h = '<div class="mes">' + DIAS_CORTOS.map(function (d) { return '<div class="cab-dia">' + d + '</div>'; }).join('');
  for (var f = r.desde; f <= r.hasta; f = sumar(f, 1)) {
    var evs = dias[f] || [];
    // En el mes, los turnos de todos se resumen en una línea (si no se filtra por persona)
    var turnos = evs.filter(function (e) { return e.tipo === 'turno'; }), otros = evs.filter(function (e) { return e.tipo !== 'turno'; });
    var chips = otros.map(chipEvento);
    if (turnos.length) chips.push(persona || turnos.length === 1 ? chipEvento(turnos[0]) : '<div class="ev claro" style="border-color:var(--turno)">Turnos · ' + turnos.filter(function (t) { return !t.libre; }).length + ' trabajan</div>');
    var max = 4;
    h += '<div class="celda' + (deISO(f).getMonth() !== mesActual ? ' fuera' : '') + (f === hoy ? ' hoy' : '') + '" onclick="verDia(\'' + f + '\')"><span class="num">' + deISO(f).getDate() + '</span>' +
      chips.slice(0, max).join('') + (chips.length > max ? '<span class="mas">+' + (chips.length - max) + ' más</span>' : '') + '</div>';
  }
  return h + '</div>';
}
function pintarSemana(r, lista) {
  var dias = porDia(lista, r.desde, r.hasta), hoy = hoyISO(), h = '';
  for (var f = r.desde; f <= r.hasta; f = sumar(f, 1)) h += bloqueDia(f, dias[f] || [], f === hoy);
  return h;
}
function bloqueDia(f, evs, esHoy) {
  return '<div class="dia-ag"><h3 class="' + (esHoy ? 'hoy' : '') + '">' + esc(textoDia(f)) + (D.puede_turnos && D.tipos.indexOf('turno') !== -1 ? '<button class="btn" onclick="formCambioTurno(null,\'' + f + '\')">Cambiar turno</button>' : '') + '</h3>' +
    (evs.length ? evs.map(function (e) { return itemEvento(e, f); }).join('') : '<div class="vacio-dia">Nada este día</div>') + '</div>';
}
function itemEvento(e, f) {
  var hora = e.todo_el_dia ? (e.tipo === 'turno' && e.hora ? '' : 'Todo el día') : horaDe(e.inicio) + (e.fin ? '–' + horaDe(e.fin) : '');
  if (e.tipo === 'turno') hora = e.libre ? 'Libre' : 'Turno';
  var r = diasDe(e), varios = r.ini !== r.fin;
  var sub = [];
  if ((e.tipo === 'reunion' || e.tipo === 'visita') && e.persona && USUARIO && e.usuario !== String(USUARIO.usuario).toLowerCase()) sub.push(esc(nombreCorto(e.persona)));
  if (varios) sub.push('Del ' + deISO(r.ini).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) + ' al ' + deISO(r.fin).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }));
  if (e.lugar) sub.push(esc(e.lugar));
  if (e.detalle) sub.push(esc(e.detalle));
  if (e.enlace) sub.push('<a href="' + esc(e.enlace) + '" target="_blank" rel="noopener">Abrir en Google</a>');
  var titulo = e.tipo === 'vacaciones' || e.tipo === 'descanso' || e.tipo === 'permiso' || e.tipo === 'turno' ? esc(nombreCorto(e.persona)) + ' <span class="etq">' + esc(e.titulo) + (e.cambio ? ' · cambio' : '') + '</span>' : esc(e.titulo) + ' <span class="etq">' + TIPOS[e.tipo].corto + '</span>';
  var acc = e.tipo === 'turno' && D.puede_turnos ? '<div class="acc"><button class="btn" style="padding:5px 9px;font-size:12px;" onclick=\'formCambioTurno(' + esc(JSON.stringify(e)) + ', "' + f + '")\'>Cambiar</button></div>' : '';
  return '<div class="item"><span class="barra-c" style="background:' + TIPOS[e.tipo].color + '"></span><div class="hora">' + esc(hora) + '</div><div class="x"><div class="tit">' + titulo + '</div>' + (sub.length ? '<div class="sub">' + sub.join(' · ') + '</div>' : '') + '</div>' + acc + '</div>';
}
function verDia(f) {
  var evs = porDia(visibles(), f, f)[f] || [];
  ventana(bloqueDia(f, evs, f === hoyISO()) + '<div class="pie"><button class="btn" onclick="cerrarVentana()">Cerrar</button></div>');
}

// ── Google ──
function cajaGoogle() {
  var g = D.google || {};
  if (!g.disponible) return '';
  if (!g.conectado) return '<div class="google"><div class="txt"><b>Conecta tu Google Calendar</b> para ver aquí tus reuniones y visitas. Se siguen creando en Google; ORUM solo las lee.</div><button class="btn osc" onclick="conectarGoogle()">Conectar con Google</button></div>';
  var usados = (g.calendarios || []).filter(function (c) { return c.tipo !== 'no'; }).length;
  return '<div class="google"><div class="txt">Google Calendar: <b>' + esc(g.email || 'conectado') + '</b> · ' + usados + ' calendario' + (usados === 1 ? '' : 's') + ' a la vista' + (g.error ? ' · <span style="color:#A32D2D">' + esc(g.error) + '</span>' : '') + '</div>' +
    (g.error ? '<button class="btn osc" onclick="conectarGoogle()">Volver a conectar</button>' : '') + '<button class="btn" onclick="formCalendarios()">Elegir calendarios</button></div>';
}
function conectarGoogle() {
  // Google no deja abrir su pantalla dentro de un marco: se va a la ventana entera
  var url = '/api/calendario/google/conectar' + (EMBEBIDO ? '?desde=panel' : '');
  (EMBEBIDO && window.top ? window.top : window).location.href = url;
}
function formCalendarios() {
  var g = D.google;
  ventana('<h2>Tus calendarios de Google</h2><div class="sub">Elige cuáles salen en ORUM y si son reuniones o visitas comerciales. Un evento cuyo título empiece por «Visita» cuenta siempre como visita.</div>' +
    (g.calendarios || []).map(function (c, i) {
      return '<div class="cal-g"><span class="n">' + esc(c.nombre) + (c.principal ? ' <span class="etq">Principal</span>' : '') + '</span><select data-cal="' + i + '">' +
        [['reunion', 'Reuniones'], ['visita', 'Visitas'], ['no', 'No mostrar']].map(function (o) { return '<option value="' + o[0] + '"' + (c.tipo === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
    }).join('') +
    '<div class="error" id="v-err"></div><div class="pie"><button class="btn peli" onclick="desconectarGoogle()">Desconectar Google</button><button class="btn" onclick="cerrarVentana()">Cancelar</button><button class="btn pri" id="v-ok" onclick="guardarCalendarios()">Guardar</button></div>');
}
function guardarCalendarios() {
  var lista = [].map.call(document.querySelectorAll('[data-cal]'), function (s) { return { id: D.google.calendarios[+s.getAttribute('data-cal')].id, tipo: s.value }; });
  document.getElementById('v-ok').disabled = true;
  pedir('/api/calendario/google/calendarios', 'POST', { calendarios: lista }).then(function () { cerrarVentana(); toast('Guardado'); cargar(); })
    .catch(function (e) { document.getElementById('v-ok').disabled = false; document.getElementById('v-err').textContent = e.message; });
}
function desconectarGoogle() {
  if (!confirm('¿Desconectar tu Google Calendar? Tus reuniones y visitas dejarán de salir en ORUM.')) return;
  pedir('/api/calendario/google/desconectar', 'POST', {}).then(function () { cerrarVentana(); toast('Google desconectado'); cargar(); })
    .catch(function (e) { document.getElementById('v-err').textContent = e.message; });
}

// ── Turnos ──
function cargarTurnos() {
  document.getElementById('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  return pedir('/api/calendario/turnos').then(function (d) { T = d; pintarTurnos(); })
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="cargando">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function semanaDe(clave) { return T.semana.filter(function (s) { return s.clave === clave; }); }
function textoTurno(s) { return s.libre ? 'Libre' : s.entrada + '–' + s.salida + (s.entrada2 ? ' y ' + s.entrada2 + '–' + s.salida2 : ''); }
function pintarTurnos() {
  var h = '<div class="nota">El horario habitual de cada trabajador. Para un día distinto (cambio de turno, refuerzo, libre), usa «Cambiar turno» en el Calendario. ' +
    (T.puede_editar ? 'Pulsa en una persona para cambiar su horario.' : 'Los cambian Leo, Jesús Aguilera, Rafa Pérez y Sergio.') + '</div>';
  h += '<div class="envoltura-tabla"><table class="tabla-turnos"><thead><tr><th>Trabajador</th>' + DIAS_CORTOS.map(function (d) { return '<th>' + d + '</th>'; }).join('') + '</tr></thead><tbody>';
  T.empleados.forEach(function (e) {
    var s = semanaDe(e.clave);
    h += '<tr' + (T.puede_editar ? ' class="click" onclick="formSemana(\'' + esc(e.clave).replace(/'/g, '&#39;') + '\')"' : '') + '><td><b>' + esc(nombreCorto(e.nombre)) + '</b><div class="area">' + esc(e.area) + '</div></td>' +
      [1, 2, 3, 4, 5, 6, 7].map(function (d) { var x = s.filter(function (t) { return t.dia === d; })[0]; return '<td style="white-space:nowrap;' + (x && x.libre ? 'color:#9a988f;' : '') + '">' + (x ? esc(textoTurno(x)) : '<span style="color:#d0cec6">—</span>') + '</td>'; }).join('') + '</tr>';
  });
  h += '</tbody></table></div>';
  if (!T.empleados.length) h = '<div class="cargando">No hay nadie en la plantilla de la Bolsa de horas.</div>';
  document.getElementById('cuerpo').innerHTML = h;
}
function formSemana(clave) {
  var e = T.empleados.filter(function (x) { return x.clave === clave; })[0], s = semanaDe(clave);
  var filas = [1, 2, 3, 4, 5, 6, 7].map(function (d) {
    var x = s.filter(function (t) { return t.dia === d; })[0] || {};
    return '<div class="fila-dia" data-dia="' + d + '"><b>' + DIAS_CORTOS[d - 1] + '</b><input type="time" data-c="entrada" value="' + (x.entrada || '') + '"><input type="time" data-c="salida" value="' + (x.salida || '') + '">' +
      '<label class="lib"><input type="checkbox" data-c="libre"' + (x.libre ? ' checked' : '') + '> Libre</label>' +
      '<span></span><div class="parte2"><input type="time" data-c="entrada2" value="' + (x.entrada2 || '') + '" title="Partido: entrada de la tarde"><input type="time" data-c="salida2" value="' + (x.salida2 || '') + '" title="Partido: salida de la tarde"></div></div>';
  }).join('');
  ventana('<h2>' + esc(nombreCorto(e.nombre)) + '</h2><div class="sub">Horario de cada semana: entrada y salida. La segunda línea es solo para jornada partida. Deja vacío el día que no tenga horario fijo.</div>' + filas +
    '<div class="pie" style="justify-content:flex-start;margin-top:4px;"><button class="btn" onclick="copiarLunes()">Copiar el lunes de martes a viernes</button></div>' +
    '<div class="error" id="v-err"></div><div class="pie"><button class="btn" onclick="cerrarVentana()">Cancelar</button><button class="btn pri" id="v-ok" onclick=\'guardarSemana(' + esc(JSON.stringify(clave)) + ')\'>Guardar</button></div>');
}
function copiarLunes() {
  var lun = document.querySelector('[data-dia="1"]');
  [2, 3, 4, 5].forEach(function (d) {
    var f = document.querySelector('[data-dia="' + d + '"]');
    ['entrada', 'salida', 'entrada2', 'salida2'].forEach(function (c) { f.querySelector('[data-c="' + c + '"]').value = lun.querySelector('[data-c="' + c + '"]').value; });
    f.querySelector('[data-c="libre"]').checked = lun.querySelector('[data-c="libre"]').checked;
  });
}
function guardarSemana(clave) {
  var dias = [].map.call(document.querySelectorAll('.fila-dia'), function (f) {
    var v = function (c) { return f.querySelector('[data-c="' + c + '"]').value; };
    return { dia: +f.getAttribute('data-dia'), entrada: v('entrada'), salida: v('salida'), entrada2: v('entrada2'), salida2: v('salida2'), libre: f.querySelector('[data-c="libre"]').checked };
  });
  document.getElementById('v-ok').disabled = true;
  pedir('/api/calendario/turnos/semana', 'PUT', { clave: clave, dias: dias }).then(function () { cerrarVentana(); toast('Horario guardado'); D = null; cargarTurnos(); })
    .catch(function (e) { document.getElementById('v-ok').disabled = false; document.getElementById('v-err').textContent = e.message; });
}
// Cambio de turno para un día (o varios seguidos). ev = el turno pinchado, o null para elegir persona.
function formCambioTurno(ev, fecha) {
  var abrir = function () {
    var opciones = T.empleados.map(function (e) { return '<option value="' + esc(e.clave) + '"' + (ev && ev.clave === e.clave ? ' selected' : '') + '>' + esc(nombreCorto(e.nombre)) + '</option>'; }).join('');
    var partes = ev && !ev.libre ? String(ev.titulo).split(' y ').map(function (p) { return p.split('–'); }) : [];
    ventana('<h2>Cambiar turno</h2><div class="sub">Solo para ese día (o esos días); el resto de semanas sigue su horario habitual.</div>' +
      '<div class="campo"><label>Trabajador</label><select id="c-clave">' + (ev ? '' : '<option value="">Elige…</option>') + opciones + '</select></div>' +
      '<div class="dos"><div class="campo"><label>Día</label><input type="date" id="c-fecha" value="' + fecha + '"></div><div class="campo"><label>Hasta (opcional)</label><input type="date" id="c-hasta"></div></div>' +
      '<div class="campo"><label style="display:flex;gap:6px;align-items:center;font-size:14px;color:#1a1a18;"><input type="checkbox" id="c-libre"' + (ev && ev.libre ? ' checked' : '') + ' onchange="document.getElementById(\'c-horas\').style.display=this.checked?\'none\':\'\'"> Libre ese día</label></div>' +
      '<div id="c-horas"' + (ev && ev.libre ? ' style="display:none"' : '') + '><div class="dos"><div class="campo"><label>Entrada</label><input type="time" id="c-e" value="' + ((partes[0] || [])[0] || '') + '"></div><div class="campo"><label>Salida</label><input type="time" id="c-s" value="' + ((partes[0] || [])[1] || '') + '"></div></div>' +
      '<div class="dos"><div class="campo"><label>Entrada tarde (partido)</label><input type="time" id="c-e2" value="' + ((partes[1] || [])[0] || '') + '"></div><div class="campo"><label>Salida tarde</label><input type="time" id="c-s2" value="' + ((partes[1] || [])[1] || '') + '"></div></div></div>' +
      '<div class="campo"><label>Nota (opcional)</label><input type="text" id="c-nota" value="' + esc(ev && ev.detalle || '') + '"></div>' +
      '<div class="nota">Las vacaciones y los días de descanso no se apuntan aquí, sino en la Bolsa de horas o al aprobar una solicitud.</div>' +
      '<div class="error" id="v-err"></div><div class="pie">' + (ev && ev.cambio ? '<button class="btn peli" onclick=\'quitarCambio(' + esc(JSON.stringify(ev.clave)) + ',"' + fecha + '")\'>Volver a su horario</button>' : '') +
      '<button class="btn" onclick="cerrarVentana()">Cancelar</button><button class="btn pri" id="v-ok" onclick="guardarCambio()">Guardar</button></div>');
  };
  if (T) abrir(); else pedir('/api/calendario/turnos').then(function (d) { T = d; abrir(); }).catch(function (e) { toast(e.message); });
}
function guardarCambio() {
  var v = function (id) { return document.getElementById(id).value.trim(); };
  if (!v('c-clave')) { document.getElementById('v-err').textContent = 'Elige al trabajador'; return; }
  document.getElementById('v-ok').disabled = true;
  pedir('/api/calendario/turnos/dia', 'PUT', { clave: v('c-clave'), fecha: v('c-fecha'), hasta: v('c-hasta') || v('c-fecha'), libre: document.getElementById('c-libre').checked, entrada: v('c-e'), salida: v('c-s'), entrada2: v('c-e2'), salida2: v('c-s2'), nota: v('c-nota') })
    .then(function () { cerrarVentana(); toast('Turno cambiado'); cargar(); })
    .catch(function (e) { document.getElementById('v-ok').disabled = false; document.getElementById('v-err').textContent = e.message; });
}
function quitarCambio(clave, fecha) {
  pedir('/api/calendario/turnos/dia?clave=' + encodeURIComponent(clave) + '&fecha=' + fecha, 'DELETE').then(function () { cerrarVentana(); toast('Vuelve a su horario'); cargar(); })
    .catch(function (e) { document.getElementById('v-err').textContent = e.message; });
}

// ── Cuadrante semanal (16 dic 2026): personas × días; se elige un turno y se pinta ──
// Cada celda guardada es un turno de ese día (turnos_dia). lib/calendario.js
var C = null, CQ = { lunes: lunesDe(hoyISO()), pincel: null, area: '', pendientes: {}, temporizador: null, guardando: false };
function claveTurno(t) { return t.libre ? 'libre' : [t.entrada, t.salida, t.entrada2 || '', t.salida2 || ''].join('|'); }
function plantillaDe(t) {
  if (!t || t.libre) return null;
  return (C.plantillas || []).filter(function (x) { return x.nombre && claveTurno(x) === claveTurno(t); })[0] || null;
}
function nombrePlantilla(t) { var p = plantillaDe(t); return p ? p.nombre : null; }
function colorTurno(t) { var p = plantillaDe(t); return p && p.color ? p.color : '#B7892E'; }
function horarioTxt(t) { return t.entrada + '–' + t.salida + (t.entrada2 ? ' / ' + t.entrada2 + '–' + t.salida2 : ''); }
// Horas que cuentan: el turno menos el descanso incluido de la persona (turno partido: el hueco ya es el descanso)
function minutosNetos(t, descanso) { var m = minutosT(t); return m && !t.entrada2 ? Math.max(0, m - (descanso || 0)) : m; }
function minutosT(t) {
  if (!t || t.libre) return 0;
  var m = function (a, b) { if (!a || !b) return 0; var x = a.split(':'), y = b.split(':'); return ((+y[0] * 60 + +y[1]) - (+x[0] * 60 + +x[1]) + 1440) % 1440; };
  return m(t.entrada, t.salida) + m(t.entrada2, t.salida2);
}
function horasTxt(min) { var h = Math.floor(min / 60), m = min % 60; return h + (m ? ':' + String(m).padStart(2, '0') : '') + ' h'; }
function cargarCuadrante() {
  if (!C) document.getElementById('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  return pedir('/api/calendario/cuadrante?semana=' + CQ.lunes).then(function (d) { C = d; CQ.lunes = d.lunes; pintarCuadrante(); })
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="cargando">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function moverCuadrante(n) { guardarPendientes(true).then(function () { CQ.lunes = n === 0 ? lunesDe(hoyISO()) : sumar(CQ.lunes, 7 * n); cargarCuadrante(); }); }
function celdaDe(p, i) { var k = p.clave + '|' + C.dias[i]; return k in CQ.pendientes ? { fecha: C.dias[i], turno: CQ.pendientes[k] && !CQ.pendientes[k].quitar ? Object.assign({ cambio: true }, CQ.pendientes[k]) : null, ausencia: p.dias[i].ausencia, sugerido: p.dias[i].sugerido, pendiente: true } : p.dias[i]; }
function textoCorto(t) { return t.libre ? 'Libre' : t.entrada + '–' + t.salida + (t.entrada2 ? '<br>' + t.entrada2 + '–' + t.salida2 : ''); }
function pintarCuadrante() {
  var hoy = hoyISO(), ed = C.puede_editar;
  var areas = []; C.personas.forEach(function (p) { if (p.area && areas.indexOf(p.area) === -1) areas.push(p.area); });
  var gente = C.personas.filter(function (p) { return !CQ.area || p.area === CQ.area; });
  var fin = C.dias[6], ini = C.dias[0];
  var titulo = 'Semana del ' + deISO(ini).getDate() + (ini.slice(5, 7) !== fin.slice(5, 7) ? ' de ' + deISO(ini).toLocaleDateString('es-ES', { month: 'long' }) : '') + ' al ' + deISO(fin).getDate() + ' de ' + deISO(fin).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  var h = '<div class="barra"><button class="btn" onclick="moverCuadrante(-1)">‹</button><button class="btn" onclick="moverCuadrante(0)">Esta semana</button><button class="btn" onclick="moverCuadrante(1)">›</button><div class="titulo">' + esc(titulo) + '</div>' +
    '<span class="cq-estado" id="cq-estado"></span>' +
    (ed ? '<button class="btn" onclick="copiarSemanaAnterior()">Copiar semana anterior</button><button class="btn pri" onclick="publicarCuadrante()">Publicar y avisar</button>' : '') + '</div>';
  if (ed) {
    var pinceles = C.plantillas.map(function (t, i) {
      var k = 'p' + i, on = CQ.pincel === k;
      return '<button class="cq-pincel' + (on ? ' on' : '') + (t.nombre ? '' : ' sin-nombre') + '" style="--c:' + colorTurno(t) + '" onclick="elegirPincel(\'' + k + '\')"' + (t.nombre ? '' : ' title="Horario sin nombre: pónselo en «Horarios»"') + '><i></i><b>' + esc(t.nombre || 'Sin nombre') + '</b> ' + esc(horarioTxt(t)) + '</button>';
    }).join('') +
      '<button class="cq-pincel' + (CQ.pincel === 'libre' ? ' on' : '') + '" style="--c:#9a988f" onclick="elegirPincel(\'libre\')"><i></i><b>Libre</b></button>' +
      '<button class="cq-pincel' + (CQ.pincel === 'otro' ? ' on' : '') + '" style="--c:#B7892E" onclick="pincelOtro()"><i></i><b>Otro horario…</b>' + (CQ.otro ? ' ' + esc(CQ.otro.entrada + '–' + CQ.otro.salida + (CQ.otro.entrada2 ? ' / ' + CQ.otro.entrada2 + '–' + CQ.otro.salida2 : '')) : '') + '</button>' +
      '<button class="cq-pincel' + (CQ.pincel === 'borrar' ? ' on' : '') + '" style="--c:#A32D2D" onclick="elegirPincel(\'borrar\')"><i></i><b>Quitar cambio</b></button>' +
      '<button class="cq-gestion" onclick="gestionarHorarios()">✎ Horarios</button>';
    h += '<div class="cq-pinceles">' + pinceles + '</div><div class="nota">' + (CQ.pincel ? 'Toca las casillas para poner ese turno (puedes arrastrar). Se guarda solo.' : 'Elige un turno de arriba y toca las casillas. Sin turno elegido, tocar una casilla la abre para editarla.') + ' «Quitar cambio» devuelve el día a su horario habitual.</div>';
  }
  if (areas.length > 1) h += '<div class="filtros"><button class="cq-area' + (!CQ.area ? ' on' : '') + '" onclick="filtrarArea(\'\')">Todos</button>' + areas.map(function (a) { return '<button class="cq-area' + (CQ.area === a ? ' on' : '') + '" onclick=\'filtrarArea(' + esc(JSON.stringify(a)) + ')\'>' + esc(a) + '</button>'; }).join('') + '</div>';
  var trabajan = [0, 0, 0, 0, 0, 0, 0];
  // Rotaciones: lo que propone la rotación y aún no está puesto (días sin cambio a mano)
  var porAplicar = 0;
  gente.forEach(function (p) { C.dias.forEach(function (f, i) { var c = celdaDe(p, i); if (difiereRotacion(c)) porAplicar++; }); });
  if (ed && porAplicar) h += '<div class="cq-rot-aviso"><span>↻ Las rotaciones proponen <b>' + porAplicar + '</b> turno' + (porAplicar === 1 ? '' : 's') + ' distinto' + (porAplicar === 1 ? '' : 's') + ' esta semana (salen en gris debajo).</span><button class="btn pri" onclick="aplicarRotaciones()">Aplicar rotaciones</button></div>';
  h += '<div class="envoltura-tabla cq-env"><table class="cq"><thead><tr><th class="cq-nombre">Trabajador</th>' + C.dias.map(function (f, i) {
    return '<th class="' + (f === hoy ? 'hoy' : '') + '">' + DIAS_CORTOS[i] + ' <span>' + deISO(f).getDate() + '</span></th>';
  }).join('') + '<th class="cq-total" title="Horas de trabajo: el turno menos el descanso incluido de cada uno (Fichajes → Quién ficha)">Horas</th></tr></thead><tbody>';
  gente.forEach(function (p) {
    var total = 0, bruto = 0, dsc = p.descanso_min == null ? 30 : p.descanso_min;
    h += '<tr><td class="cq-nombre"><b>' + esc(nombreCorto(p.nombre)) + '</b><div class="area">' + esc(p.area || '') + (p.rotacion ? ' · <span title="Tiene asignada esta rotación">↻ ' + esc(p.rotacion) + '</span>' : '') + (p.con_usuario ? '' : ' · <span title="No tiene usuario: no ve su horario en el móvil">sin usuario</span>') + '</div></td>';
    C.dias.forEach(function (f, i) {
      var c = celdaDe(p, i), t = c.turno, a = c.ausencia, dentro = '', cls = 'cq-celda' + (f === hoy ? ' hoy' : '') + (ed ? ' ed' : '');
      if (t && !t.libre) { total += minutosNetos(t, dsc); bruto += minutosT(t); trabajan[i]++; }
      if (a) dentro = '<div class="cq-aus ' + esc(a.tipo) + '">' + esc(a.tipo === 'vacaciones' ? 'Vacaciones' : a.tipo === 'permiso' ? 'Permiso' : a.tipo === 'descanso' ? 'Descanso' : a.tipo === 'asuntos' ? 'Asuntos propios' : 'Ausencia') + (a.medio ? ' ½' : '') + '</div>';
      if (t) dentro += '<div class="cq-turno' + (t.libre ? ' libre' : '') + (t.cambio ? '' : ' fijo') + (c.pendiente ? ' pend' : '') + '" style="--c:' + (t.libre ? '#9a988f' : colorTurno(t)) + '" title="' + esc((nombrePlantilla(t) || '') + (t.cambio ? '' : ' (horario habitual)') + (t.nota ? ' · ' + t.nota : '')) + '">' + textoCorto(t) + '</div>';
      else if (!a && !difiereRotacion(c)) dentro += '<div class="cq-vacio">' + (ed ? '+' : '—') + '</div>';
      if (difiereRotacion(c)) dentro += '<div class="cq-sug" title="Lo que propone la rotación ' + esc(c.sugerido.rotacion) + ' (semana ' + c.sugerido.semana + ')">↻ ' + textoCorto(c.sugerido) + '</div>';
      h += '<td class="' + cls + '" data-k="' + esc(p.clave) + '" data-i="' + i + '">' + dentro + '</td>';
    });
    h += '<td class="cq-total"' + (bruto !== total ? ' title="' + esc(horasTxt(bruto) + ' de turno menos ' + dsc + ' min de descanso cada día') + '"' : '') + '>' + (total ? horasTxt(total) : '—') + (bruto ? '<div class="cq-dsc">' + (dsc ? dsc + ' min desc.' : 'sin descanso') + '</div>' : '') + '</td></tr>';
  });
  h += '</tbody><tfoot><tr><td class="cq-nombre">Trabajan</td>' + trabajan.map(function (n) { return '<td>' + (n || '—') + '</td>'; }).join('') + '<td></td></tr></tfoot></table></div>';
  if (!gente.length) h += '<div class="cargando">No hay nadie en la plantilla de la Bolsa de horas.</div>';
  h += '<div class="nota" style="margin-top:10px">Los turnos con borde discontinuo son su horario habitual (pestaña «Horario habitual»). Cada uno ve su horario en Mi perfil del móvil y en la tablet de fichaje al fichar.</div>';
  document.getElementById('cuerpo').innerHTML = h;
  estadoGuardado();
  if (ed) activarPintado();
}
function difiereRotacion(c) {
  var s = c && c.sugerido; if (!s || c.pendiente) return false;
  var t = c.turno;
  if (t && t.cambio) return false; // lo puesto a mano manda
  return !t || claveTurno(t) !== claveTurno(s);
}
function aplicarRotaciones() {
  guardarPendientes(true).then(function () {
    return pedir('/api/calendario/cuadrante/rotaciones', 'POST', { semana: CQ.lunes });
  }).then(function (r) { toast(r.guardados ? 'Rotaciones aplicadas: ' + r.guardados + ' días' : 'No había nada que aplicar'); D = null; cargarCuadrante(); })
    .catch(function (e) { toast(e.message); });
}
function elegirPincel(k) { CQ.pincel = CQ.pincel === k ? null : k; pintarCuadrante(); }
function filtrarArea(a) { CQ.area = a; pintarCuadrante(); }
function pincelOtro() {
  var o = CQ.otro || {};
  ventana('<h2>Otro horario</h2><div class="sub">Para pintar un horario que no está en la lista. Si le pones nombre, se guarda en la lista para todos.</div>' +
    '<div class="campo"><label>Nombre (opcional)</label><input id="o-n" maxlength="40" placeholder="Ej.: Almacén, Montaje, Lavandería…"></div>' +
    '<div class="dos"><div class="campo"><label>Entrada</label><input type="time" id="o-e" value="' + (o.entrada || '') + '"></div><div class="campo"><label>Salida</label><input type="time" id="o-s" value="' + (o.salida || '') + '"></div></div>' +
    '<div class="dos"><div class="campo"><label>Entrada tarde (partido)</label><input type="time" id="o-e2" value="' + (o.entrada2 || '') + '"></div><div class="campo"><label>Salida tarde</label><input type="time" id="o-s2" value="' + (o.salida2 || '') + '"></div></div>' +
    '<div class="error" id="v-err"></div><div class="pie"><button class="btn" onclick="cerrarVentana()">Cancelar</button><button class="btn pri" onclick="usarOtro()">Usar este horario</button></div>');
}
function usarOtro() {
  var v = function (id) { return document.getElementById(id).value; };
  if (!v('o-e') || !v('o-s')) { document.getElementById('v-err').textContent = 'Pon entrada y salida'; return; }
  if (!!v('o-e2') !== !!v('o-s2')) { document.getElementById('v-err').textContent = 'En partido, pon entrada y salida de la tarde'; return; }
  var t = { entrada: v('o-e'), salida: v('o-s'), entrada2: v('o-e2') || null, salida2: v('o-s2') || null, libre: false };
  var nombre = v('o-n').trim();
  if (nombre) {
    pedir('/api/calendario/plantillas', 'POST', Object.assign({ nombre: nombre }, t)).then(function () {
      cerrarVentana(); toast('Horario «' + nombre + '» guardado');
      return recargarPlantillas(t);
    }).catch(function (e) { document.getElementById('v-err').textContent = e.message; });
    return;
  }
  CQ.otro = t; CQ.pincel = 'otro'; cerrarVentana(); pintarCuadrante();
}
// Vuelve a leer la lista de horarios sin perder lo pintado; si se pasa un horario, queda elegido como pincel
function recargarPlantillas(elegir) {
  return pedir('/api/calendario/cuadrante?semana=' + CQ.lunes).then(function (d) {
    C.plantillas = d.plantillas; C.colores = d.colores;
    if (elegir) { var i = -1; C.plantillas.forEach(function (x, j) { if (i < 0 && x.nombre && claveTurno(x) === claveTurno(elegir)) i = j; }); CQ.pincel = i >= 0 ? 'p' + i : null; }
    else if (CQ.pincel && CQ.pincel.charAt(0) === 'p') CQ.pincel = null;
    pintarCuadrante();
  });
}
function gestionarHorarios() {
  var filas = C.plantillas.map(function (t, i) {
    return '<div class="cq-hfila"><i style="background:' + colorTurno(t) + '"></i><div class="cq-hnom"><b>' + esc(t.nombre || 'Sin nombre') + '</b><span>' + esc(horarioTxt(t)) + (t.entrada2 ? ' · partido' : '') + '</span></div>' +
      '<button class="btn" onclick="editarHorario(' + i + ')">' + (t.id ? 'Cambiar' : 'Ponerle nombre') + '</button>' +
      (t.id ? '<button class="btn" onclick="quitarHorario(' + i + ')">Quitar</button>' : '') + '</div>';
  }).join('');
  ventana('<h2>Horarios</h2><div class="sub">Los horarios con nombre salen arriba para pintar el cuadrante. Quitar uno no borra los turnos ya puestos.</div>' +
    '<div class="cq-hlista">' + (filas || '<div class="nota">Todavía no hay horarios.</div>') + '</div>' +
    '<div class="error" id="v-err"></div><div class="pie"><button class="btn" onclick="cerrarVentana()">Cerrar</button><button class="btn pri" onclick="editarHorario(-1)">+ Nuevo horario</button></div>');
}
function editarHorario(i) {
  var t = i >= 0 ? C.plantillas[i] : {}, colores = C.colores || [];
  var color = t.color || colores[(C.plantillas.filter(function (x) { return x.id; }).length) % (colores.length || 1)] || '#B7892E';
  CQ.colorNuevo = color;
  ventana('<h2>' + (t.id ? 'Cambiar horario' : i >= 0 ? 'Ponerle nombre' : 'Nuevo horario') + '</h2>' +
    '<div class="campo"><label>Nombre</label><input id="h-n" maxlength="40" value="' + esc(t.nombre || '') + '" placeholder="Ej.: Almacén, Montaje, Lavandería…"></div>' +
    '<div class="dos"><div class="campo"><label>Entrada</label><input type="time" id="h-e" value="' + (t.entrada || '') + '"></div><div class="campo"><label>Salida</label><input type="time" id="h-s" value="' + (t.salida || '') + '"></div></div>' +
    '<div class="dos"><div class="campo"><label>Entrada tarde (partido)</label><input type="time" id="h-e2" value="' + (t.entrada2 || '') + '"></div><div class="campo"><label>Salida tarde</label><input type="time" id="h-s2" value="' + (t.salida2 || '') + '"></div></div>' +
    '<div class="campo"><label>Color</label><div class="cq-colores">' + colores.map(function (c) { return '<button type="button" class="cq-color' + (c === color ? ' on' : '') + '" style="background:' + c + '" onclick="elegirColor(this,\'' + c + '\')"></button>'; }).join('') + '</div></div>' +
    (t.id ? '<div class="nota">Si cambias las horas, los turnos ya puestos se quedan como estaban.</div>' : '') +
    '<div class="error" id="v-err"></div><div class="pie"><button class="btn" onclick="gestionarHorarios()">Volver</button><button class="btn pri" onclick="guardarHorario(' + i + ')">Guardar</button></div>');
  setTimeout(function () { var n = document.getElementById('h-n'); if (n) n.focus(); }, 50);
}
function elegirColor(b, c) { CQ.colorNuevo = c; [].forEach.call(document.querySelectorAll('.cq-color'), function (x) { x.classList.toggle('on', x === b); }); }
function guardarHorario(i) {
  var v = function (id) { return document.getElementById(id).value; }, err = document.getElementById('v-err');
  var t = i >= 0 ? C.plantillas[i] : {};
  if (!v('h-n').trim()) { err.textContent = 'Ponle un nombre'; return; }
  if (!v('h-e') || !v('h-s')) { err.textContent = 'Pon entrada y salida'; return; }
  if (!!v('h-e2') !== !!v('h-s2')) { err.textContent = 'En partido, pon entrada y salida de la tarde'; return; }
  pedir('/api/calendario/plantillas', 'POST', { id: t.id || null, nombre: v('h-n').trim(), entrada: v('h-e'), salida: v('h-s'), entrada2: v('h-e2') || null, salida2: v('h-s2') || null, color: CQ.colorNuevo })
    .then(function () { toast('Horario guardado'); return recargarPlantillas(); }).then(gestionarHorarios)
    .catch(function (e) { err.textContent = e.message; });
}
function quitarHorario(i) {
  var t = C.plantillas[i]; if (!t || !t.id) return;
  if (CQ.quitarPend !== t.id) { CQ.quitarPend = t.id; document.getElementById('v-err').textContent = 'Pulsa otra vez «Quitar» para quitar «' + t.nombre + '» de la lista.'; return; }
  CQ.quitarPend = null;
  pedir('/api/calendario/plantillas/' + t.id, 'DELETE').then(function () { toast('Horario quitado'); return recargarPlantillas(); }).then(gestionarHorarios)
    .catch(function (e) { document.getElementById('v-err').textContent = e.message; });
}
function valorPincel() {
  if (CQ.pincel === 'libre') return { libre: true };
  if (CQ.pincel === 'borrar') return { quitar: true };
  if (CQ.pincel === 'otro') return CQ.otro;
  var t = C.plantillas[+String(CQ.pincel).slice(1)];
  return t ? { entrada: t.entrada, salida: t.salida, entrada2: t.entrada2 || null, salida2: t.salida2 || null, libre: false } : null;
}
function activarPintado() {
  var tabla = document.querySelector('.cq');
  var aplicar = function (td) {
    if (!td || !td.classList.contains('cq-celda')) return;
    var clave = td.getAttribute('data-k'), i = +td.getAttribute('data-i');
    if (!CQ.pincel) { editarCelda(clave, i); return; }
    var v = valorPincel(); if (!v) return;
    CQ.pendientes[clave + '|' + C.dias[i]] = v;
    pintarCuadrante(); programarGuardado();
  };
  // Al pintar se vuelve a dibujar la tabla: el arrastre se guarda en CQ para que siga
  tabla.addEventListener('pointerdown', function (e) {
    var td = e.target.closest('td.cq-celda'); if (!td) return;
    CQ.arrastrando = !!CQ.pincel;
    if (CQ.arrastrando && td.releasePointerCapture) try { td.releasePointerCapture(e.pointerId); } catch (x) {}
    aplicar(td);
  });
  tabla.addEventListener('pointerover', function (e) {
    if (!CQ.arrastrando || !(e.buttons & 1)) return;
    var td = e.target.closest('td.cq-celda'); if (!td) return;
    var k = td.getAttribute('data-k') + '|' + C.dias[+td.getAttribute('data-i')];
    if (JSON.stringify(CQ.pendientes[k]) === JSON.stringify(valorPincel())) return;
    aplicar(td);
  });
}
function editarCelda(clave, i) {
  var p = C.personas.filter(function (x) { return x.clave === clave; })[0], c = celdaDe(p, i), t = c.turno || {};
  ventana('<h2>' + esc(nombreCorto(p.nombre)) + '</h2><div class="sub">' + esc(textoDia(C.dias[i])) + (t.entrada || t.libre ? (t.cambio ? ' · cambio de ese día' : ' · su horario habitual') : '') + '</div>' +
    '<div class="campo"><label style="display:flex;gap:6px;align-items:center;font-size:14px;color:#1a1a18;"><input type="checkbox" id="e-libre"' + (t.libre ? ' checked' : '') + '> Libre ese día</label></div>' +
    '<div class="dos"><div class="campo"><label>Entrada</label><input type="time" id="e-e" value="' + (t.entrada || '') + '"></div><div class="campo"><label>Salida</label><input type="time" id="e-s" value="' + (t.salida || '') + '"></div></div>' +
    '<div class="dos"><div class="campo"><label>Entrada tarde (partido)</label><input type="time" id="e-e2" value="' + (t.entrada2 || '') + '"></div><div class="campo"><label>Salida tarde</label><input type="time" id="e-s2" value="' + (t.salida2 || '') + '"></div></div>' +
    '<div class="campo"><label>Nota (opcional)</label><input type="text" id="e-nota" value="' + esc(t.nota || '') + '"></div>' +
    '<div class="error" id="v-err"></div><div class="pie">' + (t.cambio ? '<button class="btn peli" onclick=\'celdaManual(' + esc(JSON.stringify(clave)) + ',' + i + ',true)\'>Volver a su horario</button>' : '') +
    '<button class="btn" onclick="cerrarVentana()">Cancelar</button><button class="btn pri" onclick=\'celdaManual(' + esc(JSON.stringify(clave)) + ',' + i + ')\'>Guardar</button></div>');
}
function celdaManual(clave, i, quitar) {
  var v = function (id) { return document.getElementById(id).value.trim(); }, libre = document.getElementById('e-libre').checked;
  var val = quitar ? { quitar: true } : libre ? { libre: true, nota: v('e-nota') } : { entrada: v('e-e'), salida: v('e-s'), entrada2: v('e-e2') || null, salida2: v('e-s2') || null, libre: false, nota: v('e-nota') };
  if (!quitar && !libre && (!val.entrada || !val.salida)) { document.getElementById('v-err').textContent = 'Pon entrada y salida, o marca «Libre»'; return; }
  CQ.pendientes[clave + '|' + C.dias[i]] = val;
  cerrarVentana(); pintarCuadrante(); guardarPendientes();
}
function programarGuardado() { clearTimeout(CQ.temporizador); estadoGuardado(); CQ.temporizador = setTimeout(guardarPendientes, 900); }
function estadoGuardado() {
  var el = document.getElementById('cq-estado'); if (!el) return;
  var n = Object.keys(CQ.pendientes).length;
  el.textContent = CQ.guardando ? 'Guardando…' : n ? n + ' sin guardar' : CQ.guardadoEn ? 'Guardado' : '';
}
function guardarPendientes(silencio) {
  clearTimeout(CQ.temporizador);
  var ks = Object.keys(CQ.pendientes);
  if (!ks.length || CQ.guardando) return Promise.resolve();
  // La clave de la persona lleva «|» dentro: la fecha es lo que va tras el último
  var envio = ks.map(function (k) { var i = k.lastIndexOf('|'); return Object.assign({ clave: k.slice(0, i), fecha: k.slice(i + 1) }, CQ.pendientes[k]); });
  CQ.guardando = true; estadoGuardado();
  return pedir('/api/calendario/cuadrante', 'PUT', { celdas: envio }).then(function () {
    ks.forEach(function (k) { delete CQ.pendientes[k]; });
    CQ.guardando = false; CQ.guardadoEn = Date.now(); D = null;
    return silencio ? null : cargarCuadrante();
  }).catch(function (e) { CQ.guardando = false; estadoGuardado(); toast(e.message); });
}
function copiarSemanaAnterior() {
  if (!confirm('¿Copiar en esta semana los turnos de la semana anterior? Se sobrescriben los de esta semana.')) return;
  guardarPendientes(true).then(function () {
    return pedir('/api/calendario/cuadrante/copiar', 'POST', { desde: sumar(CQ.lunes, -7), hacia: CQ.lunes });
  }).then(function (r) { toast(r.guardados ? 'Semana copiada' : 'La semana anterior no tenía turnos'); cargarCuadrante(); }).catch(function (e) { toast(e.message); });
}
function publicarCuadrante() {
  guardarPendientes(true).then(function () { return pedir('/api/calendario/cuadrante/publicar', 'POST', { semana: CQ.lunes }); })
    .then(function (r) { toast(r.avisados ? 'Avisados ' + r.avisados + ' trabajadores en el móvil' : 'Guardado. Nadie con usuario tiene turno esta semana'); })
    .catch(function (e) { toast(e.message); });
}
document.addEventListener('pointerup', function () { CQ.arrastrando = false; });
window.addEventListener('beforeunload', function () { if (Object.keys(CQ.pendientes).length) guardarPendientes(true); });

// ── Ventana ──
function ventana(html) {
  document.getElementById('ventana-cont').innerHTML = '<div class="fondo" onclick="if(event.target===this)cerrarVentana()"><div class="ventana">' + html + '</div></div>';
}
function cerrarVentana() { document.getElementById('ventana-cont').innerHTML = ''; }
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarVentana(); });

// Se refresca sola cada 5 minutos si está a la vista y no hay una ventana abierta
setInterval(function () { if (USUARIO && pestana === 'calendario' && !document.hidden && !document.getElementById('ventana-cont').innerHTML) cargar(); }, 300000);
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
