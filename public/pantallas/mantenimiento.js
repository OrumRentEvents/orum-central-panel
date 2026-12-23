// Mantenimiento: la misma pantalla en el panel (sin iframe) y en la página suelta /mantenimiento.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("mantenimiento", "<div class=\"cab\">\n  <div class=\"cab-top\">\n    <button id=\"btn-inicio\" style=\"display:none;\">&lsaquo; Inicio</button>\n    <h1>Mantenimiento</h1>\n    <button id=\"btn-salir\" style=\"display:none;\">Salir</button>\n    <button id=\"btn-recargar\">Recargar</button>\n  </div>\n  <div class=\"act\" id=\"act\">Cargando…</div>\n  <div class=\"tabs\"><button data-vista=\"dia\" class=\"on\">Por día</button><button data-vista=\"7\">Próximos 7 días</button><button data-vista=\"14\">Próximos 14 días</button><button data-vista=\"material\">Por material</button></div>\n</div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>\n<div id=\"toast\"></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Mantenimiento (oct 2026): material de especial cuidado (y todo el chill
// out) que sale en los próximos 15 días, por día o por material. Dos
// casillas por salida: Mantenimiento (Leo / Nourdin) y Responsables
// (Logística). Misma pantalla en la app (/mantenimiento) y en el panel
// (Operaciones → Mantenimiento, con ?embebido=1).
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
var DATOS = null, USUARIO = null, vista = 'dia', diaElegido = null, filtro = '', abiertos = {};
var ICONO_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>';

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 1600); }
function isoDia(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function sumarDias(iso, n) { var p = iso.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return isoDia(d); }
function corta(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
function hora(ts) { return ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }

// ── Entrada: sesión de la app o del panel, o la llave del dispositivo ──
function entrar() {
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return arrancar(d.usuario);
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return irALaApp();
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) arrancar(r.usuario); else irALaApp(); }).catch(irALaApp);
  });
}
function irALaApp() { location.replace(EMBEBIDO ? '/' : '/movil'); }
function arrancar(u) {
  USUARIO = u;
  var soloMant = u.rol === 'Mantenimiento';
  if (soloMant && !EMBEBIDO && window.barraTablet) barraTablet('mantenimiento');
  else if (window.quitarBarraTablet) quitarBarraTablet();
  document.getElementById('btn-inicio').style.display = EMBEBIDO || soloMant ? 'none' : '';
  document.getElementById('btn-salir').style.display = soloMant && !EMBEBIDO ? '' : 'none';
  // Botón Chat (public/chat-boton.js): solo si el usuario tiene algún chat
  if (window.ponerBotonChat) ponerBotonChat(document.querySelector('.cab-top'), { antesDe: document.getElementById('btn-salir') });
  // Botón «?» de la Ayuda (en el panel ya está en el menú)
  if (!EMBEBIDO) {
    var ayuda = document.createElement('button');
    ayuda.textContent = '?'; ayuda.title = 'Ayuda';
    ayuda.onclick = function () { location.href = '/ayuda?pantalla=Mantenimiento&volver=' + encodeURIComponent('/mantenimiento'); };
    document.querySelector('.cab-top').insertBefore(ayuda, document.getElementById('btn-recargar'));
  }
  // Botón "⚠" en cada salida para registrar una incidencia de ese proyecto
  if (window.prepararIncidencias) prepararIncidencias(function (ok) { if (ok) pintar(); });
  // Avisos de cambios en proyectos con el botón «Visto» (public/avisos-banda.js)
  if (window.ponerBandaAvisos) ponerBandaAvisos(document.getElementById('cuerpo'));
  cargar();
}
function cargar(silencioso) {
  if (!silencioso) document.getElementById('cuerpo').innerHTML = '<div class="cargando">Cargando…</div>';
  return fetch('/api/mantenimiento?t=' + Date.now()).then(function (r) {
    if (r.status === 401) { location.reload(); return new Promise(function () {}); }
    return r.json();
  }).then(function (d) {
    if (d.error) throw new Error(d.error);
    DATOS = d;
    document.getElementById('act').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) + ' · próximos 15 días';
    if (!silencioso || !document.activeElement.matches('input')) pintar();
  }).catch(function (e) { if (!silencioso) document.getElementById('cuerpo').innerHTML = '<div class="cargando">Error: ' + esc(e.message) + '</div>'; });
}

// ── Casillas ──
function casilla(s, tipo) {
  var on = tipo === 'mantenimiento' ? s.revisado : s.resp_revisado;
  var por = tipo === 'mantenimiento' ? s.revisado_por : s.resp_por;
  var puede = DATOS.permisos && DATOS.permisos[tipo];
  var et = tipo === 'mantenimiento' ? 'Mant.' : 'Resp.';
  var titulo = (tipo === 'mantenimiento' ? 'Mantenimiento' : 'Responsables') + (on ? ': ' + (por || '') + ' ' + hora(tipo === 'mantenimiento' ? s.revisado_ts : s.resp_ts) : ': pendiente');
  return '<button class="chk' + (on ? ' on' : '') + (puede ? '' : ' solo-ver') + '"' + (puede ? ' data-clave="' + esc(s.clave) + '" data-tipo="' + tipo + '"' : '') + ' title="' + esc(titulo) + '">' +
    '<span class="caja">' + ICONO_CHECK + '</span><span class="et">' + et + '</span>' + (on && por ? '<span class="quien">' + esc(String(por).split(' ')[0]) + '</span>' : '') + '</button>';
}
function todasLasSalidas() {
  var out = [];
  (DATOS.tipos || []).forEach(function (t) { t.salidas.forEach(function (s) { s.tipo = t.tipo; out.push(s); }); });
  return out;
}
function marcar(btn) {
  if (btn.classList.contains('guardando')) return;
  var clave = btn.getAttribute('data-clave'), tipo = btn.getAttribute('data-tipo');
  var s = todasLasSalidas().filter(function (x) { return x.clave === clave; })[0];
  if (!s) return;
  var marcado = !btn.classList.contains('on');
  btn.classList.add('guardando');
  fetch('/api/mantenimiento/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: clave, proyecto_id: s.proyecto_id, articulo: s.articulo, tipo: tipo, marcado: marcado }) })
    .then(function (r) { return r.json().then(function (d) { d._ok = r.ok; return d; }); })
    .then(function (d) {
      btn.classList.remove('guardando');
      if (!d._ok || d.error) { toast(d.error || 'No se ha podido guardar'); return; }
      if (tipo === 'mantenimiento') { s.revisado = marcado; s.revisado_por = d.por; s.revisado_ts = d.ts; }
      else { s.resp_revisado = marcado; s.resp_por = d.por; s.resp_ts = d.ts; }
      pintar();
      toast(marcado ? 'Verificado' : 'Desmarcado');
    }).catch(function () { btn.classList.remove('guardando'); toast('Sin conexión'); });
}
function filaSalida(s, conArticulo) {
  var todo = s.revisado && s.resp_revisado;
  var info = conArticulo
    ? '<div class="t">' + esc(s.articulo) + '</div><div class="s">#' + esc(s.proyecto_numero) + ' ' + esc(s.cliente || '') + (s.entrega_hora ? ' · ' + esc(s.entrega_hora) : '') + (s.localizacion ? ' · ' + esc(s.localizacion) : '') + '</div>'
    : '<div class="t">#' + esc(s.proyecto_numero) + ' ' + esc(s.cliente || '') + '</div><div class="s">' + corta(s.dia) + (s.entrega_hora ? ' ' + esc(s.entrega_hora) : '') + (s.localizacion ? ' · ' + esc(s.localizacion) : '') + '</div>';
  var inc = window.INCIDENCIAS_OK ? '<button class="inc-btn" title="Registrar una incidencia de este proyecto" onclick="nuevaIncidencia({ proyecto: ' + (parseInt(s.proyecto_numero) || 0) + ', origen: &quot;mantenimiento&quot; })">&#9888;</button>' : '';
  return '<div class="fila' + (todo ? ' todo' : '') + '"><div class="info">' + info + '</div><span class="cant">x' + s.cantidad + '</span>' + inc + '<div class="checks">' + casilla(s, 'mantenimiento') + casilla(s, 'responsables') + '</div></div>';
}
function coincide(s) { return !filtro || (s.tipo + ' ' + s.articulo + ' ' + s.cliente + ' ' + s.proyecto_numero + ' ' + (s.localizacion || '')).toLowerCase().indexOf(filtro) !== -1; }
function contadores(lista) {
  var m = lista.filter(function (s) { return s.revisado; }).length, r = lista.filter(function (s) { return s.resp_revisado; }).length;
  return '<span>Mant. <span class="' + (m === lista.length ? 'ok' : 'pend') + '">' + m + '/' + lista.length + '</span> · Resp. <span class="' + (r === lista.length ? 'ok' : 'pend') + '">' + r + '/' + lista.length + '</span></span>';
}

// ── Vistas ──
function pintar() {
  if (!DATOS) return;
  var html = '<input class="buscar" id="buscar" placeholder="Buscar material, cliente o nº de proyecto…" value="' + esc(filtro) + '" autocomplete="off">';
  html += vista === 'dia' ? vistaDia() : vista === 'material' ? vistaMaterial() : vistaRango(+vista);
  document.getElementById('cuerpo').innerHTML = html;
  var b = document.getElementById('buscar');
  b.oninput = function () { filtro = b.value.trim().toLowerCase(); var pos = b.selectionStart; pintar(); var b2 = document.getElementById('buscar'); b2.focus(); b2.setSelectionRange(pos, pos); };
  var di = document.getElementById('dia-input');
  if (di) di.onchange = function () { if (di.value) { diaElegido = di.value; pintar(); } };
}
function vistaDia() {
  var hoy = isoDia(new Date());
  if (!diaElegido) diaElegido = sumarDias(hoy, 1);
  var p = diaElegido.split('-'), nombre = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  var h = '<div class="dia-barra"><button data-dia="-1" aria-label="Día anterior">‹</button><input type="date" id="dia-input" value="' + diaElegido + '" min="' + hoy + '" max="' + sumarDias(hoy, 15) + '"><button data-dia="1" aria-label="Día siguiente">›</button></div>';
  h += '<div class="rapidos">' + [['Hoy', hoy], ['Mañana', sumarDias(hoy, 1)], ['Pasado mañana', sumarDias(hoy, 2)]].map(function (x) { return '<button data-ir="' + x[1] + '"' + (x[1] === diaElegido ? ' class="on"' : '') + '>' + x[0] + '</button>'; }).join('') + '</div>';
  h += '<div class="dia-tit">' + nombre.charAt(0).toUpperCase() + nombre.slice(1) + '</div>';
  var del = todasLasSalidas().filter(function (s) { return s.dia === diaElegido && coincide(s); });
  if (!del.length) return h + '<div class="cargando">' + (filtro ? 'Nada coincide ese día' : 'Ese día no sale material de mantenimiento') + '</div>';
  h += '<div class="resumen">' + contadores(del) + '</div>';
  var porTipo = {};
  del.forEach(function (s) { (porTipo[s.tipo] = porTipo[s.tipo] || []).push(s); });
  Object.keys(porTipo).sort().forEach(function (t) {
    var lista = porTipo[t].sort(function (a, b) { return (a.entrega_hora || '').localeCompare(b.entrega_hora || '') || a.articulo.localeCompare(b.articulo); });
    h += '<div class="grupo"><div class="grupo-cab"><b>' + esc(t) + '</b>' + contadores(lista) + '</div>' + lista.map(function (s) { return filaSalida(s, true); }).join('') + '</div>';
  });
  return h;
}
// Próximos 7 / 14 días: todo lo que sale de hoy en adelante, día a día.
function vistaRango(n) {
  var hoy = isoDia(new Date()), hasta = sumarDias(hoy, n - 1);
  var lista = todasLasSalidas().filter(function (s) { return s.dia >= hoy && s.dia <= hasta && coincide(s); });
  if (!lista.length) return '<div class="cargando">' + (filtro ? 'Nada coincide con la búsqueda' : 'No sale material de mantenimiento en los próximos ' + n + ' días') + '</div>';
  var h = '<div class="resumen">' + contadores(lista) + '</div>';
  var porDia = {};
  lista.forEach(function (s) { (porDia[s.dia] = porDia[s.dia] || []).push(s); });
  Object.keys(porDia).sort().forEach(function (d) {
    var p = d.split('-'), nombre = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    var del = porDia[d].sort(function (a, b) { return a.tipo.localeCompare(b.tipo) || (a.entrega_hora || '').localeCompare(b.entrega_hora || '') || a.articulo.localeCompare(b.articulo); });
    h += '<div class="grupo"><div class="grupo-cab"><b>' + (d === hoy ? 'Hoy · ' : '') + nombre.charAt(0).toUpperCase() + nombre.slice(1) + '</b>' + contadores(del) + '</div>' + del.map(function (s) { return filaSalida(s, true); }).join('') + '</div>';
  });
  return h;
}
function vistaMaterial() {
  var h = '', hay = false;
  (DATOS.tipos || []).forEach(function (t) {
    var lista = t.salidas.filter(coincide);
    if (!lista.length) return;
    hay = true;
    var abierto = filtro || abiertos[t.tipo];
    h += '<div class="grupo"><div class="grupo-cab" data-grupo="' + esc(t.tipo) + '"><b>' + esc(t.tipo) + ' <span>' + (abierto ? '▾' : '▸') + '</span></b>' + contadores(lista) + '</div><div class="grupo-cuerpo' + (abierto ? '' : ' cerrado') + '">';
    var porArt = {};
    lista.forEach(function (s) { (porArt[s.articulo] = porArt[s.articulo] || []).push(s); });
    Object.keys(porArt).sort().forEach(function (a) {
      var ss = porArt[a].sort(function (x, y) { return (x.dia || '').localeCompare(y.dia || ''); });
      var total = ss.reduce(function (n, s) { return n + (Number(s.cantidad) || 0); }, 0);
      h += '<div class="art-tit"><span>' + esc(a) + '</span><span>' + total + '</span></div>' + ss.map(function (s) { return filaSalida(s, false); }).join('');
    });
    h += '</div></div>';
  });
  return hay ? h : '<div class="cargando">' + (filtro ? 'Nada coincide con la búsqueda' : 'No sale material de mantenimiento en los próximos 15 días') + '</div>';
}

document.addEventListener('click', function (e) {
  var c = e.target.closest('[data-clave]');
  if (c) { marcar(c); return; }
  var f = e.target.closest('[data-dia]');
  if (f) { diaElegido = sumarDias(diaElegido, +f.getAttribute('data-dia')); pintar(); return; }
  var r = e.target.closest('[data-ir]');
  if (r) { diaElegido = r.getAttribute('data-ir'); pintar(); return; }
  var g = e.target.closest('[data-grupo]');
  if (g) { var t = g.getAttribute('data-grupo'); abiertos[t] = !abiertos[t]; pintar(); return; }
  var v = e.target.closest('[data-vista]');
  if (v) { vista = v.getAttribute('data-vista'); document.querySelectorAll('[data-vista]').forEach(function (x) { x.classList.toggle('on', x === v); }); pintar(); }
});
document.getElementById('btn-recargar').onclick = function () { cargar(); };
document.getElementById('btn-inicio').onclick = function () { location.href = '/movil'; };
document.getElementById('btn-salir').onclick = function () {
  if (!confirm('¿Salir? Tendrás que volver a teclear tu PIN.')) return;
  var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; localStorage.removeItem('orum_movil_dispositivo'); } catch (e) {}
  fetch('/api/movil/salir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) }).catch(function () {}).then(function () { location.href = '/movil'; });
};
// Se actualiza solo cada minuto (lo que marquen los demás) si la pantalla está a la vista
setInterval(function () { if (USUARIO && !document.hidden) cargar(true); }, 60000);
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
