// Financiero → Resumen (24 dic 2026). Una sola pantalla para saber cómo va el
// dinero: cifras del periodo elegido, evolución por meses, quién debe y qué hay
// que mirar. Todo sale de /api/financiero (financieroDataGlobal), sin más llamadas.
(() => {
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const FORMAS = { 'transferencia': 'Transferencia', 'tpv-marbella': 'TPV Marbella', 'tpv-monda': 'TPV Monda', 'efectivo-marbella': 'Efectivo Marbella', 'efectivo-monda': 'Efectivo Monda',
    'fianza-transferencia': 'Fianza aplicada (transferencia)', 'fianza-efectivo-marbella': 'Fianza aplicada (efectivo Marbella)', 'fianza-efectivo-monda': 'Fianza aplicada (efectivo Monda)' };
  const S = { periodo: 'anio', verDeudores: false };
  let D = null;

  const num = v => parseFloat(v) || 0;
  const eur0 = v => Math.round(num(v)).toLocaleString('es-ES', { useGrouping: 'always' }) + '\u00a0€';
  // Admite dd/mm/aaaa (como llega de Rentman, con o sin hora) y aaaa-mm-dd
  function fecha(t) {
    const s = String(t || '');
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  // Periodo elegido [desde, hasta) y el mismo tramo del año anterior
  function rango(periodo, hoy = new Date()) {
    const a = hoy.getFullYear(), m = hoy.getMonth(), manana = new Date(a, m, hoy.getDate() + 1);
    const r = {
      mes: [new Date(a, m, 1), manana, MESES_LARGOS[m]],
      pasado: [new Date(a, m - 1, 1), new Date(a, m, 1), MESES_LARGOS[(m + 11) % 12]],
      anio: [new Date(a, 0, 1), manana, String(a)],
      anterior: [new Date(a - 1, 0, 1), new Date(a, 0, 1), String(a - 1)]
    }[periodo];
    if (!r) return { desde: null, hasta: null, texto: 'todo el histórico' };
    const menos = d => new Date(d.getFullYear() - 1, d.getMonth(), d.getDate());
    return { desde: r[0], hasta: r[1], texto: r[2], antes: { desde: menos(r[0]), hasta: menos(r[1]) } };
  }
  const dentro = (f, r) => !r.desde || (f && f >= r.desde && f < r.hasta);

  const sinIva = f => f.importe_sin_iva != null ? num(f.importe_sin_iva) : num(f.importe_con_iva) / 1.21;

  function calcular(data, periodo, hoy = new Date()) {
    const r = rango(periodo, hoy);
    const facturas = data.cruce_facturas || [];
    const del = facturas.filter(f => dentro(fecha(f.fecha_emision), r));
    const suma = (l, fn) => Math.round(l.reduce((s, x) => s + fn(x), 0) * 100) / 100;
    const agrupar = pares => {
      const o = {};
      pares.forEach(([k, v]) => { o[k] = (o[k] || 0) + v; });
      return Object.entries(o).map(([nombre, total]) => ({ nombre, total: Math.round(total * 100) / 100 })).sort((x, y) => y.total - x.total);
    };
    const conIva = suma(del, f => num(f.importe_con_iva));
    const cobrado = suma(del.filter(f => f.esta_pagada === 'SI'), f => num(f.importe_con_iva));
    const antes = r.antes ? facturas.filter(f => dentro(fecha(f.fecha_emision), r.antes)) : [];
    return {
      texto: r.texto, n: del.length,
      facturado: suma(del, sinIva), antes: antes.length ? suma(antes, sinIva) : null,
      pnc: suma((data.cruce_pnc || []).filter(p => dentro(fecha(p.fecha_entrega), r)), p => num(p.total_cobrado_formulario)),
      conIva, cobrado, parte: conIva > 0 ? Math.max(0, Math.min(100, Math.round(cobrado / conIva * 100))) : null,
      comerciales: agrupar(del.filter(f => f.comercial).map(f => [f.comercial, sinIva(f)])),
      // Mismo criterio que la pantalla anterior: cada cobro suma a su método, solo métodos de dinero real
      formas: agrupar(del.flatMap(f => (f.pagos_caja || []).filter(p => FORMAS[p.metodo_pago]).map(p => [FORMAS[p.metodo_pago], Math.abs(num(p.importe))])))
    };
  }
  function porMeses(data, anio) {
    const este = Array(12).fill(0), otro = Array(12).fill(0);
    (data.cruce_facturas || []).forEach(f => {
      const d = fecha(f.fecha_emision); if (!d) return;
      if (d.getFullYear() === anio) este[d.getMonth()] += sinIva(f);
      else if (d.getFullYear() === anio - 1) otro[d.getMonth()] += sinIva(f);
    });
    return { este, otro };
  }

  function grafica(data) {
    const hoy = new Date(), anio = S.periodo === 'anterior' ? hoy.getFullYear() - 1 : hoy.getFullYear();
    const { este, otro } = porMeses(data, anio), hayOtro = otro.some(v => v);
    const max = Math.max(1, ...este, ...otro);
    const paso = [1, 2, 2.5, 5, 10].map(x => x * 10 ** Math.floor(Math.log10(max / 3))).find(x => x * 4 >= max) || max;
    const tope = Math.ceil(max / paso) * paso, lineas = [];
    for (let v = 0; v <= tope + 1; v += paso) lineas.push(v);
    const corto = v => v >= 1000 ? (v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' mil' : String(v);
    const alto = v => Math.max(0, v / tope * 100);
    return `<section class="fr-panel g-vidrio fr-meses">
      <div class="fr-cab"><h3>Facturado por mes, sin IVA</h3>
        ${hayOtro ? `<div class="fr-leyenda"><span><i class="este"></i>${anio}</span><span><i class="otro"></i>${anio - 1}</span></div>` : `<span class="fr-sutil">${anio}</span>`}</div>
      <div class="fr-grafica">
        <div class="fr-eje">${lineas.map(v => `<span style="bottom:${v / tope * 100}%">${corto(v)}</span>`).join('')}</div>
        <div class="fr-plano">${lineas.map(v => `<hr style="bottom:${v / tope * 100}%">`).join('')}
          ${MESES.map((m, i) => `<div class="fr-mes" tabindex="0" aria-label="${MESES_LARGOS[i]}: ${eur0(este[i])}${hayOtro ? `, ${anio - 1}: ${eur0(otro[i])}` : ''}">
            <div class="fr-barras">${hayOtro ? `<i class="otro" data-alto="${alto(otro[i])}"></i>` : ''}<i class="este" data-alto="${alto(este[i])}"></i></div><small>${m}</small>
            <div class="fr-globo"><b>${MESES_LARGOS[i]}</b><span>${anio}<strong>${eur0(este[i])}</strong></span>${hayOtro ? `<span>${anio - 1}<strong>${eur0(otro[i])}</strong></span>` : ''}</div></div>`).join('')}
        </div>
      </div></section>`;
  }

  function barras(titulo, lista, nota) {
    const max = Math.max(1, ...lista.map(x => x.total));
    return `<section class="fr-panel g-vidrio"><div class="fr-cab"><h3>${titulo}</h3><span class="fr-sutil">${nota}</span></div>
      ${lista.length ? lista.map(x => `<div class="fr-barra"><span title="${escU(x.nombre)}">${escU(x.nombre)}</span><b>${eur0(x.total)}</b><div><i data-ancho="${Math.max(0, x.total / max * 100)}"></i></div></div>`).join('') : '<p class="fr-vacio">Nada en este periodo.</p>'}</section>`;
  }

  function pintar(data) {
    D = data;
    const c = calcular(data, S.periodo), k = data.kpis || {};
    const vencidas = (data.facturas_vencidas || []).filter(f => num(f.pendiente_cobro) > 0.05).length;
    const dif = c.antes > 0 ? Math.round((c.facturado - c.antes) / c.antes * 100) : null;
    const chips = [['mes', 'Este mes'], ['pasado', 'Mes pasado'], ['anio', 'Este año'], ['anterior', 'Año pasado'], ['todo', 'Todo']];
    const avisos = [
      ['sin-registro', data.facturas_sin_registro_caja, 'factura pagada sin apuntar en Caja', 'facturas pagadas sin apuntar en Caja'],
      ['pend-facturar', data.proyectos_pendientes_facturar, 'proyecto con importe por facturar', 'proyectos con importe por facturar'],
      ['pnc-no-cuadran', data.pnc_que_no_cuadran, 'PNC que no cuadra', 'PNC que no cuadran']
    ].filter(a => a[1]);
    const todos = data.top_clientes_pendientes || [], deudores = S.verDeudores ? todos : todos.slice(0, 8);
    const maxD = Math.max(1, ...todos.map(x => num(x.pendiente)));
    document.getElementById('content-body').innerHTML = `<div class="fr" id="fr-raiz">
      <div class="fr-periodos" role="group" aria-label="Periodo">${chips.map(([id, t]) => `<button class="fr-chip ${S.periodo === id ? 'activo' : ''}" aria-pressed="${S.periodo === id}" data-periodo="${id}">${t}</button>`).join('')}</div>
      <div class="fr-cifras">
        <div class="fr-cifra g-vidrio grande"><small>Facturado sin IVA · ${c.texto}</small><strong>${eur0(c.facturado)}</strong>
          <span class="fr-sutil">${dif === null ? `${c.n} facturas` : `<b class="${dif < 0 ? 'baja' : 'sube'}">${dif < 0 ? '▼' : '▲'} ${Math.abs(dif)} %</b> frente a las mismas fechas del año anterior`}</span>
          ${c.pnc ? `<span class="fr-sutil">Además, ${eur0(c.pnc)} de PNC cobrados</span>` : ''}</div>
        <div class="fr-cifra g-vidrio"><small>Ya cobrado · ${c.texto}</small><strong>${eur0(c.cobrado)}</strong>
          <span class="fr-sutil">${c.parte === null ? 'Sin facturas en este periodo' : `${c.parte} % de ${eur0(c.conIva)} con IVA`}</span><div class="fr-pista"><i data-ancho="${c.parte || 0}"></i></div></div>
        <button class="fr-cifra g-vidrio" data-ir="cobros"><small>Pendiente de cobro · hoy</small><strong>${eur0(k.total_pendiente)}</strong><span class="fr-sutil">Con IVA, de todas las facturas</span><em>Ver cobros</em></button>
        <button class="fr-cifra g-vidrio ${vencidas ? 'mal' : ''}" data-ir="vencidas"><small>De eso, ya vencido</small><strong>${eur0(k.total_vencidas)}</strong><span class="fr-sutil">${vencidas === 1 ? '1 factura' : vencidas + ' facturas'}</span><em>Ver vencidas</em></button>
      </div>
      ${avisos.length ? `<section class="fr-panel g-vidrio fr-avisos"><h3>Hay que mirar</h3>${avisos.map(a => `<button data-aviso="${a[0]}"><b>${a[1]}</b> ${a[1] === 1 ? a[2] : a[3]}</button>`).join('')}</section>` : ''}
      <div class="fr-dos">${grafica(data)}
        <section class="fr-panel g-vidrio"><div class="fr-cab"><h3>Quién debe más</h3><span class="fr-sutil">hoy, con IVA</span></div>
          ${deudores.length ? deudores.map(x => `<button class="fr-barra mal" data-cliente="${escU(x.cliente)}" title="Abrir su extracto"><span>${escU(x.cliente)}</span><b>${eur0(x.pendiente)}</b><div><i data-ancho="${num(x.pendiente) / maxD * 100}"></i></div></button>`).join('') : '<p class="fr-vacio">Nadie debe nada.</p>'}
          ${todos.length > 8 ? `<button class="fr-mas" data-mas>${S.verDeudores ? 'Ver menos' : `Ver los ${todos.length} primeros`}</button>` : ''}</section></div>
      <div class="fr-dos igual">${barras('Por comercial', c.comerciales, `facturado sin IVA · ${c.texto}`)}${barras('Cómo han pagado', c.formas, `cobrado con IVA · ${c.texto}`)}</div>
    </div>`;
    const raiz = document.getElementById('fr-raiz');
    raiz.addEventListener('click', pulsar);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      raiz.querySelectorAll('[data-ancho]').forEach(i => { i.style.width = i.dataset.ancho + '%'; });
      raiz.querySelectorAll('[data-alto]').forEach(i => { i.style.height = i.dataset.alto + '%'; });
    }));
  }

  function pulsar(ev) {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.periodo) { S.periodo = d.periodo; return pintar(D); }
    if ('mas' in d) { S.verDeudores = !S.verDeudores; return pintar(D); }
    if (d.aviso) return irAControlPagosConFiltro(d.aviso);
    if (d.ir === 'cobros') { marcarMenuActivo('menu-item-fin-control-pagos'); return cargarFinanciero(); }
    if (d.ir === 'vencidas') { marcarMenuActivo('menu-item-fin-vencidas'); return cargarFinancieroVencidas(); }
    if (d.cliente) return cargarExtractoCliente().then(() => { extractoClienteActual = d.cliente; pintarExtractoCliente(); });
  }

  const publico = { pintar, calcular, porMeses, rango };
  if (typeof module !== 'undefined' && module.exports) module.exports = publico;
  else window.finResumen = publico;
})();
