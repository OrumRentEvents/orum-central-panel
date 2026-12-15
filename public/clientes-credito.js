// ================================================================
// Configuración → Clientes con crédito (15 dic 2026, solo Sergio)
// Qué clientes tienen crédito y su límite. En Rutas el punto de pago de sus
// proyectos sin cobrar sale azul (dentro del límite) o morado (límite pasado).
// Servidor: lib/clientesCredito.js
// ================================================================
let ccDatos = null;
const ccEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ccEuros = n => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
async function ccApi(url, body) {
  const init = body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {};
  const resp = await fetch(url, init);
  const json = await resp.json().catch(() => ({ error: 'Respuesta no válida del servidor' }));
  if (!resp.ok || json.error) throw new Error(json.error || ('Error ' + resp.status));
  return json;
}
async function cargarClientesCredito() {
  document.getElementById('content-title').textContent = 'Clientes con crédito';
  if (typeof marcarMenuActivo === 'function') marcarMenuActivo('menu-item-clientes-credito');
  const body = document.getElementById('content-body');
  body.innerHTML = '<p class="loading-text">Cargando...</p>';
  try {
    ccDatos = await ccApi('/api/clientes-credito');
    pintarClientesCredito();
  } catch (e) { body.innerHTML = '<p class="loading-text">Error: ' + ccEsc(e.message) + '</p>'; }
}
function pintarClientesCredito() {
  const body = document.getElementById('content-body');
  const punto = c => `<span style="display:inline-block;width:11px;height:11px;border-radius:50%;vertical-align:-1px;background:${c === 'morado' ? '#8E44AD' : '#4A7FE0'}"></span>`;
  const celda = 'padding:8px 12px;';
  const filas = ccDatos.creditos.map(c => `<tr style="border-top:0.5px solid var(--g-linea, #efeee9);">
      <td style="${celda}">${punto(c.color)} ${ccEsc(c.cliente)}</td>
      <td style="${celda} text-align:right;"><input type="number" min="0" step="0.01" value="${c.limite}" data-cc-limite="${ccEsc(c.cliente)}" style="width:110px;text-align:right;padding:5px 8px;border:1px solid #d9d7cf;border-radius:6px;font:inherit;"> €</td>
      <td style="${celda} text-align:right;${c.color === 'morado' ? 'color:#8E44AD;font-weight:600;' : ''}">${ccEuros(c.deuda)}</td>
      <td style="${celda} text-align:right;white-space:nowrap;"><button class="bl-btn" data-cc-guardar="${ccEsc(c.cliente)}">Guardar</button> <button class="bl-btn peligro" data-cc-quitar="${ccEsc(c.cliente)}">Quitar</button></td></tr>`).join('');
  body.innerHTML = `<div style="max-width:900px;">
    <p style="font-size:13.5px;color:var(--g-suave, #6b6a64);margin:0 0 12px;">En Rutas, los pedidos de estos clientes que aún no están cobrados salen con el punto ${punto('azul')} <b>azul</b> si lo que deben (facturas pendientes de cobro) no pasa del límite, y ${punto('morado')} <b>morado</b> si lo pasa. Si el pedido ya está cobrado sale verde.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
      <input id="cc-cliente" list="cc-lista" placeholder="Buscar cliente" style="flex:1;min-width:240px;padding:7px 10px;border:1px solid #d9d7cf;border-radius:6px;font:inherit;">
      <datalist id="cc-lista">${ccDatos.clientes.map(n => `<option value="${ccEsc(n)}">`).join('')}</datalist>
      <input id="cc-limite" type="number" min="0" step="0.01" placeholder="Límite €" style="width:120px;padding:7px 10px;border:1px solid #d9d7cf;border-radius:6px;font:inherit;">
      <button class="bl-btn prim" id="cc-anadir">Añadir cliente</button>
    </div>
    <div id="cc-err" style="color:#C0392B;font-size:13px;margin-bottom:8px;"></div>
    ${ccDatos.creditos.length ? `<div style="border:1px solid var(--g-linea, #e2e2de);border-radius:10px;overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13.5px;">
      <thead><tr style="text-align:left;color:var(--g-suave, #6b6a64);font-size:12px;"><th style="${celda}">Cliente</th><th style="${celda} text-align:right;">Límite de crédito</th><th style="${celda} text-align:right;">Debe ahora</th><th></th></tr></thead>
      <tbody>${filas}</tbody></table></div>` : '<p class="loading-text">Todavía no hay clientes con crédito.</p>'}
  </div>`;
  const err = document.getElementById('cc-err');
  const guardar = async (cliente, limite, quitar) => {
    err.textContent = '';
    try { await ccApi('/api/clientes-credito', { cliente, limite, quitar: !!quitar }); await cargarClientesCredito(); }
    catch (e) { err.textContent = e.message; }
  };
  document.getElementById('cc-anadir').onclick = () => {
    const cliente = document.getElementById('cc-cliente').value.trim();
    if (!cliente) { err.textContent = 'Elige un cliente de la lista'; return; }
    if (!ccDatos.clientes.includes(cliente) && !confirm('«' + cliente + '» no aparece en Rentman con ese nombre exacto. ¿Añadirlo igualmente?')) return;
    guardar(cliente, document.getElementById('cc-limite').value);
  };
  body.querySelectorAll('[data-cc-guardar]').forEach(b => b.onclick = () => {
    const c = b.dataset.ccGuardar;
    const i = [...body.querySelectorAll('[data-cc-limite]')].find(x => x.dataset.ccLimite === c);
    guardar(c, i.value);
  });
  body.querySelectorAll('[data-cc-quitar]').forEach(b => b.onclick = () => {
    if (confirm('¿Quitar el crédito a ' + b.dataset.ccQuitar + '?')) guardar(b.dataset.ccQuitar, null, true);
  });
}
