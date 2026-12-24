// Financiero → Contabilidad e Informes (24 dic 2026), con los botones grandes de
// Holded y Cobros. Contabilidad: cierre del año, desglose de un mes y fianzas.
// Informes: informe semanal en PDF y los tres avisos de la antigua Auditoría.
// El PDF del cierre sigue en index.html (informeCierrePDF).
(() => {
  const TOPE = 200; // filas que se pintan de una vez
  const S = { vista: '', anio: 0, mes: 0, buscar: '', importe: '', forma: '', lunes: '', tope: TOPE, orden: {}, aviso: '' };
  const D = {}, FALLO = {}, turno = {}; // cierre, fianzas, semanal, financiero

  const num = v => parseFloat(v) || 0;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = (v, d = 2) => num(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }) + '\u00a0€';
  const miles = n => n.toLocaleString('es-ES', { useGrouping: 'always' });
  const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fecha = iso => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
  const ico = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    grafica: ico('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'),
    calendario: ico('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
    entra: ico('<path d="M12 4v11M7 10.5l5 5 5-5M4 20h16"/>'),
    sale: ico('<path d="M12 16V4M7 8.5l5-5 5 5M4 20h16"/>'),
    ok: ico('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    lupa: ico('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
    doc: ico('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
    alerta: ico('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>'),
    duda: ico('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.4c-.6.3-.9.7-.9 1.4M12 16.5h.01"/>'),
    carpeta: ico('<path d="M3 6h6l2 2h10v11H3z"/>'),
    recargar: ico('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 5v6h-6"/>'),
    izq: ico('<path d="m14 6-6 6 6 6"/>'), der: ico('<path d="m10 6 6 6-6 6"/>')
  };

  // ── Fianzas ──
  const FIANZAS = {
    porcobrar: { estado: '0', importe: f => f.importe_fianza },
    devolver: { estado: '1', importe: f => f.pendiente_devolver },
    devueltas: { estado: '2', importe: f => f.importe_devuelto },
    todas: { estado: null, importe: f => f.importe_fianza }
  };
  // «1.250,50», «1250.50» o «50»; null si no es un importe
  function leerImporte(t) {
    let s = String(t || '').replace(/[€\s]/g, '');
    if (s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    return /^\d+(\.\d*)?$/.test(s) ? parseFloat(s) : null;
  }
  // Lo que se ve de las fianzas con los filtros puestos, y lo que suma
  function fianzas(data, { vista, buscar, importe, forma }) {
    const V = FIANZAS[vista], b = normal(buscar).trim(), i = leerImporte(importe);
    const lista = data.filter(f => (V.estado === null || f.estado_fianza_id === V.estado)
      && (!forma || f.forma_pago === forma)
      && (i === null || Math.abs(f.importe_fianza - i) < 0.005 || Math.abs(f.importe_devuelto - i) < 0.005)
      && (!b || [f.cliente, f.numero_proyecto, f.num_operacion_tpv_cobro, f.num_operacion_tpv_devolucion].some(x => normal(x).includes(b))));
    return { lista, total: Math.round(lista.reduce((t, f) => t + num(V.importe(f)), 0) * 100) / 100 };
  }
  const AVISOS = {
    sinregistro: { titulo: 'Sin registro en Caja', lista: a => a.facturas_sin_registro || [], importe: x => x.importe_con_iva, nombre: ['factura', 'facturas'], orden: ['numero_factura', false] },
    nocuadran: { titulo: 'No confirmados que no cuadran', lista: a => a.pnc_no_cuadran || [], importe: x => x.diferencia, nombre: ['proyecto', 'proyectos'], orden: ['numero', false] },
    facturar: { titulo: 'Pendientes de facturar', lista: a => a.proyectos_pendientes_facturar || [], importe: x => x.pendiente_facturar, nombre: ['proyecto', 'proyectos'], orden: ['numero', false] }
  };

  // ── Botones grandes ──
  const mesActual = () => D.cierre && D.cierre.meses.find(m => m.mes === S.mes);
  const boton = ([k, t, sub, n, color, ic]) => `<button class="pv-pend g-vidrio ${n === 0 ? 'cero' : 'hay'} k-${color} ${S.vista === k ? 'hd-activo' : ''}" ${S.vista === k ? 'aria-current="page"' : ''} data-ir="${k}">
      <span class="pv-pend-ico">${n === 0 ? I.ok : ic}</span><span><b>${t}</b><small>${sub}</small></span>${n == null ? '' : `<strong>${miles(n)}</strong>`}</button>`;
  const espera = k => FALLO[k] ? 'no disponible' : 'cargando…';
  function botones() {
    if (esInforme(S.vista)) {
      const a = D.financiero && D.financiero.auditoria, falta = D.semanal && D.semanal.pendientes.length;
      const aviso = (k, t, sub, color, ic) => [k, t, a ? sub : espera('financiero'), a ? AVISOS[k].lista(a).length : null, color, ic];
      return `<nav class="hd-grandes ct-cuatro" aria-label="Informes">${[
        ...(veSemanal() ? [['semanal', 'Informe semanal', D.semanal ? (falta ? `${falta} ${falta === 1 ? 'semana' : 'semanas'} sin generar` : 'al día') : espera('semanal'), null, 'resumen', I.doc]] : []),
        aviso('sinregistro', 'Sin registro en Caja', 'facturas', 'revisar', I.alerta), aviso('nocuadran', 'No confirmados', 'no cuadran', 'historial', I.duda), aviso('facturar', 'Por facturar', 'proyectos', 'holded', I.carpeta)
      ].map(boton).join('')}</nav>`;
    }
    const f = (vista, t, color, ic) => { const r = D.fianzas && fianzas(D.fianzas, { vista }); return [vista, t, r ? eur(r.total) : espera('fianzas'), r ? r.lista.length : null, color, ic]; };
    const m = mesActual(), c = D.cierre;
    return `<nav class="hd-grandes cb-seis" aria-label="Contabilidad">${[
      ['anio', 'Año ' + S.anio, c ? `${eur(c.totales_anio.beneficio, 0)} de beneficio` : espera('cierre'), null, 'resumen', I.grafica],
      ['mes', m ? m.nombre : 'Mes', m ? `${eur(m.beneficio, 0)} de beneficio` : espera('cierre'), null, 'holded', I.calendario],
      f('porcobrar', 'Fianzas por cobrar', 'sinpago', I.entra), f('devolver', 'Por devolver', 'revisar', I.sale),
      f('devueltas', 'Devueltas', 'venta', I.ok), ['todas', 'Buscar fianza', 'por importe o nº', null, 'cuentas', I.lupa]
    ].map(boton).join('')}</nav>`;
  }

  // ── Cierre: el año y un mes ──
  const periodo = (texto, antes, despues, k) => `<div class="pv-periodo g-vidrio"><button class="pv-flecha" data-${k}="-1" aria-label="Anterior" ${antes ? '' : 'disabled'}>${I.izq}</button><span>${texto}</span><button class="pv-flecha" data-${k}="1" aria-label="Siguiente" ${despues ? '' : 'disabled'}>${I.der}</button></div>`;
  const cifras = (t, ambito) => `<div class="pv-kpis ct-kpis">
      <div class="pv-kpi g-vidrio grande"><small>Beneficio ${ambito}</small><strong class="${t.beneficio < 0 ? 'cb-mal' : ''}">${eur(t.beneficio, 0)}</strong></div>
      <div class="pv-kpi g-vidrio"><small><i class="ct-p ing"></i>Ingresos</small><strong>${eur(t.ingresos, 0)}</strong></div>
      <div class="pv-kpi g-vidrio"><small><i class="ct-p gas"></i>Gastos</small><strong>${eur(t.gastos, 0)}</strong></div>
      <div class="pv-kpi g-vidrio"><small>Margen</small><strong>${t.ingresos > 0 ? String(t.margen).replace('.', ',') + '\u00a0%' : '—'}</strong></div></div>`;
  function anio() {
    const c = D.cierre, max = Math.max(1, ...c.meses.map(m => Math.max(m.ingresos, m.gastos)));
    const alto = v => v > 0 ? Math.max(1, v / max * 100) : 0;
    const barras = c.meses.map(m => `<button data-mes="${m.mes}" title="${m.nombre}: ingresos ${eur(m.ingresos, 0)}, gastos ${eur(m.gastos, 0)}, beneficio ${eur(m.beneficio, 0)}"><span><i class="ing" style="height:${alto(m.ingresos)}%"></i><i class="gas" style="height:${alto(m.gastos)}%"></i></span>${m.nombre.slice(0, 3).toLowerCase()}</button>`).join('');
    const filas = c.meses.map(m => `<tr data-mes="${m.mes}" class="${m.ingresos || m.gastos ? '' : 'ct-vacio'}"><td><b>${m.nombre}</b></td><td class="n">${eur(m.ingresos)}</td><td class="n">${eur(m.gastos)}</td><td class="n"><b class="${m.beneficio < 0 ? 'cb-mal' : ''}">${eur(m.beneficio)}</b></td><td class="n">${m.ingresos > 0 ? String(m.margen).replace('.', ',') + '\u00a0%' : '—'}</td></tr>`).join('');
    return `${cifras(c.totales_anio, 'de ' + c.anio)}
      <div class="ct-dos"><div class="pv-panel g-vidrio"><h3>Ingresos y gastos por mes <span class="ct-ley"><i class="ct-p ing"></i>Ingresos <i class="ct-p gas"></i>Gastos</span></h3><div class="ct-barras">${barras}</div><p class="pv-sutil">Importes sin IVA. Pulsa un mes para ver su desglose.</p></div>
      <div class="pv-panel g-vidrio hd-lista"><div class="pv-tabla-wrap"><table class="pv-tabla ct-meses"><thead><tr><th>Mes</th><th class="n">Ingresos</th><th class="n">Gastos</th><th class="n">Beneficio</th><th class="n">Margen</th></tr></thead><tbody>${filas}</tbody></table></div></div></div>`;
  }
  // Un nivel del desglose: se pulsa y salen sus líneas
  const nivel = (nombre, total, base, dentro, hijo) => `<details class="${hijo ? 'ct-hijo' : 'ct-grupo'}"><summary><span>${esc(nombre)}</span><small>${base > 0 ? (total / base * 100).toFixed(1).replace('.', ',') + '\u00a0%' : ''}</small><b>${eur(total)}</b>${hijo ? '' : `<i class="ct-pista"><i style="width:${base > 0 ? Math.min(100, Math.max(0, total / base * 100)) : 0}%"></i></i>`}</summary>${dentro}</details>`;
  const linea = (l, otro) => `<div class="ct-linea"><span>${esc(l.concepto)}${l.porcentaje != null && l.porcentaje < 100 ? ` (${l.porcentaje}\u00a0%)` : ''} <small>${esc(l[otro])}${l.tipo === 'nomina' ? ` · bruto ${eur(l.bruto)} + SS ${eur(l.ss_empresa)}` : ''}</small></span><b>${eur(l.importe)}</b></div>`;
  function desglose(m, por, dentro, otro) {
    const grupos = agruparCierre(m.detalle || [], por);
    if (por === 'bloque') grupos.sort((a, b) => ORDEN_BLOQUES_CIERRE.indexOf(a.nombre) - ORDEN_BLOQUES_CIERRE.indexOf(b.nombre));
    return grupos.map(g => nivel(g.nombre, g.total, m.gastos, agruparCierre(g.lineas, dentro).map(h =>
      nivel(por === 'bloque' ? nombreGrupoCierre(g.nombre, h.nombre) : h.nombre, h.total, m.gastos, [...h.lineas].sort((a, b) => b.importe - a.importe).map(l => linea(l, otro)).join(''), true)).join(''))).join('') || '<p class="pv-vacio">Sin gastos este mes</p>';
  }
  function mes() {
    const m = mesActual(), corto = m.nombre.slice(0, 3).toLowerCase();
    const semanas = (m.semanas || []).map(w => `<tr><td><b>${w.desde === w.hasta ? w.desde : w.desde + ' al ' + w.hasta} ${corto}</b></td><td class="n">${eur(w.confirmados)}<small>${w.n_facturas} ${w.n_facturas === 1 ? 'factura' : 'facturas'}</small></td><td class="n">${eur(w.no_confirmados)}<small>${w.n_no_confirmados} ${w.n_no_confirmados === 1 ? 'proyecto' : 'proyectos'}</small></td><td class="n"><b>${eur(w.confirmados + w.no_confirmados)}</b></td></tr>`).join('');
    return `${cifras(m, 'de ' + m.nombre.toLowerCase())}
      <div class="ct-dos"><div class="pv-panel g-vidrio"><h3>Gastos por tipo <span class="ct-ley">Pulsa para ver el detalle</span></h3>${desglose(m, 'bloque', 'grupo', 'departamento')}</div>
      <div class="pv-panel g-vidrio"><h3>Gastos por departamento</h3>${desglose(m, 'departamento', 'bloque', 'grupo')}</div></div>
      <div class="pv-panel g-vidrio hd-lista"><div class="hd-lista-cab"><h3>Ingresos por semana</h3><small class="pv-sutil">Sin IVA. Facturas por fecha de emisión y no confirmados por fecha de entrega.</small></div>
        <div class="pv-tabla-wrap"><table class="pv-tabla"><thead><tr><th>Semana</th><th class="n">Facturas</th><th class="n">No confirmados</th><th class="n">Total</th></tr></thead><tbody>${semanas || '<tr><td colspan="4" class="pv-vacio">Sin ingresos este mes</td></tr>'}</tbody></table></div></div>`;
  }
  function cierre() {
    const hoy = new Date().getFullYear(), esMes = S.vista === 'mes', m = mesActual();
    const barra = `<div class="pv-barra">${esMes ? periodo(`${m ? m.nombre : ''} ${S.anio}`, m && S.mes > 1, m && S.mes < 12, 'pasomes') : periodo('Año ' + S.anio, true, S.anio < hoy, 'pasoanio')}
      ${esMes && m ? `<div class="pv-acciones"><button class="pv-boton prim" data-pdf>${I.doc}Informe PDF</button></div>` : ''}</div>`;
    return barra + (D.cierre ? (esMes ? mes() : anio()) : aviso('cierre', 'Calculando el cierre del año…'));
  }
  const aviso = (k, t) => `<div class="pv-panel g-vidrio pv-vacio">${FALLO[k] ? `No se ha podido cargar: ${esc(FALLO[k])} <button class="pv-enlace" data-reintentar="${k}">Reintentar</button>` : t}</div>`;

  // ── Tablas de fianzas y avisos ──
  const etq = (t, c) => `<span class="cb-etq ${c}">${t}</span>`;
  const quien = (x, ref) => `<b>${esc(x.cliente || 'Sin nombre')}</b><small>${ref}${x.comercial ? ' · ' + esc(x.comercial) : ''}</small>`;
  const proyecto = p => quien(p, 'Proyecto ' + enlaceProyectoRentman(p.proyecto_id || p.id, esc(p.numero_proyecto || p.numero)));
  const COL_FIANZAS = [['Cliente', 'cliente', proyecto], ['Evento', 'fecha_evento', f => esc(fecha(f.fecha_evento)) || '—'], ['Estado', 'estado_fianza', f => etq(esc(f.estado_fianza_id === '1' ? 'Por devolver' : f.estado_fianza_id === '0' ? 'Por cobrar' : f.estado_fianza), { 0: 'aviso', 1: 'mal', 2: 'bien' }[f.estado_fianza_id] || '')],
    ['Fianza', 'importe_fianza', f => `<b>${eur(f.importe_fianza)}</b>`, 1], ['Devuelto', 'importe_devuelto', f => f.importe_devuelto > 0 ? eur(f.importe_devuelto) : '—', 1], ['Forma de pago', 'forma_pago', f => esc(f.forma_pago || '—')],
    ['Op. cobro', 'num_operacion_tpv_cobro', f => esc(f.num_operacion_tpv_cobro || '—')], ['Op. devolución', 'num_operacion_tpv_devolucion', f => esc(f.num_operacion_tpv_devolucion || '—')]];
  const COLUMNAS = {
    sinregistro: [['Cliente', 'cliente', f => quien(f, 'Factura ' + enlaceFacturaRentman(f.factura_id, esc(f.numero_factura)))], ['Factura', 'numero_factura', f => esc(f.numero_factura)], ['Fecha', 'fecha_entrega', f => esc(f.fecha_entrega || '—')], ['Importe', 'importe_con_iva', f => `<b>${eur(f.importe_con_iva)}</b>`, 1]],
    nocuadran: [['Cliente', 'cliente', proyecto], ['Proyecto', 'numero', p => esc(p.numero)], ['Esperado', 'valor_esperado', p => eur(p.valor_esperado), 1], ['Cobrado', 'total_cobrado_formulario', p => eur(p.total_cobrado_formulario), 1], ['Diferencia', 'diferencia', p => `<b class="cb-mal">${eur(p.diferencia)}</b>`, 1]],
    facturar: [['Cliente', 'cliente', proyecto], ['Proyecto', 'numero', p => esc(p.numero)], ['Valor', 'valor_proyecto', p => eur(p.valor_proyecto), 1], ['Facturado', 'total_facturado', p => eur(p.total_facturado), 1], ['Por facturar', 'pendiente_facturar', p => `<b class="cb-aviso">${eur(p.pendiente_facturar)}</b>`, 1]]
  };
  const ordenDe = () => S.orden[S.vista] || (AVISOS[S.vista] ? AVISOS[S.vista].orden : ['fecha_evento', false]);
  function filasTabla(lista) {
    const cols = COLUMNAS[S.vista] || COL_FIANZAS, [campo, asc] = ordenDe();
    // La fecha de la fianza viene en ISO: se ordena como texto, no con parsearFechaDDMMYYYY
    const orden = campo === 'fecha_evento' ? [...lista].sort((a, b) => String(a.fecha_evento || '').localeCompare(String(b.fecha_evento || '')) * (asc ? 1 : -1)) : ordenarLista(lista, { campo, asc });
    const abre = x => S.vista === 'sinregistro' ? `data-factura="${esc(x.numero_factura)}" data-id="${esc(x.factura_id || '')}" data-nombre="${esc(x.cliente)}" title="Ver la factura"` : `data-proyecto="${esc(x.proyecto_id || x.id || '')}" title="Abrir el proyecto en Rentman"`;
    return `<div class="pv-tabla-wrap"><table class="pv-tabla cb-tabla"><thead><tr>${cols.map(c => `<th class="${c[3] ? 'n' : ''}" ${campo === c[1] ? `aria-sort="${asc ? 'ascending' : 'descending'}"` : ''}><button data-orden="${c[1]}">${c[0]}${campo === c[1] ? (asc ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${orden.slice(0, S.tope).map(x => `<tr ${abre(x)}>${cols.map(c => `<td class="${c[3] ? 'n' : ''}" data-t="${c[0]}">${c[2](x)}</td>`).join('')}</tr>`).join('') || `<tr class="cb-vacia"><td colspan="${cols.length}" class="pv-vacio">${S.buscar || S.importe || S.forma ? 'No hay nada con estos filtros. <button class="pv-enlace" data-quitar>Quitar filtros</button>' : 'No hay nada pendiente aquí'}</td></tr>`}</tbody></table></div>
      ${lista.length > S.tope ? `<div class="cb-mas"><button class="pv-boton g-vidrio" data-mas>Ver más (${S.tope} de ${miles(lista.length)})</button></div>` : ''}`;
  }
  function tabla() {
    const A = AVISOS[S.vista];
    if (!A) {
      const r = fianzas(D.fianzas, S);
      return { cab: `${miles(r.lista.length)} ${r.lista.length === 1 ? 'fianza' : 'fianzas'} <span>${eur(r.total)}</span>`, cuerpo: filasTabla(r.lista) };
    }
    const b = normal(S.buscar).trim(), l = A.lista(D.financiero.auditoria).filter(x => !b || normal(x.cliente).includes(b) || String(x.numero_factura || x.numero || '').includes(b));
    return { cab: `${miles(l.length)} ${A.nombre[l.length === 1 ? 0 : 1]} <span>${eur(l.reduce((t, x) => t + num(A.importe(x)), 0))}</span>`, cuerpo: filasTabla(l) };
  }
  function lista() {
    const k = AVISOS[S.vista] ? 'financiero' : 'fianzas';
    if (!D[k]) return aviso(k, k === 'fianzas' ? 'Leyendo las fianzas…' : 'Cruzando datos…');
    const t = tabla(), esF = k === 'fianzas';
    const formas = esF ? [...new Set(D.fianzas.filter(f => FIANZAS[S.vista].estado === null || f.estado_fianza_id === FIANZAS[S.vista].estado).map(f => f.forma_pago).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')) : [];
    return `<div class="pv-panel g-vidrio hd-lista"><div class="hd-lista-cab"><h3 id="ct-cab">${t.cab}</h3>
        ${esF ? `<label class="pv-buscar g-vidrio ct-importe"><input id="ct-importe" inputmode="decimal" aria-label="Importe exacto" placeholder="Importe exacto" value="${esc(S.importe)}"></label>` : ''}
        <label class="pv-buscar g-vidrio">${I.lupa}<input id="ct-buscar" aria-label="Buscar" placeholder="${esF ? 'Cliente, proyecto o nº de operación' : 'Cliente o número'}" value="${esc(S.buscar)}"></label>
        ${esF ? `<button class="pv-boton g-vidrio" data-rentman ${S.aviso === 'leyendo' ? 'disabled' : ''}>${I.recargar}${S.aviso === 'leyendo' ? 'Leyendo Rentman…' : 'Actualizar desde Rentman'}</button>` : ''}</div>
      ${S.aviso && S.aviso !== 'leyendo' ? `<div class="hd-aviso-linea">${esc(S.aviso)}</div>` : ''}
      ${formas.length > 1 ? `<div class="hd-lista-cab"><div class="pv-chips">${['', ...formas].map(f => `<button class="pv-chip ${S.forma === f ? 'activo' : ''}" data-forma="${esc(f)}">${esc(f || 'Todas las formas de pago')}</button>`).join('')}</div></div>` : ''}
      <div id="ct-tabla">${t.cuerpo}</div></div>`;
  }

  // ── Informe semanal ──
  const ddmm = iso => fecha(iso).slice(0, 5);
  const domingo = l => { const x = new Date(l + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 6); return x.toISOString().slice(0, 10); };
  function semanal() {
    const d = D.semanal;
    if (!d) return aviso('semanal', 'Cargando los informes…');
    const p = d.pendientes.find(x => x.lunes === S.lunes) || d.pendientes.find(x => x.lunes === d.sugerido) || d.pendientes[0];
    const generar = p ? `<div class="pv-panel g-vidrio ct-generar"><div class="hd-impo-cab k-resumen"><span class="hd-sit-ico">${I.doc}</span><span><b>Semana ${p.semana}, del ${ddmm(p.lunes)} al ${ddmm(p.domingo)}</b><small id="ct-msg">Se genera una sola vez y el PDF queda guardado con las cifras de ese momento.</small></span><button class="pv-boton prim" data-generar="${esc(p.lunes)}">${I.doc}Generar y guardar PDF</button></div>
        ${d.pendientes.length > 1 ? `<div class="pv-chips">${d.pendientes.map(x => `<button class="pv-chip ${x === p ? 'activo' : ''}" data-lunes="${esc(x.lunes)}">Semana ${x.semana} <em>${ddmm(x.lunes)}</em></button>`).join('')}</div>` : ''}</div>` : '';
    const cifra = r => `${eur(r.conIva)}<small>${r.proyectos} ${r.proyectos === 1 ? 'proyecto' : 'proyectos'}</small>`;
    const filas = d.informes.map(i => `<tr data-informe="${esc(i.lunes)}" data-nombre="Informe semanal · semana ${esc(i.semana)}" title="Ver el PDF"><td data-t="Semana"><b>Semana ${esc(i.semana)}</b><small>${ddmm(i.lunes)} al ${fecha(domingo(i.lunes))}</small></td><td class="n" data-t="No confirmados">${cifra(i.resumen.noConfirmados)}</td><td class="n" data-t="Resto">${cifra(i.resumen.resto)}</td>
        <td data-t="Generado">${esc(i.generado_por || '')}<small>${new Date(i.generado_en).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></td><td class="n" data-t=""><a class="pv-boton g-vidrio" href="/api/informe-semanal/pdf?lunes=${encodeURIComponent(i.lunes)}&descargar=1">${I.entra}Descargar</a></td></tr>`).join('');
    return `${generar}<div class="pv-panel g-vidrio hd-lista"><div class="hd-lista-cab"><h3>${miles(d.informes.length)} ${d.informes.length === 1 ? 'informe guardado' : 'informes guardados'}</h3><small class="pv-sutil">Ventas de lunes a domingo por fecha de inicio del evento, con IVA.</small></div>
      <div class="pv-tabla-wrap"><table class="pv-tabla cb-tabla"><thead><tr><th>Semana</th><th class="n">No confirmados</th><th class="n">Resto de proyectos</th><th>Generado</th><th></th></tr></thead><tbody>${filas || '<tr class="cb-vacia"><td colspan="5" class="pv-vacio">Aún no se ha generado ningún informe</td></tr>'}</tbody></table></div></div>`;
  }

  // ── Pantalla ──
  const esInforme = v => v === 'semanal' || !!AVISOS[v];
  const veSemanal = () => ['Direccion', 'Contabilidad'].includes((usuarioActual || {}).rol);
  const menuDe = v => 'menu-item-' + (v === 'semanal' ? 'fin-informe-semanal' : AVISOS[v] ? 'fin-auditoria' : FIANZAS[v] ? 'fin-fianzas' : 'fin-cierre-mensual');
  const enPantalla = () => pantallaMenuActiva === menuDe(S.vista);
  function pintar() {
    if (!enPantalla()) return;
    const v = S.vista, titulo = v === 'semanal' ? 'Informe semanal' : AVISOS[v] ? AVISOS[v].titulo : FIANZAS[v] ? 'Fianzas' : 'Cierre mensual';
    document.getElementById('content-title').textContent = 'Financiero · ' + titulo;
    // Al llegar otros datos se repinta: que no se pierda lo que se está escribiendo
    const foco = document.activeElement && /^ct-/.test(document.activeElement.id) ? document.activeElement : null, id = foco && foco.id, pos = foco && foco.selectionStart;
    document.getElementById('content-body').innerHTML = `<div id="cb-root" class="pv-root ct">${botones()}${v === 'semanal' ? semanal() : v === 'anio' || v === 'mes' ? cierre() : lista()}</div>`;
    document.getElementById('cb-root').onclick = pulsar;
    [['ct-buscar', 'buscar'], ['ct-importe', 'importe']].forEach(([i, k]) => { const e = document.getElementById(i); if (e) e.oninput = () => { S[k] = e.value; S.tope = TOPE; soloTabla(); }; });
    const e = id && document.getElementById(id);
    if (e) { e.focus(); e.setSelectionRange(pos, pos); }
  }
  function soloTabla() { const t = tabla(); document.getElementById('ct-cab').innerHTML = t.cab; document.getElementById('ct-tabla').innerHTML = t.cuerpo; }

  async function pedir(k, url, guardar) {
    const t = turno[k] = (turno[k] || 0) + 1;
    delete FALLO[k];
    try {
      const r = await fetch(url), j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || 'el servidor no ha respondido bien');
      if (t !== turno[k]) return; // ya se ha pedido otro año
      guardar(j);
    } catch (e) { if (t !== turno[k]) return; FALLO[k] = e.message; }
    pintar();
  }
  const PEDIR = {
    cierre: () => { D.cierre = null; return pedir('cierre', '/api/cierre-mensual?anio=' + S.anio, j => {
      D.cierre = cierreMensualDataActual = j; // informeCierrePDF lo lee de ahí
      const con = j.meses.filter(m => m.ingresos > 0 || m.gastos > 0), hoy = new Date();
      // El mes en curso o, si es otro año, el último con datos (los pagos anuales llegan hasta diciembre)
      if (!S.mes) S.mes = S.anio === hoy.getFullYear() ? hoy.getMonth() + 1 : (con.length ? con[con.length - 1].mes : 12);
    }); },
    fianzas: () => pedir('fianzas', '/api/fianzas', j => { D.fianzas = j.data || []; if (enPantalla() && FIANZAS[S.vista]) actualizarIndicadorFecha(j.ultima_actualizacion); }),
    semanal: () => pedir('semanal', '/api/informe-semanal', j => { D.semanal = j; }),
    financiero: () => {
      if (financieroDataGlobal) { D.financiero = financieroDataGlobal; pintar(); return; }
      return pedir('financiero', '/api/financiero', j => { D.financiero = financieroDataGlobal = j; });
    }
  };

  // Desde el menú se vuelven a leer los datos; entre botones se usan los ya leídos
  function abrir(vista) {
    ir(vista, () => { ['cierre', 'fianzas', 'semanal', 'financiero'].forEach(k => { D[k] = null; delete FALLO[k]; }); S.anio = new Date().getFullYear(); S.mes = 0; S.lunes = ''; });
    return Promise.all((esInforme(vista) ? ['financiero', ...(veSemanal() ? ['semanal'] : [])] : ['cierre', 'fianzas']).map(k => PEDIR[k]()));
  }
  function ir(vista, antes) {
    if (antes) antes();
    Object.assign(S, { vista, buscar: '', importe: '', forma: '', tope: TOPE, aviso: S.aviso === 'leyendo' ? S.aviso : '' });
    if (pantallaMenuActiva !== menuDe(vista)) marcarMenuActivo(menuDe(vista));
    pintar();
  }

  function pulsar(e) {
    const b = e.target.closest('button, a, tr, summary');
    if (!b || b.tagName === 'A' || b.tagName === 'SUMMARY') return;
    const d = b.dataset;
    if (d.ir) return ir(d.ir);
    if (d.mes) { S.mes = +d.mes; return ir('mes'); }
    if (d.pasomes) { S.mes += +d.pasomes; return pintar(); }
    if (d.pasoanio) { S.anio += +d.pasoanio; S.mes = 0; const p = PEDIR.cierre(); pintar(); return p; }
    if (d.reintentar) { const p = PEDIR[d.reintentar](); pintar(); return p; }
    if ('pdf' in d) return informeCierrePDF(S.mes);
    if ('quitar' in d) { Object.assign(S, { buscar: '', importe: '', forma: '' }); return pintar(); }
    if ('mas' in d) { S.tope += TOPE; return soloTabla(); }
    if ('forma' in d) { S.forma = d.forma; S.tope = TOPE; return pintar(); }
    if (d.orden) { const [c, asc] = ordenDe(); S.orden[S.vista] = [d.orden, c === d.orden ? !asc : true]; return soloTabla(); }
    if ('rentman' in d) return releerRentman();
    if (d.lunes) { S.lunes = d.lunes; return pintar(); }
    if (d.generar) return generar(b);
    if (d.informe) return hdVer('/api/informe-semanal/pdf?lunes=' + encodeURIComponent(d.informe), d.nombre);
    if (d.factura) return cobros.verFactura(d);
    if (d.proyecto) window.open(`${RENTMAN_WEB}/projects/${d.proyecto}/details`, 'rentman');
  }
  async function releerRentman() {
    S.aviso = 'leyendo'; pintar();
    try {
      const r = await fetch('/api/fianzas/recargar', { method: 'POST' }), j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || 'el servidor no ha respondido bien');
      S.aviso = '';
      await PEDIR.fianzas();
    } catch (e) { S.aviso = 'No se ha podido leer Rentman: ' + e.message; pintar(); }
  }
  async function generar(b) {
    const msg = document.getElementById('ct-msg'), lunes = b.dataset.generar;
    b.disabled = true; msg.textContent = 'Generando el PDF…';
    try {
      const r = await fetch('/api/informe-semanal/generar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lunes }) }), j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || 'el servidor no ha respondido bien');
      S.lunes = '';
      if (enPantalla()) hdVer('/api/informe-semanal/pdf?lunes=' + encodeURIComponent(j.informe.lunes), 'Informe semanal · semana ' + j.informe.semana);
      await PEDIR.semanal();
    } catch (e) { b.disabled = false; msg.textContent = 'No se ha podido generar: ' + e.message; msg.className = 'cb-mal'; }
  }

  const publico = { abrir, fianzas, leerImporte };
  if (typeof module !== 'undefined' && module.exports) module.exports = publico;
  else window.contabilidad = publico;
})();
