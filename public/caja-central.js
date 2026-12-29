// Caja dentro de ORUM Central (diseño de tres botones grandes, 29 dic 2026).
// Cobrar, entrada y salida en ventana encima; el resto en la propia pantalla.
(() => {
  const S = { devolver: '', pnc: false, caja: '', vista: '', buscando: false, busqueda: 0, reloj: 0, proyecto: null, calculo: null, metodo: '', aviso: '', error: '', ocupado: false };
  let D = null, E = null, F = null, C = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = v => (Number(v) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + '\u00a0€';
  const leer = t => { let s = String(t || '').replace(/[€\s]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return Number(s) || 0; };
  const $ = id => document.getElementById(id);
  const aqui = () => !!document.querySelector('#content-body .cj');

  async function api(url, body) {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'El servidor no ha respondido bien');
    return j;
  }
  // Lo último que se vio de cada caja se enseña al momento y se actualiza por detrás
  const guardado = {};
  let T = null, pedido = 0;
  const llave = (caja, pnc) => caja + (pnc ? '-pnc' : '');
  async function leerCaja(caja, pnc = S.pnc) {
    const q = new URLSearchParams({ ...(caja ? { caja } : {}), ...(pnc ? { pnc: '1' } : {}) }).toString();
    const d = await api('/api/caja-central/estado' + (q ? '?' + q : ''));
    // Quien no tiene caja (Contabilidad) no tiene compras ni fianzas
    const [e, f] = d.cajas.length && !pnc ? await Promise.all([api('/api/caja-central/entregas'), api('/api/caja-central/fianzas')]) : [{ abiertas: [], libres: [] }, { solicitudes: [] }];
    return (guardado[llave(d.caja, pnc)] = { D: d, E: e, F: f });
  }
  async function cargar() {
    const turno = ++pedido, datos = await leerCaja(S.caja);
    if (turno !== pedido) return; // ya se ha pedido otra cosa
    ({ D, E, F } = datos);
    S.caja = D.caja;
  }
  const cargarTransferencias = async () => { T = (await api('/api/caja-central/transferencias')).lista; };
  // Repinta solo si no se está escribiendo en una ventana o panel
  const repintar = () => { if (aqui() && !S.vista && !S.ocupado) pintar(); };
  async function refrescar() {
    try { await cargar(); S.error = ''; } catch (e) { S.error = e.message; }
    repintar();
    const otra = D.cajas.find(c => c !== D.caja);
    if (otra && !guardado[llave(otra, S.pnc)]) leerCaja(otra).catch(() => {});
  }
  async function abrir() {
    const body = $('content-body');
    marcarMenuActivo('menu-item-caja');
    if ($('content-title')) $('content-title').textContent = 'Caja';
    if ($('last-update-text')) $('last-update-text').textContent = '';
    quitarCapa();
    Object.assign(S, { devolver: '', seccion: '', vista: '', proyecto: null, calculo: null, aviso: '', error: '' });
    S.pnc = false;
    if (guardado[S.caja] && guardado[S.caja].D.cajas.length) {
      ({ D, E, F } = guardado[S.caja]);
      pintar();
      return refrescar();
    }
    body.innerHTML = '<p class="loading-text">Abriendo la caja...</p>';
    H = null;
    try { await cargar(); if (!D.cajas.length) await cargarHistorico(); } catch (e) { body.innerHTML = `<p class="loading-text">${esc(e.message)}</p>`; return; }
    pintar();
    const otra = D.cajas.find(c => c !== D.caja);
    if (otra) leerCaja(otra).catch(() => {});
  }

  const ico = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    cobrar: ico('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),
    entrada: ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v10M8 13l4 4 4-4"/>'),
    salida: ico('<circle cx="12" cy="12" r="9"/><path d="M12 17V7M8 11l4-4 4 4"/>'),
    entregas: ico('<path d="M3 4h2.5l2 11h10l2.5-8H6.5"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>'),
    fianzas: ico('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>'),
    sinfactura: ico('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v4M12 18h.01"/>'),
    banco: ico('<path d="M3 9l9-5 9 5M5 10v7M10 10v7M14 10v7M19 10v7M3 20h18"/>'),
    efectivo: ico('<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>'),
    corregir: ico('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
    cierre: ico('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m3 8 9 7 9-7"/>'),
    lupa: ico('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
    ok: ico('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    x: ico('<path d="M6 6l12 12M18 6 6 18"/>')
  };
  const chip = (k, tono = k) => `<span class="cj-chip t-${tono}">${I[k]}</span>`;
  const grande = (k, t) => `<button type="button" class="cj-grande t-${k} ${S.vista === k ? 'activo' : ''}" data-vista="${k}">${I[k]}<span>${t}</span></button>`;
  const peque = (k, t, sub) => `<button type="button" class="cj-peque ${S.vista === k ? 'activo' : ''}" data-vista="${k}">${chip(k)}<span><b>${t}</b><small>${sub}</small></span></button>`;
  const campoProyecto = (id, valor) => `<label class="cj-dato cj-numero">${I.lupa}<span><small>Nº de proyecto</small><input id="${id}" inputmode="numeric" autocomplete="off" value="${esc(valor)}"></span></label>`;
  const dato = (t, v, clase = '') => `<div class="cj-dato ${clase}"><small>${t}</small>${v}</div>`;

  const desglose = (factura, fianza) => `Factura ${eur(factura)} + Fianza ${eur(fianza)}`;
  // Ventana de cobrar: a la izquierda qué se cobra, a la derecha cómo paga.
  // El buscador no se repinta: se busca solo mientras se escribe.
  function izquierdaCobrar() {
    const p = S.proyecto;
    if (!p) return `<p class="cj-vacio">${S.buscando ? 'Buscando…' : 'Escribe el número y aparece solo.'}</p>`;
    if (S.pnc && p.tipo !== 'pnc') return `<p class="cj-vacio">El proyecto ${esc(p.numero)} no es PNC. Quita el selector PNC para cobrarlo.</p>`;
    const fianza = ['0', '3'].includes(p.fianza.estado);
    const nota = p.tipo === 'pnc' ? 'No confirmado.' : p.tipo === 'sin_factura'
      ? (p.ya_cobrado_sin_factura ? `Ya se cobraron ${eur(p.ya_cobrado_sin_factura)} y está pendiente de factura.` : 'Aún no tiene factura: queda pendiente de facturar.')
      : (p.facturas.length ? 'Factura ' + p.facturas.map(f => f.numero).join(', ') : 'La factura ya está cobrada en Rentman.');
    const sugerido = p.ya_cobrado_sin_factura ? 0 : p.importe;
    const retenida = (F.retenidas || []).find(r => r.numero === String(p.numero));
    return `${retenida ? `<p class="cj-error">Hay ${eur(retenida.importe)} de fianza retenida: págalo en Fianzas, no lo cobres otra vez.</p>` : ''}<p class="cj-cliente"><b>${esc(p.cliente)}</b>${p.nombre ? ' · ' + esc(p.nombre) : ''}</p><p class="cj-nota">${esc(nota)}</p>
      <label class="cj-dato"><small>Importe</small><input id="cj-importe" inputmode="decimal" value="${sugerido.toFixed(2).replace('.', ',')}"></label>
      ${fianza ? `<label class="cj-dato"><small>Fianza (0 = no se cobra)</small><input id="cj-fianza" inputmode="decimal" value="${p.fianza.importe.toFixed(2).replace('.', ',')}"></label>` : dato('Fianza', p.fianza.importe > 0 ? (p.fianza.estado === '2' ? 'Devuelta' : 'Ya pagada') : 'Sin fianza')}
      <div class="cj-suma"><small>Total a cobrar</small><b id="cj-total">${eur(sugerido + (fianza ? p.fianza.importe : 0))}</b><small id="cj-desglose">${desglose(sugerido, fianza ? p.fianza.importe : 0)}</small></div>`;
  }
  const metodosCobro = () => D.metodos.filter(m => !m.caja || m.caja === S.caja);
  const tipoMetodo = id => id.startsWith('tpv') ? 'cobrar' : id.startsWith('efectivo') ? 'efectivo' : 'banco';
  function panelCobrar() {
    return `<div class="cj-dos"><div class="cj-izq">${campoProyecto('cj-numero', S.proyecto ? S.proyecto.numero : '')}<div id="cj-datos">${izquierdaCobrar()}</div></div>
      <div class="cj-der"><h4>¿Cómo paga?</h4><div class="cj-pagos">${metodosCobro().map(m => `<button type="button" class="cj-metodo ${S.metodo === m.id ? 'activo' : ''}" data-metodo="${m.id}">${I[tipoMetodo(m.id)]}<span>${m.id.startsWith('tpv') ? 'TPV' : m.id.startsWith('efectivo') ? 'Efectivo' : 'Transferencia'}</span></button>`).join('')}</div>
      <label class="cj-dato" id="cj-ops" hidden><small>Nº de operación del TPV</small><input id="cj-op" autocomplete="off"></label>
      <div id="cj-falta"></div><div class="cj-hueco"></div>
      <button type="button" class="cj-ok cj-ancho" data-cobrar>${I.ok}<span>Cobrar</span></button></div></div>`;
  }
  const panelMovimiento = tipo => `<form id="cj-mov" class="cj-columna" data-tipo="${tipo}"><label class="cj-dato cj-cifra"><small>Importe que ${tipo === 'entrada' ? 'entra' : 'sale'}</small><input id="cj-importe" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
    <label class="cj-dato"><small>Motivo (obligatorio)</small><input id="cj-motivo" autocomplete="off"></label><button class="cj-ok cj-ancho ${tipo}" ${S.ocupado ? 'disabled' : ''}>${I.ok}<span>Apuntar ${tipo}</span></button></form>`;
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
  function resultadoFianza() {
    const c = S.calculo;
    if (!c) return '';
    if (c.fianza.estado !== '1' || !(c.fianza.importe > 0)) return `<p class="cj-nota">El proyecto ${esc(c.numero)} no tiene una fianza pagada pendiente de devolver.</p>`;
    return `<div class="cj-fila">${dato('Cliente', esc(c.cliente))}${dato('Fianza cobrada', eur(c.fianza.importe))}${dato('Costes adicionales (con IVA)', eur(c.con_iva))}</div>
      ${c.costes.length ? `<ul>${c.costes.map(x => `<li>${esc(x.cantidad)} × ${esc(x.concepto)}: ${eur(x.importe)} + IVA</li>`).join('')}</ul>` : '<p class="cj-vacio">No hay costes adicionales en Rentman: se devuelve entera.</p>'}
      <form id="cj-fianza-nueva" class="cj-fila"><label class="cj-dato"><small>Se devuelve</small><input id="cj-f-importe" inputmode="decimal" value="${c.a_devolver.toFixed(2).replace('.', ',')}"></label><label class="cj-dato"><small>Cómo</small><select id="cj-f-metodo">${metodosCobro().map(m => `<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select></label>
      <label class="cj-dato ancho"><small>Motivo si nos quedamos una parte</small><input id="cj-f-notas" value="${esc(c.costes.map(x => x.cantidad + ' × ' + x.concepto).join(', '))}"></label><button class="cj-ok">Pedir</button></form>`;
  }
  let L = null, K = null;
  const cargarFianzas = async () => { L = (await api('/api/caja-central/fianzas/lista')).lista; };
  const cargarCorrecciones = async () => { K = await api('/api/caja-central/correcciones'); };
  const ESTADOS = [['1', 'Por devolver'], ['pedidas', 'Pedidas'], ['retenidas', 'Retenidas'], ['curso', 'Sin terminar'], ['0', 'Por cobrar'], ['2', 'Devueltas'], ['', 'Todas']];
  function listadoFianzas() {
    if (!L) return '<p class="cj-vacio">Cargando…</p>';
    const q = sinTildes(S.buscaFianza).trim(), estado = S.estadoFianza === undefined ? '1' : S.estadoFianza;
    const busca = f => !q || sinTildes(f.numero + ' ' + f.cliente).includes(q);
    const retenidas = F.retenidas || [], pedidas = F.solicitudes || [];
    const cuantas = k => k === 'pedidas' ? pedidas.length : k === 'retenidas' ? retenidas.length : L.filter(f => !k || f.estado === k).length;
    const nombreEstado = Object.fromEntries(ESTADOS);
    const barra = `<div class="cj-filtros"><div class="cj-chips">${ESTADOS.map(([k, t]) => `<button type="button" class="${k === estado ? 'activo' : ''}" data-estado="${k}">${t}<b>${cuantas(k)}</b></button>`).join('')}</div>
      <label class="cj-lupa">${I.lupa}<input id="cj-busca-fianza" value="${esc(S.buscaFianza || '')}" placeholder="Buscar proyecto o cliente" autocomplete="off"></label></div>`;
    if (estado === 'retenidas') return barra + tabla(['Proyecto', 'Cliente', 'Retenido', 'Cobrada en', ''], retenidas.filter(busca).map(r => `<tr><td><b>${esc(r.numero)}</b></td><td>${esc(r.cliente)}</td><td>${eur(r.importe)}</td><td>${esc(r.forma)}</td><td class="n"><button type="button" class="cj-ok" data-pagar-fianza="${esc(r.numero)}">Pagar con la fianza</button></td></tr>`), 'No hay fianzas retenidas pendientes de facturar.');
    if (estado === 'pedidas') return barra + tabla(['Proyecto', 'Cliente', 'Se devuelve', 'Cómo', 'Pedida por', ''], pedidas.filter(busca).map(s => `<tr><td><b>${esc(s.numero)}</b></td><td>${esc(s.cliente)}${s.notas ? `<small>${esc(s.notas)}</small>` : ''}</td><td>${eur(s.importe)}</td><td>${esc(s.metodo)}</td><td>${esc(s.por)}</td><td class="n">${s.autorizada
      ? `${/^TPV/i.test(s.metodo) ? `<input class="cj-op-dev" data-op="${esc(s.id)}" placeholder="Nº operación TPV" autocomplete="off"> ` : ''}<button class="cj-ok" data-devolver="${esc(s.id)}">Devuelta</button>` : F.puede_autorizar ? `<button class="cj-gris" data-autorizar="${esc(s.id)}">Autorizar</button>` : 'Falta autorizar'}${D.puede_anular ? ` <input class="cj-op-dev" data-motivo-fianza="${esc(s.id)}" placeholder="Motivo" hidden> <button type="button" class="cj-gris" data-anular-fianza="${esc(s.id)}">Anular</button>` : ''}</td></tr>`), 'No hay devoluciones pedidas.');
    const lista = L.filter(f => (!estado || f.estado === estado) && busca(f)), ya = new Set(pedidas.map(s => String(s.numero)));
    return barra + tabla(['Proyecto', 'Cliente', 'Fianza', 'Cómo pagó', 'Estado', 'Devuelto', ''], lista.slice(0, 100).map(f => `<tr><td><b>${esc(f.numero)}</b></td><td>${esc(f.cliente)}</td><td>${eur(f.importe)}</td><td>${esc(f.forma) || '—'}</td><td>${nombreEstado[f.estado]}</td><td>${f.estado === '2' ? eur(f.devuelto) : '—'}</td><td class="n">${f.estado !== '1' ? '' : ya.has(f.numero) ? 'Pedida' : `<button type="button" class="cj-gris" data-devolucion="${esc(f.numero)}">Devolver</button>`}</td></tr>`), 'No hay fianzas aquí.')
      + (lista.length > 100 ? '<p class="cj-nota">Se ven las 100 más recientes: busca para ver las demás.</p>' : '');
  }
  function panelCorregir() {
    if (!K) return '<p class="cj-vacio">Cargando…</p>';
    const q = sinTildes(S.buscaMov).trim();
    const lista = K.filas.filter(f => !q || sinTildes(f.que + ' ' + f.quien).includes(q)).slice(0, 80);
    const accion = f => f.tipo === 'forma'
      ? `<select class="cj-forma" data-forma="${esc(f.id)}"><option value="">Cambiar a…</option>${D.metodos.filter(m => m.id !== f.metodo).map(m => `<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select>`
      : K.puede_anular ? `<button type="button" class="cj-gris" data-anular="${esc(f.id)}" data-tipo="${f.tipo}">Anular</button>` : '';
    return `<h3>Corregir</h3><div class="cj-fila cj-filtro"><label class="cj-dato ancho"><small>Motivo (obligatorio)</small><input id="cj-motivo-corr" value="${esc(S.motivo || '')}" autocomplete="off"></label><label class="cj-dato"><small>Nº operación (si cambias a TPV)</small><input id="cj-op-corr" autocomplete="off"></label><label class="cj-dato"><small>Buscar</small><input id="cj-busca-mov" value="${esc(S.buscaMov || '')}" autocomplete="off"></label></div>
      ${tabla(['Fecha', 'Movimiento', 'Caja', 'Quién', 'Importe', ''], lista.map(f => `<tr><td>${fecha(f.dia)}</td><td>${esc(f.que)}${f.metodo ? `<small>${esc((D.metodos.find(m => m.id === f.metodo) || {}).nombre || f.metodo)}</small>` : ''}</td><td>${f.caja ? (f.caja === 'monda' ? 'Monda' : 'Marbella') : 'Banco'}</td><td>${esc(f.quien)}</td><td>${eur(f.importe)}</td><td class="n">${accion(f)}</td></tr>`), 'No hay movimientos de los últimos 30 días.')}
      <h3>Registro de correcciones</h3>${tabla(['Cuándo', 'Quién', 'Qué', 'Importe', 'Motivo'], K.registro.map(r => `<tr><td>${esc(r.cuando)}</td><td>${esc(r.quien)}</td><td>${esc(r.que)}<small>${r.despues ? `${esc(r.antes)} → ${esc(r.despues)}` : 'Anulado'}</small></td><td>${eur(r.importe)}</td><td>${esc(r.motivo)}</td></tr>`), 'Todavía no se ha corregido nada.')}`;
  }
  const ir = async cambios => { Object.assign(S, cambios, { error: '', aviso: '' }); pintar(); };
  // Repinta sin perder el cursor del buscador
  function buscarEn(id, clave) {
    const i = $(id);
    if (i) i.oninput = () => { S[clave] = i.value; const pos = i.selectionStart; pintar(); $(id).focus(); $(id).setSelectionRange(pos, pos); };
  }
  function enlazarListados(raiz) {
    buscarEn('cj-busca-fianza', 'buscaFianza'); buscarEn('cj-busca-mov', 'buscaMov'); buscarEn('cj-busca-archivo', 'buscaArchivo');
    raiz.querySelectorAll('[data-archivo]').forEach(b => b.onclick = () => { A = null; ir({ archivo: b.dataset.archivo, buscaArchivo: '' }); cargarArchivo(); });
    raiz.querySelectorAll('[data-caja-archivo]').forEach(b => b.onclick = () => ir({ cajaArchivo: b.dataset.cajaArchivo }));
    if ($('cj-archivo-mes')) $('cj-archivo-mes').onchange = e => { const mes = e.target.value; if (mes) { A = null; pintar(); cargarArchivo(mes); } };
    if ($('cj-motivo-corr')) $('cj-motivo-corr').oninput = e => { S.motivo = e.target.value; };
    raiz.querySelectorAll('[data-estado]').forEach(b => b.onclick = () => ir({ estadoFianza: b.dataset.estado }));
    raiz.querySelectorAll('[data-pagar-fianza]').forEach(b => b.onclick = () => {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Confirmar pago'; return; }
      hacer(() => api('/api/caja-central/fianzas/pagar', { numero: b.dataset.pagarFianza }), 'Factura pagada con la fianza.');
    });
    raiz.querySelectorAll('[data-devolucion]').forEach(b => b.onclick = async () => {
      const numero = b.dataset.devolucion;
      Object.assign(S, { devolver: numero, calculo: null, error: '', aviso: '' }); pintar();
      let c = null, error = '';
      try { c = await api('/api/caja-central/fianzas/calculo/' + encodeURIComponent(numero)); } catch (e) { error = e.message; }
      if (S.devolver !== numero) return;
      S.calculo = c; S.error = error; pintar();
    });
    const corregir = datos => hacer(async () => { await api('/api/caja-central/correcciones', { ...datos, motivo: S.motivo }); S.motivo = ''; }, 'Corregido y apuntado en el registro.');
    raiz.querySelectorAll('[data-anular]').forEach(b => b.onclick = () => {
      if (!String(S.motivo || '').trim()) { S.error = 'Escribe primero el motivo'; pintar(); return; }
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Confirmar'; return; }
      corregir({ tipo: b.dataset.tipo, id: b.dataset.anular });
    });
    raiz.querySelectorAll('[data-forma]').forEach(sel => sel.onchange = () => {
      if (!sel.value) return;
      corregir({ tipo: 'forma', id: sel.dataset.forma, metodo: sel.value, operacion: $('cj-op-corr').value });
    });
    raiz.querySelectorAll('[data-anular-fianza]').forEach(b => b.onclick = () => {
      const motivo = raiz.querySelector(`[data-motivo-fianza="${b.dataset.anularFianza}"]`);
      if (!motivo.value.trim()) { motivo.hidden = false; motivo.focus(); return; }
      hacer(() => api('/api/caja-central/fianzas/anular', { id: b.dataset.anularFianza, motivo: motivo.value }), 'Solicitud anulada y apuntada en el registro.');
    });
  }
  function panelFianzas() { return listadoFianzas(); }
  function ventanaDevolver() {
    return `<div class="cj-ventana" role="dialog" aria-modal="true" aria-label="Devolver fianza"><header>${chip('fianzas')}<h3>Devolver fianza · ${esc(S.devolver)}</h3><button type="button" class="cj-x" data-x aria-label="Cerrar">${I.x}</button></header>${avisos()}${S.calculo ? resultadoFianza() : S.error ? '' : '<p class="cj-vacio">Calculando…</p>'}</div>`;
  }
  const tabla = (cabeza, filas, vacio) => filas.length ? `<table><thead><tr>${cabeza.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table>` : `<p class="cj-vacio">${vacio}</p>`;

  const fecha = d => d.split('-').reverse().join('/');
  // Las transferencias se ven por meses, o buscando en todo el histórico
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const meses = () => [...new Set((T || []).map(t => t.dia.slice(0, 7)))];
  const sinTildes = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function filtradas() {
    const q = sinTildes(S.buscar).trim(), mes = S.mes === undefined ? meses()[0] : S.mes;
    return (T || []).filter(t => q ? sinTildes([t.numero, t.cliente, ...(t.facturas || []), String(t.total).replace('.', ',')].join(' ')).includes(q) : !mes || t.dia.startsWith(mes));
  }
  function seccionTransferencias() {
    if (!T) return `${avisos()}<section class="cj-panel"><p class="cj-vacio">Cargando…</p></section>`;
    const mes = S.mes === undefined ? meses()[0] : S.mes, lista = filtradas();
    const pend = D.sin_factura.filter(s => s.metodo === 'transferencia');
    return `<div class="cj-saldo"><small>${S.buscar ? 'Encontrado' : mes ? `Transferencias de ${MESES[mes.slice(5) - 1]} ${mes.slice(0, 4)}` : 'Todas las transferencias'}</small><b>${eur(lista.reduce((t, x) => t + x.total, 0))}</b></div>
      <div class="cj-fila cj-filtro"><label class="cj-dato"><small>Mes</small><select id="cj-mes"><option value="">Todo</option>${meses().map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${MESES[m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select></label>
      <label class="cj-dato ancho"><small>Buscar proyecto, cliente, factura o importe</small><input id="cj-buscar" value="${esc(S.buscar || '')}" autocomplete="off"></label></div>
      ${avisos()}${panelBanco(lista, 'Transferencias', 'transferencia')}
      ${pend.length ? `<section class="cj-panel"><h3>Sin factura todavía</h3>${tabla(['Proyecto', 'Cliente', 'Quién', 'Importe'], pend.map(s => `<tr><td>${esc(s.numero_proyecto)}</td><td>${esc(s.cliente)}</td><td>${esc(s.usuario)}</td><td class="n">${eur(s.importe)}</td></tr>`), '')}</section>` : ''}`;
  }
  function panelBanco(lista, titulo, tipo) {
    const dias = {}, conOp = tipo === 'tpv', cols = conOp ? 6 : 5;
    lista.forEach(t => { dias[t.dia] = (dias[t.dia] || 0) + t.total; });
    const cifra = v => v ? eur(v) : '';
    const filas = [];
    lista.forEach((t, i) => {
      if (!i || lista[i - 1].dia !== t.dia) filas.push(`<tr class="cj-dia"><td colspan="${cols}">${fecha(t.dia)}</td><td class="n">${eur(dias[t.dia])}</td></tr>`);
      filas.push(`<tr><td>${esc(t.hora)}</td>${conOp ? `<td><b>${esc(t.operacion)}</b></td>` : ''}<td>${esc([t.numero, t.cliente].filter(Boolean).join(' · '))}<br><small>${esc([(t.facturas || []).join(', '), t.quien].filter(Boolean).join(' · '))}</small></td><td>${cifra(t.cobro)}</td><td>${cifra(t.fianza)}${t.aplicada ? `<small>${eur(t.aplicada)} aplicada de fianza</small>` : ''}</td><td class="menos">${cifra(t.devolucion)}</td><td class="n"><b>${eur(t.total)}</b></td></tr>`);
    });
    return `<section class="cj-panel"><div class="cj-fila"><h3>${titulo}</h3>${lista.length ? `<button class="cj-gris" data-excel="${tipo}">Descargar Excel</button>` : ''}</div>
      ${tabla(['Hora', ...(conOp ? ['Nº operación'] : []), 'Proyecto', 'Factura', 'Fianza', 'Devolución', 'Total en banco'], filas, 'No hay movimientos.')}</section>`;
  }
  // CSV con ; y coma decimal: Excel en español lo abre directamente
  function bajarBanco(tipo) {
    const n = v => String(v || 0).replace('.', ',');
    const t = v => '"' + String(v == null ? '' : v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
    const csv = ['Fecha;Hora;Nº operación;Proyecto;Cliente;Nº factura;Factura;Fianza;Fianza aplicada;Devolución;Total;Quién',
      ...(tipo === 'tpv' ? D.tpv : filtradas()).map(f => [fecha(f.dia), f.hora, t(f.operacion), t(f.numero), t(f.cliente), t((f.facturas || []).join(', ')), n(f.cobro), n(f.fianza), n(f.aplicada), n(f.devolucion), n(f.total), t(f.quien)].join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = (tipo === 'tpv' ? 'tpv-' + S.caja : 'transferencias') + '.csv';
    a.click();
  }

  // ── Cierre por sobres ──
  const coma = v => v === undefined || v === null || v === '' ? '' : Number(v).toFixed(2).replace('.', ',');
  async function cargarSobres(desde, hasta) {
    const q = new URLSearchParams({ caja: S.caja, ...(S.pnc ? { pnc: '1' } : {}) });
    if (desde) q.set('desde', desde);
    if (hasta) q.set('hasta', hasta);
    C = await api('/api/caja-central/sobres?' + q);
  }
  function panelCierre() {
    if (!C) return '<p class="cj-vacio">Cargando…</p>';
    const fila = f => `<tr data-fila="${esc(f.clave)}"><td><b>${esc(f.numero || '—')}</b></td><td>${esc(f.cliente)}${f.sin_factura ? '<small>Sin factura: queda para el siguiente cierre</small>' : f.cobrado < 0 ? '<small>Devolución en efectivo</small>' : ''}</td>
      <td class="r">${f.valor === null ? '—' : eur(f.valor)}</td>${S.pnc ? '' : `<td class="r">${eur(f.facturado)}</td>`}<td class="r ${f.cobrado < 0 ? 'menos' : ''}">${eur(f.cobrado)}</td>
      <td class="r">${f.sin_factura || f.cobrado <= 0 ? '—' : `<input class="cj-sobre" inputmode="decimal" autocomplete="off" data-sobre="${esc(f.clave)}" value="${coma(C.contados[f.clave])}">`}</td><td class="r" data-dif>—</td></tr>`;
    return `<div class="cj-fila"><label class="cj-dato cj-fecha"><small>Desde</small><input type="date" id="cj-desde" value="${C.desde}"></label><label class="cj-dato cj-fecha"><small>Hasta</small><input type="date" id="cj-hasta" value="${C.hasta}"></label></div>
      <div class="cj-resumen"><div><small>Debería haber</small><b id="cj-debe"></b></div><div><small>Contado en sobres</small><b id="cj-contado"></b></div><div><small>Diferencia</small><b id="cj-difer"></b></div><div><small>Sobres por contar</small><b id="cj-quedan"></b></div></div>
      ${tabla(['Proyecto', 'Cliente', 'Valor total', ...(S.pnc ? ['Cobrado'] : ['Facturado', 'Cobrado efectivo']), 'En el sobre', 'Diferencia'], C.filas.map(fila), 'No hay efectivo pendiente de entregar en esas fechas.')}
      ${C.filas.some(f => !f.sin_factura) ? `<div class="cj-fila fin cj-pie"><label class="cj-dato"><small>Quién entrega</small><input id="cj-entrega-quien" autocomplete="off"></label><button type="button" class="cj-gris" data-guardar-sobres>Guardar y seguir luego</button><button type="button" class="cj-ok" data-cerrar-sobres>Cerrar caja e imprimir</button></div>` : ''}
      `;
  }
  // Lo cobrado en efectivo que todavía no se ha entregado
  function sinEntregar() {
    const l = D.sin_entregar || [];
    return `<section class="cj-panel"><div class="cj-fila"><h3>Sin entregar</h3><strong>${eur(l.reduce((t, f) => t + f.cobrado, 0))}</strong></div>
      ${tabla(['Proyecto', 'Cliente', 'Importe'], l.map(f => `<tr><td><b>${esc(f.numero || '—')}</b></td><td>${esc(f.cliente)}${f.sin_factura ? '<small>Sin factura</small>' : ''}</td><td class="n ${f.cobrado < 0 ? 'menos' : ''}">${eur(f.cobrado)}</td></tr>`), 'Todo entregado.')}</section>`;
  }
  let H = null, A = null;
  async function cargarHistorico() { H = await api('/api/caja-central/historico'); }
  // Por recibir (Ana y Sergio) e Histórico (María y Sergio) salen de las mismas entregas
  function panelArchivo() {
    if (!A || A.tipo !== S.archivo) return '<p class="cj-vacio">Cargando…</p>';
    const q = sinTildes(S.buscaArchivo).trim(), nombreCaja = c => c === 'monda' ? 'Monda' : c === 'marbella' ? 'Marbella' : '—';
    const filas = A.filas.filter(f => (!S.cajaArchivo || f.caja === S.cajaArchivo) && (!q || sinTildes([f.que, f.cliente, f.factura, f.quien, f.tipo, f.forma, ...(f.retiradas || []).map(r => r.que)].join(' ')).includes(q)));
    const barra = `<div class="cj-filtros">${S.archivo === 'movimientos' ? `<label class="cj-lupa cj-mes"><input type="month" id="cj-archivo-mes" value="${esc(A.mes)}"></label>` : ''}<div class="cj-chips">${[['', 'Todas'], ['monda', 'Monda'], ['marbella', 'Marbella']].map(([k, t]) => `<button type="button" class="${(S.cajaArchivo || '') === k ? 'activo' : ''}" data-caja-archivo="${k}">${t}</button>`).join('')}</div>
      <label class="cj-lupa">${I.lupa}<input id="cj-busca-archivo" value="${esc(S.buscaArchivo || '')}" placeholder="Buscar" autocomplete="off"></label></div>`;
    const corte = filas.length > 300 ? '<p class="cj-nota">Se ven las 300 más recientes: busca para ver las demás.</p>' : '', ver = filas.slice(0, 300);
    if (S.archivo === 'cierres') return barra + tabla(['Fecha', 'Caja', 'Periodo', 'Cerró', 'Efectivo', 'TPV', 'Saldo anterior', 'Saldo final'], ver.map(f => `<tr><td>${fecha(f.dia)}</td><td>${nombreCaja(f.caja)}</td><td>${fecha(f.desde)} a ${fecha(f.hasta)}${f.retiradas.length ? `<details><summary>${f.retiradas.length} apunte${f.retiradas.length === 1 ? '' : 's'}</summary>${f.retiradas.map(r => `<small>${esc(r.que)} · ${esc(r.quien)} · ${eur(r.importe)}</small>`).join('')}</details>` : ''}</td><td>${esc(f.quien)}</td><td>${eur(f.efectivo)}</td><td>${eur(f.tpv)}</td><td>${eur(f.anterior)}</td><td class="n">${eur(f.final)}</td></tr>`), 'No hay cierres.') + corte;
    if (S.archivo === 'ana') return barra + tabla(['Recibido', 'Caja', 'Factura', 'Cliente', 'Quién', 'Importe'], ver.map(f => `<tr><td>${fecha(f.dia)}</td><td>${nombreCaja(f.caja)}</td><td>${esc(f.factura)}</td><td>${esc(f.cliente)}</td><td>${esc(f.quien)}</td><td class="n">${eur(f.importe)}</td></tr>`), 'No hay nada apuntado.') + corte;
    return barra + tabla(['Fecha', 'Caja', 'Tipo', 'Concepto', 'Forma', 'Quién', 'Importe'], ver.map(f => `<tr><td>${fecha(f.dia)}</td><td>${nombreCaja(f.caja)}</td><td>${esc(f.tipo)}</td><td>${esc(f.que)}</td><td>${esc(f.forma) || '—'}</td><td>${esc(f.quien)}</td><td class="n">${eur(f.importe)}</td></tr>`), 'No hay movimientos ese mes.') + corte;
  }
  async function cargarArchivo(mes) {
    const tipo = S.archivo;
    if (!tipo) return;
    try {
      const r = await api(`/api/caja-central/archivo?tipo=${tipo}${mes ? '&mes=' + mes : ''}`);
      if (S.archivo !== tipo) return;
      A = { ...r, tipo }; S.error = '';
    } catch (e) { S.error = e.message; }
    if (aqui() && S.seccion === 'historico') pintar();
  }
  function seccionEntregas(porRecibir) {
    if (!H) return `${avisos()}<section class="cj-panel"><p class="cj-vacio">Cargando…</p></section>`;
    const lista = H.entregas.map((c, i) => ({ c, i })).filter(x => porRecibir ? !x.c.confirmado : x.c.confirmado);
    const cuando = m => `${esc(m.por)} · ${fecha(m.dia)}${m.hora ? ' · ' + m.hora : ''}`;
    const marca = (m, texto) => m ? `<span class="mas">${texto}</span><small>${cuando(m)}</small>` : '';
    const nombreCaja = c => (c.caja === 'monda' ? 'Monda' : 'Marbella') + (c.pnc ? ' · PNC' : '');
    const hechas = c => c.lineas.filter(l => l.recibido).length;
    const sobra = c => c.diferencia ? `${c.diferencia > 0 ? 'Sobró' : 'Faltó'} ${eur(Math.abs(c.diferencia))}` : '';
    if (porRecibir) {
      const falta = lista.reduce((t, x) => t + x.c.total, 0);
      return `<div class="cj-saldo"><small>Por recibir</small><b>${eur(falta)}</b></div>${avisos()}${lista.length ? lista.map(({ c, i }) => `<section class="cj-panel">
        <div class="cj-cabe"><div><h3>Caja ${nombreCaja(c)} · ${fecha(c.fecha)}</h3><small>${esc([`Entrega ${c.entrega || c.cerrado_por}`, `total ${eur(c.total)}`, sobra(c), `${hechas(c)} de ${c.lineas.length} con OK`].filter(Boolean).join(' · '))}</small></div>
          <div class="cj-acciones">${marca(c.verificado, 'Verificado')}${H.verifica && !c.verificado ? `<button type="button" class="cj-ok" data-verificar="${c.id}">Verificado</button>` : ''}</div></div>
        ${tabla(['Proyecto', 'Factura', 'Cliente', 'Importe', 'Ana'], c.lineas.map((l, n) => `<tr><td><b>${esc(l.numero)}</b></td><td>${esc(l.facturas) || '—'}</td><td>${esc(l.cliente)}</td><td>${eur(l.importe)}</td><td class="n">${l.recibido ? marca(l.recibido, '✓ OK') : H.recibe ? `<button type="button" class="cj-ok" data-recibir="${c.id}" data-linea="${n}">OK</button>` : 'Pendiente'}</td></tr>`).concat(`<tr class="cj-total"><td colspan="3">Total de la entrega</td><td>${eur(c.total)}</td><td class="n">Con OK: ${eur(c.lineas.reduce((t, l) => t + (l.recibido ? l.importe : 0), 0))}</td></tr>`), '')}${H.recibe ? `<div class="cj-fila fin cj-pie"><button type="button" class="cj-ok" data-confirmar="${c.id}" ${hechas(c) < c.lineas.length ? 'disabled' : ''}>Confirmar total ${eur(c.total)}</button></div>` : hechas(c) === c.lineas.length ? '<p class="cj-vacio">Falta que Ana confirme el total.</p>' : ''}</section>`).join('') : '<section class="cj-panel"><p class="cj-vacio">No hay nada por recibir.</p></section>'}`;
    }
    const chips = `<div class="cj-filtros"><div class="cj-chips">${[['', 'Entregas'], ['movimientos', 'Movimientos'], ['cierres', 'Cierres antiguos'], ['ana', 'Recibido por Ana antes']].map(([k, t]) => `<button type="button" class="${(S.archivo || '') === k ? 'activo' : ''}" data-archivo="${k}">${t}</button>`).join('')}</div></div>`;
    if (S.archivo) return `${avisos()}<section class="cj-panel">${chips}${panelArchivo()}</section>`;
    const filas = lista.map(({ c, i }) => `<tr><td>${fecha(c.fecha)}</td><td>${nombreCaja(c)}<small>${esc(c.entrega || c.cerrado_por)}</small></td><td><details><summary>${c.lineas.length} ${c.lineas.length === 1 ? 'proyecto' : 'proyectos'}</summary>${c.lineas.map(l => `<small>${esc(l.numero)} · ${esc(l.cliente)} · ${eur(l.importe)}${l.recibido ? ` · ✓ ${cuando(l.recibido)}` : ''}</small>`).join('')}</details></td><td class="n"><b>${eur(c.total)}</b><small>${sobra(c)}</small></td>
      <td>${marca(c.confirmado, 'Recibido')}</td><td class="n"><button type="button" class="cj-gris" data-reimprimir="${i}">Imprimir</button></td></tr>`);
    return `${avisos()}<section class="cj-panel">${chips}<h3>Entregas de efectivo</h3>${tabla(['Fecha', 'Caja', 'Proyectos', 'Entregado', 'Estado', ''], filas, 'Todavía no hay entregas.')}</section>`;
  }
  const contados = () => Object.fromEntries([...document.querySelectorAll('[data-sobre]')].filter(i => i.value.trim()).map(i => [i.dataset.sobre, leer(i.value)]));
  function sumarSobres() {
    if (!$('cj-debe')) return;
    let debe = 0, contado = 0, difer = 0, quedan = 0;
    C.filas.filter(f => !f.sin_factura).forEach(f => {
      const tr = document.querySelector(`[data-fila="${f.clave}"]`), i = tr.querySelector('[data-sobre]'), celda = tr.querySelector('[data-dif]');
      debe += f.cobrado;
      if (!i) { contado += f.cobrado; return; }
      if (!i.value.trim()) { quedan++; celda.textContent = '—'; celda.className = 'r'; return; }
      const d = Math.round((leer(i.value) - f.cobrado) * 100) / 100;
      contado += leer(i.value); difer += d;
      celda.textContent = (d > 0 ? '+' : '') + eur(d); celda.className = 'r ' + (d < 0 ? 'menos' : d > 0 ? 'mas' : '');
    });
    $('cj-debe').textContent = eur(debe);
    $('cj-contado').textContent = eur(contado);
    $('cj-difer').textContent = (difer > 0.004 ? '+' : '') + eur(difer);
    $('cj-difer').className = difer < -0.004 ? 'menos' : difer > 0.004 ? 'mas' : '';
    $('cj-quedan').textContent = quedan;
  }
  // El documento que se firma: solo lo facturado, el total y las tres firmas
  function imprimir(doc) {
    const firma = (t, n) => `<div><div class="linea"></div><b>${t}</b>${esc(n)}<span>Fecha: ___/___/______</span></div>`;
    const html = `<!doctype html><meta charset="utf-8"><title>Entrega de efectivo</title><style>@page{margin:14mm}body{font-family:Arial,sans-serif;color:#222;margin:0;font-size:13px}header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #222;padding-bottom:12px}header .m{font-family:Georgia,serif;font-size:28px;letter-spacing:5px}header div:last-child{text-align:right}table{width:100%;border-collapse:collapse;margin-top:22px}th{background:#eee;text-align:left}th,td{padding:9px;border-bottom:1px solid #ddd}.r{text-align:right}.total td{font-weight:700;font-size:17px;border:0}tr{break-inside:avoid}.firmas{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:70px;text-align:center;break-inside:avoid}.linea{height:80px;border-bottom:1.5px solid #222}.firmas b{display:block;margin-top:8px}.firmas span{display:block;margin-top:6px;color:#666}</style>
      <header><div><div class="m">ORUM</div>Rent &amp; Events</div><div><b style="font-size:17px">Entrega de efectivo · Caja ${doc.caja === 'monda' ? 'Monda' : 'Marbella'}${doc.pnc ? ' · No confirmados' : ''}</b><br>Del ${fecha(doc.desde)} al ${fecha(doc.hasta)}</div></header>
      <table><thead><tr><th>Proyecto</th>${doc.pnc ? '' : '<th>Factura</th>'}<th>Cliente</th><th class="r">${doc.pnc ? 'Importe cobrado' : 'Importe facturado'}</th></tr></thead><tbody>${doc.lineas.map(l => `<tr><td>${esc(l.numero)}</td>${doc.pnc ? '' : `<td>${esc(l.facturas)}</td>`}<td>${esc(l.cliente)}</td><td class="r">${eur(l.importe)}</td></tr>`).join('')}<tr class="total"><td colspan="${doc.pnc ? 2 : 3}">TOTAL</td><td class="r">${eur(doc.total)}</td></tr></tbody></table>
      <div class="firmas">${firma('Entrega', doc.entrega || 'Nombre:')}${firma('Intermediario', 'Sergio Rosillo')}${firma('Recibe', 'Ana')}</div>`;
    const marco = document.createElement('iframe');
    marco.style.cssText = 'position:fixed;width:0;height:0;border:0';
    marco.onload = () => { marco.contentWindow.focus(); marco.contentWindow.print(); setTimeout(() => marco.remove(), 60000); };
    marco.srcdoc = html;
    document.body.appendChild(marco);
  }
  function enlazarCierre(raiz) {
    const otraFecha = async () => {
      try { await cargarSobres($('cj-desde').value, $('cj-hasta').value); S.error = ''; } catch (e) { S.error = e.message; }
      if (aqui() && S.vista === 'cierre') pintar();
    };
    if ($('cj-desde')) $('cj-desde').onchange = $('cj-hasta').onchange = otraFecha;
    const cerrar = raiz.querySelector('[data-cerrar-sobres]');
    raiz.querySelectorAll('[data-sobre]').forEach(i => i.oninput = () => { C.contados = contados(); sumarSobres(); if (cerrar) { delete cerrar.dataset.seguro; cerrar.textContent = 'Cerrar caja e imprimir'; } });
    sumarSobres();
    const guardar = raiz.querySelector('[data-guardar-sobres]');
    if (guardar) guardar.onclick = () => { const datos = { caja: S.caja, pnc: S.pnc, contados: contados() }; hacer(() => api('/api/caja-central/sobres', datos), 'Guardado. Puedes seguir luego.'); };
    if (cerrar) cerrar.onclick = () => {
      const lineas = C.filas.filter(f => !f.sin_factura), total = lineas.reduce((t, f) => t + f.cobrado, 0);
      if (cerrar.dataset.seguro !== '1') { cerrar.dataset.seguro = '1'; cerrar.textContent = `Confirmar entrega de ${eur(total)}`; return; }
      const datos = { caja: S.caja, pnc: S.pnc, desde: C.desde, hasta: C.hasta, contados: contados(), claves: lineas.flatMap(f => f.pagos), entrega: $('cj-entrega-quien').value };
      hacer(async () => imprimir((await api('/api/caja-central/sobres/cerrar', datos)).documento), 'Caja cerrada.');
    };
      }

  // Lo de hoy en esta caja: efectivo y TPV
  function hoy() {
    const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
    const filas = D.movimientos.map(m => ({ hora: m.hora, que: m.concepto, quien: m.quien, importe: m.importe, forma: 'Efectivo', k: m.importe < 0 ? 'salida' : /^(Factura|Fianza|Cobro)/.test(m.concepto) ? 'efectivo' : 'entrada' }));
    const banco = (lista, forma, k) => lista.filter(t => t.dia === dia).forEach(t => filas.push({ hora: t.hora, que: `${t.cliente || ''} · proyecto ${t.numero}`, quien: t.quien, importe: t.total, forma, k }));
    banco(D.tpv || [], 'TPV', 'cobrar');
    filas.sort((a, b) => b.hora.localeCompare(a.hora));
    return `<section class="cj-panel"><h3>Hoy</h3>${filas.length ? filas.map(f => `<div class="cj-mov">${chip(f.k, f.k === 'efectivo' ? 'entrada' : f.k)}<span><b>${esc(f.que)}</b><small>${esc([f.hora, f.quien, f.forma].filter(Boolean).join(' · '))}</small></span><strong class="${f.importe < 0 ? 'menos' : 'mas'}">${f.importe < 0 ? '' : '+'}${eur(f.importe)}</strong></div>`).join('') : '<p class="cj-vacio">Todavía no hay movimientos hoy.</p>'}</section>`;
  }

  // Cobrar, entrada y salida se abren en una ventana encima; lo demás, en la propia pantalla
  const VENTANAS = { cobrar: 'Cobrar', entrada: 'Meter dinero', salida: 'Sacar dinero' };
  function cerrarVentana() { clearTimeout(S.reloj); S.busqueda++; Object.assign(S, { vista: '', buscando: false, proyecto: null, metodo: '', error: '', aviso: '' }); pintar(); }
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !aqui() || S.ocupado) return; if (S.devolver) { Object.assign(S, { devolver: '', calculo: null, error: '' }); pintar(); } else if (VENTANAS[S.vista]) cerrarVentana(); });

  const avisos = () => `${S.error ? `<p class="cj-error">${esc(S.error)}</p>` : ''}${S.aviso ? `<p class="cj-aviso">${esc(S.aviso)}</p>` : ''}`;
  const quitarCapa = () => { const c = $('cj-capa'); if (c) c.remove(); };
  function pintar() {
    const transf = S.seccion === 'transferencias' && !!D.ver_transferencias;
    const recibir = !!D.porRecibir && (S.seccion === 'recibir' || (!D.cajas.length && S.seccion !== 'historico'));
    const hist = !!D.historico && S.seccion === 'historico';
    const sin = D.sin_factura.filter(s => s.caja === S.caja);
    const ventana = VENTANAS[S.vista];
    const caja = S.caja === 'monda' ? 'Monda' : 'Marbella';
    const panel = !S.vista || ventana ? '' : S.vista === 'sinfactura'
      ? `<section class="cj-panel"><h3>Pendientes de facturar</h3>${tabla(['Proyecto', 'Cliente', 'Forma', 'Quién', 'Importe'], sin.map(s => `<tr><td>${esc(s.numero_proyecto)}</td><td>${esc(s.cliente)}</td><td>${esc(s.metodo)}</td><td>${esc(s.usuario)}</td><td class="n">${eur(s.importe)}</td></tr>`), 'No hay cobros pendientes de facturar.')}</section>`
      : S.vista === 'banco' ? panelBanco(D.tpv || [], `TPV ${caja}`, 'tpv')
      : S.vista === 'cierre' ? `<section class="cj-panel">${panelCierre()}</section>`
      : `<section class="cj-panel">${S.vista === 'entregas' ? panelEntregas() : S.vista === 'corregir' ? panelCorregir() : panelFianzas()}</section>`;
    const pestana = (id, t, activa) => `<button type="button" data-caja="${id}" class="${activa ? 'activo' : ''}">${t}</button>`;
    const pestanas = D.cajas.length > 1 || D.ver_transferencias || ((D.historico || D.porRecibir) && D.cajas.length) ? `<div class="cj-cajas">${D.cajas.map(c => pestana(c, 'Caja ' + (c === 'monda' ? 'Monda' : 'Marbella'), !transf && !hist && !recibir && c === S.caja)).join('')}${D.ver_transferencias ? pestana('transferencias', 'Transferencias', transf) : ''}${D.porRecibir && D.cajas.length ? pestana('recibir', 'Por recibir', recibir) : ''}${D.historico ? pestana('historico', 'Histórico', hist) : ''}${D.cajas.length ? `<button type="button" data-pnc class="cj-pnc ${S.pnc ? 'activo' : ''}" aria-pressed="${S.pnc}">PNC</button>` : ''}</div>` : '';
    $('content-body').innerHTML = `<div class="cj ${S.vista === 'cierre' ? 'cj-cerrando' : ''}">
      ${pestanas}
      ${recibir || hist ? seccionEntregas(recibir) : transf ? seccionTransferencias() : `<div class="cj-saldo"><small>${S.pnc ? 'No confirmados · caja' : 'Efectivo en caja'} ${caja}</small><b>${eur(D.saldo)}</b></div>
      <div class="cj-grandes">${grande('cobrar', 'Cobrar')}${grande('entrada', 'Entrada')}${grande('salida', 'Salida')}</div>
      ${S.pnc ? `<div class="cj-pequenos uno">${peque('cierre', 'Cierre', 'Contar sobres')}${D.puede_corregir ? peque('corregir', 'Corregir', D.puede_anular ? 'Anular o cambiar' : 'Forma de pago') : ''}</div>` : `<div class="cj-pequenos">${peque('entregas', 'Compras', E.abiertas.filter(e => e.caja === S.caja).length + ' abiertas')}${peque('fianzas', 'Fianzas', F.solicitudes.length + (F.solicitudes.length === 1 ? ' pedida' : ' pedidas'))}${peque('sinfactura', 'Sin factura', sin.length + ' por facturar')}${peque('banco', 'TPV', 'Cobros con tarjeta')}${peque('cierre', 'Cierre', 'Contar sobres')}${D.puede_corregir ? peque('corregir', 'Corregir', 'Anular o cambiar') : ''}</div>`}
      ${ventana ? '' : avisos()}${panel}${S.vista ? '' : sinEntregar()}${hoy()}`}</div>`;
    quitarCapa();
    if (S.vista === 'fianzas' && S.devolver) {
      const capa = document.createElement('div');
      capa.id = 'cj-capa';
      capa.className = 'cj cj-fondo';
      capa.innerHTML = ventanaDevolver();
      document.body.appendChild(capa);
    }
    if (ventana) {
      const capa = document.createElement('div');
      capa.id = 'cj-capa';
      capa.className = 'cj cj-fondo';
      capa.innerHTML = `<div class="cj-ventana ${S.vista === 'cobrar' ? 'ancha' : ''}" role="dialog" aria-modal="true" aria-label="${ventana}"><header>${chip(S.vista)}<h3>${ventana}</h3><button type="button" class="cj-x" data-x aria-label="Cerrar">${I.x}</button></header>${avisos()}${S.vista === 'cobrar' ? panelCobrar() : panelMovimiento(S.vista)}</div>`;
      document.body.appendChild(capa);
    }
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
    try { await cargar(); if (S.seccion === 'historico' || S.seccion === 'recibir' || !D.cajas.length) await cargarHistorico(); if (S.vista === 'cierre') await cargarSobres(C && C.desde, C && C.hasta); if (S.vista === 'fianzas') await cargarFianzas(); if (S.vista === 'corregir') await cargarCorrecciones(); } catch (e) { S.error = S.error || e.message; }
    if (aqui()) pintar();
  }

  // Busca solo, al dejar de escribir; una respuesta atrasada no pisa a la nueva
  function alEscribir(input, limpiar, buscar) {
    input.oninput = () => {
      clearTimeout(S.reloj);
      const turno = ++S.busqueda, numero = input.value.trim();
      limpiar(/^\d{3,}$/.test(numero));
      if (!/^\d{3,}$/.test(numero)) return;
      S.reloj = setTimeout(() => buscar(numero, () => turno === S.busqueda && input.isConnected), 500);
    };
  }

  const total = () => {
    if (!$('cj-total')) return;
    const a = leer($('cj-importe').value), b = $('cj-fianza') ? leer($('cj-fianza').value) : 0;
    $('cj-total').textContent = eur(a + b);
    $('cj-desglose').textContent = desglose(a, b);
    botonCobrar();
  };
  function botonCobrar() {
    const b = document.querySelector('[data-cobrar]');
    if (!b) return;
    delete b.dataset.seguro;
    b.disabled = S.ocupado || !S.proyecto;
    b.querySelector('span').textContent = $('cj-total') ? 'Cobrar ' + $('cj-total').textContent : 'Cobrar';
    $('cj-falta').innerHTML = '';
  }
  function enlazarDatos() {
    ['cj-importe', 'cj-fianza'].forEach(id => { if ($('cj-datos') && $(id)) $(id).oninput = total; });
    botonCobrar();
  }
  const falta = texto => { $('cj-falta').innerHTML = `<p class="cj-error">${esc(texto)}</p>`; };

  function enlazarCobro(capa) {
    const numero = $('cj-numero');
    const datos = () => { $('cj-datos').innerHTML = izquierdaCobrar(); enlazarDatos(); };
    alEscribir(numero, vale => { S.proyecto = null; S.buscando = vale; datos(); }, async (n, vigente) => {
      let p = null, error = '';
      try { p = await api('/api/caja-central/proyecto/' + encodeURIComponent(n)); } catch (e) { error = e.message; }
      if (!vigente()) return;
      S.proyecto = p; S.buscando = false; datos();
      if (error) $('cj-datos').innerHTML = `<p class="cj-error">${esc(error)}</p>`;
    });
    const verOps = () => { $('cj-ops').hidden = !/^tpv/.test(S.metodo); };
    capa.querySelectorAll('[data-metodo]').forEach(b => b.onclick = () => { S.metodo = b.dataset.metodo; capa.querySelectorAll('[data-metodo]').forEach(x => x.classList.toggle('activo', x === b)); verOps(); botonCobrar(); });
    verOps();
    enlazarDatos();
    const cobrar = capa.querySelector('[data-cobrar]');
    cobrar.onclick = () => {
      if (!S.proyecto) return;
      if (!S.metodo) return falta('Elige cómo paga');
      const operacion = $('cj-op').value.trim();
      if (/^tpv/.test(S.metodo) && !operacion) { falta('Escribe el número de operación del TPV'); $('cj-op').focus(); return; }
      const importe = leer($('cj-importe').value), fianza_importe = $('cj-fianza') ? leer($('cj-fianza').value) : 0, fianza = fianza_importe > 0, n = S.proyecto.numero;
      // Un pago no se puede borrar desde fuera de Rentman: se confirma en el propio botón
      if (cobrar.dataset.seguro !== '1') { cobrar.dataset.seguro = '1'; cobrar.querySelector('span').textContent = `Confirmar ${eur(importe + fianza_importe)}`; return; }
      hacer(() => api('/api/caja-central/cobrar', { numero: n, metodo: S.metodo, importe, fianza, fianza_importe: fianza ? fianza_importe : undefined, operacion }), `Cobrado el proyecto ${n}.`);
    };
  }

  function enlazar() {
    const raiz = document.querySelector('#content-body .cj');
    const capa = $('cj-capa');
    raiz.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => {
      clearTimeout(S.reloj); S.busqueda++;
      ir({ devolver: '', vista: b.dataset.vista, proyecto: null, calculo: null, metodo: '', buscando: false });
      const primero = document.querySelector('#cj-capa input'); if (primero) primero.focus();
      if (S.vista === 'fianzas' || S.vista === 'corregir') { S.motivo = ''; (S.vista === 'fianzas' ? cargarFianzas() : cargarCorrecciones()).catch(e => { S.error = e.message; }).then(() => { if (aqui()) pintar(); }); }
      if (S.vista === 'cierre') { C = null; pintar(); cargarSobres().catch(e => { S.error = e.message; }).then(() => { if (aqui() && S.vista === 'cierre') pintar(); }); }
    });
    if (capa) {
      capa.querySelector('[data-x]').onclick = () => { if (S.ocupado) return; if (S.devolver) { Object.assign(S, { devolver: '', calculo: null, error: '' }); pintar(); } else cerrarVentana(); };
      if ($('cj-numero')) enlazarCobro(capa);
    }
    raiz.querySelectorAll('[data-caja]').forEach(b => b.onclick = async () => {
      if (b.dataset.caja === 'transferencias') {
        ir({ seccion: 'transferencias', vista: '' });
        try { await cargarTransferencias(); S.error = ''; } catch (e) { S.error = e.message; }
        if (aqui() && S.seccion === 'transferencias') pintar(); return;
      }
      if (b.dataset.caja === 'historico' || b.dataset.caja === 'recibir') {
        ir({ seccion: b.dataset.caja, vista: '' });
        if (b.dataset.caja === 'historico' && S.archivo) cargarArchivo();
        try { await cargarHistorico(); S.error = ''; } catch (e) { S.error = e.message; }
        if (aqui()) pintar(); return;
      }
      S.seccion = ''; S.caja = b.dataset.caja; S.metodo = '';
      if (S.vista === 'cierre') { C = null; pintar(); await cargar(); await cargarSobres(); ir({}); return; }
      if (guardado[llave(S.caja, S.pnc)]) { ({ D, E, F } = guardado[llave(S.caja, S.pnc)]); ir({ vista: '' }); return refrescar(); }
      ir({ vista: '' }); await refrescar();
    });
    const conmutar = raiz.querySelector('[data-pnc]');
    if (conmutar) conmutar.onclick = async () => {
      // Desde otra pestaña, PNC lleva a la caja en modo PNC
      const enCaja = !S.seccion;
      S.pnc = enCaja ? !S.pnc : true; S.seccion = ''; S.metodo = ''; C = null;
      const antes = guardado[llave(S.caja, S.pnc)];
      if (antes) { ({ D, E, F } = antes); ir({ vista: '' }); return refrescar(); }
      $('content-body').innerHTML = '<p class="loading-text">Abriendo la caja...</p>';
      S.vista = '';
      try { await cargar(); S.error = ''; } catch (e) { S.error = e.message; S.pnc = !S.pnc; }
      pintar();
    };
    enlazarListados(raiz);
    // En el móvil cada fila es una ficha: cada dato lleva el nombre de su columna
    raiz.querySelectorAll('table').forEach(t => { const cab = [...t.querySelectorAll('th')].map(h => h.textContent); t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { td.dataset.t = cab[i] || ''; })); });
    raiz.querySelectorAll('[data-reimprimir]').forEach(b => b.onclick = () => imprimir(H.entregas[b.dataset.reimprimir]));
    raiz.querySelectorAll('[data-verificar]').forEach(b => b.onclick = () => hacer(async () => { await api('/api/caja-central/historico/verificar', { id: Number(b.dataset.verificar) }); }, 'Entrega verificada.'));
    raiz.querySelectorAll('[data-confirmar]').forEach(b => b.onclick = () => hacer(async () => { await api('/api/caja-central/historico/confirmar', { id: Number(b.dataset.confirmar) }); }, 'Total confirmado. Ya está en el histórico.'));
    raiz.querySelectorAll('[data-recibir]').forEach(b => b.onclick = () => hacer(async () => { await api('/api/caja-central/historico/recibir', { id: Number(b.dataset.recibir), linea: Number(b.dataset.linea) }); }, 'Proyecto recibido.'));
    if ($('cj-mes')) $('cj-mes').onchange = e => { S.buscar = ''; ir({ mes: e.target.value }); };
    if ($('cj-buscar')) $('cj-buscar').oninput = e => {
      S.buscar = e.target.value;
      const pos = e.target.selectionStart;
      pintar();
      $('cj-buscar').focus(); $('cj-buscar').setSelectionRange(pos, pos);
    };
    if (S.vista === 'cierre' && C) enlazarCierre(raiz);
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
    const pedir = () => {
      const pide = $('cj-fianza-nueva');
      if (pide) pide.onsubmit = e => {
        e.preventDefault();
        const datos = { numero: S.calculo.numero, importe: leer($('cj-f-importe').value), metodo: $('cj-f-metodo').value, notas: $('cj-f-notas').value };
        hacer(async () => { await api('/api/caja-central/fianzas', datos); S.devolver = ''; S.estadoFianza = 'pedidas'; }, 'Devolución pedida.');
      };
    };
    pedir();
    raiz.querySelectorAll('[data-autorizar]').forEach(b => b.onclick = () => hacer(() => api('/api/caja-central/fianzas/autorizar', { id: b.dataset.autorizar }), 'Autorizada.'));
    raiz.querySelectorAll('[data-devolver]').forEach(b => b.onclick = () => {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Confirmar devuelta'; return; }
      const id = b.dataset.devolver, op = raiz.querySelector(`[data-op="${id}"]`), operacion = op ? op.value.trim() : '';
      hacer(() => api('/api/caja-central/fianzas/devolver', { id, operacion }), 'Fianza devuelta.');
    });
    raiz.querySelectorAll('[data-excel]').forEach(b => b.onclick = () => bajarBanco(b.dataset.excel));
    const mov = $('cj-mov');
    if (mov) mov.querySelector('input').focus();
    if (mov) mov.onsubmit = e => {
      e.preventDefault();
      const tipo = mov.dataset.tipo, datos = { tipo, caja: S.caja, importe: leer($('cj-importe').value), motivo: $('cj-motivo').value, pnc: S.pnc };
      hacer(() => api('/api/caja-central/movimiento', datos), tipo === 'entrada' ? 'Entrada apuntada.' : 'Salida apuntada.');
    };
  }

  window.cajaCentral = { abrir };
})();
