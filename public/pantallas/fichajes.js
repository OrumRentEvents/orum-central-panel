// Fichajes: la misma pantalla en el panel (sin iframe) y en la página suelta /fichajes.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("fichajes", "<div class=\"cab\" id=\"cab\"><button id=\"btn-volver\">&lsaquo; Inicio</button><h1>Fichajes</h1><button onclick=\"ir(PEST)\">Actualizar</button></div>\n<div class=\"cuerpo\"><div class=\"pest\" id=\"pest\"></div><div id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div></div>\n<div id=\"modal\"></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Control del fichaje (dic 2026): Sergio ve a todos y Leo al personal de Logística.
// En el móvil (/fichajes) y en el panel (?embebido=1). API en lib/fichaje.js.
var EMBEBIDO = PARAMS_PANTALLA.get('embebido') === '1';
var SOLO = PARAMS_PANTALLA.get('pestanas') ? PARAMS_PANTALLA.get('pestanas').split(',') : null;
var YO = null, PEST = 'hoy', HOY = null, MES = null, PERSONA = '', C = null, PENDIENTES = 0;
var FICHAJES = { entrada: 'Entrada', pausa: 'Pausa', vuelta: 'Vuelta', salida: 'Salida' };
var AVISOS = { sin_salida: 'Sin salida', mas_de_9h: 'Más de 9 h', sin_pausa: 'Más de 6 h sin pausa', descanso_corto: 'Menos de 12 h de descanso' };
var ESTADO = { fuera: 'Fuera', dentro: 'Trabajando', pausa: 'En pausa' };
function el(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function js(s) { return esc(JSON.stringify(String(s))); }
function toast(m) { var t = el('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2600); }
function nombreBonito(n) { return String(n || '').toLowerCase().replace(/\s+,/g, ',').replace(/(^|[\s,.-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
function hhmm(ts) { return ts ? new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : ''; }
function hm(min) { if (min == null) return '—'; var s = min < 0 ? '−' : ''; min = Math.abs(min); return s + Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0'); }
function fecha(s) { return s.slice(8, 10) + '/' + s.slice(5, 7); }
function diaLargo(s) { var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }); return d.charAt(0).toUpperCase() + d.slice(1); }
function pedir(url, cuerpo) {
  return fetch(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (r.status === 401) { location.replace(EMBEBIDO ? '/' : '/movil'); throw new Error('Vuelve a entrar'); } if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
function entrar() {
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return arrancar(d.usuario);
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return location.replace('/movil');
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) arrancar(r.usuario); else location.replace('/movil'); })
      .catch(function () { location.replace('/movil'); });
  });
}
if (EMBEBIDO) el('cab').classList.add('oculto');
el('btn-volver').onclick = function () { location.href = '/movil'; };
function arrancar(u) {
  YO = u;
  var hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  MES = hoy.slice(0, 7);
  ir(PARAMS_PANTALLA.get('pestana') || (SOLO ? SOLO[0] : 'hoy'));
}
function esSergio() { return String(YO.usuario).toLowerCase() === 'sergio'; }
function pestanas() {
  var ps = [['hoy', 'Hoy'], ['correcciones', 'Correcciones'], ['registro', 'Registro'], ['horas', 'Horas de más']];
  if (esSergio()) ps.push(['quien', 'Quién ficha']);
  // Dentro de la pantalla Horarios (?pestanas=registro,correcciones…): solo esas
  if (SOLO) ps = ps.filter(function (p) { return SOLO.indexOf(p[0]) !== -1; });
  el('pest').innerHTML = ps.map(function (p) { return '<button class="' + (p[0] === PEST ? 'on' : '') + '" onclick="ir(\'' + p[0] + '\')">' + p[1] + (p[0] === 'correcciones' && PENDIENTES ? '<span class="n">' + PENDIENTES + '</span>' : '') + '</button>'; }).join('');
}
function ir(p) {
  PEST = p; pestanas();
  el('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  pedir('/api/fichajes/contador').then(function (d) { PENDIENTES = d.pendientes; pestanas(); }).catch(function () {});
  ({ hoy: verHoy, correcciones: verCorrecciones, registro: verRegistro, horas: verHoras, quien: verQuien })[p]();
}
function fallo(e) { el('cuerpo').innerHTML = '<div class="cargando">' + esc(e.message) + '</div>'; }

// ── Hoy ──
function verHoy() {
  pedir('/api/fichajes/hoy').then(function (d) {
    HOY = d;
    var ps = d.personas.filter(function (p) { return !p.exento; });
    var dentro = ps.filter(function (p) { return p.estado !== 'fuera'; }).length, sin = ps.filter(function (p) { return p.sin_fichar; }).length;
    el('cuerpo').innerHTML = '<p class="nota" style="margin-bottom:10px">' + diaLargo(d.hoy) + ' · ' + d.hora + ' · ' + dentro + ' trabajando' + (sin ? ' · <b style="color:#A32D2D">' + sin + ' sin fichar según su turno</b>' : '') + '</p>' +
      '<div class="caja"><table><thead><tr><th>Persona</th><th>Ahora</th><th>Hoy</th><th>Turno</th><th></th><th></th></tr></thead><tbody>' + ps.map(function (p) {
        var et = [];
        if (p.sin_fichar) et.push('<span class="et mal">Sin fichar</span>');
        if (p.olvido) et.push('<span class="et ojo">Se dejó una jornada abierta</span>');
        if (p.ausente) et.push('<span class="et">Ausencia</span>');
        if (p.correcciones) et.push('<span class="et ojo">Corrección pendiente</span>');
        if (!p.usuario) et.push('<span class="et">Sin usuario</span>'); else if (!p.con_pin) et.push('<span class="et">Sin PIN</span>');
        return '<tr><td>' + esc(nombreBonito(p.nombre)) + '<small>' + esc(p.area) + '</small></td><td style="white-space:nowrap"><span class="punto ' + p.estado + '"></span>' + ESTADO[p.estado] + (p.estado !== 'fuera' && p.desde ? '<small>desde ' + hhmm(p.desde) + '</small>' : '') + '</td>' +
          '<td>' + (p.trabajado ? hm(p.trabajado) + ' h' : '') + '</td><td>' + esc(p.turno || '') + '</td><td>' + et.join('') + '</td>' +
          '<td><button class="btn" onclick="corregir(' + js(p.clave) + ',' + js(d.hoy) + ',' + js(p.nombre) + ')">Corregir</button></td></tr>';
      }).join('') + '</tbody></table></div>' +
      (ps.length ? '' : '<p class="vacio">No hay nadie con ficha.</p>') +
      '<p class="nota" style="margin-top:10px">«Sin fichar» sale cuando su turno del Calendario ya ha empezado y no ha fichado la entrada (no cuenta a quien tiene vacaciones o descanso).</p>';
  }).catch(fallo);
}

// ── Correcciones ──
function verCorrecciones() {
  pedir('/api/fichajes/correcciones').then(function (d) {
    el('cuerpo').innerHTML = '<h2>Pendientes</h2>' + (d.pendientes.map(function (c) {
      return '<div class="tarj"><div class="arriba"><b>' + esc(nombreBonito(c.nombre)) + ' · ' + diaLargo(c.fecha) + '</b><span class="nota">Pedida por ' + esc(c.pedido_por) + '</span></div>' +
        '<p><b>Ahora:</b> ' + (c.eventos.map(function (e) { return FICHAJES[e.tipo] + ' ' + hhmm(e.momento); }).join(' · ') || 'sin fichajes') + '</p>' +
        '<p><b>Pide:</b> ' + esc(resumen(c.cambios, c.eventos)) + '</p><p><b>Motivo:</b> ' + esc(c.motivo) + '</p>' +
        '<div class="acc">' + (c.propia && !esSergio() ? '<span class="nota">Tu propia corrección la revisa Sergio.</span>' :
          '<button class="btn ok" onclick="revisar(' + c.id + ',\'aprobar\')">Aprobar</button><button class="btn no" onclick="revisar(' + c.id + ',\'rechazar\')">Rechazar</button>') + '</div></div>';
    }).join('') || '<p class="vacio">No hay correcciones pendientes.</p>') +
      '<h2>Revisadas</h2>' + (d.revisadas.map(function (c) {
        return '<div class="tarj"><div class="arriba"><b>' + esc(nombreBonito(c.nombre)) + ' · ' + diaLargo(c.fecha) + '</b><span class="et ' + (c.estado === 'aprobada' ? 'bien' : c.estado === 'rechazada' ? 'mal' : '') + '">' + c.estado.charAt(0).toUpperCase() + c.estado.slice(1) + '</span></div>' +
          '<p>' + esc(resumen(c.cambios)) + ' · ' + esc(c.motivo) + '</p><p class="nota">Pedida por ' + esc(c.pedido_por) + (c.revisado_por ? ' · revisada por ' + esc(c.revisado_por) : '') + (c.respuesta ? ' · ' + esc(c.respuesta) : '') + '</p></div>';
      }).join('') || '<p class="vacio">Ninguna todavía.</p>');
  }).catch(fallo);
}
function resumen(c, evs) {
  var p = [];
  (c.anadir || []).forEach(function (x) { p.push('añadir ' + FICHAJES[x.tipo].toLowerCase() + ' ' + hhmm(x.momento)); });
  (c.quitar || []).forEach(function (id) { var e = (evs || []).find(function (x) { return x.id === id; }); p.push('quitar ' + (e ? FICHAJES[e.tipo].toLowerCase() + ' ' + hhmm(e.momento) : 'un fichaje')); });
  var t = p.join(' · ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function revisar(id, que) {
  var respuesta = '';
  if (que === 'rechazar') { respuesta = prompt('¿Por qué la rechazas? (lo verá el trabajador)'); if (!respuesta) return; }
  pedir('/api/fichajes/correcciones/' + id + '/' + que, { respuesta: respuesta }).then(function () { toast(que === 'aprobar' ? 'Corrección aprobada' : 'Corrección rechazada'); ir('correcciones'); }).catch(function (e) { toast(e.message); });
}

// ── Registro del mes ──
function verRegistro() {
  pedir('/api/fichajes/registro?mes=' + MES + (PERSONA ? '&clave=' + encodeURIComponent(PERSONA) : '')).then(function (d) {
    var todos = HOY ? HOY.personas : null;
    var opciones = (todos || d.personas).map(function (p) { return '<option value="' + esc(p.clave) + '"' + (p.clave === PERSONA ? ' selected' : '') + '>' + esc(nombreBonito(p.nombre)) + '</option>'; }).join('');
    el('cuerpo').innerHTML = '<div class="barra"><input type="month" value="' + MES + '" onchange="MES=this.value;verRegistro()"><select onchange="PERSONA=this.value;verRegistro()"><option value="">Todos</option>' + opciones + '</select>' +
      '<a class="btn" href="/api/fichajes/registro?formato=csv&mes=' + MES + (PERSONA ? '&clave=' + encodeURIComponent(PERSONA) : '') + '">Descargar (Excel/CSV)</a></div>' +
      (d.personas.map(function (p) {
        return '<h2>' + esc(nombreBonito(p.nombre)) + ' <span class="nota">· ' + esc(p.area) + ' · ' + hm(p.total) + ' h en el mes' + (p.exento ? ' · no ficha' : '') + '</span></h2>' +
          (p.jornadas.length ? '<div class="caja"><table><thead><tr><th>Día</th><th>Entrada</th><th>Salida</th><th>Pausas</th><th>Trabajado</th><th>Fichajes</th><th></th></tr></thead><tbody>' + p.jornadas.map(function (j) {
            return '<tr><td style="white-space:nowrap">' + diaLargo(j.fecha) + '</td><td>' + hhmm(j.entrada) + '</td><td>' + (j.salida ? hhmm(j.salida) : '—') + '</td><td>' + (j.pausa ? hm(j.pausa) : '') + '</td><td><b>' + hm(j.trabajado) + '</b></td>' +
              '<td>' + j.avisos.map(function (a) { return '<span class="et mal">' + AVISOS[a] + '</span>'; }).join('') + '<small>' + esc(j.detalle.join(' · ')) + '</small>' + (j.correcciones.length ? '<small>Corregido — ' + esc(j.correcciones.join(' · ')) + '</small>' : '') + '</td>' +
              '<td><button class="btn" onclick="corregir(' + js(p.clave) + ',' + js(j.fecha) + ',' + js(p.nombre) + ')">Corregir</button></td></tr>';
          }).join('') + '</tbody></table></div>' : '<p class="nota">Sin fichajes este mes.</p>');
      }).join('') || '<p class="vacio">Nadie ha fichado este mes.</p>') +
      '<p class="nota" style="margin-top:14px">El registro se guarda 4 años y nada se borra: una corrección anula el fichaje malo y deja apuntado quién, cuándo y por qué.</p>';
    if (!HOY) pedir('/api/fichajes/hoy').then(function (h) { HOY = h; if (PEST === 'registro' && !PERSONA) verRegistro(); }).catch(function () {});
  }).catch(fallo);
}

// ── Horas de más ──
function verHoras() {
  pedir('/api/fichajes/horas-de-mas?mes=' + MES).then(function (d) {
    var pend = d.propuestas.filter(function (p) { return !p.decision && !p.sin_cerrar; });
    el('cuerpo').innerHTML = '<div class="barra"><input type="month" value="' + MES + '" onchange="MES=this.value;verHoras()"><span class="nota">' + (d.puede_decidir ? 'Lo que pases a la Bolsa se suma a sus horas.' : 'Las pasa a la Bolsa Sergio.') + '</span></div>' +
      '<div class="caja"><table><thead><tr><th>Día</th><th>Persona</th><th>Trabajado</th><th>Turno</th><th>De más</th><th></th></tr></thead><tbody>' + (d.propuestas.map(function (p) {
        var acc = p.sin_cerrar ? '<span class="et ojo">Falta la salida</span>' : p.decision === 'bolsa' ? '<span class="et bien">En la Bolsa</span> <small>' + esc(p.decidido_por || '') + '</small>' : p.decision === 'descartada' ? '<span class="et">Descartada</span> <small>' + esc(p.decidido_por || '') + '</small>' :
          d.puede_decidir ? '<button class="btn ok" onclick="decidir(' + js(p.clave) + ',' + js(p.fecha) + ',\'bolsa\')">A la Bolsa</button> <button class="btn" onclick="decidir(' + js(p.clave) + ',' + js(p.fecha) + ',\'descartada\')">Descartar</button>' : '<span class="et ojo">Pendiente</span>';
        return '<tr><td style="white-space:nowrap">' + diaLargo(p.fecha) + '</td><td>' + esc(nombreBonito(p.nombre)) + '</td><td>' + (p.trabajado != null ? hm(p.trabajado) : '') + '</td><td>' + (p.turno != null ? hm(p.turno) : '') + '</td><td><b>' + (p.minutos != null ? '+' + hm(p.minutos) : '') + '</b></td><td>' + acc + '</td></tr>';
      }).join('') || '<tr><td colspan="6" class="vacio">Nadie ha hecho horas de más este mes.</td></tr>') + '</tbody></table></div>' +
      (pend.length ? '<p class="nota" style="margin-top:8px">' + pend.length + ' por decidir.</p>' : '') +
      (d.sin_turno.length ? '<p class="nota" style="margin-top:10px"><b>Sin turno en el Calendario</b> (no se pueden calcular): ' + esc(d.sin_turno.map(nombreBonito).join(', ')) + '.</p>' : '') +
      (d.en_el_anio.length ? '<h2>Pasadas a la Bolsa en ' + MES.slice(0, 4) + '</h2><p class="nota">' + d.en_el_anio.map(function (x) { return esc(nombreBonito(x.nombre)) + ': ' + hm(x.minutos) + ' h' + (x.minutos > 80 * 60 ? ' <b style="color:#A32D2D">(más de 80 h)</b>' : ''); }).join(' · ') + '</p><p class="nota">El máximo legal de horas extra es de 80 al año, sin contar las compensadas con descanso en los 4 meses siguientes.</p>' : '');
  }).catch(fallo);
}
function decidir(clave, f, decision) {
  pedir('/api/fichajes/horas-de-mas', { clave: clave, fecha: f, decision: decision }).then(function () { toast(decision === 'bolsa' ? 'Pasadas a la Bolsa' : 'Descartadas'); verHoras(); }).catch(function (e) { toast(e.message); });
}

// ── Quién ficha (solo Sergio) ──
function verQuien() {
  pedir('/api/fichajes/hoy').then(function (d) {
    HOY = d;
    el('cuerpo').innerHTML = '<p class="nota" style="margin-bottom:10px">Ficha todo el que tiene ficha en la Bolsa de horas. Quita aquí a quien no deba fichar. Para fichar (en la tablet o en Mi perfil) cada uno usa el PIN de su usuario de ORUM Central: créalo en Sistema → Usuarios, enlazado a su ficha (para quien solo ficha, rol Trabajador, sin contraseña). El descanso incluido es el que tiene dentro de su turno (30 min si no se cambia).</p>' +
      '<div class="caja"><table><thead><tr><th>Persona</th><th>Usuario y PIN</th><th>Descanso incluido</th><th>Ficha</th></tr></thead><tbody>' + d.personas.map(function (p) {
        return '<tr><td>' + esc(nombreBonito(p.nombre)) + '<small>' + esc(p.area) + '</small></td><td>' + (p.usuario ? esc(p.usuario) + (p.con_pin ? '' : ' <span class="et ojo">sin PIN</span>') : '<span class="et ojo">sin usuario</span>') + '</td>' +
          '<td><select onchange="descanso(' + js(p.clave) + ', this)">' + [0, 15, 20, 30, 45, 60, 90].map(function (m) { return '<option value="' + m + '"' + (m === p.descanso_min ? ' selected' : '') + '>' + (m ? m + ' min' : 'Sin descanso') + '</option>'; }).join('') + '</select></td>' +
          '<td><label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox"' + (p.exento ? '' : ' checked') + ' onchange="exento(' + js(p.clave) + ', !this.checked, this)"> ' + (p.exento ? 'No ficha' : 'Ficha') + '</label></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<h2 style="margin-top:22px">Enlaces de fichaje</h2><p class="nota">Un enlace abre solo el teclado de fichar, sin entrar en ORUM Central. Ponlo en la tablet en modo quiosco. Si se pierde o ya no se usa, anúlalo y deja de funcionar al momento.</p><div id="enlaces" class="nota">Cargando…</div>';
    verEnlaces();
  }).catch(fallo);
}
function verEnlaces() {
  pedir('/api/fichajes/enlaces').then(function (d) {
    el('enlaces').innerHTML = (d.enlaces.length ? '<div class="caja"><table><thead><tr><th>Enlace</th><th>Creado</th><th></th></tr></thead><tbody>' + d.enlaces.map(function (e) {
      return '<tr><td>' + esc(e.nombre) + '</td><td>' + esc(String(e.creado_en).slice(0, 10)) + ' · ' + esc(e.creado_por || '') + '</td><td><button class="btn" style="padding:3px 9px;font-size:12px" onclick="anularEnlace(' + e.id + ',' + js(e.nombre) + ')">Anular</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p>No hay ningún enlace activo.</p>') +
      '<button class="btn pri" style="margin-top:10px" onclick="crearEnlace()">Crear enlace de fichaje</button><div id="enlace-nuevo"></div>';
  }).catch(function (e) { el('enlaces').textContent = e.message; });
}
function crearEnlace() {
  var nombre = prompt('Nombre del enlace (por ejemplo «Tablet nave Monda»):', 'Tablet de la nave');
  if (nombre === null) return;
  pedir('/api/fichajes/enlaces', { nombre: nombre }).then(function (d) {
    var url = location.origin + d.ruta;
    verEnlaces();
    setTimeout(function () {
      el('enlace-nuevo').innerHTML = '<div class="caja" style="margin-top:12px;padding:12px"><b>Enlace creado.</b> Cópialo ahora: por seguridad no se vuelve a mostrar (si lo pierdes, crea otro y anula este).<input readonly value="' + esc(url) + '" style="width:100%;margin:8px 0;padding:8px;font-size:13px" onclick="this.select()"><button class="btn" onclick="copiarEnlace(this)">Copiar</button></div>';
    }, 300);
  }).catch(function (e) { toast(e.message); });
}
function copiarEnlace(b) { var i = b.previousElementSibling; i.select(); try { navigator.clipboard.writeText(i.value); } catch (e) { document.execCommand('copy'); } toast('Copiado'); }
function anularEnlace(id, nombre) {
  if (!confirm('¿Anular el enlace «' + nombre + '»? La tablet que lo use dejará de poder fichar.')) return;
  pedir('/api/fichajes/enlaces/' + id + '/anular', {}).then(function () { toast('Enlace anulado'); verEnlaces(); }).catch(function (e) { toast(e.message); });
}
function descanso(clave, sel) {
  pedir('/api/fichajes/descanso', { clave: clave, minutos: Number(sel.value) }).then(function () { toast('Descanso guardado'); }).catch(function (e) { toast(e.message); verQuien(); });
}
function exento(clave, si, caja) {
  var motivo = '';
  if (si) { motivo = prompt('¿Por qué no ficha? (opcional)') ; if (motivo === null) { caja.checked = true; return; } }
  pedir('/api/fichajes/exentos', { clave: clave, exento: si, motivo: motivo }).then(function () { toast('Guardado'); verQuien(); }).catch(function (e) { toast(e.message); caja.checked = !caja.checked; });
}

// ── Corregir directamente (queda aprobada y el trabajador recibe un aviso) ──
function corregir(clave, f, nombre) {
  C = { clave: clave, fecha: f, nombre: nombre, eventos: [], quitar: [], anadir: [] };
  cargarDia();
}
function cargarDia() {
  pedir('/api/fichajes/dia?clave=' + encodeURIComponent(C.clave) + '&fecha=' + C.fecha).then(function (d) { C.eventos = d.eventos; C.quitar = []; pintarModal(); }).catch(function (e) { toast(e.message); });
}
function pintarModal() {
  var hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  el('modal').innerHTML = '<div class="fondo" onclick="if(event.target===this)cerrar()"><div class="modal"><h3>Corregir fichaje</h3><p class="nota">' + esc(nombreBonito(C.nombre)) + '</p>' +
    '<div class="barra" style="margin-top:10px"><input type="date" value="' + C.fecha + '" max="' + hoy + '" onchange="C.fecha=this.value;cargarDia()"></div>' +
    '<h2 style="margin-top:4px">Fichajes de ese día <span class="nota">(marca los que haya que quitar)</span></h2><div>' + (C.eventos.map(function (e) {
      var q = C.quitar.indexOf(e.id) !== -1;
      return '<label class="ev' + (q ? ' quitado' : '') + '"><input type="checkbox"' + (q ? ' checked' : '') + ' onchange="var i=C.quitar.indexOf(' + e.id + ');if(i<0)C.quitar.push(' + e.id + ');else C.quitar.splice(i,1);pintarModal()"><span>' + FICHAJES[e.tipo] + ' · ' + hhmm(e.momento) + (e.corregido ? ' (corregido)' : '') + '</span></label>';
    }).join('') || '<p class="nota">Sin fichajes ese día.</p>') + '</div>' +
    '<h2>Añadir</h2><div id="filas">' + C.anadir.map(function (x, i) {
      return '<div class="fila"><select onchange="C.anadir[' + i + '].tipo=this.value">' + Object.keys(FICHAJES).map(function (t) { return '<option value="' + t + '"' + (t === x.tipo ? ' selected' : '') + '>' + FICHAJES[t] + '</option>'; }).join('') + '</select>' +
        '<input type="time" value="' + x.hora + '" onchange="C.anadir[' + i + '].hora=this.value"><label title="Ya era el día siguiente (turno de noche)"><input type="checkbox"' + (x.siguiente ? ' checked' : '') + ' onchange="C.anadir[' + i + '].siguiente=this.checked"> +1 día</label>' +
        '<button onclick="C.anadir.splice(' + i + ',1);pintarModal()">×</button></div>';
    }).join('') + '</div><button class="btn" onclick="C.anadir.push({tipo:\'entrada\',hora:\'\',siguiente:false});pintarModal()">+ Añadir un fichaje</button>' +
    '<h2>Motivo (obligatorio)</h2><textarea id="m-motivo" maxlength="500" placeholder="Ej.: olvidó fichar la salida; confirmado con él"></textarea>' +
    '<div class="error" id="m-err"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px"><button class="btn" onclick="cerrar()">Cancelar</button><button class="btn pri" id="m-ok" onclick="guardar()">Guardar corrección</button></div></div></div>';
  if (C.motivo) el('m-motivo').value = C.motivo;
  el('m-motivo').oninput = function () { C.motivo = this.value; };
}
function cerrar() { C = null; el('modal').innerHTML = ''; }
function guardar() {
  var sig = new Date(C.fecha + 'T12:00:00'); sig.setDate(sig.getDate() + 1);
  var sigIso = sig.toLocaleDateString('sv-SE');
  el('m-ok').disabled = true; el('m-err').textContent = '';
  pedir('/api/fichajes/corregir', { clave: C.clave, fecha: C.fecha, quitar: C.quitar, motivo: el('m-motivo').value,
    anadir: C.anadir.map(function (x) { return { tipo: x.tipo, hora: x.hora, fecha: x.siguiente ? sigIso : C.fecha }; }) })
    .then(function () { cerrar(); toast('Corrección guardada'); ir(PEST); })
    .catch(function (e) { el('m-ok').disabled = false; el('m-err').textContent = e.message; });
}
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
