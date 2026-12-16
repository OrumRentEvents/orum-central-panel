// Mi perfil: la misma pantalla en el panel (sin iframe) y en la página suelta /perfil.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("perfil", "<div class=\"cab\"><button id=\"btn-volver\">&lsaquo; Inicio</button><h1 id=\"titulo\">Mi perfil</h1></div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Perfil del trabajador (dic 2026): sus saldos, su calendario y sus solicitudes.
// Cada uno ve solo lo suyo. API en lib/trabajador.js.
var P = null, CAL = {}, mes = null, elegido = null, F = null, FI = null, FI_EN = 0, verTodas = false;
var FICHAJES = { entrada: 'Entrada', pausa: 'Pausa', vuelta: 'Vuelta', salida: 'Salida' };
var AVISOS = { sin_salida: 'Sin salida', mas_de_9h: 'Más de 9 h', sin_pausa: 'Más de 6 h sin pausa', descanso_corto: 'Menos de 12 h de descanso' };
var EST_CORR = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' };
var TIPOS = { vacaciones: 'Vacaciones', descanso: 'Descanso', permiso: 'Permiso', baja: 'Baja', medico: 'Cita médica', asuntos: 'Asuntos propios', falta: 'Falta', otro: 'Ausencia' };
var ESTADOS = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada', anulada: 'Anulada' };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function el(id) { return document.getElementById(id); }
function num(n) { return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 }); }
function toast(m) { var t = el('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2600); }
function pedir(url, cuerpo) {
  return fetch(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (r.status === 401) { location.replace('/movil'); throw new Error('Vuelve a entrar'); } if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function deISO(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function fecha(s) { return s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4); }
function mayus(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
function nombreBonito(n) { return String(n || '').toLowerCase().replace(/\s+,/g, ',').replace(/(^|[\s,.-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
function dias(n) { return n === 0.5 ? 'medio día' : num(n) + (Number(n) === 1 ? ' día' : ' días'); }
function fechas(s) { return s.fecha_inicio === s.fecha_fin ? fecha(s.fecha_inicio) : fecha(s.fecha_inicio) + ' al ' + fecha(s.fecha_fin); }

function entrar() {
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return cargar();
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return location.replace('/movil');
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) cargar(); else location.replace('/movil'); })
      .catch(function () { location.replace('/movil'); });
  });
}
if (PARAMS_PANTALLA.get('embebido') === '1') document.querySelector('.cab').classList.add('oculto');
el('btn-volver').onclick = function () { if (F) { F = null; pintar(); } else location.href = '/movil'; };
function cargar() {
  return Promise.all([pedir('/api/trabajador/perfil'), pedir('/api/trabajador/fichaje').catch(function () { return null; })]).then(function (r) {
    var d = r[0];
    P = d; FI = r[1]; FI_EN = Date.now();
    if (!mes) mes = d.hoy.slice(0, 7);
    if (!F) pintar();
    cargarMes();
  }).catch(function (e) { el('cuerpo').innerHTML = '<div class="cargando">' + esc(e.message) + '</div>'; });
}
// ── Fichaje (dic 2026): la hora la pone el servidor — lib/fichaje.js ──
function hhmm(ts) { return ts ? new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : ''; }
function hm(min) { if (min == null) return '—'; return Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ' h'; }
function htmlFichar() {
  if (!FI || FI.exento) return '';
  var j = FI.jornada, extra = FI.estado === 'dentro' ? Math.floor((Date.now() - FI_EN) / 60000) : 0;
  var txt = FI.estado === 'dentro' ? 'Trabajando' : FI.estado === 'pausa' ? 'En pausa' : 'Fuera';
  var sub = FI.estado === 'fuera' ? (FI.desde ? 'Última salida: ' + new Date(FI.desde).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Madrid' }) + ' a las ' + hhmm(FI.desde) : 'Todavía no has fichado') :
    'Desde las ' + hhmm(FI.desde) + ' · llevas ' + hm((j.trabajado || 0) + extra) + ' trabajadas hoy';
  return '<div class="fichar" id="c-fichar"><div class="estado"><i class="' + FI.estado + '"></i>' + txt + '</div><div class="sub" id="fi-sub">' + esc(sub) + '</div>' +
    '<div class="botones">' + FI.acciones.map(function (a) { return '<button class="' + a + '" onclick="fichar(\'' + a + '\', this)">' + (a === 'entrada' ? 'Fichar entrada' : a === 'salida' ? 'Fichar salida' : a === 'pausa' ? 'Empezar pausa' : 'Volver de la pausa') + '</button>'; }).join('') + '</div></div>';
}
function fichar(tipo, b) {
  if (tipo === 'salida' && !confirm('¿Fichar la salida?')) return;
  [].forEach.call(document.querySelectorAll('.fichar button'), function (x) { x.disabled = true; });
  pedir('/api/trabajador/fichaje', { tipo: tipo }).then(function (r) { toast(FICHAJES[tipo] + ' fichada a las ' + r.fichaje.hora); return cargar(); })
    .catch(function (e) { toast(e.message); return cargar(); });
}
function htmlJornadas() {
  if (!FI) return '';
  var js = FI.jornadas.filter(function (j) { return !j.abierta; }), vis = verTodas ? js : js.slice(0, 6);
  var corr = FI.correcciones.filter(function (c) { return c.estado === 'pendiente' || Date.now() - Date.parse(c.creado_en) < 30 * 864e5; });
  return '<h2>Mis fichajes</h2><div class="caja">' + (vis.map(function (j) {
    return '<div class="jor"><div><b>' + mayus(deISO(j.fecha).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })) + '</b>' +
      '<small>' + hhmm(j.entrada) + ' – ' + (j.salida ? hhmm(j.salida) : '¿?') + (j.pausa ? ' · pausa ' + hm(j.pausa) : '') + '</small>' +
      (j.avisos.length ? '<small class="aviso">' + j.avisos.map(function (a) { return AVISOS[a]; }).join(' · ') + '</small>' : '') + '</div>' +
      '<div style="text-align:right">' + hm(j.trabajado) + '<br><button onclick="abrirCorreccion(\'' + j.fecha + '\')">Corregir</button></div></div>';
  }).join('') || '<p class="vacio">Todavía no hay fichajes cerrados.</p>') + '</div>' +
    (js.length > 6 ? '<button class="enlace" onclick="verTodas=!verTodas;pintar()">' + (verTodas ? 'Ver menos' : 'Ver el último mes') + '</button> · ' : '') +
    '<button class="enlace" onclick="abrirCorreccion()">Me falta un fichaje</button> · <a class="enlace" href="/api/trabajador/fichaje/mes?mes=' + P.hoy.slice(0, 7) + '">Descargar el mes</a>' +
    (corr.length ? '<h2>Mis correcciones</h2>' + corr.map(function (c) {
      return '<div class="sol"><div class="arriba"><b>' + fecha(c.fecha) + '</b><span class="est ' + c.estado + '">' + EST_CORR[c.estado] + '</span></div><p>' + esc(resumenCambios(c.cambios)) + '</p><p>' + esc(c.motivo) + '</p>' +
        (c.pedido_por && c.estado === 'aprobada' && c.revisado_por === c.pedido_por ? '<p>Corregido por ' + esc(c.revisado_por) + '</p>' : '') +
        (c.respuesta ? '<p><b>Respuesta:</b> ' + esc(c.respuesta) + '</p>' : '') + (c.estado === 'pendiente' ? '<button onclick="cancelarCorr(' + c.id + ')">Cancelar</button>' : '') + '</div>';
    }).join('') : '');
}
function resumenCambios(c) {
  var p = [];
  (c.anadir || []).forEach(function (x) { p.push('Añadir ' + FICHAJES[x.tipo].toLowerCase() + ' a las ' + hhmm(x.momento)); });
  if ((c.quitar || []).length) p.push('Quitar ' + c.quitar.length + (c.quitar.length === 1 ? ' fichaje' : ' fichajes'));
  return p.join(' · ');
}
function cancelarCorr(id) {
  if (!confirm('¿Cancelar esta corrección?')) return;
  pedir('/api/trabajador/fichaje/correcciones/' + id + '/cancelar', {}).then(function () { toast('Corrección cancelada'); return cargar(); }).catch(function (e) { toast(e.message); });
}
function abrirCorreccion(f) {
  F = { corr: true, fecha: f || P.hoy, quitar: [], anadir: [] };
  el('titulo').textContent = 'Corregir fichaje';
  el('cuerpo').className = 'cuerpo form';
  window.scrollTo(0, 0);
  pintarCorreccion();
}
function eventosDia(f) {
  var j = (FI ? FI.jornadas : []).filter(function (x) { return x.fecha === f; });
  return [].concat.apply([], j.map(function (x) { return x.eventos; }));
}
function pintarCorreccion() {
  var evs = eventosDia(F.fecha);
  el('cuerpo').innerHTML = '<div class="campo"><label for="c-fecha">Día</label><input type="date" id="c-fecha" value="' + F.fecha + '" max="' + P.hoy + '" onchange="F.fecha=this.value;F.quitar=[];pintarCorreccion()"></div>' +
    '<h2 style="margin-top:6px">Fichajes de ese día</h2><div class="caja">' + (evs.map(function (e) {
      var q = F.quitar.indexOf(e.id) !== -1;
      return '<label class="ev' + (q ? ' quitado' : '') + '"><input type="checkbox" ' + (q ? 'checked ' : '') + 'onchange="marcarQuitar(' + e.id + ')"><span>' + FICHAJES[e.tipo] + ' · ' + hhmm(e.momento) + (e.corregido ? ' (corregido)' : '') + '</span></label>';
    }).join('') || '<p class="vacio">No tienes fichajes ese día.</p>') + '</div>' + (evs.length ? '<p class="nota" style="margin-top:6px">Marca los que estén mal para quitarlos.</p>' : '') +
    '<h2>Fichajes que faltan</h2><div id="c-anadir"></div><button class="sec" onclick="filaAnadir()">+ Añadir un fichaje</button>' +
    '<div class="campo" style="margin-top:14px"><label for="c-motivo">Motivo (obligatorio)</label><textarea id="c-motivo" maxlength="500" placeholder="Ej.: se me olvidó fichar la salida"></textarea></div>' +
    '<div class="error" id="c-err"></div><button class="pri" id="c-ok" onclick="enviarCorreccion()">Enviar a revisar</button><button class="sec" onclick="F=null;pintar()">Volver</button>';
  F.anadir.forEach(function (x, i) { pintarFila(i); });
  if (!F.anadir.length && !evs.length) filaAnadir();
}
function marcarQuitar(id) { var i = F.quitar.indexOf(id); if (i === -1) F.quitar.push(id); else F.quitar.splice(i, 1); pintarCorreccion(); }
function filaAnadir() { F.anadir.push({ tipo: 'entrada', hora: '', siguiente: false }); pintarFila(F.anadir.length - 1); }
function pintarFila(i) {
  var x = F.anadir[i], d = document.createElement('div');
  d.innerHTML = '<div class="fila-anadir"><select onchange="F.anadir[' + i + '].tipo=this.value">' + Object.keys(FICHAJES).map(function (t) { return '<option value="' + t + '"' + (t === x.tipo ? ' selected' : '') + '>' + FICHAJES[t] + '</option>'; }).join('') + '</select>' +
    '<input type="time" value="' + x.hora + '" onchange="F.anadir[' + i + '].hora=this.value"><button aria-label="Quitar" onclick="F.anadir.splice(' + i + ',1);pintarCorreccion()">×</button></div>' +
    '<label class="check nota" style="margin:-2px 0 10px"><input type="checkbox"' + (x.siguiente ? ' checked' : '') + ' onchange="F.anadir[' + i + '].siguiente=this.checked"> Ya era el día siguiente (turno de noche)</label>';
  el('c-anadir').appendChild(d);
}
function enviarCorreccion() {
  var sig = deISO(F.fecha); sig.setDate(sig.getDate() + 1);
  var cuerpo = { fecha: F.fecha, quitar: F.quitar, motivo: el('c-motivo').value,
    anadir: F.anadir.map(function (x) { return { tipo: x.tipo, hora: x.hora, fecha: x.siguiente ? iso(sig) : F.fecha }; }) };
  el('c-ok').disabled = true; el('c-err').textContent = '';
  pedir('/api/trabajador/fichaje/correcciones', cuerpo).then(function () { F = null; toast('Corrección enviada'); return cargar(); })
    .catch(function (e) { if (!el('c-ok')) return; el('c-ok').disabled = false; el('c-err').textContent = e.message; });
}
// Al volver a la pantalla se actualiza (el móvil la deja abierta horas)
document.addEventListener('visibilitychange', function () { if (!document.hidden && P && !F) cargar(); });
setInterval(function () { if (FI && FI.estado === 'dentro' && el('fi-sub') && !F) el('c-fichar').outerHTML = htmlFichar(); }, 60000);
function cargarMes() {
  var m = mes, d = deISO(m + '-01');
  pedir('/api/trabajador/calendario?desde=' + m + '-01&hasta=' + iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))).then(function (r) {
    CAL[m] = r.dias;
    if (m === mes && !F) pintarMes();
  }).catch(function (e) { toast(e.message); });
}
function pintar() {
  el('titulo').textContent = 'Mi perfil';
  el('cuerpo').className = 'cuerpo ancho';
  var s = P.saldos, h = s.horas;
  el('cuerpo').innerHTML =
    '<div><div class="nombre">' + esc(nombreBonito(P.nombre)) + '</div><div class="area">' + esc(P.area) + '</div>' + htmlFichar() +
    '<div class="saldos"><div class="saldo"><b>' + num(s.vac_pendientes) + '</b><span>días de vacaciones pendientes</span></div>' +
    '<div class="saldo"><b>' + num(s.descanso) + '</b><span>días de descanso pendientes</span></div>' +
    '<div class="saldo"><b>' + num(Math.abs(h)) + ' h</b><span>' + (h > 0 ? 'se te deben' : h < 0 ? 'debes' : 'al día') + '</span></div></div>' +
    '<button class="pri" onclick="abrirForm()">Pedir vacaciones o días</button></div>' +
    '<div id="c-mes"><h2>Mi calendario</h2><div class="caja" id="mes"></div></div>' +
    '<div>' + htmlJornadas() + '<h2>Mis solicitudes</h2>' + (P.solicitudes.map(tarjeta).join('') || '<p class="vacio">Todavía no has pedido nada.</p>') +
    '<h2>Últimos movimientos</h2><div class="caja">' + (P.movimientos.map(function (m) {
      var t = m.tipo === 'horas' ? 'Horas' : 'Descanso';
      if (m.motivo === 'ajuste') t += ' · ajuste de saldo'; else if (m.motivo === 'pagadas') t += ' · pagadas'; else if (m.cantidad < 0) t += m.tipo === 'horas' ? ' · compensadas' : ' · disfrutado';
      return '<div class="mov"><div>' + t + '<small>' + fecha(m.fecha) + '</small></div><div>' + (m.cantidad > 0 ? '+' : '−') + num(Math.abs(m.cantidad)) + (m.tipo === 'horas' ? ' h' : ' d') + '</div></div>';
    }).join('') || '<p class="vacio">Sin movimientos.</p>') + '</div></div>';
  pintarMes();
}
function tarjeta(s) {
  return '<div class="sol"><div class="arriba"><b>' + TIPOS[s.tipo] + '</b><span class="est ' + s.estado + '">' + ESTADOS[s.estado] + '</span></div>' +
    '<p>' + fechas(s) + ' · ' + dias(s.dias) + '</p>' + (s.nota ? '<p>' + esc(s.nota) + '</p>' : '') + (s.respuesta ? '<p><b>Respuesta:</b> ' + esc(s.respuesta) + '</p>' : '') +
    (s.estado === 'pendiente' ? '<button onclick="cancelar(' + s.id + ')">Cancelar solicitud</button>' : '') + '</div>';
}
function pintarMes() {
  var d0 = deISO(mes + '-01'), n = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate(), hueco = (d0.getDay() + 6) % 7, datos = CAL[mes];
  var h = '<div class="mes"><button onclick="mover(-1)" aria-label="Mes anterior">‹</button><span>' + mayus(d0.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })) + '</span><button onclick="mover(1)" aria-label="Mes siguiente">›</button></div><div class="rejilla">';
  ['L', 'M', 'X', 'J', 'V', 'S', 'D'].forEach(function (x) { h += '<div class="dn">' + x + '</div>'; });
  for (var i = 0; i < hueco; i++) h += '<div class="d fuera"></div>';
  for (var k = 1; k <= n; k++) {
    var f = mes + '-' + String(k).padStart(2, '0'), x = (datos || {})[f] || {}, a = x.ausencia;
    var pend = P.solicitudes.some(function (s) { return s.estado === 'pendiente' && s.fecha_inicio <= f && s.fecha_fin >= f; });
    var txt = a ? (a.medio ? '½' : '') : x.turno ? (x.turno.libre ? 'Libre' : x.turno.texto.slice(0, 5)) : '';
    h += '<button class="d' + (a ? ' ' + a.tipo : '') + (pend ? ' pend' : '') + (f === P.hoy ? ' hoy' : '') + '" onclick="elegir(\'' + f + '\')">' + k + '<small>' + txt + '</small></button>';
  }
  h += '</div><div class="leyenda"><span><i style="background:var(--vacaciones)"></i>Vacaciones</span><span><i style="background:var(--descanso)"></i>Descanso</span><span><i style="background:var(--permiso)"></i>Permiso</span><span><i style="border:2px solid #D9A441"></i>Pedido</span></div>';
  if (!datos) h += '<div class="detalle">Cargando…</div>';
  else if (elegido && elegido.slice(0, 7) === mes) {
    var y = datos[elegido] || {}, partes = [];
    if (y.ausencia) partes.push((y.ausencia.medio ? 'Medio día de descanso' : TIPOS[y.ausencia.tipo]));
    if (y.turno) partes.push('Turno: ' + y.turno.texto + (y.turno.cambio ? ' (cambio de ese día)' : ''));
    h += '<div class="detalle"><b>' + mayus(deISO(elegido).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })) + '</b><br>' + (partes.map(esc).join('<br>') || 'Sin nada apuntado') + '</div>';
  }
  el('mes').innerHTML = h;
}
function mover(n) { var d = deISO(mes + '-01'); mes = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7); elegido = null; pintarMes(); cargarMes(); }
function elegir(f) { elegido = f; pintarMes(); }

// ── Pedir ──
function abrirForm() {
  F = { tipo: 'vacaciones' };
  el('titulo').textContent = 'Pedir días';
  el('cuerpo').className = 'cuerpo form';
  el('cuerpo').innerHTML = '<div class="seg">' + Object.keys(TIPOS).map(function (t) { return '<button data-t="' + t + '" onclick="tipo(\'' + t + '\')">' + TIPOS[t] + '</button>'; }).join('') + '</div>' +
    '<div class="campo oculto" id="c-medio"><label class="check"><input type="checkbox" id="f-medio" onchange="ver()"> Solo medio día</label></div>' +
    '<div class="dos"><div class="campo"><label for="f-ini">Primer día</label><input type="date" id="f-ini" onchange="if(!el(\'f-fin\').value||el(\'f-fin\').value<this.value)el(\'f-fin\').value=this.value;ver()"></div><div class="campo" id="c-fin"><label for="f-fin">Último día</label><input type="date" id="f-fin" onchange="ver()"></div></div>' +
    '<div class="campo"><label for="f-nota" id="l-nota"></label><textarea id="f-nota" maxlength="500"></textarea></div><p class="nota" id="f-res"></p>' +
    '<div class="error" id="f-err"></div><button class="pri" id="f-ok" onclick="enviar()">Enviar solicitud</button><button class="sec" onclick="F=null;pintar()">Volver</button>';
  window.scrollTo(0, 0);
  tipo('vacaciones');
}
function tipo(t) {
  F.tipo = t;
  [].forEach.call(document.querySelectorAll('.seg button'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === t); });
  el('c-medio').classList.toggle('oculto', t !== 'descanso');
  el('l-nota').textContent = t === 'permiso' ? 'Motivo (solo lo ve Sergio)' : 'Nota (opcional, solo la ve Sergio)';
  ver();
}
function medio() { return F.tipo === 'descanso' && el('f-medio').checked; }
function ver() {
  el('c-fin').classList.toggle('oculto', medio());
  var a = el('f-ini').value, b = medio() ? a : el('f-fin').value, n = a && b && b >= a ? Math.round((deISO(b) - deISO(a)) / 864e5) + 1 : 0, t = '';
  if (n) {
    if (medio()) n = 0.5;
    t = 'Pides ' + dias(n) + (n > 1 ? ' naturales, contando sábados y domingos.' : '.');
    var queda = F.tipo === 'vacaciones' ? P.saldos.vac_pendientes : F.tipo === 'descanso' ? P.saldos.descanso : null;
    if (queda !== null) t += ' Ahora te constan ' + num(queda) + ' pendientes.';
  }
  el('f-res').textContent = t;
}
function enviar() {
  el('f-ok').disabled = true; el('f-err').textContent = '';
  pedir('/api/trabajador/solicitudes', { tipo: F.tipo, medio: medio(), fecha_inicio: el('f-ini').value, fecha_fin: el('f-fin').value, nota: el('f-nota').value })
    .then(function () { F = null; toast('Solicitud enviada a Sergio'); return cargar(); })
    .catch(function (e) { if (!el('f-ok')) return; el('f-ok').disabled = false; el('f-err').textContent = e.message; });
}
function cancelar(id) {
  if (!confirm('¿Cancelar esta solicitud?')) return;
  pedir('/api/trabajador/solicitudes/' + id + '/cancelar', {}).then(function () { toast('Solicitud cancelada'); return cargar(); }).catch(function (e) { toast(e.message); });
}
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
