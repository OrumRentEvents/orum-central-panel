// Inventario del almacén (panel): existencias, pedidos por aprobar y recibir, y
// movimientos. API en lib/almacen.js. Usa vehApi, vehEsc, vehNum (vehiculos.js).
let almDatos = null, almVista = 'stock', almMovs = [], almFamilia = 'office';
const almDeFamilia = () => almDatos.articulos.filter(a => a.areas.includes(almFamilia));
const ALM_ESTADO = { ok: ['Disponible', 'var(--green)'], reponer: ['Reponer', 'var(--orange)'], agotado: ['Agotado', 'var(--red)'] };
const ALM_PEDIDO = { pendiente: 'Pendiente de aprobar', pedido: 'Pedido, en camino', recibido: 'En el almacén', rechazado: 'No aprobado' };

async function cargarAlmacen() {
  document.getElementById('content-title').textContent = 'Inventario del almacén';
  marcarMenuActivo('menu-item-inventario');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando inventario...</p>';
  try {
    almDatos = await vehApi('/api/almacen');
    if (almVista === 'movimientos') almMovs = (await vehApi('/api/almacen/movimientos')).movimientos;
    pintarAlmacen();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

// Pestañas por familia. «Vehículos» es el inventario del garaje (mismos datos que
// Vehículos → Inventario), con su propio stock.
function almFamilias() {
  const d = almDatos, b = (id, t) => `<button class="veh-btn${almFamilia === id ? ' prim' : ''}" onclick="almElegir('${id}')">${t}</button>`;
  return `<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">${Object.entries(d.areas).map(([id, n]) => b(id, n + ' (' + d.articulos.filter(a => a.areas.includes(id)).length + ')')).join('')}${b('vehiculos', 'Vehículos')}</div>`;
}
function almElegir(id) {
  almFamilia = id;
  if (id === 'vehiculos') almVista = 'stock';
  pintarAlmacen();
}

function pintarAlmacen() {
  const d = almDatos, resp = d.responsable;
  if (almFamilia === 'vehiculos') {
    document.getElementById('content-body').innerHTML = almFamilias() + '<div id="inv-cont"></div>';
    cargarInventarioVehiculos();
    return;
  }
  const pend = d.pedidos.filter(p => p.estado === 'pendiente').length, camino = d.pedidos.filter(p => p.estado === 'pedido').length;
  const tab = (id, t) => `<button class="veh-btn${almVista === id ? ' prim' : ''}" onclick="almVista='${id}'; cargarAlmacen()">${t}</button>`;
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('Artículos', almDeFamilia().length)}${kpiCard('Para reponer', almDeFamilia().filter(a => a.estado !== 'ok').length)}${kpiCard('Por aprobar', pend)}${kpiCard('En camino', camino)}
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      ${tab('stock', 'Existencias')}${tab('pedidos', 'Pedidos' + (pend ? ' (' + pend + ')' : ''))}${resp ? tab('movimientos', 'Movimientos') : ''}
      ${resp ? `<span style="margin-left:auto; display:flex; gap:8px; flex-wrap:wrap;"><button class="veh-btn" onclick="abrirStock({ area: almFamilia, modo:'coger', alCerrar: cargarAlmacen })">Coger material</button><button class="veh-btn prim" onclick="abrirStock({ area: almFamilia, modo:'pedir', alCerrar: cargarAlmacen })">Hacer pedido</button><button class="veh-btn" onclick="almFormArticulo(null)">+ Nuevo artículo</button></span>` : ''}
    </div>
    ${almVista === 'stock' ? almFamilias() : ''}
    <div id="alm-form"></div>
    ${almVista === 'pedidos' ? almPedidos() : almVista === 'movimientos' ? almMovimientos() : almStock()}`;
}

function almStock() {
  const l = almDeFamilia();
  return `<div class="veh-seccion veh-tabla-wrap">${l.length ? `<table><thead><tr><th></th><th>Artículo</th><th>Categoría</th><th>Ubicación</th><th>Proveedor</th><th style="text-align:right;">Mín.</th><th style="text-align:right;">Cantidad</th><th>Estado</th><th></th></tr></thead><tbody>${l.map(a => `<tr>
    <td>${a.foto ? `<img src="${vehEsc(a.foto)}" alt="" style="width:44px; height:44px; object-fit:contain;">` : ''}</td>
    <td><a href="#" onclick="abrirFicha('almacen', ${a.id}); return false;"><b>${vehEsc(a.articulo)}</b></a></td><td>${vehEsc(a.categoria)}</td><td>${vehEsc(a.ubicacion || '—')}</td><td>${vehEsc(a.proveedor || '—')}</td>
    <td style="text-align:right;">${vehNum(a.minimo)}</td><td style="text-align:right; white-space:nowrap;"><b>${vehNum(a.stock)}</b> ${vehEsc(a.unidad)}${a.en_camino ? `<div class="veh-sub">En camino: ${vehNum(a.en_camino)}</div>` : ''}</td>
    <td><span class="veh-dot" style="background:${ALM_ESTADO[a.estado][1]};"></span>${ALM_ESTADO[a.estado][0]}</td>
    <td>${almDatos.responsable ? `<button class="veh-btn mini" onclick="almFormArticulo(${a.id})">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table>`
    : '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Todavía no hay artículos en esta familia. Añádelos con «+ Nuevo artículo».</p>'}</div>`;
}

function almPedidos() {
  const resp = almDatos.responsable;
  return almDatos.pedidos.map(p => `<div class="veh-seccion"><h3>${ALM_PEDIDO[p.estado]} · ${vehEsc(almDatos.areas[p.area] || p.area)}</h3>
    <div class="veh-sub">Pedido nº ${p.id} de ${vehEsc(p.solicitado_por)}, ${new Date(p.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}${p.pedido_por ? ' · aprobado por ' + vehEsc(p.pedido_por) : ''}${p.cerrado_por ? ' · cerrado por ' + vehEsc(p.cerrado_por) : ''}</div>
    <table><thead><tr><th>Artículo</th><th>Proveedor</th><th style="text-align:right;">Pedido</th><th style="text-align:right;">Recibido</th>${resp && p.estado === 'pedido' ? '<th>Llega ahora</th>' : ''}</tr></thead><tbody>${p.lineas.map(l => `<tr>
      <td>${vehEsc(l.nombre)}${l.articulo_id ? '' : ' <span class="veh-sub">(no está en la lista)</span>'}</td><td>${vehEsc(l.proveedor || '—')}</td><td style="text-align:right;">${vehNum(l.cantidad)} ${vehEsc(l.unidad)}</td><td style="text-align:right;">${vehNum(l.recibido)}</td>
      ${resp && p.estado === 'pedido' ? `<td><input class="alm-llega-${p.id}" data-linea="${l.id}" inputmode="decimal" style="width:80px;" value="${Math.max(0, l.cantidad - l.recibido)}"></td>` : ''}</tr>`).join('')}</tbody></table>
    ${p.tiene_albaran ? `<p><button class="veh-btn mini" onclick="almAlbaran(${p.id})">Ver albarán</button></p>` : ''}
    ${resp && p.estado === 'pendiente' ? `<div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" onclick="almAccion(${p.id}, 'pedir')">Aprobado y pedido al proveedor</button><button class="veh-btn peligro" onclick="almAccion(${p.id}, 'rechazar')">Rechazar</button></div>` : ''}
    ${resp && p.estado === 'pedido' ? `<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-top:8px; font-size:12.5px;">
      <label>Foto o PDF del albarán <input type="file" id="alm-alb-${p.id}" accept="image/jpeg,image/png,application/pdf"></label>
      <label><input type="checkbox" id="alm-ok-${p.id}"> Albarán comprobado</label>
      <label><input type="checkbox" id="alm-cerrar-${p.id}"> Lo que falte ya no va a llegar</label>
      <button class="veh-btn prim" onclick="almRecibir(${p.id})">Meter en el almacén</button></div>` : ''}
    <div class="veh-error" id="alm-err-${p.id}"></div></div>`).join('') || '<div class="veh-seccion">Todavía no hay pedidos.</div>';
}

async function almAccion(id, accion) {
  if (accion === 'rechazar' && !confirm('¿Rechazar este pedido?')) return;
  try { await vehApi('/api/almacen/pedidos/' + id + '/' + accion, { method: 'POST', body: {} }); await cargarAlmacen(); }
  catch (err) { vehError('alm-err-' + id, err.message); }
}
async function almRecibir(id) {
  const lineas = {};
  document.querySelectorAll('.alm-llega-' + id).forEach(i => { lineas[i.dataset.linea] = i.value.trim(); });
  const form = new FormData();
  form.append('lineas', JSON.stringify(lineas));
  form.append('comprobado', document.getElementById('alm-ok-' + id).checked);
  form.append('cerrar', document.getElementById('alm-cerrar-' + id).checked);
  const f = document.getElementById('alm-alb-' + id).files[0];
  if (f) form.append('archivo', f);
  try { await vehApi('/api/almacen/pedidos/' + id + '/recibir', { method: 'POST', form }); await cargarAlmacen(); }
  catch (err) { vehError('alm-err-' + id, err.message); }
}
async function almAlbaran(id) {
  const w = window.open('', '_blank');
  try { const { url } = await vehApi('/api/almacen/pedidos/' + id + '/albaran'); if (w) w.location = url; }
  catch (err) { if (w) w.close(); vehError('alm-err-' + id, err.message); }
}

function almMovimientos() {
  const tipo = { entrada: 'Entrada', uso: 'Cogido', ajuste: 'Recuento' };
  return `<div class="veh-seccion veh-tabla-wrap"><table><thead><tr><th>Fecha</th><th>Artículo</th><th>Movimiento</th><th style="text-align:right;">Cantidad</th><th>Quién</th><th>Zona</th><th></th></tr></thead><tbody>${almMovs.map(m => `<tr style="${m.anulado_en ? 'opacity:.5; text-decoration:line-through;' : ''}">
    <td>${new Date(m.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${vehEsc(m.articulo)}</td><td>${tipo[m.tipo]}</td><td style="text-align:right;">${vehNum(Number(m.cantidad))}</td><td>${vehEsc(m.persona || '')}</td><td>${vehEsc(almDatos.areas[m.area] || m.area || '')}</td>
    <td>${m.anulado_en || m.pedido_id ? '' : `<button class="veh-btn mini" onclick="almAnular(${m.id})">Anular</button>`}</td></tr>`).join('')}</tbody></table><div class="veh-error" id="alm-err-mov"></div></div>`;
}
async function almAnular(id) {
  if (!confirm('¿Anular este apunte?')) return;
  try { await vehApi('/api/almacen/movimientos/' + id, { method: 'DELETE' }); await cargarAlmacen(); }
  catch (err) { vehError('alm-err-mov', err.message); }
}

function almFormArticulo(id) {
  const a = id ? almDatos.articulos.find(x => x.id === id) : { unidad: 'Unidad', minimo: 1, categoria: '', areas: [almFamilia] };
  const c = (campo, etiqueta, extra) => `<div><label>${etiqueta}</label><input id="alm-a-${campo}" value="${vehEsc(a[campo] == null ? '' : a[campo])}" autocomplete="off" ${extra || ''}></div>`;
  const cats = [...new Set(almDatos.articulos.map(x => x.categoria))];
  const form = document.getElementById('alm-form');
  form.innerHTML = `<div class="veh-seccion"><h3>${id ? 'Editar ' + vehEsc(a.articulo) : 'Nuevo artículo'}</h3><div class="veh-form">
    ${c('articulo', 'Artículo')}${c('categoria', 'Categoría', 'list="alm-cats"')}${c('unidad', 'Unidad (garrafa, caja…)')}${c('minimo', 'Mínimo (avisa por debajo)', 'inputmode="decimal"')}
    <div><label>${id ? 'Cantidad contada (vacío = no cambiar)' : 'Cantidad que hay'}</label><input id="alm-a-stock" inputmode="decimal" autocomplete="off"></div>
    ${c('ubicacion', 'Ubicación')}${c('proveedor', 'Proveedor')}
  </div>
  <label id="alm-suelta" ondragover="event.preventDefault(); this.style.borderColor='#c08a2e'" ondragleave="this.style.borderColor=''" ondrop="almSoltar(event)"
    style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; min-height:130px; margin-top:10px; padding:12px; border:2px dashed #b9ae95; border-radius:12px; cursor:pointer; text-align:center;">
    <img id="alm-a-vista" alt="" ${a.foto ? `src="${vehEsc(a.foto)}"` : 'hidden'} style="max-height:110px; max-width:100%;">
    <span id="alm-a-texto">Arrastra aquí la foto, pégala con Ctrl+V o pulsa para elegirla</span>
    <input type="file" id="alm-a-foto" accept="image/jpeg,image/png,image/webp" hidden onchange="almVistaFoto()">
  </label><datalist id="alm-cats">${cats.map(x => `<option value="${vehEsc(x)}">`).join('')}</datalist>
  <div style="display:flex; gap:6px 14px; flex-wrap:wrap; font-size:12.5px; margin-top:10px;"><span>Familia:</span>${Object.entries(almDatos.areas).map(([k, n]) => `<label><input type="checkbox" class="alm-a-area" value="${k}" ${a.areas.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
  <button type="button" class="veh-btn" style="margin-top:8px;" onclick="almBuscarFoto()">🔍 Buscar foto en internet</button>
  <span class="veh-sub">Clic derecho en la imagen → «Copiar imagen», vuelve aquí y pulsa Ctrl+V.</span>
  <div class="veh-error" id="alm-a-error"></div>
  <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" id="alm-a-guardar" onclick="almGuardar(${id || 'null'})">Guardar</button><button class="veh-btn" onclick="document.getElementById('alm-form').innerHTML=''">Cancelar</button>
    ${id ? `<button class="veh-btn peligro" style="margin-left:auto;" onclick="almRetirar(${id})">Retirar</button>` : ''}</div></div>`;
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function almBuscarFoto() {
  const nombre = document.getElementById('alm-a-articulo').value.trim();
  if (!nombre) return vehError('alm-a-error', 'Escribe primero el nombre del artículo');
  window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(nombre), '_blank', 'noopener');
}
// Ctrl+V con una imagen copiada, mientras está abierto el formulario del artículo
document.addEventListener('paste', e => {
  if (!document.getElementById('alm-suelta')) return;
  const f = [...((e.clipboardData && e.clipboardData.files) || [])].find(x => x.type.startsWith('image/'));
  if (!f) return;
  e.preventDefault();
  almPonerFoto(f);
});
function almSoltar(e) {
  e.preventDefault();
  document.getElementById('alm-suelta').style.borderColor = '';
  almPonerFoto(e.dataTransfer.files[0]);
}
function almPonerFoto(f) {
  if (!f || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return vehError('alm-a-error', 'La foto tiene que ser JPG, PNG o WEBP');
  const t = new DataTransfer();
  t.items.add(f);
  document.getElementById('alm-a-foto').files = t.files;
  almVistaFoto();
}
function almVistaFoto() {
  const f = document.getElementById('alm-a-foto').files[0];
  if (!f) return;
  const img = document.getElementById('alm-a-vista');
  img.src = URL.createObjectURL(f);
  img.hidden = false;
  document.getElementById('alm-a-texto').textContent = f.name;
  vehError('alm-a-error', '');
}
async function almGuardar(id) {
  const datos = { areas: [...document.querySelectorAll('.alm-a-area:checked')].map(x => x.value) };
  ['articulo', 'categoria', 'unidad', 'minimo', 'stock', 'ubicacion', 'proveedor'].forEach(c => { datos[c] = document.getElementById('alm-a-' + c).value.trim(); });
  const foto = document.getElementById('alm-a-foto').files[0];
  const btn = document.getElementById('alm-a-guardar');
  btn.disabled = true;
  try {
    const r = await vehApi('/api/almacen/articulos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: datos });
    if (foto) {
      const form = new FormData();
      form.append('archivo', foto);
      await vehApi('/api/almacen/articulos/' + (id || r.id) + '/foto', { method: 'POST', form });
    }
    await cargarAlmacen();
  } catch (err) { btn.disabled = false; vehError('alm-a-error', err.message); }
}
async function almRetirar(id) {
  if (!confirm('¿Retirar este artículo? Su historial se conserva.')) return;
  try { await vehApi('/api/almacen/articulos/' + id, { method: 'PUT', body: { activo: false } }); await cargarAlmacen(); }
  catch (err) { vehError('alm-a-error', err.message); }
}

// ── Ficha de un artículo (almacén o vehículos): datos, proveedor y precios pagados ──
const almEuros = n => Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 4 });
function cerrarFicha() { const f = document.getElementById('ficha-art'); if (f) f.remove(); }

async function abrirFicha(origen, id) {
  const a = (origen === 'almacen' ? almDatos : invDatos).articulos.find(x => x.id === id);
  if (!a) return;
  cerrarFicha();
  const capa = document.createElement('div');
  capa.id = 'ficha-art';
  capa.style.cssText = 'position:fixed; inset:0; z-index:2000; background:rgba(0,0,0,.45); overflow:auto; padding:20px;';
  capa.onclick = e => { if (e.target === capa) cerrarFicha(); };
  const dato = (t, v) => v ? `<div><div class="veh-sub">${t}</div><b>${vehEsc(v)}</b></div>` : '';
  capa.innerHTML = `<div class="veh-seccion" style="max-width:760px; margin:0 auto; background:var(--card-bg, #fff);">
    <div style="display:flex; justify-content:space-between; gap:10px;"><h3>${vehEsc(a.articulo)}</h3><span>${origen === 'almacen' && almDatos.responsable ? `<button class="veh-btn mini prim" onclick="cerrarFicha(); almFormArticulo(${id})">${a.foto ? 'Cambiar foto o datos' : 'Poner foto'}</button> ` : ''}<button class="veh-btn mini" onclick="cerrarFicha()">Cerrar</button></span></div>
    <div style="display:flex; gap:18px; flex-wrap:wrap; align-items:flex-start; margin:8px 0 14px;">
      <img id="ficha-foto" alt="" ${a.foto ? `src="${vehEsc(a.foto)}"` : 'hidden'} style="max-width:180px; max-height:180px; object-fit:contain;">
      ${dato('Categoría', a.categoria)}${dato('Hay', vehNum(a.stock) + ' ' + a.unidad)}${dato('Mínimo', String(vehNum(a.minimo)))}${dato('Referencia', a.referencia)}${dato('Ubicación', a.ubicacion)}${dato('Proveedor habitual', a.proveedor)}
    </div>
    <div id="ficha-compras">Cargando precios…</div></div>`;
  document.body.appendChild(capa);
  if (origen === 'vehiculos' && a.tiene_foto) {
    vehApi('/api/vehiculos/inventario/' + id + '/foto').then(r => { const i = document.getElementById('ficha-foto'); if (i) { i.src = r.url; i.hidden = false; } }).catch(() => {});
  }
  fichaCompras(origen, id);
}

async function fichaCompras(origen, id) {
  const cont = document.getElementById('ficha-compras');
  if (!cont) return;
  try {
    const { compras, puede } = await vehApi('/api/almacen/ficha/' + origen + '/' + id);
    const ultima = compras[0];
    const campo = (c, t, extra) => `<div><label>${t}</label><input id="ficha-${c}" autocomplete="off" ${extra || ''}></div>`;
    cont.innerHTML = `
      <p>${ultima ? `Último precio: <b style="font-size:18px;">${almEuros(ultima.precio)}</b> por unidad (sin IVA), en <b>${vehEsc(ultima.proveedor)}</b>.` : 'Todavía no hay precios apuntados.'}</p>
      ${compras.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th style="text-align:right;">Precio/ud.</th><th style="text-align:right;">Cantidad</th><th>Nota</th><th></th></tr></thead><tbody>${compras.map(c => `<tr>
        <td>${c.fecha ? c.fecha.split('-').reverse().join('/') : ''}</td><td>${vehEsc(c.proveedor)}</td><td style="text-align:right;">${almEuros(c.precio)}</td><td style="text-align:right;">${c.cantidad == null ? '' : vehNum(Number(c.cantidad))}</td><td>${vehEsc(c.nota || '')}</td>
        <td>${puede ? `<button class="veh-btn mini" onclick="fichaAnular(${c.id}, '${origen}', ${id})">Quitar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${puede ? `<h4 style="margin:14px 0 6px;">Apuntar una compra o un precio</h4><div class="veh-form">
        ${campo('proveedor', 'Proveedor', `value="${vehEsc(ultima ? ultima.proveedor : '')}"`)}${campo('precio', 'Precio por unidad, sin IVA (€)', 'inputmode="decimal"')}${campo('cantidad', 'Cantidad (opcional)', 'inputmode="decimal"')}${campo('fecha', 'Fecha', 'type="date"')}${campo('nota', 'Nota')}
      </div><div class="veh-sub">Esto guarda el precio; no cambia las existencias.</div><div class="veh-error" id="ficha-error"></div>
      <button class="veh-btn prim" style="margin-top:8px;" onclick="fichaGuardar('${origen}', ${id})">Guardar precio</button>` : ''}`;
  } catch (err) { cont.textContent = err.message; }
}
async function fichaGuardar(origen, id) {
  const body = {};
  ['proveedor', 'precio', 'cantidad', 'fecha', 'nota'].forEach(c => { body[c] = document.getElementById('ficha-' + c).value.trim(); });
  try { await vehApi('/api/almacen/ficha/' + origen + '/' + id, { method: 'POST', body }); await fichaCompras(origen, id); }
  catch (err) { vehError('ficha-error', err.message); }
}
async function fichaAnular(compraId, origen, id) {
  if (!confirm('¿Quitar este precio?')) return;
  try { await vehApi('/api/almacen/compras/' + compraId, { method: 'DELETE' }); await fichaCompras(origen, id); }
  catch (err) { vehError('ficha-error', err.message); }
}
