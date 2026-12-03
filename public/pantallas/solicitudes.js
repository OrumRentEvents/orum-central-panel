// Solicitudes del personal: la misma pantalla en el panel (sin iframe) y en la página suelta /solicitudes.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("solicitudes", "<div class=\"cab\" id=\"cab\"><button id=\"btn-volver\">&lsaquo; Inicio</button><h1>Solicitudes del personal</h1><button onclick=\"cargar()\">Actualizar</button></div>\n<div class=\"cuerpo\" id=\"cuerpo\"><div class=\"cargando\">Cargando…</div></div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Solicitudes del personal (dic 2026): solo Sergio. Misma pantalla en la app
// (/solicitudes) y en el panel (?embebido=1). API en lib/trabajador.js.
var EMBEBIDO = PARAMS_PANTALLA.get('embebido') === '1';
var D = null;
var TIPOS = { vacaciones: 'Vacaciones', descanso: 'Descanso', permiso: 'Permiso' };
var ESTADOS = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada', anulada: 'Anulada' };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function num(n) { return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 }); }
function fecha(s) { return s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4); }
function nombreBonito(n) { return String(n || '').toLowerCase().replace(/\s+,/g, ',').replace(/(^|[\s,.-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
function resumen(s) { return '<b>' + TIPOS[s.tipo] + '</b> · ' + (s.fecha_inicio === s.fecha_fin ? fecha(s.fecha_inicio) : fecha(s.fecha_inicio) + ' al ' + fecha(s.fecha_fin)) + ' · ' + (s.dias === 0.5 ? 'medio día' : num(s.dias) + (s.dias === 1 ? ' día' : ' días')); }
function pedir(url, cuerpo) {
  return fetch(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || ('Error ' + r.status)); return d; }); });
}
function entrar() {
  if (EMBEBIDO) document.getElementById('cab').classList.add('oculto');
  document.getElementById('btn-volver').onclick = function () { location.href = '/movil'; };
  fetch('/api/sesion').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
    if (d && d.usuario) return cargar();
    var llave = ''; try { llave = localStorage.getItem('orum_movil_dispositivo') || ''; } catch (e) {}
    if (!llave) return location.replace(EMBEBIDO ? '/' : '/movil');
    fetch('/api/movil/dispositivo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dispositivo: llave }) })
      .then(function (r) { return r.json(); }).then(function (r) { if (r.ok) cargar(); else location.replace('/movil'); })
      .catch(function () { location.replace('/movil'); });
  });
}
function cargar() {
  return pedir('/api/trabajador/solicitudes').then(function (d) { D = d; pintar(); })
    .catch(function (e) { document.getElementById('cuerpo').innerHTML = '<div class="cargando">' + esc(e.message) + '</div>'; });
}
function pintar() {
  document.getElementById('cuerpo').innerHTML =
    '<h2>Por revisar</h2>' + (D.pendientes.map(pendiente).join('') || '<p class="vacio">No hay nada por revisar.</p>') +
    '<h2>Revisadas</h2>' + (D.revisadas.map(revisada).join('') || '<p class="vacio">Todavía no hay ninguna.</p>');
  try { if (EMBEBIDO && window.parent.actualizarContadorSolicitudes) window.parent.actualizarContadorSolicitudes(); } catch (e) {}
}
function cabecera(s, pie) { return '<div class="arriba"><div><b>' + esc(nombreBonito(s.nombre)) + '</b>' + (s.area ? '<small>' + esc(s.area) + '</small>' : '') + '</div>' + (pie || '') + '</div><p>' + resumen(s) + '</p>' + (s.nota ? '<p class="gris">' + esc(s.nota) + '</p>' : ''); }
function pendiente(s) {
  var queda = s.saldos && (s.tipo === 'vacaciones' ? s.saldos.vac_pendientes : s.tipo === 'descanso' ? s.saldos.descanso : null);
  var h = '<div class="sol" id="s-' + s.id + '">' + cabecera(s);
  if (queda != null) h += queda < s.dias ? '<p class="ojo">Le quedan ' + num(queda) + ': con esto pasaría a ' + num(queda - s.dias) + '. Comprueba que su saldo está al día en la Bolsa.</p>' : '<p class="gris">Le quedan ' + num(queda) + '; con esto, ' + num(queda - s.dias) + '.</p>';
  if (s.ausentes.length) h += '<p class="ojo">También faltan esos días: ' + s.ausentes.map(function (n) { return esc(nombreBonito(n)); }).join('; ') + '</p>';
  return h + '<textarea id="r-' + s.id + '" maxlength="500" placeholder="Respuesta (obligatoria si rechazas)" aria-label="Respuesta"></textarea><div class="error" id="e-' + s.id + '"></div>' +
    '<div class="acc"><button class="si" onclick="accion(' + s.id + ',\'aprobar\')">Aprobar</button><button onclick="accion(' + s.id + ',\'rechazar\')">Rechazar</button></div></div>';
}
function revisada(s) {
  return '<div class="sol">' + cabecera(s, '<span class="est ' + s.estado + '">' + ESTADOS[s.estado] + '</span>') +
    '<p class="gris">' + (s.revisado_por ? esc(s.revisado_por) + (s.revisado_en ? ' · ' + new Date(s.revisado_en).toLocaleDateString('es-ES') : '') : '') + (s.respuesta ? ' · «' + esc(s.respuesta) + '»' : '') + '</p>' +
    (s.estado === 'aprobada' ? '<button class="anular" onclick="anular(' + s.id + ')">Anular</button>' : '') + '</div>';
}
function accion(id, que) {
  var caja = document.getElementById('s-' + id), botones = caja.querySelectorAll('button');
  [].forEach.call(botones, function (b) { b.disabled = true; });
  pedir('/api/trabajador/solicitudes/' + id + '/' + que, { respuesta: document.getElementById('r-' + id).value }).then(cargar)
    .catch(function (e) { [].forEach.call(botones, function (b) { b.disabled = false; }); document.getElementById('e-' + id).textContent = e.message; });
}
function anular(id) {
  if (!confirm('¿Anular esta solicitud aprobada? Los días vuelven a su saldo y deja de salir en el Calendario y en Rutas.')) return;
  pedir('/api/trabajador/solicitudes/' + id + '/anular', {}).then(cargar).catch(function (e) { alert(e.message); });
}
entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
