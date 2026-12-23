// Chat: la misma pantalla en el panel (sin iframe) y en la página suelta /chat.
// Es el código de siempre de la página; public/pantallas.js le da un «document»
// limitado a su contenedor y liga los onclick="…" a estas funciones.
ORUMPantallas.definir("chat", "<div class=\"cab\">\n  <div class=\"cab-top\">\n    <button class=\"volver oculto\" id=\"btn-volver\">&lsaquo; Volver</button>\n    <h1 id=\"titulo\">Chat</h1>\n    <button class=\"avisos oculto\" id=\"btn-avisos\"></button>\n  </div>\n  <div class=\"panel-avisos oculto\" id=\"panel-avisos\"></div>\n  <div class=\"canales oculto\" id=\"canales\"></div>\n</div>\n<div class=\"lista\" id=\"lista\"><div class=\"cargando\">Cargando…</div></div>\n<div class=\"escribir oculto\" id=\"escribir\">\n  <div class=\"respondiendo oculto\" id=\"respondiendo\"></div>\n  <div class=\"previa oculto\" id=\"previa\"></div>\n  <div class=\"fila\">\n    <button class=\"btn-red btn-foto\" id=\"btn-foto\" aria-label=\"Mandar foto\"><svg viewBox=\"0 0 24 24\"><path d=\"M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z\"/><circle cx=\"12\" cy=\"13\" r=\"4\"/></svg></button>\n    <textarea id=\"texto\" rows=\"1\" placeholder=\"Escribe un mensaje…\"></textarea>\n    <button class=\"btn-red btn-enviar\" id=\"btn-enviar\" aria-label=\"Enviar\"><svg viewBox=\"0 0 24 24\"><path d=\"M22 2 11 13\"/><path d=\"M22 2 15 22l-4-9-9-4 20-7z\"/></svg></button>\n  </div>\n  <div class=\"error\" id=\"error\"></div>\n</div>\n<input type=\"file\" id=\"in-foto\" accept=\"image/*\" class=\"oculto\">\n<div class=\"hilo-panel oculto\" id=\"hilo-panel\">\n  <div class=\"hilo-cab\"><button class=\"hilo-cerrar\" id=\"hilo-cerrar\" aria-label=\"Cerrar el hilo\">&lsaquo;</button><div><b>Hilo</b><span id=\"hilo-sub\"></span></div></div>\n  <div class=\"lista\" id=\"hilo-lista\"></div>\n  <div class=\"escribir\">\n    <div class=\"respondiendo oculto\" id=\"hilo-respondiendo\"></div>\n    <div class=\"fila\"><textarea id=\"hilo-texto\" rows=\"1\" placeholder=\"Responder en el hilo…\"></textarea><button class=\"btn-red btn-enviar\" id=\"hilo-enviar\" aria-label=\"Enviar\"><svg viewBox=\"0 0 24 24\"><path d=\"M22 2 11 13\"/><path d=\"M22 2 15 22l-4-9-9-4 20-7z\"/></svg></button></div>\n    <div class=\"error\" id=\"hilo-error\"></div>\n  </div>\n</div>", function (raiz, document, setInterval, PARAMS_PANTALLA, OPCIONES, CAPA) {
// Chat por departamento (oct 2026): Office, Lavandería, Mantenimiento y Comercial (nov 2026).
// Misma pantalla en la app (/chat), en las tablets (botón Chat de
// Preparación y Mantenimiento) y en el panel (?embebido=1). API en
// lib/chat.js. Los mensajes no se editan; solo Sergio los borra. Dic 2026: aspecto
// de WhatsApp, 👍 «entendido» con quién lo ha dado, responder citando y hilos.
var PARAMS = PARAMS_PANTALLA;
var EMBEBIDO = PARAMS.get('embebido') === '1';
var REACCIONES = ['👍', '❤️', '😂', '👏', '✅', '😮'];
var USUARIO = null, CANALES = [], canal = null, MENSAJES = [], hayMas = false, foto = null, enviando = false;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function hora(ts) { return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }
function diaDe(ts) { var d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function textoDia(ts) {
  var d = new Date(ts), hoy = new Date(), ayer = new Date(); ayer.setDate(hoy.getDate() - 1);
  if (diaDe(d) === diaDe(hoy)) return 'Hoy';
  if (diaDe(d) === diaDe(ayer)) return 'Ayer';
  var t = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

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
  var volver = PARAMS.get('volver');
  if (!EMBEBIDO) {
    var b = document.getElementById('btn-volver');
    b.classList.remove('oculto');
    b.onclick = function () { location.href = volver && volver.charAt(0) === '/' ? volver : '/movil'; };
  }
  cargarCanales(true).then(prepararAvisos);
  conectarEventos();
}
function cargarCanales(primeraVez) {
  return fetch('/api/chat/canales').then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) throw new Error(d.error);
    CANALES = d.canales || [];
    if (!CANALES.length) { document.getElementById('lista').innerHTML = '<div class="vacio">No tienes ningún chat.</div>'; return; }
    if (primeraVez) {
      var pedido = PARAMS.get('canal');
      abrirCanal(CANALES.some(function (c) { return c.id === pedido; }) ? pedido : CANALES[0].id);
    } else pintarCanales();
  }).catch(function (e) { if (primeraVez) document.getElementById('lista').innerHTML = '<div class="vacio">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function pintarCanales() {
  var cont = document.getElementById('canales');
  cont.classList.toggle('oculto', CANALES.length < 2);
  cont.innerHTML = CANALES.map(function (c) {
    return '<button data-canal="' + c.id + '"' + (c.id === canal ? ' class="on"' : '') + '>' + esc(c.nombre) + (c.sin_leer && c.id !== canal ? '<span class="badge">' + c.sin_leer + '</span>' : '') + '</button>';
  }).join('');
  var actual = CANALES.filter(function (c) { return c.id === canal; })[0];
  document.getElementById('titulo').textContent = CANALES.length < 2 && actual ? 'Chat · ' + actual.nombre : 'Chat';
}
document.getElementById('canales').addEventListener('click', function (e) {
  var b = e.target.closest('[data-canal]');
  if (b && b.getAttribute('data-canal') !== canal) abrirCanal(b.getAttribute('data-canal'));
});

// ── Mensajes ──
function abrirCanal(id) {
  canal = id; MENSAJES = []; quitarFoto(); RESP = null; pintarRespondiendo(false); cerrarHilo();
  CANALES.forEach(function (c) { if (c.id === id) c.sin_leer = 0; });
  pintarCanales();
  document.getElementById('escribir').classList.remove('oculto');
  document.getElementById('lista').innerHTML = '<div class="cargando">Cargando…</div>';
  fetch('/api/chat/' + id + '/mensajes').then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) throw new Error(d.error);
    if (canal !== id) return;
    MENSAJES = d.mensajes; hayMas = d.hay_mas;
    pintarMensajes(true);
    marcarLeido();
  }).catch(function (e) { document.getElementById('lista').innerHTML = '<div class="vacio">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function cargarAnteriores() {
  if (!MENSAJES.length) return;
  var lista = document.getElementById('lista'), alto = lista.scrollHeight;
  fetch('/api/chat/' + canal + '/mensajes?antes=' + MENSAJES[0].id).then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) return;
    MENSAJES = d.mensajes.concat(MENSAJES); hayMas = d.hay_mas;
    pintarMensajes(false);
    lista.scrollTop = lista.scrollHeight - alto;
  });
}
// Burbujas como WhatsApp (dic 2026): lo mío a la derecha en verde, lo de los demás
// a la izquierda con el nombre; la hora dentro de la burbuja. Debajo, los 👍 y
// «💬 N respuestas» si el mensaje tiene hilo. Arriba, el mensaje que cita.
function htmlMensaje(m, anterior, enHilo) {
  var mio = USUARIO && m.usuario === USUARIO.usuario;
  var seguido = anterior && anterior.usuario === m.usuario && diaDe(anterior.creado_en) === diaDe(m.creado_en) && (new Date(m.creado_en) - new Date(anterior.creado_en)) < 5 * 60000;
  var v = m.vistos || [], yo = USUARIO && v.some(function (x) { return x.usuario === USUARIO.usuario; });
  var h = '<div class="msg' + (mio ? ' mio' : '') + (seguido ? ' seguido' : '') + '" data-msg="' + m.id + '">' +
    '<div class="burbuja">' +
    (mio || seguido ? '' : '<div class="quien">' + esc(m.nombre) + '</div>') +
    (enHilo && HILO && m.responde_a === HILO.raiz.id ? '' : htmlCita(m)) + // en el hilo no se repite la cita del primer mensaje
    (m.foto ? '<img src="/api/chat/foto/' + m.id + '" alt="Foto" loading="lazy" data-foto="' + m.id + '">' : '') +
    '<div class="txt">' + (m.texto ? esc(m.texto) : '') + '<span class="hora">' + hora(m.creado_en) + '</span></div>' +
    '</div>' +
    // En el ordenador, al pasar el ratón; en el móvil, manteniendo pulsado el mensaje
    '<div class="acciones">' +
      (mio ? '' : '<button data-ok="' + m.id + '" class="' + (yo ? 'on' : '') + '" title="' + (yo ? 'Quitar mi reacción' : 'Entendido 👍') + '">👍</button>') +
      '<button data-resp="' + m.id + '" title="Responder">↩</button>' +
      (puedeBorrar() ? '<button data-borrar="' + m.id + '" title="Eliminar este mensaje">🗑</button>' : '') +
    '</div>';
  var bajo = '';
  REACCIONES.forEach(function (em) {
    var de = v.filter(function (x) { return (x.emoji || '👍') === em; });
    if (!de.length) return;
    var mia = USUARIO && de.some(function (x) { return x.usuario === USUARIO.usuario; });
    bajo += '<button class="reac' + (mia ? ' on' : '') + '" data-quienes="' + m.id + '" title="Quién ha reaccionado">' + em + ' ' + (de.length <= 2 ? de.map(function (x) { return esc(primerNombre(x)); }).join(', ') : de.length) + '</button>';
  });
  if (!enHilo && m.respuestas) bajo += '<button class="b-hilo" data-hilo="' + m.id + '">💬 ' + m.respuestas + (m.respuestas === 1 ? ' respuesta' : ' respuestas') + '</button>';
  if (!mio) bajo += '<button class="b-mas" data-menu="' + m.id + '" aria-label="Reaccionar o responder">🙂 ＋</button>';
  if (bajo) h += '<div class="bajo">' + bajo + '</div>';
  if (v.length) h += '<div class="quienes oculto" id="quienes-' + (enHilo ? 'h' : '') + m.id + '">' + v.map(function (x) { return '<span>' + (x.emoji || '👍') + ' ' + esc(x.nombre || x.usuario) + (x.creado_en ? ' · ' + hora(x.creado_en) : '') + '</span>'; }).join('') + '</div>';
  return h + '</div>';
}
function primerNombre(x) { return String(x.nombre || x.usuario).split(' ')[0]; }
function htmlCita(m) {
  if (!m.responde_a) return '';
  var c = m.cita;
  if (!c) return '<div class="cita borrada">Mensaje eliminado</div>';
  var de = USUARIO && c.usuario === USUARIO.usuario ? 'Tú' : c.nombre;
  return '<button class="cita" data-ir="' + c.id + '"><b>' + esc(de) + '</b><span>' + (c.texto ? esc(c.texto) : c.foto ? '📷 Foto' : '') + '</span></button>';
}
// Cambia los 👍 de un mensaje (en la lista y en el hilo abierto)
function ponerVistos(id, vistos) {
  var cambiado = false;
  MENSAJES.forEach(function (x) { if (x.id === id) { x.vistos = vistos; cambiado = true; } });
  if (cambiado) { var abajo = cercaDelFinal(); pintarMensajes(false); if (abajo) bajarAlFinal(); }
  if (HILO && [HILO.raiz].concat(HILO.mensajes).some(function (x) { if (x.id === id) { x.vistos = vistos; return true; } })) pintarHilo(false);
}
function darOk(id, b, emoji) {
  emoji = emoji || '👍';
  cerrarMenu();
  var m = buscarMensaje(id);
  if (!m || !USUARIO) return;
  // Se pinta al momento y después se confirma con el servidor
  var antes = m.vistos || [];
  var mia = antes.filter(function (x) { return x.usuario === USUARIO.usuario; })[0];
  var despues = antes.filter(function (x) { return x.usuario !== USUARIO.usuario; });
  if (!mia || (mia.emoji || '👍') !== emoji) despues.push({ usuario: USUARIO.usuario, nombre: USUARIO.nombre || USUARIO.usuario, creado_en: new Date().toISOString(), emoji: emoji });
  ponerVistos(id, despues);
  fetch('/api/chat/mensajes/' + id + '/visto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emoji: emoji }) }).then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) throw new Error(d.error);
    ponerVistos(id, d.vistos || []);
  }).catch(function (e) { ponerVistos(id, antes); alert(e.message); });
}
function buscarMensaje(id) {
  return MENSAJES.concat(HILO ? [HILO.raiz].concat(HILO.mensajes) : []).filter(function (x) { return x.id === id; })[0];
}
// Clics en los mensajes (lista y hilo)
document.addEventListener('click', function (e) {
  var b;
  if ((b = e.target.closest('[data-ok]'))) return darOk(Number(b.getAttribute('data-ok')), b, b.getAttribute('data-emoji'));
  if ((b = e.target.closest('[data-menu]'))) return abrirMenu(Number(b.getAttribute('data-menu')), !!e.target.closest('#hilo-panel'));
  if ((b = e.target.closest('[data-resp]'))) { cerrarMenu(); return responderA(buscarMensaje(Number(b.getAttribute('data-resp'))), !!e.target.closest('#hilo-panel')); }
  if ((b = e.target.closest('[data-hilo]'))) { cerrarMenu(); return abrirHilo(Number(b.getAttribute('data-hilo'))); }
  if ((b = e.target.closest('[data-quienes]'))) {
    var q = b.closest('.msg').querySelector('.quienes');
    if (q) q.classList.toggle('oculto');
    return;
  }
  if ((b = e.target.closest('[data-ir]'))) return irAMensaje(Number(b.getAttribute('data-ir')), !!e.target.closest('#hilo-panel'));
});
// Al tocar una cita: se va al mensaje citado y se resalta; si no está cargado, se abre su hilo
function irAMensaje(id, enHilo) {
  var cont = document.getElementById(enHilo ? 'hilo-lista' : 'lista');
  var el = cont.querySelector('[data-msg="' + id + '"]');
  if (!el) return abrirHilo(id);
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('resaltado'); void el.offsetWidth; el.classList.add('resaltado');
}

// ── Menú de un mensaje en el móvil: mantener pulsado ──
var pulsando = null;
document.addEventListener('touchstart', function (e) {
  var msg = e.target.closest('.msg');
  if (!msg || e.target.closest('button, img')) return;
  var x = e.touches[0].clientX, y = e.touches[0].clientY;
  pulsando = { t: setTimeout(function () { pulsando = null; abrirMenu(Number(msg.getAttribute('data-msg')), !!msg.closest('#hilo-panel')); }, 450), x: x, y: y };
}, { passive: true });
function soltar() { if (pulsando) { clearTimeout(pulsando.t); pulsando = null; } }
document.addEventListener('touchend', soltar);
document.addEventListener('touchmove', function (e) { if (pulsando && (Math.abs(e.touches[0].clientX - pulsando.x) > 10 || Math.abs(e.touches[0].clientY - pulsando.y) > 10)) soltar(); }, { passive: true });
function abrirMenu(id, enHilo) {
  var m = buscarMensaje(id);
  if (!m) return;
  cerrarMenu();
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
  var mio = USUARIO && m.usuario === USUARIO.usuario;
  var yo = USUARIO && (m.vistos || []).some(function (x) { return x.usuario === USUARIO.usuario; });
  var hoja = document.createElement('div');
  hoja.className = 'hoja-fondo'; hoja.id = 'hoja-menu';
  hoja.innerHTML = '<div class="hoja">' +
    '<div class="hoja-msg"><b>' + esc(mio ? 'Tú' : m.nombre) + '</b>' + esc((m.texto || (m.foto ? '📷 Foto' : '')).slice(0, 120)) + '</div>' +
    (mio ? '' : '<div class="emojis">' + REACCIONES.map(function (em) {
      var puesta = (m.vistos || []).some(function (x) { return USUARIO && x.usuario === USUARIO.usuario && (x.emoji || '👍') === em; });
      return '<button data-ok="' + m.id + '" data-emoji="' + em + '"' + (puesta ? ' class="on"' : '') + '>' + em + '</button>';
    }).join('') + '</div>') +
    '<button data-resp="' + m.id + '"' + (enHilo ? ' data-en-hilo="1"' : '') + '>↩ Responder</button>' +
    (!enHilo && (m.respuestas || m.hilo_id) ? '<button data-hilo="' + m.id + '">💬 Ver el hilo</button>' : '') +
    (puedeBorrar() ? '<button class="peligro" data-borrar="' + m.id + '">🗑 Eliminar</button>' : '') +
    '<button class="cancelar">Cancelar</button></div>';
  hoja.addEventListener('click', function (e) {
    e.stopPropagation(); // si no, el clic llega también a la pantalla y la reacción se pone y se quita
    var b = e.target.closest('button');
    if (e.target === hoja || (b && b.classList.contains('cancelar'))) return cerrarMenu();
    if (!b) return;
    if (b.hasAttribute('data-ok')) return darOk(m.id, b, b.getAttribute('data-emoji'));
    if (b.hasAttribute('data-resp')) { cerrarMenu(); return responderA(m, enHilo); }
    if (b.hasAttribute('data-hilo')) { cerrarMenu(); return abrirHilo(m.id); }
    if (b.hasAttribute('data-borrar')) { cerrarMenu(); return borrarMensaje(m.id); }
  });
  document.body.appendChild(hoja);
}
function cerrarMenu() { var h = document.getElementById('hoja-menu'); if (h) h.remove(); }

// ── Responder ──
var RESP = null, RESP_HILO = null;
function responderA(m, enHilo) {
  if (!m) return;
  var cita = { id: m.id, nombre: USUARIO && m.usuario === USUARIO.usuario ? 'Tú' : m.nombre, texto: m.texto || (m.foto ? '📷 Foto' : '') };
  if (enHilo) RESP_HILO = cita; else RESP = cita;
  pintarRespondiendo(enHilo);
  var t = document.getElementById(enHilo ? 'hilo-texto' : 'texto');
  t.focus();
}
function pintarRespondiendo(enHilo) {
  var c = enHilo ? RESP_HILO : RESP, el = document.getElementById(enHilo ? 'hilo-respondiendo' : 'respondiendo');
  el.classList.toggle('oculto', !c);
  el.innerHTML = c ? '<div><b>Respondiendo a ' + esc(c.nombre) + '</b><span>' + esc(String(c.texto).slice(0, 140)) + '</span></div><button data-quitar-resp="' + (enHilo ? 'h' : '') + '" aria-label="No responder">✕</button>' : '';
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-quitar-resp]');
  if (!b) return;
  if (b.getAttribute('data-quitar-resp') === 'h') RESP_HILO = null; else RESP = null;
  pintarRespondiendo(b.getAttribute('data-quitar-resp') === 'h');
});

// ── Hilo: el mensaje y todas sus respuestas, en un panel encima del chat ──
var HILO = null;
function abrirHilo(id) {
  var p = document.getElementById('hilo-panel');
  p.classList.remove('oculto');
  document.getElementById('hilo-lista').innerHTML = '<div class="cargando">Cargando…</div>';
  document.getElementById('hilo-sub').textContent = '';
  RESP_HILO = null; pintarRespondiendo(true);
  fetch('/api/chat/hilo/' + id).then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) throw new Error(d.error);
    HILO = { raiz: d.raiz, mensajes: d.mensajes || [] };
    pintarHilo(true);
  }).catch(function (e) { document.getElementById('hilo-lista').innerHTML = '<div class="vacio">No se ha podido cargar: ' + esc(e.message) + '</div>'; });
}
function cerrarHilo() { HILO = null; RESP_HILO = null; document.getElementById('hilo-panel').classList.add('oculto'); }
document.getElementById('hilo-cerrar').onclick = cerrarHilo;
function pintarHilo(alFinal) {
  if (!HILO) return;
  var n = HILO.mensajes.length;
  document.getElementById('hilo-sub').textContent = n ? n + (n === 1 ? ' respuesta' : ' respuestas') : 'Sin respuestas todavía';
  var h = '<div class="hilo-raiz">' + htmlMensaje(HILO.raiz, null, true) + '</div>';
  h += n ? '<div class="dia">' + n + (n === 1 ? ' respuesta' : ' respuestas') + '</div>' : '<div class="vacio">Escribe la primera respuesta.</div>';
  HILO.mensajes.forEach(function (m, i) { h += htmlMensaje(m, HILO.mensajes[i - 1] || null, true); });
  var l = document.getElementById('hilo-lista');
  l.innerHTML = h;
  if (alFinal) l.scrollTop = l.scrollHeight;
}
var hiloTexto = document.getElementById('hilo-texto');
hiloTexto.addEventListener('input', function () { hiloTexto.style.height = 'auto'; hiloTexto.style.height = Math.min(hiloTexto.scrollHeight, 120) + 'px'; });
hiloTexto.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); enviarHilo(); } });
document.getElementById('hilo-enviar').onclick = enviarHilo;
var enviandoHilo = false;
function enviarHilo() {
  var t = hiloTexto.value.trim();
  if (enviandoHilo || !t || !HILO) return;
  enviandoHilo = true; document.getElementById('hilo-error').textContent = '';
  var fd = new FormData();
  fd.append('texto', t);
  fd.append('responde_a', (RESP_HILO || HILO.raiz).id);
  fetch('/api/chat/' + HILO.raiz.canal + '/mensajes', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).then(function (d) {
    enviandoHilo = false;
    if (!d.ok) { document.getElementById('hilo-error').textContent = d.error || 'No se ha podido enviar'; return; }
    hiloTexto.value = ''; hiloTexto.style.height = 'auto'; RESP_HILO = null; pintarRespondiendo(true);
    recibir(d.mensaje);
  }).catch(function () { enviandoHilo = false; document.getElementById('hilo-error').textContent = 'Sin conexión: no se ha enviado'; });
}
// Solo Sergio puede borrar mensajes (lib/chat.js)
function puedeBorrar() { return !!USUARIO && String(USUARIO.usuario || '').toLowerCase() === 'sergio'; }
function quitarMensaje(id) {
  var antes = MENSAJES.length;
  MENSAJES = MENSAJES.filter(function (x) { return x.id !== id; });
  if (MENSAJES.length !== antes) pintarMensajes(false);
  if (HILO) { if (HILO.raiz.id === id) cerrarHilo(); else { HILO.mensajes = HILO.mensajes.filter(function (x) { return x.id !== id; }); pintarHilo(false); } }
}
function pintarMensajes(alFinal) {
  var lista = document.getElementById('lista');
  if (!MENSAJES.length) { lista.innerHTML = '<div class="vacio">Todavía no hay mensajes.<br>Escribe el primero.</div>'; return; }
  var h = hayMas ? '<button class="mas" onclick="cargarAnteriores()">Ver mensajes anteriores</button>' : '';
  MENSAJES.forEach(function (m, i) {
    var ant = MENSAJES[i - 1];
    if (!ant || diaDe(ant.creado_en) !== diaDe(m.creado_en)) h += '<div class="dia">' + textoDia(m.creado_en) + '</div>';
    h += htmlMensaje(m, ant && diaDe(ant.creado_en) === diaDe(m.creado_en) ? ant : null);
  });
  lista.innerHTML = h;
  if (alFinal) bajarAlFinal();
}
function bajarAlFinal() {
  var lista = document.getElementById('lista');
  lista.scrollTop = lista.scrollHeight;
  // Las fotos cargan después y cambian la altura
  lista.querySelectorAll('img').forEach(function (img) { if (!img.complete) img.addEventListener('load', function () { lista.scrollTop = lista.scrollHeight; }, { once: true }); });
}
function cercaDelFinal() { var l = document.getElementById('lista'); return l.scrollHeight - l.scrollTop - l.clientHeight < 150; }
function marcarLeido() {
  if (!MENSAJES.length || document.hidden) return;
  fetch('/api/chat/' + canal + '/leido', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ultimo_id: MENSAJES[MENSAJES.length - 1].id }) }).catch(function () {});
}
function recibir(m) {
  // Respuesta de un hilo: entra en el hilo abierto y sube el contador del primer mensaje
  if (m.hilo_id && HILO && HILO.raiz.id === m.hilo_id && !HILO.mensajes.some(function (x) { return x.id === m.id; })) {
    var l = document.getElementById('hilo-lista'), abajoH = l.scrollHeight - l.scrollTop - l.clientHeight < 150;
    HILO.mensajes.push(m); HILO.raiz.respuestas = HILO.mensajes.length; pintarHilo(false);
    if (abajoH || (USUARIO && m.usuario === USUARIO.usuario)) l.scrollTop = l.scrollHeight;
  }
  if (m.canal === canal) {
    if (MENSAJES.some(function (x) { return x.id === m.id; })) return;
    if (m.hilo_id) MENSAJES.forEach(function (x) { if (x.id === m.hilo_id) x.respuestas = (x.respuestas || 0) + 1; });
    var abajo = cercaDelFinal();
    MENSAJES.push(m);
    pintarMensajes(false);
    if (abajo || (USUARIO && m.usuario === USUARIO.usuario)) bajarAlFinal();
    marcarLeido();
  } else if (!USUARIO || m.usuario !== USUARIO.usuario) {
    CANALES.forEach(function (c) { if (c.id === m.canal) c.sin_leer = (c.sin_leer || 0) + 1; });
    pintarCanales();
  }
}

// ── Tiempo real ──
var fuente = null;
function conectarEventos() {
  if (!window.EventSource) return;
  fuente = new EventSource('/api/chat/eventos');
  fuente.onmessage = function (e) { if (!raiz.isConnected) { fuente.close(); return; } try { var d = JSON.parse(e.data); if (d.tipo === 'mensaje') recibir(d.mensaje); else if (d.tipo === 'borrado' && d.canal === canal) quitarMensaje(d.id); else if (d.tipo === 'vistos' && d.canal === canal) ponerVistos(d.id, d.vistos || []); } catch (err) {} };
}
// Al volver a la pantalla (móvil bloqueado, otra app…) se recupera lo que llegó mientras tanto
document.addEventListener('visibilitychange', function () {
  if (document.hidden || !canal) return;
  var ultimo = MENSAJES.length ? MENSAJES[MENSAJES.length - 1].id : 0;
  fetch('/api/chat/' + canal + '/mensajes').then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) return;
    // Los «Visto» que se marcaron mientras tanto
    var vistosDe = {}; d.mensajes.forEach(function (m) { vistosDe[m.id] = m.vistos || []; });
    var cambio = false;
    var respDe = {}; d.mensajes.forEach(function (m) { respDe[m.id] = m.respuestas || 0; });
    MENSAJES.forEach(function (x) {
      if (vistosDe[x.id] && JSON.stringify(vistosDe[x.id]) !== JSON.stringify(x.vistos || [])) { x.vistos = vistosDe[x.id]; cambio = true; }
      if (x.id in respDe && respDe[x.id] !== (x.respuestas || 0)) { x.respuestas = respDe[x.id]; cambio = true; }
    });
    if (cambio) pintarMensajes(false);
    d.mensajes.filter(function (m) { return m.id > ultimo; }).forEach(recibir);
    marcarLeido();
  });
  cargarCanales(false);
});

// ── Escribir ──
var texto = document.getElementById('texto');
texto.addEventListener('input', function () { texto.style.height = 'auto'; texto.style.height = Math.min(texto.scrollHeight, 120) + 'px'; });
texto.addEventListener('keydown', function (e) {
  // En el ordenador Intro envía (Mayúsculas+Intro, salto de línea); en el móvil Intro es salto de línea
  if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); enviar(); }
});
// Android: la pantalla mide lo que queda visible (sin barras ni teclado), también
// en los navegadores que no encogen la página al abrir el teclado
(function ajustarAlAndroid() {
  if (!document.documentElement.classList.contains('android') || !window.visualViewport) return;
  var vv = window.visualViewport;
  function ajustar() {
    if (vv.scale > 1.01) return; // con zoom no se toca
    document.documentElement.style.setProperty('--alto-chat', Math.round(vv.height) + 'px');
    window.scrollTo(0, 0);
    if (document.activeElement === texto) { var l = document.getElementById('lista'); l.scrollTop = l.scrollHeight; }
  }
  vv.addEventListener('resize', ajustar);
  ajustar();
})();
document.getElementById('btn-enviar').onclick = enviar;
document.getElementById('btn-foto').onclick = function () { document.getElementById('in-foto').click(); };
document.getElementById('in-foto').onchange = function () {
  var f = this.files && this.files[0]; this.value = '';
  if (!f || !/^image\//.test(f.type)) return;
  reducirFoto(f).then(function (blob) {
    foto = blob;
    var p = document.getElementById('previa');
    p.innerHTML = '<img src="' + URL.createObjectURL(blob) + '" alt=""><span>Foto lista para enviar</span><button onclick="quitarFoto()">Quitar</button>';
    p.classList.remove('oculto');
  }).catch(function () { error('No se puede abrir la foto'); });
};
function quitarFoto() { foto = null; var p = document.getElementById('previa'); p.innerHTML = ''; p.classList.add('oculto'); }
// Lado largo 1600 px en JPEG: las fotos del móvil pesan mucho y no hace falta tanto
function reducirFoto(file) {
  return new Promise(function (ok, ko) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = ko; i.src = URL.createObjectURL(file); }).then(function (img) {
    var e = Math.min(1, 1600 / Math.max(img.width, img.height));
    var c = document.createElement('canvas'); c.width = Math.round(img.width * e); c.height = Math.round(img.height * e);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.85); });
  });
}
function error(m) { document.getElementById('error').textContent = m || ''; }
function enviar() {
  var t = texto.value.trim();
  if (enviando || (!t && !foto)) return;
  enviando = true; error('');
  var btn = document.getElementById('btn-enviar'); btn.disabled = true;
  var fd = new FormData();
  fd.append('texto', t);
  if (foto) fd.append('foto', foto, 'foto.jpg');
  if (RESP) fd.append('responde_a', RESP.id);
  fetch('/api/chat/' + canal + '/mensajes', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).then(function (d) {
    enviando = false; btn.disabled = false;
    if (!d.ok) { error(d.error || 'No se ha podido enviar'); return; }
    texto.value = ''; texto.style.height = 'auto'; quitarFoto(); RESP = null; pintarRespondiendo(false);
    recibir(d.mensaje);
    bajarAlFinal();
  }).catch(function () { enviando = false; btn.disabled = false; error('Sin conexión: no se ha enviado'); });
}

// ── Avisos push (lib/chatPush.js + public/movil-sw.js) ──
// Cada persona los activa en su dispositivo y elige de qué canales. En iPhone
// solo funcionan con la app instalada en la pantalla de inicio.
var AVISOS = { clave: null, sub: null, canales: null, reg: null };
var ICONO_CAMPANA = '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
var PUSH_SOPORTADO = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
var ES_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
var INSTALADA = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

function prepararAvisos() {
  if (!CANALES.length) return;
  // iPhone/iPad fuera de la app instalada: no hay push, se explica cómo tenerlo
  if (!PUSH_SOPORTADO) { if (ES_IOS && !INSTALADA) pintarBotonAvisos(); return; }
  // Mismo service worker que registra la app (/movil)
  navigator.serviceWorker.register('/movil-sw.js', { scope: '/movil' }).then(function (reg) {
    AVISOS.reg = reg;
    return reg.pushManager.getSubscription();
  }).then(function (sub) {
    AVISOS.sub = sub;
    return fetch('/api/chat/push/estado' + (sub ? '?endpoint=' + encodeURIComponent(sub.endpoint) : '')).then(function (r) { return r.json(); });
  }).then(function (d) {
    if (!d.ok || !d.disponible) return;
    AVISOS.clave = d.clave;
    AVISOS.canales = AVISOS.sub && Notification.permission === 'granted' ? d.canales : null;
    pintarBotonAvisos();
  }).catch(function () {});
}
function avisosActivos() { return !!(AVISOS.canales && AVISOS.canales.length); }
function pintarBotonAvisos() {
  var b = document.getElementById('btn-avisos');
  b.classList.remove('oculto');
  b.classList.toggle('on', avisosActivos());
  b.innerHTML = ICONO_CAMPANA + (avisosActivos() ? 'Avisos' : 'Activar avisos');
  b.title = avisosActivos() ? 'Avisos activados en este dispositivo' : 'Recibir un aviso cuando llegue un mensaje';
}
document.getElementById('btn-avisos').onclick = function () {
  var p = document.getElementById('panel-avisos');
  if (!p.classList.contains('oculto')) { p.classList.add('oculto'); return; }
  pintarPanelAvisos();
  p.classList.remove('oculto');
};
function pintarPanelAvisos(err) {
  var p = document.getElementById('panel-avisos'), h;
  if (!PUSH_SOPORTADO) {
    h = '<p>Para recibir avisos en el iPhone o el iPad, instala la app: abre ORUM en Safari, pulsa <b>Compartir</b> → <b>Añadir a pantalla de inicio</b> y entra desde ese icono.</p>' +
      '<div class="botones"><button class="b-no" data-av="cerrar">Entendido</button></div>';
  } else if (Notification.permission === 'denied') {
    h = '<p>Este dispositivo tiene bloqueados los avisos de ORUM. Para recibirlos, permítelos en los ajustes del navegador (o del sistema, si es la app instalada) y vuelve aquí.</p>' +
      '<div class="botones"><button class="b-no" data-av="cerrar">Cerrar</button></div>';
  } else {
    var marcados = avisosActivos() ? AVISOS.canales : CANALES.map(function (c) { return c.id; });
    h = '<p>' + (avisosActivos() ? 'Este dispositivo recibe un aviso cuando llega un mensaje, aunque la app esté cerrada.' : 'Recibe un aviso en este dispositivo cuando llegue un mensaje, aunque la app esté cerrada.') + '</p>' +
      (CANALES.length > 1 ? CANALES.map(function (c) {
        return '<label><input type="checkbox" data-av-canal="' + c.id + '"' + (marcados.indexOf(c.id) !== -1 ? ' checked' : '') + '> ' + esc(c.nombre) + '</label>';
      }).join('') : '') +
      '<div class="botones"><button class="b-si" data-av="guardar">' + (avisosActivos() ? 'Guardar' : 'Activar avisos') + '</button>' +
      (avisosActivos() ? '<button class="b-no" data-av="quitar">Desactivar</button>' : '<button class="b-no" data-av="cerrar">Ahora no</button>') + '</div>';
  }
  p.innerHTML = h + (err ? '<div class="err">' + esc(err) + '</div>' : '');
}
document.getElementById('panel-avisos').addEventListener('click', function (e) {
  var b = e.target.closest('[data-av]');
  if (!b) return;
  var accion = b.getAttribute('data-av');
  if (accion === 'cerrar') return document.getElementById('panel-avisos').classList.add('oculto');
  b.disabled = true;
  (accion === 'guardar' ? activarAvisos() : desactivarAvisos()).then(function () {
    pintarBotonAvisos();
    document.getElementById('panel-avisos').classList.add('oculto');
  }).catch(function (err) { pintarPanelAvisos(err.message || 'No se han podido cambiar los avisos'); });
});
function claveBytes(b64) {
  var s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}
// pushManager.subscribe necesita el service worker ya activo
function swActivo(reg) {
  if (reg.active) return Promise.resolve(reg);
  var sw = reg.installing || reg.waiting;
  return new Promise(function (ok) { sw.addEventListener('statechange', function () { if (sw.state === 'activated') ok(reg); }); });
}
function activarAvisos() {
  var canales = CANALES.length > 1
    ? [].slice.call(document.querySelectorAll('[data-av-canal]:checked')).map(function (i) { return i.getAttribute('data-av-canal'); })
    : CANALES.map(function (c) { return c.id; });
  if (!canales.length) return desactivarAvisos();
  // Dentro del panel (iframe) el permiso se pide desde la ventana principal:
  // algunos navegadores no enseñan la pregunta si la hace un iframe
  var N = Notification;
  try { if (window.parent !== window && window.parent.Notification) N = window.parent.Notification; } catch (e) {}
  return N.requestPermission().then(function (permiso) {
    if (permiso !== 'granted') throw new Error(permiso === 'denied'
      ? 'Has bloqueado los avisos. Permítelos en los ajustes del navegador y vuelve a pulsar Activar avisos.'
      : 'El navegador no ha dado permiso. Si no te ha salido la pregunta, pulsa el icono de la izquierda de la barra de direcciones (candado o ajustes) → Notificaciones → Permitir, y vuelve a pulsar Activar avisos.');
    return swActivo(AVISOS.reg);
  }).then(function (reg) {
    return AVISOS.sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBytes(AVISOS.clave) });
  }).then(function (sub) {
    AVISOS.sub = sub;
    return fetch('/api/chat/push/suscribir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ suscripcion: sub.toJSON(), canales: canales }) }).then(function (r) { return r.json(); });
  }).then(function (d) {
    if (!d.ok) throw new Error(d.error || 'No se han podido activar');
    AVISOS.canales = d.canales;
  });
}
function desactivarAvisos() {
  var sub = AVISOS.sub;
  if (!sub) { AVISOS.canales = null; return Promise.resolve(); }
  return fetch('/api/chat/push/quitar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).then(function (r) { return r.json(); }).then(function (d) {
    if (!d.ok) throw new Error(d.error || 'No se han podido desactivar');
    AVISOS.canales = null; AVISOS.sub = null;
    return sub.unsubscribe().catch(function () {});
  });
}

function borrarMensaje(id) {
  if (!confirm('¿Eliminar este mensaje? Desaparece para todos y no se puede recuperar.')) return;
  fetch('/api/chat/mensajes/' + id, { method: 'DELETE' }).then(function (r) { return r.json(); })
    .then(function (d) { if (d.ok) quitarMensaje(id); else alert(d.error || 'No se ha podido eliminar'); })
    .catch(function () { alert('Error de conexión'); });
}
// Foto a pantalla completa (en la lista y en el hilo)
document.getElementById('hilo-lista').addEventListener('click', function (e) {
  var b = e.target.closest('[data-borrar]');
  if (b) return borrarMensaje(+b.getAttribute('data-borrar'));
  var img = e.target.closest('[data-foto]');
  if (!img) return;
  var v = document.createElement('div'); v.className = 'visor';
  v.innerHTML = '<img src="' + img.src + '" alt="">';
  v.onclick = function () { v.remove(); };
  document.body.appendChild(v);
});
document.getElementById('lista').addEventListener('click', function (e) {
  var borrar = e.target.closest('[data-borrar]');
  if (borrar) return borrarMensaje(+borrar.getAttribute('data-borrar'));
  var img = e.target.closest('[data-foto]');
  if (!img) return;
  var v = document.createElement('div'); v.className = 'visor';
  v.innerHTML = '<img src="' + img.src + '" alt="">';
  v.onclick = function () { v.remove(); };
  document.body.appendChild(v);
});

entrar();
ORUMPantallas.enlazar(raiz, function (codigo, event) { return eval(codigo); }, CAPA);
});
