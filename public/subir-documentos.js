// Subir facturas y albaranes de proveedor (dic 2026), en la app móvil y en
// Facturas Proveedores: se añaden varios documentos (cada uno con una o más
// hojas), la IA los lee SIN guardar nada, se revisan uno a uno (datos, pago y
// stock) y solo con el OK se guarda cada uno. Servidor: lib/revisarDocumento.js
// (leer y guardar) y lib/almacen.js (líneas y stock).
//   abrirSubirDocumentos({ rol, almacen, cruzar, movil, sesion, alCerrar(guardados) })
//     almacen: puede sumar al stock · cruzar: puede cruzar albaranes
//     sesion(): se llama si la sesión ha caducado → Promise<true> si se ha podido renovar
(function () {
  var caja = null, op = {}, docs = [], actual = null, seq = 0, version = 0, leyendo = 0, conHistorial = false, hoja = null;
  var formas = [], vehiculos = [], proveedores = [], almacen = null;
  var CSS = '.sd{position:fixed;inset:0;z-index:3000;background:#f7f6f2;color:#1a1a18;display:flex;flex-direction:column;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.4;text-align:left}' +
    '.sd *{box-sizing:border-box;margin:0}.sd [hidden]{display:none!important}.sd button{font:inherit;color:inherit;cursor:pointer}.sd button:disabled{opacity:.5}' +
    '.sd .cab{background:#1a1a18;color:#fff;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:calc(12px + env(safe-area-inset-top)) 16px 12px;font-size:16px;font-weight:600}' +
    '.sd .cab button{background:none;border:1px solid rgba(255,255,255,.35);color:#fff;border-radius:8px;padding:8px 14px;font-size:14px;font-weight:400;white-space:nowrap}' +
    '.sd .cu{flex:1;overflow:auto;padding:16px}.sd .in{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:12px}' +
    '.sd .dos{display:grid;grid-template-columns:1fr 1fr;gap:10px}.sd .dos>label.c{display:flex;flex-direction:column;justify-content:flex-end}.sd .tres{display:grid;grid-template-columns:.7fr 1.2fr 1.1fr;gap:8px;align-items:end}' +
    '.sd .bt{padding:13px 8px;border-radius:12px;border:1px solid #d8d4c8;background:#fff;font-weight:600;font-size:15px;text-align:center}.sd .bt.on{background:#1a1a18;color:#fff;border-color:#1a1a18}.sd .gr{padding:22px 8px}' +
    '.sd .zona{border:2px dashed #d8d4c8;border-radius:12px;padding:26px;text-align:center;background:#fff;color:#6b6a64;cursor:pointer}' +
    '.sd .doc{background:#fff;border:1px solid #e2e2de;border-radius:14px;padding:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}.sd .doc .tx{flex:1;min-width:0}.sd .doc .tx b{display:block;font-size:15px;overflow:hidden;text-overflow:ellipsis}.sd .doc small{display:block;font-size:13px;color:#6b6a64}' +
    '.sd .doc.bien{border-color:#1D9E75;background:#f4fcf9}.sd .doc.ojo{border-color:#e0b04a;background:#fdf8ec}.sd .doc.mal{border-color:#dba3a3;background:#fdf3f3}.sd .doc .ac{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.sd .mi{width:50px;height:62px;border-radius:7px;border:1px solid #d5cfbd;background:#ece8dc center/cover;flex-shrink:0;display:flex;align-items:flex-end;justify-content:center;font-size:11px;font-weight:700;color:#8a6d1e;overflow:hidden}.sd .mi span{background:rgba(255,255,255,.88);width:100%;text-align:center;padding:1px 0}' +
    '.sd .en{background:none;border:0;color:#8a6d1e;font-weight:600;font-size:14px;padding:8px 4px}.sd .qu{color:#9a988f;font-size:20px;line-height:1}' +
    '.sd label.c{display:block;font-size:12px;color:#6b6a64}.sd label.c input,.sd label.c select,.sd .sel{display:block;width:100%;margin-top:4px;padding:11px 10px;font:inherit;font-size:16px;color:#1a1a18;border:1px solid #d8d4c8;border-radius:10px;background:#fff;min-width:0;min-height:46px}' +
    '.sd label.c.du input{background:#fdf0c8;border-color:#e0b04a}.sd label.c.du{color:#854F0B;font-weight:600}.sd .tit{font-size:15px;font-weight:600;margin-top:6px}' +
    '.sd .av{background:#fdf0d5;border-radius:10px;padding:9px 11px;font-size:13px}.sd .er{color:#A32D2D;font-weight:600}.sd .li{background:#fff;border:1px solid #e2e2de;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}.sd .li.no{background:#f4f3ee}' +
    '.sd .ver{display:block;width:100%;padding:0;border:1px solid #d5cfbd;border-radius:12px;background:#ece8dc;overflow:hidden}.sd .ver img{display:block;width:100%;max-height:170px;object-fit:cover;object-position:top}.sd .ver span{display:block;padding:8px;font-size:13px;color:#6b6a64}' +
    '.sd .pie{padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e2e2de}.sd .pie .in{gap:8px}.sd .ok{width:100%;padding:15px;border:0;border-radius:12px;background:#8a6d1e;color:#fff;font-size:16px;font-weight:600}' +
    '.sd .gran{position:absolute;inset:0;background:#111;z-index:5;display:flex;flex-direction:column}.sd .gran .z{flex:1;overflow:auto}.sd .gran img{display:block;width:100%}.sd .gran .x2 img{width:220%;max-width:none}.sd .gran .cab{border-bottom:1px solid #333}' +
    '.sd .doble .visor{display:none}@media(min-width:900px){.sd .cu.doble{padding:0;overflow:hidden;display:grid;grid-template-columns:1.1fr 1fr}.sd .doble .visor{display:block;overflow:auto;background:#55534c}.sd .visor img{display:block;width:100%}.sd .visor iframe{width:100%;height:100%;border:0;display:block}.sd .doble>.in{overflow:auto;padding:20px 24px;margin:0;max-width:none;width:100%;display:block}.sd .doble>.in>*+*{margin-top:12px}.sd .doble .ver{display:none}}';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function euro(n) { return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }); }
  function cifra(n) { return n == null || n === '' ? '' : Number(n).toFixed(2).replace('.', ','); }
  function corta(n) { return String(r2(n)).replace('.', ','); }
  // «1.234,56», «1234,56», «1234.56» → número; NaN si no lo es
  function numero(t) {
    t = String(t == null ? '' : t).replace(/[\s€]/g, '');
    if (t === '') return NaN;
    if (t.indexOf(',') !== -1) t = t.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return Number(t);
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    return [].map.call(b, function (x, i) { return (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + (x + 256).toString(16).slice(1); }).join('');
  }
  function sin(t) { return String(t || '').trim().toLowerCase(); }
  function $(s) { return caja.querySelector(s); }

  // Petición con límite de tiempo; si caducó la sesión, se renueva y se repite una vez
  function pedir(url, cuerpo, repetida) {
    var corte = new AbortController(), reloj = setTimeout(function () { corte.abort(); }, 240000), o = { signal: corte.signal };
    if (cuerpo) { o.method = 'POST'; if (cuerpo instanceof FormData) o.body = cuerpo; else { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(cuerpo); } }
    return fetch(url, o).then(function (r) {
      return r.json().catch(function () { return { error: 'El servidor respondió ' + r.status }; }).then(function (d) {
        clearTimeout(reloj);
        if (r.status === 401) {
          var caducada = new Error('La sesión ha caducado: vuelve a entrar y pulsa «Volver a intentar». No se pierde nada.');
          if (repetida || !op.sesion) throw caducada;
          return op.sesion().then(function (si) { if (!si) throw caducada; return pedir(url, cuerpo, true); });
        }
        if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
        return d;
      });
    }, function (e) { clearTimeout(reloj); throw new Error(e.name === 'AbortError' ? 'Ha tardado demasiado' : 'Sin conexión'); });
  }
  function formulario(d, datos) {
    var f = new FormData();
    d.archivos.forEach(function (a) { f.append('archivos', a); });
    if (datos) f.append('datos', JSON.stringify(datos));
    return f;
  }

  // ── Añadir documentos y hojas ──
  function vista(file) { return URL.createObjectURL(file); }
  function esFoto(file) { return /^image\//.test(file.type); }
  // Las fotos pasan por el recorte y se reducen (recorte-documento.js, subir-factura.js)
  function preparar(file) {
    if (!esFoto(file)) return Promise.resolve(file);
    return recortarDocumento(file).then(ORUMSubirFactura.preparar);
  }
  async function anadir(files, destino) {
    files = [].slice.call(files || []);
    for (var i = 0; i < files.length; i++) {
      var f = files[i], pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name), malo = '';
      if (!pdf && !esFoto(f)) malo = 'Formato no admitido: solo PDF o foto';
      else if (pdf && f.size > 25 * 1024 * 1024) malo = 'El PDF pesa demasiado (máximo 25 MB)';
      else { try { f = await preparar(f); } catch (e) { malo = e.message; } }
      if (!caja) return;
      if (destino && !malo && !pdf) { destino.archivos.push(f); destino.vistas.push(vista(f)); }
      else if (destino) alert(malo || 'Solo se pueden añadir fotos como otra hoja');
      else docs.push({ n: ++seq, id: uuid(), nombre: f.name, pdf: pdf, archivos: [f], vistas: [vista(f)], estado: malo ? 'malo' : 'nuevo', error: malo });
      pintar();
    }
  }

  // ── Leer (de dos en dos) ──
  function leer(lista) {
    lista.forEach(function (d) { d.estado = 'cola'; d.error = ''; });
    pintar(); siguiente();
  }
  function siguiente() {
    while (leyendo < 2) {
      var d = docs.filter(function (x) { return x.estado === 'cola'; })[0];
      if (!d) return;
      leyendo++; d.estado = 'leyendo'; pintar();
      leerUno(d);
    }
  }
  function leerUno(d) {
    pedir('/api/facturas-proveedores/leer', formulario(d)).then(function (r) { rellenar(d, r); d.estado = r.duplicada ? 'duplicada' : 'leido'; }, function (e) { d.estado = 'error'; d.error = e.message.replace(/^No se ha podido leer el documento: /, ''); })
      .then(function () { leyendo--; if (!caja) return; if (!actual) pintar(); siguiente(); });
  }
  function rellenar(d, r) {
    var l = r.lectura || {}, alb = r.tipo === 'albaran', iva = (l.lineas_iva || []).map(function (x) { return { tipo: corta(x.tipo), base: cifra(x.base), cuota: cifra(x.cuota) }; });
    d.lectura = l; d.duplicada = r.duplicada || null; d.dudosos = r.dudosos || [];
    d.f = {
      tipo: r.tipo, proveedor: r.proveedor || '', numero: l.numero || '', fecha: l.fecha || '', iva: iva.length ? iva : [{ tipo: '21', base: '', cuota: '' }],
      base: alb && l.base ? cifra(l.base) : '', total: l.total ? cifra(l.total) : '', abono: !!l.es_rectificativa, pago: '', forma: '', vehiculo: !!r.es_vehiculo, matricula: r.matricula_sugerida || '', stock: ''
    };
    d.nuevo = !!r.proveedor_nuevo && !!r.proveedor; d.tocado = false; d.lineas = null; d.errorGuardar = '';
  }
  function aMano(d) { rellenar(d, { tipo: 'factura', lectura: {} }); d.dudosos = []; d.mano = true; d.estado = 'leido'; revisar(d); }

  // ── Lista de documentos ──
  function miniatura(d) {
    return '<div class="mi"' + (d.pdf || d.estado === 'malo' ? '' : ' style="background-image:url(' + d.vistas[0] + ')"') + '><span>' + (d.pdf ? 'PDF' : d.archivos.length + (d.archivos.length === 1 ? ' hoja' : ' hojas')) + '</span></div>';
  }
  function tarjeta(d) {
    var clase = '', t = '', sub = '', der = '', ac = '', f = d.f, quitar = '<button class="en qu" data-quitar="' + d.n + '" aria-label="Quitar">×</button>';
    var dato = f && (f.tipo === 'albaran' ? 'Albarán' : 'Factura') + (f.numero ? ' ' + f.numero : '') + (numero(f.total) ? ' · ' + euro(numero(f.total)) : '');
    if (d.estado === 'nuevo') { t = d.nombre; der = (d.pdf ? '' : '<button class="en" data-hoja="' + d.n + '">+ Otra hoja</button>') + quitar; sub = 'Listo para leer'; }
    else if (d.estado === 'cola' || d.estado === 'leyendo') { t = d.nombre; sub = d.estado === 'cola' ? 'En espera…' : 'Leyendo con la IA…'; }
    else if (d.estado === 'malo') { clase = 'mal'; t = d.nombre; sub = d.error; der = quitar; }
    else if (d.estado === 'error') {
      clase = 'mal'; t = 'No se ha podido leer'; sub = d.error + ' · ' + (d.pdf ? 'El archivo se conserva' : 'La foto se conserva'); der = quitar;
      ac = '<div class="ac"><button class="bt on" data-releer="' + d.n + '">Volver a intentar</button><button class="bt" data-mano="' + d.n + '">Rellenar a mano</button></div>';
    } else if (d.estado === 'leido') {
      var duda = d.errorGuardar || d.dudosos.length || !f.proveedor || !f.fecha;
      clase = duda ? 'ojo' : 'bien'; t = f.proveedor || 'Sin proveedor'; sub = dato + (d.errorGuardar ? ' · Sin guardar: ' + d.errorGuardar : duda ? ' · Hay datos que comprobar' : ''); der = '<button class="en" data-revisar="' + d.n + '">Revisar ›</button>' + quitar;
    } else if (d.estado === 'duplicada') {
      clase = 'ojo'; t = f.proveedor; sub = dato + ' · ' + (d.duplicada.sin_archivo ? 'Ya estaba cargada, pero sin su archivo' : 'Repetida: ya estaba subida' + (d.duplicada.de ? ' («' + d.duplicada.de + '»)' : '')); der = quitar;
      ac = '<div class="ac">' + (d.duplicada.sin_archivo ? '<button class="bt on" data-adjuntar="' + d.n + '"' + (d.ocupado ? ' disabled' : '') + '>Adjuntar este archivo</button>' : '<button class="bt" data-quitar="' + d.n + '">Quitar</button>') + '<button class="bt" data-revisar="' + d.n + '">No es la misma</button></div>' + (d.errorGuardar ? '<div class="er">' + esc(d.errorGuardar) + '</div>' : '');
    } else { clase = 'bien'; t = '✓ ' + f.proveedor; sub = dato; ac = '<div style="width:100%"><small>' + d.resumen.map(esc).join('</small><small>') + '</small></div>' + cruce(d); }
    return '<div class="doc ' + clase + '">' + miniatura(d) + '<div class="tx"><b>' + esc(t) + '</b><small>' + esc(sub) + '</small></div>' + der + ac + '</div>';
  }
  // Albaranes pendientes que puede cubrir la factura recién guardada
  function cruce(d) {
    var c = d.cruce;
    if (!c) return '';
    if (c.hecho) return '<small>✔ ' + esc(c.hecho) + '</small>';
    if (!op.cruzar || !c.ids.length) return '<div class="av">📦 Este proveedor tiene ' + c.pendientes + ' albarán(es) pendiente(s): se cruzan en la ficha de la factura.</div>';
    var dif = r2(c.total_factura - c.suma);
    return '<div class="av" style="width:100%">📦 ' + (c.por_numero ? 'La factura cita' : 'Anteriores a la factura') + ' los albaranes <b>' + esc(c.numeros.join(', ')) + '</b>: suman ' + euro(c.suma) + ' de ' + euro(c.total_factura) + (Math.abs(dif) < 0.05 ? ' (cuadra)' : ' (diferencia ' + euro(dif) + ')') +
      '<br><button class="en" data-cruzar="' + d.n + '"' + (c.ocupado ? ' disabled' : '') + '>Cruzar ' + c.ids.length + ' albarán(es)</button>' + (c.error ? '<div class="er">' + esc(c.error) + '</div>' : '') + '</div>';
  }
  function con(estado) { return docs.filter(function (d) { return d.estado === estado; }); }
  function sinGuardar() { return docs.filter(function (d) { return ['guardado', 'malo', 'duplicada'].indexOf(d.estado) === -1; }); }
  function pintar() {
    if (!caja || actual) return;
    var nuevos = con('nuevo').length, leidos = con('leido').length, enCurso = con('cola').length + con('leyendo').length;
    var arriba = $('.cu') ? $('.cu').scrollTop : 0;
    caja.innerHTML = '<div class="cab"><span>' + (docs.length ? docs.length + (docs.length === 1 ? ' documento' : ' documentos') : 'Subir facturas y albaranes') + '</span><button data-cerrar>' + (op.movil ? 'Inicio' : 'Cerrar') + '</button></div><div class="cu"><div class="in">' +
      (op.movil ? '<div class="dos"><button class="bt gr on" data-camara>📷 Hacer foto</button><button class="bt gr" data-elegir>📄 Elegir archivos</button></div>'
        : '<div class="zona" data-elegir>Arrastra aquí los PDF o fotos, o haz clic para elegirlos</div>') +
      (docs.length ? docs.map(tarjeta).join('') : '<p style="color:#6b6a64">Puedes añadir varios a la vez, mezclando facturas y albaranes: la IA los distingue. Si un documento tiene varias hojas, usa «+ Otra hoja». No se guarda nada hasta que lo revises y des el OK.</p>') +
      '</div></div>' + (docs.length ? '<div class="pie"><div class="in">' + (nuevos ? '<button class="ok" data-leer>Leer ' + nuevos + (nuevos === 1 ? ' documento' : ' documentos') + '</button>'
        : leidos ? '<button class="ok" data-revisar-todo>Revisar (' + leidos + ')</button>' : enCurso ? '<button class="ok" disabled>Leyendo…</button>' : '<button class="ok" data-cerrar>Terminar</button>') + '</div></div>' : '');
    $('.cu').scrollTop = arriba;
  }

  // ── Revisar uno ──
  function revisar(d) {
    actual = d;
    if (d.f.stock === 'si' && d.lineas && d.version !== version && !d.guardado) casar(d, d.lineas); // otro documento ha sumado mientras
    pintarRevision(true);
  }
  function volver() { actual = null; pintar(); }
  function campo(d, k, t, extra, dudoso) {
    var du = d.dudosos.indexOf(dudoso || k) !== -1;
    return '<label class="c' + (du ? ' du' : '') + '">' + t + (du ? ' · comprobar' : '') + '<input data-f="' + k + '" autocomplete="off" value="' + esc(d.f[k]) + '" ' + (extra || '') + '></label>';
  }
  function dosBotones(k, v, a, b) { return '<div class="dos"><button class="bt' + (v === a[0] ? ' on' : '') + '" data-pon="' + k + '" data-v="' + a[0] + '">' + a[1] + '</button><button class="bt' + (v === b[0] ? ' on' : '') + '" data-pon="' + k + '" data-v="' + b[0] + '">' + b[1] + '</button></div>'; }
  function opcion(v, t, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(t) + '</option>'; }
  function htmlImportes(d) {
    var f = d.f, dec = 'inputmode="decimal"';
    if (f.tipo === 'albaran') return '<div class="dos">' + campo(d, 'base', 'Base (si la pone)', dec) + campo(d, 'total', 'Total (si lo pone)', dec) + '</div>';
    var du = function (k) { return d.dudosos.indexOf(k) !== -1 ? ' du' : ''; };
    return f.iva.map(function (x, i) {
      return '<div class="tres"><label class="c">IVA %<input data-iva="' + i + '" data-k="tipo" ' + dec + ' value="' + esc(x.tipo) + '"></label><label class="c' + du('base') + '">Base<input data-iva="' + i + '" data-k="base" ' + dec + ' value="' + esc(x.base) + '"></label><label class="c' + du('iva') + '">IVA<input data-iva="' + i + '" data-k="cuota" ' + dec + ' value="' + esc(x.cuota) + '"></label></div>';
    }).join('') + '<div class="dos" style="align-items:end">' + campo(d, 'total', 'Total', dec) + '<button class="en" data-masiva style="text-align:left">+ Otro tipo de IVA</button></div>' +
      '<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-abono style="width:20px;height:20px"' + (f.abono ? ' checked' : '') + '> Es un abono o devolución (resta)</label>';
  }
  function htmlPago(d) {
    var f = d.f, fija = vehiculos.some(function (v) { return v.matricula === f.matricula; }), otro = f.otro || (!!f.matricula && !fija);
    return '<div class="tit">¿Está pagada?</div>' + dosBotones('pago', f.pago, ['pagada', 'Pagada'], ['pendiente', 'Pendiente']) +
      (f.pago === 'pagada' ? '<select class="sel" data-s="forma" aria-label="Con qué se ha pagado">' + opcion('', '¿Con qué se ha pagado?', !f.forma) + formas.map(function (x) { return opcion(x, x, x === f.forma); }).join('') + '</select>' : '') +
      (f.vehiculo ? '<label class="c">Vehículo<select data-s="matricula">' + opcion('', 'Matrícula…', !f.matricula && !otro) + vehiculos.map(function (v) { return opcion(v.matricula, v.label, v.matricula === f.matricula); }).join('') + opcion('__otro__', 'Otro (nota)', otro) + '</select></label>' +
        (otro ? '<label class="c">Nota<input data-f="matricula" autocomplete="off" placeholder="VMS, Isabella…" value="' + esc(fija ? '' : f.matricula) + '"></label>' : '') : '<button class="en" data-vehiculo style="align-self:flex-start">¿Es de un vehículo?</button>');
  }
  function htmlStock(d) {
    if (!op.almacen) return '';
    var h = '<div class="tit">¿Sumar el material al stock?</div>' + dosBotones('stock', d.f.stock, ['si', 'Sí, sumar'], ['no', 'No sumar']);
    if (d.f.stock !== 'si') return h;
    if (d.leyendoLineas) return h + '<p>Leyendo las líneas con la IA, puede tardar un minuto…</p>';
    if (d.errorLineas) return h + '<div class="er">' + esc(d.errorLineas) + '</div><button class="bt" data-lineas>Volver a intentar</button>';
    if (!d.lineas) return h;
    if (!d.lineas.length) return h + '<div class="av">No se ha encontrado ninguna línea de material. Elige «No sumar».</div>';
    h += (d.relacionado || d.lineas.some(function (l) { return l.ya; }) ? '<div class="av">⚠ Parte de esto ya entró con ' + (d.f.tipo === 'factura' ? 'su albarán' : 'su factura') + ': ya está descontado de «Sumar». Revísalo.</div>' : '');
    h += d.lineas.map(function (l, i) {
      var a = almacen.articulos.filter(function (y) { return String(y.id) === l.art; })[0], suya = a ? a.unidad || 'Unidad' : l.unidad;
      return '<div class="li' + (l.art ? '' : ' no') + '"><b>' + esc(l.descripcion) + '</b><label class="c">En el inventario<select data-linea="' + i + '" data-k="art">' + opcion('', 'No sumar esta línea', !l.art) + opcion('nuevo', '➕ Crear artículo nuevo', l.art === 'nuevo') +
        almacen.articulos.map(function (a) { return opcion(a.id, a.articulo, String(a.id) === l.art); }).join('') + '</select></label>' +
        (l.avisos || []).map(function (a) { return '<div class="av">⚠ Ya entraron ' + corta(a.cantidad) + ' el ' + esc(a.fecha.split('-').reverse().join('/')) + ' ' + esc(a.como) + '. Si es este mismo material, pon Sumar 0.</div>'; }).join('') +
        (l.dudoso ? '<div class="av">⚠ Son ' + corta(l.cantidad) + ' piezas y no pone cuántas trae cada caja. Pon tú las cajas y el precio de cada una.</div>' : '') +
        (a && sin(suya) !== sin(l.leida) ? '<div class="av">⚠ En el inventario se cuenta por «' + esc(suya) + '» y aquí viene por «' + esc(l.leida) + '». Pon la cantidad en «' + esc(suya) + '».</div>' : '') +
        (a ? '<small style="color:#6b6a64">Familia: ' + esc((a.areas || []).map(function (k) { return almacen.areas[k] || k; }).join(', ') || '—') + '</small>' : '') +
        (l.art === 'nuevo' ? '<label class="c">Familia<select data-linea="' + i + '" data-k="area">' + opcion('', 'Elige la familia…', !l.area) + Object.keys(almacen.areas).map(function (k) { return opcion(k, almacen.areas[k], k === l.area); }).join('') + '</select></label>' : '') +
        (l.art === 'nuevo' ? '<label class="c">Se cuenta por<input data-linea="' + i + '" data-k="unidad" autocomplete="off" list="sd-uni" value="' + esc(l.unidad) + '"></label>' : '') +
        (l.art ? '<div class="dos"><label class="c">Sumar (pone ' + corta(l.cantidad) + (l.leida === 'Unidad' ? '' : ' × ' + esc(l.leida)) + (l.ya ? ', ya entraron ' + corta(l.ya) : '') + ')<input data-linea="' + i + '" data-k="sumar" inputmode="decimal" autocomplete="off" value="' + esc(l.sumar) + '"></label><label class="c">Precio sin IVA<input data-linea="' + i + '" data-k="precio" inputmode="decimal" autocomplete="off" value="' + esc(l.precio) + '"></label></div>' : '') + '</div>';
    }).join('');
    return h + '<datalist id="sd-uni"><option value="Unidad"><option value="Caja"><option value="Caja de 100"><option value="Paquete"><option value="Bolsa"><option value="Rollo"><option value="Garrafa"></datalist>';
  }
  function htmlVisor(d) {
    if (d.pdf) return '<div class="visor">' + (op.movil ? '' : '<iframe title="Documento" src="' + d.vistas[0] + '"></iframe>') + '</div>';
    return '<div class="visor">' + d.vistas.map(function (v) { return '<img src="' + v + '" alt="">'; }).join('') + '</div>';
  }
  function pintarRevision(desdeArriba) {
    var d = actual, f = d.f, cola = con('leido'), zona = desdeArriba ? null : $('.doble>.in'), y = zona ? [zona.scrollTop, $('.cu').scrollTop] : [0, 0], bloqueo = d.ocupado ? ' inert' : '';
    if (d.guardado) return pintarSoloStock(d);
    caja.innerHTML = '<div class="cab"><span>' + (f.tipo === 'albaran' ? 'Albarán' : 'Factura') + (cola.length > 1 ? ' · quedan ' + cola.length : '') + '</span><button data-volver' + (d.ocupado ? ' disabled' : '') + '>Volver</button></div>' +
      '<div class="cu doble">' + htmlVisor(d) + '<div class="in"' + bloqueo + '>' +
      (d.pdf ? '<a class="ver" style="text-align:center;text-decoration:none" target="_blank" rel="noopener" href="' + d.vistas[0] + '"><span>📄 Abrir el PDF</span></a>' : '<button class="ver" data-ampliar><img src="' + d.vistas[0] + '" alt=""><span>Toca para ampliar' + (d.archivos.length > 1 ? ' · ' + d.archivos.length + ' hojas' : '') + '</span></button>') +
      dosBotones('tipo', f.tipo, ['factura', 'Factura'], ['albaran', 'Albarán']) +
      (d.lectura.dudas ? '<div class="av">⚠ ' + esc(d.lectura.dudas) + '</div>' : d.lectura.confianza === 'baja' ? '<div class="av">⚠ No se lee bien: comprueba todos los datos.</div>' : '') +
      campo(d, 'proveedor', 'Proveedor' + (d.nuevo ? ' (nuevo)' : ''), 'list="sd-prov"') + '<datalist id="sd-prov">' + proveedores.map(function (p) { return '<option value="' + esc(p) + '">'; }).join('') + '</datalist>' +
      '<div class="dos">' + campo(d, 'numero', 'Número') + campo(d, 'fecha', 'Fecha', 'type="date"') + '</div>' + htmlImportes(d) + '<div class="av" data-cuadre hidden></div>' +
      ((d.lectura.periodos || []).length > 1 && f.tipo === 'factura' ? '<div class="av">Cobra ' + d.lectura.periodos.length + ' periodos y se guarda uno a uno. Si cambias los importes, se guarda como un solo cobro.</div>' : '') +
      (f.tipo === 'albaran' ? '<p style="color:#6b6a64">Queda pendiente hasta que llegue la factura. No cuenta como gasto.</p>' : htmlPago(d)) + '<div data-stock style="display:flex;flex-direction:column;gap:12px">' + htmlStock(d) + '</div></div></div>' +
      '<div class="pie"><div class="in"><div class="er" data-error' + (d.errorGuardar ? '' : ' hidden') + '>' + esc(d.errorGuardar || '') + '</div><button class="ok" data-ok' + (d.ocupado || d.leyendoLineas ? ' disabled' : '') + '>' + (d.ocupado ? 'Guardando…' : d.errorGuardar ? 'Volver a intentar' : cola.length > 1 ? 'OK, guardar y siguiente' : 'OK, guardar') + '</button></div></div>';
    $('.doble>.in').scrollTop = y[0]; $('.cu').scrollTop = y[1];
    cuadre(d);
  }
  // El documento ya está guardado pero el stock ha fallado: solo se repite el stock
  function pintarSoloStock(d) {
    caja.innerHTML = '<div class="cab"><span>' + esc(d.f.proveedor) + '</span></div><div class="cu"><div class="in"' + (d.ocupado ? ' inert' : '') + '><div class="av">El documento ya está guardado, pero no se ha podido sumar al stock.</div>' + '<div data-stock style="display:flex;flex-direction:column;gap:12px">' + htmlStock(d) + '</div></div></div>' +
      '<div class="pie"><div class="in"><div class="er" data-error>' + esc(d.errorGuardar || '') + '</div><button class="ok" data-ok' + (d.ocupado ? ' disabled' : '') + '>' + (d.ocupado ? 'Guardando…' : d.f.stock === 'no' ? 'Dejarlo sin sumar' : 'Volver a intentar') + '</button></div></div>';
  }
  function cuadre(d) {
    var e = $('[data-cuadre]'), f = d.f;
    if (!e) return;
    var suma = f.iva.reduce(function (s, x) { return s + (numero(x.base) || 0) + (numero(x.cuota) || 0); }, 0) - (Number(d.lectura.retencion_importe) || 0), total = numero(f.total);
    e.hidden = f.tipo === 'albaran' || !(total >= 0) || Math.abs(suma - total) < 0.05;
    e.textContent = '⚠ Base + IVA' + (Number(d.lectura.retencion_importe) ? ' − retención' : '') + ' da ' + euro(suma) + ', pero el total pone ' + euro(total) + '.';
  }

  // ── Stock ──
  function datosDoc(d) { return { tipo: d.f.tipo, proveedor: d.f.proveedor.trim(), numero: d.f.numero.trim(), fecha: d.f.fecha, albaranes: d.lectura.albaranes || [] }; }
  // Con líneas ya leídas solo se vuelven a casar (no se gasta otra lectura)
  function casar(d, lineas) {
    var datos = datosDoc(d), clave = JSON.stringify(datos), pedido = d.pedido = {}; // si se pide otra vez, la respuesta vieja no cuenta
    if (lineas) datos.lineas = lineas.map(function (l) { return { descripcion: l.descripcion, cantidad: l.cantidad, precio: l.leido, unidad: l.leida, envase_dudoso: l.dudoso }; });
    d.leyendoLineas = true; d.errorLineas = '';
    Promise.all([pedir('/api/almacen/lineas-documento', lineas ? formulario({ archivos: [] }, datos) : formulario(d, datos)), pedir('/api/almacen')]).then(function (r) {
      if (d.pedido !== pedido) return;
      almacen = { areas: r[1].areas, articulos: r[1].articulos.sort(function (a, b) { return a.articulo.localeCompare(b.articulo, 'es'); }) };
      d.lineas = r[0].lineas.map(function (l) { return { descripcion: l.descripcion, cantidad: l.cantidad, leido: l.precio, leida: l.unidad || 'Unidad', unidad: l.unidad || 'Unidad', dudoso: !!l.envase_dudoso, ya: l.ya, avisos: l.avisos, art: l.articulo_id ? String(l.articulo_id) : (Number(l.sumar) > 0 ? 'nuevo' : ''), sumar: corta(l.sumar), precio: l.precio ? String(l.precio).replace('.', ',') : '' }; });
      d.relacionado = r[0].relacionado; d.version = version;
    }, function (e) { if (d.pedido === pedido) d.errorLineas = 'No se han podido leer las líneas: ' + e.message; })
      .then(function () { if (d.pedido !== pedido) return; d.leyendoLineas = false; if (d.lineas && !d.guardado && JSON.stringify(datosDoc(d)) !== clave) casar(d, d.lineas); pintarStock(d); }); // si se cambiaron datos mientras tanto, se casa otra vez
  }

  // Solo esta parte: si se está escribiendo en otro campo no se pierde el cursor
  function pintarStock(d) {
    if (!caja || actual !== d || d.ocupado) return;
    $('[data-stock]').innerHTML = htmlStock(d);
    $('[data-ok]').disabled = !!d.leyendoLineas;
  }

  // ── Guardar ──
  function fallo(d) {
    var f = d.f, factura = f.tipo === 'factura', no = function (v) { var n = numero(v); return !(n >= 0); };
    if (!d.guardado) {
      if (!f.proveedor.trim()) return 'Falta el proveedor';
      if (!f.fecha) return 'Falta la fecha';
      if (factura && f.iva.some(function (x) { return no(x.tipo) || no(x.base) || no(x.cuota); })) return 'Revisa la base y el IVA';
      if (factura ? no(f.total) : (f.total && no(f.total)) || (f.base && no(f.base))) return 'Revisa el total';
      if (factura && !f.pago) return 'Indica si está pagada o pendiente';
      if (factura && f.pago === 'pagada' && !f.forma) return 'Indica con qué se ha pagado';
    }
    if (op.almacen && !f.stock) return 'Indica si se suma al stock o no';
    if (f.stock === 'si') {
      if (!d.lineas) return 'Espera a que se lean las líneas o elige «No sumar»';
      var van = d.lineas.filter(function (l) { return l.art; });
      if (van.some(function (l) { return l.art === 'nuevo' && !l.area && numero(l.sumar) > 0; })) return 'Elige la familia de cada artículo nuevo';
      if (van.some(function (l) { return no(l.sumar) || (l.precio && no(l.precio)); })) return 'Revisa las cantidades y los precios del stock';
      if (!van.some(function (l) { return numero(l.sumar) > 0 || (l.art !== 'nuevo' && numero(l.precio) > 0); })) return 'No hay ninguna línea que sumar: elige artículos o «No sumar»';
    }
    return '';
  }
  function datosGuardar(d) {
    var f = d.f, x = datosDoc(d);
    x.id = d.id; x.lectura = d.lectura; x.total = isNaN(numero(f.total)) ? '' : numero(f.total);
    if (f.tipo === 'albaran') { x.base = isNaN(numero(f.base)) ? '' : numero(f.base); return x; }
    x.lineas_iva = f.iva.map(function (l) { return { tipo: numero(l.tipo), base: numero(l.base), cuota: numero(l.cuota) }; });
    x.importes_cambiados = !!d.tocado; x.es_rectificativa = f.abono; x.pago = f.pago; x.formaPago = f.pago === 'pagada' ? f.forma : ''; x.matricula = f.vehiculo ? f.matricula.trim() : '';
    return x;
  }
  function guardar(d) {
    d.errorGuardar = fallo(d);
    if (d.errorGuardar) { var e = $('[data-error]'); e.hidden = false; e.textContent = d.errorGuardar; d.errorGuardar = ''; return; }
    d.ocupado = true; pintarRevision();
    (d.guardado ? Promise.resolve(d.guardado) : pedir('/api/facturas-proveedores/guardar', formulario(d, datosGuardar(d)))).then(function (r) {
      if (r.duplicada) { d.duplicada = r.duplicada; d.estado = 'duplicada'; d.ocupado = false; return volver(); }
      d.guardado = r; d.f.proveedor = r.proveedor || d.f.proveedor; if (r.albaranes) d.cruce = r.albaranes;
      if (d.f.stock !== 'si') return acabar(d, op.almacen ? 'Sin sumar al stock' : '');
      var lineas = d.lineas.filter(function (l) { return l.art; }).map(function (l) { return { descripcion: l.descripcion, articulo_id: l.art, area: l.area || '', unidad: l.unidad.trim() || 'Unidad', cantidad: String(numero(l.sumar)), precio: l.precio ? String(numero(l.precio)) : '' }; });
      var enviar = pedir('/api/almacen/documentos/' + r.tipo + '/' + encodeURIComponent(r.id) + '/cargar', { lineas: lineas });
      return enviar.then(function (s) { version++; acabar(d, 'Inventario: ' + s.lineas + (s.lineas === 1 ? ' línea guardada' : ' líneas guardadas')); }, function (e) {
        if (/ya está cargado/.test(e.message)) { version++; return acabar(d, 'Ya constaba en el inventario: compruébalo allí'); } // se cargó y se perdió la respuesta
        throw e;
      });
    }).catch(function (e) { d.ocupado = false; d.errorGuardar = e.message; if (caja && actual === d) pintarRevision(); });
  }
  function acabar(d, stock) {
    d.ocupado = false; d.estado = 'guardado'; d.errorGuardar = '';
    d.resumen = [d.f.tipo === 'albaran' ? 'Pendiente de factura' : d.f.pago === 'pagada' ? 'Pagada · ' + d.f.forma : 'Pendiente de pago', stock].filter(Boolean);
    var sig = con('leido')[0];
    if (sig) revisar(sig); else volver();
  }
  function adjuntar(d) {
    var x = datosGuardar(d); x.adjuntar = true; x.pago = 'pendiente';
    d.ocupado = true; d.errorGuardar = ''; pintar();
    pedir('/api/facturas-proveedores/guardar', formulario(d, x)).then(function (r) {
      if (!r.adjuntado) throw new Error('No se ha podido adjuntar');
      d.estado = 'guardado'; d.resumen = ['Archivo adjuntado a la factura que ya estaba'];
    }).catch(function (e) { d.errorGuardar = e.message; }).then(function () { d.ocupado = false; pintar(); });
  }
  function cruzar(d) {
    var c = d.cruce; c.ocupado = true; c.error = ''; pintar();
    pedir('/api/albaranes/cruzar', { fileId: d.guardado.fileId, ids: c.ids }).then(function (r) { c.hecho = r.cruzados + ' albarán(es) cruzado(s) con esta factura'; }, function (e) { c.error = 'No se ha cruzado: ' + e.message; }).then(function () { c.ocupado = false; pintar(); });
  }
  function ampliar(d) {
    var g = document.createElement('div'); g.className = 'gran';
    g.innerHTML = '<div class="cab"><span>Toca para acercar</span><button data-cerrar-gran>Cerrar</button></div><div class="z">' + d.vistas.map(function (v) { return '<img src="' + v + '" alt="">'; }).join('') + '</div>';
    g.querySelector('.z').onclick = function () { this.classList.toggle('x2'); };
    caja.appendChild(g);
  }

  // ── Abrir y cerrar ──
  function cerrar(desdeAtras) {
    if (docs.some(function (d) { return d.ocupado; })) return false;
    var n = sinGuardar().length;
    if (n && !confirm('Hay ' + n + (n === 1 ? ' documento' : ' documentos') + ' sin guardar. Si sales, se pierden. ¿Salir igualmente?')) return false;
    var hechos = con('guardado').length, fin = op.alCerrar;
    docs.forEach(function (d) { d.vistas.forEach(function (v) { URL.revokeObjectURL(v); }); });
    caja.remove(); caja = null; docs = []; actual = null;
    window.removeEventListener('beforeunload', antesDeSalir); window.removeEventListener('popstate', atras);
    if (conHistorial && !desdeAtras) history.back();
    conHistorial = false;
    if (fin) fin(hechos);
    return true;
  }
  function antesDeSalir(e) { if (sinGuardar().length) { e.preventDefault(); e.returnValue = ''; } }
  // Botón «atrás» del móvil: de la revisión a la lista, y de la lista fuera (preguntando)
  function atras() {
    var gran = $('.gran');
    if (gran) gran.remove(); else if (actual) { if (!actual.ocupado && !actual.guardado) volver(); } else if (cerrar(true)) return;
    history.pushState({ sd: 1 }, '');
  }
  function doc(n) { return docs.filter(function (d) { return d.n === Number(n); })[0]; }
  function elegir(capturar, destino) {
    var i = document.createElement('input');
    i.type = 'file'; i.accept = capturar || destino ? 'image/*' : 'application/pdf,image/jpeg,image/png,image/webp';
    if (capturar) i.setAttribute('capture', 'environment'); else i.multiple = true;
    i.onchange = function () { anadir(i.files, destino); };
    hoja = i; i.click(); // la referencia evita que iOS lo descarte antes de elegir
  }
  function clic(e) {
    var b = e.target.closest('button,[data-elegir]');
    if (!b) return;
    var x = b.dataset, d = actual;
    if ('cerrar' in x) return cerrar();
    if ('camara' in x) return elegir(true);
    if ('elegir' in x) return elegir(false);
    if (x.hoja) return elegir(false, doc(x.hoja));
    if (x.quitar) { docs = docs.filter(function (y) { return y !== doc(x.quitar); }); return pintar(); }
    if ('leer' in x) return leer(con('nuevo'));
    if (x.releer) return leer([doc(x.releer)]);
    if (x.mano) return aMano(doc(x.mano));
    if (x.revisar) { d = doc(x.revisar); if (d.estado === 'duplicada') { d.estado = 'leido'; } return revisar(d); }
    if ('revisarTodo' in x) return revisar(con('leido')[0]);
    if (x.adjuntar) return adjuntar(doc(x.adjuntar));
    if (x.cruzar) return cruzar(doc(x.cruzar));
    if ('cerrarGran' in x) return $('.gran').remove();
    if (!d) return;
    if ('volver' in x) return volver();
    if ('ampliar' in x) return ampliar(d);
    if ('ok' in x) return guardar(d);
    if ('lineas' in x) { casar(d, d.lineas); return pintarRevision(); }
    if ('masiva' in x) { d.f.iva.push({ tipo: '10', base: '', cuota: '' }); return pintarRevision(); }
    if ('vehiculo' in x) { d.f.vehiculo = true; return pintarRevision(); }
    if (x.pon) {
      if (d.f[x.pon] === x.v) return;
      d.f[x.pon] = x.v; d.errorGuardar = '';
      if (x.pon === 'stock' && x.v === 'si' && !d.lineas && !d.leyendoLineas) casar(d);
      if (x.pon === 'tipo') recasar(d);
      pintarRevision();
    }
  }
  // Cambia el tipo, el proveedor, el número o la fecha: puede haber otro documento relacionado
  function recasar(d) { if (d.lineas && d.f.stock === 'si') { casar(d, d.lineas); return true; } if (d.lineas) d.version = -1; }
  function escribir(e) {
    var x = e.target.dataset, d = actual;
    if (!d) return;
    if (x.f) { d.f[x.f] = e.target.value; if (x.f === 'total') d.tocado = true; }
    else if (x.iva) { d.f.iva[x.iva][x.k] = e.target.value; d.tocado = true; }
    else if (x.linea && x.k !== 'art') d.lineas[x.linea][x.k] = e.target.value;
    else return;
    cuadre(d);
  }
  function cambiar(e) {
    var x = e.target.dataset, d = actual, v = e.target.value;
    if (!d) return;
    if (x.s === 'matricula') { d.f.otro = v === '__otro__'; d.f.matricula = d.f.otro ? '' : v; pintarRevision(); }
    else if (x.s) d.f[x.s] = v;
    else if (x.k === 'art') { d.lineas[x.linea].art = v; pintarStock(d); }
    else if (x.k === 'area') d.lineas[x.linea].area = v;
    else if ('abono' in x) d.f.abono = e.target.checked;
    else if (['proveedor', 'numero', 'fecha'].indexOf(x.f) !== -1 && recasar(d)) pintarStock(d);
  }
  function soltar(e) { e.preventDefault(); if (!actual && e.type === 'drop') anadir(e.dataTransfer.files); }

  window.abrirSubirDocumentos = function (opciones) {
    if (caja) return;
    op = opciones || {}; docs = []; actual = null; version = 0;
    if (!document.getElementById('sd-css')) { var st = document.createElement('style'); st.id = 'sd-css'; st.textContent = CSS; document.head.appendChild(st); }
    caja = document.createElement('div'); caja.className = 'sd';
    caja.addEventListener('click', clic); caja.addEventListener('input', escribir); caja.addEventListener('change', cambiar);
    caja.addEventListener('dragover', soltar); caja.addEventListener('drop', soltar);
    document.body.appendChild(caja);
    window.addEventListener('beforeunload', antesDeSalir);
    if (op.movil) { conHistorial = true; history.pushState({ sd: 1 }, ''); window.addEventListener('popstate', atras); }
    pintar();
    var repintar = function () { if (caja && actual && !caja.contains(document.activeElement)) pintarRevision(); };
    ORUMSubirFactura.cargarFormas().then(function (l) { formas = l; repintar(); });
    pedir('/api/vehiculos/lista').then(function (r) { vehiculos = r.vehiculos || []; repintar(); }).catch(function () {});
    pedir('/api/facturas-proveedores/proveedores').then(function (r) { proveedores = r.proveedores || []; repintar(); }).catch(function () {});
  };
  // Mientras se vuelve a teclear el PIN la pantalla se aparta sin perder nada
  window.apartarSubirDocumentos = function (si) { if (caja) caja.style.display = si ? 'none' : ''; };
})();
