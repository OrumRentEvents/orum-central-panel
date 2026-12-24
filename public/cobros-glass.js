// Financiero → Cobros (24 dic 2026). Una sola pantalla con botones grandes: por
// cobrar, vencidas, facturas, proyectos, no confirmados (PNC) y extracto de
// cliente. Sustituye a «Control de pagos» y «Vencidas y morosidad»; el extracto
// sigue en index.html. Todo sale de /api/financiero (financieroDataGlobal).
(() => {
  const FORMAS = { 'transferencia': 'Transferencia', 'tpv-marbella': 'TPV Marbella', 'tpv-monda': 'TPV Monda', 'efectivo-marbella': 'Efectivo Marbella', 'efectivo-monda': 'Efectivo Monda' };
  const TOPE = 200; // filas que se pintan de una vez
  const S = { vista: 'cobrar', filtro: 'todas', comercial: '', forma: '', estado: '', buscar: '', mas: false, tope: TOPE, orden: {} };
  let D = null;

  const num = v => parseFloat(v) || 0;
  const eur = v => num(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + '\u00a0€';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ico = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    moneda: ico('<circle cx="12" cy="12" r="9"/><path d="M15.5 9a4 4 0 1 0 0 6"/><path d="M7.5 11h5M7.5 13.5h5"/>'),
    alerta: ico('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>'),
    doc: ico('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
    carpeta: ico('<path d="M3 6h6l2 2h10v11H3z"/>'),
    duda: ico('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.4c-.6.3-.9.7-.9 1.4M12 16.5h.01"/>'),
    persona: ico('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    lupa: ico('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
    filtro: ico('<path d="M4 6h16M7 12h10M10 18h4"/>'),
    ok: ico('<path d="m5 12.5 4.5 4.5L19 7.5"/>')
  };

  // Listas y filtros de cada botón. `importe`: lo que suma la cabecera.
  const pagada = f => f.esta_pagada === 'SI', debe = v => Math.abs(num(v)) >= 0.05;
  const VISTAS = {
    cobrar: { lista: d => d.cruce_facturas.filter(f => !pagada(f)), importe: f => f.pendiente_cobro, orden: ['fecha_vencimiento', true], tipo: 'factura', filtros: { todas: ['Todas'], vencidas: ['Vencidas', f => f.dias_retraso > 0], plazo: ['En plazo', f => !(f.dias_retraso > 0)] } },
    vencidas: { lista: d => d.facturas_vencidas || [], importe: f => f.pendiente_cobro, orden: ['dias_retraso', false], tipo: 'factura', filtros: { todas: ['Todas'], mes: ['Hasta 30 días', f => f.dias_retraso <= 30], tres: ['31 a 90 días', f => f.dias_retraso > 30 && f.dias_retraso <= 90], mas: ['Más de 90 días', f => f.dias_retraso > 90] } },
    facturas: { lista: d => d.cruce_facturas, importe: f => f.importe_con_iva, orden: ['numero_factura', false], tipo: 'factura', filtros: { todas: ['Todas'], pagadas: ['Pagadas', pagada], pendientes: ['Pendientes', f => !pagada(f)], sinregistro: ['Sin registro en Caja', f => f.sin_registro_caja], descuadre: ['No cuadran', f => !f.cuadra_con_cobro] } },
    proyectos: { lista: d => d.cruce_proyectos, importe: p => p.valor_proyecto, orden: ['numero', false], tipo: 'proyecto', filtros: { todas: ['Todos'], facturar: ['Por facturar', p => debe(p.pendiente_facturar), p => p.pendiente_facturar], cobrar: ['Por cobrar', p => debe(p.pendiente_cobrar), p => p.pendiente_cobrar] } },
    pnc: { lista: d => d.cruce_pnc, importe: p => p.valor_esperado, orden: ['numero', false], tipo: 'proyecto', filtros: { todas: ['Todos'], descuadre: ['No cuadran', p => !p.cuadra, p => p.diferencia] } }
  };

  function valorOrden(v, campo) {
    if (Array.isArray(v)) return normal(v.join(', '));
    if (campo.startsWith('fecha')) {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v || ''));
      return m ? +m[3] * 10000 + +m[2] * 100 + +m[1] : 0;
    }
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v !== '' && v != null && isFinite(v) ? Number(v) : normal(v);
  }
  // Lo que se ve con los filtros puestos, ya ordenado, y lo que suma
  function seleccion(data, s) {
    const V = VISTAS[s.vista], F = V.filtros[s.filtro] || V.filtros.todas, b = normal(s.buscar).trim();
    const lista = V.lista(data).filter(x => (!F[1] || F[1](x))
      && (!s.comercial || x.comercial === s.comercial)
      && (!s.estado || (x.estado_proyecto || x.estado) === s.estado)
      && (!s.forma || (x.formas_pago_reales || x.formas_pago || []).includes(s.forma))
      && (!b || normal(x.cliente).includes(b) || String(x.numero_factura || x.numero || '').includes(b)));
    const [campo, asc] = s.orden[s.vista] || V.orden;
    const con = lista.map(x => [valorOrden(x[campo], campo), x]);
    con.sort(([a], [c]) => {
      const r = typeof a === typeof c ? (a < c ? -1 : a > c ? 1 : 0) : typeof a === 'number' ? -1 : 1;
      return asc ? r : -r;
    });
    return { lista: con.map(x => x[1]), total: Math.round(lista.reduce((t, x) => t + num((F[2] || V.importe)(x)), 0) * 100) / 100 };
  }

  const MENU_DE = { vencidas: 'fin-vencidas', cliente: 'fin-extracto-cliente' };
  const TITULO = { vencidas: 'Vencidas y morosidad', cliente: 'Extracto de cliente' };
  const activa = () => S.vista;

  function botones() {
    const v = seleccion(D, { ...S, vista: 'vencidas', filtro: 'todas', buscar: '', comercial: '', forma: '', estado: '' });
    const c = seleccion(D, { ...S, vista: 'cobrar', filtro: 'todas', buscar: '', comercial: '', forma: '', estado: '' });
    const sinReg = D.cruce_facturas.filter(f => f.sin_registro_caja).length, mal = D.cruce_pnc.filter(p => !p.cuadra).length;
    const facturar = D.cruce_proyectos.filter(p => !p.es_pnc && debe(p.pendiente_facturar)).length;
    const l = [
      ['cobrar', 'Por cobrar', eur(c.total), c.lista.length, 'sinpago', I.moneda],
      ['vencidas', 'Vencidas', eur(v.total), v.lista.length, 'revisar', I.alerta],
      ['facturas', 'Facturas', sinReg ? `${sinReg} sin registro en Caja` : 'todas', null, 'venta', I.doc],
      ['proyectos', 'Proyectos', facturar ? `${facturar} por facturar` : 'todo facturado', null, 'holded', I.carpeta],
      ['pnc', 'No confirmados', 'no cuadran', mal, 'historial', I.duda],
      ['cliente', 'Extracto', 'de un cliente', null, 'cuentas', I.persona]
    ];
    return `<nav class="hd-grandes cb-seis no-imprimir" aria-label="Cobros">${l.map(([k, t, sub, n, color, ic]) => `
      <button class="pv-pend g-vidrio ${n === 0 ? 'cero' : 'hay'} k-${color} ${activa() === k ? 'hd-activo' : ''}" ${activa() === k ? 'aria-current="page"' : ''} data-ir="${k}">
        <span class="pv-pend-ico">${n === 0 ? I.ok : ic}</span><span><b>${t}</b><small>${sub}</small></span>${n === null ? '' : `<strong>${n}</strong>`}</button>`).join('')}</nav>`;
  }

  // ── Tablas ──
  const gris = t => `<span class="pv-sutil">${t}</span>`;
  const etq = (t, c) => `<span class="cb-etq ${c}">${t}</span>`;
  const formaDe = m => m === 'Sin registro' ? etq('Sin registro', 'mal') : esc(FORMAS[m] || m);
  const cliente = (x, ref) => `<b>${esc(x.cliente || 'Sin nombre')}</b><small>${ref}${x.comercial ? ' · ' + esc(x.comercial) : ''}</small>`;
  const factura = f => cliente(f, 'Factura ' + enlaceFacturaRentman(f.factura_id, esc(f.numero_factura)));
  const proyecto = p => cliente(p, 'Proyecto ' + enlaceProyectoRentman(p.id, esc(p.numero)) + (S.vista === 'proyectos' && p.es_pnc ? ' ' + etq('PNC', '') : ''));
  const retraso = f => f.dias_retraso > 0 ? etq(`${f.dias_retraso} ${f.dias_retraso === 1 ? 'día' : 'días'}`, f.dias_retraso > 30 ? 'mal' : 'aviso') : etq('En plazo', 'bien');
  // [título, campo por el que ordena, celda, es número]
  const COLUMNAS = {
    cobrar: [['Cliente', 'cliente', factura], ['Vence', 'fecha_vencimiento', f => esc(f.fecha_vencimiento || 'Sin fecha')], ['Retraso', 'dias_retraso', retraso], ['Importe', 'importe_con_iva', f => eur(f.importe_con_iva), 1], ['Pendiente', 'pendiente_cobro', f => `<b>${eur(f.pendiente_cobro)}</b>`, 1]],
    facturas: [['Cliente', 'cliente', factura], ['Nº', 'numero_factura', f => esc(f.numero_factura)], ['Fecha proyecto', 'fecha_entrega', f => esc(f.fecha_entrega) || gris('Sin fecha')], ['Proyecto', 'estado_proyecto', f => esc(f.estado_proyecto || '')],
      ['Importe', 'importe_con_iva', f => eur(f.importe_con_iva), 1], ['Cobrado', 'importe_cobrado_real', f => eur(f.importe_cobrado_real), 1], ['Factura', 'esta_pagada', f => pagada(f) ? etq('Pagada', 'bien') : etq('Pendiente', 'aviso')],
      ['Forma de pago', 'formas_pago', f => f.sin_registro_caja ? etq('Sin registro', 'mal') : f.es_rectificativa_a_cero ? 'Rectificativa' : (f.formas_pago || []).map(formaDe).join(' + ')], ['Caja', 'cuadra_con_cobro', f => f.cuadra_con_cobro ? etq('Cuadra', 'bien') : etq('No cuadra', 'mal')]],
    proyectos: [['Cliente', 'cliente', proyecto], ['Nº', 'numero', p => esc(p.numero)], ['Fecha', 'fecha_entrega', p => esc(p.fecha_entrega) || gris('Sin fecha')], ['Estado', 'estado', p => esc(p.estado || '')], ['Sin IVA', 'valor_proyecto_sin_iva', p => p.es_pnc ? '' : eur(p.valor_proyecto_sin_iva), 1], ['Con IVA', 'valor_proyecto', p => eur(p.valor_proyecto), 1],
      ['Facturado', 'total_facturado', p => eur(p.total_facturado), 1], ['Cobrado', 'total_cobrado', p => eur(p.total_cobrado), 1], ['Por facturar', 'pendiente_facturar', p => p.es_pnc ? '' : debe(p.pendiente_facturar) ? `<b class="cb-aviso">${eur(p.pendiente_facturar)}</b>` : gris(eur(0)), 1],
      ['Por cobrar', 'pendiente_cobrar', p => debe(p.pendiente_cobrar) ? `<b class="cb-mal">${eur(p.pendiente_cobrar)}</b>` : gris(eur(0)), 1], ['Forma de pago', 'formas_pago', p => (p.formas_pago || []).map(formaDe).join(', ')]],
    pnc: [['Cliente', 'cliente', proyecto], ['Nº', 'numero', p => esc(p.numero)], ['Fecha', 'fecha_entrega', p => esc(p.fecha_entrega) || gris('Sin fecha')], ['Esperado', 'valor_esperado', p => eur(p.valor_esperado), 1], ['Cobrado', 'total_cobrado_formulario', p => eur(p.total_cobrado_formulario), 1],
      ['Diferencia', 'diferencia', p => `<b class="${p.cuadra ? '' : 'cb-mal'}">${eur(p.diferencia)}</b>`, 1], ['Caja', 'cuadra', p => p.cuadra ? etq('Cuadra', 'bien') : etq('No cuadra', 'mal')]]
  };
  COLUMNAS.vencidas = COLUMNAS.cobrar;

  function tabla() {
    const V = VISTAS[S.vista], cols = COLUMNAS[S.vista], { lista, total } = seleccion(D, S), [campo, asc] = S.orden[S.vista] || V.orden;
    const nombre = V.tipo === 'factura' ? (lista.length === 1 ? 'factura' : 'facturas') : (lista.length === 1 ? 'proyecto' : 'proyectos');
    const quitar = S.comercial || S.forma || S.estado || S.buscar || S.filtro !== 'todas';
    const filas = lista.slice(0, S.tope).map(x => `<tr ${V.tipo === 'factura' ? `data-factura="${esc(x.numero_factura)}" data-id="${esc(x.factura_id || '')}" data-nombre="${esc(x.cliente)}"` : `data-proyecto="${esc(x.id || '')}"`} title="${V.tipo === 'factura' ? 'Ver la factura' : 'Abrir el proyecto en Rentman'}">${cols.map(c => `<td class="${c[3] ? 'n' : ''}" data-t="${c[0]}">${c[2](x)}</td>`).join('')}</tr>`).join('');
    return {
      cab: `${lista.length.toLocaleString('es-ES', { useGrouping: 'always' })} ${nombre} <span>${eur(total)}</span>`,
      cuerpo: `<div class="pv-tabla-wrap"><table class="pv-tabla cb-tabla"><thead><tr>${cols.map(c => `<th class="${c[3] ? 'n' : c[0] === 'Nº' ? 'cb-num' : ''}" ${campo === c[1] ? `aria-sort="${asc ? 'ascending' : 'descending'}"` : ''}><button data-orden="${c[1]}">${c[0]}${campo === c[1] ? (asc ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
        <tbody>${filas || `<tr class="cb-vacia"><td colspan="${cols.length}" class="pv-vacio">${quitar ? 'No hay nada con estos filtros. <button class="pv-enlace" data-quitar>Quitar filtros</button>' : 'No hay nada pendiente aquí'}</td></tr>`}</tbody></table></div>
        ${lista.length > S.tope ? `<div class="cb-mas"><button class="pv-boton g-vidrio" data-mas>Ver más (${S.tope} de ${lista.length.toLocaleString('es-ES', { useGrouping: 'always' })})</button></div>` : ''}`
    };
  }
  function filtrosDeMas() {
    const todo = VISTAS[S.vista].lista(D), unicos = f => [...new Set(todo.flatMap(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const grupo = (k, titulo, l, nombre = x => x) => l.length ? `<div class="cb-grupo"><small>${titulo}</small><div class="pv-chips">${['', ...l].map(x => `<button class="pv-chip ${S[k] === x ? 'activo' : ''}" data-filtro="${k}" data-valor="${esc(x)}">${x ? esc(nombre(x)) : 'Todos'}</button>`).join('')}</div></div>` : '';
    return grupo('comercial', 'Comercial', unicos(x => [x.comercial])) + grupo('estado', 'Estado del proyecto', unicos(x => [x.estado_proyecto || x.estado]))
      + (['facturas', 'proyectos'].includes(S.vista) ? grupo('forma', 'Forma de pago', Object.keys(FORMAS).filter(k => todo.some(x => (x.formas_pago_reales || x.formas_pago || []).includes(k))), k => FORMAS[k]) : '');
  }
  function lista() {
    const V = VISTAS[S.vista], t = tabla(), puestos = [S.comercial, S.estado, S.forma].filter(Boolean).length;
    return `<div class="pv-panel g-vidrio hd-lista"><div class="hd-lista-cab"><h3 id="cb-cab">${t.cab}</h3>
        <label class="pv-buscar g-vidrio">${I.lupa}<input id="cb-buscar" aria-label="Buscar" placeholder="Cliente o nº de ${V.tipo}" value="${esc(S.buscar)}"></label>
        <div class="pv-chips">${Object.entries(V.filtros).map(([k, f]) => `<button class="pv-chip ${S.filtro === k ? 'activo' : ''}" data-filtro="filtro" data-valor="${k}">${f[0]}</button>`).join('')}</div>
        <button class="pv-boton g-vidrio" data-masfiltros aria-expanded="${S.mas}">${I.filtro}Más filtros${puestos ? ` (${puestos})` : ''}</button></div>
      ${S.mas ? `<div class="cb-filtros">${filtrosDeMas()}</div>` : ''}<div id="cb-tabla">${t.cuerpo}</div></div>`;
  }
  // Extracto: sin cliente elegido, los que más deben para entrar de un toque
  function extracto() {
    const l = (D.top_clientes_pendientes || []).slice(0, 12);
    return `<div class="pv-panel g-vidrio cb-extracto"><div id="cb-extracto"></div>${extractoClienteActual || !l.length ? '' : `<div class="cb-deben no-imprimir"><h3>Los que más deben</h3><div>${l.map(x => `<button class="g-vidrio" data-cliente="${esc(x.cliente)}"><b>${esc(x.cliente)}</b><strong>${eur(x.pendiente)}</strong></button>`).join('')}</div></div>`}</div>`;
  }

  function pintar() {
    const body = document.getElementById('content-body');
    document.getElementById('content-title').textContent = 'Financiero · ' + (TITULO[S.vista] || 'Control de pagos');
    body.innerHTML = `<div id="cb-root" class="pv-root">${botones()}${S.vista === 'cliente' ? extracto() : lista()}</div>`;
    const root = document.getElementById('cb-root');
    root.onclick = pulsar;
    if (S.vista === 'cliente') return pintarExtractoCliente(document.getElementById('cb-extracto'));
    document.getElementById('cb-buscar').oninput = e => { S.buscar = e.target.value; S.tope = TOPE; soloTabla(); };
  }
  function soloTabla() { const t = tabla(); document.getElementById('cb-cab').innerHTML = t.cab; document.getElementById('cb-tabla').innerHTML = t.cuerpo; }

  function pulsar(e) {
    const b = e.target.closest('button, a, tr');
    if (!b || b.tagName === 'A') return;
    const d = b.dataset;
    if (d.ir) return abrir(d.ir);
    if (d.cliente) return abrirCliente(d.cliente);
    if ('masfiltros' in d) { S.mas = !S.mas; return pintar(); }
    if ('quitar' in d) { Object.assign(S, { filtro: 'todas', comercial: '', forma: '', estado: '', buscar: '' }); return pintar(); }
    if ('mas' in d) { S.tope += TOPE; return soloTabla(); }
    if (d.filtro) { S[d.filtro] = d.valor; S.tope = TOPE; return pintar(); }
    if (d.orden) { const [c, asc] = S.orden[S.vista] || VISTAS[S.vista].orden; S.orden[S.vista] = [d.orden, c === d.orden ? !asc : true]; return soloTabla(); }
    if (d.factura) return verFactura(d);
    if (d.proyecto) window.open(`${RENTMAN_WEB}/projects/${d.proyecto}/details`, 'rentman');
  }
  // El PDF solo lo sirve el servidor a Dirección y Contabilidad; los demás van a Rentman
  function verFactura(d) {
    if (['Direccion', 'Contabilidad'].includes((usuarioActual || {}).rol)) return hdVer(`/api/holded/venta/${encodeURIComponent(d.factura)}/archivo`, `Factura ${d.factura} · ${d.nombre}`);
    if (d.id) window.open(`${RENTMAN_WEB}/documents/preview/${d.id}/invoice`, 'rentman');
  }

  // Abre uno de los botones (con su filtro, si se pide) y deja marcado su sitio en el menú
  function abrir(vista, filtro) {
    Object.assign(S, { vista, filtro: filtro || 'todas', comercial: '', forma: '', estado: '', buscar: '', mas: false, tope: TOPE });
    if (vista === 'cliente') extractoClienteActual = null;
    const id = 'menu-item-' + (MENU_DE[vista] || 'fin-control-pagos');
    if (pantallaMenuActiva !== id) marcarMenuActivo(id);
    return cargar();
  }
  async function abrirCliente(nombre) {
    await abrir('cliente');
    if (!D) return;
    extractoClienteActual = nombre; extractoClienteVista = 'resumen'; pintar();
  }
  async function cargar() {
    const body = document.getElementById('content-body'), vista = S.vista;
    D = null;
    if (!financieroDataGlobal) {
      body.innerHTML = '<p class="loading-text">Cruzando datos...</p>';
      try {
        const r = await fetch('/api/financiero'), j = await r.json();
        if (!r.ok || j.error) throw new Error(j.error || 'el servidor no ha respondido bien');
        financieroDataGlobal = j;
      } catch (e) { body.innerHTML = `<p class="loading-text">No se han podido cargar los cobros: ${esc(e.message)}</p>`; return; }
      if (S.vista !== vista || !['menu-item-fin-control-pagos', 'menu-item-fin-vencidas', 'menu-item-fin-extracto-cliente'].includes(pantallaMenuActiva)) return; // se fue a otra pantalla
    }
    D = financieroDataGlobal;
    actualizarIndicadorFecha(D.ultima_actualizacion);
    pintar();
  }

  const publico = { abrir, abrirCliente, pintar, seleccion, verFactura };
  if (typeof module !== 'undefined' && module.exports) module.exports = publico;
  else window.cobros = publico;
})();
