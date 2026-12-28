// Inventario del almacén (panel): existencias, pedidos por aprobar y recibir, y
// movimientos. API en lib/almacen.js. Usa vehApi, vehEsc, vehNum (vehiculos.js).
let almDatos = null, almVista = 'stock', almMovs = [], almFamilia = 'todos';
const almDeFamilia = () => almDatos.articulos.filter(a => almFamilia === 'todos' || a.areas.includes(almFamilia));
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
    if (window.invAdelantar) invAdelantar();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

// Pestañas por familia. «Todos» son los del almacén; «Vehículos» es el inventario
// del garaje (mismos datos que Vehículos → Inventario), con su propio stock.
const ALM_ICONO = { todos: '🗂️', office: '🍽️', lavanderia: '🧺', mantenimiento: '🔧', almacen: '📦', uniforme: '👕', herramientas: '🛠️', vehiculos: '🚚' };
function almFamilias() {
  const d = almDatos, b = (id, t) => `<button class="veh-btn${almFamilia === id ? ' prim' : ''}" style="display:flex; align-items:center; gap:7px; font-size:14px; font-weight:600; padding:11px 11px; white-space:nowrap;" onclick="almElegir('${id}')"><span style="font-size:21px; line-height:1;">${ALM_ICONO[id] || '📁'}</span>${t}</button>`;
  return `<div style="display:flex; gap:7px; flex-wrap:wrap; margin-bottom:14px;">${b('todos', 'Todos (' + d.articulos.length + ')')}${Object.entries(d.areas).map(([id, n]) => b(id, n + ' (' + d.articulos.filter(a => a.areas.includes(id)).length + ')')).join('')}${b('vehiculos', 'Vehículos')}</div>`;
}
// Las cifras de arriba se pulsan y abren el detalle
const almCifra = (etiqueta, valor, al) => `<div role="button" tabindex="0" title="Ver el detalle" onclick="${al}" onkeydown="if (event.key === 'Enter') this.click()" style="flex:1; min-width:150px; display:flex; flex-direction:column; cursor:pointer;">${kpiCard(etiqueta + ' <span style="float:right;">🔍</span>', valor)}</div>`;
function almPopup(titulo, cabeceras, filas) {
  almCerrarPopup();
  const v = document.createElement('div');
  v.id = 'alm-popup';
  v.style.cssText = 'position:fixed; inset:0; z-index:1000; background:rgba(0,0,0,.45); display:flex; align-items:center; justify-content:center; padding:16px;';
  v.onclick = e => { if (e.target === v) almCerrarPopup(); };
  v.innerHTML = `<div style="background:#fff; border-radius:14px; width:920px; max-width:100%; max-height:90vh; display:flex; flex-direction:column; padding:18px;">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px;"><h3 style="margin:0;">${vehEsc(titulo)} · <span id="alm-popup-n">${filas.length}</span></h3><button class="veh-btn" onclick="almCerrarPopup()">Cerrar</button></div>
    <div class="search-box" style="margin-bottom:10px;"><input type="text" placeholder="Buscar..." oninput="almFiltrarPopup(this.value)"></div>
    <div class="veh-tabla-wrap" style="overflow:auto;">${filas.length ? `<table><thead><tr>${cabeceras.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map(c => `<td>${vehEsc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>No hay nada ahora mismo.</p>'}</div></div>`;
  document.body.appendChild(v);
}
function almCerrarPopup() { const v = document.getElementById('alm-popup'); if (v) v.remove(); }
function almFiltrarPopup(texto) {
  const q = almSinTildes(texto).split(/\s+/).filter(Boolean);
  let n = 0;
  document.querySelectorAll('#alm-popup tbody tr').forEach(e => { const si = q.every(p => almSinTildes(e.textContent).includes(p)); e.style.display = si ? '' : 'none'; if (si) n++; });
  document.getElementById('alm-popup-n').textContent = n;
}
function almDetalle(que) {
  if (que === 'articulos' || que === 'reponer') {
    const l = almDeFamilia().filter(a => que === 'articulos' || a.estado !== 'ok');
    return almPopup(que === 'articulos' ? 'Artículos' : 'Para reponer', ['Artículo', 'Categoría', 'Proveedor', 'Mínimo', 'Hay', 'Estado'],
      l.map(a => [a.articulo, a.categoria, a.proveedor || '—', vehNum(a.minimo), vehNum(a.stock) + ' ' + a.unidad, ALM_ESTADO[a.estado][0]]));
  }
  // Los pedidos se abren con sus botones para aprobar, rechazar o meter en el almacén
  const estado = que === 'aprobar' ? 'pendiente' : 'pedido';
  if (almVista === 'pedidos') { almVista = 'stock'; pintarAlmacen(); }
  almCajaAlb(`<h3>${que === 'aprobar' ? 'Por aprobar' : 'En camino'}</h3>${almPedidos(estado)}<p>${almCerrarAlb}</p>`);
}
function almElegir(id) {
  almFamilia = id;
  almQ = ''; almCat = '';
  almVista = 'stock';
  pintarAlmacen();
}

function pintarAlmacen() {
  almCerrarVentanas();
  const d = almDatos, resp = d.responsable;
  if (almFamilia === 'vehiculos') {
    document.getElementById('content-body').innerHTML = '<div id="inv-cont"></div>';
    cargarInventarioVehiculos();
    return;
  }
  const pend = d.pedidos.filter(p => p.estado === 'pendiente').length, camino = d.pedidos.filter(p => p.estado === 'pedido').length;
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${almCifra('Artículos', almDeFamilia().length, "almDetalle('articulos')")}${almCifra('Para reponer', almDeFamilia().filter(a => a.estado !== 'ok').length, "almDetalle('reponer')")}${almCifra('Por aprobar', pend, "almDetalle('aprobar')")}${almCifra('En camino', camino, "almDetalle('camino')")}
    </div>
    ${almFamilias()}
    ${almVista === 'pedidos' ? almBarra('Buscar pedido...', 'Todos los estados', ALM_PEDIDO) + almPedidos() : almVista === 'movimientos' ? almBarra('Buscar movimiento...', 'Todos', ALM_MOV) + almMovimientos() : almStock()}`;
  if (almVista !== 'stock') almOcultar();
}
// Una sola línea: buscador, filtros, qué se ve y los botones
function almLinea(filtros) {
  const d = almDatos, resp = d.responsable, pend = d.pedidos.filter(p => p.estado === 'pendiente').length;
  const vista = (id, t) => `<option value="${id}" ${almVista === id ? 'selected' : ''}>${t}</option>`;
  const stock = modo => `abrirStock({ area: almFamilia, modo:'${modo}', alCerrar: cargarAlmacen })`;
  return `<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
    ${filtros}
    <select class="veh-btn" id="alm-vista" onchange="almVista=this.value; almQ=''; almSel=''; cargarAlmacen()">${vista('stock', 'Existencias')}${vista('pedidos', 'Pedidos' + (pend ? ' (' + pend + ')' : ''))}${resp ? vista('movimientos', 'Movimientos') : ''}</select>
    ${resp ? `<span style="margin-left:auto; display:flex; gap:8px;">${almFamilia !== 'todos' ? `<button class="veh-btn" title="Coger material" onclick="${stock('coger')}">📤 Coger</button><button class="veh-btn" title="Hacer pedido" onclick="${stock('pedir')}">🛒 Pedir</button>` : ''}<button class="veh-btn" title="Cargar albarán o factura" onclick="almDocumentos()">📄 Albarán</button><button class="veh-btn prim" onclick="almFormArticulo(null)">+ Nuevo</button></span>` : ''}
  </div>`;
}

// Buscador y filtro de la tabla: solo se repinta la tabla, para no perder el cursor
let almQ = '', almCat = '', almSolo = '';
const almBuscadorHtml = (texto, alEscribir) => `<div class="search-box" style="flex:1; min-width:170px; max-width:320px;"><input type="text" id="alm-buscador" placeholder="${texto}" value="${vehEsc(almQ)}" oninput="almQ=this.value; ${alEscribir}"></div>`;
const almSinTildes = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function almStock() {
  const cats = [...new Set(almDeFamilia().map(a => a.categoria))].sort((x, y) => x.localeCompare(y, 'es'));
  if (!cats.includes(almCat)) almCat = '';
  return almLinea(`${almBuscadorHtml('Buscar artículo...', 'almFiltrar()')}
    <select class="veh-btn" onchange="almCat=this.value; almFiltrar()"><option value="">Todas las categorías</option>${cats.map(c => `<option value="${vehEsc(c)}" ${c === almCat ? 'selected' : ''}>${vehEsc(c)}</option>`).join('')}</select>
    <select class="veh-btn" onchange="almSolo=this.value; almFiltrar()"><option value="">Todo</option><option value="reponer" ${almSolo === 'reponer' ? 'selected' : ''}>Para reponer</option></select>`)
    + `<div id="alm-tabla">${almTabla()}</div>`;
}
function almFormMov(id, tipo) {
  const a = almDatos.articulos.find(x => x.id === id);
  const c = document.getElementById('alm-form');
  c.innerHTML = `<form class="veh-seccion" onsubmit="almGuardarMov(${id}, '${tipo}'); return false;"><h3>${tipo === 'uso' ? 'Sacar' : 'Entrada de'} ${vehEsc(a.articulo)} · hay ${vehNum(a.stock)}</h3>
    <div class="veh-form"><div><label>Cantidad</label><input id="alm-m-cantidad" inputmode="decimal" autocomplete="off" value="1"></div>
      <div><label>Nota</label><input id="alm-m-nota" autocomplete="off" placeholder="${tipo === 'entrada' ? 'Proveedor, albarán…' : 'Para qué o para quién'}"></div></div>
    <div class="veh-error" id="alm-m-error"></div>
    <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" id="alm-m-guardar">Guardar</button><button type="button" class="veh-btn" onclick="document.getElementById('alm-form').innerHTML=''">Cancelar</button></div></form>`;
  c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('alm-m-cantidad').select();
}
async function almGuardarMov(id, tipo) {
  const btn = document.getElementById('alm-m-guardar');
  btn.disabled = true;
  try {
    await vehApi('/api/almacen/movimientos', { method: 'POST', body: { articulo_id: id, tipo, area: almFamilia, cantidad: document.getElementById('alm-m-cantidad').value.trim(), nota: document.getElementById('alm-m-nota').value.trim() } });
    await cargarAlmacen();
  } catch (err) { btn.disabled = false; vehError('alm-m-error', err.message); }
}
// Cargar en el stock un albarán o factura ya subidos en Proveedores
let almDocs = [], almLineas = [];
const almCajaAlb = html => { const c = document.getElementById('alm-form'); c.innerHTML = `<div class="veh-seccion">${html}</div>`; c.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
const almCerrarAlb = '<button class="veh-btn" onclick="document.getElementById(\'alm-form\').innerHTML=\'\'">Cerrar</button>';
const almDocRuta = d => `/api/almacen/documentos/${d.tipo}/${encodeURIComponent(d.id)}`;
async function almDocumentos() {
  almCajaAlb('Cargando documentos…');
  try {
    almDocs = (await vehApi('/api/almacen/documentos')).documentos;
    almCajaAlb(`<h3>Albaranes y facturas de Proveedores</h3>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px;"><span>¿Es nuevo? Súbelo aquí (también queda en Proveedores):</span>
        ${[['albaran', 'Subir albarán'], ['factura', 'Subir factura']].map(([t, n]) => `<label class="veh-btn prim" style="cursor:pointer;">${n}<input type="file" accept="image/*,application/pdf" style="display:none;" onchange="almSubirDoc('${t}', this.files[0])"></label>`).join('')}</div>
      <input type="search" placeholder="Buscar proveedor o número…" oninput="almBuscarDoc(this.value)" style="width:100%; padding:8px 10px; border:1px solid var(--border); border-radius:8px; margin-bottom:8px;">
      ${almDocs.length ? `<div class="veh-tabla-wrap" style="max-height:50vh; overflow:auto;"><table><tbody>${almDocs.map((d, i) => `<tr class="alm-doc"><td>${vehEsc(d.fecha || '—')}</td><td>${d.tipo === 'factura' ? 'Factura' : 'Albarán'}</td><td><b>${vehEsc(d.proveedor)}</b></td><td>${vehEsc(d.numero || '—')}</td><td>${vehEsc(d.concepto || '')}</td><td>${d.cargado ? '✓ Ya cargado' : `${d.precios ? '<span class="veh-sub">Precios ya apuntados</span> ' : ''}<button class="veh-btn mini prim" onclick="almLeerDoc(${i})">Cargar</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p>Todavía no hay documentos.</p>'}<p>${almCerrarAlb}</p>`);
  } catch (err) { almCajaAlb(vehEsc(err.message) + ' ' + almCerrarAlb); }
}
// Sube por el mismo camino que Proveedores y abre directamente sus líneas
async function almSubirDoc(tipo, file) {
  if (!file) return;
  almCajaAlb('Subiendo y leyendo el documento, puede tardar un minuto…');
  try {
    const r = await ORUMSubirFactura.subir(file, { tipo });
    if (r.duplicada) return almCajaAlb(`Ese documento ya estaba subido (${vehEsc(r.proveedor || '')} ${vehEsc(r.numero || '')}). Búscalo en la lista. <button class="veh-btn prim" onclick="almDocumentos()">Ver la lista</button>`);
    almDocs = (await vehApi('/api/almacen/documentos')).documentos;
    const i = almDocs.findIndex(d => d.tipo === tipo && String(d.id) === String(tipo === 'albaran' ? r.id : r.fileId));
    if (i < 0 || almDocs[i].cargado) return almDocumentos();
    await almLeerDoc(i);
  } catch (err) { almCajaAlb(vehEsc(err.message) + ' ' + almCerrarAlb); }
}
function almBuscarDoc(texto) {
  const q = almSinTildes(texto).split(/\s+/).filter(Boolean);
  document.querySelectorAll('.alm-doc').forEach(e => { e.style.display = q.every(p => almSinTildes(e.textContent).includes(p)) ? '' : 'none'; });
}
async function almLeerDoc(i) {
  const d = almDocs[i];
  almCajaAlb('Leyendo el documento con IA, puede tardar un minuto…');
  try {
    const r = await vehApi(almDocRuta(d) + '/lineas');
    almLineas = r.lineas;
    const arts = [...almDatos.articulos].sort((x, y) => x.articulo.localeCompare(y.articulo, 'es'));
    almCajaAlb(`<h3>${vehEsc(d.proveedor)} · ${d.tipo === 'factura' ? 'factura' : 'albarán'} ${vehEsc(d.numero || '')}</h3><p class="veh-sub">Comprueba a qué artículo va cada línea y cuánto se suma. Las líneas en «No cargar» no suman.</p>
      ${almLineas.some(l => l.ya) || r.relacionado ? `<p style="background:#fdf0d5; padding:8px 10px; border-radius:8px;">⚠ Parte de esto ya entró con ${d.tipo === 'factura' ? 'su albarán' : 'su factura'}: ya está descontado de la columna «Sumar». Revísalo.</p>` : ''}
      <style>html body #alm-form > .veh-seccion:has(#alm-al-tabla){width:1140px} #alm-al-tabla .alm-busca{width:280px} #alm-al-tabla select[id^="alm-al-fam"]{width:160px;font-size:15px;padding:0 8px;border:2px solid #b7ab97;border-radius:10px;background:#fff} #alm-al-tabla select:disabled{opacity:.6} #alm-al-tabla td{vertical-align:top} #alm-al-tabla td input:not([type=checkbox]),#alm-al-tabla td select{height:44px;box-sizing:border-box;margin:0} #alm-al-tabla .veh-sub{white-space:nowrap} #alm-al-tabla td.t{line-height:20px;padding-top:calc(10px + 12px)}</style>
      <div class="veh-tabla-wrap"><table id="alm-al-tabla"><thead><tr><th>En el documento</th><th>En el inventario</th><th>Familia</th><th>Pone</th><th>Sumar</th><th>Precio sin IVA</th></tr></thead><tbody>${almLineas.map((l, n) => `<tr><td class="t">${vehEsc(l.descripcion)}</td>
      <td><select id="alm-al-art-${n}" style="max-width:320px;" onchange="almFamiliaLinea(${n})"><option value="">No cargar</option><option value="nuevo" ${!l.articulo_id && Number(l.sumar) > 0 ? 'selected' : ''}>➕ Crear artículo nuevo</option>${arts.map(x => `<option value="${x.id}" ${x.id === l.articulo_id ? 'selected' : ''}>${vehEsc(x.articulo)}</option>`).join('')}</select>${(l.avisos || []).map(a => `<div style="background:#fdf0d5; padding:5px 8px; border-radius:8px; margin-top:5px; font-size:12.5px;">⚠ Ya entraron ${vehNum(a.cantidad)} el ${a.fecha.split('-').reverse().join('/')} ${a.como}. Si es este mismo material, pon Sumar 0.</div>`).join('')}</td>
      <td><select id="alm-al-fam-${n}"><option value="">Elige…</option>${Object.entries(almDatos.areas).map(([k, t]) => `<option value="${k}" ${k === almFamilia ? 'selected' : ''}>${vehEsc(t)}</option>`).join('')}</select></td>
      <td class="t">${vehNum(l.cantidad)}${l.unidad && l.unidad !== 'Unidad' ? `<div class="veh-sub">${vehEsc(l.unidad)}</div>` : ''}${l.envase_dudoso ? '<div class="veh-sub">⚠ En piezas: no pone cuántas trae cada caja</div>' : ''}${l.ya ? `<div class="veh-sub">ya entraron ${vehNum(l.ya)}</div>` : ''}</td><td><input id="alm-al-can-${n}" inputmode="decimal" style="width:80px;" value="${l.sumar}"></td><td><input id="alm-al-pre-${n}" inputmode="decimal" style="width:90px;" value="${l.precio || ''}"></td></tr>`).join('')}</tbody></table></div>
      <label style="display:flex; gap:10px; align-items:center; margin:12px 0 0; font-size:15px; cursor:pointer;"><input type="checkbox" id="alm-solo-precios" style="width:22px; height:22px;" onchange="almSoloPrecios(this.checked)"> <span><b>No sumar al almacén</b>, solo apuntar proveedor y precio</span></label>
      <div class="veh-error" id="alm-al-error"></div><p><button class="veh-btn prim" id="alm-al-ok" onclick="almCargarDoc(${i})">Meter en el almacén</button> ${almCerrarAlb}</p>`);
    almLineas.forEach((l, n) => almFamiliaLinea(n));
  } catch (err) { almCajaAlb(vehEsc(err.message) + ' ' + almCerrarAlb); }
}
// La familia se elige en los artículos nuevos; los que ya existen enseñan la suya
function almFamiliaLinea(n) {
  const v = document.getElementById('alm-al-art-' + n).value, a = almDatos.articulos.find(x => String(x.id) === v), f = document.getElementById('alm-al-fam-' + n);
  if (a) f.value = (a.areas || [])[0] || '';
  else if (f.disabled) f.value = almDatos.areas[almFamilia] ? almFamilia : '';
  f.disabled = !!a;
}
function almSoloPrecios(si) {
  almLineas.forEach((l, n) => { const c = document.getElementById('alm-al-can-' + n); c.value = si ? 0 : l.sumar; c.disabled = si; });
  document.getElementById('alm-al-ok').textContent = si ? 'Guardar precios' : 'Meter en el almacén';
}
async function almCargarDoc(i) {
  const v = id => document.getElementById(id).value.trim();
  const lineas = almLineas.map((l, n) => ({ descripcion: l.descripcion, unidad: l.unidad, articulo_id: v('alm-al-art-' + n), area: v('alm-al-fam-' + n), cantidad: v('alm-al-can-' + n), precio: v('alm-al-pre-' + n) })).filter(l => l.articulo_id);
  const btn = document.getElementById('alm-al-ok');
  if (lineas.some(l => l.articulo_id === 'nuevo' && !l.area && Number(l.cantidad.replace(',', '.')) > 0)) return vehError('alm-al-error', 'Elige la familia de cada artículo nuevo');
  btn.disabled = true;
  try {
    await vehApi(almDocRuta(almDocs[i]) + '/cargar', { method: 'POST', body: { area: almFamilia, lineas } });
    await cargarAlmacen();
  } catch (err) { btn.disabled = false; vehError('alm-al-error', err.message); }
}
function almFiltrar() {
  document.getElementById('alm-tabla').innerHTML = almTabla();
}
function almTabla() {
  const q = almSinTildes(almQ).split(/\s+/).filter(Boolean);
  const l = almDeFamilia().filter(a => (!almCat || a.categoria === almCat) && (almSolo !== 'reponer' || a.estado !== 'ok')
    && q.every(p => almSinTildes([a.articulo, a.categoria, a.referencia, a.ubicacion, a.proveedor].join(' ')).includes(p)));
  return `<div class="veh-seccion veh-tabla-wrap">${l.length ? `<table><thead><tr><th></th><th>Artículo</th><th>Categoría</th><th>Ubicación</th><th>Proveedor</th><th style="text-align:right;">Mín.</th><th style="text-align:right;">Cantidad</th><th>Estado</th><th></th></tr></thead><tbody>${l.map(a => `<tr>
    <td>${a.foto ? `<img data-recortar src="${vehEsc(a.foto)}" alt="" style="width:80px; height:80px; object-fit:contain;">` : ''}</td>
    <td><a href="#" onclick="abrirFicha('almacen', ${a.id}); return false;"><b>${vehEsc(a.articulo)}</b></a></td><td>${vehEsc(a.categoria)}</td><td>${vehEsc(a.ubicacion || '—')}</td><td>${vehEsc(a.proveedor || '—')}</td>
    <td style="text-align:right;">${vehNum(a.minimo)}</td><td style="text-align:right; white-space:nowrap;">${almDatos.responsable ? `<button class="veh-btn mini" title="Sale material" ${a.stock > 0 ? '' : 'disabled'} onclick="almFormMov(${a.id}, 'uso')">−</button> ` : ''}<b style="font-size:15px; margin:0 6px;">${vehNum(a.stock)}</b>${almDatos.responsable ? `<button class="veh-btn mini" title="Entra material" onclick="almFormMov(${a.id}, 'entrada')">+</button> ` : ''} ${vehEsc(a.unidad)}${a.en_camino ? `<div class="veh-sub">En camino: ${vehNum(a.en_camino)}</div>` : ''}</td>
    <td><span class="veh-dot" style="background:${ALM_ESTADO[a.estado][1]};"></span>${ALM_ESTADO[a.estado][0]}</td>
    <td>${almDatos.responsable ? `<button class="veh-btn mini" onclick="almFormArticulo(${a.id})">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table>`
    : '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">' + (almDeFamilia().length ? 'Ningún artículo coincide con la búsqueda.' : 'Todavía no hay artículos en esta familia. Añádelos con «+ Nuevo artículo».') + '</p>'}</div>`;
}

// Buscador y filtro de Pedidos y Movimientos: esconde las filas que no coinciden
const ALM_MOV = { entrada: 'Entrada', uso: 'Cogido', ajuste: 'Recuento' };
let almSel = '';
function almBarra(texto, todos, opciones) {
  return almLinea(`${almBuscadorHtml(texto, 'almOcultar()')}
    <select class="veh-btn" onchange="almSel=this.value; almOcultar()"><option value="">${todos}</option>${Object.entries(opciones).map(([k, n]) => `<option value="${k}" ${k === almSel ? 'selected' : ''}>${n}</option>`).join('')}</select>`);
}
function almOcultar() {
  const q = almSinTildes(almQ).split(/\s+/).filter(Boolean);
  document.querySelectorAll('.alm-f').forEach(e => {
    const t = almSinTildes(e.textContent);
    e.style.display = (!almSel || e.dataset.f === almSel) && q.every(p => t.includes(p)) ? '' : 'none';
  });
}
function almPedidos(estado) {
  const resp = almDatos.responsable;
  return almDatos.pedidos.filter(p => !estado || p.estado === estado).map(p => `<div class="veh-seccion alm-f" data-f="${p.estado}"><h3>${ALM_PEDIDO[p.estado]} · ${vehEsc(almDatos.areas[p.area] || p.area)}</h3>
    <div class="veh-sub">Pedido nº ${p.id} de ${vehEsc(p.solicitado_por)}, ${new Date(p.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}${p.pedido_por ? ' · aprobado por ' + vehEsc(p.pedido_por) : ''}${p.cerrado_por ? ' · cerrado por ' + vehEsc(p.cerrado_por) : ''}</div>
    <table><thead><tr><th>Artículo</th><th>Proveedor</th><th style="text-align:right;">Pedido</th><th style="text-align:right;">Recibido</th>${resp && p.estado === 'pedido' ? '<th>Llega ahora</th>' : ''}</tr></thead><tbody>${p.lineas.map(l => `<tr>
      <td>${vehEsc(l.nombre)}${l.articulo_id ? '' : ' <span class="veh-sub">(no está en la lista)</span>'}</td><td>${vehEsc(l.proveedor || '—')}</td><td style="text-align:right;">${vehNum(l.cantidad)} ${vehEsc(l.unidad)}</td><td style="text-align:right;">${vehNum(l.recibido)}</td>
      ${resp && p.estado === 'pedido' ? `<td><input class="alm-llega-${p.id}" data-linea="${l.id}" inputmode="decimal" style="width:80px;" value="${Math.max(0, l.cantidad - l.recibido)}"></td>` : ''}</tr>`).join('')}</tbody></table>
    ${p.tiene_albaran ? `<p><button class="veh-btn mini" onclick="almAlbaran(${p.id})">Ver albarán</button></p>` : ''}
    ${resp && p.estado === 'pendiente' ? `<div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" onclick="almAccion(${p.id}, 'pedir')">Aprobado y pedido al proveedor</button><button class="veh-btn peligro" onclick="almAccion(${p.id}, 'rechazar')">Rechazar</button><button class="veh-btn" onclick="almBorrarPedido(${p.id})">🗑 Anular (borrar)</button></div>` : ''}
    ${resp && p.estado === 'pedido' ? `<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-top:8px; font-size:12.5px;">
      <label>Foto o PDF del albarán <input type="file" id="alm-alb-${p.id}" accept="image/jpeg,image/png,application/pdf"></label>
      <label><input type="checkbox" id="alm-ok-${p.id}"> Albarán comprobado</label>
      <label><input type="checkbox" id="alm-cerrar-${p.id}"> Lo que falte ya no va a llegar</label>
      <button class="veh-btn prim" onclick="almRecibir(${p.id})">Meter en el almacén</button></div>` : ''}
    <div class="veh-error" id="alm-err-${p.id}"></div></div>`).join('') || '<div class="veh-seccion">' + (estado ? 'No hay ninguno ahora mismo.' : 'Todavía no hay pedidos.') + '</div>';
}

async function almAccion(id, accion) {
  if (accion === 'rechazar' && !confirm('¿Rechazar este pedido?')) return;
  try { await vehApi('/api/almacen/pedidos/' + id + '/' + accion, { method: 'POST', body: {} }); await cargarAlmacen(); }
  catch (err) { vehError('alm-err-' + id, err.message); }
}
async function almBorrarPedido(id) {
  if (!confirm('¿Borrar este pedido? No se puede recuperar.')) return;
  try { await vehApi('/api/almacen/pedidos/' + id, { method: 'DELETE' }); await cargarAlmacen(); }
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
  return `<div class="veh-seccion veh-tabla-wrap"><table><thead><tr><th>Fecha</th><th>Artículo</th><th>Movimiento</th><th style="text-align:right;">Cantidad</th><th>Quién</th><th>Zona</th><th></th></tr></thead><tbody>${almMovs.map(m => `<tr class="alm-f" data-f="${m.tipo}" style="${m.anulado_en ? 'opacity:.5; text-decoration:line-through;' : ''}">
    <td>${new Date(m.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${vehEsc(m.articulo)}</td><td>${ALM_MOV[m.tipo]}</td><td style="text-align:right;">${vehNum(Number(m.cantidad))}</td><td>${vehEsc(m.persona || '')}</td><td>${vehEsc(almDatos.areas[m.area] || m.area || '')}</td>
    <td>${m.anulado_en || m.pedido_id ? '' : `<button class="veh-btn mini" onclick="almAnular(${m.id})">Anular</button>`}</td></tr>`).join('')}</tbody></table><div class="veh-error" id="alm-err-mov"></div></div>`;
}
async function almAnular(id) {
  if (!confirm('¿Anular este apunte?')) return;
  try { await vehApi('/api/almacen/movimientos/' + id, { method: 'DELETE' }); await cargarAlmacen(); }
  catch (err) { vehError('alm-err-mov', err.message); }
}

function almFormArticulo(id) {
  const a = id ? almDatos.articulos.find(x => x.id === id) : { unidad: 'Unidad', minimo: 1, categoria: '', areas: almFamilia === 'todos' ? [] : [almFamilia] };
  const c = (campo, etiqueta, extra) => `<div><label>${etiqueta}</label><input id="alm-a-${campo}" value="${vehEsc(a[campo] == null ? '' : a[campo])}" autocomplete="off" ${extra || ''}></div>`;
  const cats = [...new Set(almDatos.articulos.map(x => x.categoria).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es'));
  const categoria = `<div><label>Categoría</label><select id="alm-a-categoria" onchange="const n = document.getElementById('alm-a-categoria-nueva'); n.style.display = this.value === '__nueva' ? '' : 'none'; if (this.value === '__nueva') n.focus()"><option value="">Elige una categoría…</option>${cats.map(x => `<option value="${vehEsc(x)}" ${x === a.categoria ? 'selected' : ''}>${vehEsc(x)}</option>`).join('')}<option value="__nueva">➕ Nueva categoría…</option></select><input id="alm-a-categoria-nueva" autocomplete="off" placeholder="Nombre de la categoría nueva" style="display:none; margin-top:6px;"></div>`;
  const form = document.getElementById('alm-form');
  form.innerHTML = `<div class="veh-seccion"><h3>${id ? 'Editar ' + vehEsc(a.articulo) : 'Nuevo artículo'}</h3><div class="veh-form">
    ${c('articulo', 'Artículo')}${categoria}${c('unidad', 'Unidad (garrafa, caja…)')}${c('minimo', 'Mínimo (avisa por debajo)', 'inputmode="decimal"')}
    <div><label>${id ? 'Cantidad contada (vacío = no cambiar)' : 'Cantidad que hay'}</label><input id="alm-a-stock" inputmode="decimal" autocomplete="off"></div>
    ${c('ubicacion', 'Ubicación')}${c('proveedor', 'Proveedor')}
  </div>
  ${almZonaFoto(a.foto)}
  <div style="display:flex; gap:6px 14px; flex-wrap:wrap; font-size:12.5px; margin-top:10px;"><span>Familia:</span>${Object.entries(almDatos.areas).map(([k, n]) => `<label><input type="checkbox" class="alm-a-area" value="${k}" ${a.areas.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
  <button type="button" class="veh-btn" style="margin-top:8px;" onclick="almBuscarFoto()">🔍 Buscar foto en internet</button>
  <span class="veh-sub">Clic derecho en la imagen → «Copiar imagen», vuelve aquí y pulsa Ctrl+V.</span>
  <div class="veh-error" id="alm-a-error"></div>
  <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" id="alm-a-guardar" onclick="almGuardar(${id || 'null'})">Guardar</button><button class="veh-btn" onclick="document.getElementById('alm-form').innerHTML=''">Cancelar</button>
    ${id ? `<button class="veh-btn peligro" style="margin-left:auto;" onclick="almRetirar(${id})">Retirar</button>` : ''}</div></div>`;
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
// Zona para arrastrar, pegar o elegir la foto (la usa también el inventario de vehículos)
const almZonaFoto = foto => `<label id="alm-suelta" ondragover="event.preventDefault(); this.style.borderColor='#c08a2e'" ondragleave="this.style.borderColor=''" ondrop="almSoltar(event)"
    style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; min-height:130px; margin-top:10px; padding:12px; border:2px dashed #b9ae95; border-radius:12px; cursor:pointer; text-align:center;">
    <img id="alm-a-vista" alt="" ${foto ? `src="${vehEsc(foto)}"` : 'hidden'} style="max-height:110px; max-width:100%;">
    <span id="alm-a-texto">Arrastra aquí la foto, pégala con Ctrl+V o pulsa para elegirla</span>
    <input type="file" id="alm-a-foto" accept="image/jpeg,image/png,image/webp" hidden onchange="almVistaFoto()">
  </label>`;
const almErrorFoto = t => vehError(document.getElementById('alm-a-error') ? 'alm-a-error' : 'inv-a-error', t);
function almBuscarFoto() {
  const nombre = (document.getElementById('alm-a-articulo') || document.getElementById('inv-a-articulo')).value.trim();
  if (!nombre) return almErrorFoto( 'Escribe primero el nombre del artículo');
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
  if (!f || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return almErrorFoto( 'La foto tiene que ser JPG, PNG o WEBP');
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
  almErrorFoto( '');
}
async function almGuardar(id) {
  const datos = { areas: [...document.querySelectorAll('.alm-a-area:checked')].map(x => x.value) };
  ['articulo', 'categoria', 'unidad', 'minimo', 'stock', 'ubicacion', 'proveedor'].forEach(c => { datos[c] = document.getElementById('alm-a-' + c).value.trim(); });
  if (datos.categoria === '__nueva') datos.categoria = document.getElementById('alm-a-categoria-nueva').value.trim();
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
  } catch (err) { btn.disabled = false; almErrorFoto( err.message); }
}
async function almRetirar(id) {
  if (!confirm('¿Retirar este artículo? Su historial se conserva.')) return;
  try { await vehApi('/api/almacen/articulos/' + id, { method: 'PUT', body: { activo: false } }); await cargarAlmacen(); }
  catch (err) { almErrorFoto( err.message); }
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
        <td style="white-space:nowrap;">${puede ? `<button class="veh-btn mini" onclick="fichaEditar(${c.id})">Editar</button> <button class="veh-btn mini" onclick="fichaAnular(${c.id}, '${origen}', ${id})">Quitar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${puede ? `<h4 id="ficha-titulo" style="margin:14px 0 6px;">Apuntar una compra o un precio</h4><div class="veh-form">
        ${campo('proveedor', 'Proveedor', `value="${vehEsc(ultima ? ultima.proveedor : '')}"`)}${campo('precio', 'Precio por unidad, sin IVA (€)', 'inputmode="decimal"')}${campo('cantidad', 'Cantidad (opcional)', 'inputmode="decimal"')}${campo('fecha', 'Fecha', 'type="date"')}${campo('nota', 'Nota')}
      </div><div class="veh-sub">Esto guarda el precio; no cambia las existencias.</div><div class="veh-error" id="ficha-error"></div>
      <button id="ficha-guardar" class="veh-btn prim" style="margin-top:8px;" onclick="fichaGuardar('${origen}', ${id})">Guardar precio</button>` : ''}`;
    fichaPrecios = compras;
    fichaEditando = null;
  } catch (err) { cont.textContent = err.message; }
}
let fichaPrecios = [], fichaEditando = null;
function fichaEditar(compraId) {
  const c = fichaPrecios.find(x => x.id === compraId);
  if (!c) return;
  fichaEditando = compraId;
  const poner = (k, v) => { document.getElementById('ficha-' + k).value = v == null ? '' : v; };
  poner('proveedor', c.proveedor); poner('precio', String(c.precio).replace('.', ',')); poner('cantidad', c.cantidad == null ? '' : String(c.cantidad).replace('.', ','));
  poner('fecha', String(c.fecha || '').slice(0, 10)); poner('nota', c.nota);
  document.getElementById('ficha-titulo').textContent = 'Corregir esta compra';
  document.getElementById('ficha-guardar').textContent = 'Guardar cambios';
  document.getElementById('ficha-precio').focus();
}
async function fichaGuardar(origen, id) {
  const body = {};
  ['proveedor', 'precio', 'cantidad', 'fecha', 'nota'].forEach(c => { body[c] = document.getElementById('ficha-' + c).value.trim(); });
  const [url, method] = fichaEditando ? ['/api/almacen/compras/' + fichaEditando, 'PUT'] : ['/api/almacen/ficha/' + origen + '/' + id, 'POST'];
  try { await vehApi(url, { method, body }); await fichaCompras(origen, id); }
  catch (err) { vehError('ficha-error', err.message); }
}
async function fichaAnular(compraId, origen, id) {
  if (!confirm('¿Quitar este precio?')) return;
  try { await vehApi('/api/almacen/compras/' + compraId, { method: 'DELETE' }); await fichaCompras(origen, id); }
  catch (err) { vehError('ficha-error', err.message); }
}

// Los formularios de Inventario (artículo, − y +, albaranes) y los del inventario
// de vehículos se abren en una ventana encima, sin mover la lista.
function almCerrarVentanas() {
  ['alm-form', 'inv-form'].forEach(id => { const c = document.getElementById(id); if (c) c.innerHTML = ''; });
}
(function () {
  // Cuelgan de <body> para ocupar toda la pantalla, no la caja que contiene la lista
  ['alm-form', 'inv-form'].forEach(id => { const c = document.createElement('div'); c.id = id; document.body.appendChild(c); });
  const st = document.createElement('style');
  st.textContent = '#alm-form:not(:empty), #inv-form:not(:empty){position:fixed; inset:0; z-index:900; display:flex; overflow:auto; padding:20px; background:rgba(0,0,0,.45);}' +
    'html body #alm-form > .veh-seccion, html body #inv-form > .veh-seccion{margin:auto; width:920px; max-width:100%; background:#fff; box-shadow:0 20px 60px rgba(0,0,0,.35);}' +
    'html body input[id^="alm-al-"], html body input[class^="alm-llega-"]{box-sizing:border-box; width:110px !important; height:44px; padding:0 10px; font-size:18px; font-weight:700; text-align:center; color:#1d1b18; background:#fff; border:2px solid #b7ab97; border-radius:10px; outline:none;}' +
    'html body input[id^="alm-al-"]:focus, html body input[class^="alm-llega-"]:focus{border-color:#1d1b18; box-shadow:0 0 0 3px rgba(183,171,151,.45);}' +
    'html body .alm-busca{width:320px; max-width:100%;} html body .alm-busca input{box-sizing:border-box; width:100%; height:44px; padding:0 12px; font-size:15px; color:#1d1b18; background:#fff; border:2px solid #b7ab97; border-radius:10px;}' +
    '.alm-busca-lista{max-height:220px; overflow:auto; margin-top:4px; border:1px solid #d9d2c4; border-radius:10px; background:#fff;}' +
    'html body .alm-busca-lista button{display:block; width:100%; text-align:left; padding:9px 12px; font-size:14px; color:#1d1b18; background:#fff; border:0; border-bottom:1px solid #f0ece4; cursor:pointer;} html body .alm-busca-lista button:hover{background:#f3efe6;}';
  document.head.appendChild(st);
})();
window.addEventListener('hashchange', almCerrarVentanas);
// Al tocar una cantidad se selecciona, para escribir encima sin borrar antes
document.addEventListener('focusin', e => { if (e.target.matches('input[id^="alm-al-"], input[class^="alm-llega-"]')) e.target.select(); });

// Al cargar un albarán o factura, el artículo de cada línea se elige escribiendo.
// El desplegable sigue debajo (oculto) y es el que guarda lo elegido.
function almBuscable(sel) {
  sel.dataset.buscable = '1';
  sel.style.display = 'none';
  const caja = document.createElement('div');
  caja.className = 'alm-busca';
  caja.innerHTML = '<input type="text" autocomplete="off" placeholder="🔍 Escribe para buscar…"><div class="alm-busca-lista" hidden></div>';
  sel.after(caja);
  const texto = caja.querySelector('input'), lista = caja.querySelector('.alm-busca-lista');
  const elegido = () => { texto.value = sel.value ? sel.options[sel.selectedIndex].text : ''; lista.hidden = true; };
  const filtrar = q => {
    const palabras = almSinTildes(q).split(/\s+/).filter(Boolean);
    lista.innerHTML = '';
    [...sel.options].forEach(o => {
      if (o.value && o.value !== 'nuevo' && !palabras.every(p => almSinTildes(o.text).includes(p))) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o.text;
      b.onmousedown = e => e.preventDefault(); // que el clic no cierre la lista antes de elegir
      b.onclick = () => { sel.value = o.value; elegido(); texto.blur(); sel.dispatchEvent(new Event('change')); };
      lista.appendChild(b);
    });
    lista.hidden = false;
  };
  texto.onfocus = () => { texto.select(); filtrar(''); };
  texto.oninput = () => filtrar(texto.value);
  texto.onblur = elegido;
  texto.onkeydown = e => {
    if (e.key === 'Escape') texto.blur();
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // Intro elige el primer artículo que coincide
    const primero = [...lista.children].find(b => b.textContent !== 'No cargar' && !b.textContent.startsWith('➕'));
    if (texto.value && primero) primero.click();
  };
  elegido();
}
new MutationObserver(() => {
  document.querySelectorAll('select[id^="alm-al-art-"]:not([data-buscable])').forEach(almBuscable);
}).observe(document.getElementById('alm-form'), { childList: true, subtree: true });

// La cabecera de la lista se queda fija al bajar
(function () {
  const st = document.createElement('style');
  st.textContent = 'html body #alm-tabla .veh-tabla-wrap{max-height:calc(100vh - 130px); overflow:auto;}' +
    'html body #alm-tabla .veh-tabla-wrap table{overflow:visible;}' +
    'html body #alm-tabla .veh-tabla-wrap thead th{position:sticky; top:0; z-index:2; background:#f7f4ee; box-shadow:0 1px 0 #e3ddd0;}' +
    'html.glass.oscuro body #alm-tabla .veh-tabla-wrap thead th{background:#23211d; box-shadow:0 1px 0 #3a372f;}';
  document.head.appendChild(st);
})();

// Proveedor: se busca en la lista y, si no está, se crea al guardar
let almProveedores = null;
function almProveedor(input) {
  input.dataset.proveedor = '1';
  input.autocomplete = 'off';
  input.placeholder = '🔍 Busca o escribe uno nuevo';
  const caja = document.createElement('div'), lista = document.createElement('div');
  caja.className = 'alm-busca';
  lista.className = 'alm-busca-lista';
  lista.hidden = true;
  caja.appendChild(lista);
  input.after(caja);
  const opcion = (texto, valor) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texto;
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => { input.value = valor; input.blur(); };
    lista.appendChild(b);
  };
  const filtrar = async q => {
    if (!almProveedores) almProveedores = vehApi('/api/almacen/proveedores').then(r => r.proveedores).catch(() => []);
    const todos = await almProveedores, palabras = almSinTildes(q).split(/\s+/).filter(Boolean), nuevo = q.trim();
    if (document.activeElement !== input) return;
    lista.innerHTML = '';
    if (nuevo && !todos.some(p => almSinTildes(p) === almSinTildes(nuevo))) opcion('➕ Crear «' + nuevo + '»', nuevo);
    todos.filter(p => palabras.every(x => almSinTildes(p).includes(x))).forEach(p => opcion(p, p));
    lista.hidden = !lista.children.length;
  };
  input.addEventListener('focus', () => { input.select(); filtrar(''); });
  input.addEventListener('input', () => filtrar(input.value));
  input.addEventListener('blur', () => { lista.hidden = true; });
}
new MutationObserver(() => {
  document.querySelectorAll('#ficha-proveedor:not([data-proveedor]), #alm-a-proveedor:not([data-proveedor])').forEach(almProveedor);
}).observe(document.body, { childList: true, subtree: true });
