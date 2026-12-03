// Actividad y accesos (solo Sergio) — lib/actividad.js.
// Se pinta dentro del panel (Sistema → Actividad y accesos) y también en la
// página suelta /actividad, sin iframes. Uso: ORUMActividad.montar(raiz, { pestana, usuario, matrizPermisos }).
(function () {
  var TIPOS = { entrada: 'Entrada', entrada_fallida: 'Entrada fallida', salida: 'Salida', pantalla: 'Pantalla', ficha: 'Ficha', cambio: 'Cambio', descarga: 'Descarga' };
  var ROLES = ['Direccion', 'Contabilidad', 'Logistica', 'Comercial', 'Lavanderia', 'Office', 'Mantenimiento', 'Trabajador'];
  var NOMBRE_ALERTA = { fuera_horario: 'Fuera de horario', dispositivo_nuevo: 'Dispositivo nuevo', intentos_fallidos: 'Intentos fallidos', muchas_descargas: 'Muchas descargas' };
  var PESTANAS = [['resumen', 'Resumen'], ['linea', 'Línea de tiempo'], ['proyecto', 'Por proyecto'], ['alertas', 'Alertas'], ['accesos', 'Accesos'], ['permisos', 'Permisos']];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fh(ts) { return ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }
  function fhs(ts) { return ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
  function horas(min) { return min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : (min || 0) + ' min'; }
  function leer(r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status); return d; }); }
  function getJ(url) { return fetch(url).then(leer); }
  function postJ(url, b) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }).then(leer); }

  function montar(raiz, op) {
    op = op || {};
    var pestana = op.pestana || 'resumen';
    var USUARIOS = [];
    var filtro = { usuario: op.usuario || '', tipo: '', desde: '', hasta: '' };
    var diasResumen = 30, ultimaLinea = [], buscado = '';

    raiz.classList.add('actv');
    raiz.innerHTML = '<div class="act-pestanas" role="tablist">' + PESTANAS.map(function (p) {
      return '<button type="button" data-p="' + p[0] + '">' + p[1] + (p[0] === 'alertas' ? ' <span class="act-n-alertas"></span>' : '') + '</button>';
    }).join('') + '</div><div class="act-cuerpo"></div>';
    var cuerpoEl = raiz.querySelector('.act-cuerpo');
    var $ = function (sel) { return raiz.querySelector(sel); };
    function cuerpo(h) { cuerpoEl.onclick = null; cuerpoEl.onchange = null; cuerpoEl.innerHTML = h; }
    function fallo(e) { cuerpo('<div class="act-vacio act-err">' + esc(e.message) + '</div>'); }
    function ponerAlertas(n) { var x = $('.act-n-alertas'); if (x) x.innerHTML = n ? '<span class="act-badge">' + n + '</span>' : ''; }

    function ir(p) {
      pestana = p;
      [].forEach.call(raiz.querySelectorAll('.act-pestanas button'), function (b) { b.classList.toggle('on', b.getAttribute('data-p') === p); });
      cuerpo('<div class="act-vacio">Cargando…</div>');
      ({ resumen: verResumen, linea: verLinea, proyecto: verProyecto, alertas: verAlertas, accesos: verAccesos, permisos: verPermisos })[p]();
    }
    $('.act-pestanas').onclick = function (e) { var b = e.target.closest('[data-p]'); if (b) ir(b.getAttribute('data-p')); };

    // ── Resumen por usuario ──
    function verResumen() {
      getJ('/api/actividad/resumen?dias=' + diasResumen).then(function (d) {
        USUARIOS = d.usuarios;
        var filas = d.usuarios.filter(function (u) { return u.usuario; }).sort(function (a, b) { return String((b.ultima_entrada || {}).creado_en || '').localeCompare(String((a.ultima_entrada || {}).creado_en || '')); });
        cuerpo('<div class="act-filtros"><label>Periodo</label><select class="act-dias">' + [7, 30, 90, 365].map(function (n) { return '<option value="' + n + '"' + (n === diasResumen ? ' selected' : '') + '>Últimos ' + n + ' días</option>'; }).join('') + '</select>' +
          '<span class="act-gris">Pulsa una persona para ver su línea de tiempo.</span></div>' +
          '<div class="act-tabla-caja"><table class="act-tabla act-compacta"><thead><tr><th>Persona</th><th>Último acceso</th><th class="n" title="Días con actividad">Días</th><th class="n">Uso</th><th class="n">Entradas</th><th class="n">Pantallas</th><th class="n">Fichas</th><th class="n">Cambios</th><th class="n">Descargas</th><th class="n">Errores</th><th>Lo que más usa</th></tr></thead><tbody>' +
          filas.map(function (u) {
            var ue = u.ultima_entrada;
            return '<tr class="act-clic" data-usuario="' + esc(u.usuario) + '"><td><b>' + esc(u.nombre || u.usuario) + '</b>' + (u.activo ? '' : ' <span class="act-etq t-entrada_fallida">Desactivado</span>') + '<div class="act-gris">' + esc(u.usuario) + ' · ' + esc(u.rol) + '</div></td>' +
              '<td>' + (ue ? fh(ue.creado_en) + '<div class="act-gris">' + esc([ue.dispositivo, ue.app].filter(Boolean).join(' · ')) + '</div>' : '<span class="act-gris">Nunca (desde que se registra)</span>') + '</td>' +
              '<td class="n">' + u.dias_activo + '</td><td class="n" style="white-space:nowrap">' + horas(u.minutos) + '</td><td class="n">' + u.entradas + '</td><td class="n">' + u.pantallas + '</td><td class="n">' + u.fichas + '</td><td class="n">' + u.cambios + '</td><td class="n">' + u.descargas + '</td><td class="n">' + (u.errores ? '<span class="act-err">' + u.errores + '</span>' : 0) + '</td>' +
              '<td>' + esc((u.mas_usadas || []).join(', ')) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<p class="act-nota" style="margin-top:10px;">El tiempo de uso es aproximado: suma el tiempo entre acciones seguidas (como mucho 10 min entre una y otra). Los datos empiezan el día que se activó el registro; el detalle se guarda 12 meses y el resumen diario se queda.</p>');
        $('.act-dias').onchange = function () { diasResumen = +this.value; verResumen(); };
        cuerpoEl.onclick = function (e) { var tr = e.target.closest('[data-usuario]'); if (tr) { filtro = { usuario: tr.getAttribute('data-usuario'), tipo: '', desde: '', hasta: '' }; ir('linea'); } };
      }).catch(fallo);
    }

    // ── Línea de tiempo ──
    function cargarUsuarios() { return USUARIOS.length ? Promise.resolve() : getJ('/api/actividad/resumen?dias=7').then(function (d) { USUARIOS = d.usuarios; }); }
    function tablaActividad(filas, conUsuario) {
      if (!filas.length) return '<div class="act-vacio">No hay actividad con estos filtros.</div>';
      return '<div class="act-tabla-caja"><table class="act-tabla"><thead><tr><th>Cuándo</th>' + (conUsuario ? '<th>Quién</th>' : '') + '<th>Tipo</th><th>Qué</th><th>Sobre</th><th>Desde</th></tr></thead><tbody>' +
        filas.map(function (f) {
          return '<tr><td style="white-space:nowrap">' + fhs(f.creado_en) + '</td>' + (conUsuario ? '<td>' + esc(f.nombre || f.usuario || '—') + '</td>' : '') +
            '<td><span class="act-etq t-' + f.tipo + '">' + (TIPOS[f.tipo] || esc(f.tipo)) + '</span></td><td>' + esc(f.accion) + (f.estado >= 400 ? ' <span class="act-err">(' + f.estado + ')</span>' : '') + '</td>' +
            '<td>' + esc(f.objeto || '') + '</td><td class="act-gris">' + esc([f.app, f.dispositivo, f.ip].filter(Boolean).join(' · ')) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    function verLinea(mas) {
      cargarUsuarios().then(function () {
        var qs = new URLSearchParams();
        Object.keys(filtro).forEach(function (k) { if (filtro[k]) qs.set(k, filtro[k]); });
        if (mas && ultimaLinea.length) qs.set('antes', ultimaLinea[ultimaLinea.length - 1].id);
        return getJ('/api/actividad?' + qs);
      }).then(function (d) {
        ultimaLinea = mas ? ultimaLinea.concat(d.filas) : d.filas;
        cuerpo('<div class="act-filtros">' +
          '<select class="f-usuario"><option value="">Todas las personas</option>' + USUARIOS.filter(function (u) { return u.usuario; }).map(function (u) { return '<option value="' + esc(u.usuario) + '"' + (u.usuario === filtro.usuario ? ' selected' : '') + '>' + esc(u.nombre || u.usuario) + '</option>'; }).join('') + '</select>' +
          '<select class="f-tipo"><option value="">Todo</option>' + Object.keys(TIPOS).map(function (t) { return '<option value="' + t + '"' + (t === filtro.tipo ? ' selected' : '') + '>' + TIPOS[t] + '</option>'; }).join('') + '<option value="cambio,descarga"' + (filtro.tipo === 'cambio,descarga' ? ' selected' : '') + '>Cambios y descargas</option></select>' +
          '<label>Desde</label><input type="date" class="f-desde" value="' + filtro.desde + '"><label>Hasta</label><input type="date" class="f-hasta" value="' + filtro.hasta + '">' +
          '<button type="button" class="act-btn f-hoy">Hoy</button><button type="button" class="act-btn f-limpiar">Quitar filtros</button></div>' +
          tablaActividad(ultimaLinea, !filtro.usuario) +
          (d.filas.length >= 300 ? '<div style="text-align:center;margin-top:10px;"><button type="button" class="act-btn f-mas">Ver más antiguos</button></div>' : ''));
        var cambiar = function () { filtro = { usuario: $('.f-usuario').value, tipo: $('.f-tipo').value, desde: $('.f-desde').value, hasta: $('.f-hasta').value }; verLinea(); };
        ['.f-usuario', '.f-tipo', '.f-desde', '.f-hasta'].forEach(function (s) { $(s).onchange = cambiar; });
        $('.f-hoy').onclick = function () { var h = new Date(); var iso = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0'); $('.f-desde').value = iso; $('.f-hasta').value = iso; cambiar(); };
        $('.f-limpiar').onclick = function () { filtro = { usuario: '', tipo: '', desde: '', hasta: '' }; verLinea(); };
        var m = $('.f-mas'); if (m) m.onclick = function () { verLinea(true); };
      }).catch(fallo);
    }

    // ── Por proyecto (o factura, incidencia…) ──
    function verProyecto() {
      var dibujar = function (html) {
        cuerpo('<div class="act-filtros"><input class="b-objeto" placeholder="Nº de proyecto, factura, incidencia…" value="' + esc(buscado) + '" style="width:280px;"><button type="button" class="act-btn act-oro b-ir">Buscar</button>' +
          '<span class="act-gris">Quién ha abierto o tocado ese proyecto (o factura, incidencia, usuario…).</span></div>' + html);
        var ir2 = function () { buscado = $('.b-objeto').value.trim(); verProyecto(); };
        $('.b-ir').onclick = ir2;
        $('.b-objeto').onkeydown = function (e) { if (e.key === 'Enter') ir2(); };
      };
      if (!buscado) return dibujar('');
      getJ('/api/actividad?objeto=' + encodeURIComponent(buscado) + '&limite=1000').then(function (d) { dibujar(tablaActividad(d.filas, true)); }).catch(fallo);
    }

    // ── Alertas ──
    function contarAlertas() { getJ('/api/actividad/alertas').then(function (d) { ponerAlertas(d.sin_revisar); }).catch(function () {}); }
    function verAlertas() {
      getJ('/api/actividad/alertas').then(function (d) {
        ponerAlertas(d.sin_revisar);
        cuerpo('<p class="act-nota">Salta una alerta (y un aviso al móvil de Dirección si tiene los avisos activados en /avisos) cuando alguien entra entre las 22:00 y las 7:00, entra desde un dispositivo que no había usado en 90 días, hay 3 o más intentos de entrada fallidos en 15 minutos, o alguien abre o descarga 15 archivos o más en 10 minutos.</p>' +
          (d.alertas.length ? '<div class="act-tarjetas">' + d.alertas.map(function (a) {
            return '<div class="act-tarjeta' + (a.revisada_en ? '' : ' act-alerta-nueva') + '"><div style="display:flex;justify-content:space-between;gap:8px;"><b>' + esc(NOMBRE_ALERTA[a.tipo] || a.tipo) + '</b><span class="act-gris">' + fh(a.creado_en) + '</span></div>' +
              '<div style="margin:8px 0;line-height:1.4;">' + esc(a.texto) + '</div>' +
              (a.revisada_en ? '<div class="act-gris">Revisada ' + fh(a.revisada_en) + '</div>' : '<button type="button" class="act-btn" data-revisar="' + a.id + '">Marcar revisada</button>') +
              (a.usuario ? ' <button type="button" class="act-btn" data-ver="' + esc(a.usuario) + '">Ver su actividad</button>' : '') + '</div>';
          }).join('') + '</div>' : '<div class="act-vacio">Sin alertas. 👌</div>'));
        cuerpoEl.onclick = function (e) {
          var r = e.target.closest('[data-revisar]'), v = e.target.closest('[data-ver]');
          if (r) postJ('/api/actividad/alertas/' + r.getAttribute('data-revisar') + '/revisada').then(verAlertas).catch(function (er) { alert(er.message); });
          if (v) { filtro = { usuario: v.getAttribute('data-ver'), tipo: '', desde: '', hasta: '' }; ir('linea'); }
        };
      }).catch(fallo);
    }

    // ── Accesos: usuarios, sesiones abiertas y dispositivos ──
    function verAccesos() {
      getJ('/api/accesos').then(function (d) {
        var porUsuario = {};
        d.dispositivos.forEach(function (x) { (porUsuario[x.usuario] = porUsuario[x.usuario] || []).push(x); });
        cuerpo('<h3 style="margin-top:0">Usuarios</h3><p class="act-nota"><b>Desactivado</b>: no puede entrar de ninguna forma y se le cierran las sesiones (su historial se conserva). <b>Solo consulta</b>: ve lo mismo que su rol, sin Configuración, y no puede cambiar nada.</p>' +
          '<div class="act-tabla-caja"><table class="act-tabla"><thead><tr><th>Persona</th><th>Rol</th><th>PIN</th><th>Dispositivos recordados</th><th>Activo</th><th>Solo consulta</th></tr></thead><tbody>' +
          d.usuarios.filter(function (u) { return u.usuario; }).map(function (u) {
            var es = u.usuario === 'sergio';
            return '<tr><td><b>' + esc(u.nombre) + '</b><div class="act-gris">' + esc(u.usuario) + '</div></td><td>' + esc(u.rol) + '</td><td>' + (u.tiene_pin ? 'Sí' : '<span class="act-gris">No</span>') + '</td>' +
              '<td>' + ((porUsuario[u.usuario] || []).map(function (x) { return '<div>' + esc(x.dispositivo) + ' <span class="act-gris">· ' + fh(x.ultimo_uso) + '</span> <button type="button" class="act-btn act-rojo act-mini" data-olvidar="' + esc(x.id) + '" data-tipo="' + esc(x.tipo) + '">Olvidar</button></div>'; }).join('') || '<span class="act-gris">—</span>') + '</td>' +
              '<td>' + (es ? '<span class="act-gris">Siempre</span>' : '<label class="act-interr"><input type="checkbox" data-activo="' + esc(u.usuario) + '"' + (u.activo ? ' checked' : '') + '> ' + (u.activo ? 'Activo' : '<span class="act-err">Desactivado</span>') + '</label>') + '</td>' +
              '<td>' + (es ? '' : '<label class="act-interr"><input type="checkbox" data-solo="' + esc(u.usuario) + '"' + (u.solo_lectura ? ' checked' : '') + '> ' + (u.solo_lectura ? 'Sí' : '<span class="act-gris">No</span>') + '</label>') + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<h3>Sesiones abiertas ahora</h3><p class="act-nota">Se pierden al publicar una versión nueva (todo el mundo vuelve a entrar con su PIN o dispositivo recordado).</p>' +
          (d.sesiones.length ? '<div class="act-tabla-caja"><table class="act-tabla"><thead><tr><th>Persona</th><th>Desde</th><th>Dispositivo</th><th>Última actividad</th><th></th></tr></thead><tbody>' +
            d.sesiones.map(function (s) {
              return '<tr><td><b>' + esc(s.nombre || s.usuario) + '</b> <span class="act-gris">' + esc(s.rol) + '</span></td><td>' + esc(s.app || '—') + '</td><td>' + esc([s.dispositivo, s.ip].filter(Boolean).join(' · ') || '—') + '</td><td>' + (s.ultimo ? fh(s.ultimo) : '—') + '</td>' +
                '<td>' + (s.yo ? '<span class="act-gris">Esta sesión</span>' : '<button type="button" class="act-btn act-rojo" data-cerrar="' + esc(s.sid) + '">Cerrar sesión</button>') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="act-vacio">No hay sesiones abiertas.</div>'));
        cuerpoEl.onchange = function (e) {
          var a = e.target.getAttribute('data-activo'), s = e.target.getAttribute('data-solo');
          if (a) {
            if (!e.target.checked && !confirm('¿Desactivar a ' + a + '? No podrá entrar y se le cerrarán las sesiones abiertas.')) { e.target.checked = true; return; }
            postJ('/api/accesos/usuario/' + encodeURIComponent(a) + '/activo', { activo: e.target.checked }).then(verAccesos).catch(function (er) { alert(er.message); verAccesos(); });
          }
          if (s) postJ('/api/accesos/usuario/' + encodeURIComponent(s) + '/solo-lectura', { solo_lectura: e.target.checked }).then(verAccesos).catch(function (er) { alert(er.message); verAccesos(); });
        };
        cuerpoEl.onclick = function (e) {
          var o = e.target.closest('[data-olvidar]'), x = e.target.closest('[data-cerrar]');
          if (o && confirm('¿Olvidar este dispositivo? Tendrá que volver a entrar con su PIN.')) postJ('/api/accesos/olvidar-dispositivo', { id: o.getAttribute('data-olvidar'), tipo: o.getAttribute('data-tipo') }).then(verAccesos).catch(function (er) { alert(er.message); });
          if (x && confirm('¿Cerrar esta sesión? Tendrá que volver a entrar.')) postJ('/api/accesos/cerrar-sesion', { sid: x.getAttribute('data-cerrar') }).then(verAccesos).catch(function (er) { alert(er.message); });
        };
      }).catch(fallo);
    }

    // ── Permisos: qué ve cada rol en el menú del panel ──
    function verPermisos() {
      var matriz = null;
      try { if (typeof op.matrizPermisos === 'function') matriz = op.matrizPermisos(ROLES.slice(0, 4)); } catch (e) {}
      cuerpo('<p class="act-nota">Lo que ve cada rol en el menú del panel. El servidor además bloquea por su cuenta lo que cada rol no puede abrir. Los usuarios de <b>solo consulta</b> ven lo de su rol sin Configuración y no pueden cambiar nada.</p>' +
        (matriz ? '<div class="act-tabla-caja"><table class="act-tabla"><thead><tr><th>Rol</th><th>Apartados del panel</th></tr></thead><tbody>' + matriz.map(function (m) { return '<tr><td><b>' + esc(m.rol) + '</b></td><td>' + m.apartados.map(esc).join('<br>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="act-vacio">Abre esta pestaña desde el panel (Sistema → Actividad y accesos) para ver la tabla.</div>') +
        '<h3>Roles de tablet (solo app móvil)</h3><div class="act-tabla-caja"><table class="act-tabla"><tbody>' +
        '<tr><td><b>Lavandería</b></td><td>Preparación (su zona), chat de Lavandería, avisos de su departamento</td></tr>' +
        '<tr><td><b>Office</b></td><td>Preparación (su zona), chat de Office, avisos de su departamento</td></tr>' +
        '<tr><td><b>Mantenimiento</b></td><td>Mantenimiento, chat de Mantenimiento, avisos de su departamento</td></tr></tbody></table></div>');
    }

    contarAlertas();
    ir(pestana);
    return { ir: ir };
  }

  window.ORUMActividad = { montar: montar };
})();
