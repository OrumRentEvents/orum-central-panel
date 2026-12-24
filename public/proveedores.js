/* ================================================================
   ORUM Central · Financiero → Facturas Proveedores (interfaz Liquid Glass)
   19 nov 2026. Solo la abre la interfaz glass (public/glass.js sustituye
   cargarFacturasProveedores); el diseño clásico sigue con su tabla de siempre.
   NO tiene datos propios: lee /api/facturas-proveedores?detalle=1 y guarda
   con /api/facturas-proveedores/actualizar, igual que la tabla clásica.
   Al entrar se ve el MES EN CURSO (petición del usuario).
   Botones: Mes · Facturas · Albaranes · Proveedores · Vehículos · Comparativa.
   ================================================================ */
(function () {
  const TZ = 'Europe/Madrid';
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  // Mismos tipos que lib/lecturaFacturas.js (TIPOS_GASTO_VEHICULO)
  const TIPOS_VEH = {
    combustible: { n: 'Combustible', c: '#C9822B' }, adblue: { n: 'AdBlue', c: '#5B8DEF' }, neumaticos: { n: 'Neumáticos', c: '#4A4540' },
    reparacion: { n: 'Reparación', c: '#C0392B' }, revision: { n: 'Revisión', c: '#2E9D5B' }, itv: { n: 'ITV', c: '#8E6CC9' },
    seguro: { n: 'Seguro', c: '#3C8C93' }, lavado: { n: 'Lavado', c: '#7FB4D9' }, peajes: { n: 'Peajes y parking', c: '#B8956A' },
    renting: { n: 'Renting', c: '#9C7A54' }, otro: { n: 'Otro', c: '#A9A196' },
    sin: { n: 'Sin tipo', c: '#D9D2C7' } // gasto de vehículo al que aún no se le ha puesto tipo
  };
  // Las de su rol (lib/formasPago.js); una factura antigua conserva su «Tarjeta» hasta cambiarla.
  const formasPago = actual => { const l = ORUMSubirFactura.FORMAS_PAGO; return actual && !l.includes(actual) ? [actual, ...l] : l; };
  const PALETA = ['#B8956A', '#5B8DEF', '#2E9D5B', '#C9822B', '#8E6CC9', '#3C8C93', '#C0392B', '#A9A196'];

  const S = {
    pestana: 'mes', mes: null, todoAnio: false, d: null, cargando: false,
    filtro: '', buscar: '', depto: '', abierta: null, vehiculos: null,
    alb: null, albFact: {}, albDias: 45, albAbierto: null, albCruce: null, // albaranes (3 dic 2026)
    albReq: new Set(), albPorFact: {} // «requiere albarán» por proveedor y nº de albaranes por factura (9 dic 2026)
  };

  // ── Utilidades ──
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => parseFloat(v) || 0;
  const eur = v => num(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + ' €';
  const eur0 = v => Math.round(num(v)).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €';
  const hoyMes = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  // Logística (24 nov 2026, usuario): solo consulta; el servidor bloquea los cambios.
  const soloLectura = () => (usuario() || {}).rol === 'Logistica';
  const usuario = () => { try { return usuarioActual || window.usuarioActual || null; } catch (e) { return window.usuarioActual || null; } };
  const normal = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const iniciales = s => String(s || '?').replace(/[^A-Za-zÁÉÍÓÚÑ0-9 ]/gi, ' ').trim().split(/\s+/).filter(w => w.length > 1 && !/^(SL|SA|SLU|SAU|DE|LA|EL|Y)$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const colorDe = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 997; return PALETA[h % PALETA.length]; };
  const mesOk = f => f.mes >= 1 && f.mes <= 12; // hay alguna fecha mal escrita (p. ej. 08/19/2026)
  const mesDe = f => (f.anio && mesOk(f)) ? f.anio + '-' + String(f.mes).padStart(2, '0') : '';
  const baseDe = f => num(f.importeBase_propio ?? f.importeBase);
  const ivaDe = f => num(f.iva_propio ?? f.iva);
  const anioSel = () => Number(S.mes.slice(0, 4));
  const mesSel = () => Number(S.mes.slice(5, 7));
  const textoMes = m => { const t = MESES[Number(m.slice(5, 7)) - 1]; return t[0].toUpperCase() + t.slice(1) + ' ' + m.slice(0, 4); };
  const sumarMes = (m, n) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const ico = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const I = {
    subir: ico('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
    alerta: ico('<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17v.5"/>'),
    reloj: ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    izq: ico('<path d="m15 6-6 6 6 6"/>'), der: ico('<path d="m9 6 6 6-6 6"/>'), cerrar: ico('<path d="M6 6l12 12M18 6 6 18"/>'),
    euro: ico('<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10h9M4 14h9"/>'), doc: ico('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'),
    lupa: ico('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>'), pago: ico('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>'),
    ojo: ico('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>'), ok: ico('<path d="m5 12 4.5 4.5L19 7"/>'),
    camion: ico('<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/>'),
    holded: ico('<path d="M4 4h16v16H4z"/><path d="M8 12l3 3 5-6"/>'), historial: ico('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/>'),
    papelera: ico('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'), externo: ico('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>'),
    copia: ico('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    nota: ico('<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4M8 9h8M8 13h5"/>'),
    mas: ico('<path d="M12 5v14M5 12h14"/>'), menos: ico('<path d="M5 12h14"/>'), girar: ico('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>'),
    caja: ico('<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>'),
    calendario: ico('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'), grafica: ico('<path d="M4 20h16M7 20v-7M12 20V6M17 20v-10"/>'),
    personas: ico('<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>'),
    imprimir: ico('<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'),
    ajustar: ico('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), ancho: ico('<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>')
  };

  function toast(txt, error) {
    let t = $('pv-toast');
    if (!t) { t = document.createElement('div'); t.id = 'pv-toast'; document.body.appendChild(t); }
    t.textContent = txt; t.className = 'pv-toast visible' + (error ? ' error' : '');
    clearTimeout(t._h); t._h = setTimeout(() => { t.className = 'pv-toast'; }, error ? 5000 : 2000);
  }

  // ── Estado de cada línea ──
  // Orden de prioridad: Contabilizada > Revisar (lectura dudosa) > Sin pago > Pendiente de Holded.
  // Una contabilizada ya no tiene nada pendiente aunque no tenga forma de pago
  // (hay ~80 antiguas así, contabilizadas antes de Holded).
  function estado(f) {
    if (f.contabilizada) return { k: 'ok', n: 'Contabilizada' };
    if (f.confianza && f.confianza !== 'alta') return { k: 'revisar', n: 'Revisar' };
    if (!f.formaPago) return { k: 'sinpago', n: 'Sin pago' };
    return { k: 'holded', n: 'Pendiente Holded' };
  }
  const esVehiculo = f => f.tipoGasto === 'vehiculos' || !!f.matricula || !!f.gastoVehiculo;

  // ── Posibles duplicadas (19 nov 2026) ──
  // Misma fecha, mismo total, proveedor parecido y número parecido (la IA confunde
  // I/1 y O/0, o añade el año delante: «2026 01FCO/47104»). Dos peajes del mismo día
  // con números distintos NO salen. «No es duplicada» las quita de la lista.
  const normNum = s => String(s || '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
  const normProv = s => normal(s).replace(/[^a-z0-9]/g, '').slice(0, 7);
  function distancia(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 99;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const numerosParecidos = (a, b) => { a = normNum(a); b = normNum(b); if (!a || !b) return false; return a === b || (a.length >= 3 && b.includes(a)) || (b.length >= 3 && a.includes(b)) || (a.length >= 6 && distancia(a, b) <= 2); };
  let duplicadasCache = null;
  function duplicadas() {
    if (duplicadasCache) return duplicadasCache;
    const grupos = {}, mapa = {};
    lineas().forEach(f => { const k = f.fecha + '|' + num(f.importeTotal).toFixed(2) + '|' + normProv(f.proveedor); (grupos[k] = grupos[k] || []).push(f); });
    Object.values(grupos).forEach(g => {
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j];
        if (String(a.fileId) === String(b.fileId) || a.noDuplicada || b.noDuplicada || !numerosParecidos(a.numeroFactura, b.numeroFactura)) continue;
        (mapa[a.fileId] = mapa[a.fileId] || []).push(b); (mapa[b.fileId] = mapa[b.fileId] || []).push(a);
      }
    });
    return (duplicadasCache = mapa);
  }
  const esDuplicada = f => !!duplicadas()[f.fileId];
  const PENDIENTES = [
    { k: 'revisar', n: 'Por revisar', d: 'La IA no la leyó con seguridad', ico: 'ojo', f: f => estado(f).k === 'revisar' },
    { k: 'sinpago', n: 'Sin forma de pago', d: 'No pasan a Holded hasta pagarlas', ico: 'pago', f: f => !f.formaPago && !f.contabilizada },
    { k: 'holded', n: 'Pendientes de Holded', d: 'Pagadas, falta aprobarlas', ico: 'holded', f: f => !!f.formaPago && !f.contabilizada },
    { k: 'sinmatricula', n: 'Vehículo sin matrícula', d: 'Gasto de vehículo sin asignar', ico: 'camion', f: f => esVehiculo(f) && !f.matricula },
    // (24 nov 2026, usuario) Facturas cuyo proveedor aún no tiene departamento
    { k: 'sinclasificar', n: 'Sin clasificar', d: 'Proveedor sin departamento', ico: 'alerta', f: f => !(f.desglose_departamentos || []).some(d => d.departamento !== 'Sin clasificar') },
    { k: 'duplicadas', n: 'Posibles duplicadas', d: 'Misma fecha, importe y nº parecido', ico: 'copia', f: f => esDuplicada(f) },
    // (9 dic 2026, usuario) Proveedor marcado «Requiere albarán» y la factura aún sin albarán cruzado
    { k: 'sinalbaran', n: 'Falta albarán', d: 'Su proveedor trabaja con albarán', ico: 'caja', f: f => faltaAlb(f) }
  ];
  const provClave = p => String(p || '').trim().toUpperCase(); // igual que normProv de lib/albaranes.js
  const requiereAlb = p => S.albReq.has(provClave(p));
  const faltaAlb = f => !f.rectificativa && requiereAlb(f.proveedor) && !S.albPorFact[f.fileId];

  // ── Carga ──
  // Albaranes (3 dic 2026): tabla aparte, no cuentan como gasto. Ver lib/albaranes.js
  async function cargarAlbaranes() {
    try {
      const r = await fetch('/api/albaranes'); const j = await r.json();
      if (r.ok && j.ok) {
        S.alb = j.albaranes || []; S.albFact = j.facturas || {}; S.albDias = j.dias_aviso || 45;
        S.albReq = new Set((j.requieren || []).map(provClave));
        S.albPorFact = {}; S.alb.forEach(a => { if (a.factura_file_id) S.albPorFact[a.factura_file_id] = (S.albPorFact[a.factura_file_id] || 0) + 1; });
      }
    } catch (e) { if (!S.alb) S.alb = []; }
  }
  async function cargar() {
    S.cargando = true; pintar();
    const pa = cargarAlbaranes();
    try {
      const r = await fetch('/api/facturas-proveedores?detalle=1');
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      S.d = d; duplicadasCache = null;
      try { facturasProveedoresDataGlobal = d; } catch (e) { /* la usa eliminarFacturaProveedor del panel */ }
    } catch (e) { S.error = e.message; }
    await pa;
    S.cargando = false; pintar();
    if (S.abierta) pintarFicha();
  }
  async function cargarVehiculos() {
    if (S.vehiculos) return S.vehiculos;
    try { const r = await fetch('/api/vehiculos/lista'); const j = await r.json(); S.vehiculos = (j.ok && j.vehiculos) || []; }
    catch (e) { S.vehiculos = []; }
    if (!S.vehiculos.length && typeof VEHICULOS_ORUM_FACTURAS !== 'undefined') S.vehiculos = VEHICULOS_ORUM_FACTURAS.map(v => ({ matricula: v.matricula, label: v.label }));
    return S.vehiculos;
  }

  const lineas = () => (S.d && S.d.facturas) || [];
  const delPeriodo = () => S.todoAnio ? lineas().filter(f => f.anio === anioSel()) : lineas().filter(f => mesDe(f) === S.mes);

  // ── Pintado general ──
  function pintar() {
    const root = $('pv-root'); if (!root) return;
    const periodo = S.pestana !== 'albaranes', soloAnio = ['proveedores', 'analisis'].includes(S.pestana); // los albaranes pendientes son de cualquier fecha
    const cabecera = botones() + `
      <div class="pv-barra">
        ${periodo ? `<div class="pv-periodo g-vidrio">
            <button class="pv-flecha" onclick="${soloAnio ? 'pvAnio(-1)' : 'pvMes(-1)'}" title="${soloAnio || S.todoAnio ? 'Año anterior' : 'Mes anterior'}">${I.izq}</button>
            <span>${soloAnio || S.todoAnio ? 'Año ' + anioSel() : textoMes(S.mes)}</span>
            <button class="pv-flecha" onclick="${soloAnio ? 'pvAnio(1)' : 'pvMes(1)'}" title="${soloAnio || S.todoAnio ? 'Año siguiente' : 'Mes siguiente'}">${I.der}</button>
            ${soloAnio ? '' : `<button class="pv-mini ${S.todoAnio ? 'activo' : ''}" onclick="pvTodoAnio()">Todo el año</button>`}
            ${S.mes !== hoyMes() || (S.todoAnio && !soloAnio) ? '<button class="pv-mini" onclick="pvHoy()">Mes actual</button>' : ''}
          </div>` : ''}
        <div class="pv-acciones">
          <button class="pv-boton g-vidrio" onclick="abrirErroresFacturas()" title="Facturas que no se pudieron leer">${I.alerta}No leídas</button>
          <button class="pv-boton g-vidrio" onclick="abrirHistoricoImportaciones()" title="Histórico de importaciones">${I.reloj}Importaciones</button>
          ${soloLectura() ? '' : S.pestana === 'albaranes' ? `<button class="pv-boton prim" onclick="abrirSubirFacturas('albaran')">${I.subir}Subir albaranes</button>` : `<button class="pv-boton prim" onclick="abrirSubirFacturas()">${I.subir}Subir facturas</button>`}
        </div>
      </div>`;
    let cuerpo;
    if (S.cargando && !S.d) cuerpo = '<div class="pv-panel g-vidrio pv-vacio">Cargando facturas…</div>';
    else if (S.error && !S.d) cuerpo = `<div class="pv-panel g-vidrio pv-vacio rojo">No se han podido cargar: ${esc(S.error)}</div>`;
    else cuerpo = ({ mes: vistaMes, facturas: vistaFacturas, albaranes: vistaAlbaranes, proveedores: vistaProveedores, vehiculos: vistaVehiculos, analisis: vistaAnalisis })[S.pestana]();
    root.innerHTML = cabecera + `<div class="pv-cuerpo" key="${S.pestana}">${cuerpo}</div>`;
    animar(root);
  }
  // Botones grandes con icono en color (24 dic 2026), como en Holded y Cobros
  function botones() {
    const hay = !!S.d, per = hay ? delPeriodo() : [], nAlb = albPend().length, viejos = albPend().filter(viejo).length;
    const delAnio = lineas().filter(f => f.anio === anioSel());
    const l = [
      ['mes', S.todoAnio ? 'Año ' + anioSel() : textoMes(S.mes).split(' ')[0], hay ? eur0(per.reduce((t, f) => t + baseDe(f), 0)) + ' sin IVA' : '', null, 'resumen', I.calendario],
      ['facturas', 'Facturas', S.todoAnio ? 'del año' : 'del mes', hay ? new Set(per.map(f => f.fileId)).size : '', 'holded', I.doc],
      ['albaranes', 'Albaranes', viejos ? `<b class="rojo">${viejos} de hace +${S.albDias} días</b>` : 'sin factura', S.alb ? nAlb : '', 'sinpago', I.caja],
      ['proveedores', 'Proveedores', 'en ' + anioSel(), hay ? new Set(delAnio.map(f => f.proveedor)).size : '', 'venta', I.personas],
      ['vehiculos', 'Vehículos', hay ? eur0(delAnio.filter(esVehiculo).reduce((t, f) => t + baseDe(f), 0)) + ' en ' + anioSel() : '', null, 'cuentas', I.camion],
      ['analisis', 'Comparativa', 'por meses y años', null, 'historial', I.grafica]
    ];
    return `<nav class="hd-grandes cb-seis" aria-label="Proveedores">${l.map(([k, t, sub, n, color, ic]) => `
      <button class="pv-pend g-vidrio ${k === 'albaranes' && n === 0 ? 'cero' : 'hay'} k-${color} ${S.pestana === k ? 'hd-activo' : ''}" ${S.pestana === k ? 'aria-current="page"' : ''} onclick="pvIr('${k}')">
        <span class="pv-pend-ico">${k === 'albaranes' && n === 0 ? I.ok : ic}</span><span><b>${t}</b><small>${sub}</small></span>${n === null ? '' : `<strong>${n}</strong>`}</button>`).join('')}</nav>`;
  }
  // Barras que se llenan y números que suben al entrar
  function animar(root) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.querySelectorAll('[data-ancho]').forEach(b => { b.style.width = b.dataset.ancho; });
      root.querySelectorAll('[data-alto]').forEach(b => { b.setAttribute('height', b.dataset.alto); b.setAttribute('y', b.dataset.y); });
    }));
    root.querySelectorAll('[data-cuenta]').forEach(el => {
      const fin = Number(el.dataset.cuenta), dec = el.dataset.dec === '1', t0 = performance.now();
      const paso = t => { const p = Math.min(1, (t - t0) / 700), v = fin * (1 - Math.pow(1 - p, 3)); el.textContent = dec ? eur0(v) : Math.round(v).toLocaleString('es-ES'); if (p < 1) requestAnimationFrame(paso); };
      requestAnimationFrame(paso);
    });
  }

  // ── Pestaña: Resumen del mes ──
  function vistaMes() {
    const per = delPeriodo();
    const total = per.reduce((s, f) => s + baseDe(f), 0), iva = per.reduce((s, f) => s + ivaDe(f), 0);
    const nFact = new Set(per.map(f => f.fileId)).size;
    // Comparación con el mismo periodo del año anterior
    const antes = S.todoAnio ? lineas().filter(f => f.anio === anioSel() - 1) : lineas().filter(f => mesDe(f) === (anioSel() - 1) + '-' + S.mes.slice(5));
    const totalAntes = antes.reduce((s, f) => s + baseDe(f), 0);
    const varPct = totalAntes > 0 ? Math.round((total - totalAntes) / totalAntes * 100) : null;
    const kpis = `
      <div class="pv-kpis">
        <div class="pv-kpi g-vidrio grande"><small>Gasto ${S.todoAnio ? 'del año' : 'del mes'} (sin IVA)</small><strong data-cuenta="${Math.round(total)}" data-dec="1">${eur0(total)}</strong>
          ${varPct !== null ? `<span class="pv-pildora ${varPct > 0 ? 'sube' : 'baja'}">${varPct > 0 ? '▲' : '▼'} ${Math.abs(varPct)} % vs ${S.todoAnio ? anioSel() - 1 : MES_CORTO[mesSel() - 1] + ' ' + (anioSel() - 1)}</span>` : '<span class="pv-sutil">Sin datos del año anterior</span>'}</div>
        <div class="pv-kpi g-vidrio"><small>IVA soportado</small><strong data-cuenta="${Math.round(iva)}" data-dec="1">${eur0(iva)}</strong></div>
        <div class="pv-kpi g-vidrio"><small>Facturas</small><strong data-cuenta="${nFact}">${nFact}</strong></div>
        <div class="pv-kpi g-vidrio"><small>Proveedores</small><strong data-cuenta="${new Set(per.map(f => f.proveedor)).size}">${new Set(per.map(f => f.proveedor)).size}</strong></div>
      </div>`;
    // Lo pendiente es de TODAS las facturas (no solo del mes): es lo que hay que vaciar
    const COLOR = { revisar: 'revisar', sinpago: 'sinpago', holded: 'holded', sinmatricula: 'cuentas', sinclasificar: 'historial', duplicadas: 'revisar', sinalbaran: 'sinpago' };
    const porHacer = PENDIENTES.map(p => ({ ...p, l: lineas().filter(p.f) })).filter(p => p.l.length);
    const pend = `<div class="pv-panel g-vidrio hd-lista"><div class="hd-lista-cab"><h3>Por resolver</h3><span class="pv-sutil">De todas las fechas</span></div>${porHacer.map(p => `
      <button class="hd-sit k-${COLOR[p.k]}" onclick="pvFiltro('${p.k}')"><span class="hd-sit-ico">${I[p.ico]}</span><span><b>${p.n}</b><small>${p.d}</small></span><strong>${p.l.length}</strong></button>`).join('')
      || `<div class="hd-sit k-ok"><span class="hd-sit-ico">${I.ok}</span><span><b>Todo al día</b><small>No hay facturas por resolver</small></span></div>`}</div>`;
    // Por departamento
    const porDep = {};
    per.forEach(f => (f.desglose_departamentos || []).forEach(d => { porDep[d.departamento] = (porDep[d.departamento] || 0) + num(d.importe); }));
    const deps = Object.entries(porDep).sort((a, b) => b[1] - a[1]);
    const maxDep = deps.length ? deps[0][1] : 1;
    const bloqueDep = `<div class="pv-panel g-vidrio"><h3>Por departamento</h3>${deps.length ? deps.map(([n, v], i) => `
      <button class="pv-barra-h" onclick="pvDepto('${esc(n).replace(/'/g, "\\'")}')" title="Ver sus facturas">
        <span class="pv-bh-nombre">${esc(n)}</span><span class="pv-bh-pista"><i style="background:${PALETA[i % PALETA.length]}" data-ancho="${Math.max(2, v / maxDep * 100)}%"></i></span><span class="pv-bh-valor">${eur0(v)}</span></button>`).join('') : '<p class="pv-sutil">Sin facturas en este periodo.</p>'}</div>`;
    // Top proveedores
    const porProv = {};
    per.forEach(f => { porProv[f.proveedor] = (porProv[f.proveedor] || 0) + baseDe(f); });
    const top = Object.entries(porProv).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const bloqueTop = `<div class="pv-panel g-vidrio"><h3>Proveedores que más cuestan</h3>${top.length ? top.map(([n, v]) => `
      <button class="pv-fila-prov" onclick="pvBuscarProv('${esc(n).replace(/'/g, "\\'")}')">${avatar(n)}<span class="pv-fp-nombre">${esc(n)}</span><span class="pv-fp-pct">${total ? Math.round(v / total * 100) : 0} %</span><b>${eur0(v)}</b></button>`).join('') : '<p class="pv-sutil">—</p>'}</div>`;
    // (19 nov 2026) El bloque de Vehículos ya no sale en el resumen: está en su pestaña.
    // Últimas facturas
    const ultimas = [...per].sort((a, b) => String(b.procesadoEn || '').localeCompare(String(a.procesadoEn || ''))).slice(0, 7);
    const bloqueUlt = `<div class="pv-panel g-vidrio pv-ultimas"><h3>Últimas facturas ${S.todoAnio ? 'del año' : 'del mes'} <button class="pv-enlace" onclick="pvIr('facturas')">Ver todas →</button></h3>
      ${ultimas.length ? ultimas.map(f => filaCompacta(f)).join('') : '<p class="pv-sutil">Aún no hay facturas en este periodo. Súbelas con «Subir facturas».</p>'}</div>`;
    return kpis + `<div class="hd-inicio">${pend}${bloqueUlt}${bloqueDep}${bloqueTop}</div>`;
  }
  // Logo del proveedor: icono de su web (tabla proveedores_web); si no hay o no carga, sus iniciales
  const webDe = n => (S.d && S.d.webs && S.d.webs[n]) || '';
  const avatar = n => {
    const w = webDe(n);
    return `<span class="pv-avatar" style="--c:${colorDe(n)}">${esc(iniciales(n))}${w ? `<img src="https://icons.duckduckgo.com/ip3/${encodeURIComponent(w)}.ico" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  };
  const marcas = f => (f.rectificativa ? '<span class="pv-marca abono" title="Devolución / abono: resta en los totales">Devolución</span>' : '') +
    (faltaAlb(f) ? '<span class="pv-marca falta" title="Su proveedor trabaja con albarán y esta factura aún no tiene ninguno asociado">Falta albarán</span>' : '') + (esDuplicada(f) ? `<span class="pv-marca dup" title="Posible duplicada">${I.copia}</span>` : '') + (f.notas ? `<span class="pv-marca" title="${esc(f.notas)}">${I.nota}</span>` : '');
  const pildora = f => { const e = estado(f); return `<span class="pv-estado e-${e.k}">${e.n}</span>`; };
  function filaCompacta(f) {
    return `<button class="pv-fila-c" onclick="pvAbrir('${esc(f.fileId)}')">${avatar(f.proveedor)}
      <span class="pv-fc-txt"><b>${esc(f.proveedor)} ${marcas(f)}</b><small>${esc(f.concepto || ('Nº ' + (f.numeroFactura || '—')))}</small></span>
      <span class="pv-fc-fecha">${esc(f.fecha)}</span>${pildora(f)}<strong>${eur(f.importeTotal)}</strong></button>`;
  }

  // ── Departamento (24 nov 2026) ──
  const listaDepartamentos = () => typeof DEPARTAMENTOS_ORUM !== 'undefined' ? DEPARTAMENTOS_ORUM : ['Dirección', 'Administración', 'Comercial', 'Logística', 'Office', 'Lavandería', 'Mantenimiento', 'Vehículos', 'Otros Gastos', 'Isabella Premium Group'];
  const puedeDepartamento = () => ['Direccion', 'Contabilidad'].includes((usuario() || {}).rol);
  // Pone un departamento al 100 % al proveedor (todas sus facturas). Devuelve true si se guardó.
  async function guardarDepartamento(proveedor, departamento) {
    const n = new Set(lineas().filter(x => x.proveedor === proveedor).map(x => x.fileId)).size;
    if (n > 1 && !confirm(`Se pondrá «${departamento || 'Sin clasificar'}» en las ${n} facturas de ${proveedor}. ¿Seguir?`)) return false;
    try {
      const r = await fetch('/api/facturas-proveedores/reparto/proveedor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proveedor, departamento }) });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      toast(departamento ? `${proveedor} → ${departamento}` : 'Proveedor sin clasificar');
      await cargar();
      return true;
    } catch (e) { toast('No se ha guardado: ' + e.message, true); return false; }
  }
  // En la lista: al pulsar el departamento de una línea sale el desplegable ahí mismo.
  window.pvDepLista = (el, fileId) => {
    const f = lineas().find(x => String(x.fileId) === String(fileId)); if (!f || el.querySelector('select')) return;
    const dl = (f.desglose_departamentos || []).filter(d => d.departamento !== 'Sin clasificar');
    const actual = dl.length === 1 && Number(dl[0].porcentaje) === 100 ? dl[0].departamento : '';
    el.innerHTML = `<select class="pv-dep-sel" onclick="event.stopPropagation()">
      <option value="" ${!dl.length ? 'selected' : ''}>Sin clasificar</option>
      ${dl.length && !actual ? '<option value="__rep" selected>Repartido</option>' : ''}
      ${listaDepartamentos().map(d => `<option ${d === actual ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`;
    const sel = el.querySelector('select');
    let guardando = false;
    sel.onchange = async () => { if (sel.value === '__rep') return; guardando = true; sel.disabled = true; if (!(await guardarDepartamento(f.proveedor, sel.value))) pintar(); };
    sel.onblur = () => { if (!guardando) pintar(); };
    sel.focus();
  };

  // ── Pestaña: Facturas ──
  function vistaFacturas() {
    const filtros = [['', 'Todas'], ...PENDIENTES.map(p => [p.k, p.n]), ['vehiculos', 'Vehículos']];
    let lista = S.filtro ? lineas() : delPeriodo(); // los pendientes se buscan en todas las fechas
    if (S.filtro === 'vehiculos') lista = delPeriodo().filter(esVehiculo);
    else if (S.filtro) { const p = PENDIENTES.find(x => x.k === S.filtro); lista = lista.filter(p.f); }
    if (S.depto) lista = lista.filter(f => (f.desglose_departamentos || []).some(d => d.departamento === S.depto));
    if (S.buscar) {
      const b = normal(S.buscar);
      lista = lista.filter(f => normal(f.proveedor).includes(b) || normal(f.numeroFactura).includes(b) || normal(f.concepto).includes(b) || normal(f.notas).includes(b) || normal(f.matricula).includes(b) || String(f.importeTotal).includes(b.replace(',', '.')));
    }
    lista = [...lista].sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes) || String(b.fecha).split('/')[0].localeCompare(String(a.fecha).split('/')[0]));
    const total = lista.reduce((s, f) => s + num(f.importeTotal), 0);
    const filas = lista.map(f => {
      const deps = (f.desglose_departamentos || []).map(d => `<span class="pv-dep">${esc(d.departamento)}${d.porcentaje < 100 ? ' ' + d.porcentaje + '%' : ''}</span>`).join('');
      const veh = f.matricula ? `<span class="pv-dep veh">${esc(f.matricula)}${f.gastoVehiculo ? ' · ' + esc((TIPOS_VEH[f.gastoVehiculo] || TIPOS_VEH.otro).n) : ''}</span>` : '';
      return `<tr class="${S.abierta === String(f.fileId) ? 'sel' : ''}" onclick="pvAbrir('${esc(f.fileId)}')">
        <td><div class="pv-celda-prov">${avatar(f.proveedor)}<span><b>${esc(f.proveedor)} ${marcas(f)}</b><small>${esc(f.concepto || '')}</small></span></div></td>
        <td><b class="pv-num">${esc(f.numeroFactura || '—')}</b><small class="pv-sutil">${esc(f.fecha)}</small></td>
        <td>${puedeDepartamento() ? `<span class="pv-dep-edit" title="Cambiar el departamento del proveedor" onclick="event.stopPropagation(); pvDepLista(this,'${esc(f.fileId)}')">${deps}</span>` : deps}${veh}</td>
        <td>${pildora(f)}</td>
        <td class="pv-sutil">${esc(f.formaPago || '—')}</td>
        <td class="n"><b>${eur(f.importeTotal)}</b><small class="pv-sutil">${eur(f.importeBase)} + IVA</small></td></tr>`;
    }).join('');
    const etiquetaPer = S.filtro && S.filtro !== 'vehiculos' ? 'todas las fechas' : (S.todoAnio ? 'año ' + anioSel() : textoMes(S.mes).toLowerCase());
    const cuantas = Object.fromEntries(PENDIENTES.map(p => [p.k, lineas().filter(p.f).length]));
    return `
      <div class="pv-panel g-vidrio hd-lista">
        <div class="hd-lista-cab"><h3>${lista.length} ${lista.length === 1 ? 'línea' : 'líneas'} <span>${eur(total)} · ${etiquetaPer}</span></h3>
          <label class="pv-buscar g-vidrio">${I.lupa}<input id="pv-buscar" aria-label="Buscar" placeholder="Proveedor, nº, concepto, matrícula o importe" value="${esc(S.buscar)}" oninput="pvBuscar(this.value)"></label></div>
        <div class="hd-lista-cab"><div class="pv-chips">${filtros.filter(([k]) => !k || k === 'vehiculos' || k === S.filtro || cuantas[k]).map(([k, n]) => `<button class="pv-chip ${S.filtro === k ? 'activo' : ''}" onclick="pvFiltro('${k}')">${n}${cuantas[k] ? ` <em>${cuantas[k]}</em>` : ''}</button>`).join('')}
          ${S.depto ? `<button class="pv-chip activo" onclick="pvDepto('')">${esc(S.depto)} ✕</button>` : ''}</div></div>
        <div class="pv-tabla-wrap"><table class="pv-tabla pv-fact"><thead><tr><th>Proveedor</th><th>Nº · fecha</th><th>Departamento</th><th>Estado</th><th>Pago</th><th class="n">Total</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="6" class="pv-vacio">Nada con este filtro.</td></tr>'}</tbody></table></div>
      </div>`;
  }

  // ── Ficha lateral de una factura ──
  function pintarFicha() {
    if ($('pv-encima')) window.pvCerrarDoc(); // el visor de encima comparte el estado del visor
    let cont = $('pv-ficha');
    const ls = lineas().filter(f => String(f.fileId) === String(S.abierta));
    if (!S.abierta || !ls.length) { if (cont) cont.remove(); S.abierta = null; return; }
    if (!cont) {
      cont = document.createElement('div'); cont.id = 'pv-ficha'; cont.className = 'pv-ficha-fondo';
      cont.onclick = e => { if (e.target === cont) pvCerrar(); };
      document.body.appendChild(cont);
    }
    const f = ls[0], u = usuario() || {};
    const total = ls.reduce((s, x) => s + num(x.importeTotal), 0);
    const id = esc(f.fileId);
    const flota = (S.vehiculos || (typeof VEHICULOS_ORUM_FACTURAS !== 'undefined' ? VEHICULOS_ORUM_FACTURAS : []));
    const enFlota = !f.matricula || flota.some(v => v.matricula === f.matricula);
    const campo = (etq, c, valor, tipo, ancho) => `<label class="pv-campo ${ancho || ''}"><span>${etq}</span><input type="${tipo || 'text'}" ${tipo === 'number' ? 'step="0.01"' : ''} value="${esc(valor ?? '')}" onchange="pvGuardar(this,'${c}')"></label>`;
    const periodos = ls.map(x => `<div class="pv-periodo-l" data-fila="${esc(x.fila)}">
        ${campo('Fecha', 'fecha', x.fecha)}${campo('Base', 'importeBase', x.importeBase, 'number')}${campo('IVA', 'iva', x.iva, 'number')}${campo('Total', 'importeTotal', x.importeTotal, 'number')}</div>`).join('');
    // Departamento (24 nov 2026): uno al 100 % para el proveedor, desde aquí. Si
    // está repartido entre varios se ve el reparto; elegir uno lo sustituye.
    const dl = (f.desglose_departamentos || []).filter(d => d.departamento !== 'Sin clasificar');
    const repartido = dl.length > 1 || (dl.length === 1 && Number(dl[0].porcentaje) !== 100);
    const actual = dl.length === 1 && !repartido ? dl[0].departamento : '';
    const puedeDep = ['Direccion', 'Contabilidad'].includes(u.rol);
    const DEPS = listaDepartamentos();
    const deps = `<label class="pv-campo ancho"><span>Departamento <em class="pv-sutil">(para todas las facturas de ${esc(f.proveedor)})</em></span>
        <select ${puedeDep ? '' : 'disabled'} onchange="pvDepartamento(this)">
          <option value="" ${!dl.length ? 'selected' : ''}>Sin clasificar</option>
          ${repartido ? `<option value="__rep" selected>Repartido: ${esc(dl.map(d => d.departamento + ' ' + d.porcentaje + '%').join(', '))}</option>` : ''}
          ${DEPS.map(d => `<option ${d === actual ? 'selected' : ''}>${esc(d)}</option>`).join('')}
        </select></label>`;
    // Al volver a pintar la misma factura (tras guardar un dato) se conserva el visor tal cual
    // (zoom, giro y el PDF ya cargado: su enlace firmado caduca al minuto)
    const visorPrevio = VIS.fileId === String(f.fileId) ? $('pv-visor') : null;
    if (visorPrevio) visorPrevio.remove();
    cont.innerHTML = `<aside class="pv-ficha g-vidrio">
      <header>${avatar(f.proveedor)}<div><small>${f.rectificativa ? 'Factura rectificativa' : 'Factura'} ${esc(f.numeroFactura || '')}</small><h2>${esc(f.proveedor)}</h2></div>
        <strong>${eur(total)}</strong>${window.pvFichaNav ? window.pvFichaNav(String(f.fileId)) : ''}<button class="pv-flecha" onclick="pvCerrar()" title="Cerrar">${I.cerrar}</button></header>
      <div class="pv-ficha-cuerpo">
        <div class="pv-visor">
          <div class="pv-visor-barra">
            <button class="pv-mini" onclick="pvVisor('ajustar')" title="Ver la factura entera">${I.ajustar}Ajustar</button>
            <button class="pv-mini" onclick="pvVisor('ancho')" title="Ajustar al ancho">${I.ancho}Ancho</button>
            <button class="pv-flecha" onclick="pvVisor('menos')" title="Alejar">${I.menos}</button>
            <button class="pv-flecha" onclick="pvVisor('mas')" title="Acercar">${I.mas}</button>
            <button class="pv-flecha" id="pv-visor-girar" onclick="pvVisor('girar')" title="Girar la foto">${I.girar}</button>
            <button class="pv-mini" style="margin-left:auto" onclick="pvImprimir('factura')" title="Imprimir la factura en papel">${I.imprimir}Imprimir</button>
            <button class="pv-mini" onclick="verArchivoFactura('${id}')">Abrir en otra pestaña ${I.externo}</button>
          </div>
          <div class="pv-visor-marco" id="pv-visor"><div class="pv-vacio">Cargando la factura…</div></div>
        </div>
        <div class="pv-datos">
          ${window.pvFichaExtra ? window.pvFichaExtra(String(f.fileId)) : ''}
          <div class="pv-estado-linea">${pildora(f)} ${f.confianza ? `<span class="pv-sutil">Lectura de la IA: confianza ${esc(f.confianza)}</span>` : ''}
            ${estado(f).k === 'revisar' ? `<button class="pv-boton prim pv-revisada" onclick="pvRevisada()">${I.ok}Marcar como revisada</button>` : ''}</div>
          ${esDuplicada(f) ? `<div class="pv-duplicada">${I.copia}<div><b>Posible duplicada</b> de ${duplicadas()[f.fileId].map(o => `<button class="pv-enlace" onclick="pvAbrir('${esc(o.fileId)}')">${esc(o.proveedor)} nº ${esc(o.numeroFactura || '—')} (${esc(o.formaPago || 'sin pago')}${o.contabilizada ? ', contabilizada' : ''})</button>`).join(', ')}.
            <small>Misma fecha e importe y número casi igual. Si sobra una, elimínala; si no, márcalas como distintas.</small>
            <button class="pv-mini" onclick="pvNoDuplicada()">No es duplicada</button></div></div>` : ''}
          ${f.dudas ? `<p class="pv-dudas">${I.alerta}<span>${esc(f.dudas)}</span></p>` : ''}
          ${f.concepto ? `<p class="pv-concepto">${esc(f.concepto)}</p>` : ''}
          <h4>Datos de la factura</h4>
          <div class="pv-campos" data-fila="${esc(f.fila)}" data-todas="1">
            <label class="pv-campo ancho"><span>Proveedor <em class="pv-sutil">(elige de la lista para no duplicarlo)</em></span><input list="pv-lista-prov" value="${esc(f.proveedor)}" onchange="pvGuardarProveedor(this)">
              <datalist id="pv-lista-prov">${[...new Set(lineas().map(x => x.proveedor).filter(Boolean))].sort().map(p => `<option value="${esc(p)}">`).join('')}</datalist></label>
            ${campo('Nº de factura', 'numeroFactura', f.numeroFactura)}
            <label class="pv-campo"><span>Web (para el logo)</span><input placeholder="p. ej. euromaster.es" value="${esc(webDe(f.proveedor))}" onchange="pvGuardarWeb(this)"></label>
            ${f.vencimiento ? `<label class="pv-campo"><span>Vence</span><input disabled value="${esc(f.vencimiento.split('-').reverse().join('/'))}"></label>` : ''}
          </div>
          <h4>${ls.length > 1 ? ls.length + ' periodos' : 'Importes'}</h4>${periodos}
          <h4>Pago y contabilidad</h4>
          <div class="pv-campos" data-fila="${esc(f.fila)}" data-todas="1">
            <label class="pv-campo"><span>Forma de pago</span><select onchange="pvGuardar(this,'formaPago')"><option value="">Sin pagar</option>${formasPago(f.formaPago).map(v => `<option ${v === f.formaPago ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            <label class="pv-campo"><span>Holded</span><input disabled value="${f.contabilizada ? 'Contabilizada ✓' : 'Pendiente'}"></label>
          </div>
          <div class="pv-campos">${deps}</div>
          <div id="pv-alb-ficha"></div>
          <h4>${I.camion} Vehículo</h4>
          <div class="pv-campos" data-fila="${esc(f.fila)}" data-todas="1">
            <label class="pv-campo"><span>Matrícula</span><select onchange="pvGuardar(this,'matricula')"><option value="">— No es de vehículo</option>
              ${flota.map(v => `<option value="${esc(v.matricula)}" ${v.matricula === f.matricula ? 'selected' : ''}>${esc(v.label || v.matricula)}</option>`).join('')}
              ${!enFlota ? `<option selected value="${esc(f.matricula)}">${esc(f.matricula)} (texto antiguo)</option>` : ''}</select></label>
            <label class="pv-campo"><span>Tipo de gasto</span><select onchange="pvGuardar(this,'gastoVehiculo')"><option value="">—</option>${Object.entries(TIPOS_VEH).filter(([k]) => k !== 'sin').map(([k, t]) => `<option value="${k}" ${k === f.gastoVehiculo ? 'selected' : ''}>${t.n}</option>`).join('')}</select></label>
            ${ls.length === 1 ? `<label class="pv-campo"><span>Litros</span><input type="number" step="0.01" value="${esc(f.litros ?? '')}" onchange="pvGuardar(this,'litros')"></label>` : ''}
          </div>
          <h4>${I.nota} Notas</h4>
          <div data-fila="${esc(f.fila)}" data-todas="1">
            <textarea class="pv-notas" placeholder="Cualquier aclaración sobre esta factura (se guarda al salir del cuadro)" onchange="pvGuardar(this,'notas')">${esc(f.notas || '')}</textarea>
          </div>
          <div class="pv-ficha-pie">
            <button class="pv-boton g-vidrio" onclick="abrirHistorialFactura('${id}')">${I.historial}Historial</button>
            ${u.rol === 'Direccion' && !f.contabilizada ? `<button class="pv-boton g-vidrio rojo" onclick="eliminarFacturaProveedor('${id}')">${I.papelera}Eliminar</button>` : ''}
          </div>
        </div>
      </div></aside>`;
    if (soloLectura()) {
      cont.querySelectorAll('.pv-datos input, .pv-datos select, .pv-datos textarea').forEach(el => { el.disabled = true; });
      cont.querySelectorAll('.pv-revisada, .pv-duplicada .pv-mini').forEach(el => el.remove());
    }
    requestAnimationFrame(() => cont.classList.add('visible'));
    if (visorPrevio) { $('pv-visor').replaceWith(visorPrevio); const g = $('pv-visor-girar'); if (g) g.style.display = puedeGirar() ? '' : 'none'; }
    else cargarVisor(f.fileId);
    if (S.albCruce && S.albCruce.fileId === String(f.fileId)) pintarAlbFicha();
    cargarAlbFicha(String(f.fileId));
    if (window.pvFichaDespues) window.pvFichaDespues(String(f.fileId));
  }

  // ── Albaranes (3 dic 2026) ──
  // Un albarán queda pendiente hasta cruzarlo con la factura que lo incluye. No
  // suma en ningún total: solo cuenta la factura (decisión del usuario).
  const albPend = () => (S.alb || []).filter(a => !a.factura_file_id);
  const diasDesde = f => f ? Math.floor((Date.now() - new Date(String(f).slice(0, 10) + 'T00:00:00').getTime()) / 864e5) : null;
  const fechaEs = f => f ? String(f).slice(0, 10).split('-').reverse().join('/') : '—';
  const sumaAlb = l => l.reduce((s, a) => s + num(a.total), 0);
  const viejo = a => (diasDesde(a.fecha) ?? 0) > S.albDias;
  function vistaAlbaranes() {
    if (!S.alb) return '<div class="pv-panel g-vidrio pv-vacio">Cargando albaranes…</div>';
    const b = normal(S.buscar);
    const pasa = a => !b || normal(a.proveedor).includes(b) || normal(a.numero).includes(b) || normal(a.concepto).includes(b) || normal(a.notas).includes(b) || String(a.total || '').includes(b.replace(',', '.'));
    const pend = albPend().filter(pasa);
    const grupos = {};
    pend.forEach(a => { const k = a.proveedor || 'SIN PROVEEDOR'; (grupos[k] = grupos[k] || []).push(a); });
    const orden = Object.entries(grupos).sort((x, y) => sumaAlb(y[1]) - sumaAlb(x[1]));
    const fila = a => {
      const d = diasDesde(a.fecha);
      return `<tr onclick="pvAbrirAlb('${esc(a.id)}')"><td><b class="pv-num">Nº ${esc(a.numero || '—')}</b><small class="pv-sutil">${fechaEs(a.fecha)}</small></td>
        <td>${esc(a.concepto || '')}${a.notas ? ` <span class="pv-marca" title="${esc(a.notas)}">${I.nota}</span>` : ''}${a.confianza && a.confianza !== 'alta' ? ' <span class="pv-estado e-revisar">Revisar</span>' : ''}</td>
        <td>${d != null ? `<span class="pv-estado ${d > S.albDias ? 'e-revisar' : 'e-sinpago'}">${d} días</span>` : ''}</td>
        <td class="n">${a.total ? `<b>${eur(a.total)}</b>` : '<span class="pv-sutil">Sin importes</span>'}</td></tr>`;
    };
    const bloques = orden.map(([p, l]) => `
      <div class="pv-panel g-vidrio pv-tabla-panel pv-alb-prov">
        <div class="pv-tabla-cab"><span class="pv-celda-prov">${avatar(p)}<span><b>${esc(p)}</b><small>${l.length} ${l.length === 1 ? 'albarán pendiente' : 'albaranes pendientes'}${l.some(viejo) ? ` · <span class="rojo">alguno con más de ${S.albDias} días</span>` : ''}</small></span></span><b>${eur(sumaAlb(l))}</b></div>
        <div class="pv-tabla-wrap"><table class="pv-tabla"><tbody>${l.map(fila).join('')}</tbody></table></div>
      </div>`).join('');
    const hechos = (S.alb || []).filter(a => a.factura_file_id).filter(pasa).sort((x, y) => String(y.cruzado_en || '').localeCompare(String(x.cruzado_en || ''))).slice(0, 40);
    const filaHecho = a => {
      const f = S.albFact[a.factura_file_id] || {};
      return `<tr onclick="pvAbrirAlb('${esc(a.id)}')"><td><div class="pv-celda-prov">${avatar(a.proveedor)}<span><b>${esc(a.proveedor || '')}</b><small>Albarán nº ${esc(a.numero || '—')} · ${fechaEs(a.fecha)}</small></span></div></td>
        <td><button class="pv-enlace" onclick="event.stopPropagation(); pvAbrir('${esc(a.factura_file_id)}')">Factura ${esc(f.numero || '')}</button><small class="pv-sutil">${esc(f.fecha || '')}</small></td>
        <td class="pv-sutil">${esc(a.cruzado_por || '')}${a.cruzado_en ? ' · ' + fechaEs(a.cruzado_en) : ''}</td>
        <td class="n"><b>${a.total ? eur(a.total) : '—'}</b></td></tr>`;
    };
    const p = albPend();
    return `
      <div class="pv-filtros">
        <p class="pv-sutil pv-alb-nota">${I.caja}<span>Los albaranes <b>no cuentan como gasto</b>: quedan pendientes hasta cruzarlos con la factura del proveedor, que es la que se contabiliza. Se asocian desde la ficha de la factura o desde la del albarán.</span></p>
        <label class="pv-buscar g-vidrio">${I.lupa}<input id="pv-buscar" placeholder="Proveedor, nº, concepto o importe" value="${esc(S.buscar)}" oninput="pvBuscar(this.value)"></label>
      </div>
      <div class="pv-kpis pv-alb-kpis">
        <div class="pv-kpi g-vidrio"><small>Pendientes de factura</small><strong>${p.length}</strong></div>
        <div class="pv-kpi g-vidrio"><small>Importe pendiente</small><strong>${eur0(sumaAlb(p))}</strong></div>
        <div class="pv-kpi g-vidrio"><small>Con más de ${S.albDias} días</small><strong class="${p.some(viejo) ? 'rojo' : ''}">${p.filter(viejo).length}</strong></div>
      </div>
      ${bloques || `<div class="pv-panel g-vidrio pv-vacio">${b ? 'Ningún albarán pendiente con esta búsqueda.' : 'No hay albaranes pendientes de factura.'}</div>`}
      ${hechos.length ? `<div class="pv-panel g-vidrio pv-tabla-panel"><div class="pv-tabla-cab"><span>Ya cruzados con su factura (últimos ${hechos.length})</span></div>
        <div class="pv-tabla-wrap"><table class="pv-tabla"><thead><tr><th>Albarán</th><th>Factura</th><th>Cruzado</th><th class="n">Importe</th></tr></thead><tbody>${hechos.map(filaHecho).join('')}</tbody></table></div></div>` : ''}`;
  }

  // Ficha de un albarán: visor + datos editables
  function pintarFichaAlb() {
    if ($('pv-encima')) window.pvCerrarDoc();
    let cont = $('pv-ficha-alb');
    const a = (S.alb || []).find(x => x.id === S.albAbierto);
    if (!a) { if (cont) cont.remove(); S.albAbierto = null; return; }
    if (!cont) {
      cont = document.createElement('div'); cont.id = 'pv-ficha-alb'; cont.className = 'pv-ficha-fondo';
      cont.onclick = e => { if (e.target === cont) window.pvCerrarAlb(); };
      document.body.appendChild(cont);
    }
    const ro = soloLectura(), u = usuario() || {};
    const campo = (etq, c, v, tipo) => `<label class="pv-campo"><span>${etq}</span><input type="${tipo || 'text'}" ${tipo === 'number' ? 'step="0.01"' : ''} value="${esc(v ?? '')}" ${ro ? 'disabled' : ''} onchange="pvGuardarAlb(this,'${c}')"></label>`;
    const f = a.factura_file_id ? (S.albFact[a.factura_file_id] || {}) : null;
    const id = esc(a.id);
    cont.innerHTML = `<aside class="pv-ficha g-vidrio">
      <header>${avatar(a.proveedor)}<div><small>Albarán ${esc(a.numero || '')}</small><h2>${esc(a.proveedor || '')}</h2></div>
        <strong>${a.total ? eur(a.total) : ''}</strong><button class="pv-flecha" onclick="pvCerrarAlb()" title="Cerrar">${I.cerrar}</button></header>
      <div class="pv-ficha-cuerpo">
        <div class="pv-visor">
          <div class="pv-visor-barra">
            <button class="pv-mini" onclick="pvVisor('ajustar')">${I.ajustar}Ajustar</button>
            <button class="pv-mini" onclick="pvVisor('ancho')">${I.ancho}Ancho</button>
            <button class="pv-flecha" onclick="pvVisor('menos')" title="Alejar">${I.menos}</button>
            <button class="pv-flecha" onclick="pvVisor('mas')" title="Acercar">${I.mas}</button>
            <button class="pv-flecha" id="pv-visor-girar" onclick="pvVisor('girar')" title="Girar la foto">${I.girar}</button>
            <button class="pv-mini" style="margin-left:auto" onclick="pvImprimir('albaran')" title="Imprimir el albarán en papel">${I.imprimir}Imprimir</button>
            <button class="pv-mini" onclick="verArchivoFactura('${esc(a.file_id)}')">Abrir en otra pestaña ${I.externo}</button>
          </div>
          <div class="pv-visor-marco" id="pv-visor"><div class="pv-vacio">Cargando el albarán…</div></div>
        </div>
        <div class="pv-datos">
          <div class="pv-estado-linea">${f ? `<span class="pv-estado e-ok">Facturado</span> <button class="pv-enlace" onclick="pvVerDoc('fac','${esc(a.factura_file_id)}')" title="Ver la factura sin salir de aquí">Factura ${esc(f.numero || '')} ${esc(f.fecha || '')}</button>
              <button class="pv-mini" onclick="pvAbrirFacturaDeAlb('${esc(a.factura_file_id)}')">Ir a su ficha</button>
              ${ro ? '' : `<button class="pv-mini" onclick="pvSoltarAlb('${id}')">Soltar de la factura</button>`}`
            : `<span class="pv-estado e-sinpago">Pendiente de factura</span> <span class="pv-sutil">${diasDesde(a.fecha) != null ? diasDesde(a.fecha) + ' días' : ''} · no cuenta como gasto</span>`}</div>
          ${a.confianza && a.confianza !== 'alta' ? `<div class="pv-estado-linea"><span class="pv-estado e-revisar">Revisar</span> <span class="pv-sutil">Lectura de la IA: confianza ${esc(a.confianza)}</span>
            ${ro ? '' : `<button class="pv-boton prim pv-revisada" onclick="pvAlbRevisado()">${I.ok}Marcar como revisado</button>`}</div>` : ''}
          ${a.dudas ? `<p class="pv-dudas">${I.alerta}<span>${esc(a.dudas)}</span></p>` : ''}
          <h4>Datos del albarán</h4>
          <div class="pv-campos">
            <label class="pv-campo ancho"><span>Proveedor <em class="pv-sutil">(el mismo nombre que en sus facturas, para poder cruzarlo)</em></span><input list="pv-lista-prov-alb" value="${esc(a.proveedor || '')}" ${ro ? 'disabled' : ''} onchange="pvGuardarAlb(this,'proveedor')">
              <datalist id="pv-lista-prov-alb">${[...new Set(lineas().map(x => x.proveedor).filter(Boolean))].sort().map(p => `<option value="${esc(p)}">`).join('')}</datalist></label>
            ${campo('Nº de albarán', 'numero', a.numero)}${campo('Fecha', 'fecha', a.fecha, 'date')}
            ${campo('Base', 'base', a.base, 'number')}${campo('Total', 'total', a.total, 'number')}
            ${campo('Matrícula', 'matricula', a.matricula)}
            <label class="pv-campo ancho"><span>Concepto</span><input value="${esc(a.concepto || '')}" ${ro ? 'disabled' : ''} onchange="pvGuardarAlb(this,'concepto')"></label>
          </div>
          ${f ? '' : `<h4>${I.doc} Asociar a una factura</h4><div class="pv-alb-bloque" id="pv-alb-fac">${bloqueAsociarFactura(a)}</div>`}
          ${casillaRequiere(a.proveedor)}
          <h4>${I.nota} Notas</h4>
          <textarea class="pv-notas" ${ro ? 'disabled' : ''} placeholder="Cualquier aclaración sobre este albarán" onchange="pvGuardarAlb(this,'notas')">${esc(a.notas || '')}</textarea>
          <p class="pv-sutil">Subido por ${esc(a.subido_por || '—')} el ${fechaEs(a.creado_en)}${a.cruzado_por ? ' · cruzado por ' + esc(a.cruzado_por) + ' el ' + fechaEs(a.cruzado_en) : ''}</p>
          <div class="pv-ficha-pie">
            <button class="pv-boton g-vidrio" onclick="abrirHistorialFactura('${esc(a.file_id)}')">${I.historial}Historial</button>
            ${['Direccion', 'Contabilidad'].includes(u.rol) && !f ? `<button class="pv-boton g-vidrio rojo" onclick="pvEliminarAlb('${id}')">${I.papelera}Eliminar</button>` : ''}
          </div>
        </div>
      </div></aside>`;
    requestAnimationFrame(() => cont.classList.add('visible'));
    cargarVisor(a.file_id);
  }

  // Bloque «Albaranes» en la ficha de la factura: los ya cruzados y los pendientes del proveedor
  async function cargarAlbFicha(fileId) {
    let d;
    try {
      const r = await fetch('/api/albaranes/factura/' + encodeURIComponent(fileId));
      d = await r.json(); if (!r.ok || d.error) throw new Error(d.error || 'Error');
    } catch (e) { return; }
    if (S.abierta !== String(fileId)) return;
    const previa = S.albCruce && S.albCruce.fileId === String(fileId) ? S.albCruce.sel : null;
    const ids = new Set(d.sugeridos.map(a => a.id));
    const sel = previa ? new Set([...previa].filter(x => ids.has(x))) : new Set(d.sugeridos.filter(a => a.preseleccionado).map(a => a.id));
    S.albCruce = { fileId: String(fileId), sel, d };
    pintarAlbFicha();
  }
  // Fechas: las facturas van en dd/mm/aaaa y los albaranes en aaaa-mm-dd
  const msFecha = v => { const t = String(v || ''); const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t.slice(0, 10); const n = Date.parse(iso + 'T00:00:00'); return isNaN(n) ? null : n; };
  const diasEntre = (a, b) => { const x = msFecha(a), y = msFecha(b); return x == null || y == null ? 9999 : Math.abs(x - y) / 864e5; };
  const importeAlb = a => a.total ? `<b>${eur(a.total)}</b>` : '<span class="pv-sutil">sin importes</span>';
  // Casilla «Requiere albarán» del proveedor (9 dic 2026)
  function casillaRequiere(proveedor) {
    if (!proveedor) return '';
    return `<label class="pv-alb-req"><input type="checkbox" data-prov="${esc(proveedor)}" ${requiereAlb(proveedor) ? 'checked' : ''} ${soloLectura() ? 'disabled' : ''} onchange="pvRequiere(this)">
      <span><b>Requiere albarán</b> <span class="pv-sutil">Las facturas de ${esc(proveedor)} sin albarán salen con el aviso «Falta albarán»</span></span></label>`;
  }
  function pintarAlbFicha() {
    const c = $('pv-alb-ficha'), x = S.albCruce; if (!c || !x) return;
    const d = x.d, ro = soloLectura();
    x.extra = x.extra || [];
    const fila = lineas().find(l => String(l.fileId) === x.fileId) || {};
    // Primero los que cita la factura; después los de fecha más cercana a la factura
    const sugs = d.sugeridos.concat(x.extra.filter(e => !d.sugeridos.some(a => a.id === e.id)))
      .sort((a, b) => (b.por_numero ? 1 : 0) - (a.por_numero ? 1 : 0) || diasEntre(a.fecha, d.fecha_factura || fila.fecha) - diasEntre(b.fecha, d.fecha_factura || fila.fecha));
    const vinc = d.vinculados.map(a => `<div class="pv-alb-l"><span>${I.ok}</span><button class="pv-enlace" onclick="pvVerDoc('alb','${esc(a.id)}')" title="Ver el albarán sin salir de la factura">Nº ${esc(a.numero || '—')}</button><span class="pv-sutil">${fechaEs(a.fecha)}</span>${importeAlb(a)}${ro ? '<span></span>' : `<button class="pv-mini" onclick="pvSoltarAlb('${esc(a.id)}')">Soltar</button>`}</div>`).join('');
    const sug = sugs.map(a => `<label class="pv-alb-l"><input type="checkbox" ${x.sel.has(a.id) ? 'checked' : ''} ${ro ? 'disabled' : ''} onchange="pvSelAlb('${esc(a.id)}',this.checked)">
      <span>Nº ${esc(a.numero || '—')}${a.por_numero ? ' <em class="pv-sutil">(lo cita la factura)</em>' : ''}${provClave(a.proveedor) !== provClave(d.proveedor || fila.proveedor) ? ` <em class="pv-sutil">(${esc(a.proveedor || '')})</em>` : ''}</span><span class="pv-sutil">${fechaEs(a.fecha)}</span>${importeAlb(a)}
      <button class="pv-mini" onclick="event.preventDefault(); pvVerDoc('alb','${esc(a.id)}')">Ver</button></label>`).join('');
    // Cuadre: si algún albarán no lleva importes no se compara (9 dic 2026, usuario)
    const implicados = d.vinculados.concat(sugs.filter(a => x.sel.has(a.id)));
    const sinImp = implicados.filter(a => !num(a.total));
    const suma = sumaAlb(implicados);
    const dif = Math.round((num(d.total_factura) - suma) * 100) / 100;
    let cuadre = '';
    if (implicados.length) {
      if (sinImp.length === implicados.length) cuadre = `<span class="gris">${implicados.length === 1 ? 'Albarán sin importes' : 'Albaranes sin importes'}</span> · se da por bueno`;
      else if (sinImp.length) cuadre = `Albaranes ${eur(suma)} · factura ${eur(d.total_factura)} · <span class="gris">${sinImp.length} sin importes, no se compara</span>`;
      else cuadre = `Albaranes ${eur(suma)} · factura ${eur(d.total_factura)} · ${Math.abs(dif) < 0.05 ? '<span class="verde">cuadra</span>' : `<span class="rojo">diferencia ${eur(dif)}</span>`}`;
    }
    const falta = requiereAlb(d.proveedor || fila.proveedor) && !d.vinculados.length && !fila.rectificativa;
    c.innerHTML = `<h4>${I.caja} Albaranes</h4><div class="pv-alb-bloque">
      ${falta ? `<p class="pv-falta">${I.alerta}<span><b>Falta albarán.</b> Este proveedor trabaja con albarán y la factura aún no tiene ninguno asociado.</span></p>` : ''}
      ${vinc ? `<small class="pv-sutil">Cruzados con esta factura</small>${vinc}` : ''}
      ${sug ? `<small class="pv-sutil">Pendientes${d.citados.length ? '' : ' (la factura no cita números: marcados los de fecha anterior)'} · los de fecha más cercana primero</small>${sug}` : ''}
      ${d.citados_sin_subir.length ? `<p class="pv-dudas">${I.alerta}<span>La factura cita albaranes que no se han subido: ${d.citados_sin_subir.map(esc).join(', ')}</span></p>` : ''}
      ${cuadre ? `<div class="pv-alb-cuadre">${cuadre}</div>` : ''}
      ${!ro && x.sel.size ? `<button class="pv-boton prim" onclick="pvCruzarAlb()">${I.ok}Cruzar ${x.sel.size} albarán${x.sel.size === 1 ? '' : 'es'} con esta factura</button>` : ''}
      ${ro ? '' : `<label class="pv-buscar pv-alb-busca">${I.lupa}<input placeholder="Buscar otro albarán pendiente: nº, proveedor o importe" value="${esc(x.busca || '')}" oninput="pvBuscaAlb(this.value)"></label><div id="pv-alb-res">${resultadosAlb()}</div>`}
      ${casillaRequiere(d.proveedor || fila.proveedor)}
    </div>`;
  }
  // Buscador de la ficha de la factura: cualquier albarán pendiente (también de otro nombre de proveedor)
  function resultadosAlb() {
    const x = S.albCruce; if (!x || !x.busca || !x.busca.trim()) return '';
    const b = normal(x.busca.trim()), fila = lineas().find(l => String(l.fileId) === x.fileId) || {};
    const ya = new Set(x.d.sugeridos.map(a => a.id).concat((x.extra || []).map(a => a.id)));
    const l = albPend().filter(a => !ya.has(a.id) && (normal(a.proveedor).includes(b) || normal(a.numero).includes(b) || normal(a.concepto).includes(b) || String(a.total || '').includes(b.replace(',', '.'))))
      .sort((a, c) => (provClave(c.proveedor) === provClave(fila.proveedor)) - (provClave(a.proveedor) === provClave(fila.proveedor)) || diasEntre(a.fecha, x.d.fecha_factura || fila.fecha) - diasEntre(c.fecha, x.d.fecha_factura || fila.fecha))
      .slice(0, 12);
    if (!l.length) return '<p class="pv-sutil">Ningún albarán pendiente con esa búsqueda.</p>';
    return l.map(a => `<div class="pv-alb-l"><span>${I.caja}</span><span>Nº ${esc(a.numero || '—')} <em class="pv-sutil">${esc(a.proveedor || '')}</em></span><span class="pv-sutil">${fechaEs(a.fecha)}</span>${importeAlb(a)}
      <span class="pv-alb-acc"><button class="pv-mini" onclick="pvVerDoc('alb','${esc(a.id)}')">Ver</button><button class="pv-mini" onclick="pvAnadirAlb('${esc(a.id)}')">${I.mas}Añadir</button></span></div>`).join('');
  }
  // Ficha del albarán: facturas del mismo proveedor, las de fecha más cercana primero
  const facturasUnicas = () => { const m = {}; lineas().forEach(f => { const k = String(f.fileId); if (!m[k]) m[k] = { ...f, totalFac: 0 }; m[k].totalFac += num(f.importeTotal); }); return Object.values(m); };
  function filaFacturaAsociar(a, f) {
    const n = S.albPorFact[f.fileId] || 0;
    return `<div class="pv-alb-l"><span>${I.doc}</span><span>Nº ${esc(f.numeroFactura || '—')}${provClave(f.proveedor) !== provClave(a.proveedor) ? ` <em class="pv-sutil">${esc(f.proveedor)}</em>` : ''}${n ? ` <em class="pv-sutil">(ya tiene ${n} albarán${n === 1 ? '' : 'es'})</em>` : ''}</span>
      <span class="pv-sutil">${esc(f.fecha || '')}</span><b>${eur(f.totalFac)}</b>
      <span class="pv-alb-acc"><button class="pv-mini" onclick="pvVerDoc('fac','${esc(f.fileId)}')">Ver</button>${soloLectura() ? '' : `<button class="pv-mini" onclick="pvAsociarFactura('${esc(a.id)}','${esc(f.fileId)}')">${I.ok}Asociar</button>`}</span></div>`;
  }
  function bloqueAsociarFactura(a) {
    const todas = facturasUnicas().filter(f => !f.rectificativa);
    // Antes las de fecha igual o posterior al albarán (la factura llega después), y por cercanía
    const orden = f => { const d = msFecha(f.fecha), da = msFecha(a.fecha); return d == null || da == null ? 9999 : (d >= da ? (d - da) / 864e5 : (da - d) / 864e5 + 60); };
    const mismas = todas.filter(f => provClave(f.proveedor) === provClave(a.proveedor)).sort((x, y) => orden(x) - orden(y)).slice(0, 6);
    return `${mismas.length ? `<small class="pv-sutil">Facturas de ${esc(a.proveedor || '')} · las de fecha más cercana primero</small>${mismas.map(f => filaFacturaAsociar(a, f)).join('')}`
        : `<p class="pv-sutil">No hay facturas de ${esc(a.proveedor || 'este proveedor')}. Búscala abajo (puede estar con otro nombre).</p>`}
      ${soloLectura() ? '' : `<label class="pv-buscar pv-alb-busca">${I.lupa}<input placeholder="Buscar otra factura: nº, proveedor o importe" oninput="pvBuscaFac(this.value)"></label><div id="pv-alb-fac-res"></div>`}`;
  }

  // ── Visor de la factura: foto o PDF, con zoom, ancho, girar y arrastre ──
  // (23 nov 2026) El PDF se pinta en la propia página con pdf.js: se descarga
  // una sola vez (el enlace firmado caduca al minuto y el visor del navegador
  // daba «InvalidJWT» al ampliar) y, ampliado, se mueve arrastrando con el
  // ratón, igual que las fotos. Si pdf.js no carga, queda el visor del navegador.
  let VIS = { fileId: null };
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let pdfjsCarga = null;
  function cargarPdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsCarga) pdfjsCarga = new Promise((ok, ko) => {
      const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); };
      s.onerror = () => { pdfjsCarga = null; ko(new Error('No carga pdf.js')); };
      document.head.appendChild(s);
    });
    return pdfjsCarga;
  }
  async function infoArchivo(fileId) {
    try { const r = await fetch('/api/facturas-proveedores/' + encodeURIComponent(fileId) + '/archivo?info=1'); if (r.ok) return await r.json(); } catch (e) { /* se usa el enlace directo */ }
    return { url: '/api/facturas-proveedores/' + encodeURIComponent(fileId) + '/archivo', mime: '' };
  }
  async function cargarVisor(fileId) {
    if (VIS.fileId !== String(fileId)) {
      const yo = VIS = { fileId: String(fileId), modo: 'ajustar', zoom: 1, giro: 0, url: '', mime: '', pdf: null };
      Object.assign(yo, await infoArchivo(fileId));
      if (VIS !== yo) return; // mientras tanto se abrió otro documento
      if (!esFoto()) {
        try {
          const lib = await cargarPdfjs();
          const r = await fetch(yo.url); if (!r.ok) throw new Error('HTTP ' + r.status);
          yo.pdf = await lib.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }).promise;
        } catch (e) { yo.pdf = null; }
        if (VIS !== yo) return; // mientras tanto se abrió otra factura
      }
    }
    pintarVisor();
  }
  const esFoto = () => /^image\//.test(VIS.mime || '');
  const puedeGirar = () => esFoto() || !!VIS.pdf;
  // Arrastrar con el ratón para moverse por la factura ampliada (en táctil ya
  // se desplaza con el dedo).
  function arrastrable(caja) {
    let ini = null;
    caja.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (caja.scrollWidth <= caja.clientWidth + 1 && caja.scrollHeight <= caja.clientHeight + 1) return;
      ini = { x: e.clientX, y: e.clientY, l: caja.scrollLeft, t: caja.scrollTop };
      caja.setPointerCapture(e.pointerId); caja.classList.add('arrastrando'); e.preventDefault();
    });
    caja.addEventListener('pointermove', e => { if (!ini) return; caja.scrollLeft = ini.l - (e.clientX - ini.x); caja.scrollTop = ini.t - (e.clientY - ini.y); });
    const fin = () => { ini = null; caja.classList.remove('arrastrando'); };
    caja.addEventListener('pointerup', fin); caja.addEventListener('pointercancel', fin);
    // (9 dic 2026) La rueda del ratón acerca y aleja, hacia el punto del cursor.
    caja.addEventListener('wheel', e => {
      if (!e.deltaY) return;
      e.preventDefault();
      const z = Math.min(5, Math.max(0.3, VIS.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      if (z === VIS.zoom) return;
      VIS.zoom = z;
      const r = caja.getBoundingClientRect();
      zoomRueda({ x: e.clientX - r.left, y: e.clientY - r.top });
    }, { passive: false });
  }
  // Las fotos se repintan al momento; el PDF, al parar la rueda un instante
  // (cada repintado vuelve a dibujar todas las páginas).
  let esperaRueda = null, puntoRueda = null;
  function zoomRueda(punto) {
    const marco = $('pv-visor'); if (!marco) return;
    if (esFoto()) return conCentro(marco, ajustarFoto, punto);
    puntoRueda = puntoRueda || punto;
    clearTimeout(esperaRueda);
    esperaRueda = setTimeout(() => { const p = puntoRueda; puntoRueda = null; if (VIS.pdf) conCentro(marco, () => pintarPdf(marco), p); }, 140);
  }
  // Al acercar/alejar se mantiene a la vista la misma zona de la factura.
  // Con «punto» (rueda del ratón) se mantiene fija la zona que hay bajo el cursor.
  async function conCentro(marco, pintar, punto) {
    const c0 = marco.querySelector('.pv-img-caja');
    const p = punto || (c0 ? { x: c0.clientWidth / 2, y: c0.clientHeight / 2 } : null);
    const rel = c0 && c0.scrollWidth ? { x: (c0.scrollLeft + p.x) / c0.scrollWidth, y: (c0.scrollTop + p.y) / c0.scrollHeight } : null;
    await pintar();
    const c = marco.querySelector('.pv-img-caja');
    if (c && rel) { c.scrollLeft = rel.x * c.scrollWidth - p.x; c.scrollTop = rel.y * c.scrollHeight - p.y; }
  }
  let turnoPdf = 0;
  async function pintarPdf(marco) {
    const turno = ++turnoPdf, doc = VIS.pdf;
    let caja = marco.querySelector('.pv-img-caja.pv-pdf');
    if (!caja) {
      marco.innerHTML = '<div class="pv-img-caja pv-pdf pv-arrastre"><div class="pv-paginas"></div></div>';
      caja = marco.querySelector('.pv-img-caja'); arrastrable(caja);
    }
    const W = caja.clientWidth - 16, H = caja.clientHeight - 16;
    const pags = [];
    for (let n = 1; n <= doc.numPages; n++) pags.push(await doc.getPage(n));
    if (turno !== turnoPdf) return;
    // La escala la marca la primera página; las demás van debajo.
    const v1 = pags[0].getViewport({ scale: 1, rotation: VIS.giro });
    const s = (VIS.modo === 'ancho' ? W / v1.width : Math.min(W / v1.width, H / v1.height)) * VIS.zoom;
    const cont = document.createElement('div'); cont.className = 'pv-paginas';
    // Un lienzo por página ya con su tamaño (el scroll queda bien desde el
    // principio); se cambia en cuanto está pintada la 1ª y las demás van llegando.
    const vistas = pags.map(p => p.getViewport({ scale: s, rotation: VIS.giro }));
    const lienzos = vistas.map(v => {
      const c = document.createElement('canvas');
      c.style.width = Math.floor(v.width) + 'px'; c.style.height = Math.floor(v.height) + 'px';
      cont.appendChild(c); return c;
    });
    const pintarPagina = i => {
      const v = vistas[i], c = lienzos[i];
      // Nitidez de pantalla, con tope de tamaño del lienzo para no agotar memoria
      const k = Math.min(window.devicePixelRatio || 1, Math.sqrt(16e6 / (v.width * v.height)));
      c.width = Math.floor(v.width * k); c.height = Math.floor(v.height * k);
      return pags[i].render({ canvasContext: c.getContext('2d'), viewport: v, transform: k !== 1 ? [k, 0, 0, k, 0, 0] : null }).promise;
    };
    await pintarPagina(0);
    if (turno !== turnoPdf) return;
    const viejo = caja.querySelector('.pv-paginas'); if (viejo) viejo.replaceWith(cont);
    (async () => { for (let i = 1; i < pags.length && turno === turnoPdf; i++) await pintarPagina(i); })().catch(() => {});
  }
  async function pintarVisor(recargarPdf) {
    const marco = $('pv-visor'); if (!marco) return;
    const g = $('pv-visor-girar'); if (g) g.style.display = puedeGirar() ? '' : 'none';
    if (esFoto()) {
      if (!marco.querySelector('img')) {
        marco.innerHTML = `<div class="pv-img-caja pv-arrastre"><div class="pv-lienzo"><img alt="Factura" draggable="false" src="${esc(VIS.url)}"></div></div>`;
        marco.querySelector('img').onload = ajustarFoto;
        arrastrable(marco.querySelector('.pv-img-caja'));
      }
      return conCentro(marco, ajustarFoto);
    }
    if (VIS.pdf) return conCentro(marco, () => pintarPdf(marco));
    // Sin pdf.js: visor del navegador (#view=Fit / FitH / zoom=N). El enlace
    // firmado caduca en un minuto, así que al cambiar el zoom se pide uno nuevo.
    if (recargarPdf) Object.assign(VIS, await infoArchivo(VIS.fileId));
    const vista = VIS.zoom !== 1 ? 'zoom=' + Math.round(VIS.zoom * 100) : (VIS.modo === 'ancho' ? 'view=FitH' : 'view=Fit');
    marco.innerHTML = `<iframe title="Factura" src="${esc(VIS.url)}#${vista}"></iframe>`;
  }
  function ajustarFoto() {
    const caja = document.querySelector('#pv-visor .pv-img-caja'), img = caja && caja.querySelector('img');
    if (!img || !img.naturalWidth) return;
    const W = caja.clientWidth - 16, H = caja.clientHeight - 16, girada = VIS.giro % 180 !== 0;
    const w = img.naturalWidth, h = img.naturalHeight, wv = girada ? h : w, hv = girada ? w : h;
    const s = (VIS.modo === 'ancho' ? W / wv : Math.min(W / wv, H / hv)) * VIS.zoom;
    const lienzo = caja.querySelector('.pv-lienzo');
    lienzo.style.width = wv * s + 'px'; lienzo.style.height = hv * s + 'px';
    img.style.width = w * s + 'px'; img.style.height = h * s + 'px';
    img.style.transform = `translate(-50%, -50%) rotate(${VIS.giro}deg)`;
  }
  window.pvVisor = accion => {
    if (accion === 'ajustar' || accion === 'ancho') { VIS.modo = accion; VIS.zoom = 1; }
    else if (accion === 'mas') VIS.zoom = Math.min(5, VIS.zoom * 1.25);
    else if (accion === 'menos') VIS.zoom = Math.max(0.3, VIS.zoom / 1.25);
    else if (accion === 'girar') VIS.giro = (VIS.giro + 90) % 360;
    pintarVisor(true);
  };

  // ── Imprimir (9 dic 2026) ──
  // Se imprime el documento tal como está girado en el visor. El PDF se pasa a
  // imágenes con pdf.js (imprime igual en todos los navegadores); la foto se
  // descarga de nuevo (el enlace firmado caduca al minuto). Queda apuntado en el
  // historial quién lo mandó a imprimir y cuándo.
  async function paginasParaImprimir() {
    const giro = VIS.giro || 0;
    if (VIS.pdf) {
      const out = [];
      for (let n = 1; n <= VIS.pdf.numPages; n++) {
        const pag = await VIS.pdf.getPage(n);
        const v1 = pag.getViewport({ scale: 1, rotation: giro });
        const v = pag.getViewport({ scale: Math.min(2.5, Math.sqrt(12e6 / (v1.width * v1.height))), rotation: giro });
        const c = document.createElement('canvas'); c.width = Math.floor(v.width); c.height = Math.floor(v.height);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await pag.render({ canvasContext: ctx, viewport: v }).promise;
        out.push(c.toDataURL('image/jpeg', 0.92));
      }
      return out;
    }
    const info = await infoArchivo(VIS.fileId);
    const r = await fetch(info.url); if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    if (!/^image\//.test(blob.type || info.mime || '')) return { blob }; // PDF sin pdf.js
    const bmp = await createImageBitmap(blob);
    const girada = giro % 180 !== 0;
    const c = document.createElement('canvas'); c.width = girada ? bmp.height : bmp.width; c.height = girada ? bmp.width : bmp.height;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(giro * Math.PI / 180); ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    return [c.toDataURL('image/jpeg', 0.92)];
  }
  let imprimiendo = false;
  window.pvImprimir = async tipo => {
    if (imprimiendo || !VIS.fileId) return;
    imprimiendo = true;
    const fileId = VIS.fileId;
    toast('Preparando la impresión…');
    try {
      const pags = await paginasParaImprimir();
      const fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      let url = null;
      if (Array.isArray(pags)) {
        fr.srcdoc = `<!DOCTYPE html><html><head><title>${tipo === 'albaran' ? 'Albarán' : 'Factura'}</title><style>
          @page { margin: 8mm; } html, body { margin: 0; padding: 0; background: #fff; }
          .p { page-break-after: always; break-after: page; height: calc(100vh - 1px); display: flex; align-items: center; justify-content: center; }
          .p:last-child { page-break-after: auto; break-after: auto; }
          img { max-width: 100%; max-height: 100%; object-fit: contain; }</style></head><body>${pags.map(u => `<div class="p"><img src="${u}"></div>`).join('')}</body></html>`;
      } else { url = URL.createObjectURL(pags.blob); fr.src = url; }
      const quitar = () => setTimeout(() => { fr.remove(); if (url) URL.revokeObjectURL(url); }, 1000);
      fr.onload = async () => {
        try {
          const imgs = [...(fr.contentDocument ? fr.contentDocument.images : [])];
          await Promise.all(imgs.map(i => i.complete ? null : new Promise(ok => { i.onload = i.onerror = ok; })));
          fr.contentWindow.addEventListener('afterprint', quitar);
          fr.contentWindow.focus(); fr.contentWindow.print();
        } catch (e) { toast('No se ha podido abrir la impresión: ' + e.message, true); fr.remove(); }
        setTimeout(quitar, 120000);
      };
      document.body.appendChild(fr);
      if (window.registrarVista) registrarVista('ficha', 'imprimir ' + (tipo === 'albaran' ? 'albarán' : 'factura') + ' de proveedor', fileId);
      fetch('/api/facturas-proveedores/' + encodeURIComponent(fileId) + '/impresion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo }) })
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); })
        .catch(e => toast('Se imprime, pero no se ha podido apuntar en el historial: ' + e.message, true));
    } catch (e) { toast('No se ha podido preparar la impresión: ' + e.message, true); }
    finally { imprimiendo = false; }
  };
  let esperaResize = null;
  window.addEventListener('resize', () => {
    if (!S.abierta) return;
    if (esFoto()) return ajustarFoto();
    if (VIS.pdf) { clearTimeout(esperaResize); esperaResize = setTimeout(() => { const m = $('pv-visor'); if (m) pintarPdf(m); }, 200); }
  });

  // Guarda en todas las líneas de la factura abierta (o de otra, con fileId)
  async function guardarEnFactura(campo, valor, fileId) {
    const filas = lineas().filter(x => String(x.fileId) === String(fileId || S.abierta));
    for (const x of filas) {
      const r = await fetch('/api/facturas-proveedores/actualizar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fila: x.fila, campo, valor }) });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      x[campo] = valor;
    }
  }
  // «Marcar como revisada»: la lectura de la IA queda como buena y sale de «Por revisar»
  window.pvRevisada = async () => {
    try { await guardarEnFactura('confianza', 'alta'); toast('Marcada como revisada'); pintar(); pintarFicha(); }
    catch (e) { toast('No se ha guardado: ' + e.message, true); }
  };
  // «No es duplicada»: esta factura y las que se le parecían salen de «Posibles duplicadas»
  window.pvNoDuplicada = async () => {
    const otras = duplicadas()[S.abierta] || [];
    try {
      await guardarEnFactura('noDuplicada', true);
      for (const o of otras) await guardarEnFactura('noDuplicada', true, o.fileId);
      duplicadasCache = null; toast('Marcadas como facturas distintas'); pintar(); pintarFicha();
    } catch (e) { toast('No se ha guardado: ' + e.message, true); }
  };
  // Proveedor: se elige de la lista; si se escribe uno nuevo, se pregunta antes (evita duplicados)
  window.pvGuardarProveedor = el => {
    const v = el.value.trim();
    const existe = lineas().some(x => x.proveedor === v);
    if (!v) { el.value = (lineas().find(x => String(x.fileId) === S.abierta) || {}).proveedor || ''; return; }
    if (!existe && !confirm(`«${v}» no está en la lista: se creará como proveedor nuevo (sin reparto por departamento).\n\n¿Seguro? Si ya existe con otro nombre, cancela y elígelo de la lista.`)) {
      el.value = (lineas().find(x => String(x.fileId) === S.abierta) || {}).proveedor || ''; return;
    }
    el.value = v; guardar(el, 'proveedor');
  };
  window.pvDepartamento = async el => {
    const f = lineas().find(x => String(x.fileId) === S.abierta); if (!f) return;
    if (el.value === '__rep') return;
    el.disabled = true;
    if (!(await guardarDepartamento(f.proveedor, el.value))) pintarFicha();
  };
  window.pvGuardarWeb = async el => {
    const f = lineas().find(x => String(x.fileId) === S.abierta); if (!f) return;
    try {
      const r = await fetch('/api/facturas-proveedores/web', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proveedor: f.proveedor, dominio: el.value }) });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      S.d.webs = S.d.webs || {};
      if (d.dominio) S.d.webs[f.proveedor] = d.dominio; else delete S.d.webs[f.proveedor];
      toast(d.dominio ? 'Logo guardado' : 'Web quitada'); pintar(); pintarFicha();
    } catch (e) { toast('No se ha guardado: ' + e.message, true); }
  };

  // Guarda un campo. Los de [data-todas] van a todas las líneas (periodos) de la factura.
  async function guardar(el, campo) {
    const cont = el.closest('[data-fila]');
    const todas = cont && cont.dataset.todas === '1';
    const filas = todas ? lineas().filter(f => String(f.fileId) === String(S.abierta)).map(f => f.fila) : [cont.dataset.fila];
    const valor = el.value;
    el.disabled = true;
    try {
      for (const fila of filas) {
        const r = await fetch('/api/facturas-proveedores/actualizar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fila, campo, valor }) });
        const d = await r.json();
        if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
        const f = lineas().find(x => String(x.fila) === String(fila));
        if (f) {
          f[campo] = ['importeBase', 'iva', 'importeTotal', 'litros'].includes(campo) ? (valor === '' ? null : Number(valor)) : valor;
          if (campo === 'matricula' || campo === 'gastoVehiculo') { if (f.matricula || f.gastoVehiculo) f.tipoGasto = 'vehiculos'; }
          if (campo === 'fecha') { const p = valor.split('/'); if (p.length === 3) { f.mes = Number(p[1]); f.anio = Number(p[2].length === 2 ? '20' + p[2] : p[2]); } }
          if (campo === 'importeBase' && !f.porcentaje_externo) f.importeBase_propio = f.importeBase;
          if (campo === 'iva' && !f.porcentaje_externo) f.iva_propio = f.iva;
        }
      }
      toast('Guardado');
      if (['proveedor', 'numeroFactura', 'fecha', 'importeTotal'].includes(campo)) duplicadasCache = null;
      // Cambiar el proveedor cambia el reparto por departamento: se recarga del servidor
      if (campo === 'proveedor') return cargar();
      pintar(); pintarFicha();
    } catch (e) { toast('No se ha guardado: ' + e.message, true); el.disabled = false; }
  }

  // ── Pestaña: Proveedores ──
  function vistaProveedores() {
    const anio = anioSel();
    const del = lineas().filter(f => f.anio === anio);
    const prov = {};
    del.forEach(f => {
      const p = prov[f.proveedor] = prov[f.proveedor] || { n: f.proveedor, total: 0, facturas: new Set(), meses: Array(12).fill(0), deps: new Set(), ultima: '', veh: false };
      p.total += baseDe(f); p.facturas.add(f.fileId); if (mesOk(f)) p.meses[f.mes - 1] += baseDe(f);
      (f.desglose_departamentos || []).forEach(d => p.deps.add(d.departamento));
      if (esVehiculo(f)) p.veh = true;
    });
    let lista = Object.values(prov).sort((a, b) => b.total - a.total);
    if (S.buscar) { const b = normal(S.buscar); lista = lista.filter(p => normal(p.n).includes(b)); }
    const sinClasificar = (S.d.proveedores_sin_clasificar || []);
    const tarjetas = lista.map(p => {
      const max = Math.max(...p.meses, 1);
      const mesActual = Number(hoyMes().slice(5)) - 1;
      // Aviso: gasto de este mes muy por encima de su media de los meses con factura
      const conGasto = p.meses.filter((v, i) => v > 0 && i !== mesActual);
      const media = conGasto.length ? conGasto.reduce((s, v) => s + v, 0) / conGasto.length : 0;
      const alto = anio === Number(hoyMes().slice(0, 4)) && media > 0 && conGasto.length >= 3 && p.meses[mesActual] > media * 1.4;
      return `<button class="pv-tarjeta g-vidrio" onclick="pvBuscarProv('${esc(p.n).replace(/'/g, "\\'")}')">
        <div class="pv-t-cab">${avatar(p.n)}<span><b>${esc(p.n)}</b><small>${p.facturas.size} factura${p.facturas.size === 1 ? '' : 's'} · ${[...p.deps].map(esc).join(', ') || 'Sin clasificar'}</small></span></div>
        <div class="pv-t-cifra"><strong>${eur0(p.total)}</strong>${p.veh ? `<span class="pv-dep veh">${I.camion}</span>` : ''}</div>
        <svg class="pv-spark" viewBox="0 0 120 30" preserveAspectRatio="none">${p.meses.map((v, i) => `<rect x="${i * 10 + 1}" width="8" y="30" height="0" data-y="${30 - v / max * 28}" data-alto="${v / max * 28}" rx="1.5" class="${i === mesActual ? 'actual' : ''}"/>`).join('')}</svg>
        ${alto ? `<span class="pv-aviso">${I.alerta} Este mes ${Math.round((p.meses[mesActual] / media - 1) * 100)} % por encima de lo normal</span>` : ''}
      </button>`;
    }).join('');
    return `
      <div class="pv-filtros">
        <div class="pv-sutil">${lista.length} proveedores con facturas en ${anio}. Pulsa uno para ver sus facturas.</div>
        <label class="pv-buscar g-vidrio">${I.lupa}<input id="pv-buscar" placeholder="Buscar proveedor" value="${esc(S.buscar)}" oninput="pvBuscar(this.value)"></label>
      </div>
      ${sinClasificar.length ? `<div class="pv-panel g-vidrio pv-aviso-panel">${I.alerta}<span><b>${sinClasificar.length} proveedor${sinClasificar.length === 1 ? '' : 'es'} sin departamento:</b> ${sinClasificar.slice(0, 6).map(esc).join(', ')}${sinClasificar.length > 6 ? '…' : ''}</span>
        <button class="pv-mini" onclick="cargarConfiguracionProveedores()">Configurar reparto</button></div>` : ''}
      <div class="pv-tarjetas">${tarjetas || '<div class="pv-panel g-vidrio pv-vacio">Sin proveedores en este año.</div>'}</div>
      <div class="pv-config">
        ${soloLectura() ? '' : '<button class="pv-boton g-vidrio" onclick="cargarConfiguracionProveedores()">Reparto por departamento</button>'}
        ${['Direccion', 'Contabilidad'].includes((usuario() || {}).rol) ? '<button class="pv-boton g-vidrio" onclick="cargarCuentasGasto()">Cuentas contables</button>' : ''}
      </div>`;
  }

  // ── Pestaña: Vehículos ──
  function vistaVehiculos() {
    if (!S.vehiculos) { cargarVehiculos().then(() => { if (S.pestana === 'vehiculos') pintar(); }); return '<div class="pv-panel g-vidrio pv-vacio">Cargando flota…</div>'; }
    const anio = anioSel();
    const delAnio = lineas().filter(f => f.anio === anio && esVehiculo(f));
    const porMat = {};
    delAnio.forEach(f => {
      const m = f.matricula || '—';
      const v = porMat[m] = porMat[m] || { anio: 0, mes: 0, tipos: {}, litros: 0, n: 0 };
      v.anio += baseDe(f); v.n++;
      if (mesDe(f) === S.mes) v.mes += baseDe(f);
      const t = f.gastoVehiculo || 'sin'; v.tipos[t] = (v.tipos[t] || 0) + baseDe(f);
      if (f.gastoVehiculo === 'combustible') v.litros += num(f.litros);
    });
    const maxAnio = Math.max(1, ...Object.values(porMat).map(v => v.anio));
    const tarjeta = (veh, m) => {
      const v = porMat[m] || { anio: 0, mes: 0, tipos: {}, litros: 0, n: 0 };
      const tipos = Object.entries(v.tipos).sort((a, b) => b[1] - a[1]);
      const nombre = veh ? (veh.label || m).replace(m + ' · ', '') : 'Sin matrícula';
      return `<div class="pv-veh g-vidrio ${veh && veh.id ? 'clic' : ''}" ${veh && veh.id ? `onclick="pvFichaVehiculo(${veh.id})" title="Abrir su ficha (pestaña Gastos)"` : ''}>
        <div class="pv-veh-cab"><span class="pv-veh-ico">${I.camion}</span><span><b>${esc(nombre)}</b><small>${esc(m)}</small></span></div>
        <div class="pv-veh-cifras"><div><small>${MES_CORTO[mesSel() - 1]} ${anio}</small><strong>${eur0(v.mes)}</strong></div><div><small>Año ${anio}</small><strong>${eur0(v.anio)}</strong></div><div><small>Gastos</small><strong>${v.n}</strong></div></div>
        <div class="pv-bh-pista ancha"><i style="background:var(--g-champ)" data-ancho="${v.anio / maxAnio * 100}%"></i></div>
        ${tipos.length ? `<div class="pv-leyenda">${tipos.map(([t, x]) => `<span><i style="background:${(TIPOS_VEH[t] || TIPOS_VEH.otro).c}"></i>${(TIPOS_VEH[t] || TIPOS_VEH.otro).n} <b>${eur0(x)}</b></span>`).join('')}</div>` : '<p class="pv-sutil">Sin gastos este año.</p>'}
      </div>`;
    };
    const flota = S.vehiculos.filter(v => v.matricula);
    const sinMat = delAnio.filter(f => !f.matricula);
    const fuera = Object.keys(porMat).filter(m => m !== '—' && !flota.some(v => v.matricula === m));
    const totalAnio = delAnio.reduce((s, f) => s + baseDe(f), 0);
    const porTipo = {};
    delAnio.forEach(f => { const t = f.gastoVehiculo || 'sin'; porTipo[t] = (porTipo[t] || 0) + baseDe(f); });
    return `
      <div class="pv-panel g-vidrio pv-veh-resumen"><div><small>Gasto en vehículos ${anio}</small><strong data-cuenta="${Math.round(totalAnio)}" data-dec="1">${eur0(totalAnio)}</strong></div>
        ${totalAnio ? `<div class="pv-apilada grande">${Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, v]) => `<i style="background:${(TIPOS_VEH[t] || TIPOS_VEH.otro).c}" data-ancho="${v / totalAnio * 100}%" title="${(TIPOS_VEH[t] || TIPOS_VEH.otro).n}: ${eur(v)}"></i>`).join('')}</div>
        <div class="pv-leyenda">${Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, v]) => `<span><i style="background:${(TIPOS_VEH[t] || TIPOS_VEH.otro).c}"></i>${(TIPOS_VEH[t] || TIPOS_VEH.otro).n} <b>${eur0(v)}</b></span>`).join('')}</div>` : ''}</div>
      <div class="pv-vehs">${flota.map(v => tarjeta(v, v.matricula)).join('')}${fuera.map(m => tarjeta({ label: m + ' (no está en la flota)' }, m)).join('')}</div>
      ${sinMat.length ? `<div class="pv-panel g-vidrio"><h3><span>${I.alerta} Gastos de vehículo sin matrícula (${sinMat.length})</span></h3><p class="pv-sutil">Ábrelos y elige el vehículo para que cuenten en su ficha.</p>${sinMat.slice(0, 30).map(filaCompacta).join('')}</div>` : ''}`;
  }

  // ── Pestaña: Análisis ──
  function vistaAnalisis() {
    const anio = anioSel();
    const meses = Array(12).fill(0), mesesAntes = Array(12).fill(0);
    lineas().filter(mesOk).forEach(f => { if (f.anio === anio) meses[f.mes - 1] += baseDe(f); if (f.anio === anio - 1) mesesAntes[f.mes - 1] += baseDe(f); });
    const max = Math.max(1, ...meses, ...mesesAntes);
    const W = 720, H = 220, bw = W / 12;
    const barras = meses.map((v, i) => {
      const h = v / max * (H - 30), ha = mesesAntes[i] / max * (H - 30);
      return `<rect class="pv-b-antes" x="${i * bw + bw * 0.18}" width="${bw * 0.3}" y="${H - 20}" height="0" data-y="${H - 20 - ha}" data-alto="${ha}" rx="3"><title>${MES_CORTO[i]} ${anio - 1}: ${eur(mesesAntes[i])}</title></rect>
        <rect class="pv-b ${i === mesSel() - 1 ? 'sel' : ''}" x="${i * bw + bw * 0.5}" width="${bw * 0.32}" y="${H - 20}" height="0" data-y="${H - 20 - h}" data-alto="${h}" rx="3" onclick="pvIrMes(${i + 1})"><title>${MES_CORTO[i]} ${anio}: ${eur(v)}</title></rect>
        <text x="${i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${MES_CORTO[i]}</text>`;
    }).join('');
    const total = meses.reduce((s, v) => s + v, 0), totalAntes = mesesAntes.reduce((s, v) => s + v, 0);
    // Departamentos del año (donut)
    const porDep = {};
    lineas().filter(f => f.anio === anio).forEach(f => (f.desglose_departamentos || []).forEach(d => { porDep[d.departamento] = (porDep[d.departamento] || 0) + num(d.importe); }));
    const deps = Object.entries(porDep).sort((a, b) => b[1] - a[1]);
    const totDep = deps.reduce((s, d) => s + d[1], 0) || 1;
    let ang = 0;
    const R = 60, C = 2 * Math.PI * R;
    const arcos = deps.map(([n, v], i) => { const largo = v / totDep * C; const a = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${PALETA[i % PALETA.length]}" stroke-width="22" stroke-dasharray="${largo} ${C - largo}" stroke-dashoffset="${-ang}" transform="rotate(-90 80 80)"><title>${esc(n)}: ${eur(v)}</title></circle>`; ang += largo; return a; }).join('');
    // Top 10 proveedores del año
    const porProv = {};
    lineas().filter(f => f.anio === anio).forEach(f => { porProv[f.proveedor] = (porProv[f.proveedor] || 0) + baseDe(f); });
    const top = Object.entries(porProv).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const maxTop = top.length ? top[0][1] : 1;
    return `
      <div class="pv-panel g-vidrio"><h3>Gasto por mes · ${anio} <span class="pv-sutil">(barra clara: ${anio - 1}) · pulsa un mes para verlo</span></h3>
        <div class="pv-an-cifras"><div><small>Total ${anio}</small><strong>${eur0(total)}</strong></div><div><small>Total ${anio - 1}</small><strong>${eur0(totalAntes)}</strong></div><div><small>Media mensual ${anio}</small><strong>${eur0(total / Math.max(1, meses.filter(v => v > 0).length))}</strong></div></div>
        <svg class="pv-grafica" viewBox="0 0 ${W} ${H}">${barras}</svg></div>
      <div class="pv-rejilla dos">
        <div class="pv-panel g-vidrio"><h3>Por departamento · ${anio}</h3><div class="pv-donut"><svg viewBox="0 0 160 160">${arcos}<text x="80" y="76" text-anchor="middle" class="pv-donut-t">${eur0(totDep)}</text><text x="80" y="94" text-anchor="middle" class="pv-donut-s">sin IVA</text></svg>
          <div class="pv-leyenda col">${deps.map(([n, v], i) => `<span><i style="background:${PALETA[i % PALETA.length]}"></i>${esc(n)} <b>${eur0(v)} · ${Math.round(v / totDep * 100)} %</b></span>`).join('')}</div></div></div>
        <div class="pv-panel g-vidrio"><h3>Los 10 proveedores de ${anio}</h3>${top.map(([n, v], i) => `
          <button class="pv-barra-h" onclick="pvBuscarProv('${esc(n).replace(/'/g, "\\'")}')"><span class="pv-bh-nombre">${i + 1}. ${esc(n)}</span><span class="pv-bh-pista"><i style="background:var(--g-champ)" data-ancho="${v / maxTop * 100}%"></i></span><span class="pv-bh-valor">${eur0(v)}</span></button>`).join('')}</div>
      </div>`;
  }

  // ── Acciones (onclick en el HTML) ──
  window.pvIr = k => { S.pestana = k; if (k !== 'facturas') { S.filtro = ''; S.depto = ''; } if (k !== 'facturas' && k !== 'proveedores') S.buscar = ''; pintar(); };
  window.pvMes = n => { S.mes = S.todoAnio ? sumarMes(S.mes, 12 * n) : sumarMes(S.mes, n); pintar(); };
  window.pvAnio = n => { S.mes = sumarMes(S.mes, 12 * n); pintar(); };
  window.pvTodoAnio = () => { S.todoAnio = !S.todoAnio; pintar(); };
  window.pvHoy = () => { S.mes = hoyMes(); S.todoAnio = false; pintar(); };
  window.pvIrMes = m => { S.mes = anioSel() + '-' + String(m).padStart(2, '0'); S.todoAnio = false; S.pestana = 'mes'; pintar(); };
  window.pvFiltro = k => { S.filtro = k; S.pestana = 'facturas'; pintar(); };
  window.pvDepto = d => { S.depto = d; S.pestana = 'facturas'; pintar(); };
  window.pvBuscarProv = n => { S.buscar = n; S.filtro = ''; S.depto = ''; S.pestana = 'facturas'; S.todoAnio = true; pintar(); };
  let tBuscar = null;
  window.pvBuscar = v => { S.buscar = v; clearTimeout(tBuscar); tBuscar = setTimeout(() => { pintar(); const i = $('pv-buscar'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 200); };
  window.pvAbrir = id => { S.abierta = String(id); cargarVehiculos().then(pintarFicha); pintarFicha(); pintar(); };
  window.pvCerrar = () => { const c = $('pv-ficha'); S.abierta = null; if (c) { c.classList.remove('visible'); setTimeout(() => c.remove(), 250); } pintar(); if (window.pvFichaAlCerrar) window.pvFichaAlCerrar(); };
  // (20 nov 2026) Holded glass abre esta misma ficha para sus facturas de compra
  // (con su bloque «Holded» arriba: ver pvFichaExtra en holded-glass.js).
  window.pvAbrirDesdeFuera = async (fileId, recargar) => {
    S.abierta = String(fileId);
    if (!S.d || recargar) await cargar(); else pintarFicha();
    cargarVehiculos().then(() => { if (S.abierta === String(fileId)) pintarFicha(); });
    return !!$('pv-ficha');
  };
  window.pvGuardar = (el, campo) => guardar(el, campo);
  window.pvRecargar = () => cargar();
  // Albaranes
  window.pvAbrirAlb = id => {
    if (S.abierta) { const c = $('pv-ficha'); S.abierta = null; if (c) c.remove(); } // el visor es uno solo
    S.albAbierto = String(id); pintarFichaAlb();
  };
  window.pvCerrarAlb = () => { const c = $('pv-ficha-alb'); S.albAbierto = null; if (c) { c.classList.remove('visible'); setTimeout(() => c.remove(), 250); } };
  window.pvAbrirFacturaDeAlb = fileId => { const c = $('pv-ficha-alb'); S.albAbierto = null; if (c) c.remove(); window.pvAbrir(fileId); };
  async function postAlb(url, cuerpo) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo || {}) });
    const d = await r.json().catch(() => ({ error: 'El servidor respondió ' + r.status }));
    if (!r.ok || d.error) throw new Error(d.error || 'Error');
    return d;
  }
  window.pvGuardarAlb = async (el, campo) => {
    try {
      const d = await postAlb('/api/albaranes/' + encodeURIComponent(S.albAbierto) + '/editar', { campo, valor: el.value });
      const i = (S.alb || []).findIndex(a => a.id === d.albaran.id); if (i >= 0) S.alb[i] = d.albaran;
      toast('Guardado'); pintar();
    } catch (e) { toast('No se ha guardado: ' + e.message, true); }
  };
  // Quita «Revisar»: confianza → alta (como «Marcar como revisada» en las facturas)
  window.pvAlbRevisado = async () => {
    try {
      const d = await postAlb('/api/albaranes/' + encodeURIComponent(S.albAbierto) + '/editar', { campo: 'confianza', valor: 'alta' });
      const i = (S.alb || []).findIndex(a => a.id === d.albaran.id); if (i >= 0) S.alb[i] = d.albaran;
      toast('Marcado como revisado'); pintar(); pintarFichaAlb();
    } catch (e) { toast('No se ha guardado: ' + e.message, true); }
  };
  window.pvSelAlb = (id, si) => { const x = S.albCruce; if (!x) return; if (si) x.sel.add(id); else x.sel.delete(id); pintarAlbFicha(); };
  window.pvCruzarAlb = async () => {
    const x = S.albCruce; if (!x || !x.sel.size) return;
    try {
      const d = await postAlb('/api/albaranes/cruzar', { fileId: x.fileId, ids: [...x.sel] });
      toast(d.cruzados + ' albarán(es) cruzado(s)'); x.sel.clear();
      await cargarAlbaranes(); pintar(); cargarAlbFicha(x.fileId);
    } catch (e) { toast('No se ha cruzado: ' + e.message, true); }
  };
  window.pvSoltarAlb = async id => {
    if (!confirm('¿Soltar este albarán de la factura? Volverá a quedar pendiente.')) return;
    try {
      await postAlb('/api/albaranes/' + encodeURIComponent(id) + '/soltar');
      toast('Albarán pendiente otra vez');
      await cargarAlbaranes(); pintar();
      if (S.albAbierto) pintarFichaAlb();
      if (S.abierta) cargarAlbFicha(S.abierta);
    } catch (e) { toast('No se ha soltado: ' + e.message, true); }
  };
  window.pvEliminarAlb = async id => {
    if (!confirm('¿Eliminar este albarán? Se borra también su archivo y no se puede deshacer.')) return;
    try {
      const r = await fetch('/api/albaranes/' + encodeURIComponent(id), { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      toast('Albarán eliminado'); window.pvCerrarAlb(); await cargarAlbaranes(); pintar();
    } catch (e) { toast('No se ha eliminado: ' + e.message, true); }
  };
  window.pvRequiere = async el => {
    const proveedor = el.dataset.prov, si = el.checked;
    el.disabled = true;
    try {
      const d = await postAlb('/api/albaranes/requiere', { proveedor, requiere: si });
      S.albReq = new Set((d.requieren || []).map(provClave));
      toast(si ? `${proveedor}: requiere albarán` : `${proveedor}: ya no requiere albarán`);
      pintar(); if (S.abierta) pintarAlbFicha();
    } catch (e) { el.checked = !si; toast('No se ha guardado: ' + e.message, true); }
    el.disabled = false;
  };
  window.pvBuscaAlb = v => { const x = S.albCruce; if (!x) return; x.busca = v; const r = $('pv-alb-res'); if (r) r.innerHTML = resultadosAlb(); };
  window.pvAnadirAlb = id => {
    const x = S.albCruce, a = albPend().find(y => y.id === id); if (!x || !a) return;
    x.extra = (x.extra || []).concat([a]); x.sel.add(id); x.busca = ''; pintarAlbFicha();
  };
  window.pvBuscaFac = v => {
    const r = $('pv-alb-fac-res'), a = (S.alb || []).find(y => y.id === S.albAbierto); if (!r || !a) return;
    const b = normal(v.trim());
    if (!b) { r.innerHTML = ''; return; }
    const l = facturasUnicas().filter(f => !f.rectificativa && (normal(f.proveedor).includes(b) || normal(f.numeroFactura).includes(b) || normal(f.concepto).includes(b) || String(f.totalFac.toFixed(2)).includes(b.replace(',', '.'))))
      .sort((x, y) => (provClave(y.proveedor) === provClave(a.proveedor)) - (provClave(x.proveedor) === provClave(a.proveedor)) || diasEntre(x.fecha, a.fecha) - diasEntre(y.fecha, a.fecha))
      .slice(0, 12);
    r.innerHTML = l.length ? l.map(f => filaFacturaAsociar(a, f)).join('') : '<p class="pv-sutil">Ninguna factura con esa búsqueda.</p>';
  };
  window.pvAsociarFactura = async (albId, fileId) => {
    try {
      const d = await postAlb('/api/albaranes/cruzar', { fileId, ids: [albId] });
      if (!d.cruzados) throw new Error('el albarán ya estaba asociado a otra factura');
      toast('Albarán asociado a la factura');
      await cargarAlbaranes(); pintar(); pintarFichaAlb();
    } catch (e) { toast('No se ha asociado: ' + e.message, true); }
  };

  // ── Ver un documento encima, sin salir de la ficha (9 dic 2026, usuario) ──
  // Desde la factura se ve el albarán (y al revés) con el mismo visor: zoom,
  // rueda, girar e imprimir. Al cerrar se vuelve a la ficha tal como estaba:
  // el visor de debajo se guarda (estado y dibujo) y se recupera al cerrar.
  let DEBAJO = null;
  window.pvVerDoc = (tipo, ref) => {
    let fileId, titulo, sub, cifra, ficha;
    if (tipo === 'alb') {
      const a = (S.alb || []).find(x => x.id === String(ref)); if (!a) return toast('Albarán no encontrado', true);
      fileId = a.file_id; titulo = a.proveedor || ''; sub = `Albarán nº ${a.numero || '—'} · ${fechaEs(a.fecha)}`;
      cifra = a.total ? eur(a.total) : '<span class="pv-sutil">Sin importes</span>'; ficha = `pvCerrarDoc(); pvAbrirAlb('${esc(a.id)}')`;
    } else {
      const ls = lineas().filter(x => String(x.fileId) === String(ref)); if (!ls.length) return toast('Factura no encontrada', true);
      const f = ls[0]; fileId = f.fileId; titulo = f.proveedor || ''; sub = `Factura ${f.numeroFactura || ''} · ${f.fecha || ''}`;
      cifra = eur(ls.reduce((t, x) => t + num(x.importeTotal), 0)); ficha = `pvCerrarDoc(); pvAbrirFacturaDeAlb('${esc(f.fileId)}')`;
    }
    if ($('pv-encima')) window.pvCerrarDoc();
    const marco = $('pv-visor'); if (marco) marco.id = 'pv-visor-debajo';
    DEBAJO = { vis: VIS, marco };
    VIS = { fileId: null };
    const cont = document.createElement('div'); cont.id = 'pv-encima'; cont.className = 'pv-ficha-fondo pv-encima-fondo';
    cont.onclick = e => { if (e.target === cont) window.pvCerrarDoc(); };
    const tipoImp = tipo === 'alb' ? 'albaran' : 'factura';
    cont.innerHTML = `<div class="pv-encima g-vidrio">
      <header>${avatar(titulo)}<div><small>${esc(sub)}</small><h2>${esc(titulo)}</h2></div><strong>${cifra}</strong>
        <button class="pv-mini" onclick="${ficha}">Ir a su ficha</button>
        <button class="pv-boton prim" onclick="pvCerrarDoc()" title="Volver (Esc)">${I.izq}Volver</button></header>
      <div class="pv-visor">
        <div class="pv-visor-barra">
          <button class="pv-mini" onclick="pvVisor('ajustar')">${I.ajustar}Ajustar</button>
          <button class="pv-mini" onclick="pvVisor('ancho')">${I.ancho}Ancho</button>
          <button class="pv-flecha" onclick="pvVisor('menos')" title="Alejar">${I.menos}</button>
          <button class="pv-flecha" onclick="pvVisor('mas')" title="Acercar">${I.mas}</button>
          <button class="pv-flecha" id="pv-visor-girar" onclick="pvVisor('girar')" title="Girar la foto">${I.girar}</button>
          <button class="pv-mini" style="margin-left:auto" onclick="pvImprimir('${tipoImp}')">${I.imprimir}Imprimir</button>
          <button class="pv-mini" onclick="verArchivoFactura('${esc(fileId)}')">Abrir en otra pestaña ${I.externo}</button>
        </div>
        <div class="pv-visor-marco" id="pv-visor"><div class="pv-vacio">Cargando…</div></div>
      </div></div>`;
    // El botón de girar de la ficha de debajo se aparta mientras tanto (mismo id)
    const g = document.querySelector('#pv-ficha #pv-visor-girar, #pv-ficha-alb #pv-visor-girar'); if (g) g.id = 'pv-visor-girar-debajo';
    document.body.appendChild(cont);
    requestAnimationFrame(() => cont.classList.add('visible'));
    cargarVisor(fileId);
  };
  window.pvCerrarDoc = () => {
    const c = $('pv-encima'); if (!c) return;
    const m = c.querySelector('#pv-visor'); if (m) m.id = '';
    const g = c.querySelector('#pv-visor-girar'); if (g) g.id = '';
    c.id = ''; c.classList.remove('visible'); setTimeout(() => c.remove(), 200);
    if (DEBAJO) {
      VIS = DEBAJO.vis; turnoPdf++;
      if (DEBAJO.marco) DEBAJO.marco.id = 'pv-visor';
      const gd = $('pv-visor-girar-debajo'); if (gd) gd.id = 'pv-visor-girar';
      DEBAJO = null;
    }
  };
  window.pvFichaVehiculo = id => { if (typeof abrirFichaVehiculo === 'function') abrirFichaVehiculo(id).then(() => { const s = $('veh-sec-gastos'); if (s) s.scrollIntoView({ behavior: 'smooth' }); }); };
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if ($('pv-encima')) window.pvCerrarDoc(); else if (S.albAbierto) window.pvCerrarAlb(); else if (S.abierta) window.pvCerrar(); });

  window.cargarProveedoresGlass = function () {
    const t = $('content-title'); if (t) t.textContent = 'Facturas Proveedores';
    $('content-body').innerHTML = '<div class="pv" id="pv-root"></div>';
    if (!S.mes) S.mes = hoyMes();
    S.abierta = null; const c = $('pv-ficha'); if (c) c.remove();
    S.albAbierto = null; const ca = $('pv-ficha-alb'); if (ca) ca.remove();
    if ($('pv-encima')) window.pvCerrarDoc();
    pintar();
    cargar();
  };
})();
