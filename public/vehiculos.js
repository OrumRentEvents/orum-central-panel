// Módulo Vehículos (fase 1) — Flota, Ficha y Vencimientos. Cargado por
// index.html; usa sus globales (kpiCard, escHtml, marcarMenuActivo,
// #content-title/#content-body). API en lib/vehiculosRutas.js.
// Ver docs/superpowers/specs/2026-10-20-modulo-vehiculos-design.md

const VEH_TIPOS = { furgoneta: 'Furgoneta', camion: 'Camión', turismo: 'Turismo', otro: 'Otro' };
const VEH_PROPIEDAD = { propio: 'Propio', renting: 'Renting', leasing: 'Leasing', alquilado: 'Alquilado' };
const VEH_VENC = { itv: 'ITV', seguro: 'Seguro', ivtm: 'IVTM (circulación)', revision: 'Revisión', tacografo: 'Tacógrafo', fin_renting: 'Fin de renting', otro: 'Otro' };
const VEH_MANT = { mantenimiento: 'Mantenimiento', revision: 'Revisión', itv: 'ITV', reparacion: 'Reparación', neumaticos: 'Neumáticos', averia: 'Avería', limpieza: 'Limpieza', otro: 'Otro' };
const VEH_DOC = { permiso_circulacion: 'Permiso de circulación', ficha_tecnica: 'Ficha técnica', poliza: 'Póliza de seguro', itv: 'Tarjeta ITV', contrato_renting: 'Contrato de renting', otro: 'Otro' };
// Vehículo no disponible para Rutas (pestaña «No disponibles», public/vehiculos-disponibilidad.js)
const VEH_NO_DISP = { taller: 'En taller', averia: 'Averiado', itv: 'En la ITV', roto: 'Roto / siniestro', otro: 'No disponible' };
const VEH_COLOR = { ok: 'var(--green)', aviso: 'var(--orange)', vencido: 'var(--red)' };
const VEH_ESTADO_TXT = { ok: 'Al día', aviso: 'Próximo', vencido: 'Vencido' };

let vehVerInactivos = false;
let vehFichaActual = null; // última respuesta de GET /api/vehiculos/:id
let vehOrdenMant = { campo: 'fecha', asc: false };
let vehEditandoMant = null; // id del mantenimiento en edición
let vehEditandoDoc = null;  // id del documento en edición

(function estilosVehiculos() {
  const css = `
    .veh-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(250px, 1fr)); gap:12px; }
    .veh-card { background:var(--g-tabla, #fff); color:var(--g-tinta, inherit); border:1px solid var(--border); border-radius:12px; padding:14px; cursor:pointer; border-left:4px solid var(--green); }
    .veh-card:hover { border-color:var(--gray-400); }
    .veh-card.aviso { border-left-color:var(--orange); } .veh-card.vencido { border-left-color:var(--red); }
    .veh-card { position:relative; }
    .veh-inc { position:absolute; top:10px; right:10px; border:0.5px solid #F0997B; background:#FAECE7; color:#993C1D; font-size:12px; font-weight:600; padding:3px 8px; border-radius:6px; cursor:pointer; font-family:inherit; }
    .veh-inc.con { background:#D85A30; color:#fff; border-color:#D85A30; }
    .veh-mat { font-size:18px; font-weight:600; letter-spacing:.5px; }
    .veh-sub { font-size:12px; color:var(--text-muted); margin-top:2px; }
    .veh-dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:6px; vertical-align:middle; }
    .veh-seccion { background:var(--g-tabla, #fff); color:var(--g-tinta, inherit); border:1px solid var(--border); border-radius:12px; padding:14px; margin-bottom:14px; }
    .veh-seccion h3 { font-size:14px; font-weight:600; margin:0 0 10px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
    .veh-form { display:grid; grid-template-columns:repeat(auto-fill, minmax(180px, 1fr)); gap:10px; }
    .veh-form label { display:block; font-size:11px; color:var(--text-muted); margin-bottom:3px; }
    .veh-form input, .veh-form select, .veh-form textarea { width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px; font-family:inherit; }
    .veh-btn { padding:6px 12px; border-radius:10px; border:1px solid var(--border); background:var(--g-campo, #fff); color:var(--g-tinta, inherit); font-size:12.5px; cursor:pointer; font-family:inherit; }
    .veh-btn.prim { background:var(--g-tinta, var(--black)); border-color:var(--g-tinta, var(--black)); color:var(--g-contra, #fff); }
    .veh-btn.peligro { color:var(--red); }
    .veh-btn.mini { padding:2px 8px; font-size:11.5px; }
    .veh-error { color:var(--red); font-size:12px; margin-top:6px; min-height:0; }
    .veh-aviso-rutas { background:#fff7e0; color:#5a4310; border:1px solid #f0d890; border-radius:12px; padding:8px 12px; font-size:12.5px; margin-bottom:12px; }
    .veh-tabla-wrap { overflow-x:auto; }
    .veh-tabla-wrap table { width:100%; }
    .veh-tabla-wrap tr.vencido td { background:#fdecea; } .veh-tabla-wrap tr.aviso td { background:#fff4e5; }
    .veh-tabla-wrap th.ord { cursor:pointer; user-select:none; }
    @media (max-width: 600px) { .veh-form { grid-template-columns:1fr 1fr; } .veh-mat { font-size:16px; } }`;
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
})();

// ── Utilidades ──
const vehEsc = s => (typeof escHtml === 'function' ? escHtml(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const vehNum = n => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('es-ES'));
const vehEuros = n => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
const vehFecha = f => (f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) + '/' + String(f).slice(0, 4) : '—');
const vehOpts = (mapa, sel, vacio) => (vacio ? '<option value="">' + vacio + '</option>' : '') +
  Object.entries(mapa).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
const vehNombre = v => [v.marca, v.modelo].filter(Boolean).join(' ') || 'Sin modelo';

async function vehApi(url, opciones) {
  const o = opciones || {};
  const init = { method: o.method || 'GET' };
  if (o.form) init.body = o.form;
  else if (o.body) { init.body = JSON.stringify(o.body); init.headers = { 'Content-Type': 'application/json' }; }
  const resp = await fetch(url, init);
  const json = await resp.json().catch(() => ({ error: 'Respuesta no válida del servidor' }));
  if (!resp.ok || json.error) throw new Error(json.error || ('Error ' + resp.status));
  return json;
}

// "ITV · vence en 12 días", "Revisión · faltan 800 km", "Seguro · vencido hace 3 días"
function vehTextoPlazo(x) {
  const partes = [];
  if (x.dias_restantes !== null && x.dias_restantes !== undefined) {
    const d = x.dias_restantes;
    partes.push(d < 0 ? 'vencido hace ' + (-d) + (d === -1 ? ' día' : ' días') : d === 0 ? 'vence hoy' : 'vence en ' + d + (d === 1 ? ' día' : ' días'));
  }
  if (x.km_restantes !== null && x.km_restantes !== undefined) {
    const k = x.km_restantes;
    partes.push(k <= 0 ? 'pasado ' + vehNum(-k) + ' km' : 'faltan ' + vehNum(k) + ' km');
  }
  return partes.join(' · ') || 'sin km actuales';
}

// "📅 Cita: 28/10/2026 · ITV Marbella" (en rojo si la fecha ya pasó y sigue sin renovarse)
// Con cita_nota (al completar con «hay que volver»): el motivo de la nueva visita
function vehCitaHtml(x) {
  const nota = x.cita_nota ? ' — ' + vehEsc(x.cita_nota) : '';
  if (!x.cita_pedida || !x.cita_fecha) return x.cita_nota ? `<div style="font-size:11.5px; margin-top:3px; color:#b45309;">⚠ Hay que volver${nota} (sin cita pedida)</div>` : '';
  const pasada = x.estado_cita === 'pasada';
  return `<div style="font-size:11.5px; margin-top:3px; color:${pasada ? 'var(--red)' : 'var(--green)'};">📅 Cita: ${vehFecha(x.cita_fecha)}${x.cita_lugar ? ' · ' + vehEsc(x.cita_lugar) : ''}${nota}${pasada ? ' (cita pasada, revisar)' : ''}</div>`;
}

function vehError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg || '';
}

// ── Buscador (arriba en Flota, Vencimientos y Uso) y orden de columnas ──
let vehBusqueda = '';
const vehNorm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function vehBuscadorHtml(placeholder) {
  return `<div class="search-box" style="flex:1; min-width:200px; max-width:380px;"><input type="text" id="veh-buscador" placeholder="${placeholder || 'Buscar matrícula, vehículo, conductor...'}" value="${vehEsc(vehBusqueda)}" oninput="vehBusqueda = this.value; vehFiltrar()"></div>`;
}
// Oculta lo que no coincide: usa data-filtro si lo hay (filas con detalle) o el texto visible.
function vehFiltrar() {
  const q = vehNorm(vehBusqueda).trim();
  document.querySelectorAll('#content-body .veh-filtrable').forEach(el => {
    el.style.display = !q || vehNorm(el.dataset.filtro || el.textContent).includes(q) ? '' : 'none';
  });
}
const vehOrdenes = { usoVeh: { campo: 'km', asc: false }, usoCond: { campo: 'km', asc: false }, venc: null };
function vehOrdenar(lista, orden, valor) {
  if (!orden) return lista;
  return [...lista].sort((a, b) => {
    let va = valor(a, orden.campo), vb = valor(b, orden.campo);
    if (typeof va === 'string' || typeof vb === 'string') { va = vehNorm(va); vb = vehNorm(vb); }
    return (va < vb ? -1 : va > vb ? 1 : 0) * (orden.asc ? 1 : -1);
  });
}
// Cabecera que ordena al pulsar; repinta con la función indicada.
function vehTh(clave, campo, texto, repintar) {
  const o = vehOrdenes[clave];
  const flecha = o && o.campo === campo ? (o.asc ? ' ▲' : ' ▼') : '';
  return `<th class="ord" onclick="vehCambiarOrden('${clave}', '${campo}', ${repintar})">${texto}${flecha}</th>`;
}
function vehCambiarOrden(clave, campo, repintar) {
  const o = vehOrdenes[clave];
  // Primer clic: textos de la A a la Z, números de mayor a menor.
  const esTexto = ['vehiculo', 'conductor'].includes(campo);
  vehOrdenes[clave] = { campo, asc: o && o.campo === campo ? !o.asc : esTexto };
  repintar();
}

// ── Contador del menú ──
async function actualizarContadorVehiculos() {
  try {
    const json = await vehApi('/api/vehiculos/vencimientos');
    ponerContadorMenu('vehiculos', json.contador, (json.avisos ?? json.contador) + ' vencimientos vencidos o próximos' + (json.por_confirmar ? ' · ' + json.por_confirmar + ' facturas por confirmar' : ''));
  } catch (e) { /* sin contador si falla: no molesta al resto del panel */ }
}

// ── Flota ──
async function cargarVehiculos() {
  document.getElementById('content-title').textContent = 'Vehículos · Flota';
  marcarMenuActivo('menu-item-veh-flota');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando flota...</p>';
  try {
    pintarFlota(await vehApi('/api/vehiculos' + (vehVerInactivos ? '?inactivos=1' : '')));
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

function pintarFlota(json) {
  const k = json.kpis;
  const sinFicha = json.rutas_sin_asignar || [];
  const conIncidencias = ROLES_INCIDENCIAS.includes(usuarioActual.rol);
  const tarjetas = json.vehiculos.map(v => {
    const p = v.proximo;
    const linea = p ? `<span class="veh-dot" style="background:${VEH_COLOR[p.estado]}"></span>${vehEsc(VEH_VENC[p.tipo] || p.tipo)} · ${vehTextoPlazo(p)}`
      : '<span style="color:var(--text-muted)">Sin vencimientos</span>';
    return `<div class="veh-card veh-filtrable ${v.estado}" data-filtro="${vehEsc([v.matricula, vehNombre(v), v.nombre_rutas, v.nombre_localizador].filter(Boolean).join(' '))}" onclick="abrirFichaVehiculo(${v.id})">
      ${conIncidencias ? `<button class="veh-inc" data-veh-inc="${v.id}" title="Registrar una incidencia de este vehículo" onclick="event.stopPropagation(); cargarIncidencias({ nueva: true, vehiculo: ${v.id}, origen: 'vehiculo' })">⚠</button>` : ''}
      <div class="veh-mat">${vehEsc(v.matricula || 'Sin matrícula')}</div>
      <div class="veh-sub">${vehEsc(vehNombre(v))}${v.nombre_rutas ? ' · Rutas: ' + vehEsc(v.nombre_rutas) : ''}${v.propiedad !== 'propio' ? ' · ' + VEH_PROPIEDAD[v.propiedad] : ''}</div>
      <div style="font-size:12.5px; margin-top:10px;">${v.km_actuales !== null ? vehNum(v.km_actuales) + ' km' : '<span style="color:var(--text-muted)">Km sin registrar</span>'}</div>
      <div style="font-size:12.5px; margin-top:4px;">${linea}</div>
      ${v.no_disponible ? `<div style="font-size:12px; margin-top:6px; display:inline-block; padding:2px 8px; border-radius:10px; background:#FDECEA; color:#A12B1D; font-weight:600;" title="No se puede asignar a ninguna ruta">⛔ ${vehEsc(VEH_NO_DISP[v.no_disponible.motivo] || 'No disponible')}${v.no_disponible.hasta ? ' hasta el ' + vehFecha(v.no_disponible.hasta).slice(0, 5) : ''}</div><br>` : ''}
      ${v.por_confirmar ? `<div style="font-size:12px; margin-top:6px; display:inline-block; padding:2px 8px; border-radius:10px; background:#FFF0D4; color:#8A5A12; font-weight:600;">🧾 ${v.por_confirmar} ${v.por_confirmar === 1 ? 'factura' : 'facturas'} por confirmar</div>` : ''}
    </div>`;
  }).join('');
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('Vehículos activos', k.activos)}
      ${kpiCard('Vencidos', `<span style="color:${k.vencidos ? 'var(--red)' : 'inherit'}">${k.vencidos}</span>`)}
      ${kpiCard('Vencen en 30 días', `<span style="color:${k.en_aviso ? 'var(--orange)' : 'inherit'}">${k.en_aviso}</span>`)}
      ${kpiCard('Mantenimientos del mes', k.mant_mes_n + ' · ' + vehEuros(k.mant_mes_importe))}
      ${k.por_confirmar ? kpiCard('Facturas por confirmar', `<span style="color:var(--orange)">${k.por_confirmar}</span>`) : ''}
    </div>
    ${sinFicha.length ? `<div class="veh-aviso-rutas">En Rutas hay vehículos sin ficha: <b>${sinFicha.map(vehEsc).join(', ')}</b>. Crea su ficha o asígnalos en el campo "Nombre en Rutas".</div>` : ''}
    <div style="display:flex; gap:8px; align-items:center; margin-bottom:12px; flex-wrap:wrap;">
      ${vehBuscadorHtml('Buscar matrícula, modelo, nombre en Rutas...')}
      <select onchange="vehVerInactivos = this.value === '1'; cargarVehiculos();" style="padding:6px 8px; border:1px solid var(--border); border-radius:4px;">
        <option value="0" ${vehVerInactivos ? '' : 'selected'}>Activos</option>
        <option value="1" ${vehVerInactivos ? 'selected' : ''}>Dados de baja</option>
      </select>
      ${conIncidencias ? `<button class="veh-btn" style="margin-left:auto;" onclick="cargarIncidencias({ nueva: true, tipo: 'vehiculo', origen: 'vehiculo' })">⚠ Incidencia de vehículo</button>` : ''}
      <button class="veh-btn prim" style="${conIncidencias ? '' : 'margin-left:auto;'}" onclick="abrirFichaVehiculo(null)">+ Nuevo vehículo</button>
    </div>
    ${json.vehiculos.length ? `<div class="veh-grid">${tarjetas}</div>` : '<p class="loading-text">No hay vehículos ' + (vehVerInactivos ? 'dados de baja.' : 'activos.') + '</p>'}`;
  vehFiltrar();
  if (conIncidencias) marcarIncidenciasFlota();
}
// En cada tarjeta, cuántas incidencias sin resolver tiene (de las que este usuario ve)
async function marcarIncidenciasFlota() {
  try {
    const n = {};
    (await vehApi('/api/incidencias')).incidencias.forEach(i => { if (i.vehiculo_id && i.estado !== 'resuelta') n[i.vehiculo_id] = (n[i.vehiculo_id] || 0) + 1; });
    document.querySelectorAll('[data-veh-inc]').forEach(b => {
      const c = n[b.getAttribute('data-veh-inc')];
      if (!c) return;
      b.classList.add('con');
      b.textContent = '⚠ ' + c;
      b.title = c + (c === 1 ? ' incidencia sin resolver' : ' incidencias sin resolver') + ' · pulsa para registrar otra';
    });
  } catch (e) { /* sin contador si falla */ }
}

// ── Ficha ──
async function abrirFichaVehiculo(id) {
  const body = document.getElementById('content-body');
  if (id === null) {
    vehFichaActual = null;
    document.getElementById('content-title').textContent = 'Vehículos · Nuevo vehículo';
    body.innerHTML = vehVolver() + `<div class="veh-seccion"><h3>Datos del vehículo</h3>${vehFormDatos({ tipo: 'furgoneta', propiedad: 'propio', activo: true })}</div>`;
    return;
  }
  body.innerHTML = '<p class="loading-text">Cargando ficha...</p>';
  try {
    vehFichaActual = await vehApi('/api/vehiculos/' + id);
    vehEditandoMant = null; vehEditandoDoc = null; vehConfirmando = null;
    pintarFicha();
  } catch (err) {
    body.innerHTML = vehVolver() + '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

const vehVolver = () => '<div style="margin-bottom:12px;"><button class="veh-btn" onclick="cargarVehiculos()">← Flota</button></div>';

function pintarFicha() {
  const f = vehFichaActual, v = f.vehiculo;
  document.getElementById('content-title').textContent = 'Vehículos · ' + (v.matricula || 'Sin matrícula') + ' · ' + vehNombre(v);
  document.getElementById('content-body').innerHTML = vehVolver() + `
    <div class="veh-seccion"><h3><span>Datos ${v.activo === false ? '<span style="color:var(--red); font-weight:500;">· Dado de baja el ' + vehFecha(v.fecha_baja) + '</span>' : ''}</span>
      <span style="font-size:12.5px; font-weight:500;">Km actuales: ${f.km_actuales !== null ? vehNum(f.km_actuales) : '—'}</span></h3>${vehFormDatos(v)}</div>
    ${(f.por_confirmar || []).length ? `<div class="veh-seccion" id="veh-sec-confirmar" style="border-color:#E2B86B; background:#FFFAF0;">${vehSeccionConfirmar()}</div>` : ''}
    <div class="veh-seccion" id="veh-sec-venc">${vehSeccionVencimientos()}</div>
    <div class="veh-seccion" id="veh-sec-gastos"><h3><span>Gastos</span></h3><p style="font-size:12.5px; color:var(--text-muted); margin:0;">Cargando...</p></div>
    <div class="veh-seccion" id="veh-sec-mant">${vehSeccionMantenimientos()}</div>
    <div class="veh-seccion" id="veh-sec-rep"><h3><span>Repuestos en el garaje</span></h3><p style="font-size:12.5px; color:var(--text-muted); margin:0;">Cargando...</p></div>
    ${ROLES_INCIDENCIAS.includes(usuarioActual.rol) ? '<div class="veh-seccion" id="veh-sec-inc"><h3><span>Incidencias</span></h3><p style="font-size:12.5px; color:var(--text-muted); margin:0;">Cargando...</p></div>' : ''}
    <div class="veh-seccion" id="veh-sec-docs">${vehSeccionDocumentos()}</div>`;
  if (ROLES_INCIDENCIAS.includes(usuarioActual.rol)) cargarIncidenciasVehiculo(v.id);
  cargarGastosVehiculo(v.id);
  cargarRepuestosFicha(v.id);
}

// ── Facturas de taller por confirmar (19 nov 2026) ──
// Al entrar una factura de ITV, revisión, reparación o neumáticos con la
// matrícula de este vehículo, sale aquí hasta que alguien confirma cómo fue:
// «Completar» la tarea (renueva la próxima fecha) o «Registrar visita» si no
// había tarea. La visita queda enlazada a la factura (no cuenta dos veces).
const VEH_TIPO_CONFIRMAR = { itv: 'ITV', revision: 'Revisión', reparacion: 'Reparación', neumaticos: 'Neumáticos' };
let vehConfirmando = null; // aviso que se está confirmando (se manda con la visita)
// Tarea abierta a la que corresponde la factura: misma clase (ITV/revisión) o, para
// taller y neumáticos, una tarea con cita pedida. Primero las que tienen cita.
function vehTareaDeFactura(c) {
  const v = vehFichaActual.vencimientos;
  const candidatas = c.tipo === 'itv' || c.tipo === 'revision'
    ? v.filter(x => x.tipo === c.tipo)
    : v.filter(x => x.cita_pedida && (x.tipo === 'otro' || x.tipo === 'revision'));
  return candidatas.sort((a, b) => (b.cita_pedida ? 1 : 0) - (a.cita_pedida ? 1 : 0))[0] || null;
}
function vehSeccionConfirmar() {
  const lista = vehFichaActual.por_confirmar || [];
  const tarjetas = lista.map(c => {
    const tarea = vehTareaDeFactura(c);
    return `<div style="border:1px solid #EBD3A6; border-radius:8px; padding:10px 12px; margin-top:8px; background:#fff; display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
      <div style="flex:1; min-width:220px;">
        <div style="font-weight:600;">${VEH_TIPO_CONFIRMAR[c.tipo] || c.tipo} · ${vehEsc(c.proveedor || '')} <span style="font-weight:400; color:var(--text-muted);">· ${vehFecha(c.fecha)} · ${vehEuros(c.base)} sin IVA</span></div>
        ${c.concepto ? `<div style="font-size:12.5px; color:var(--text-muted);">${vehEsc(c.concepto)}</div>` : ''}
        <div style="font-size:12px; margin-top:4px;">${tarea ? `Corresponde a la tarea <b>${VEH_VENC[tarea.tipo] || tarea.tipo}${tarea.descripcion ? ' · ' + vehEsc(tarea.descripcion) : ''}</b>${tarea.cita_pedida && tarea.cita_fecha ? ' (cita ' + vehFecha(tarea.cita_fecha) + ')' : ''}` : (c.tipo === 'itv' || c.tipo === 'revision') ? '<span style="color:var(--orange);">Este vehículo no tiene tarea de ' + VEH_TIPO_CONFIRMAR[c.tipo] + ': al confirmarla se te pedirá la próxima fecha.</span>' : 'Sin tarea abierta: se apunta como visita.'}</div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="veh-btn mini" onclick="verArchivoFactura('${vehEsc(c.file_id)}')">📄 Factura</button>
        ${tarea ? `<button class="veh-btn mini prim" onclick="completarVencimiento(${tarea.id}, ${c.id})">✓ Completar tarea</button>` : ''}
        <button class="veh-btn mini ${tarea ? '' : 'prim'}" onclick="registrarVisitaDeFactura(${c.id})">${tarea ? 'Otra tarea / visita suelta' : '✓ Registrar visita'}</button>
        <button class="veh-btn mini peligro" onclick="descartarFacturaConfirmar(${c.id})">Descartar</button>
      </div>
    </div>`;
  }).join('');
  return `<h3><span>🧾 Facturas por confirmar · ${lista.length}</span></h3>
    <p style="font-size:12.5px; color:var(--text-muted); margin:0;">Han entrado facturas de taller de este vehículo. Confirma cómo fue (todo bien o hay que volver) para que quede apuntado y se calcule la próxima.</p>
    ${tarjetas}`;
}
// Rellena el formulario de visita con los datos de la factura
function vehRellenarDesdeFactura(prefijo, c) {
  const pon = (campo, valor) => { const el = document.getElementById(prefijo + campo); if (el && valor != null && valor !== '') el.value = valor; };
  pon('fecha', c.fecha); pon('tipo', c.tipo); pon('taller', c.proveedor); pon('importe', c.base); pon('descripcion', c.concepto);
}
const vehAvisoFactura = c => `<div style="font-size:12.5px; margin:0 0 6px; padding:6px 10px; border-radius:6px; background:#FFF4DE;">🧾 Desde la factura de ${vehEsc(c.proveedor || '')} (${vehFecha(c.fecha)}, ${vehEuros(c.base)}): la visita quedará enlazada a ella.</div>`;
function registrarVisitaDeFactura(cid) {
  const c = (vehFichaActual.por_confirmar || []).find(x => x.id === cid);
  if (!c) return;
  vehConfirmando = c;
  const cont = document.getElementById('veh-mant-nuevo');
  cont.innerHTML = vehAvisoFactura(c) + vehFormMantenimiento({});
  vehRellenarDesdeFactura('vm-nuevo-', c);
  cont.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
async function descartarFacturaConfirmar(cid) {
  const nota = prompt('¿Por qué se descarta? (p. ej. «no es de este vehículo», «ya estaba apuntada»)');
  if (!nota || !nota.trim()) return;
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/confirmar/' + cid + '/descartar', { method: 'POST', body: { nota: nota.trim() } });
    await abrirFichaVehiculo(vid);
    actualizarContadorVehiculos();
  } catch (err) { alert(err.message); }
}

// ── Gastos del vehículo (19 nov 2026) ──
// Facturas de proveedores con su matrícula (Financiero → Facturas Proveedores;
// el tipo de gasto lo pone la IA al subirlas) + mantenimientos con importe que no
// están enlazados a una factura. Importes sin IVA. Coste por km con los km del
// localizador; consumo con los litros de las facturas de combustible.
const VEH_TIPOS_GASTO = {
  combustible: ['Combustible', '#C9822B'], adblue: ['AdBlue', '#5B8DEF'], neumaticos: ['Neumáticos', '#4A4540'], reparacion: ['Reparación', '#C0392B'],
  revision: ['Revisión', '#2E9D5B'], itv: ['ITV', '#8E6CC9'], seguro: ['Seguro', '#3C8C93'], lavado: ['Lavado', '#7FB4D9'],
  peajes: ['Peajes y parking', '#B8956A'], renting: ['Renting', '#9C7A54'], otro: ['Otro', '#A9A196']
};
// Mantenimiento apuntado a mano → tipo de gasto equivalente
const VEH_MANT_A_GASTO = { revision: 'revision', itv: 'itv', reparacion: 'reparacion', neumaticos: 'neumaticos', averia: 'reparacion', limpieza: 'lavado', otro: 'otro' };
let vehGastos = null, vehGastosAnio = null;
async function cargarGastosVehiculo(id) {
  const sec = document.getElementById('veh-sec-gastos');
  try {
    vehGastos = await vehApi('/api/vehiculos/' + id + '/gastos');
    if (!vehGastosAnio) vehGastosAnio = new Date().getFullYear();
    pintarGastosVehiculo();
  } catch (err) {
    if (sec) sec.innerHTML = '<h3><span>Gastos</span></h3><p class="veh-error">' + vehEsc(err.message) + '</p>';
  }
}
const vehTipoGasto = t => VEH_TIPOS_GASTO[t] || VEH_TIPOS_GASTO.otro;
function pintarGastosVehiculo() {
  const sec = document.getElementById('veh-sec-gastos');
  if (!sec || !vehGastos) return;
  const g = vehGastos, anio = vehGastosAnio, mesHoy = new Date().toISOString().slice(0, 7);
  const items = g.facturas.map(f => ({ ...f, origen: 'factura' }))
    .concat(g.manuales.map(m => ({ fecha: m.fecha, tipo: VEH_MANT_A_GASTO[m.tipo] || 'otro', proveedor: 'Mantenimiento (sin factura)', concepto: m.descripcion, base: m.base, origen: 'manual' })));
  const anios = [...new Set(items.map(x => Number(String(x.fecha || '').slice(0, 4))).filter(Boolean).concat([new Date().getFullYear()]))].sort((a, b) => b - a);
  const delAnio = items.filter(x => String(x.fecha || '').startsWith(String(anio)));
  const total = delAnio.reduce((s, x) => s + x.base, 0);
  const esteMes = items.filter(x => String(x.fecha || '').startsWith(mesHoy)).reduce((s, x) => s + x.base, 0);
  // Coste por km: solo meses con km del localizador (si no, el gasto de meses sin km lo inflaría)
  const mesesKm = new Set(Object.keys(g.km_mes).filter(m => m.startsWith(String(anio)) && g.km_mes[m] > 0));
  const km = [...mesesKm].reduce((s, m) => s + g.km_mes[m], 0);
  const gastoConKm = delAnio.filter(x => mesesKm.has(String(x.fecha).slice(0, 7))).reduce((s, x) => s + x.base, 0);
  // Consumo con los repostajes de la app (/movil → Repostaje): son todos los repostajes;
  // los litros de las facturas no sirven porque no todos los tickets los traen.
  const mesesLitros = Object.keys(g.litros_app_mes || {}).filter(m => mesesKm.has(m) && g.litros_app_mes[m] > 0);
  const litros = mesesLitros.reduce((s, m) => s + g.litros_app_mes[m], 0);
  const kmComb = mesesLitros.reduce((s, m) => s + g.km_mes[m], 0);
  const porTipo = {};
  delAnio.forEach(x => { porTipo[x.tipo || 'otro'] = (porTipo[x.tipo || 'otro'] || 0) + x.base; });
  const tipos = Object.entries(porTipo).sort((a, b) => b[1] - a[1]);
  const tarjeta = (t, v, sub) => `<div style="flex:1; min-width:130px; padding:10px 12px; border:1px solid var(--border); border-radius:8px;"><div style="font-size:11.5px; color:var(--text-muted);">${t}</div><div style="font-size:19px; font-weight:600;">${v}</div>${sub ? `<div style="font-size:11px; color:var(--text-muted);">${sub}</div>` : ''}</div>`;
  const barra = total ? `<div style="display:flex; height:12px; border-radius:6px; overflow:hidden; gap:2px; margin:12px 0 8px;">${tipos.map(([t, v]) => `<div title="${vehTipoGasto(t)[0]}: ${vehEuros(v)}" style="width:${v / total * 100}%; background:${vehTipoGasto(t)[1]};"></div>`).join('')}</div>
    <div style="display:flex; flex-wrap:wrap; gap:6px 16px; font-size:12px; color:var(--text-muted);">${tipos.map(([t, v]) => `<span><span class="veh-dot" style="background:${vehTipoGasto(t)[1]}"></span>${vehTipoGasto(t)[0]} <b style="color:var(--text-primary);">${vehEuros(v)}</b></span>`).join('')}</div>` : '';
  const filas = delAnio.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map(x => `<tr>
      <td>${vehFecha(x.fecha)}</td><td><span class="veh-dot" style="background:${vehTipoGasto(x.tipo)[1]}"></span>${x.tipo ? vehTipoGasto(x.tipo)[0] : 'Sin tipo'}</td>
      <td>${vehEsc(x.proveedor)}${x.numero ? ' <span style="color:var(--text-muted);">· ' + vehEsc(x.numero) + '</span>' : ''}</td><td>${vehEsc(x.concepto || '')}</td>
      <td style="text-align:right;">${x.litros ? vehNum(x.litros) + ' L' : ''}</td><td style="text-align:right;">${vehEuros(x.base)}</td>
      <td>${x.origen === 'factura' ? `<span style="cursor:pointer;" title="Ver la factura" onclick="verArchivoFactura('${vehEsc(x.fileId)}')">📄</span>` : ''}</td></tr>`).join('');
  sec.innerHTML = `<h3><span>Gastos · ${anio}: ${vehEuros(total)}</span>
      <select onchange="vehGastosAnio=Number(this.value); pintarGastosVehiculo();" style="font-size:12.5px; width:auto;">${anios.map(a => `<option ${a === anio ? 'selected' : ''}>${a}</option>`).join('')}</select></h3>
    <div style="display:flex; flex-wrap:wrap; gap:10px;">
      ${tarjeta('Este mes', vehEuros(esteMes))}
      ${tarjeta('Año ' + anio, vehEuros(total), delAnio.length + ' gastos')}
      ${tarjeta('Coste por km', km > 0 && gastoConKm > 0 ? vehEuros(gastoConKm / km) : '—', km > 0 ? vehNum(Math.round(km)) + ' km del localizador' : 'Sin km del localizador')}
      ${tarjeta('Consumo', litros > 0 && kmComb > 0 ? (litros / kmComb * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' L/100 km' : '—', litros > 0 ? vehNum(Math.round(litros)) + ' L repostados (app)' : 'Sin repostajes apuntados en la app')}
    </div>
    ${barra}
    ${filas ? `<div class="veh-tabla-wrap" style="margin-top:12px;"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Proveedor</th><th>Concepto</th><th style="text-align:right;">Litros</th><th style="text-align:right;">Base</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p style="font-size:12.5px; color:var(--text-muted); margin:10px 0 0;">Sin gastos este año. Salen aquí las facturas de proveedores que tengan la matrícula de este vehículo.</p>'}
    <p style="font-size:11.5px; color:var(--text-muted); margin:10px 0 0;">Importes sin IVA. La matrícula y el tipo de gasto se corrigen en Financiero → Facturas Proveedores. Los mantenimientos con importe que no están enlazados a una factura también cuentan.</p>`;
}

// ── Incidencias del vehículo (public/incidencias.html, API lib/incidencias.js) ──
// Salen las que este usuario puede ver: las suyas y las asignadas (Dirección, todas).
async function cargarIncidenciasVehiculo(id) {
  const sec = document.getElementById('veh-sec-inc');
  let lista = [], error = '';
  try { lista = (await vehApi('/api/incidencias?vehiculo_id=' + id)).incidencias; } catch (err) { error = err.message; }
  if (!sec || !vehFichaActual || vehFichaActual.vehiculo.id !== id) return;
  const ESTADO = { abierta: ['Abierta', '#854F0B', '#FAEEDA'], en_curso: ['En curso', '#185FA5', '#E6F1FB'], resuelta: ['Resuelta', '#0F6E56', '#E1F5EE'] };
  const abiertas = lista.filter(i => i.estado !== 'resuelta').length;
  const filas = lista.map(i => {
    const e = ESTADO[i.estado] || [i.estado, 'inherit', 'transparent'];
    return `<tr style="cursor:pointer;" onclick="cargarIncidencias({ id: ${i.id} })">
      <td>${vehFecha(String(i.creado_en || '').slice(0, 10))}</td>
      <td><span style="font-size:11px; font-weight:600; padding:2px 8px; border-radius:10px; color:${e[1]}; background:${e[2]};">${e[0]}</span>${i.prioridad === 'urgente' ? ' <span style="color:var(--red); font-size:11px; font-weight:600;">Urgente</span>' : ''}</td>
      <td>${vehEsc(i.texto.length > 90 ? i.texto.slice(0, 90) + '…' : i.texto)}</td>
      <td>${vehEsc(i.responsable_nombre || 'Sin asignar')}</td></tr>`;
  }).join('');
  sec.innerHTML = `<h3><span>Incidencias${abiertas ? ' · ' + abiertas + ' sin resolver' : ''}</span><button class="veh-btn" onclick="cargarIncidencias({ nueva: true, vehiculo: ${id}, origen: 'vehiculo' })">⚠ Nueva incidencia</button></h3>
    ${error ? '<p class="veh-error">' + vehEsc(error) + '</p>' : lista.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>Fecha</th><th>Estado</th><th>Qué pasó</th><th>Responsable</th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Sin incidencias de este vehículo.</p>'}`;
}

function vehFormDatos(v) {
  const campo = (id, etiqueta, valor, tipo) => `<div><label>${etiqueta}</label><input id="vf-${id}" type="${tipo || 'text'}" value="${vehEsc(valor == null ? '' : valor)}"></div>`;
  return `<div class="veh-form">
      ${campo('matricula', 'Matrícula', v.matricula)}
      ${campo('marca', 'Marca', v.marca)}
      ${campo('modelo', 'Modelo', v.modelo)}
      ${campo('bastidor', 'Nº de bastidor', v.bastidor)}
      ${campo('seguro_compania', 'Compañía del seguro', v.seguro_compania)}
      <div><label>Tipo</label><select id="vf-tipo">${vehOpts(VEH_TIPOS, v.tipo)}</select></div>
      <div><label>Propiedad</label><select id="vf-propiedad">${vehOpts(VEH_PROPIEDAD, v.propiedad)}</select></div>
      ${campo('nombre_rutas', 'Nombre en Rutas', v.nombre_rutas)}
      ${campo('nombre_localizador', 'Nombre en el localizador', v.nombre_localizador)}
      <div><label>Conductor habitual</label><input id="vf-conductor_habitual" type="text" placeholder="p. ej. Equipo comercial" title="Para vehículos que no van por Rutas: los días sin nadie apuntado en Rutas se asignan a este nombre (no cuenta para el ranking)" value="${vehEsc(v.conductor_habitual || '')}"></div>
      ${campo('fecha_alta', 'Fecha de alta', v.fecha_alta, 'date')}
      ${campo('km_base', 'Lectura cuentakilómetros (km)', v.km_base, 'number')}
      ${campo('km_base_fecha', 'Fecha de la lectura', v.km_base_fecha, 'date')}
      <div><label>Repostaje</label><label style="display:flex; align-items:center; gap:6px; font-size:13px; color:inherit; padding-top:5px;"><input id="vf-repostaje" type="checkbox" style="width:auto;" ${v.repostaje === false ? '' : 'checked'}> Sale en el botón Repostaje de la app</label></div>
    </div>
    <div class="veh-form" style="grid-template-columns:1fr; margin-top:10px;"><div><label>Notas</label><textarea id="vf-notas" rows="2">${vehEsc(v.notas || '')}</textarea></div></div>
    <div class="veh-error" id="vf-error"></div>
    <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
      <button class="veh-btn prim" onclick="guardarDatosVehiculo()">Guardar</button>
      ${v.id ? (v.activo === false ? '<button class="veh-btn" onclick="cambiarAltaVehiculo(true)">Reactivar</button>'
        : '<button class="veh-btn peligro" onclick="cambiarAltaVehiculo(false)">Dar de baja</button>') : ''}
    </div>`;
}

async function guardarDatosVehiculo() {
  const val = id => document.getElementById('vf-' + id).value.trim();
  const datos = {};
  ['matricula', 'marca', 'modelo', 'bastidor', 'seguro_compania', 'tipo', 'propiedad', 'nombre_rutas', 'nombre_localizador', 'conductor_habitual', 'fecha_alta', 'km_base', 'km_base_fecha', 'notas'].forEach(c => { datos[c] = val(c); });
  datos.repostaje = document.getElementById('vf-repostaje').checked;
  vehError('vf-error', '');
  try {
    const id = vehFichaActual && vehFichaActual.vehiculo.id;
    const r = await vehApi('/api/vehiculos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: datos });
    await abrirFichaVehiculo(r.vehiculo.id);
    actualizarContadorVehiculos();
  } catch (err) { vehError('vf-error', err.message); }
}

async function cambiarAltaVehiculo(activo) {
  if (!activo && !confirm('¿Dar de baja este vehículo? Se conserva todo su histórico y deja de avisar.')) return;
  try {
    await vehApi('/api/vehiculos/' + vehFichaActual.vehiculo.id, { method: 'PUT', body: { activo } });
    await abrirFichaVehiculo(vehFichaActual.vehiculo.id);
    actualizarContadorVehiculos();
  } catch (err) { vehError('vf-error', err.message); }
}

// ── Vencimientos (dentro de la ficha) ──
function vehSeccionVencimientos(editandoId) {
  const lista = vehFichaActual.vencimientos;
  const filas = lista.map(x => editandoId === x.id ? `<tr><td colspan="7">${vehFormVencimiento(x)}</td></tr>` : `
    <tr class="${x.estado === 'ok' ? '' : x.estado}">
      <td>${VEH_VENC[x.tipo] || x.tipo}</td><td>${vehEsc(x.descripcion || '')}</td>
      <td>${vehFecha(x.fecha_limite)}</td><td>${x.km_limite !== null ? vehNum(x.km_limite) : '—'}</td>
      <td>${vehTextoPlazo(x)}${vehCitaHtml(x)}</td>
      <td><span class="veh-dot" style="background:${VEH_COLOR[x.estado]}"></span>${VEH_ESTADO_TXT[x.estado]}</td>
      <td style="white-space:nowrap;"><button class="veh-btn mini prim" onclick="completarVencimiento(${x.id})" title="Apuntar que la ITV, la revisión o la visita al taller está hecha">✓ Completar</button>
        <button class="veh-btn mini" onclick="editarVencimiento(${x.id})">Editar</button>
        <button class="veh-btn mini peligro" onclick="borrarVencimiento(${x.id})">Borrar</button></td>
    </tr>`).join('');
  return `<h3><span>Vencimientos</span><button class="veh-btn" onclick="nuevoVencimiento()">+ Añadir vencimiento</button></h3>
    <div id="veh-venc-nuevo"></div>
    ${lista.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>Tipo</th><th>Descripción</th><th>Fecha límite</th><th>Km límite</th><th>Faltan</th><th>Estado</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Sin vencimientos. Añade la ITV, el seguro, el IVTM y las revisiones para que avisen.</p>'}`;
}

function vehFormVencimiento(x) {
  const id = x.id || 'nuevo';
  const c = (campo, etiqueta, tipo, valor) => `<div><label>${etiqueta}</label><input id="vv-${id}-${campo}" type="${tipo}" value="${vehEsc(valor == null ? '' : valor)}"></div>`;
  return `<div class="veh-form" style="margin:6px 0;">
      <div><label>Tipo</label><select id="vv-${id}-tipo">${vehOpts(VEH_VENC, x.tipo || 'itv')}</select></div>
      ${c('descripcion', 'Descripción', 'text', x.descripcion)}
      ${c('fecha_limite', 'Fecha límite', 'date', x.fecha_limite)}
      ${c('km_limite', 'Km límite', 'number', x.km_limite)}
      ${c('aviso_dias', 'Avisar con (días)', 'number', x.aviso_dias ?? 30)}
      ${c('aviso_km', 'Avisar con (km)', 'number', x.aviso_km ?? 1000)}
      ${c('periodicidad_meses', 'Se renueva cada (meses)', 'number', x.periodicidad_meses)}
      ${c('periodicidad_km', 'Se renueva cada (km)', 'number', x.periodicidad_km)}
    </div>
    <div class="veh-form" style="margin:6px 0; align-items:end;">
      <div><label style="display:flex; align-items:center; gap:6px; font-size:12.5px; color:var(--text-primary); cursor:pointer;">
        <input id="vv-${id}-cita_pedida" type="checkbox" style="width:auto;" ${x.cita_pedida ? 'checked' : ''}
          onchange="document.getElementById('vv-${id}-cita-campos').style.display = this.checked ? 'contents' : 'none'"> Cita pedida (taller / ITV)</label></div>
      <div id="vv-${id}-cita-campos" style="display:${x.cita_pedida ? 'contents' : 'none'};">
        ${c('cita_fecha', 'Fecha de la cita', 'date', x.cita_fecha)}
        ${c('cita_lugar', 'Lugar', 'text', x.cita_lugar)}
      </div>
    </div>
    <div class="veh-error" id="vv-${id}-error"></div>
    <div style="display:flex; gap:8px; margin:6px 0 10px;"><button class="veh-btn prim" onclick="guardarVencimiento(${x.id || 'null'})">Guardar</button>
      <button class="veh-btn" onclick="cancelarVencimiento()">Cancelar</button></div>`;
}

function nuevoVencimiento() { document.getElementById('veh-venc-nuevo').innerHTML = vehFormVencimiento({}); }
function editarVencimiento(id) { document.getElementById('veh-sec-venc').innerHTML = vehSeccionVencimientos(id); }
function cancelarVencimiento() { document.getElementById('veh-sec-venc').innerHTML = vehSeccionVencimientos(); }

async function guardarVencimiento(id) {
  const k = id || 'nuevo';
  const val = c => document.getElementById('vv-' + k + '-' + c).value.trim();
  const datos = {};
  ['tipo', 'descripcion', 'fecha_limite', 'km_limite', 'aviso_dias', 'aviso_km', 'periodicidad_meses', 'periodicidad_km', 'cita_fecha', 'cita_lugar'].forEach(c => { datos[c] = val(c); });
  datos.cita_pedida = document.getElementById('vv-' + k + '-cita_pedida').checked;
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/vencimientos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: datos });
    await abrirFichaVehiculo(vid);
    actualizarContadorVehiculos();
  } catch (err) { vehError('vv-' + k + '-error', err.message); }
}

// ── Completar una tarea (ITV, revisión, taller…) con su resultado ──
const VEH_MANT_DE_VENC = { itv: 'itv', revision: 'revision', tacografo: 'revision' };
function completarVencimiento(id, cid) {
  const x = vehFichaActual.vencimientos.find(v => v.id === id);
  if (!x) return;
  // Desde un aviso de factura: se rellena con sus datos y la visita queda enlazada
  const fact = cid ? (vehFichaActual.por_confirmar || []).find(c => c.id === cid) : null;
  vehConfirmando = fact || null;
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const repite = x.periodicidad_meses || x.periodicidad_km;
  const c = (campo, etiqueta, tipo, valor, extra) => `<div><label>${etiqueta}</label><input id="vc-${campo}" type="${tipo}" value="${vehEsc(valor == null ? '' : valor)}" ${extra || ''}></div>`;
  const cont = document.getElementById('veh-venc-nuevo');
  cont.innerHTML = `<div style="border:1px solid var(--border); border-radius:8px; padding:12px; margin:8px 0; background:#fafaf7;">
    <div style="font-weight:600; margin-bottom:8px;">✓ Completar: ${VEH_VENC[x.tipo] || x.tipo}${x.descripcion ? ' · ' + vehEsc(x.descripcion) : ''}</div>
    ${fact ? vehAvisoFactura(fact) : ''}
    <div class="veh-form" style="margin:6px 0;">
      ${c('fecha', 'Fecha en que se hizo', 'date', hoy)}
      <div><label>Tipo</label><select id="vc-tipo">${vehOpts(VEH_MANT, VEH_MANT_DE_VENC[x.tipo] || 'mantenimiento')}</select></div>
      ${c('taller', 'Taller / lugar', 'text', x.cita_lugar)}
      ${c('km', 'Km del vehículo', 'number', '')}
      ${c('importe', 'Importe sin IVA (€)', 'number', '', 'step="0.01"')}
      ${c('descripcion', 'Qué se ha hecho', 'text', '', 'placeholder="ITV pasada, cambio de aceite…"')}
    </div>
    <div style="display:flex; flex-direction:column; gap:6px; margin:10px 0; font-size:13px;">
      <label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="radio" name="vc-resultado" value="ok" checked style="width:auto; margin-top:2px;" onchange="vehResultadoCompletar()">
        <span><b>Completado, todo bien.</b> ${repite ? 'El vencimiento se renueva solo con su periodicidad.' : 'La tarea se cierra.'}</span></label>
      <label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="radio" name="vc-resultado" value="repetir" style="width:auto; margin-top:2px;" onchange="vehResultadoCompletar()">
        <span><b>Esta visita está hecha, pero hay que volver</b> (ITV desfavorable, otra visita al taller…). La visita queda apuntada y la tarea sigue abierta con la nueva cita.</span></label>
    </div>
    <div id="vc-repetir" class="veh-form" style="display:none; margin:6px 0;">
      ${c('motivo', 'Por qué hay que volver', 'text', '', 'placeholder="ITV desfavorable: luces; falta una pieza…"')}
      ${c('nueva_cita_fecha', 'Nueva cita (si ya está pedida)', 'date', '')}
      ${c('nueva_cita_lugar', 'Lugar de la nueva cita', 'text', x.cita_lugar)}
    </div>
    ${vehRepuestosUsadosHtml('vc')}
    <div class="veh-error" id="vc-error"></div>
    <div style="display:flex; gap:8px; margin-top:8px;"><button class="veh-btn prim" onclick="guardarCompletar(${x.id})">Guardar</button>
      <button class="veh-btn" onclick="vehConfirmando=null; document.getElementById('veh-venc-nuevo').innerHTML=''">Cancelar</button></div>
  </div>`;
  if (fact) vehRellenarDesdeFactura('vc-', fact);
  cont.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function vehResultadoCompletar() {
  const r = document.querySelector('input[name="vc-resultado"]:checked').value;
  document.getElementById('vc-repetir').style.display = r === 'repetir' ? 'grid' : 'none';
}
async function guardarCompletar(id) {
  const val = c => document.getElementById('vc-' + c).value.trim();
  const datos = { resultado: document.querySelector('input[name="vc-resultado"]:checked').value };
  ['fecha', 'tipo', 'taller', 'km', 'importe', 'descripcion', 'motivo', 'nueva_cita_fecha', 'nueva_cita_lugar'].forEach(c => { datos[c] = val(c); });
  if (vehConfirmando) datos.confirmacion_id = vehConfirmando.id;
  const vid = vehFichaActual.vehiculo.id;
  try {
    datos.repuestos = vehLeerRepuestos('vc');
    await vehApi('/api/vehiculos/' + vid + '/vencimientos/' + id + '/completar', { method: 'POST', body: datos });
    await abrirFichaVehiculo(vid);
    actualizarContadorVehiculos();
  } catch (err) { vehError('vc-error', err.message); }
}

async function borrarVencimiento(id) {
  if (!confirm('¿Borrar este vencimiento?')) return;
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/vencimientos/' + id, { method: 'DELETE' });
    await abrirFichaVehiculo(vid);
    actualizarContadorVehiculos();
  } catch (err) { alert(err.message); }
}

// ── Mantenimientos ──
function vehSeccionMantenimientos() {
  const o = vehOrdenMant;
  // Fechas ISO: se ordenan como texto (ordenarLista espera DD/MM/YYYY).
  const lista = [...vehFichaActual.mantenimientos].sort((a, b) => {
    let va = a[o.campo], vb = b[o.campo];
    if (o.campo === 'km' || o.campo === 'importe') { va = Number(va) || 0; vb = Number(vb) || 0; } else { va = String(va || '').toLowerCase(); vb = String(vb || '').toLowerCase(); }
    return (va < vb ? -1 : va > vb ? 1 : 0) * (o.asc ? 1 : -1);
  });
  const anio = new Date().getFullYear().toString();
  const totalAnio = vehFichaActual.mantenimientos.filter(m => String(m.fecha).startsWith(anio)).reduce((s, m) => s + (Number(m.importe) || 0), 0);
  const th = (campo, txt) => `<th class="ord" onclick="ordenarMantenimientos('${campo}')">${txt}${o.campo === campo ? (o.asc ? ' ▲' : ' ▼') : ''}</th>`;
  const vencPorId = {};
  vehFichaActual.vencimientos.forEach(x => { vencPorId[x.id] = x; });
  const filas = lista.map(m => vehEditandoMant === m.id ? `<tr><td colspan="8">${vehFormMantenimiento(m)}</td></tr>` : `<tr>
      <td>${vehFecha(m.fecha)}</td><td>${VEH_MANT[m.tipo] || m.tipo}</td><td>${vehEsc(m.descripcion || '')}${vehRepuestosDe(m.id) ? '<div class="veh-sub">Repuestos: ' + vehEsc(vehRepuestosDe(m.id)) + '</div>' : ''}</td><td>${vehEsc(m.taller || '')}</td>
      <td>${m.km !== null ? vehNum(m.km) : '—'}</td><td style="text-align:right;">${vehEuros(m.importe)}</td>
      <td>${m.resultado === 'ok' ? '<span style="color:var(--green);">✓ Completado, todo bien</span>'
        : m.resultado === 'repetir' ? '<span style="color:#b45309;">⚠ Hay que volver' + (m.resultado_nota ? ': ' + vehEsc(m.resultado_nota) : '') + '</span>'
        : m.vencimiento_id && vencPorId[m.vencimiento_id] ? 'Renovó ' + (VEH_VENC[vencPorId[m.vencimiento_id].tipo] || '') : ''}</td>
      <td style="white-space:nowrap;"><button class="veh-btn mini" onclick="editarMantenimiento(${m.id})">Editar</button>
        <button class="veh-btn mini peligro" onclick="borrarMantenimiento(${m.id})">Borrar</button></td></tr>`).join('');
  return `<h3><span>Mantenimientos · ${anio}: ${vehEuros(totalAnio)}</span><span style="display:flex; gap:6px; flex-wrap:wrap;">${window.ORUMSubirFactura ? '<button class="veh-btn" onclick="vehAbrirSubirFactura()">🧾 Subir factura</button>' : ''}<button class="veh-btn" onclick="nuevoMantenimiento()">+ Registrar mantenimiento</button></span></h3>
    <div id="veh-fact-subir"></div>
    <div id="veh-mant-nuevo"></div>
    ${lista.length ? `<div class="veh-tabla-wrap"><table><thead><tr>${th('fecha', 'Fecha')}${th('tipo', 'Tipo')}${th('descripcion', 'Descripción')}${th('taller', 'Taller')}${th('km', 'Km')}${th('importe', 'Importe (sin IVA)')}<th></th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Sin mantenimientos registrados.</p>'}`;
}

// Subir factura desde la ficha (dic 2026): mismo camino que Facturas Proveedores
// (public/subir-factura.js). Se guarda con la matrícula de este vehículo, así cuenta en
// Gastos y, si es de taller (ITV, revisión, reparación, neumáticos), sale el aviso
// «factura por confirmar» para apuntar la visita enlazada a ella (sin contar dos veces).
function vehAbrirSubirFactura() {
  const caja = document.getElementById('veh-fact-subir');
  if (caja.innerHTML) { caja.innerHTML = ''; return; }
  const v = vehFichaActual.vehiculo;
  if (!v.matricula) { caja.innerHTML = '<div class="veh-error" style="display:block;">Este vehículo no tiene matrícula: ponla en la ficha para poder asociarle facturas.</div>'; return; }
  caja.innerHTML = `<div style="margin:6px 0 10px; padding:10px 12px; border-radius:10px; background:var(--s-cabeza, #f6f5f1);">
      <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
        <label class="veh-btn prim" style="cursor:pointer;">📷 Elegir factura (foto o PDF)<input id="veh-fact-archivo" type="file" multiple accept="image/*,application/pdf" style="display:none;" onchange="vehSubirFacturas()"></label>
        <label style="font-size:12.5px;">Forma de pago <select id="veh-fact-fp"><option value="">Pendiente de pago</option>${ORUMSubirFactura.FORMAS_PAGO.map(f => '<option>' + f + '</option>').join('')}</select></label>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-top:6px;">Se lee con la IA y se contabiliza igual que en Facturas Proveedores, con la matrícula ${vehEsc(v.matricula)}. No hace falta subirla otra vez allí.</div>
      <div id="veh-fact-estado" style="margin-top:6px; font-size:12.5px;"></div></div>`;
}
async function vehSubirFacturas() {
  const inp = document.getElementById('veh-fact-archivo'), files = [...(inp.files || [])];
  if (!files.length) return;
  const v = vehFichaActual.vehiculo, fp = document.getElementById('veh-fact-fp').value, est = document.getElementById('veh-fact-estado');
  inp.value = '';
  let alguna = false;
  for (const f of files) {
    const fila = document.createElement('div');
    fila.style.cssText = 'padding:5px 8px; border-radius:6px; margin-top:4px; background:#fff;';
    fila.innerHTML = '<b>' + vehEsc(f.name) + '</b> · Subiendo y leyendo con la IA…';
    est.appendChild(fila);
    try {
      const d = await ORUMSubirFactura.subir(f);
      if (d.duplicada) { fila.innerHTML = '⚠ Ya estaba subida (' + vehEsc(d.proveedor) + ' nº ' + vehEsc(d.numero || '') + '): no se ha guardado otra vez. Si le falta la matrícula, pónsela en Facturas Proveedores.'; fila.style.background = '#FDF3DC'; continue; }
      if (!d.adjuntado) await ORUMSubirFactura.completar(d.fileId, fp, v.matricula);
      const l = d.lectura || {};
      fila.innerHTML = '✔ <b>' + vehEsc(d.proveedor) + '</b> · nº ' + vehEsc(l.numero || '—') + (l.total ? ' · ' + vehEuros(l.total) : '') + ' · ' + vehEsc(fp || 'pendiente de pago') + (l.confianza === 'baja' ? ' · ⚠ lectura dudosa, revísala en Facturas Proveedores' : '');
      fila.style.background = '#E1F5EE';
      alguna = true;
    } catch (e) { fila.innerHTML = '✖ ' + vehEsc(f.name) + ': ' + vehEsc(e.message); fila.style.background = '#FCEBEB'; }
  }
  if (alguna) {
    const html = est.innerHTML;
    await abrirFichaVehiculo(v.id); // salen el aviso «por confirmar» y los Gastos con la factura
    actualizarContadorVehiculos();
    vehAbrirSubirFactura();
    const e2 = document.getElementById('veh-fact-estado'); if (e2) e2.innerHTML = html;
  }
}

function ordenarMantenimientos(campo) {
  vehOrdenMant = { campo, asc: vehOrdenMant.campo === campo ? !vehOrdenMant.asc : campo !== 'fecha' };
  document.getElementById('veh-sec-mant').innerHTML = vehSeccionMantenimientos();
}

// Mismo formulario para registrar (m vacío) y editar (m = mantenimiento).
function vehFormMantenimiento(m) {
  const k = m.id || 'nuevo';
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const vencs = vehFichaActual.vencimientos.map(x => `<option value="${x.id}" ${String(x.id) === String(m.vencimiento_id || '') ? 'selected' : ''}>${VEH_VENC[x.tipo] || x.tipo}${x.descripcion ? ' · ' + vehEsc(x.descripcion) : ''}</option>`).join('');
  const c = (campo, etiqueta, tipo, valor, extra) => `<div><label>${etiqueta}</label><input id="vm-${k}-${campo}" type="${tipo}" value="${vehEsc(valor == null ? '' : valor)}" ${extra || ''}></div>`;
  return `<div class="veh-form" style="margin:6px 0;">
      ${c('fecha', 'Fecha', 'date', m.fecha || hoy)}
      <div><label>Tipo</label><select id="vm-${k}-tipo">${vehOpts(VEH_MANT, m.tipo || 'mantenimiento')}</select></div>
      ${c('descripcion', 'Descripción', 'text', m.descripcion, 'placeholder="Cambio de aceite y filtros..."')}
      ${c('taller', 'Taller', 'text', m.taller)}
      ${c('km', 'Km del vehículo', 'number', m.km)}
      ${c('importe', 'Importe sin IVA (€)', 'number', m.importe, 'step="0.01"')}
      <div><label>Renueva el vencimiento</label><select id="vm-${k}-vencimiento_id"><option value="">— Ninguno —</option>${vencs}</select></div>
    </div>
    ${m.id ? vehRepuestosEditarHtml('vm-' + k, m.id) : vehRepuestosUsadosHtml('vm-nuevo')}
    <div class="veh-error" id="vm-${k}-error"></div>
    <div style="display:flex; gap:8px; margin:6px 0 10px;"><button class="veh-btn prim" onclick="guardarMantenimiento(${m.id || 'null'})">Guardar</button>
      <button class="veh-btn" onclick="cancelarMantenimiento()">Cancelar</button></div>`;
}

function nuevoMantenimiento() { vehConfirmando = null; document.getElementById('veh-mant-nuevo').innerHTML = vehFormMantenimiento({}); }
function editarMantenimiento(id) { vehEditandoMant = id; document.getElementById('veh-sec-mant').innerHTML = vehSeccionMantenimientos(); }
function cancelarMantenimiento() { vehEditandoMant = null; document.getElementById('veh-sec-mant').innerHTML = vehSeccionMantenimientos(); }

async function guardarMantenimiento(id) {
  const k = id || 'nuevo';
  const datos = {};
  ['fecha', 'tipo', 'descripcion', 'taller', 'km', 'importe', 'vencimiento_id'].forEach(c => { datos[c] = document.getElementById('vm-' + k + '-' + c).value.trim(); });
  const desdeFactura = !id && vehConfirmando ? vehConfirmando : null;
  if (desdeFactura) datos.confirmacion_id = desdeFactura.id;
  const vid = vehFichaActual.vehiculo.id;
  try {
    if (!id) datos.repuestos = vehLeerRepuestos('vm-nuevo');
    else Object.assign(datos, vehLeerRepuestosEditar('vm-' + k));
    await vehApi('/api/vehiculos/' + vid + '/mantenimientos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: datos });
    vehEditandoMant = null;
    await abrirFichaVehiculo(vid);
    actualizarContadorVehiculos();
    // ITV o revisión confirmada sin tarea que renovar: se pide la próxima
    if (desdeFactura && (datos.tipo === 'itv' || datos.tipo === 'revision') && !datos.vencimiento_id) {
      nuevoVencimiento();
      const t = document.getElementById('vv-nuevo-tipo'); if (t) t.value = datos.tipo;
      const d = document.getElementById('vv-nuevo-descripcion'); if (d) d.value = 'Próxima ' + (datos.tipo === 'itv' ? 'ITV' : 'revisión');
      const caja = document.getElementById('veh-venc-nuevo');
      caja.insertAdjacentHTML('afterbegin', '<div style="font-size:12.5px; margin:6px 0; padding:6px 10px; border-radius:6px; background:#FFF4DE;">Visita apuntada. ¿Cuándo toca la próxima? Pon la fecha límite (en la ITV viene en el informe o la pegatina) y cada cuánto se repite.</div>');
      caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } catch (err) { vehError('vm-' + k + '-error', err.message); }
}

async function borrarMantenimiento(id) {
  const m = vehFichaActual.mantenimientos.find(x => x.id === id);
  const aviso = !m || !m.renovacion ? '' : m.resultado ? ' La tarea vuelve a quedar abierta con su cita de antes.' : ' El vencimiento que renovó vuelve a su límite anterior.';
  if (!confirm('¿Borrar este mantenimiento?' + aviso + (vehRepuestosDe(id) ? ' Los repuestos usados vuelven al inventario.' : ''))) return;
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/mantenimientos/' + id, { method: 'DELETE' });
    await abrirFichaVehiculo(vid);
  } catch (err) { alert(err.message); }
}

// ── Documentos ──
function vehSeccionDocumentos() {
  const docs = vehFichaActual.documentos;
  const filas = docs.map(d => vehEditandoDoc === d.id ? `<tr><td colspan="5">
      <div class="veh-form" style="margin:6px 0; align-items:end;">
        <div><label>Tipo</label><select id="vde-tipo">${vehOpts(VEH_DOC, d.tipo)}</select></div>
        <div><label>Caduca</label><input id="vde-fecha" type="date" value="${vehEsc(d.fecha_caducidad || '')}"></div>
        <div style="display:flex; gap:8px;"><button class="veh-btn prim" onclick="guardarDocumentoVehiculo(${d.id})">Guardar</button>
          <button class="veh-btn" onclick="editarDocumentoVehiculo(null)">Cancelar</button></div>
      </div></td></tr>` : `<tr><td>${VEH_DOC[d.tipo] || d.tipo}</td><td>${vehEsc(d.nombre_archivo)}</td><td>${vehFecha(d.fecha_caducidad)}</td>
      <td>${vehFecha(String(d.subido_en || '').slice(0, 10))} · ${vehEsc(d.subido_por || '')}</td>
      <td style="white-space:nowrap;"><button class="veh-btn mini" onclick="descargarDocumentoVehiculo(${d.id})">Descargar</button>
        <button class="veh-btn mini" onclick="editarDocumentoVehiculo(${d.id})">Editar</button>
        <button class="veh-btn mini peligro" onclick="borrarDocumentoVehiculo(${d.id})">Borrar</button></td></tr>`).join('');
  return `<h3><span>Documentos</span></h3>
    <div class="veh-form" style="margin-bottom:10px; align-items:end;">
      <div><label>Tipo</label><select id="vd-tipo">${vehOpts(VEH_DOC, 'permiso_circulacion')}</select></div>
      <div><label>Caduca (opcional)</label><input id="vd-fecha" type="date"></div>
      <div><label>Archivo (PDF, JPG o PNG, máx. 10 MB)</label><input id="vd-archivo" type="file" accept=".pdf,.jpg,.jpeg,.png"></div>
      <div><button class="veh-btn prim" onclick="subirDocumentoVehiculo()">Subir</button></div>
    </div>
    <div class="veh-error" id="vd-error"></div>
    ${docs.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>Tipo</th><th>Archivo</th><th>Caduca</th><th>Subido</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Sin documentos.</p>'}`;
}

async function subirDocumentoVehiculo() {
  const archivo = document.getElementById('vd-archivo').files[0];
  if (!archivo) return vehError('vd-error', 'Elige un archivo');
  if (archivo.size > 10 * 1024 * 1024) return vehError('vd-error', 'El archivo supera los 10 MB');
  const form = new FormData();
  form.append('tipo', document.getElementById('vd-tipo').value);
  form.append('fecha_caducidad', document.getElementById('vd-fecha').value);
  form.append('archivo', archivo);
  const vid = vehFichaActual.vehiculo.id;
  vehError('vd-error', 'Subiendo...');
  try {
    await vehApi('/api/vehiculos/' + vid + '/documentos', { method: 'POST', form });
    await abrirFichaVehiculo(vid);
  } catch (err) { vehError('vd-error', err.message); }
}

function editarDocumentoVehiculo(id) { vehEditandoDoc = id; document.getElementById('veh-sec-docs').innerHTML = vehSeccionDocumentos(); }

async function guardarDocumentoVehiculo(id) {
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/documentos/' + id, { method: 'PUT', body: { tipo: document.getElementById('vde-tipo').value, fecha_caducidad: document.getElementById('vde-fecha').value } });
    vehEditandoDoc = null;
    await abrirFichaVehiculo(vid);
  } catch (err) { vehError('vd-error', err.message); }
}

async function descargarDocumentoVehiculo(id) {
  try {
    const r = await vehApi('/api/vehiculos/' + vehFichaActual.vehiculo.id + '/documentos/' + id);
    window.open(r.url, '_blank');
  } catch (err) { vehError('vd-error', err.message); }
}

async function borrarDocumentoVehiculo(id) {
  if (!confirm('¿Borrar este documento?')) return;
  const vid = vehFichaActual.vehiculo.id;
  try {
    await vehApi('/api/vehiculos/' + vid + '/documentos/' + id, { method: 'DELETE' });
    await abrirFichaVehiculo(vid);
  } catch (err) { vehError('vd-error', err.message); }
}

// ── Vista global de vencimientos ──
async function cargarVencimientosVehiculos() {
  document.getElementById('content-title').textContent = 'Vehículos · Vencimientos';
  marcarMenuActivo('menu-item-veh-vencimientos');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando vencimientos...</p>';
  try {
    const json = await vehApi('/api/vehiculos/vencimientos');
    const filas = json.vencimientos.map(x => `<tr class="veh-filtrable ${x.estado === 'ok' ? '' : x.estado}" style="cursor:pointer;" onclick="abrirFichaVehiculo(${x.vehiculo.id})">
        <td><b>${vehEsc(x.vehiculo.matricula || 'Sin matrícula')}</b> <span style="color:var(--text-muted)">${vehEsc(vehNombre(x.vehiculo))}</span></td>
        <td>${VEH_VENC[x.tipo] || x.tipo}</td><td>${vehEsc(x.descripcion || '')}</td>
        <td>${vehFecha(x.fecha_limite)}</td><td>${x.km_limite !== null ? vehNum(x.km_limite) : '—'}</td>
        <td>${vehTextoPlazo(x)}${vehCitaHtml(x)}</td><td><span class="veh-dot" style="background:${VEH_COLOR[x.estado]}"></span>${VEH_ESTADO_TXT[x.estado]}</td></tr>`).join('');
    body.innerHTML = json.vencimientos.length
      ? `<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin:0 0 10px;">${vehBuscadorHtml('Buscar matrícula, vehículo, tipo...')}<span style="font-size:12.5px; color:var(--text-muted);">${json.contador} vencidos o próximos · pulsa una fila para abrir la ficha.</span></div>
         <div class="veh-tabla-wrap"><table><thead><tr><th>Vehículo</th><th>Tipo</th><th>Descripción</th><th>Fecha límite</th><th>Km límite</th><th>Faltan</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table></div>`
      : '<p class="loading-text">No hay vencimientos registrados. Añádelos desde la ficha de cada vehículo.</p>';
    body.insertAdjacentHTML('beforeend', `<div class="veh-seccion" style="margin-top:16px;">
      <h3><span>Avisos por email</span></h3>
      <p style="font-size:12.5px; color:var(--text-muted); margin:0 0 8px;">Los lunes a las 8:00 llega un resumen con todo lo pendiente (si hay algo); el resto de días, un email solo si algún vencimiento acaba de pasar a próximo (30 días o 1.000 km antes) o a vencido. Destinatarios: <span id="veh-avisos-dest">…</span></p>
      <div class="veh-form" style="align-items:end;">
        <div><label>Enviar prueba a</label><input id="veh-avisos-para" type="email" value="logistica@orumevents.com"></div>
        <div><button class="veh-btn" onclick="enviarPruebaAvisos()">Enviar prueba</button></div>
      </div>
      <div class="veh-error" id="veh-avisos-msg"></div>
    </div>`);
    vehFiltrar();
    vehApi('/api/vehiculos/avisos/destinatarios').then(r => { document.getElementById('veh-avisos-dest').textContent = r.destinatarios.join(', ') || 'ninguno'; }).catch(() => {});
    actualizarContadorVehiculos();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

async function enviarPruebaAvisos() {
  const msg = document.getElementById('veh-avisos-msg');
  msg.style.color = 'var(--text-muted)';
  msg.textContent = 'Enviando...';
  try {
    const r = await vehApi('/api/vehiculos/avisos/prueba', { method: 'POST', body: { para: document.getElementById('veh-avisos-para').value.trim() } });
    msg.style.color = 'var(--green)';
    msg.textContent = 'Prueba enviada a ' + r.enviado_a + ' con la situación actual (no cuenta como aviso real).';
  } catch (err) { msg.style.color = 'var(--red)'; msg.textContent = err.message; }
}

// ── Uso (fase 3): localizador GPS + conductores de Rutas ──
let vehUsoMes = null;
let vehUsoTab = 'vehiculos';
let vehUsoDatos = null;
let vehUsoAbierto = null; // vehiculo_id con el detalle diario desplegado

const vehHoras = seg => { const m = Math.round((Number(seg) || 0) / 60); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' h'; };
const vehUsoVeh = id => (vehUsoDatos.vehiculos || []).find(x => x.id === id) || { matricula: '#' + id };
const vehMatriculaDe = id => { const v = vehUsoVeh(id); return v.matricula || vehNombre(v); };
// "9063NCW  MAN TGE 3.140 (Furgo ORUM)" — matrícula en negrita y modelo en gris
const vehEtiquetaHtml = id => { const v = vehUsoVeh(id); return `<b>${vehEsc(v.matricula || 'Sin matrícula')}</b> <span style="color:var(--text-muted)">${vehEsc(vehNombre(v))}</span>`; };
const vehEtiquetaTexto = id => { const v = vehUsoVeh(id); return [v.matricula, vehNombre(v), v.nombre_rutas].filter(Boolean).join(' '); };
const vehConductorTxt = c => (c === null ? '<span style="color:var(--text-muted)">Sin determinar</span>' : vehEsc(c));

async function cargarUsoVehiculos(mes) {
  document.getElementById('content-title').textContent = 'Vehículos · Uso';
  marcarMenuActivo('menu-item-veh-uso');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando uso...</p>';
  try {
    const elegido = mes || vehUsoMes;
    vehUsoDatos = await vehApi('/api/vehiculos/uso' + (elegido ? '?mes=' + elegido : ''));
    // Sin mes elegido y sin datos este mes: salta al último mes importado.
    if (!elegido && !vehUsoDatos.porVehiculo.length && vehUsoDatos.ultimo_dia_importado) {
      vehUsoDatos = await vehApi('/api/vehiculos/uso?mes=' + vehUsoDatos.ultimo_dia_importado.slice(0, 7));
    }
    vehUsoMes = vehUsoDatos.mes;
    pintarUso();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

function pintarUso() {
  const d = vehUsoDatos;
  const kmTotal = d.porVehiculo.reduce((s, v) => s + v.km, 0);
  const kmSin = d.sinConductor.reduce((s, x) => s + x.km, 0);
  const tab = (id, txt) => `<button class="veh-btn ${vehUsoTab === id ? 'prim' : ''}" onclick="vehUsoTab='${id}'; pintarUso();">${txt}</button>`;
  const contenido = vehUsoTab === 'conductores' ? vehUsoConductores() : vehUsoTab === 'revisar' ? vehUsoRevisar() : vehUsoTab === 'sin' ? vehUsoSin() : vehUsoVehiculos();
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:8px; align-items:end; flex-wrap:wrap; margin-bottom:12px;">
      <div class="veh-form" style="grid-template-columns:auto;"><div><label>Mes</label><input type="month" value="${vehUsoMes}" onchange="vehUsoMes=this.value; cargarUsoVehiculos(this.value)"></div></div>
      <span style="font-size:12px; color:var(--text-muted); padding-bottom:8px;">${d.ultimo_dia_importado ? 'Importado hasta el ' + vehFecha(d.ultimo_dia_importado) : 'Aún no hay datos del localizador'}</span>
      <div style="flex:1; min-width:200px; display:flex; padding-bottom:2px;">${vehBuscadorHtml()}</div>
      <button class="veh-btn prim" style="margin-left:auto;" onclick="mostrarImportarLocalizador()">Importar localizador</button>
    </div>
    <div id="veh-import"></div>
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('Km del mes', vehNum(Math.round(kmTotal)))}
      ${kpiCard('Vehículos con uso', d.porVehiculo.length)}
      ${kpiCard('Días a revisar', `<span style="color:${d.revisar.length ? 'var(--orange)' : 'inherit'}">${d.revisar.length}</span>`)}
      ${kpiCard('Km sin conductor en Rutas', vehNum(Math.round(kmSin)))}
    </div>
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px;">
      ${tab('vehiculos', 'Por vehículo')}${tab('conductores', 'Por conductor')}${tab('revisar', 'A revisar (' + d.revisar.length + ')')}${tab('sin', 'Sin conductor (' + d.sinConductor.length + ')')}
    </div>
    <div class="veh-seccion">${contenido}</div>`;
  vehFiltrar();
}

function vehUsoVehiculos() {
  const d = vehUsoDatos;
  if (!d.porVehiculo.length) return '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Sin trayectos este mes. Importa el informe del localizador.</p>';
  const valor = (v, c) => (c === 'vehiculo' ? vehEtiquetaTexto(v.vehiculo_id) : c === 'km_dia' ? v.km / Math.max(v.dias, 1) : v[c]);
  const filas = vehOrdenar(d.porVehiculo, vehOrdenes.usoVeh, valor).map(v => {
    const abierto = vehUsoAbierto === v.vehiculo_id;
    const filtro = vehEsc(vehEtiquetaTexto(v.vehiculo_id) + ' ' + v.detalle.flatMap(dia => dia.vueltas.map(x => x.conductor || '')).join(' '));
    const detalle = abierto ? `<tr class="veh-filtrable" data-filtro="${filtro}"><td colspan="7" style="background:var(--gray-100);"><table style="width:100%;">
      <thead><tr><th>Día</th><th>Km</th><th>Trayectos</th><th>Parado con motor</th><th>Vueltas y conductor</th></tr></thead><tbody>${v.detalle.map(dia => `<tr>
        <td>${vehFecha(dia.fecha)}</td><td>${vehNum(dia.km)}</td><td>${dia.trayectos}</td><td>${vehHoras(dia.seg_paradas)}</td>
        <td>${dia.sin_rutas ? '<span style="color:var(--orange)">Sin conductor en Rutas</span>'
          : dia.revisar ? '<span style="color:var(--orange)">A revisar: las vueltas no cuadran</span>'
          : dia.vueltas.map(x => `V${x.vuelta} · ${x.sin_rutas ? '<span style="color:var(--orange)">sin apuntar en Rutas</span>' : vehConductorTxt(x.conductor) + (x.habitual ? ' <span style="color:var(--text-muted)">(habitual)</span>' : '') + (x.maniobra ? ' <span style="color:var(--text-muted)">(menos de 10 km sin Rutas)</span>' : '')} · ${vehNum(x.km)} km`).join('<br>')}</td></tr>`).join('')}</tbody></table></td></tr>` : '';
    return `<tr class="veh-filtrable" data-filtro="${filtro}" style="cursor:pointer;" onclick="vehUsoAbierto = vehUsoAbierto === ${v.vehiculo_id} ? null : ${v.vehiculo_id}; pintarUso();">
      <td>${vehEtiquetaHtml(v.vehiculo_id)} ${abierto ? '▾' : '▸'}</td><td>${vehNum(Math.round(v.km))}</td><td>${v.dias}</td>
      <td>${v.trayectos}</td><td>${vehHoras(v.seg_conduccion)}</td><td>${vehHoras(v.seg_paradas)}</td><td>${vehNum(Math.round(v.km / Math.max(v.dias, 1)))}</td></tr>${detalle}`;
  }).join('');
  const th = (c, t) => vehTh('usoVeh', c, t, 'pintarUso');
  return `<div class="veh-tabla-wrap"><table><thead><tr>${th('vehiculo', 'Vehículo')}${th('km', 'Km')}${th('dias', 'Días')}${th('trayectos', 'Trayectos')}${th('seg_conduccion', 'Conducción')}${th('seg_paradas', 'Parado con motor')}${th('km_dia', 'Km/día')}</tr></thead><tbody>${filas}</tbody></table></div>
    <p style="font-size:12px; color:var(--text-muted); margin:8px 0 0;">Pulsa un vehículo para ver el detalle por día.</p>`;
}

function vehUsoConductores() {
  const l = vehUsoDatos.porConductor;
  if (!l.length) return '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Sin datos.</p>';
  const th = (c, t) => vehTh('usoCond', c, t, 'pintarUso');
  const valor = (c, campo) => (campo === 'conductor' ? (c.conductor || 'zzz') : c[campo]);
  return `<div class="veh-tabla-wrap"><table><thead><tr>${th('conductor', 'Conductor')}${th('km', 'Km')}${th('seg_conduccion', 'Conducción')}${th('seg_paradas', 'Parado con motor')}${th('dias', 'Días')}${th('vueltas', 'Vueltas')}</tr></thead><tbody>
    ${vehOrdenar(l, vehOrdenes.usoCond, valor).map(c => `<tr class="veh-filtrable"><td>${vehConductorTxt(c.conductor)}</td><td>${vehNum(Math.round(c.km))}</td><td>${vehHoras(c.seg_conduccion)}</td><td>${vehHoras(c.seg_paradas)}</td><td>${c.dias}</td><td>${c.vueltas}</td></tr>`).join('')}
    </tbody></table></div>
    <p style="font-size:12px; color:var(--text-muted); margin:8px 0 0;">"Sin determinar": vueltas con varias personas en Rutas sin marcar quién conduce (márcalo en Rutas, sale con 🚐). No cuentan para nadie.</p>`;
}

function vehUsoRevisar() {
  const l = vehUsoDatos.revisar;
  if (!l.length) return '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Nada que revisar: todos los días se han repartido solos.</p>';
  return `<p style="font-size:12.5px; color:var(--text-muted); margin:0 0 10px;">Las vueltas de Rutas no coinciden con las salidas desde la nave de Monda. Indica a qué hora empieza cada vuelta a partir de la segunda (p. ej. "13:30" o "11:00, 16:00").</p>` +
    l.map(r => {
      const k = r.vehiculo_id + '_' + r.fecha;
      return `<div class="veh-filtrable" data-filtro="${vehEsc(vehEtiquetaTexto(r.vehiculo_id) + ' ' + vehFecha(r.fecha))}" style="border-top:1px solid var(--border); padding:10px 0;">
        ${vehEtiquetaHtml(r.vehiculo_id)} · ${vehFecha(r.fecha)} · Rutas: ${r.vueltas} vueltas · localizador: ${r.salidas} salidas · ${vehNum(r.km)} km
        ${r.cortes_invalidos ? `<div style="font-size:12px; color:var(--red); margin-top:4px;">Las horas de corte guardadas (${r.cortes.map(vehEsc).join(', ')}) ya no cuadran con las vueltas de Rutas: pon ${r.vueltas - 1}.</div>` : ''}
        <div style="font-size:12px; color:var(--text-secondary); margin:6px 0;">${r.trayectos.map(t => `${t.inicio} · ${vehNum(t.km)} km → ${vehEsc(t.destino || '')}${t.loc_destino ? ' (' + vehEsc(t.loc_destino) + ')' : ''}`).join('<br>')}</div>
        <div class="veh-form" style="grid-template-columns:repeat(auto-fill, minmax(160px, 1fr)); align-items:end;">
          <div><label>Horas de corte (${r.vueltas - 1})</label><input id="vc-${k}" type="text" placeholder="13:30" value="${vehEsc((r.cortes || []).join(', '))}"></div>
          <div><button class="veh-btn prim" onclick="guardarCortesVuelta(${r.vehiculo_id}, '${r.fecha}')">Guardar</button></div>
        </div>
        <div class="veh-error" id="vc-${k}-error"></div>
      </div>`;
    }).join('');
}

async function guardarCortesVuelta(vehiculoId, fecha) {
  const k = vehiculoId + '_' + fecha;
  const cortes = document.getElementById('vc-' + k).value.split(/[,\s]+/).filter(Boolean);
  try {
    await vehApi('/api/vehiculos/uso/cortes', { method: 'PUT', body: { vehiculo_id: vehiculoId, fecha, cortes } });
    await cargarUsoVehiculos(vehUsoMes);
  } catch (err) { vehError('vc-' + k + '-error', err.message); }
}

function vehUsoSin() {
  const l = vehUsoDatos.sinConductor;
  if (!l.length) return '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Todos los días con movimiento tienen conductor en Rutas.</p>';
  return `<p style="font-size:12.5px; color:var(--text-muted); margin:0 0 10px;">Días en que el localizador registra movimiento pero en Rutas no hay nadie asignado a ese vehículo.</p>
    <div class="veh-tabla-wrap"><table><thead><tr><th>Vehículo</th><th>Día</th><th>Vuelta</th><th>Km</th><th>Trayectos</th></tr></thead><tbody>
    ${[...l].sort((a, b) => b.km - a.km).map(s => `<tr class="veh-filtrable"><td>${vehEtiquetaHtml(s.vehiculo_id)}</td><td>${vehFecha(s.fecha)}</td><td>${s.vuelta ? s.vuelta + 'ª sin apuntar' : 'todo el día'}</td><td>${vehNum(s.km)}</td><td>${s.trayectos}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// Importación: primero vista previa (nada se guarda), luego confirmar.
// Admite varios archivos a la vez y los dos informes del localizador.
function mostrarImportarLocalizador() {
  document.getElementById('veh-import').innerHTML = `<div class="veh-seccion">
    <h3><span>Importar informes del localizador</span></h3>
    <p style="font-size:12.5px; color:var(--text-muted); margin:0 0 8px;">"Informe detallado" (mejor: trae velocidades y consumo) o "Detalle de trayectos". Puedes elegir varios archivos a la vez; lo ya importado no se duplica.</p>
    <div class="veh-form" style="align-items:end;">
      <div><label>Archivos Excel (.xlsx)</label><input id="vi-archivo" type="file" accept=".xlsx,.xls" multiple></div>
      <div><button class="veh-btn prim" onclick="importarLocalizador(false)">Revisar</button></div>
    </div>
    <div id="vi-resumen" style="font-size:12.5px; margin-top:10px;"></div>
    <div class="veh-error" id="vi-error"></div></div>`;
}

async function importarLocalizador(confirmar) {
  const archivos = [...document.getElementById('vi-archivo').files];
  if (!archivos.length) return vehError('vi-error', 'Elige al menos un archivo');
  const form = new FormData();
  archivos.forEach(a => form.append('archivos', a));
  vehError('vi-error', confirmar ? 'Guardando...' : 'Leyendo...');
  try {
    const r = await vehApi('/api/vehiculos/localizador' + (confirmar ? '?confirmar=1' : ''), { method: 'POST', form });
    vehError('vi-error', '');
    const s = r.resumen;
    if (r.guardado) { vehUsoMes = s.hasta.slice(0, 7); await cargarUsoVehiculos(vehUsoMes); actualizarContadorVehiculos(); return; }
    const conError = s.archivos.filter(a => a.error);
    document.getElementById('vi-resumen').innerHTML = `
      <p style="margin:0 0 6px;"><b>${vehFecha(s.desde)} – ${vehFecha(s.hasta)}</b> · ${s.archivos.length} archivo${s.archivos.length === 1 ? '' : 's'} · ${s.total} trayectos</p>
      <ul style="margin:0 0 8px; padding-left:18px;">
        ${s.archivos.length > 1 ? s.archivos.map(a => `<li style="color:${a.error ? 'var(--red)' : 'var(--text-muted)'}">${vehEsc(a.nombre)}: ${a.error ? vehEsc(a.error) : (a.formato === 'detalle' ? 'Detalle de trayectos' : 'Informe detallado') + ' · ' + a.trayectos + ' trayectos'}</li>`).join('') : (conError.length ? `<li style="color:var(--red)">${vehEsc(conError[0].error)}</li>` : '')}
        <li><b>${s.nuevos}</b> nuevos (${vehNum(s.km_nuevos)} km) · ${s.existentes} ya importados (se actualizan, no se duplican)</li>
        ${s.sin_velocidades ? `<li style="color:var(--text-muted)">${s.sin_velocidades} trayectos vienen del "Detalle de trayectos": sin velocidades ni consumo.</li>` : ''}
        ${s.descartados_detalle ? `<li style="color:var(--text-muted)">${s.descartados_detalle} tramos del "Detalle de trayectos" no se usan porque esos días ya están en el "Informe detallado".</li>` : ''}
        ${s.ignorados.map(x => `<li style="color:var(--text-muted)">${vehEsc(x.nombre)}: ${x.trayectos} trayectos ignorados (${vehEsc(x.motivo)})</li>`).join('')}
        ${s.desconocidos.map(x => `<li style="color:var(--orange)">${vehEsc(x.nombre)}: ${x.trayectos} trayectos de un vehículo que no está en la flota (no se guardan). Si es nuestro, dalo de alta con su matrícula y vuelve a importar.</li>`).join('')}
      </ul>
      ${s.validos && !conError.length ? '<button class="veh-btn prim" onclick="importarLocalizador(true)">Confirmar importación</button>' : ''}`;
  } catch (err) { vehError('vi-error', err.message); }
}

// ── Ranking de conductores (fase 5): lib/ranking.js ──
let vehRankMes = null;
let vehRankDatos = null;
let vehRankAbierto = null; // conductor con el detalle desplegado
let vehRankAjustes = false;
vehOrdenes.ranking = { campo: 'nota', asc: false };

const vehNotaColor = n => (n >= 85 ? 'var(--green)' : n >= 70 ? 'var(--orange)' : 'var(--red)');
const vehVehRank = id => (vehRankDatos.vehiculos || []).find(v => v.id === id) || { matricula: '#' + id };

async function cargarRankingConductores(mes) {
  document.getElementById('content-title').textContent = 'Vehículos · Ranking de conductores';
  marcarMenuActivo('menu-item-veh-ranking');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Calculando ranking...</p>';
  try {
    const elegido = mes || vehRankMes;
    vehRankDatos = await vehApi('/api/vehiculos/ranking' + (elegido ? '?mes=' + elegido : ''));
    if (!elegido && !vehRankDatos.ranking.length && !vehRankDatos.pocosKm.length && vehRankDatos.ultimo_dia_importado) {
      vehRankDatos = await vehApi('/api/vehiculos/ranking?mes=' + vehRankDatos.ultimo_dia_importado.slice(0, 7));
    }
    vehRankMes = vehRankDatos.mes;
    pintarRanking();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

function pintarRanking() {
  const d = vehRankDatos, cfg = d.config;
  const r = d.ranking;
  const mejor = r[0], peor = r[r.length - 1];
  const graves = r.reduce((s, c) => s + c.graves, 0) + d.pocosKm.reduce((s, c) => s + c.graves, 0);
  const valor = (c, campo) => (campo === 'conductor' ? c.conductor : c[campo] == null ? -1 : c[campo]);
  const th = (c, t) => vehTh('ranking', c, t, 'pintarRanking');
  const lista = vehOrdenar(r, vehOrdenes.ranking, valor);
  const posicion = c => r.indexOf(c) + 1;
  const fila = (c, enRanking) => {
    const pos = enRanking ? posicion(c) : null;
    const abierto = vehRankAbierto === c.conductor;
    const fondo = enRanking && r.length >= 6 ? (pos <= 3 ? 'background:#eef7f0;' : pos > r.length - 3 ? 'background:#fdecea;' : '') : '';
    return `<tr class="veh-filtrable" data-filtro="${vehEsc(c.conductor)}" style="cursor:pointer; ${fondo}" onclick="vehRankAbierto = vehRankAbierto === ${vehEsc(JSON.stringify(c.conductor))} ? null : ${vehEsc(JSON.stringify(c.conductor))}; pintarRanking();">
      <td>${pos ? '<b>' + pos + '</b>' : '—'}</td>
      <td><b>${vehEsc(c.conductor)}</b> ${abierto ? '▾' : '▸'}</td>
      <td><span style="display:inline-block; min-width:42px; text-align:center; padding:2px 6px; border-radius:10px; color:#fff; font-weight:600; background:${vehNotaColor(c.nota)};">${vehNum(c.nota)}</span></td>
      <td>${vehNum(Math.round(c.km))}</td>
      <td>${c.graves} <span style="color:var(--text-muted)">(${vehNum(c.graves_100km)}/100 km)</span></td>
      <td>${c.leves} <span style="color:var(--text-muted)">(${vehNum(c.leves_100km)}/100 km)</span></td>
      <td>${c.vel_max ? c.vel_max + ' km/h' : '—'}</td>
      <td>${vehNum(c.ralenti_min_h)} min/h</td>
      <td>${c.consumo_exceso_pct == null ? '—' : (c.consumo_exceso_pct > 0 ? '+' : '') + vehNum(c.consumo_exceso_pct) + ' %'}</td>
      <td>${c.dias}</td></tr>${abierto ? vehRankDetalle(c) : ''}`;
  };
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:8px; align-items:end; flex-wrap:wrap; margin-bottom:12px;">
      <div class="veh-form" style="grid-template-columns:auto;"><div><label>Mes</label><input type="month" value="${vehRankMes}" onchange="vehRankMes=this.value; cargarRankingConductores(this.value)"></div></div>
      <div style="flex:1; min-width:200px; display:flex; padding-bottom:2px;">${vehBuscadorHtml('Buscar conductor...')}</div>
      <button class="veh-btn" onclick="vehRankAjustes = !vehRankAjustes; pintarRanking();">${vehRankAjustes ? 'Cerrar ajustes' : 'Ajustes del ranking'}</button>
    </div>
    ${vehRankAjustes ? vehRankAjustesHtml(cfg) : ''}
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('Conductores en el ranking', r.length)}
      ${kpiCard('Mejor', mejor ? `${vehEsc(mejor.conductor)} · <span style="color:${vehNotaColor(mejor.nota)}">${vehNum(mejor.nota)}</span>` : '—')}
      ${kpiCard('Peor', peor && r.length > 1 ? `${vehEsc(peor.conductor)} · <span style="color:${vehNotaColor(peor.nota)}">${vehNum(peor.nota)}</span>` : '—')}
      ${kpiCard('Excesos graves del mes', `<span style="color:${graves ? 'var(--red)' : 'inherit'}">${graves}</span>`)}
    </div>
    <div class="veh-seccion">
      ${r.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>#</th>${th('conductor', 'Conductor')}${th('nota', 'Nota')}${th('km', 'Km')}${th('graves_100km', 'Excesos graves')}${th('leves_100km', 'Excesos leves')}${th('vel_max', 'Vel. máx.')}${th('ralenti_min_h', 'Ralentí')}${th('consumo_exceso_pct', 'Consumo vs óptimo')}${th('dias', 'Días')}</tr></thead>
        <tbody>${lista.map(c => fila(c, true)).join('')}</tbody></table></div>`
        : '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">Nadie llega todavía al mínimo de ' + vehNum(cfg.km_minimo) + ' km este mes.</p>'}
      <p style="font-size:12px; color:var(--text-muted); margin:10px 0 0;">
        Nota de 0 a 100. Excesos por trayecto (el localizador da la velocidad máxima de cada trayecto): furgoneta leve &gt; ${cfg.umbrales.furgoneta.leve} y grave &gt; ${cfg.umbrales.furgoneta.grave} km/h · camión &gt; ${cfg.umbrales.camion.leve} / &gt; ${cfg.umbrales.camion.grave} · turismo &gt; ${cfg.umbrales.turismo.leve} / &gt; ${cfg.umbrales.turismo.grave}.
        Ralentí = minutos parado con el motor en marcha por hora de conducción. Pesos: graves ${cfg.pesos.graves} · leves ${cfg.pesos.leves} · ralentí ${cfg.pesos.ralenti} · consumo ${cfg.pesos.consumo}. Pulsa un conductor para ver sus peores trayectos.
      </p>
      ${d.km_sin_determinar || d.km_sin_conductor ? `<p style="font-size:12px; color:var(--orange); margin:6px 0 0;">No cuentan para nadie: ${vehNum(Math.round(d.km_sin_determinar))} km con varios conductores sin marcar quién conduce (márcalo en Rutas con 🚐) y ${vehNum(d.km_sin_conductor)} km sin conductor en Rutas${d.dias_revisar ? ' · ' + d.dias_revisar + ' días a revisar en Uso' : ''}.</p>` : ''}
    </div>
    ${d.pocosKm.length ? `<div class="veh-seccion"><h3><span>Con menos de ${vehNum(cfg.km_minimo)} km este mes (fuera del ranking)</span></h3>
      <div class="veh-tabla-wrap"><table><thead><tr><th>#</th><th>Conductor</th><th>Nota</th><th>Km</th><th>Excesos graves</th><th>Excesos leves</th><th>Vel. máx.</th><th>Ralentí</th><th>Consumo vs óptimo</th><th>Días</th></tr></thead>
      <tbody>${d.pocosKm.map(c => fila(c, false)).join('')}</tbody></table></div></div>` : ''}`;
  vehFiltrar();
}

function vehRankDetalle(c) {
  const p = c.penalizaciones;
  const peores = c.peores.length ? `<table style="width:100%; margin-top:8px;"><thead><tr><th>Día</th><th>Vehículo</th><th>Velocidad máx.</th><th>Exceso</th><th>Km</th><th>Trayecto</th></tr></thead><tbody>
    ${c.peores.map(t => { const v = vehVehRank(t.vehiculo_id); return `<tr>
      <td>${vehFecha(t.fecha)} ${vehEsc(String(t.inicio).slice(11, 16))}</td>
      <td><b>${vehEsc(v.matricula || '')}</b> <span style="color:var(--text-muted)">${vehEsc(vehNombre(v))}</span></td>
      <td><b style="color:${t.exceso === 'grave' ? 'var(--red)' : 'var(--orange)'}">${t.vel_max} km/h</b></td>
      <td>${t.exceso === 'grave' ? 'Grave' : 'Leve'}</td><td>${vehNum(t.km)}</td>
      <td>${vehEsc(t.origen || '')}${t.loc_origen ? ' (' + vehEsc(t.loc_origen) + ')' : ''} → ${vehEsc(t.destino || '')}${t.loc_destino ? ' (' + vehEsc(t.loc_destino) + ')' : ''}</td></tr>`; }).join('')}
    </tbody></table>` : '<p style="font-size:12.5px; margin:8px 0 0;">Sin excesos de velocidad este mes. 👏</p>';
  return `<tr><td colspan="10" style="background:var(--gray-100);">
    <div style="font-size:12.5px;">Pierde <b>${vehNum(Math.round((100 - c.nota) * 10) / 10)}</b> puntos: excesos graves ${vehNum(p.graves)} · excesos leves ${vehNum(p.leves)} · ralentí ${vehNum(p.ralenti)} · consumo ${vehNum(p.consumo)}.
      ${vehNum(c.trayectos)} trayectos · ${vehHoras(c.seg_conduccion)} conduciendo · ${vehHoras(c.seg_paradas)} parado con motor · vehículos: ${c.vehiculos.map(id => vehEsc(vehVehRank(id).matricula || '')).join(', ')}</div>
    ${peores}</td></tr>`;
}

function vehRankAjustesHtml(cfg) {
  const n = (id, etiqueta, valor) => `<div><label>${etiqueta}</label><input id="vr-${id}" type="number" value="${vehEsc(valor)}"></div>`;
  const u = cfg.umbrales, p = cfg.pesos;
  return `<div class="veh-seccion"><h3><span>Ajustes del ranking</span></h3>
    <p style="font-size:12px; color:var(--text-muted); margin:0 0 8px;">Excesos de velocidad: un trayecto cuenta como exceso si su velocidad máxima pasa del umbral (km/h).</p>
    <div class="veh-form">
      ${n('furgoneta-leve', 'Furgoneta · leve', u.furgoneta.leve)}${n('furgoneta-grave', 'Furgoneta · grave', u.furgoneta.grave)}
      ${n('camion-leve', 'Camión · leve', u.camion.leve)}${n('camion-grave', 'Camión · grave', u.camion.grave)}
      ${n('turismo-leve', 'Turismo · leve', u.turismo.leve)}${n('turismo-grave', 'Turismo · grave', u.turismo.grave)}
    </div>
    <p style="font-size:12px; color:var(--text-muted); margin:10px 0 8px;">Peso de cada concepto en la nota (tienen que sumar 100) y km mínimos al mes para entrar en el ranking.</p>
    <div class="veh-form">
      ${n('p-graves', 'Excesos graves', p.graves)}${n('p-leves', 'Excesos leves', p.leves)}${n('p-ralenti', 'Ralentí', p.ralenti)}${n('p-consumo', 'Consumo', p.consumo)}${n('km_minimo', 'Km mínimo al mes', cfg.km_minimo)}
    </div>
    <div class="veh-error" id="vr-error"></div>
    <div style="margin-top:10px;"><button class="veh-btn prim" onclick="guardarAjustesRanking()">Guardar ajustes</button></div></div>`;
}

async function guardarAjustesRanking() {
  const v = id => document.getElementById('vr-' + id).value;
  const body = {
    umbrales: { furgoneta: { leve: v('furgoneta-leve'), grave: v('furgoneta-grave') }, camion: { leve: v('camion-leve'), grave: v('camion-grave') }, turismo: { leve: v('turismo-leve'), grave: v('turismo-grave') } },
    pesos: { graves: v('p-graves'), leves: v('p-leves'), ralenti: v('p-ralenti'), consumo: v('p-consumo') },
    km_minimo: v('km_minimo')
  };
  try {
    await vehApi('/api/vehiculos/ranking/config', { method: 'PUT', body });
    vehRankAjustes = false;
    await cargarRankingConductores(vehRankMes);
  } catch (err) { vehError('vr-error', err.message); }
}

// ── Repostajes (oct 2026) ──
// Se apuntan desde la app (botón Repostaje) o desde aquí: vehículo, km, litros
// y quién reposta. Aquí se ven por mes y se pueden borrar si se apuntó mal.
let vehRepMes = null, vehRepDatos = null, vehRepCtx = null;
async function cargarRepostajesVehiculos(mes) {
  document.getElementById('content-title').textContent = 'Vehículos · Repostajes';
  marcarMenuActivo('menu-item-veh-repostajes');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando repostajes...</p>';
  try {
    vehRepDatos = await vehApi('/api/vehiculos/repostajes' + ((mes || vehRepMes) ? '?mes=' + (mes || vehRepMes) : ''));
    vehRepMes = vehRepDatos.mes;
    pintarRepostajes();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}
function pintarRepostajes() {
  const lista = vehRepDatos.repostajes;
  const litros = lista.reduce((s, r) => s + Number(r.litros || 0), 0);
  const porVeh = {};
  lista.forEach(r => { const k = r.matricula || r.vehiculo_id; (porVeh[k] = porVeh[k] || { nombre: r.vehiculo, matricula: r.matricula, n: 0, litros: 0 }); porVeh[k].n++; porVeh[k].litros += Number(r.litros || 0); });
  const resumen = Object.values(porVeh).sort((a, b) => b.litros - a.litros);
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:8px; align-items:end; flex-wrap:wrap; margin-bottom:12px;">
      <div class="veh-form" style="grid-template-columns:auto;"><div><label>Mes</label><input type="month" value="${vehRepMes}" onchange="cargarRepostajesVehiculos(this.value)"></div></div>
      <div style="flex:1; min-width:200px; display:flex; padding-bottom:2px;">${vehBuscadorHtml('Buscar vehículo, matrícula o persona...')}</div>
      <button class="veh-btn prim" style="margin-bottom:2px;" onclick="abrirFormRepostaje()">+ Apuntar repostaje</button>
    </div>
    <div id="vr-form"></div>
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('Repostajes', lista.length)}
      ${kpiCard('Litros', vehNum(Math.round(litros * 10) / 10))}
      ${resumen.slice(0, 3).map(v => kpiCard(vehEsc(v.matricula || v.nombre), vehNum(Math.round(v.litros * 10) / 10) + ' L · ' + v.n)).join('')}
    </div>
    <p style="font-size:12px; color:var(--text-muted); margin:0 0 10px;">Se apuntan aquí o desde la app (Repostaje), siempre con la fecha de hoy. Los km de cada repostaje cuentan como lectura del cuentakilómetros del vehículo.</p>
    <div class="veh-seccion veh-tabla-wrap">
      ${lista.length ? `<table>
        <thead><tr><th>Fecha</th><th>Vehículo</th><th style="text-align:right;">Km</th><th style="text-align:right;">Litros</th><th>Ha repostado</th><th>Apuntado por</th><th></th></tr></thead>
        <tbody>${lista.map(r => `<tr class="veh-filtrable">
          <td>${vehFecha(r.fecha)} <span style="font-size:11px; color:var(--text-muted);">${r.creado_en ? new Date(r.creado_en).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''}</span></td>
          <td><b>${vehEsc(r.matricula)}</b> <span style="color:var(--text-muted);">${vehEsc(r.vehiculo)}</span></td>
          <td style="text-align:right;">${vehNum(r.km)}</td>
          <td style="text-align:right;">${vehNum(r.litros)}</td>
          <td>${vehEsc(r.persona)}</td>
          <td style="font-size:12px; color:var(--text-muted);">${vehEsc(r.registrado_por || '')}</td>
          <td><button class="veh-btn mini peligro" onclick="borrarRepostaje(${r.id})">Borrar</button></td>
        </tr>`).join('')}</tbody>
      </table>` : '<p style="margin:0; font-size:12.5px; color:var(--text-muted);">No hay repostajes este mes.</p>'}
    </div>`;
  vehFiltrar();
}
// Mismos datos y mismas comprobaciones que el botón Repostaje de la app (movil.html)
async function abrirFormRepostaje() {
  const cont = document.getElementById('vr-form');
  cont.innerHTML = '<p class="loading-text">Cargando vehículos...</p>';
  try {
    vehRepCtx = await vehApi('/api/vehiculos/repostajes/contexto');
  } catch (err) {
    cont.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
    return;
  }
  // Quien está en el panel, si está en la lista de choferes (mismo nombre y apellido)
  const palabras = t => vehNorm(t).split(/\s+/).filter(Boolean);
  const yo = palabras(typeof usuarioActual !== 'undefined' && usuarioActual ? usuarioActual.nombre : '');
  const miChofer = (vehRepCtx.choferes || []).find(c => { const p = palabras(c); return p.length && p.every(w => yo.includes(w)); });
  cont.innerHTML = `<div class="veh-seccion">
    <h3>Apuntar repostaje</h3>
    <div class="veh-form" style="align-items:end;">
      <div><label>Vehículo</label><select id="vr-veh" onchange="vehRepPistaKm()"><option value="">Elige…</option>${vehRepCtx.vehiculos.map(v => `<option value="${v.id}">${vehEsc(v.matricula || '')} · ${vehEsc(v.nombre)}</option>`).join('')}</select></div>
      <div><label>Km del cuentakilómetros</label><input id="vr-km" type="text" inputmode="numeric" autocomplete="off" placeholder="p. ej. 125430"></div>
      <div><label>Litros repostados</label><input id="vr-litros" type="text" inputmode="decimal" autocomplete="off" placeholder="p. ej. 65,4"></div>
      <div><label>Quién ha repostado</label><select id="vr-persona"><option value="">Elige…</option>${(vehRepCtx.choferes || []).map(c => `<option${c === miChofer ? ' selected' : ''}>${vehEsc(c)}</option>`).join('')}</select></div>
    </div>
    <div style="display:flex; gap:8px; margin-top:10px;">
      <button class="veh-btn prim" id="vr-guardar" onclick="guardarRepostajePanel()">Guardar repostaje</button>
      <button class="veh-btn" onclick="document.getElementById('vr-form').innerHTML=''">Cancelar</button>
    </div>
    <div class="veh-error" id="vr-err"></div>
  </div>`;
  document.getElementById('vr-veh').focus();
}
function vehRepPistaKm() {
  const v = vehRepCtx.vehiculos.find(x => String(x.id) === document.getElementById('vr-veh').value);
  document.getElementById('vr-km').placeholder = v && v.km_actuales ? 'Unos ' + vehNum(Math.round(v.km_actuales)) : 'p. ej. 125430';
}
async function guardarRepostajePanel(confirmar) {
  const cuerpo = {
    vehiculo_id: document.getElementById('vr-veh').value,
    km: document.getElementById('vr-km').value.trim(),
    litros: document.getElementById('vr-litros').value.trim(),
    persona: document.getElementById('vr-persona').value,
    confirmar: !!confirmar
  };
  if (!cuerpo.vehiculo_id) return vehError('vr-err', 'Elige el vehículo');
  if (!cuerpo.km) return vehError('vr-err', 'Indica los km');
  if (!cuerpo.litros) return vehError('vr-err', 'Indica los litros');
  if (!cuerpo.persona) return vehError('vr-err', 'Elige quién ha repostado');
  vehError('vr-err', '');
  const btn = document.getElementById('vr-guardar');
  btn.disabled = true;
  try {
    const d = await vehApi('/api/vehiculos/repostajes', { method: 'POST', body: cuerpo });
    btn.disabled = false;
    if (d.confirmar) {
      if (confirm('Para este vehículo se esperaban unos ' + vehNum(d.km_esperados) + ' km y has puesto ' + cuerpo.km + '.\n\n¿Están bien los km?')) return guardarRepostajePanel(true);
      return;
    }
    // Se guarda con la fecha de hoy: se abre ese mes para que se vea en la tabla
    cargarRepostajesVehiculos(String(d.repostaje.fecha).slice(0, 7));
  } catch (err) {
    btn.disabled = false;
    vehError('vr-err', err.message);
  }
}
async function borrarRepostaje(id) {
  if (!confirm('¿Borrar este repostaje?')) return;
  try {
    await vehApi('/api/vehiculos/repostajes/' + id, { method: 'DELETE' });
    cargarRepostajesVehiculos(vehRepMes);
  } catch (err) { alert('No se ha podido borrar: ' + err.message); }
}
