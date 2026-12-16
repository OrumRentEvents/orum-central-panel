// Horarios (16 dic 2026): pantalla única de todo lo del horario, en el panel
// (Personal → Horarios). Pestañas: Hoy · Cuadrante · Fichajes · Ausencias · Personas · Ajustes.
// El Cuadrante y los Fichajes son las pantallas de siempre montadas dentro
// (calendario.js con ?pestana=cuadrante&solo=1 y fichajes.js con ?pestanas=…).
// Lo nuevo (ausencias con justificante, faltas, rotaciones): lib/horarios.js.
ORUMPantallas.definir("horarios", "<div class=\"h-arriba\"><div class=\"h-pest\" id=\"h-pest\"></div><button class=\"h-btn\" onclick=\"recargar()\">Actualizar</button></div>\n<div class=\"h-cuerpo\" id=\"h-cuerpo\"><div class=\"h-cargando\">Cargando…</div></div>\n<div id=\"h-modal\"></div>\n<div id=\"h-toast\" class=\"h-toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
var R = null, PEST = PARAMS_PANTALLA.get('pestana') || 'hoy', PERSONAS = null, SEL = null, TIPOS = null, PLANT = null, ROTS = null, SUB = 'cuadrante';
var DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'], DC = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
var ESTADO = { dentro: 'Trabajando', pausa: 'En pausa', fuera: 'Fuera' };
function el(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function js(s) { return esc(JSON.stringify(s)); }
function toast(m) { var t = el('h-toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('show'); }, 2800); }
function bonito(n) { return String(n || '').toLowerCase().replace(/\s+,/g, ',').replace(/(^|[\s,.-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
function completo(n) { var p = String(n || '').split(','); return bonito(p.length > 1 ? p[1].trim() + ' ' + p[0].trim() : n); }
function corto(n) { var p = String(n || '').split(','); return bonito(p.length > 1 ? p[1].trim() + ' ' + p[0].trim().split(' ')[0] : n); }
function hm(min) { if (min == null) return '—'; return Math.floor(min / 60) + ':' + String(Math.round(min) % 60).padStart(2, '0') + ' h'; }
function fechaCorta(s) { var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); var t = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }); return t.charAt(0).toUpperCase() + t.slice(1); }
function rango(a, b) { return a === b ? fechaCorta(a) : fechaCorta(a) + ' al ' + fechaCorta(b); }
function hoyISO() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }); }
function lunesDe(f) { var p = f.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function txtTurno(t) { return !t ? '' : t.libre ? 'Libre' : t.entrada + '–' + t.salida + (t.entrada2 ? ' y ' + t.entrada2 + '–' + t.salida2 : ''); }
function pedir(url, metodo, cuerpo) {
  var op = { method: metodo || 'GET' };
  if (cuerpo instanceof FormData) op.body = cuerpo;
  else if (cuerpo) { op.headers = { 'Content-Type': 'application/json' }; op.body = JSON.stringify(cuerpo); }
  return fetch(url, op).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
function ventana(html, ancha) { el('h-modal').innerHTML = '<div class="h-velo" onclick="if(event.target===this)cerrar()"><div class="h-ventana' + (ancha ? ' ancha' : '') + '">' + html + '</div></div>'; }
function cerrar() { el('h-modal').innerHTML = ''; }
function fallo(e) { el('h-cuerpo').innerHTML = '<div class="h-cargando">' + esc(e.message) + '</div>'; }

// ── Pestañas ──
function pestanas() {
  var ps = [['hoy', 'Hoy', R.puede.fichajes, R.n.faltas], ['cuadrante', 'Cuadrante', R.puede.cuadrante || R.puede.fichajes], ['fichajes', 'Fichajes', R.puede.fichajes, R.n.correcciones],
    ['ausencias', 'Ausencias', R.puede.ausencias, R.n.solicitudes], ['personas', 'Personas', true], ['ajustes', 'Ajustes', R.puede.ajustes]].filter(function (p) { return p[2]; });
  if (!ps.some(function (p) { return p[0] === PEST; })) PEST = ps[0][0];
  el('h-pest').innerHTML = ps.map(function (p) { return '<button class="' + (p[0] === PEST ? 'on' : '') + '" onclick="ir(\'' + p[0] + '\')">' + p[1] + (p[3] ? '<span class="n">' + p[3] + '</span>' : '') + '</button>'; }).join('');
}
function ir(p) { PEST = p; pestanas(); el('h-cuerpo').innerHTML = '<div class="h-cargando">Cargando…</div>'; ({ hoy: verHoy, cuadrante: verCuadrante, fichajes: verFichajes, ausencias: verAusencias, personas: verPersonas, ajustes: verAjustes })[p](); }
function recargar() { PERSONAS = null; pedir('/api/horarios/resumen').then(function (d) { R = d; ir(PEST); }).catch(fallo); }
function montarDentro(nombre, params) {
  var c = el('h-dentro'); if (!c) return;
  ORUMPantallas.montar(nombre, c, { panel: true, params: params });
}

// ── Hoy ──
function verHoy() {
  Promise.all([pedir('/api/fichajes/hoy'), pedir('/api/horarios/faltas').catch(function () { return { faltas: [] }; })]).then(function (r) {
    var d = r[0], faltas = r[1].faltas, ps = d.personas.filter(function (p) { return !p.exento; });
    var n = { dentro: 0, pausa: 0, sin: 0, aus: 0, fin: 0 };
    ps.forEach(function (p) { if (p.estado === 'dentro') n.dentro++; else if (p.estado === 'pausa') n.pausa++; else if (p.sin_fichar) n.sin++; else if (p.ausente) n.aus++; else if (p.trabajado > 0) n.fin++; });
    var orden = function (p) { return p.sin_fichar ? 0 : p.estado === 'pausa' ? 1 : p.estado === 'dentro' ? 2 : p.ausente ? 4 : p.trabajado > 0 ? 3 : 5; };
    var conTurno = ps.filter(function (p) { return (p.turno && p.turno !== 'Libre') || p.estado !== 'fuera' || p.trabajado > 0 || p.ausente; }).sort(function (a, b) { return orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, 'es'); });
    var resto = ps.length - conTurno.length;
    var kpi = function (t, v, c) { return '<div class="h-kpi"><div><i style="background:' + c + '"></i>' + t + '</div><b>' + v + '</b></div>'; };
    var h = '<div class="h-kpis">' + kpi('Trabajando', n.dentro, '#1D9E75') + kpi('En pausa', n.pausa, '#D9A441') + kpi('Sin fichar', n.sin, '#C0392B') + kpi('Ausentes', n.aus, '#2F6FDB') + kpi('Ya terminaron', n.fin, '#8a877f') + '</div>';
    h += '<div class="h-fila"><section class="h-caja h-ancha"><div class="h-caja-cab"><h2>Ahora</h2><span>' + esc(d.hora) + ' · turno de hoy, fichaje y descanso de cada uno</span></div><div class="h-tabla"><table><thead><tr><th>Persona</th><th>Turno hoy</th><th>Estado</th><th>Trabajado</th><th>Descanso</th></tr></thead><tbody>';
    conTurno.forEach(function (p) {
      var est = p.sin_fichar ? '<span class="h-chip rojo">Sin fichar</span>' : p.ausente ? '<span class="h-chip azul">Ausente</span>' : p.estado === 'dentro' ? '<span class="h-chip verde">Trabajando</span>' : p.estado === 'pausa' ? '<span class="h-chip ambar">En pausa</span>' : p.trabajado > 0 ? '<span class="h-chip gris">Terminó</span>' : '<span class="h-chip gris">Fuera</span>';
      if (!p.usuario) est += ' <span class="h-chip gris" title="Sin usuario: no puede fichar">sin usuario</span>';
      h += '<tr><td><b>' + esc(corto(p.nombre)) + '</b><small>' + esc(p.area || '') + '</small></td><td>' + esc(p.turno || '—') + '</td><td>' + est + '</td><td>' + (p.trabajado ? hm(p.trabajado) : '—') + '</td><td>' + (p.descanso_min ? p.descanso_min + ' min' : 'Sin descanso') + '</td></tr>';
    });
    h += '</tbody></table></div>' + (resto ? '<p class="h-nota" style="padding:8px 14px">' + resto + ' persona' + (resto === 1 ? '' : 's') + ' sin turno hoy.</p>' : '') + '</section>';
    // Avisos
    var av = [];
    ps.filter(function (p) { return p.sin_fichar; }).forEach(function (p) { av.push({ c: 'rojo', t: corto(p.nombre) + ' no ha fichado', s: 'Su turno de hoy: ' + p.turno + (p.usuario ? '' : ' · no tiene usuario para fichar'), b: '' }); });
    ps.filter(function (p) { return p.olvido; }).forEach(function (p) { av.push({ c: 'ambar', t: corto(p.nombre) + ': falta una salida', s: 'En los últimos 7 días', b: '<button class="h-btn" onclick="ir(\'fichajes\')">Corregir</button>' }); });
    if (R.n.correcciones) av.push({ c: 'azul', t: R.n.correcciones + (R.n.correcciones === 1 ? ' corrección' : ' correcciones') + ' pedida' + (R.n.correcciones === 1 ? '' : 's'), s: 'Desde el móvil', b: '<button class="h-btn" onclick="ir(\'fichajes\')">Revisar</button>' });
    h += '<section class="h-caja h-lado"><div class="h-caja-cab"><h2>Avisos</h2></div>' + (av.length ? av.map(function (a) { return '<div class="h-aviso"><i class="' + a.c + '"></i><div><b>' + esc(a.t) + '</b><small>' + esc(a.s) + '</small></div>' + a.b + '</div>'; }).join('') : '<p class="h-nota" style="padding:12px 14px">Nada que revisar ahora.</p>') + '</section></div>';
    h += pintarFaltas(faltas);
    el('h-cuerpo').innerHTML = h;
  }).catch(fallo);
}
function pintarFaltas(faltas) {
  var h = '<section class="h-caja" style="margin-top:14px"><div class="h-caja-cab"><h2>Faltas por justificar</h2><span>Días con turno en los que no fichó y no hay ausencia apuntada</span></div>';
  if (!faltas.length) return h + '<p class="h-nota" style="padding:12px 14px">✓ Ninguna. Todas las faltas están justificadas.</p></section>';
  h += '<div class="h-tabla"><table><thead><tr><th>Día</th><th>Persona</th><th>Turno</th><th></th></tr></thead><tbody>';
  faltas.slice(0, 60).forEach(function (f) {
    h += '<tr><td>' + esc(fechaCorta(f.fecha)) + '</td><td><b>' + esc(corto(f.nombre)) + '</b><small>' + esc(f.area || '') + '</small></td><td>' + esc(f.turno) + '</td><td class="h-der"><button class="h-btn pri" onclick=\'formAusencia(null,' + js({ clave: f.clave, fecha: f.fecha }) + ')\'>Justificar</button> <button class="h-btn" onclick=\'marcarFalta(' + js(f) + ')\'>Es una falta</button></td></tr>';
  });
  h += '</tbody></table></div>' + (faltas.length > 60 ? '<p class="h-nota" style="padding:8px 14px">Y ' + (faltas.length - 60) + ' más.</p>' : '') + '<p class="h-nota" style="padding:8px 14px">Si alguien no debe fichar, quítalo en Personas. Si el día no le tocaba trabajar, cámbialo en el Cuadrante.</p></section>';
  return h;
}
function marcarFalta(f) {
  if (!confirm('¿Apuntar el ' + fechaCorta(f.fecha) + ' como falta sin justificar de ' + corto(f.nombre) + '?')) return;
  pedir('/api/horarios/ausencias', 'POST', { clave: f.clave, tipo: 'falta', fecha_inicio: f.fecha, fecha_fin: f.fecha }).then(function () { toast('Apuntada como falta'); recargar(); }).catch(function (e) { toast(e.message); });
}

// ── Cuadrante y Fichajes: las pantallas de siempre, dentro ──
function verCuadrante() {
  el('h-cuerpo').innerHTML = '<div class="h-sub"><button class="' + (SUB === 'cuadrante' ? 'on' : '') + '" onclick="subCuadrante(\'cuadrante\')">Semana</button><button class="' + (SUB === 'turnos' ? 'on' : '') + '" onclick="subCuadrante(\'turnos\')">Horario habitual</button></div><div id="h-dentro"></div>';
  montarDentro('calendario', { pestana: SUB, solo: '1' });
}
function subCuadrante(s) { SUB = s; verCuadrante(); }
function verFichajes() {
  el('h-cuerpo').innerHTML = '<div id="h-dentro"></div>';
  montarDentro('fichajes', { pestanas: 'registro,correcciones,horas' });
}

// ── Personas (lista y ficha) ──
function cargarPersonas() {
  if (PERSONAS) return Promise.resolve(PERSONAS);
  return Promise.all([pedir('/api/horarios/personas'), pedir('/api/horarios/rotaciones').catch(function () { return { rotaciones: [] }; })])
    .then(function (r) { PERSONAS = r[0].personas; ROTS = r[1].rotaciones; return PERSONAS; });
}
function verPersonas() {
  cargarPersonas().then(function () {
    if (!SEL || !PERSONAS.some(function (p) { return p.clave === SEL; })) SEL = PERSONAS.length ? PERSONAS[0].clave : null;
    pintarPersonas();
  }).catch(fallo);
}
function horarioResumen(p) {
  if (p.rotacion) return '↻ ' + p.rotacion.nombre;
  if (!p.semana.length) return 'Sin horario';
  var dias = p.semana.filter(function (s) { return !s.libre; });
  if (!dias.length) return 'Libre';
  var tx = {}; dias.forEach(function (s) { tx[txtTurno(s)] = (tx[txtTurno(s)] || []).concat(DC[s.dia - 1]); });
  return Object.keys(tx).map(function (k) { return tx[k].join('') + ' ' + k; }).join(' · ');
}
function estadoPersona(p) {
  if (!p.ficha) return '<span class="h-chip gris">No ficha</span>';
  if (!p.usuario) return '<span class="h-chip rojo" title="Sin usuario no puede fichar">Sin usuario</span>';
  if (!p.con_pin) return '<span class="h-chip ambar">Sin PIN</span>';
  if (!p.semana.length && !p.rotacion) return '<span class="h-chip ambar">Sin horario</span>';
  return '<span class="h-chip verde">Listo</span>';
}
var SOLO_SIN = false;
function sinAcceso(p) { return p.ficha && (!p.usuario || !p.con_pin); }
function filtrarPersonas(f) { return PERSONAS.filter(function (p) { return (!f || (p.nombre + ' ' + p.area).toLowerCase().indexOf(f) !== -1) && (!SOLO_SIN || sinAcceso(p)); }); }
function soloSinAcceso() { SOLO_SIN = !SOLO_SIN; pintarPersonas(); }
function pintarPersonas() {
  var filtro = (el('h-buscar') && el('h-buscar').value || '').toLowerCase();
  var lista = filtrarPersonas(filtro), nSin = PERSONAS.filter(sinAcceso).length;
  var p = PERSONAS.filter(function (x) { return x.clave === SEL; })[0];
  var h = '<div class="h-fila"><section class="h-caja h-lista"><div class="h-caja-cab"><input id="h-buscar" placeholder="Buscar persona o área" value="' + esc(filtro) + '" oninput="pintarListaPersonas()">' + (nSin || SOLO_SIN ? '<button class="h-btn' + (SOLO_SIN ? ' pri' : '') + '" style="white-space:nowrap" onclick="soloSinAcceso()">Sin PIN (' + nSin + ')</button>' : '') + '</div><div id="h-lista-p">' + listaPersonas(lista) + '</div></section>';
  h += '<section class="h-caja h-ficha" id="h-ficha">' + (p ? fichaPersona(p) : '<p class="h-nota" style="padding:14px">No hay nadie en la plantilla.</p>') + '</section></div>';
  el('h-cuerpo').innerHTML = h;
}
function listaPersonas(lista) {
  return lista.map(function (x) {
    return '<button class="h-persona' + (x.clave === SEL ? ' on' : '') + '" onclick=\'elegirPersona(' + js(x.clave) + ')\'><span><b>' + esc(corto(x.nombre)) + '</b><small>' + esc(x.area) + ' · ' + esc(horarioResumen(x)) + '</small></span>' + estadoPersona(x) + '</button>';
  }).join('') || '<p class="h-nota" style="padding:12px">Nadie coincide.</p>';
}
function pintarListaPersonas() {
  var f = el('h-buscar').value.toLowerCase();
  el('h-lista-p').innerHTML = listaPersonas(filtrarPersonas(f));
}
function elegirPersona(c) { SEL = c; el('h-ficha').innerHTML = fichaPersona(persona(c)); pintarListaPersonas(); }
function fichaPersona(p) {
  var sergio = R.sergio, ed = R.puede.cuadrante;
  var porDia = {}; p.semana.forEach(function (s) { porDia[s.dia] = s; });
  var h = '<div class="h-ficha-cab"><h2>' + esc(completo(p.nombre)) + '</h2><span class="h-area">' + esc(p.area) + '</span>' + estadoPersona(p) + '</div>';
  h += '<div class="h-tarjetas">';
  // Horario
  h += '<div class="h-tarjeta"><label>Horario habitual</label><div class="h-semana">' + DC.map(function (d, i) { var s = porDia[i + 1]; return '<div><small>' + d + '</small><b>' + (s ? (s.libre ? 'Libre' : esc(s.entrada.replace(':00', '') + '–' + s.salida.replace(':00', '')) + (s.entrada2 ? '<br>' + esc(s.entrada2.replace(':00', '') + '–' + s.salida2.replace(':00', '')) : '')) : '—') + '</b></div>'; }).join('') + '</div>' +
    (ed ? '<button class="h-btn" onclick=\'formSemana(' + js(p.clave) + ')\'>Cambiar horario</button>' : '') + '</div>';
  // Rotación
  h += '<div class="h-tarjeta"><label>Rotación</label>' + (p.rotacion ? '<b>↻ ' + esc(p.rotacion.nombre) + '</b><small>Desde el ' + esc(fechaCorta(p.rotacion.desde)) + ', empezando por la semana ' + (p.rotacion.semana_inicio + 1) + ' de ' + p.rotacion.semanas + '. El cuadrante propone su turno de cada día.</small>' : '<small>No tiene. Si su horario va cambiando por semanas (mañana, tarde…), asígnale una rotación.</small>') +
    (ed ? '<div class="h-botones"><button class="h-btn" onclick=\'formAsignar(' + js(p.clave) + ')\'>' + (p.rotacion ? 'Cambiar' : 'Asignar rotación') + '</button>' + (p.rotacion ? '<button class="h-btn no" onclick=\'quitarRotacion(' + js(p.clave) + ')\'>Quitar</button>' : '') + '</div>' : '') + '</div>';
  // Descanso
  h += '<div class="h-tarjeta"><label>Descanso incluido</label>' + (sergio ? '<select onchange=\'cambiarDescanso(' + js(p.clave) + ', this)\'>' + [0, 15, 20, 30, 45, 60, 90].map(function (m) { return '<option value="' + m + '"' + (m === p.descanso_min ? ' selected' : '') + '>' + (m ? m + ' min' : 'Sin descanso') + '</option>'; }).join('') + '</select>' : '<b>' + (p.descanso_min ? p.descanso_min + ' min' : 'Sin descanso') + '</b>') + '<small>Dentro de su jornada. Se resta de sus horas en el cuadrante y en la tablet.</small></div>';
  // Fichaje
  h += '<div class="h-tarjeta"><label>Fichaje</label>' + (sergio ? '<label class="h-check"><input type="checkbox"' + (p.ficha ? ' checked' : '') + ' onchange=\'cambiarFicha(' + js(p.clave) + ', this)\'> Ficha (tablet o móvil)</label>' : '<b>' + (p.ficha ? 'Ficha' : 'No ficha') + '</b>') +
    '<small>' + (p.usuario ? 'Usuario «' + esc(p.usuario) + '»' + (p.con_pin ? ' con PIN' : ' <b style="color:#A32D2D">sin PIN</b>') + (p.usuario_activo ? '' : ' (desactivado)') + '.' : '<b style="color:#A32D2D">Sin usuario</b>: no puede fichar.') + ' El PIN es el de su usuario de ORUM Central.</small>' +
    (sergio ? '<div class="h-botones">' + (p.usuario ? '<button class="h-btn pri" onclick=\'formAcceso(' + js(p.clave) + ')\'>' + (p.con_pin ? 'Cambiar PIN' : 'Poner PIN') + '</button><button class="h-btn no" onclick=\'desenlazar(' + js(p.clave) + ')\'>Desenlazar</button>' : '<button class="h-btn pri" onclick=\'formAcceso(' + js(p.clave) + ')\'>Dar acceso con PIN</button>') + '</div>' : '') + '</div>';
  h += '</div>';
  if (R.puede.ausencias) h += '<div class="h-botones" style="margin-top:14px"><button class="h-btn pri" onclick=\'formAusencia(null,' + js({ clave: p.clave }) + ')\'>+ Apuntar ausencia</button></div>';
  return h;
}
// Usuario y PIN desde la ficha (Sergio): crear el usuario, enlazar uno que ya existe o cambiar el PIN.
// Usa la misma API que Sistema → Usuarios (/api/usuarios).
var USUARIOS = null;
function sinAcentos(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function usuarioSugerido(nombre) {
  var p = String(nombre || '').split(','), ape = (p[0] || '').trim().split(/\s+/)[0], nom = (p.length > 1 ? p[1] : p[0]).trim().split(/\s+/)[0];
  var u = sinAcentos(nom + (p.length > 1 && ape ? '.' + ape : '')).replace(/[^a-z0-9._-]/g, '');
  return u.slice(0, 30);
}
function formAcceso(c) {
  var p = persona(c);
  pedir('/api/usuarios').then(function (d) {
    USUARIOS = d.data || [];
    var h = '<h2>' + (p.usuario ? (p.con_pin ? 'Cambiar PIN' : 'Poner PIN') : 'Dar acceso con PIN') + '</h2><p class="h-nota">' + esc(completo(p.nombre)) + ' · ' + esc(p.area) + '</p>';
    if (p.usuario) {
      h += '<p class="h-nota">Usuario «' + esc(p.usuario) + '». Con el PIN ficha en la tablet y entra en el móvil.</p>' +
        '<div class="h-campo"><label>PIN nuevo (4 cifras, distinto al de los demás)</label><input id="h-pin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="1234"></div>';
    } else {
      var libres = USUARIOS.filter(function (u) { return !u.trabajador_clave && u.rol !== 'Fichaje'; });
      h += '<label class="h-check"><input type="radio" name="h-modo" value="nuevo" checked onchange="modoAcceso()"> Crear un usuario nuevo</label>' +
        '<label class="h-check"><input type="radio" name="h-modo" value="existe" onchange="modoAcceso()"' + (libres.length ? '' : ' disabled') + '> Ya tiene usuario en ORUM Central: enlazarlo' + (libres.length ? '' : ' (no hay ninguno libre)') + '</label>' +
        '<div id="h-nuevo"><div class="h-dos"><div class="h-campo"><label>Usuario</label><input id="h-us" maxlength="30" value="' + esc(usuarioSugerido(p.nombre)) + '"></div>' +
        '<div class="h-campo"><label>Rol</label><select id="h-rol">' + (d.roles || ['Trabajador']).filter(function (r) { return r !== 'Fichaje'; }).map(function (r) { return '<option' + (r === 'Trabajador' ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div></div>' +
        '<p class="h-nota">Trabajador: solo ficha y ve su perfil en el móvil, sin contraseña. Para otro rol, ponle la contraseña luego en Sistema → Usuarios.</p></div>' +
        '<div id="h-existe" style="display:none"><div class="h-campo"><label>Usuario</label><select id="h-ue">' + libres.map(function (u) { return '<option value="' + esc(u.usuario) + '">' + esc(u.nombre + ' (' + u.usuario + ', ' + u.rol + ')' + (u.tiene_pin ? ' · ya tiene PIN' : '')) + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="h-campo"><label id="h-pin-l">PIN (4 cifras, distinto al de los demás)</label><input id="h-pin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="1234"></div>';
    }
    h += '<div class="h-error" id="h-err"></div><div class="h-pie"><button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" id="h-ok" onclick=\'guardarAcceso(' + js(c) + ')\'>Guardar</button></div>';
    ventana(h);
  }).catch(function (e) { toast(e.message); });
}
function modoAcceso() {
  var ex = document.querySelector('input[name="h-modo"]:checked').value === 'existe';
  el('h-nuevo').style.display = ex ? 'none' : ''; el('h-existe').style.display = ex ? '' : 'none';
  el('h-pin-l').textContent = ex ? 'PIN (déjalo vacío si ya tiene uno y no quieres cambiarlo)' : 'PIN (4 cifras, distinto al de los demás)';
}
function guardarAcceso(c) {
  var p = persona(c), pin = el('h-pin').value.trim(), err = el('h-err'), r;
  err.textContent = '';
  if (pin && !/^\d{4}$/.test(pin)) { err.textContent = 'El PIN tiene que ser de 4 cifras'; return; }
  if (p.usuario) {
    if (!pin) { err.textContent = 'Escribe el PIN nuevo'; return; }
    r = pedir('/api/usuarios/' + encodeURIComponent(p.usuario), 'PUT', { pin: pin });
  } else if (document.querySelector('input[name="h-modo"]:checked').value === 'existe') {
    var ue = el('h-ue').value, u = USUARIOS.filter(function (x) { return x.usuario === ue; })[0];
    if (!u) { err.textContent = 'Elige el usuario'; return; }
    if (!pin && !u.tiene_pin) { err.textContent = 'Ese usuario no tiene PIN: ponle uno'; return; }
    var b = { trabajador_clave: c }; if (pin) b.pin = pin;
    r = pedir('/api/usuarios/' + encodeURIComponent(ue), 'PUT', b);
  } else {
    if (!pin) { err.textContent = 'Ponle un PIN para que pueda fichar'; return; }
    r = pedir('/api/usuarios', 'POST', { usuario: el('h-us').value.trim().toLowerCase(), nombre: completo(p.nombre), rol: el('h-rol').value, pin: pin, trabajador_clave: c });
  }
  el('h-ok').disabled = true;
  r.then(function () { cerrar(); toast('Acceso guardado'); PERSONAS = null; cargarPersonas().then(pintarPersonas); })
    .catch(function (e) { err.textContent = e.message; el('h-ok').disabled = false; });
}
function desenlazar(c) {
  var p = persona(c);
  if (!confirm('¿Desenlazar el usuario «' + p.usuario + '» de ' + completo(p.nombre) + '? El usuario no se borra, pero dejará de fichar como esta persona.')) return;
  pedir('/api/usuarios/' + encodeURIComponent(p.usuario), 'PUT', { trabajador_clave: '' }).then(function () { toast('Desenlazado'); PERSONAS = null; cargarPersonas().then(pintarPersonas); }).catch(function (e) { toast(e.message); });
}
function persona(c) { return PERSONAS.filter(function (x) { return x.clave === c; })[0]; }
function cambiarDescanso(c, sel) {
  pedir('/api/fichajes/descanso', 'POST', { clave: c, minutos: Number(sel.value) }).then(function () { persona(c).descanso_min = Number(sel.value); toast('Descanso guardado'); }).catch(function (e) { toast(e.message); });
}
function cambiarFicha(c, chk) {
  pedir('/api/fichajes/exentos', 'POST', { clave: c, exento: !chk.checked }).then(function () { persona(c).ficha = chk.checked; toast(chk.checked ? 'Ficha' : 'Ya no ficha'); pintarListaPersonas(); elegirPersona(c); }).catch(function (e) { toast(e.message); chk.checked = !chk.checked; });
}
function formSemana(c) {
  var p = persona(c), porDia = {}; p.semana.forEach(function (s) { porDia[s.dia] = s; });
  var opciones = plantillasOpciones();
  ventana('<h2>Horario habitual</h2><div class="h-sub2">' + esc(completo(p.nombre)) + '. Lo que hace cada semana. Los cambios de un día van en el Cuadrante.</div>' +
    (opciones ? '<div class="h-rapido">Poner de lunes a viernes: <select id="h-rapido" onchange="rellenarSemana(this.value)"><option value="">Elige un horario…</option>' + opciones + '</select></div>' : '') +
    '<div class="h-dias">' + DIAS.map(function (d, i) {
      var s = porDia[i + 1] || {};
      return '<div class="h-dia" data-dia="' + (i + 1) + '"><b>' + d + '</b><label class="h-check"><input type="checkbox" data-c="libre"' + (s.libre ? ' checked' : '') + '> Libre</label><input type="time" data-c="entrada" value="' + (s.entrada || '') + '"><input type="time" data-c="salida" value="' + (s.salida || '') + '"><input type="time" data-c="entrada2" value="' + (s.entrada2 || '') + '" title="Tarde (partido)"><input type="time" data-c="salida2" value="' + (s.salida2 || '') + '" title="Tarde (partido)"></div>';
    }).join('') + '</div><div class="h-nota">Columnas: entrada, salida y, si es partido, entrada y salida de la tarde. Un día vacío es sin horario.</div>' +
    '<div class="h-error" id="h-err"></div><div class="h-pie"><button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" onclick=\'guardarSemana(' + js(c) + ')\'>Guardar</button></div>', true);
}
function plantillasOpciones() { return (PLANT || []).filter(function (t) { return t.nombre; }).map(function (t, i) { return '<option value="' + i + '">' + esc(t.nombre + ' · ' + txtTurno(t)) + '</option>'; }).join(''); }
function rellenarSemana(i) {
  var t = (PLANT || []).filter(function (x) { return x.nombre; })[+i]; if (!t) return;
  [].forEach.call(el('h-modal').querySelectorAll('.h-dia'), function (f) {
    var d = +f.getAttribute('data-dia'), v = function (c) { return f.querySelector('[data-c="' + c + '"]'); };
    if (d <= 5) { v('libre').checked = false; v('entrada').value = t.entrada; v('salida').value = t.salida; v('entrada2').value = t.entrada2 || ''; v('salida2').value = t.salida2 || ''; }
    else { v('libre').checked = true; ['entrada', 'salida', 'entrada2', 'salida2'].forEach(function (c) { v(c).value = ''; }); }
  });
}
function guardarSemana(c) {
  var dias = [].map.call(el('h-modal').querySelectorAll('.h-dia'), function (f) {
    var v = function (k) { return f.querySelector('[data-c="' + k + '"]').value; };
    return { dia: +f.getAttribute('data-dia'), entrada: v('entrada'), salida: v('salida'), entrada2: v('entrada2'), salida2: v('salida2'), libre: f.querySelector('[data-c="libre"]').checked };
  });
  pedir('/api/calendario/turnos/semana', 'PUT', { clave: c, dias: dias }).then(function () { cerrar(); toast('Horario guardado'); PERSONAS = null; verPersonas(); })
    .catch(function (e) { el('h-err').textContent = e.message; });
}
function formAsignar(c) {
  var p = persona(c);
  if (!ROTS.length) { ventana('<h2>Asignar rotación</h2><p class="h-nota">Todavía no hay rotaciones. Créalas en Ajustes → Rotaciones.</p><div class="h-pie"><button class="h-btn" onclick="cerrar()">Cerrar</button><button class="h-btn pri" onclick="cerrar();ir(\'ajustes\')">Ir a Ajustes</button></div>'); return; }
  var r0 = p.rotacion ? p.rotacion.rotacion_id : ROTS[0].id;
  ventana('<h2>Asignar rotación</h2><div class="h-sub2">' + esc(completo(p.nombre)) + '</div>' +
    '<div class="h-campo"><label>Rotación</label><select id="h-r" onchange="semanasRot()">' + ROTS.map(function (r) { return '<option value="' + r.id + '"' + (r.id === r0 ? ' selected' : '') + '>' + esc(r.nombre) + ' (' + r.semanas.length + ' semana' + (r.semanas.length === 1 ? '' : 's') + ')</option>'; }).join('') + '</select></div>' +
    '<div class="h-dos"><div class="h-campo"><label>Desde (lunes)</label><input type="date" id="h-desde" value="' + lunesDe(hoyISO()) + '"></div><div class="h-campo"><label>Esa semana le toca</label><select id="h-si"></select></div></div>' +
    '<div class="h-nota">A partir de esa fecha el cuadrante propone su turno de cada día según la rotación, y con «Aplicar rotaciones» se pone de golpe.</div>' +
    '<div class="h-error" id="h-err"></div><div class="h-pie"><button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" onclick=\'asignar(' + js(c) + ')\'>Asignar</button></div>');
  semanasRot();
}
function semanasRot() {
  var r = ROTS.filter(function (x) { return x.id === +el('h-r').value; })[0];
  el('h-si').innerHTML = r.semanas.map(function (s, i) { return '<option value="' + i + '">Semana ' + (i + 1) + ' · ' + esc(resumenSemanaRot(s)) + '</option>'; }).join('');
}
function resumenSemanaRot(s) { var t = s.filter(function (d) { return d && !d.libre; })[0]; return t ? txtTurno(t) : 'Libre'; }
function asignar(c) {
  pedir('/api/horarios/rotaciones/asignar', 'POST', { clave: c, rotacion_id: +el('h-r').value, desde: el('h-desde').value, semana_inicio: +el('h-si').value })
    .then(function () { cerrar(); toast('Rotación asignada'); PERSONAS = null; verPersonas(); }).catch(function (e) { el('h-err').textContent = e.message; });
}
function quitarRotacion(c) {
  if (!confirm('¿Quitar la rotación desde hoy? Los turnos ya puestos en el cuadrante se quedan.')) return;
  var p = persona(c), desde = p.rotacion.desde > hoyISO() ? p.rotacion.desde : hoyISO();
  pedir('/api/horarios/rotaciones/asignar', 'POST', { clave: c, rotacion_id: null, desde: desde }).then(function () { toast('Rotación quitada'); PERSONAS = null; verPersonas(); }).catch(function (e) { toast(e.message); });
}

// ── Ausencias ──
function verAusencias() {
  Promise.all([pedir('/api/horarios/ausencias'), cargarPersonas()]).then(function (r) {
    TIPOS = r[0].tipos;
    var ls = r[0].ausencias, h = '<div class="h-barra"><button class="h-btn pri" onclick="formAusencia()">+ Apuntar ausencia</button><span class="h-nota">Baja, cita médica, permiso, asuntos propios o falta, con su justificante. Las vacaciones y los descansos siguen en la Bolsa de horas o al aprobar una solicitud.</span></div>';
    var sinJust = ls.filter(function (a) { return a.tipo !== 'falta' && !a.archivos.length; }).length;
    h += '<section class="h-caja"><div class="h-caja-cab"><h2>Ausencias apuntadas</h2><span>Últimos 3 meses y próximas' + (sinJust ? ' · <b style="color:#A32D2D">' + sinJust + ' sin justificante</b>' : '') + '</span></div>';
    h += ls.length ? '<div class="h-tabla"><table><thead><tr><th>Persona</th><th>Tipo</th><th>Cuándo</th><th>Justificante</th><th></th></tr></thead><tbody>' + ls.map(filaAusencia).join('') + '</tbody></table></div>' : '<p class="h-nota" style="padding:12px 14px">Ninguna apuntada.</p>';
    h += '</section>';
    if (R.puede.solicitudes) h += '<h2 class="h-titulo">Solicitudes de vacaciones, descansos y permisos</h2><div id="h-dentro"></div>';
    el('h-cuerpo').innerHTML = h;
    if (R.puede.solicitudes) montarDentro('solicitudes', {});
    AUS = ls;
  }).catch(fallo);
}
function filaAusencia(a) {
  var j = a.archivos.map(function (f) { return '<a class="h-doc" href="' + esc(f.url || '#') + '" target="_blank" rel="noopener">📄 ' + esc(f.nombre) + '</a>'; }).join(' ');
  if (!a.archivos.length) j = a.tipo === 'falta' ? '<span class="h-chip rojo">Falta sin justificar</span>' : '<span class="h-chip ambar">Falta el justificante</span>';
  return '<tr><td><b>' + esc(corto(a.nombre)) + '</b><small>' + esc(a.area || '') + '</small></td><td>' + esc(TIPOS[a.tipo] || a.tipo) + (a.nota ? '<small>' + esc(a.nota) + '</small>' : '') + '</td><td>' + esc(rango(a.fecha_inicio, a.fecha_fin)) + (a.medio ? ' · medio día' : '') + '</td><td>' + j + '</td>' +
    '<td class="h-der"><label class="h-btn">Subir justificante<input type="file" accept="image/*,application/pdf" multiple hidden onchange="subirJustificante(' + a.id + ', this)"></label> <button class="h-btn" onclick="editarAusencia(' + a.id + ')">Cambiar</button> <button class="h-btn no" onclick="anularAusencia(' + a.id + ')">Quitar</button></td></tr>';
}
function editarAusencia(id) { var a = AUS.filter(function (x) { return x.id === id; })[0]; if (a) formAusencia(a); }
function formAusencia(a, pre) {
  cargarPersonas().then(function () {
    a = a || {}; pre = pre || {};
    var clave = a.clave || pre.clave || '', fecha = pre.fecha || hoyISO();
    var tipos = TIPOS || { baja: 'Baja médica', medico: 'Cita médica', permiso: 'Permiso retribuido', asuntos: 'Asuntos propios', falta: 'Falta sin justificar', otro: 'Otra ausencia' };
    ventana('<h2>' + (a.id ? 'Cambiar ausencia' : 'Apuntar ausencia') + '</h2>' +
      '<div class="h-campo"><label>Persona</label><select id="h-p"' + (a.id ? ' disabled' : '') + '>' + PERSONAS.map(function (p) { return '<option value="' + esc(p.clave) + '"' + (p.clave === clave ? ' selected' : '') + '>' + esc(corto(p.nombre)) + ' · ' + esc(p.area) + '</option>'; }).join('') + '</select></div>' +
      '<div class="h-campo"><label>Tipo</label><select id="h-t">' + Object.keys(tipos).map(function (k) { return '<option value="' + k + '"' + (k === (a.tipo || 'baja') ? ' selected' : '') + '>' + esc(tipos[k]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="h-dos"><div class="h-campo"><label>Desde</label><input type="date" id="h-i" value="' + (a.fecha_inicio || fecha) + '"></div><div class="h-campo"><label>Hasta</label><input type="date" id="h-f" value="' + (a.fecha_fin || fecha) + '"></div></div>' +
      '<label class="h-check"><input type="checkbox" id="h-m"' + (a.medio ? ' checked' : '') + '> Solo medio día (si es un día)</label>' +
      '<div class="h-campo"><label>Nota (solo la ves tú)</label><input id="h-n" maxlength="500" value="' + esc(a.nota || '') + '" placeholder="Opcional"></div>' +
      (a.id ? '' : '<div class="h-campo"><label>Justificante (foto o PDF)</label><input type="file" id="h-a" accept="image/*,application/pdf" multiple></div>') +
      '<div class="h-error" id="h-err"></div><div class="h-pie"><button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" id="h-ok" onclick="guardarAusencia(' + (a.id || 0) + ')">Guardar</button></div>');
  });
}
function guardarAusencia(id) {
  var b = { id: id || null, clave: el('h-p').value, tipo: el('h-t').value, fecha_inicio: el('h-i').value, fecha_fin: el('h-f').value || el('h-i').value, medio: el('h-m').checked, nota: el('h-n').value };
  var arch = el('h-a') && el('h-a').files;
  el('h-ok').disabled = true;
  pedir('/api/horarios/ausencias', 'POST', b).then(function (r) {
    if (!arch || !arch.length) return r;
    var fd = new FormData(); [].forEach.call(arch, function (f) { fd.append('archivos', f); });
    return pedir('/api/horarios/ausencias/' + r.id + '/archivos', 'POST', fd);
  }).then(function () { cerrar(); toast('Ausencia guardada'); recargar(); })
    .catch(function (e) { el('h-ok').disabled = false; el('h-err').textContent = e.message; });
}
function subirJustificante(id, input) {
  if (!input.files.length) return;
  var fd = new FormData(); [].forEach.call(input.files, function (f) { fd.append('archivos', f); });
  toast('Subiendo…');
  pedir('/api/horarios/ausencias/' + id + '/archivos', 'POST', fd).then(function () { toast('Justificante subido'); verAusencias(); }).catch(function (e) { toast(e.message); });
}
function anularAusencia(id) {
  if (!confirm('¿Quitar esta ausencia? Si era una falta, volverá a salir como falta por justificar.')) return;
  pedir('/api/horarios/ausencias/' + id + '/anular', 'POST').then(function () { toast('Quitada'); recargar(); }).catch(function (e) { toast(e.message); });
}

// ── Ajustes: horarios con nombre, rotaciones y tablet ──
function verAjustes() {
  Promise.all([pedir('/api/calendario/cuadrante?semana=' + hoyISO()), pedir('/api/horarios/rotaciones').catch(function () { return { rotaciones: [] }; }), R.puede.tablet ? pedir('/api/fichajes/enlaces') : Promise.resolve(null)]).then(function (r) {
    PLANT = r[0].plantillas; ROTS = r[1].rotaciones; COLORES = r[0].colores || [];
    var h = '<div class="h-ajustes">';
    h += '<section class="h-caja"><div class="h-caja-cab"><h2>Horarios con nombre</h2><span>Los que salen para pintar el cuadrante</span></div>' + PLANT.filter(function (t) { return t.id; }).map(function (t) {
      return '<div class="h-linea"><i style="background:' + esc(t.color || '#B7892E') + '"></i><b>' + esc(t.nombre) + '</b><span>' + esc(txtTurno(t)) + '</span><button class="h-btn" onclick="formHorario(' + t.id + ')">Cambiar</button></div>';
    }).join('') + '<div class="h-botones" style="padding:10px 14px"><button class="h-btn pri" onclick="formHorario(0)">+ Nuevo horario</button></div></section>';
    h += '<section class="h-caja"><div class="h-caja-cab"><h2>Rotaciones</h2><span>Ciclos de semanas (por ejemplo: una semana de mañana y otra de tarde)</span></div>' + (ROTS.length ? ROTS.map(function (x) {
      return '<div class="h-linea"><i style="background:#2F6FDB"></i><b>↻ ' + esc(x.nombre) + '</b><span>' + x.semanas.length + ' semana' + (x.semanas.length === 1 ? '' : 's') + ' · ' + x.personas.length + ' persona' + (x.personas.length === 1 ? '' : 's') + '</span><button class="h-btn" onclick="formRotacion(' + x.id + ')">Cambiar</button></div>';
    }).join('') : '<p class="h-nota" style="padding:10px 14px">Todavía no hay ninguna.</p>') + '<div class="h-botones" style="padding:10px 14px"><button class="h-btn pri" onclick="formRotacion(0)">+ Nueva rotación</button></div><p class="h-nota" style="padding:0 14px 12px">Se asigna a cada persona desde su ficha (pestaña Personas).</p></section>';
    if (r[2]) h += '<section class="h-caja"><div class="h-caja-cab"><h2>Tablet de fichaje</h2><span>El enlace que abre solo el teclado del PIN</span></div>' + (r[2].enlaces.length ? r[2].enlaces.map(function (e) {
      return '<div class="h-linea"><i style="background:#1D9E75"></i><b>' + esc(e.nombre) + '</b><span>Creado el ' + esc(fechaCorta(e.creado_en.slice(0, 10))) + '</span><button class="h-btn no" onclick=\'anularEnlace(' + e.id + ',' + js(e.nombre) + ')\'>Anular</button></div>';
    }).join('') : '<p class="h-nota" style="padding:10px 14px">No hay ningún enlace activo.</p>') + '<div class="h-botones" style="padding:10px 14px"><button class="h-btn pri" onclick="crearEnlace()">Crear enlace</button></div><div id="h-enlace" style="padding:0 14px 12px"></div></section>';
    h += '</div>';
    el('h-cuerpo').innerHTML = h;
  }).catch(fallo);
}
var COLORES = [], COLOR = null, AUS = [];
function formHorario(id) {
  var t = PLANT.filter(function (x) { return x.id === id; })[0] || {}, color = t.color || COLORES[PLANT.filter(function (x) { return x.id; }).length % (COLORES.length || 1)] || '#B7892E';
  COLOR = color;
  ventana('<h2>' + (id ? 'Cambiar horario' : 'Nuevo horario') + '</h2>' +
    '<div class="h-campo"><label>Nombre</label><input id="h-hn" maxlength="40" value="' + esc(t.nombre || '') + '" placeholder="Ej.: Responsables, Almacén, Lavandería…"></div>' +
    '<div class="h-dos"><div class="h-campo"><label>Entrada</label><input type="time" id="h-he" value="' + (t.entrada || '') + '"></div><div class="h-campo"><label>Salida</label><input type="time" id="h-hs" value="' + (t.salida || '') + '"></div></div>' +
    '<div class="h-dos"><div class="h-campo"><label>Entrada tarde (partido)</label><input type="time" id="h-he2" value="' + (t.entrada2 || '') + '"></div><div class="h-campo"><label>Salida tarde</label><input type="time" id="h-hs2" value="' + (t.salida2 || '') + '"></div></div>' +
    '<div class="h-campo"><label>Color</label><div class="h-colores">' + COLORES.map(function (c) { return '<button type="button" class="h-color' + (c === color ? ' on' : '') + '" style="background:' + c + '" onclick="elegirColor(this,\'' + c + '\')"></button>'; }).join('') + '</div></div>' +
    '<div class="h-error" id="h-err"></div><div class="h-pie">' + (id ? '<button class="h-btn no" onclick="quitarHorario(' + id + ')" style="margin-right:auto">Quitar</button>' : '') + '<button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" onclick="guardarHorario(' + id + ')">Guardar</button></div>');
}
function elegirColor(b, c) { COLOR = c; [].forEach.call(el('h-modal').querySelectorAll('.h-color'), function (x) { x.classList.toggle('on', x === b); }); }
function guardarHorario(id) {
  var v = function (i) { return el(i).value; };
  if (!!v('h-he2') !== !!v('h-hs2')) { el('h-err').textContent = 'En partido, pon entrada y salida de la tarde'; return; }
  pedir('/api/calendario/plantillas', 'POST', { id: id || null, nombre: v('h-hn').trim(), entrada: v('h-he'), salida: v('h-hs'), entrada2: v('h-he2') || null, salida2: v('h-hs2') || null, color: COLOR })
    .then(function () { cerrar(); toast('Horario guardado'); verAjustes(); }).catch(function (e) { el('h-err').textContent = e.message; });
}
function quitarHorario(id) {
  if (!confirm('¿Quitar este horario de la lista? Los turnos ya puestos se quedan.')) return;
  pedir('/api/calendario/plantillas/' + id, 'DELETE').then(function () { cerrar(); toast('Horario quitado'); verAjustes(); }).catch(function (e) { el('h-err').textContent = e.message; });
}
// Editor de rotación: filas = semanas, columnas = días; cada casilla elige un horario con nombre, Libre o nada
var ROT_ED = null;
function formRotacion(id) {
  var x = ROTS.filter(function (r) { return r.id === id; })[0];
  ROT_ED = { id: id || null, nombre: x ? x.nombre : '', semanas: x ? JSON.parse(JSON.stringify(x.semanas)) : [[null, null, null, null, null, { libre: true }, { libre: true }], [null, null, null, null, null, { libre: true }, { libre: true }]] };
  pintarRotacion();
}
function opcionDe(d) {
  if (!d) return '';
  if (d.libre) return 'libre';
  var i = -1; PLANT.forEach(function (t, j) { if (i < 0 && t.entrada === d.entrada && t.salida === d.salida && (t.entrada2 || null) === (d.entrada2 || null)) i = j; });
  return i >= 0 ? String(i) : 'x';
}
function pintarRotacion() {
  var ops = function (d) {
    var v = opcionDe(d);
    return '<option value="">—</option><option value="libre"' + (v === 'libre' ? ' selected' : '') + '>Libre</option>' + PLANT.map(function (t, j) { return '<option value="' + j + '"' + (v === String(j) ? ' selected' : '') + '>' + esc((t.nombre || 'Sin nombre') + ' ' + txtTurno(t)) + '</option>'; }).join('') + (v === 'x' ? '<option value="x" selected>' + esc(txtTurno(d)) + '</option>' : '');
  };
  ventana('<h2>' + (ROT_ED.id ? 'Cambiar rotación' : 'Nueva rotación') + '</h2><div class="h-sub2">Cada fila es una semana del ciclo. Al acabar la última, vuelve a empezar por la primera.</div>' +
    '<div class="h-campo"><label>Nombre</label><input id="h-rn" maxlength="60" value="' + esc(ROT_ED.nombre) + '" placeholder="Ej.: Almacén mañana/tarde"></div>' +
    '<div class="h-tabla"><table class="h-rot"><thead><tr><th></th>' + DC.map(function (d) { return '<th>' + d + '</th>'; }).join('') + '<th></th></tr></thead><tbody>' +
    ROT_ED.semanas.map(function (s, i) {
      return '<tr><td><b>Semana ' + (i + 1) + '</b><br><button class="h-mini" onclick="semanaIgual(' + i + ')" title="Copiar el lunes al resto de días laborables">L→V</button></td>' + s.map(function (d, j) { return '<td><select onchange="celdaRot(' + i + ',' + j + ',this.value)">' + ops(d) + '</select></td>'; }).join('') +
        '<td>' + (ROT_ED.semanas.length > 1 ? '<button class="h-mini no" onclick="quitarSemanaRot(' + i + ')" title="Quitar semana">×</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<div class="h-botones"><button class="h-btn" onclick="otraSemanaRot()">+ Añadir semana</button></div>' +
    '<div class="h-nota">Las opciones son los horarios con nombre. Si falta uno, créalo antes en «Horarios con nombre».</div>' +
    '<div class="h-error" id="h-err"></div><div class="h-pie">' + (ROT_ED.id ? '<button class="h-btn no" onclick="quitarRotacionEntera()" style="margin-right:auto">Quitar rotación</button>' : '') + '<button class="h-btn" onclick="cerrar()">Cancelar</button><button class="h-btn pri" onclick="guardarRotacion()">Guardar</button></div>', true);
}
function leerNombreRot() { var n = el('h-rn'); if (n) ROT_ED.nombre = n.value; }
function celdaRot(i, j, v) {
  leerNombreRot();
  if (v === 'x') return;
  var t = PLANT[+v];
  ROT_ED.semanas[i][j] = v === '' ? null : v === 'libre' ? { libre: true } : { entrada: t.entrada, salida: t.salida, entrada2: t.entrada2 || null, salida2: t.salida2 || null };
}
function semanaIgual(i) { leerNombreRot(); var l = ROT_ED.semanas[i][0]; for (var j = 1; j < 5; j++) ROT_ED.semanas[i][j] = l ? JSON.parse(JSON.stringify(l)) : null; pintarRotacion(); }
function otraSemanaRot() { leerNombreRot(); if (ROT_ED.semanas.length >= 12) return toast('Como mucho 12 semanas'); ROT_ED.semanas.push([null, null, null, null, null, { libre: true }, { libre: true }]); pintarRotacion(); }
function quitarSemanaRot(i) { leerNombreRot(); ROT_ED.semanas.splice(i, 1); pintarRotacion(); }
function guardarRotacion() {
  leerNombreRot();
  pedir('/api/horarios/rotaciones', 'POST', ROT_ED).then(function () { cerrar(); toast('Rotación guardada'); PERSONAS = null; verAjustes(); }).catch(function (e) { el('h-err').textContent = e.message; });
}
function quitarRotacionEntera() {
  if (!confirm('¿Quitar esta rotación? Se deja de proponer a quien la tenga. Los turnos ya puestos se quedan.')) return;
  pedir('/api/horarios/rotaciones/' + ROT_ED.id + '/anular', 'POST').then(function () { cerrar(); toast('Rotación quitada'); PERSONAS = null; verAjustes(); }).catch(function (e) { el('h-err').textContent = e.message; });
}
function crearEnlace() {
  var nombre = prompt('Nombre del enlace (por ejemplo «Tablet nave Monda»):', 'Tablet de la nave');
  if (nombre === null) return;
  pedir('/api/fichajes/enlaces', 'POST', { nombre: nombre }).then(function (d) {
    var url = location.origin + d.ruta;
    verAjustes();
    setTimeout(function () {
      var c = el('h-enlace'); if (!c) return;
      c.innerHTML = '<div class="h-enlace"><b>Enlace creado.</b> Cópialo ahora o ábrelo en la tablet: por seguridad no se vuelve a mostrar.<input readonly value="' + esc(url) + '" onclick="this.select()"><button class="h-btn" onclick="copiarEnlace(this)">Copiar</button></div>';
    }, 400);
  }).catch(function (e) { toast(e.message); });
}
function copiarEnlace(b) { var i = b.previousElementSibling; i.select(); try { navigator.clipboard.writeText(i.value); } catch (e) { window.document.execCommand('copy'); } toast('Copiado'); }
function anularEnlace(id, nombre) {
  if (!confirm('¿Anular «' + nombre + '»? La tablet que lo use dejará de poder fichar.')) return;
  pedir('/api/fichajes/enlaces/' + id + '/anular', 'POST').then(function () { toast('Enlace anulado'); verAjustes(); }).catch(function (e) { toast(e.message); });
}

pedir('/api/horarios/resumen').then(function (d) {
  R = d;
  // Para el formulario de horario habitual («Poner de lunes a viernes»)
  if (R.puede.cuadrante || R.puede.fichajes) pedir('/api/calendario/cuadrante?semana=' + hoyISO()).then(function (c) { PLANT = c.plantillas; COLORES = c.colores || []; }).catch(function () {});
  ir(PEST);
}).catch(fallo);
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
