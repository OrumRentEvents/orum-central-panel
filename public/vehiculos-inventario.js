// Vehículos → Inventario (dic 2026): repuestos y consumibles del garaje.
// Usa las utilidades de vehiculos.js (vehApi, vehEsc, vehFiltrar…). API en
// lib/vehiculosInventario.js: el stock es la suma de los movimientos.
let invDatos = null, invCategoria = '', invVehiculo = '', invSolo = '', invRetirados = false, invAbierto = null;
const INV_ESTADO = { ok: ['Disponible', 'var(--green)'], reponer: ['Reponer', 'var(--orange)'], agotado: ['Agotado', 'var(--red)'] };
const INV_TIPO = { entrada: 'Entrada', uso: 'Uso', ajuste: 'Recuento' };
const invPuede = () => !(usuarioActual && usuarioActual.solo_lectura);
const invArt = id => invDatos.articulos.find(a => a.id === id);
const invVehTxt = id => { const v = invDatos.vehiculos.find(x => x.id === id); return v ? (v.matricula || vehNombre(v)) : ''; };
const invSirve = (a, vid) => a.para_toda || a.vehiculos.includes(Number(vid));

// La misma pantalla sirve dentro de Inventario → Vehículos (public/almacen.js)
const invCont = () => document.getElementById('inv-cont') || document.getElementById('content-body');

// Lo último que se cargó se enseña al momento y se pone al día por detrás
let invPedidoEn = 0;
const invSinFirma = d => JSON.stringify(d, (k, v) => k === 'foto' && v ? v.split('?')[0] : v);
async function invPedir() {
  const retirados = invRetirados, anterior = invDatos;
  const d = await vehApi('/api/vehiculos/inventario' + (retirados ? '?inactivos=1' : ''));
  d.retirados = retirados;
  // Misma foto, misma dirección: así no se vuelve a descargar (el enlace dura 8 h)
  if (anterior && Date.now() - invPedidoEn < 6 * 36e5) d.articulos.forEach(a => {
    const v = anterior.articulos.find(x => x.id === a.id);
    if (v && v.foto && a.foto && v.foto.split('?')[0] === a.foto.split('?')[0]) a.foto = v.foto;
  });
  else invPedidoEn = Date.now();
  return d;
}
// Se llama al abrir Inventario, para que la pestaña Vehículos salga sin esperar
function invAdelantar() {
  if (!invDatos) invPedir().then(d => { if (!invDatos) invDatos = d; }).catch(() => {});
}

async function cargarInventarioVehiculos() {
  if (!document.getElementById('inv-cont')) {
    document.getElementById('content-title').textContent = 'Vehículos · Inventario';
    marcarMenuActivo('menu-item-veh-inventario');
  }
  const body = invCont();
  const guardado = invDatos && invDatos.retirados === invRetirados;
  if (guardado) pintarInventario();
  else if (!document.getElementById('inv-lista')) body.innerHTML = '<p class="loading-text">Cargando inventario...</p>';
  const marca = body.firstElementChild;
  try {
    const d = await invPedir();
    const igual = guardado && invSinFirma(d) === invSinFirma(invDatos);
    invDatos = d;
    // Si ya se ha cambiado de pantalla o hay un formulario abierto, no se repinta
    const form = document.getElementById('inv-form');
    if (!igual && marca && marca.isConnected && !(form && form.innerHTML)) pintarInventario();
  } catch (err) {
    if (marca && marca.isConnected) body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

function pintarInventario() {
  almCerrarVentanas();
  const todos = invDatos.articulos.filter(a => a.activo !== false);
  const cats = [...new Set(todos.map(a => a.categoria))].sort((a, b) => a.localeCompare(b, 'es'));
  const pedir = todos.filter(a => a.estado !== 'ok'), revisar = todos.filter(a => a.revisar);
  const lista = invDatos.articulos.filter(a => (!invCategoria || a.categoria === invCategoria) && (!invVehiculo || invSirve(a, invVehiculo)) &&
    (invSolo === 'reponer' ? a.activo !== false && a.estado !== 'ok' : invSolo === 'revisar' ? a.activo !== false && a.revisar : true));
  const chip = (id, txt) => `<button class="veh-btn${invSolo === id ? ' prim' : ''}" onclick="invSolo='${id}'; pintarInventario()">${txt}</button>`;
  invCont().innerHTML = `
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${almCifra('Artículos', todos.length, "invDetalle('')")}${almCifra('Para reponer', pedir.length, "invDetalle('reponer')")}${almCifra('Por revisar', revisar.length, "invDetalle('revisar')")}
    </div>
    ${document.getElementById('inv-cont') ? almFamilias() : ''}
    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
      ${vehBuscadorHtml('Buscar artículo, referencia, matrícula...')}
      <select class="veh-btn" onchange="invCategoria=this.value; pintarInventario()"><option value="">Todas las categorías</option>${cats.map(c => `<option ${c === invCategoria ? 'selected' : ''}>${vehEsc(c)}</option>`).join('')}</select>
      <select class="veh-btn" onchange="invVehiculo=this.value; pintarInventario()"><option value="">Todos los vehículos</option>${invDatos.vehiculos.map(v => `<option value="${v.id}" ${String(v.id) === invVehiculo ? 'selected' : ''}>${vehEsc(v.matricula || '')} · ${vehEsc(vehNombre(v))}</option>`).join('')}</select>
      ${chip('', 'Todo')}${chip('reponer', 'Para reponer')}${chip('revisar', 'Por revisar')}
      <label style="font-size:12.5px; display:flex; gap:5px; align-items:center;"><input type="checkbox" ${invRetirados ? 'checked' : ''} onchange="invRetirados=this.checked; cargarInventarioVehiculos()"> Retirados</label>
      ${invSolo === 'reponer' && pedir.length ? '<button class="veh-btn" id="inv-copiar" onclick="invCopiarPedido()">Copiar lista</button>' : ''}
      ${invPuede() ? '<button class="veh-btn prim" style="margin-left:auto;" onclick="invFormArticulo(null)">+ Nuevo artículo</button>' : ''}
    </div>
    <div class="veh-seccion veh-tabla-wrap" id="inv-lista">
      ${lista.length ? `<table><thead><tr><th></th><th>Artículo</th><th>Categoría</th><th>Sirve a</th><th>Ubicación</th><th style="text-align:right;">Mín.</th><th style="text-align:center;">Cantidad</th><th>Estado</th><th></th></tr></thead>
        <tbody>${lista.map(invFila).join('')}</tbody></table>` : '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">No hay artículos con este filtro.</p>'}
    </div>`;
  vehFiltrar();
  if (invAbierto && lista.some(a => a.id === invAbierto)) invCargarHistorial(invAbierto);
}

function invDetalle(que) {
  const l = invDatos.articulos.filter(a => a.activo !== false && (que === 'reponer' ? a.estado !== 'ok' : que === 'revisar' ? a.revisar : true));
  almPopup(que === 'reponer' ? 'Para reponer' : que === 'revisar' ? 'Por revisar' : 'Artículos', ['Artículo', 'Categoría', 'Ubicación', 'Mínimo', 'Hay', que === 'revisar' ? 'Qué revisar' : 'Estado'],
    l.map(a => [a.articulo, a.categoria, a.ubicacion || '—', vehNum(a.minimo), vehNum(a.stock) + ' ' + a.unidad, que === 'revisar' ? a.revisar : INV_ESTADO[a.estado][0]]));
}

function invFila(a) {
  const [txt, color] = INV_ESTADO[a.estado];
  const sirve = a.para_toda ? 'Toda la flota' : a.vehiculos.map(invVehTxt).filter(Boolean).join(', ');
  const filtro = [a.codigo, a.articulo, a.referencia, a.especificacion, a.categoria, a.subtipo, sirve, a.compatible_texto, a.ubicacion, a.notas].filter(Boolean).join(' ');
  const mover = invPuede() && a.activo !== false;
  return `<tr class="veh-filtrable" data-filtro="${vehEsc(filtro)}" style="${a.activo === false ? 'opacity:.55;' : ''}">
      <td style="width:88px;">${a.foto ? `<img data-recortar src="${vehEsc(a.foto)}" alt="" onclick="invVerFoto(${a.id})" style="width:80px; height:80px; object-fit:contain; cursor:pointer;">` : ''}</td>
      <td><a href="#" onclick="abrirFicha('vehiculos', ${a.id}); return false;"><b>${vehEsc(a.articulo)}</b></a>${a.tiene_foto ? ` <a href="#" onclick="invVerFoto(${a.id}); return false;" title="Ver foto">📷</a>` : ''}
        <div class="veh-sub">${vehEsc([a.codigo, a.referencia, a.especificacion].filter(Boolean).join(' · '))}${a.notas ? '<br>' + vehEsc(a.notas) : ''}</div>
        ${a.revisar ? `<div style="font-size:11.5px; color:#b45309; margin-top:2px;">⚠ ${vehEsc(a.revisar)}</div>` : ''}</td>
      <td>${vehEsc(a.categoria)}<div class="veh-sub">${vehEsc(a.subtipo || '')}</div></td>
      <td style="max-width:220px;">${sirve ? vehEsc(sirve) : '<span style="color:var(--text-muted);">' + vehEsc(a.compatible_texto || '—') + '</span>'}</td>
      <td>${vehEsc(a.ubicacion || '—')}</td>
      <td style="text-align:right;">${vehNum(a.minimo)}</td>
      <td style="white-space:nowrap; text-align:center;">${mover ? `<button class="veh-btn mini" title="Usar" ${a.stock > 0 ? '' : 'disabled'} onclick="invFormMovimiento(${a.id}, 'uso')">−</button>` : ''}
        <b style="font-size:15px; margin:0 6px;">${vehNum(a.stock)}</b>${mover ? `<button class="veh-btn mini" title="Entra material" onclick="invFormMovimiento(${a.id}, 'entrada')">+</button>` : ''}
        <div class="veh-sub">${vehEsc(a.unidad)}</div></td>
      <td><span class="veh-dot" style="background:${a.activo === false ? 'var(--gray-400)' : color};"></span>${a.activo === false ? 'Retirado' : txt}</td>
      <td style="white-space:nowrap;"><button class="veh-btn mini" onclick="invHistorial(${a.id})">Historial</button>
        ${mover ? `<button class="veh-btn mini" onclick="invFormMovimiento(${a.id}, 'ajuste')">Recuento</button>` : ''}
        ${invPuede() ? `<button class="veh-btn mini" onclick="invFormArticulo(${a.id})">Editar</button>` : ''}</td>
    </tr>${invAbierto === a.id ? `<tr><td colspan="9" id="inv-hist-${a.id}">Cargando…</td></tr>` : ''}`;
}

function invMostrarForm(html) {
  const c = document.getElementById('inv-form');
  c.innerHTML = html;
  c.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
const invCerrarForm = () => { document.getElementById('inv-form').innerHTML = ''; };

function invFormMovimiento(id, tipo) {
  const a = invArt(id);
  const titulo = { uso: 'Usar', entrada: 'Entrada de', ajuste: 'Recuento de' }[tipo];
  invMostrarForm(`<div class="veh-seccion"><h3>${titulo} ${vehEsc(a.articulo)} · hay ${vehNum(a.stock)}</h3>
    <div class="veh-form">
      <div><label>${tipo === 'ajuste' ? 'Cuántas hay de verdad' : 'Cantidad'}</label><input id="inv-m-cantidad" inputmode="decimal" autocomplete="off" value="${tipo === 'ajuste' ? '' : '1'}"></div>
      ${tipo === 'uso' ? `<div><label>Para qué vehículo</label><select id="inv-m-vehiculo"><option value="">— Sin indicar —</option>${invDatos.vehiculos.map(v => `<option value="${v.id}" ${a.vehiculos.length === 1 && a.vehiculos[0] === v.id ? 'selected' : ''}>${vehEsc(v.matricula || '')} · ${vehEsc(vehNombre(v))}</option>`).join('')}</select></div>
      <div><label>Quién lo coge</label><select id="inv-m-persona"><option value="">— Sin indicar —</option>${invDatos.personas.map(p => `<option>${vehEsc(p)}</option>`).join('')}</select></div>` : ''}
      <div><label>Nota</label><input id="inv-m-nota" autocomplete="off" placeholder="${tipo === 'entrada' ? 'Proveedor, factura…' : ''}"></div>
    </div><div class="veh-error" id="inv-m-error"></div>
    <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" id="inv-m-guardar" onclick="invGuardarMovimiento(${id}, '${tipo}')">Guardar</button><button class="veh-btn" onclick="invCerrarForm()">Cancelar</button></div></div>`);
  document.getElementById('inv-m-cantidad').focus();
}
async function invGuardarMovimiento(id, tipo) {
  const val = c => { const e = document.getElementById('inv-m-' + c); return e ? e.value.trim() : ''; };
  const btn = document.getElementById('inv-m-guardar');
  btn.disabled = true;
  try {
    await vehApi('/api/vehiculos/inventario/' + id + '/movimientos', { method: 'POST', body: { tipo, cantidad: val('cantidad'), vehiculo_id: val('vehiculo'), persona: val('persona'), nota: val('nota') } });
    await cargarInventarioVehiculos();
  } catch (err) { btn.disabled = false; vehError('inv-m-error', err.message); }
}

function invFormArticulo(id) {
  const a = id ? invArt(id) : { unidad: 'Unidad', minimo: 1, vehiculos: [] };
  const c = (campo, etiqueta, extra) => `<div><label>${etiqueta}</label><input id="inv-a-${campo}" value="${vehEsc(a[campo] == null ? '' : a[campo])}" autocomplete="off" ${extra || ''}></div>`;
  const cats = [...new Set(invDatos.articulos.map(x => x.categoria))];
  invMostrarForm(`<div class="veh-seccion"><h3>${id ? 'Editar ' + vehEsc(a.articulo) : 'Nuevo artículo'}</h3>
    <div class="veh-form">
      ${c('articulo', 'Artículo')}${c('categoria', 'Categoría', 'list="inv-cats"')}${c('subtipo', 'Tipo')}${c('referencia', 'Referencia / marca')}${c('especificacion', 'Especificación')}
      ${c('unidad', 'Unidad')}${c('minimo', 'Mínimo (avisa por debajo)', 'inputmode="decimal"')}${c('ubicacion', 'Ubicación', 'placeholder="Estantería 2…"')}
      ${id ? '' : '<div><label>Cantidad que hay</label><input id="inv-a-stock" inputmode="decimal" value="0"></div>'}
      ${c('compatible_texto', 'Otros modelos')}${c('notas', 'Notas')}${c('revisar', 'Por revisar (vacío = revisado)')}
    </div><datalist id="inv-cats">${cats.map(x => `<option value="${vehEsc(x)}">`).join('')}</datalist>
    <div style="font-size:11px; color:var(--text-muted); margin:10px 0 4px;">Sirve a</div>
    <div style="display:flex; gap:6px 14px; flex-wrap:wrap; font-size:12.5px;">
      <label><input type="checkbox" id="inv-a-toda" ${a.para_toda ? 'checked' : ''}> Toda la flota</label>
      ${invDatos.vehiculos.map(v => `<label><input type="checkbox" class="inv-a-veh" value="${v.id}" ${a.vehiculos.includes(v.id) ? 'checked' : ''}> ${vehEsc(v.matricula || '')} ${vehEsc(vehNombre(v))}</label>`).join('')}
    </div>
    ${almZonaFoto(a.foto)}
    <button type="button" class="veh-btn" style="margin-top:8px;" onclick="almBuscarFoto()">🔍 Buscar foto en internet</button>
    <span class="veh-sub">Clic derecho en la imagen → «Copiar imagen», vuelve aquí y pulsa Ctrl+V.</span>
    <div class="veh-error" id="inv-a-error"></div>
    <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" id="inv-a-guardar" onclick="invGuardarArticulo(${id || 'null'})">Guardar</button><button class="veh-btn" onclick="invCerrarForm()">Cancelar</button>
      ${id ? `<button class="veh-btn ${a.activo === false ? '' : 'peligro'}" style="margin-left:auto;" onclick="invRetirar(${id}, ${a.activo === false})">${a.activo === false ? 'Volver a activar' : 'Retirar del inventario'}</button>` : ''}</div></div>`);
}
async function invGuardarArticulo(id) {
  const datos = { para_toda: document.getElementById('inv-a-toda').checked };
  ['articulo', 'categoria', 'subtipo', 'referencia', 'especificacion', 'unidad', 'minimo', 'ubicacion', 'compatible_texto', 'notas', 'revisar'].forEach(c => { datos[c] = document.getElementById('inv-a-' + c).value.trim(); });
  if (!id) datos.stock = document.getElementById('inv-a-stock').value.trim();
  // Los dados de baja no salen en la lista: se conservan sus enlaces
  const ocultos = id ? invArt(id).vehiculos.filter(v => !invDatos.vehiculos.some(x => x.id === v)) : [];
  datos.vehiculos = [...document.querySelectorAll('.inv-a-veh:checked')].map(x => Number(x.value)).concat(ocultos);
  const btn = document.getElementById('inv-a-guardar');
  btn.disabled = true;
  try {
    const r = await vehApi('/api/vehiculos/inventario' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: datos });
    const foto = document.getElementById('alm-a-foto').files[0];
    if (foto) {
      const form = new FormData();
      form.append('archivo', foto);
      await vehApi('/api/vehiculos/inventario/' + (id || r.id) + '/foto', { method: 'POST', form });
    }
    await cargarInventarioVehiculos();
  } catch (err) { btn.disabled = false; vehError('inv-a-error', err.message); }
}
async function invRetirar(id, activo) {
  if (!activo && !confirm('¿Retirar este artículo? Deja de salir en la lista; su historial se conserva.')) return;
  try {
    await vehApi('/api/vehiculos/inventario/' + id, { method: 'PUT', body: { activo } });
    await cargarInventarioVehiculos();
  } catch (err) { vehError('inv-a-error', err.message); }
}

function invHistorial(id) { invAbierto = invAbierto === id ? null : id; pintarInventario(); }
async function invCargarHistorial(id) {
  const cont = () => document.getElementById('inv-hist-' + id);
  try {
    const { movimientos } = await vehApi('/api/vehiculos/inventario/' + id + '/movimientos');
    if (!cont()) return;
    cont().innerHTML = movimientos.length ? `<table><thead><tr><th>Fecha</th><th>Movimiento</th><th style="text-align:right;">Cantidad</th><th>Vehículo</th><th>Persona</th><th>Nota</th><th>Apuntado por</th><th></th></tr></thead><tbody>${movimientos.map(m => `
      <tr style="${m.anulado_en ? 'opacity:.5; text-decoration:line-through;' : ''}"><td>${new Date(m.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${INV_TIPO[m.tipo]}${m.mantenimiento_id ? ' (mantenimiento)' : ''}</td>
      <td style="text-align:right;">${m.cantidad > 0 ? '+' : ''}${vehNum(m.cantidad)}</td><td>${m.vehiculo_id ? vehEsc(invVehTxt(m.vehiculo_id)) : ''}</td><td>${vehEsc(m.persona || '')}</td><td>${vehEsc(m.nota || '')}</td><td>${vehEsc(m.registrado_por || '')}</td>
      <td>${!m.anulado_en && !m.mantenimiento_id && invPuede() ? `<button class="veh-btn mini peligro" onclick="invAnular(${m.id})">Anular</button>` : ''}</td></tr>`).join('')}</tbody></table>` : 'Sin movimientos.';
  } catch (err) { if (cont()) cont().textContent = 'Error: ' + err.message; }
}
async function invAnular(mid) {
  if (!confirm('¿Anular este movimiento? Queda tachado en el historial.')) return;
  try {
    await vehApi('/api/vehiculos/inventario/movimientos/' + mid, { method: 'DELETE' });
    await cargarInventarioVehiculos();
  } catch (err) { alert(err.message); }
}
async function invVerFoto(id) {
  const ventana = window.open('', '_blank');
  try { const d = await vehApi('/api/vehiculos/inventario/' + id + '/foto'); ventana.location = d.url; } catch (err) { if (ventana) ventana.close(); alert(err.message); }
}
async function invCopiarPedido() {
  const txt = invDatos.articulos.filter(a => a.activo !== false && a.estado !== 'ok')
    .map(a => '- ' + [a.articulo, a.referencia, a.especificacion].filter(Boolean).join(' · ') + ' (hay ' + vehNum(a.stock) + ', mínimo ' + vehNum(a.minimo) + ')').join('\n');
  try { await navigator.clipboard.writeText(txt); document.getElementById('inv-copiar').textContent = '✓ Copiada'; } catch (e) { prompt('Copia la lista:', txt); }
}

// ── En la ficha del vehículo: repuestos que le sirven ──
async function cargarRepuestosFicha(vehiculoId) {
  const cont = () => document.getElementById('veh-sec-rep');
  try {
    const d = await vehApi('/api/vehiculos/inventario');
    if (!cont() || !vehFichaActual || vehFichaActual.vehiculo.id !== vehiculoId) return;
    invDatos = d;
    const lista = d.articulos.filter(a => invSirve(a, vehiculoId));
    cont().innerHTML = `<h3><span>Repuestos en el garaje · ${lista.length}</span><button class="veh-btn" onclick="invVehiculo='${vehiculoId}'; invSolo=''; invCategoria=''; cargarInventarioVehiculos()">Ver en Inventario</button></h3>
      ${lista.length ? `<div class="veh-tabla-wrap"><table><tbody>${lista.map(a => `<tr><td>${vehEsc(a.articulo)} <span class="veh-sub">${vehEsc([a.referencia, a.especificacion].filter(Boolean).join(' · '))}</span></td><td>${vehEsc(a.ubicacion || '')}</td><td style="text-align:right; white-space:nowrap;"><span class="veh-dot" style="background:${INV_ESTADO[a.estado][1]};"></span><b>${vehNum(a.stock)}</b> ${vehEsc(a.unidad)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Ningún artículo del inventario enlazado a este vehículo.</p>'}`;
  } catch (err) { if (cont()) cont().innerHTML = '<h3><span>Repuestos en el garaje</span></h3><p style="font-size:12.5px; margin:0;">Error: ' + vehEsc(err.message) + '</p>'; }
}

// ── En los mantenimientos: repuestos usados (se descuentan del inventario) ──
function vehRepuestosUsadosHtml(pref) {
  return `<div style="margin:6px 0 10px; font-size:13px;"><b>¿Se ha usado algo del garaje?</b>
    <label style="margin-left:12px; cursor:pointer;"><input type="radio" name="${pref}-usado" value="si" onchange="vehPreguntaRepuestos('${pref}')"> Sí</label>
    <label style="margin-left:12px; cursor:pointer;"><input type="radio" name="${pref}-usado" value="no" onchange="vehPreguntaRepuestos('${pref}')"> No</label>
    <div id="${pref}-usados" style="display:none; margin-top:8px;"><div id="${pref}-repuestos"></div>
      <button type="button" class="veh-btn mini" onclick="vehAnadirRepuesto('${pref}')">+ Otro repuesto</button>
      <div class="veh-sub" style="margin-top:6px;">Se descuenta del inventario al guardar. Si ya lo apuntaste en Inventario al cogerlo, marca «No» para no descontarlo dos veces.</div></div></div>`;
}
const vehFilasRepuestos = pref => [...document.querySelectorAll('#' + pref + '-repuestos .inv-usado')];
function vehPreguntaRepuestos(pref) {
  const si = document.querySelector(`input[name="${pref}-usado"]:checked`).value === 'si';
  // «No» con repuestos ya elegidos: no se descontarían. Se pregunta y, si sigue, se quitan.
  const elegidos = vehFilasRepuestos(pref).filter(f => f.querySelector('select').value);
  if (!si && elegidos.length) {
    if (!confirm('Has elegido ' + elegidos.length + (elegidos.length === 1 ? ' repuesto' : ' repuestos') + '. Si marcas «No», NO se descuentan del inventario.\n\n¿Marcar «No» y quitarlos?')) {
      document.querySelector(`input[name="${pref}-usado"][value="si"]`).checked = true;
      return;
    }
    vehFilasRepuestos(pref).forEach(f => f.remove());
  }
  document.getElementById(pref + '-usados').style.display = si ? '' : 'none';
  if (si && !document.querySelector('#' + pref + '-repuestos .inv-usado')) vehAnadirRepuesto(pref);
}
async function vehAnadirRepuesto(pref) {
  const vid = vehFichaActual.vehiculo.id;
  try { invDatos = await vehApi('/api/vehiculos/inventario'); } catch (err) { return alert(err.message); }
  const caja = document.getElementById(pref + '-repuestos');
  if (!caja) return;
  const hay = invDatos.articulos.filter(a => a.stock > 0);
  const op = a => `<option value="${a.id}">${vehEsc([a.articulo, a.referencia].filter(Boolean).join(' · '))} (hay ${vehNum(a.stock)})</option>`;
  const suyos = hay.filter(a => invSirve(a, vid)), otros = hay.filter(a => !invSirve(a, vid));
  const fila = document.createElement('div');
  fila.className = 'inv-usado veh-form';
  fila.style.cssText = 'grid-template-columns:minmax(0,1fr) 80px auto; margin-bottom:6px;';
  fila.innerHTML = `<select aria-label="Repuesto"><option value="">Elige el repuesto…</option><optgroup label="De este vehículo">${suyos.map(op).join('')}</optgroup><optgroup label="Otros">${otros.map(op).join('')}</optgroup></select>
    <input value="1" inputmode="decimal" aria-label="Cantidad"><button type="button" class="veh-btn mini" onclick="this.parentNode.remove()">Quitar</button>`;
  caja.appendChild(fila);
}
// Hay que contestar antes de guardar; si falta algo, error con lo que falta
function vehLeerRepuestos(pref) {
  const r = document.querySelector(`input[name="${pref}-usado"]:checked`);
  if (!r) throw new Error('Indica si se ha usado algo del garaje');
  if (r.value === 'no') return [];
  const lista = [...document.querySelectorAll('#' + pref + '-repuestos .inv-usado')]
    .map(f => ({ articulo_id: f.querySelector('select').value, cantidad: f.querySelector('input').value.trim() })).filter(x => x.articulo_id);
  if (!lista.length) throw new Error('Elige el repuesto que se ha usado, o marca «No»');
  return lista;
}
// Al editar un mantenimiento ya guardado: sus repuestos (se pueden quitar) y añadir otros
function vehRepuestosEditarHtml(pref, mid) {
  const suyos = (vehFichaActual.repuestos || []).filter(r => r.mantenimiento_id === mid);
  return `<div id="${pref}-editrep" style="margin:6px 0 10px; font-size:13px;"><b>Repuestos del garaje usados</b>
    ${suyos.length ? suyos.map(r => `<label style="display:flex; gap:8px; align-items:center; margin:4px 0; cursor:pointer;">
      <span>${vehNum(r.cantidad)} × ${vehEsc(r.articulo)}</span>
      <span class="veh-sub"><input type="checkbox" class="inv-quitar" value="${r.id}" style="width:auto;"> Quitar (vuelve al inventario)</span></label>`).join('')
      : '<div class="veh-sub" style="margin:4px 0;">Ninguno apuntado.</div>'}
    <div id="${pref}-repuestos" style="margin-top:6px;"></div>
    <button type="button" class="veh-btn mini" onclick="vehAnadirRepuesto('${pref}')">+ Añadir repuesto del garaje</button>
    <div class="veh-sub" style="margin-top:6px;">Lo que añadas se descuenta del inventario al guardar.</div></div>`;
}
function vehLeerRepuestosEditar(pref) {
  const filas = vehFilasRepuestos(pref);
  if (filas.some(f => !f.querySelector('select').value)) throw new Error('Elige el repuesto en cada fila añadida, o quítala');
  return {
    repuestos: filas.map(f => ({ articulo_id: f.querySelector('select').value, cantidad: f.querySelector('input').value.trim() })),
    quitar_repuestos: [...document.querySelectorAll('#' + pref + '-editrep .inv-quitar:checked')].map(c => Number(c.value))
  };
}
const vehRepuestosDe = mid => (vehFichaActual.repuestos || []).filter(r => r.mantenimiento_id === mid).map(r => vehNum(r.cantidad) + ' × ' + r.articulo).join(', ');
