// Caja dentro de ORUM Central: todo en la misma pantalla, sin ventanas.
(() => {
  const S = { caja: '', vista: '', proyecto: null, calculo: null, metodo: '', aviso: '', error: '', ocupado: false };
  let D = null, E = null, F = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = v => (Number(v) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + '\u00a0€';
  const leer = t => { let s = String(t || '').replace(/[€\s]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return Number(s) || 0; };
  const $ = id => document.getElementById(id);
  const aqui = () => !!document.querySelector('.cj');

  async function api(url, body) {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'El servidor no ha respondido bien');
    return j;
  }
  async function cargar() {
    D = await api('/api/caja-central/estado' + (S.caja ? '?caja=' + S.caja : ''));
    S.caja = D.caja;
    E = await api('/api/caja-central/entregas');
    F = await api('/api/caja-central/fianzas');
  }
  async function abrir() {
    const body = $('content-body');
    marcarMenuActivo('menu-item-caja');
    body.innerHTML = '<p class="loading-text">Abriendo la caja...</p>';
    Object.assign(S, { vista: '', proyecto: null, calculo: null, aviso: '', error: '' });
    try { await cargar(); } catch (e) { body.innerHTML = `<p class="loading-text">${esc(e.message)}</p>`; return; }
    pintar();
  }

  const boton = (k, t, sub, color) => `<button class="cj-boton ${S.vista === k ? 'activo' : ''}" data-vista="${k}" style="--c:${color}"><b>${t}</b><small>${sub}</small></button>`;
  const dato = (t, v, clase = '') => `<div class="cj-dato ${clase}"><small>${t}</small>${v}</div>`;

  const desglose = (factura, fianza) => `Factura ${eur(factura)} + Fianza ${eur(fianza)}`;
  function panelCobrar() {
    const p = S.proyecto;
    let h = `<form id="cj-buscar" class="cj-fila"><label class="cj-dato"><small>Nº de proyecto</small><input id="cj-numero" inputmode="numeric" autocomplete="off" value="${p ? esc(p.numero) : ''}"></label><button class="cj-gris">Buscar</button></form>`;
    if (!p) return h;
    const fianza = ['0', '3'].includes(p.fianza.estado);
    const nota = p.tipo === 'pnc' ? 'No confirmado: importe sin IVA.' : p.tipo === 'sin_factura'
      ? (p.ya_cobrado_sin_factura ? `Ya se cobraron ${eur(p.ya_cobrado_sin_factura)} y está pendiente de factura.` : 'Aún no tiene factura. Se guarda el dinero y queda pendiente de facturar.')
      : (p.facturas.length ? 'Factura ' + p.facturas.map(f => f.numero).join(', ') : 'La factura ya está cobrada en Rentman.');
    const sugerido = p.ya_cobrado_sin_factura ? 0 : p.importe;
    h += `<div class="cj-fila">${dato('Cliente y evento', esc([p.cliente, p.nombre].filter(Boolean).join(' · ')))}</div><p class="cj-nota">${esc(nota)}</p>
      <div class="cj-fila"><label class="cj-dato"><small>Importe a cobrar</small><input id="cj-importe" inputmode="decimal" value="${sugerido.toFixed(2).replace('.', ',')}"></label>
      ${fianza ? `<label class="cj-dato"><small>Fianza (se puede cambiar; 0 = no se cobra)</small><input id="cj-fianza" inputmode="decimal" value="${p.fianza.importe.toFixed(2).replace('.', ',')}"></label>` : dato('Fianza', p.fianza.importe > 0 ? (p.fianza.estado === '2' ? 'Devuelta' : 'Ya pagada') : 'Sin fianza')}
      ${dato('Total', `<b id="cj-total">${eur(sugerido + (fianza ? p.fianza.importe : 0))}</b><small id="cj-desglose">${desglose(sugerido, fianza ? p.fianza.importe : 0)}</small>`, 'cj-total')}</div>
      <div class="cj-fila">${D.metodos.map(m => `<button type="button" class="cj-metodo ${S.metodo === m.id ? 'activo' : ''}" data-metodo="${m.id}">${esc(m.nombre)}</button>`).join('')}</div>
      <div class="cj-fila" id="cj-ops" hidden><label class="cj-dato"><small>Nº de operación del TPV (obligatorio)</small><input id="cj-op" autocomplete="off"></label></div>
      <div class="cj-fila fin"><button type="button" class="cj-ok" data-cobrar ${S.ocupado ? 'disabled' : ''}>Cobrar</button></div>`;
    return h;
  }
  const panelMovimiento = tipo => `<form id="cj-mov" class="cj-fila" data-tipo="${tipo}"><label class="cj-dato"><small>Importe que ${tipo === 'entrada' ? 'entra' : 'sale'}</small><input id="cj-importe" inputmode="decimal" autocomplete="off"></label>
    <label class="cj-dato ancho"><small>Motivo (obligatorio)</small><input id="cj-motivo" autocomplete="off"></label><button class="cj-ok ${tipo}" ${S.ocupado ? 'disabled' : ''}>Apuntar ${tipo}</button></form>`;
  function panelEntregas() {
    const lista = E.abiertas.filter(e => e.caja === S.caja);
    return `<h3>Nueva entrega</h3><form id="cj-entrega" class="cj-fila"><label class="cj-dato"><small>Entregado a</small><input id="cj-persona" autocomplete="off"></label>
      <label class="cj-dato ancho"><small>Para</small><input id="cj-para" autocomplete="off"></label><label class="cj-dato"><small>Importe</small><input id="cj-cuanto" inputmode="decimal" autocomplete="off"></label><button class="cj-ok">Entregar</button></form>
      <h3>Abiertas</h3>${lista.length ? lista.map(e => `<div class="cj-entrega" data-entrega="${esc(e.id)}">
        <p><b>${esc(e.persona)}</b> · ${esc(e.motivo)} · entregado ${eur(e.importe)}</p>
        ${e.facturas.length ? `<ul>${e.facturas.map(f => `<li>${esc(f.descripcion)}: <b>${eur(f.importe)}</b></li>`).join('')}</ul>` : '<p class="cj-vacio">Falta la factura.</p>'}
        <div class="cj-fila"><label class="cj-gris">Subir foto de la factura<input type="file" accept="image/*,application/pdf" data-subir hidden></label>
          <select class="cj-dato" data-elegir><option value="">Elegir una factura ya subida…</option>${E.libres.map(f => `<option value="${esc(f.file_id)}">${esc(f.descripcion)} · ${eur(f.importe)}</option>`).join('')}</select></div>
        <div class="cj-fila"><label class="cj-dato ancho"><small>O un ticket sin factura</small><input data-ticket autocomplete="off"></label><label class="cj-dato"><small>Importe del ticket</small><input data-ticket-importe inputmode="decimal"></label><button class="cj-gris" data-anadir>Añadir ticket</button></div>
        <div class="cj-fila fin">${dato(e.debe_devolver < 0 ? 'Gastó de más' : 'Debe devolver', eur(Math.abs(e.debe_devolver)), 'cj-total')}<label class="cj-dato"><small>Devuelve</small><input data-devuelto inputmode="decimal" value="${Math.max(0, e.debe_devolver).toFixed(2).replace('.', ',')}"></label><button class="cj-ok" data-cerrar>Recibir vuelta y cerrar</button></div></div>`).join('') : '<p class="cj-vacio">No hay entregas abiertas.</p>'}`;
  }
  function panelFianzas() {
    const c = S.calculo;
    let pedir = `<h3>Pedir devolución</h3><form id="cj-f-buscar" class="cj-fila"><label class="cj-dato"><small>Nº de proyecto</small><input id="cj-f-numero" inputmode="numeric" value="${c ? esc(c.numero) : ''}"></label><button class="cj-gris">Buscar</button></form>`;
    if (c && (c.fianza.estado !== '1' || !(c.fianza.importe > 0))) pedir += `<p class="cj-nota">El proyecto ${esc(c.numero)} no tiene una fianza pagada pendiente de devolver.</p>`;
    else if (c) pedir += `<div class="cj-fila">${dato('Cliente', esc(c.cliente))}${dato('Fianza cobrada', eur(c.fianza.importe))}${dato('Costes adicionales (con IVA)', eur(c.con_iva))}</div>
      ${c.costes.length ? `<ul>${c.costes.map(x => `<li>${esc(x.cantidad)} × ${esc(x.concepto)}: ${eur(x.importe)} + IVA</li>`).join('')}</ul>` : '<p class="cj-vacio">No hay costes adicionales en Rentman: se devuelve entera.</p>'}
      <form id="cj-fianza-nueva" class="cj-fila"><label class="cj-dato"><small>Se devuelve</small><input id="cj-f-importe" inputmode="decimal" value="${c.a_devolver.toFixed(2).replace('.', ',')}"></label><label class="cj-dato"><small>Cómo</small><select id="cj-f-metodo">${D.metodos.map(m => `<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label>
      <label class="cj-dato ancho"><small>Motivo si nos quedamos una parte</small><input id="cj-f-notas" value="${esc(c.costes.map(x => x.cantidad + ' × ' + x.concepto).join(', '))}"></label><button class="cj-ok">Pedir</button></form>`;
    return `${pedir}
      <h3>Pendientes</h3>${tabla(['Proyecto', 'Cliente', 'Se devuelve', 'Cómo', 'Pedida por', ''], F.solicitudes.map(s => `<tr><td>${esc(s.numero)}</td><td>${esc(s.cliente)}${s.notas ? `<br><small>${esc(s.notas)}</small>` : ''}</td><td>${eur(s.importe)}</td><td>${esc(s.metodo)}</td><td>${esc(s.por)}</td><td class="n">${s.autorizada
        ? `${/^TPV/i.test(s.metodo) ? `<input class="cj-op-dev" data-op="${esc(s.id)}" placeholder="Nº operación TPV" autocomplete="off"> ` : ''}<button class="cj-ok" data-devolver="${esc(s.id)}">Devuelta</button>` : F.puede_autorizar ? `<button class="cj-gris" data-autorizar="${esc(s.id)}">Autorizar</button>` : 'Falta autorizar'}</td></tr>`), 'No hay devoluciones pendientes.')}`;
  }
  const tabla = (cabeza, filas, vacio) => filas.length ? `<table><thead><tr>${cabeza.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table>` : `<p class="cj-vacio">${vacio}</p>`;

  const fecha = d => d.split('-').reverse().join('/');
  function panelBanco(lista, titulo, tipo) {
    const dias = {}, conOp = tipo === 'tpv', cols = conOp ? 6 : 5;
    lista.forEach(t => { dias[t.dia] = (dias[t.dia] || 0) + t.total; });
    const cifra = v => v ? eur(v) : '';
    const filas = [];
    lista.forEach((t, i) => {
      if (!i || lista[i - 1].dia !== t.dia) filas.push(`<tr class="cj-dia"><td colspan="${cols}">${fecha(t.dia)}</td><td class="n">${eur(dias[t.dia])}</td></tr>`);
      filas.push(`<tr><td>${esc(t.hora)}</td>${conOp ? `<td><b>${esc(t.operacion)}</b></td>` : ''}<td>${esc(t.numero)} · ${esc(t.cliente)}<br><small>${esc(t.quien)}</small></td><td>${cifra(t.cobro)}</td><td>${cifra(t.fianza)}</td><td class="menos">${cifra(t.devolucion)}</td><td class="n"><b>${eur(t.total)}</b></td></tr>`);
    });
    return `<section class="cj-panel"><div class="cj-fila"><h3>${titulo}</h3>${lista.length ? `<button class="cj-gris" data-excel="${tipo}">Descargar Excel</button>` : ''}</div>
      ${tabla(['Hora', ...(conOp ? ['Nº operación'] : []), 'Proyecto', 'Factura', 'Fianza', 'Devolución', 'Total en banco'], filas, 'No hay movimientos.')}</section>`;
  }
  // CSV con ; y coma decimal: Excel en español lo abre directamente
  function bajarBanco(tipo) {
    const n = v => String(v || 0).replace('.', ',');
    const t = v => '"' + String(v == null ? '' : v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
    const csv = ['Fecha;Hora;Nº operación;Proyecto;Cliente;Factura;Fianza;Devolución;Total;Quién',
      ...(tipo === 'tpv' ? D.tpv : D.transferencias).map(f => [fecha(f.dia), f.hora, t(f.operacion), t(f.numero), t(f.cliente), n(f.cobro), n(f.fianza), n(f.devolucion), n(f.total), t(f.quien)].join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = (tipo === 'tpv' ? 'tpv-' + S.caja : 'transferencias') + '.csv';
    a.click();
  }

  // Cobrar, entrada y salida se abren en una ventana encima; lo demás, en la propia pantalla
  const VENTANAS = { cobrar: 'Cobrar un proyecto', entrada: 'Meter dinero', salida: 'Sacar dinero' };
  function cerrarVentana() { Object.assign(S, { vista: '', proyecto: null, metodo: '', error: '', aviso: '' }); pintar(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && VENTANAS[S.vista] && aqui() && !S.ocupado) cerrarVentana(); });

  const avisos = () => `${S.error ? `<p class="cj-error">${esc(S.error)}</p>` : ''}${S.aviso ? `<p class="cj-aviso">${esc(S.aviso)}</p>` : ''}`;
  function pintar() {
    const sin = D.sin_factura;
    const ventana = VENTANAS[S.vista];
    const panel = S.vista === 'cobrar' ? panelCobrar() : !S.vista ? '' : S.vista === 'sinfactura'
      ? tabla(['Proyecto', 'Cliente', 'Forma', 'Quién', 'Importe'], sin.map(s => `<tr><td>${esc(s.numero_proyecto)}</td><td>${esc(s.cliente)}</td><td>${esc(s.metodo)}</td><td>${esc(s.usuario)}</td><td class="n">${eur(s.importe)}</td></tr>`), 'No hay cobros pendientes de facturar.')
      : S.vista === 'entregas' ? panelEntregas() : S.vista === 'fianzas' ? panelFianzas() : panelMovimiento(S.vista);
    $('content-body').innerHTML = `<div class="cj">
      ${D.cajas.length > 1 ? `<div class="cj-cajas">${D.cajas.map(c => `<button data-caja="${c}" class="${c === S.caja ? 'activo' : ''}">Caja ${c === 'monda' ? 'Monda' : 'Marbella'}</button>`).join('')}</div>` : ''}
      <div class="cj-botones"><div class="cj-saldo"><small>Efectivo en caja ${S.caja === 'monda' ? 'Monda' : 'Marbella'}</small><b>${eur(D.saldo)}</b></div>
        ${boton('cobrar', 'Cobrar', 'un proyecto', '#d9791c')}${boton('entrada', 'Entrada', 'meter dinero', '#2b8a57')}${boton('salida', 'Salida', 'sacar dinero', '#c83c32')}${boton('entregas', 'Compras', E.abiertas.filter(e => e.caja === S.caja).length + ' abiertas', '#3f6fd8')}${boton('fianzas', 'Fianzas', F.solicitudes.length + ' por devolver', '#1f8a8a')}${boton('sinfactura', 'Sin factura', sin.length + ' por facturar', '#7a55c7')}</div>
      ${ventana ? '' : avisos()}
      ${panel && !ventana ? `<section class="cj-panel">${panel}</section>` : ''}
      ${ventana ? `<div class="cj-fondo"><div class="cj-ventana" role="dialog" aria-modal="true" aria-label="${ventana}"><header><h3>${ventana}</h3><button type="button" class="cj-x" data-x aria-label="Cerrar">✕</button></header>${avisos()}${panel}</div></div>` : ''}
      <section class="cj-panel"><h3>Movimientos de efectivo de hoy</h3>${tabla(['Hora', 'Concepto', 'Quién', 'Importe'], D.movimientos.map(m => `<tr><td>${esc(m.hora)}</td><td>${esc(m.concepto)}</td><td>${esc(m.quien)}</td><td class="n ${m.importe < 0 ? 'menos' : 'mas'}">${eur(m.importe)}</td></tr>`), 'Todavía no hay movimientos hoy.')}</section>
      ${panelBanco(D.tpv || [], `TPV ${S.caja === 'monda' ? 'Monda' : 'Marbella'} (para cuadrar con el banco)`, 'tpv')}
      ${D.transferencias ? panelBanco(D.transferencias, 'Transferencias (para cuadrar con el banco)', 'transferencia') : ''}</div>`;
    enlazar();
  }

  // Ejecuta una acción sin permitir doble clic y vuelve a leer la caja
  async function hacer(fn, hecho) {
    if (S.ocupado) return;
    S.ocupado = true; S.error = ''; S.aviso = '';
    document.querySelectorAll('.cj-ok').forEach(b => b.disabled = true);
    try { await fn(); S.aviso = hecho; if (VENTANAS[S.vista]) S.vista = ''; S.proyecto = null; S.calculo = null; S.metodo = ''; }
    catch (e) { S.error = e.message; }
    S.ocupado = false;
    try { await cargar(); } catch (e) { S.error = S.error || e.message; }
    if (aqui()) pintar();
  }

  function enlazar() {
    const raiz = document.querySelector('.cj');
    const ir = async cambios => { Object.assign(S, cambios, { error: '', aviso: '' }); pintar(); };
    raiz.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => {
      ir({ vista: b.dataset.vista, proyecto: null, metodo: '' });
      const primero = document.querySelector('.cj-ventana input'); if (primero) primero.focus();
    });
    const x = raiz.querySelector('[data-x]');
    if (x) x.onclick = () => { if (!S.ocupado) cerrarVentana(); };
    raiz.querySelectorAll('[data-caja]').forEach(b => b.onclick = async () => { S.caja = b.dataset.caja; S.metodo = ''; await cargar(); ir({}); });
    // La forma de pago se marca sin repintar, para no perder el importe escrito
    raiz.querySelectorAll('[data-metodo]').forEach(b => b.onclick = () => { S.metodo = b.dataset.metodo; raiz.querySelectorAll('[data-metodo]').forEach(x => x.classList.toggle('activo', x === b)); verOps(); });
    const verOps = () => { if ($('cj-ops')) $('cj-ops').hidden = !/^tpv/.test(S.metodo); };
    verOps();
    const total = () => {
      if (!$('cj-total')) return;
      const a = leer($('cj-importe').value), b = $('cj-fianza') ? leer($('cj-fianza').value) : 0;
      $('cj-total').textContent = eur(a + b);
      $('cj-desglose').textContent = desglose(a, b);
    };
    if ($('cj-total')) { $('cj-importe').oninput = total; if ($('cj-fianza')) $('cj-fianza').oninput = total; }
    const buscar = $('cj-buscar');
    if (buscar) buscar.onsubmit = async e => {
      e.preventDefault();
      S.error = ''; S.aviso = ''; S.metodo = '';
      try { S.proyecto = await api('/api/caja-central/proyecto/' + encodeURIComponent($('cj-numero').value.trim())); }
      catch (err) { S.proyecto = null; S.error = err.message; }
      if (aqui()) pintar();
    };
    const cobrar = raiz.querySelector('[data-cobrar]');
    if (cobrar) ['cj-importe', 'cj-fianza'].forEach(id => $(id) && $(id).addEventListener('input', () => { delete cobrar.dataset.seguro; cobrar.textContent = 'Cobrar'; }));
    if (cobrar) cobrar.onclick = () => {
      if (!S.metodo) { S.error = 'Elige cómo paga'; const p = document.createElement('p'); p.className = 'cj-error'; p.textContent = S.error; if (!raiz.querySelector('.cj-error')) cobrar.parentNode.prepend(p); return; }
      const operacion = $('cj-op') ? $('cj-op').value.trim() : '';
      if (/^tpv/.test(S.metodo) && !operacion) { const e = raiz.querySelector('.cj-error') || cobrar.parentNode.insertBefore(Object.assign(document.createElement('p'), { className: 'cj-error' }), cobrar); e.textContent = 'Escribe el número de operación del TPV'; $('cj-op').focus(); return; }
      const importe = leer($('cj-importe').value), fianza_importe = $('cj-fianza') ? leer($('cj-fianza').value) : 0, fianza = fianza_importe > 0, numero = S.proyecto.numero;
      // Un pago no se puede borrar desde fuera de Rentman: se confirma en el propio botón
      if (cobrar.dataset.seguro !== '1') { cobrar.dataset.seguro = '1'; cobrar.textContent = `Confirmar ${eur(importe + fianza_importe)}`; return; }
      hacer(() => api('/api/caja-central/cobrar', { numero, metodo: S.metodo, importe, fianza, fianza_importe: fianza ? fianza_importe : undefined, operacion }), `Cobrado el proyecto ${numero}.`);
    };
    const nueva = $('cj-entrega');
    if (nueva) nueva.onsubmit = e => {
      e.preventDefault();
      const datos = { caja: S.caja, persona: $('cj-persona').value, motivo: $('cj-para').value, importe: leer($('cj-cuanto').value) };
      hacer(() => api('/api/caja-central/entregas', datos), 'Entrega apuntada.');
    };
    raiz.querySelectorAll('.cj-entrega').forEach(caja => {
      const entrega = caja.dataset.entrega, q = s => caja.querySelector(s);
      const vincular = d => api('/api/caja-central/entregas/factura', { entrega, ...d });
      q('[data-elegir]').onchange = e => { const fileId = e.target.value; if (fileId) hacer(() => vincular({ fileId }), 'Factura añadida.'); };
      q('[data-subir]').onchange = e => {
        const archivo = e.target.files[0];
        if (!archivo) return;
        q('[data-subir]').parentNode.firstChild.textContent = 'Leyendo la factura…';
        hacer(async () => {
          const d = await ORUMSubirFactura.subir(archivo, {});
          if (d.duplicada) throw new Error('Esa factura ya estaba subida: elígela en la lista');
          await ORUMSubirFactura.completar(d.fileId, 'Efectivo', d.matricula_sugerida);
          await vincular({ fileId: d.fileId });
        }, 'Factura subida y añadida.');
      };
      q('[data-anadir]').onclick = () => { const d = { descripcion: q('[data-ticket]').value, importe: leer(q('[data-ticket-importe]').value) }; hacer(() => vincular(d), 'Ticket añadido.'); };
      q('[data-cerrar]').onclick = () => { const devuelto = leer(q('[data-devuelto]').value); hacer(() => api('/api/caja-central/entregas/cerrar', { entrega, devuelto }), 'Entrega cerrada.'); };
    });
    const calc = $('cj-f-buscar');
    if (calc) calc.onsubmit = async e => {
      e.preventDefault();
      S.error = ''; S.aviso = '';
      try { S.calculo = await api('/api/caja-central/fianzas/calculo/' + encodeURIComponent($('cj-f-numero').value.trim())); }
      catch (err) { S.calculo = null; S.error = err.message; }
      if (aqui()) pintar();
    };
    const pide = $('cj-fianza-nueva');
    if (pide) pide.onsubmit = e => {
      e.preventDefault();
      const datos = { numero: S.calculo.numero, importe: leer($('cj-f-importe').value), metodo: $('cj-f-metodo').value, notas: $('cj-f-notas').value };
      hacer(() => api('/api/caja-central/fianzas', datos), 'Devolución pedida.');
    };
    raiz.querySelectorAll('[data-autorizar]').forEach(b => b.onclick = () => hacer(() => api('/api/caja-central/fianzas/autorizar', { id: b.dataset.autorizar }), 'Autorizada.'));
    raiz.querySelectorAll('[data-devolver]').forEach(b => b.onclick = () => {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Confirmar devuelta'; return; }
      const id = b.dataset.devolver, op = raiz.querySelector(`[data-op="${id}"]`), operacion = op ? op.value.trim() : '';
      hacer(() => api('/api/caja-central/fianzas/devolver', { id, operacion }), 'Fianza devuelta.');
    });
    raiz.querySelectorAll('[data-excel]').forEach(b => b.onclick = () => bajarBanco(b.dataset.excel));
    const mov = $('cj-mov');
    if (mov) mov.onsubmit = e => {
      e.preventDefault();
      const tipo = mov.dataset.tipo, datos = { tipo, caja: S.caja, importe: leer($('cj-importe').value), motivo: $('cj-motivo').value };
      hacer(() => api('/api/caja-central/movimiento', datos), tipo === 'entrada' ? 'Entrada apuntada.' : 'Salida apuntada.');
    };
  }

  window.cajaCentral = { abrir };
})();
