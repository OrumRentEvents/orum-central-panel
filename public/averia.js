// Avisar una incidencia en las tablets de Lavandería, Office y Mantenimiento: qué es, una
// frase, una foto y el PIN. Cada tablet enseña solo sus tipos (24 dic 2026, Sergio; los
// mismos que TIPOS_TABLET en lib/incidencias.js). Una avería crea además su tarea.
(function () {
  var QUE = { lavanderia: [['🧺', 'Lavadora'], ['🌀', 'Secadora'], ['♨️', 'Calandra'], ['🔧', 'Otra cosa']], office: [['🍽️', 'Lavavajillas'], ['🧊', 'Cámara'], ['🚰', 'Grifo o desagüe'], ['🔧', 'Otra cosa']] };
  var AVERIA = ['mantenimiento', '🔧', 'Avería'], ROTO = ['material', '💔', 'Material dañado'], OTRO = ['otro', '💬', 'Otra cosa'];
  var TIPOS = {
    lavanderia: [AVERIA, ROTO, ['lavanderia', '🧺', 'Lavandería'], OTRO],
    office: [AVERIA, ROTO, ['office', '🍽️', 'Office'], OTRO],
    mantenimiento: [AVERIA, ['vehiculo', '🚚', 'Vehículo'], ROTO, OTRO]
  };
  window.abrirAveria = function (area) {
    if (document.getElementById('averia')) return;
    var st = document.createElement('style');
    var B = 'html body #averia ';
    st.textContent = '#averia{position:fixed;inset:0;z-index:3000;overflow:auto;background:#ece8e0;color:#1d1b18;font:18px Arial,sans-serif;text-align:left;padding:16px}' +
      B + '*{box-sizing:border-box;font-family:inherit}' + B + 'main{max-width:600px;margin:0 auto;background:#fff;border-radius:22px;padding:22px;box-shadow:0 8px 24px #0002}' + B + 'h2{margin:0 0 6px;font-size:26px;color:#1d1b18}' + B + 'p{margin:18px 0 8px}' +
      B + '.av-que{display:grid;grid-template-columns:1fr 1fr;gap:10px}' + B + 'button,' + B + 'label{cursor:pointer;display:block;width:100%;padding:16px;border:2px solid #d9d2c4;border-radius:14px;background:#fff;color:#1d1b18;font-size:19px;font-weight:700;text-align:center}' +
      B + '.av-que button i{display:block;font-size:40px;font-style:normal}' + B + '.on{background:#1d1b18;border-color:#1d1b18;color:#fff}' +
      B + 'textarea,' + B + 'input[type=password]{width:100%;padding:14px;border:2px solid #d9d2c4;border-radius:12px;font-size:19px;background:#fff;color:#1d1b18}' + B + 'textarea{min-height:90px}' +
      B + '.av-enviar{margin-top:16px;background:#c0261e;border-color:#c0261e;color:#fff}' + B + '.av-cerrar{margin-top:10px;border:0;color:#6b665c;font-weight:400}' + B + '.av-error{color:#b3261e;font-weight:700;text-align:center;margin-top:10px}' + B + 'img{max-width:100%;max-height:180px;border-radius:12px;display:block;margin:10px auto 0}';
    document.head.appendChild(st);
    var caja = document.createElement('div');
    caja.id = 'averia';
    caja.innerHTML = '<main><h2>⚠️ Avisar incidencia</h2><p>¿Qué quieres avisar?</p><div class="av-que">' + (TIPOS[area] || TIPOS.office).map(function (x) { return '<button data-tipo="' + x[0] + '"><i>' + x[1] + '</i>' + x[2] + '</button>'; }).join('') + '</div><div id="av-resto" hidden><div id="av-falla"><p>¿Qué falla?</p><div class="av-que">' + (QUE[area] || []).map(function (x) { return '<button data-que="' + x[1] + '"><i>' + x[0] + '</i>' + x[1] + '</button>'; }).join('') +
      '</div></div><p id="av-pregunta"></p><textarea id="av-texto"></textarea><p></p><label>📷 Hacer foto<input type="file" accept="image/*" capture="environment" id="av-foto" hidden></label><img id="av-vista" hidden>' +
      '<p>Tu PIN</p><input type="password" inputmode="numeric" maxlength="4" autocomplete="off" id="av-pin"><button class="av-enviar">Enviar aviso</button></div><button class="av-cerrar">Cancelar</button><div class="av-error"></div></main>';
    document.body.appendChild(caja);
    var q = function (s) { return caja.querySelector(s); }, tipo = '', que = '', foto = null;
    var cerrar = function () { caja.remove(); st.remove(); };
    caja.querySelectorAll('[data-tipo]').forEach(function (b) {
      b.onclick = function () {
        tipo = b.dataset.tipo;
        caja.querySelectorAll('[data-tipo]').forEach(function (x) { x.classList.toggle('on', x === b); });
        var averia = tipo === 'mantenimiento';
        q('#av-resto').hidden = false; q('#av-falla').hidden = !averia || !QUE[area];
        q('#av-pregunta').textContent = averia ? '¿Qué le pasa?' : '¿Qué ha pasado?';
        q('.av-error').textContent = '';
      };
    });
    caja.querySelectorAll('[data-que]').forEach(function (b) {
      b.onclick = function () { que = b.dataset.que; caja.querySelectorAll('[data-que]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
    });
    q('#av-foto').onchange = function () {
      var f = this.files[0];
      if (!f) return;
      createImageBitmap(f).then(function (im) {
        var k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function (b) { foto = b; q('#av-vista').src = URL.createObjectURL(b); q('#av-vista').hidden = false; }, 'image/jpeg', 0.85);
      }).catch(function () { q('.av-error').textContent = 'No se ha podido leer la foto'; });
    };
    q('.av-cerrar').onclick = cerrar;
    q('.av-enviar').onclick = function () {
      var b = this, fd = new FormData();
      fd.append('area', area); fd.append('tipo', tipo); fd.append('que', tipo === 'mantenimiento' ? que : ''); fd.append('texto', q('#av-texto').value); fd.append('pin', q('#av-pin').value);
      if (foto) fd.append('fotos', foto, 'foto.jpg');
      b.disabled = true; q('.av-error').textContent = '';
      fetch('/api/averias', { method: 'POST', body: fd }).then(function (r) {
        return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'No se ha podido enviar'); return d; });
      }).then(function (d) {
        q('main').innerHTML = '<h2>✅ Aviso enviado</h2><p>Gracias, ' + String(d.nombre).replace(/</g, '&lt;') + '. ' + (tipo === 'mantenimiento' ? 'Mantenimiento ya lo tiene.' : 'Los encargados ya lo tienen.') + '</p><button class="av-cerrar">Cerrar</button>';
        q('.av-cerrar').onclick = cerrar;
      }).catch(function (e) { b.disabled = false; q('.av-error').textContent = e.message; });
    };
  };
})();
