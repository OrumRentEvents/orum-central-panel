// ================================================================
// FACTURAS DE GASTOS → HOLDED (5 oct 2026)
// ================================================================
// Las facturas de proveedores ya llegan a ORUM Central: PDF en Drive
// (carpeta por proveedor) → Apps Script FacturasProveedores → Sheet
// FACTURAS_LOG (ver /api/facturas-proveedores en server.js).
//
// NUEVO (9 oct 2026): el contable APRUEBA EN ORUM CENTRAL antes de volcar.
// El proceso de las 7:00 solo lee y comprueba cada factura y la deja
// "por aprobar" (no toca Holded). En /holded.html el contable ve el PDF, los
// importes y la cuenta de gasto propuesta (la habitual del proveedor), puede
// cambiarla para esa factura y pulsa Aceptar: entonces se crea la compra en
// Holded YA APROBADA (decidido por el usuario: se revisa una sola vez, aquí)
// con el PDF adjunto y PAGADA (9 oct 2026: la fecha del pago la elige el
// contable; la tesorería sale de la forma de pago, ver TESORERIAS_PAGO).
// Solo facturas YA PAGADAS: con "Forma de pago" rellena en Facturas
// Proveedores; sin ella quedan "pendiente_pago" y no se preparan. El contable
// puede corregir fecha y vencimiento si la lectura del PDF se equivocó
// (holded_sync_compras.correccion).
//
// Los datos salen de la lectura única de cada PDF (lib/lecturaFacturas.js,
// tabla facturas_proveedores) que hace la sincronización de las 6:00: aquí
// no se vuelve a leer nada salvo que se pulse "Releer" (o la factura se
// leyera antes del 5 oct 2026 y aún no tenga lectura guardada).
// La cuenta de gasto habitual, el IVA 0 % y la retención de cada proveedor
// se configuran en Financiero → Config. Cuentas de gasto (tabla
// holded_proveedores), eligiendo del plan de cuentas 6 de Sage (tabla
// cuentas_gasto). Config. Facturas Proveedores es otra cosa: solo el
// departamento al que se imputa el gasto.
// Solo facturas posteriores al corte (las anteriores están en Sage).
// ================================================================

const { supabase } = require('./supabaseSource');
const h = require('./holded');
const { leerYGuardar, lecturaGuardada, normalizarNif, limpiarPdfBase64 } = require('./lecturaFacturas');
const veh = require('./holdedVehiculos');
const { FORMAS_PAGO: FORMAS_PAGO_FACTURA, TARJETA_ANTIGUA } = require('./formasPago');
const CUENTAS_LUZ = [62800002, 62800003, 62800007, 62800008];
const EQUIVALENCIAS = require('./holdedPlan.json').equivalencias; // cuenta de Sage → cuenta del plan nuevo

// appsScript: solo para descargar el PDF de Drive. datos: listado y reparto
// de las facturas en Supabase (lib/facturasProveedoresDatos.js, oct 2026).
let appsScript = { url: null, token: null, datos: null };
function configurar(cfg) { appsScript = cfg; }

// Tipo de IVA leído → impuesto de compra de Holded. El 0 % depende del
// proveedor (exento, no sujeto, intracomunitario, ISP…): va en su ficha.
const IVA_COMPRA = { 21: 'p_iva_21', 10: 'p_iva_10', 5: 'p_iva_5', 4: 'p_iva_4' };
// La retención del 19 % puede ser de alquiler o de capital: va en la ficha.
const RETENCION = { 15: 'p_ret_15', 7: 'p_ret_7' };
// Opciones para la ficha del proveedor (pantalla).
const OPCIONES_IVA_CERO = [
  { key: 'p_iva_exento', nombre: 'Exento (art. 20)' },
  { key: 'p_iva_nosujeto', nombre: 'No sujeto' },
  { key: 'p_iva_0', nombre: 'IVA 0 %' },
  { key: 'p_iva_adqintras_21', nombre: 'Adq. intracomunitaria de servicios 21 %' },
  { key: 'p_iva_adqintrab_21', nombre: 'Adq. intracomunitaria de bienes 21 %' },
  { key: 'p_iva_invsuj', nombre: 'Inversión del sujeto pasivo 21 %' },
];
const OPCIONES_RETENCION = [
  { key: 'p_ret_15', nombre: 'Retención 15 % (profesionales)' },
  { key: 'p_ret_7', nombre: 'Retención 7 % (profesionales inicio)' },
  { key: 'p_retrent_19', nombre: 'Retención 19 % alquiler de inmuebles' },
  { key: 'p_ret_19', nombre: 'Retención 19 % capital mobiliario' },
];

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

// ---- Apps Script (Sheet de facturas de proveedores) ----
async function appsScriptGet(action, extra = {}) {
  if (!appsScript.url) throw new Error('Falta APPS_SCRIPT_FACTURAS_URL');
  const params = new URLSearchParams({ token: appsScript.token, action, ...extra });
  const r = await fetch(`${appsScript.url}?${params.toString()}`);
  const d = await r.json();
  if (d.error) throw new Error(`Apps Script ${action}: ${d.error}`);
  return d;
}

// Facturas de la Sheet agrupadas por PDF (una factura con varios periodos
// ocupa varias filas con el mismo fileId).
async function facturasSheet() {
  const [facturas, reparto] = await Promise.all([appsScript.datos.listado(), appsScript.datos.reparto()]);
  const repartoPorProv = {};
  (reparto || []).forEach(r => { (repartoPorProv[String(r.proveedor)] = repartoPorProv[String(r.proveedor)] || []).push(`${r.departamento} ${r.porcentaje}%`); });
  const porFile = {};
  (facturas || []).forEach(f => {
    const k = String(f.fileId);
    if (!porFile[k]) porFile[k] = { fileId: k, proveedor: String(f.proveedor), nombreArchivo: f.nombreArchivo, numero: String(f.numeroFactura || ''), fecha: h.fechaFila(null, f.fecha) /* DD/MM/YYYY o ISO */, total: 0, neto: 0, formaPago: '', filas: [], reparto: repartoPorProv[String(f.proveedor)] || [] };
    // Abonos: en el listado van en negativo; para Holded se trabaja en positivo.
    porFile[k].total = r2(porFile[k].total + Math.abs(Number(f.importeTotal) || 0));
    porFile[k].neto = r2(porFile[k].neto + (Number(f.importeTotal) || 0)); // con su signo
    // La forma de pago se rellena a mano y puede estar solo en una de las filas.
    if (!porFile[k].formaPago && String(f.formaPago || '').trim()) porFile[k].formaPago = String(f.formaPago).trim();
    if (f.fila) porFile[k].filas.push(f.fila);
  });
  return Object.values(porFile);
}
// Las que tocan a Holded: posteriores a la fecha de corte (o sin fecha leída).
async function facturasDesdeCorte() {
  return (await facturasSheet()).filter(f => !f.fecha || f.fecha > h.FECHA_CORTE);
}

// ---- Plan de cuentas de gasto ----
// Tabla cuentas_gasto: grupo 6 con los nombres de Sage. Es lo que se elige en
// Config. Cuentas de gasto y al aprobar cada factura.
async function planCuentas({ soloActivas = false } = {}) {
  let q = supabase.from('cuentas_gasto').select('numero,nombre,activa').order('numero');
  if (soloActivas) q = q.eq('activa', true);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// Cuentas 524 de leasing (20 nov 2026, pedido por el usuario): no están en
// cuentas_gasto (solo grupo 6), pero al aprobar hay que saber qué vehículos
// tienen leasing. Salen de Holded (5241, una por vehículo) y se suman al plan.
async function cuentasLeasingPlan() {
  const lista = new Map();
  try {
    (await cuentasHolded()).filter(a => String(a.numero).startsWith(GRUPO_AMORTIZACION_LEASING))
      .forEach(a => lista.set(a.numero, { numero: a.numero, nombre: a.nombre || 'LEASING', activa: true, leasing: true }));
  } catch (e) { console.error('[Holded gastos] cuentas 524 de Holded:', e.message); }
  return [...lista.values()];
}
async function planConLeasing(opciones) {
  const [plan, leasing] = await Promise.all([planCuentas(opciones), cuentasLeasingPlan()]);
  const ya = new Set(plan.map(c => c.numero));
  return plan.concat(leasing.filter(c => !ya.has(c.numero))).sort((a, b) => a.numero - b.numero);
}

// Histórico de Sage 2026 por NIF del proveedor (tabla sage_historico_proveedor,
// importada del diario + plan de cuentas de Sage): cuentas 6 que usó, de más
// a menos apuntes. Sirve para proponer la cuenta habitual y como pista al
// aprobar facturas de proveedores que reparten (luz por local, gasoil por
// matrícula…). Devuelve { nif: { nombre_sage, cuentas: [{cuenta, nombre, apuntes, importe}] } }.
function traducirCuentasSage(cuentas, plan) {
  const junto = new Map();
  cuentas.forEach(c => {
    const nueva = EQUIVALENCIAS[String(c.cuenta)];
    const n = nueva && plan[nueva] ? nueva : Number(c.cuenta);
    const y = junto.get(n);
    if (y) { y.apuntes = (Number(y.apuntes) || 0) + (Number(c.apuntes) || 0); y.importe = r2((Number(y.importe) || 0) + (Number(c.importe) || 0)); }
    else junto.set(n, { ...c, cuenta: n, nombre: plan[n] || c.nombre });
  });
  return [...junto.values()].sort((a, b) => (Number(b.apuntes) || 0) - (Number(a.apuntes) || 0));
}
async function historicoSage(nifs) {
  const lista = [...new Set((nifs || []).filter(Boolean).map(normalizarNif))];
  if (!lista.length) return {};
  const { data, error } = await supabase.from('sage_historico_proveedor').select('nif,nombre_sage,cuentas').in('nif', lista);
  if (error) { console.error('[Holded gastos] histórico Sage:', error.message); return {}; }
  // Las cuentas de Sage se traducen a las del plan nuevo (si ya está cargado) y las
  // que van a la misma se juntan.
  const plan = {};
  (await planCuentas({ soloActivas: true })).forEach(c => { plan[c.numero] = c.nombre; });
  const res = {};
  (data || []).forEach(x => { res[x.nif] = { nombre_sage: x.nombre_sage, cuentas: traducirCuentasSage(x.cuentas || [], plan) }; });
  return res;
}

// Cuentas que existen en Holded (para saber su id: la línea de la compra
// lleva el id de la cuenta, no el número). Tienen que estar creadas en Holded
// con el mismo número que en el plan.
let cacheCuentas = null;
async function cuentasHolded() {
  if (cacheCuentas && Date.now() - cacheCuentas.ts < 3600e3) return cacheCuentas.lista;
  const d = await h.holded('GET', '/accounting-accounts?include_empty=true');
  const items = (d && (d.items || d.data || d)) || [];
  const lista = items
    .map(a => ({ id: a.id, numero: Number(a.number || a.num), nombre: a.name }))
    .filter(a => /^(6|2|524)/.test(String(a.numero)))
    .sort((a, b) => a.numero - b.numero);
  cacheCuentas = { ts: Date.now(), lista };
  return lista;
}

// Cuenta de gasto nueva (19 nov 2026, pedido por el usuario): si está en el
// plan de ORUM (Config. Cuentas de gasto) y no en Holded, se crea en Holded con
// el mismo número y nombre (POST /accounting-accounts, prefix = 4 primeras
// cifras). Ya no hay que crearla a mano.
async function crearCuentaHolded(numero, nombre) {
  const creada = await h.holded('POST', '/accounting-accounts', { prefix: Number(String(numero).slice(0, 4)), number: Number(numero), name: nombre });
  const id = creada && (creada.id || (creada.data && creada.data.id));
  if (!id) throw new Error(`Holded no devolvió id al crear la cuenta ${numero}`);
  cacheCuentas = null;
  return { id, numero: Number(numero), nombre };
}

// ---- Leasing (19 nov 2026, decidido por el usuario) ----
// La cuota se reparte en capital (524), intereses (662) y seguro (625).
// 24 dic 2026 (Sergio): las cuentas son las del VEHÍCULO o la máquina, no las del
// contrato (5241xxxx, 66231xxx y 6251xxxx con el mismo final, lib/holdedVehiculos.js),
// y el desglose se confirma SIEMPRE antes de aceptar. El vehículo de cada contrato se
// elige una vez y queda en holded_leasing.
const GRUPO_AMORTIZACION_LEASING = '5241';
const SERIE_LEASING = { amortizacion: 'leasing', intereses: 'intereses', seguro: 'seguro' };
// "0182 4135 0501 00000001792798" y "1792798" son el mismo contrato.
const claveContrato = c => { const d = String(c || '').replace(/\D/g, ''); return d ? String(Number(d.slice(-14))) : ''; };

// Reparto propuesto a partir de la lectura (solo un tipo de IVA y que cuadre
// con la base). Las cuentas de amortización y seguro se rellenan al mostrar
// (pueden no existir aún: "nueva").
function repartoPropuesto(ex) {
  const l = ex && ex.leasing;
  const iva = (ex && ex.lineas_iva) || [];
  if (!l || iva.length !== 1) return null;
  const base = r2(iva[0].base);
  const partes = [
    { tipo: 'amortizacion', importe: r2(l.amortizacion) },
    { tipo: 'intereses', importe: r2(l.intereses) },
    { tipo: 'seguro', importe: r2(l.seguro) },
    { tipo: 'otros', importe: r2(l.otros) }
  ].filter(p => p.importe > 0);
  if (!partes.length || Math.abs(r2(partes.reduce((s, p) => s + p.importe, 0)) - base) > 0.011) return null;
  return { contrato: claveContrato(l.contrato), bien: l.bien || '', lineas: partes };
}

// Cuota de leasing: la lectura trae desglose o el concepto lo dice. Sin desglose
// que cuadre, se pide a mano (partes a 0): nunca va entera a una sola cuenta.
function leasingDe(ex) {
  const prop = repartoPropuesto(ex);
  if (prop) return prop;
  const l = (ex && ex.leasing) || null;
  if (!l && !/\bleasing\b|arrendamiento financiero/i.test(String((ex && ex.concepto) || ''))) return null;
  return { contrato: claveContrato(l && l.contrato), bien: (l && l.bien) || '', sin_desglose: true, lineas: ['amortizacion', 'intereses', 'seguro'].map(tipo => ({ tipo, importe: r2(l && l[tipo]) })) };
}

// tipo (23 nov 2026, ficha del proveedor): 'acreedor' → contacto «creditor»
// (cuenta 410 que asigna Holded); si no, «supplier» (400). Solo cuenta al
// CREAR el contacto: uno que ya existe conserva su cuenta.
// Regla automática (23 nov 2026, acordada con el usuario): si en la ficha no
// se ha elegido, el tipo sale de la cuenta de gasto: 60x (compras de
// mercancía/material) → proveedor 400; cualquier otra (62x servicios, 63x…)
// → acreedor 410.
function tipoContactoDe(prov, cuenta) {
  if (prov && (prov.tipo_contacto === 'proveedor' || prov.tipo_contacto === 'acreedor')) return prov.tipo_contacto;
  return String(cuenta || '').startsWith('60') ? 'proveedor' : 'acreedor';
}
async function contactoProveedor(nif, nombre, tipo) {
  const existente = await h.buscarContactoHolded(nif);
  if (existente) return existente;
  const creado = await h.holded('POST', '/contacts', { name: nombre, code: nif, type: tipo === 'acreedor' ? 'creditor' : 'supplier', is_person: /^[0-9XYZ]/.test(nif) });
  const id = creado && (creado.id || (creado.data && creado.data.id));
  if (!id) throw new Error(`Holded no devolvió id al crear el proveedor ${nif}`);
  h.contactosCreados[nif] = { id, name: nombre };
  return h.contactosCreados[nif];
}

// Abonos de proveedor (9 oct 2026, pedido por el usuario): mismo camino que
// una factura de gasto (pendiente de pago → por aprobar → aceptar) pero en
// Holded van como DEVOLUCIÓN DE COMPRA, con las líneas en positivo (Holded les
// da la vuelta: 4xx D / 6xx H / 472 H) y el cobro de la devolución en positivo
// sobre el propio abono, igual que las notas de crédito de venta.
// Ruta de la API v2 sin probar todavía contra Holded.
const RUTA_COMPRA = { factura: '/purchases', abono: '/purchase-refunds' };
const rutaDe = ex => ex && ex.es_rectificativa ? RUTA_COMPRA.abono : RUTA_COMPRA.factura;

// mime: desde oct 2026 la factura también puede ser una foto subida desde el panel.
async function adjuntarPdf(ruta, purchaseId, base64, nombreArchivo, mime = 'application/pdf') {
  const form = new FormData();
  const esPdf = mime === 'application/pdf';
  form.append('file', new Blob([Buffer.from(esPdf ? limpiarPdfBase64(base64) : base64, 'base64')], { type: mime }), nombreArchivo || (esPdf ? 'factura.pdf' : 'factura.jpg'));
  const r = await fetch(`https://api.holded.com/api/v2${ruta}/${purchaseId}/attachments`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.HOLDED_API_KEY}` }, body: form
  });
  if (!r.ok) throw new Error(`adjuntar PDF devolvió ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

async function guardar(fila) {
  const { error } = await supabase.from('holded_sync_compras').upsert({ ...fila, actualizado_en: new Date().toISOString() });
  if (error) console.error('[Holded gastos] guardando holded_sync_compras:', error.message);
}

// Lee y comprueba la factura de un PDF (no toca Holded). Devuelve
// { ok:false, motivo } si algo no cuadra, o los datos para crear la compra.
// correccion: {fecha?, vencimiento?} del contable (holded_sync_compras.correccion),
// sustituye a lo leído del PDF.
async function comprobarFactura(f, { releer = false, correccion = null } = {}) {
  // 1) Lectura única guardada en Supabase (solo se lee el PDF si no la hay o se pide releer)
  let pdf = null;
  let ex = releer ? null : await lecturaGuardada(f.fileId);
  if (!ex) {
    pdf = await appsScript.archivo(f.fileId); // { base64, mime }: Supabase, o Drive si es antigua sin copiar
    ex = await leerYGuardar({ fileId: f.fileId, proveedor: f.proveedor, nombreArchivo: f.nombreArchivo, base64: pdf.base64, mime: pdf.mime });
  }
  if (correccion) {
    ex = { ...ex };
    if (correccion.fecha) ex.fecha = correccion.fecha;
    if ('vencimiento' in correccion) ex.vencimiento = correccion.vencimiento || null;
    // (20 nov 2026) Corrección de una bloqueada desde Holded glass: lo que la IA leyó mal.
    if (correccion.nif) ex.nif = correccion.nif;
    if (correccion.numero) ex.numero = correccion.numero;
    if (correccion.total != null) ex.total = correccion.total;
    if (Array.isArray(correccion.lineas_iva) && correccion.lineas_iva.length) ex.lineas_iva = correccion.lineas_iva;
    if (correccion.retencion_importe != null) ex.retencion_importe = correccion.retencion_importe;
    if (correccion.moneda) ex.moneda = correccion.moneda;
  }
  // Abono: el PDF puede traer los importes en negativo; se trabaja en positivo
  // (en Holded la devolución de compra ya le da la vuelta).
  if (ex.es_rectificativa) {
    const abs = n => n == null ? n : Math.abs(Number(n) || 0);
    ex = { ...ex, total: abs(ex.total), retencion_importe: abs(ex.retencion_importe), lineas_iva: (ex.lineas_iva || []).map(l => ({ ...l, base: abs(l.base), cuota: abs(l.cuota) })) };
  }
  const nif = normalizarNif(ex.nif);
  const baseTotal = r2((ex.lineas_iva || []).reduce((s, l) => s + Number(l.base || 0), 0));
  const cuotaTotal = r2((ex.lineas_iva || []).reduce((s, l) => s + Number(l.cuota || 0), 0));
  const datos = { nif, numero: ex.numero, fecha: ex.fecha || null, total: r2(ex.total) };
  const fallo = motivo => ({ ok: false, motivo, datos, ex });

  // 2) Comprobaciones
  if (ex.fecha && ex.fecha <= h.FECHA_CORTE) return fallo(`Factura del ${ex.fecha}: anterior al corte (${h.FECHA_CORTE}), va en el saldo inicial de Sage`);
  if ((ex.moneda || 'EUR').toUpperCase() !== 'EUR') return fallo(`Factura en ${ex.moneda}: pon los importes en euros (lo que cargó el banco o la tarjeta) y cambia la moneda a EUR`);
  if (!nif) return fallo('No se ha podido leer el NIF del proveedor');
  if (!(ex.lineas_iva || []).length) return fallo('No se ha podido leer el cuadro de IVA');
  const cuadre = r2(baseTotal + cuotaTotal - Number(ex.retencion_importe || 0));
  if (Math.abs(cuadre - r2(ex.total)) > 0.03) return fallo(`La lectura no cuadra: base ${baseTotal} + IVA ${cuotaTotal} − retención ${r2(ex.retencion_importe)} = ${cuadre} ≠ total ${r2(ex.total)}`);

  // 3) Ficha del proveedor (se aprende el NIF de la primera factura)
  let { data: prov } = await supabase.from('holded_proveedores').select('*').eq('proveedor', f.proveedor).maybeSingle();
  if (!prov) {
    prov = { proveedor: f.proveedor, nif, nombre_fiscal: ex.emisor_nombre };
    await supabase.from('holded_proveedores').upsert({ ...prov, actualizado_por: 'automático' });
  } else if (!prov.nif) {
    prov.nif = nif; prov.nombre_fiscal = prov.nombre_fiscal || ex.emisor_nombre;
    await supabase.from('holded_proveedores').update({ nif, nombre_fiscal: prov.nombre_fiscal }).eq('proveedor', f.proveedor);
  }
  if (normalizarNif(prov.nif) !== nif) return fallo(`El NIF leído (${nif}) no es el del proveedor "${f.proveedor}" (${prov.nif}): ¿PDF en la carpeta equivocada?`);
  // Sin cuenta habitual: si en Sage este NIF siempre fue a la misma cuenta, se
  // toma esa (solo propuesta: el contable la confirma al aprobar).
  if (!prov.cuenta_gasto) {
    const hist = (await historicoSage([nif]))[nif];
    if (hist && hist.cuentas.length === 1) {
      prov.cuenta_gasto = hist.cuentas[0].cuenta;
      await supabase.from('holded_proveedores').update({ cuenta_gasto: prov.cuenta_gasto, actualizado_por: 'histórico Sage', actualizado_en: new Date().toISOString() }).eq('proveedor', f.proveedor);
    }
  }

  // Duplicados: mismo proveedor y número ya enviado desde otro PDF
  const { data: dup } = await supabase.from('holded_sync_compras').select('file_id,nombre_archivo').eq('nif', nif).eq('numero', ex.numero).not('holded_purchase_id', 'is', null).neq('file_id', f.fileId).limit(1);
  if (dup && dup.length) return fallo(`Duplicada: la factura ${ex.numero} de este proveedor ya se envió (${dup[0].nombre_archivo})`);

  // 4) Impuestos por línea (la cuenta se pone al aprobar)
  let retKey = null;
  if (Number(ex.retencion_importe) > 0) {
    retKey = prov.retencion || RETENCION[Number(ex.retencion_porcentaje)];
    if (!retKey) return fallo(`Retención del ${ex.retencion_porcentaje} %: indicar el tipo en Config. Cuentas de gasto`);
  }
  const lineas = [];
  for (const l of ex.lineas_iva) {
    // (23 nov 2026) Una línea con base 0 no aporta nada: se salta ANTES de
    // pedir el tipo de 0 % (Repsol Butano trae un «0 % · 0,00» vacío en el
    // cuadro de IVA y quedaba bloqueada como si fuera sin IVA).
    if (r2(l.base) === 0) continue;
    const tipo = Number(l.tipo);
    const ivaKey = tipo === 0 ? prov.iva_cero : IVA_COMPRA[tipo];
    if (!ivaKey) return fallo(tipo === 0 ? 'Línea al 0 % de IVA: indicar en Config. Cuentas de gasto si es exenta, no sujeta, intracomunitaria…' : `IVA del ${tipo} % sin equivalente en Holded`);
    lineas.push({ name: ex.concepto || f.proveedor, units: 1, price: r2(l.base), taxes: retKey ? [ivaKey, retKey] : [ivaKey] });
  }
  return { ok: true, ex, pdf, nif, prov, datos, lineas };
}

// Prepara la factura de un PDF: si cuadra queda "por aprobar" (sin tocar Holded).
async function procesarFactura(f, { releer = false, sinPagar = false } = {}) {
  const { data: previa } = await supabase.from('holded_sync_compras').select('*').eq('file_id', f.fileId).maybeSingle();
  if (previa && previa.holded_purchase_id) return { estado: previa.estado, ya: true };
  const base = { file_id: f.fileId, proveedor: f.proveedor, nombre_archivo: f.nombreArchivo };
  // (20 nov 2026, usuario) «Volcar sin pagar»: la factura entra en Holded
  // aprobada y pendiente de pago; el pago se registra después desde ORUM
  // (registrarPago). Si mientras tanto le ponen forma de pago, va como pagada.
  const pagada = !!String(f.formaPago || '').trim();
  const sinPagarFinal = !pagada && (sinPagar || !!(previa && previa.sin_pagar));
  // Solo se vuelcan facturas YA PAGADAS (decidido por el usuario 9 oct 2026):
  // lo marca la columna "Forma de pago" de Facturas Proveedores, que se rellena
  // al pagar. Vacía = pendiente de pago: espera, no pasa a "por aprobar".
  if (!pagada && !sinPagarFinal) {
    await guardar({ ...base, numero: f.numero || null, total: f.total || null, fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(f.fecha || '')) ? f.fecha : null, estado: 'pendiente_pago', error: 'Pendiente de asignar pago (sin forma de pago en Facturas Proveedores)' });
    return { estado: 'pendiente_pago' };
  }
  const c = await comprobarFactura(f, { releer, correccion: previa ? previa.correccion : null });
  if (!c.ok) {
    await guardar({ ...base, ...c.datos, extraccion: c.ex || null, estado: 'bloqueada', error: c.motivo, sin_pagar: sinPagarFinal });
    return { estado: 'bloqueada', motivo: c.motivo };
  }
  // La cuenta elegida a mano para esta factura (si la hubo) se respeta.
  await guardar({ ...base, ...c.datos, extraccion: c.ex, estado: 'por_aprobar', error: null, cuenta_gasto: previa ? previa.cuenta_gasto : null, forma_pago: pagada ? String(f.formaPago).trim() : null, sin_pagar: sinPagarFinal });
  return { estado: 'por_aprobar' };
}

// El contable acepta la factura en ORUM Central → compra APROBADA en Holded
// con la cuenta elegida y el PDF adjunto. guardarHabitual: la cuenta pasa a
// ser también la habitual del proveedor.
// fecha / vencimiento (YYYY-MM-DD): corrección del contable si la lectura del
// PDF se equivocó; sustituyen a los leídos solo para esta factura.
// Una misma factura no se puede estar aceptando dos veces a la vez (doble
// clic o dos personas): crearía dos compras en Holded.
// Líneas del reparto → líneas de la compra de Holded. Cada línea: {tipo,
// cuenta, importe}; amortización/seguro sin cuenta = contrato nuevo (se crean).
const CONCEPTO_REPARTO = { amortizacion: 'Capital leasing', intereses: 'Intereses leasing', seguro: 'Seguro leasing', otros: 'Otros' };
async function prepararReparto(reparto, c, ex, usuario, leasingFinal) {
  if (c.lineas.length !== 1) return { motivo: 'Esta cuota tiene varios tipos de IVA: no se puede desglosar desde aquí, hay que meterla a mano en Holded' };
  const base = r2(c.lineas[0].price);
  const lineas = reparto.map(l => ({ tipo: CONCEPTO_REPARTO[l.tipo] ? l.tipo : 'otros', cuenta: Number(String(l.cuenta || '').replace(/\D/g, '')) || null, importe: r2(Number(String(l.importe).replace(',', '.'))) }))
    .filter(l => l.importe);
  if (!lineas.length) return { motivo: 'El desglose está vacío' };
  if (lineas.some(l => !(l.importe > 0))) return { motivo: 'Los importes del desglose tienen que ser positivos' };
  const suma = r2(lineas.reduce((s, l) => s + l.importe, 0));
  if (Math.abs(suma - base) > 0.005) return { motivo: `El desglose suma ${suma} € y la base de la factura es ${base} €` };
  const prop = leasingDe(ex);
  const plan = await planConLeasing();
  const nombres = {};
  plan.forEach(x => { nombres[x.numero] = x.nombre; });
  // Capital, intereses y seguro van a las cuentas del vehículo elegido.
  if (lineas.some(l => SERIE_LEASING[l.tipo])) {
    const v = veh.vehiculosDe(plan).find(x => x.final === Number(leasingFinal));
    if (!v) return { motivo: 'Elige de qué vehículo o máquina es el leasing' };
    lineas.forEach(l => {
      const serie = SERIE_LEASING[l.tipo];
      if (serie) { l.cuenta = veh.numeroCuenta(serie, v.final); if (!nombres[l.cuenta]) nombres[l.cuenta] = veh.nombreCuenta(serie, v.nombre); }
    });
    if (prop && prop.contrato) {
      const { error } = await supabase.from('holded_leasing').upsert({ contrato: prop.contrato, bien: v.nombre, cuenta_amortizacion: veh.numeroCuenta('leasing', v.final), cuenta_seguro: veh.numeroCuenta('seguro', v.final), creado_por: usuario || null });
      if (error) console.error('[Holded gastos] holded_leasing:', error.message);
    }
  }
  const sinCuenta = lineas.find(l => !l.cuenta);
  if (sinCuenta) return { motivo: `Falta la cuenta de la línea «${CONCEPTO_REPARTO[sinCuenta.tipo]}»` };
  const d = await h.holded('GET', '/accounting-accounts?include_empty=true');
  const idPorNumero = {};
  ((d && (d.items || d.data || d)) || []).forEach(a => { idPorNumero[Number(a.number || a.num)] = a.id; });
  for (const l of lineas) {
    if (idPorNumero[l.cuenta]) continue;
    if (!nombres[l.cuenta]) return { motivo: `La cuenta ${l.cuenta} no existe en Holded` };
    try { idPorNumero[l.cuenta] = (await crearCuentaHolded(l.cuenta, nombres[l.cuenta])).id; }
    catch (e) { return { motivo: `La cuenta ${l.cuenta} no existe en Holded y no se ha podido crear: ${e.message}` }; }
  }
  const sufijo = prop && prop.contrato ? ` ${prop.contrato}` : '';
  const items = lineas.map(l => ({ name: CONCEPTO_REPARTO[l.tipo] + (l.tipo === 'otros' ? '' : sufijo), units: 1, price: l.importe, taxes: c.lineas[0].taxes, account: idPorNumero[l.cuenta] }));
  // Cuenta "principal" para el listado: la de mayor importe del grupo 6 (o la mayor).
  const g6 = lineas.filter(l => String(l.cuenta).startsWith('6'));
  const principal = (g6.length ? g6 : lineas).reduce((a, b) => b.importe > a.importe ? b : a);
  return { items, lineas, cuentaPrincipal: principal.cuenta };
}

const aceptando = new Set();
async function aceptar(fileId, opciones = {}, usuario) {
  const k = String(fileId);
  if (aceptando.has(k)) return { estado: 'en_curso', motivo: 'Esta factura ya se está volcando a Holded' };
  aceptando.add(k);
  try { return await aceptarUna(k, opciones, usuario); }
  finally { aceptando.delete(k); }
}
// pagoFecha / pagoTesoreria: el pago se registra en Holded al aceptar (solo
// se vuelcan facturas pagadas); la fecha la elige el contable y la tesorería
// sale de la forma de pago (efectivo/otro: la elige el contable).
async function aceptarUna(fileId, { cuenta, guardarHabitual = false, fecha, vencimiento, pagoFecha, pagoTesoreria, reparto, sinPagar: sinPagarElegido = false, leasingFinal, noEsLeasing = false } = {}, usuario) {
  const { data: fila } = await supabase.from('holded_sync_compras').select('*').eq('file_id', String(fileId)).maybeSingle();
  if (!fila) return { estado: 'error', motivo: 'Factura no encontrada' };
  if (fila.holded_purchase_id) return { estado: fila.estado, motivo: 'Ya estaba volcada en Holded' };
  if (fila.estado !== 'por_aprobar') return { estado: fila.estado, motivo: fila.error || 'La factura no está lista para aprobar' };
  const f = (await facturasSheet()).find(x => x.fileId === String(fileId));
  if (!f) return { estado: 'error', motivo: 'Esa factura ya no está en la Sheet de proveedores' };
  // Sin pagar: la marcó «Volcar sin pagar» o el contable marcó «Aún no está
  // pagada» al aceptar (aunque tenga forma de pago, p. ej. domiciliación aún no cargada).
  const sinPagar = !!sinPagarElegido || (!String(f.formaPago || '').trim() && !!fila.sin_pagar);
  if (!String(f.formaPago || '').trim() && !sinPagar) {
    await guardar({ file_id: f.fileId, proveedor: f.proveedor, nombre_archivo: f.nombreArchivo, estado: 'pendiente_pago', error: 'Sin forma de pago en Facturas Proveedores: pendiente de pago' });
    return { estado: 'pendiente_pago', motivo: 'Esta factura no tiene forma de pago en Facturas Proveedores: está pendiente de pago y no se vuelca' };
  }

  // Corrección de fecha / vencimiento del contable: se guarda en la factura
  // para que la preparación diaria no vuelva a la fecha mal leída.
  const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const correccion = { ...(fila.correccion || {}) };
  if (esFecha(fecha)) correccion.fecha = fecha;
  if (vencimiento === '' || vencimiento === null) correccion.vencimiento = null;
  else if (esFecha(vencimiento)) correccion.vencimiento = vencimiento;
  const hayCorreccion = Object.keys(correccion).length > 0;
  if (hayCorreccion) await supabase.from('holded_sync_compras').update({ correccion }).eq('file_id', f.fileId);

  // Se vuelve a comprobar todo: la ficha o la lectura pueden haber cambiado.
  const c = await comprobarFactura(f, { correccion: hayCorreccion ? correccion : null });
  if (!c.ok) {
    await guardar({ file_id: f.fileId, proveedor: f.proveedor, nombre_archivo: f.nombreArchivo, ...c.datos, estado: 'bloqueada', error: c.motivo });
    return { estado: 'bloqueada', motivo: c.motivo };
  }
  const ex = c.ex;
  if (!ex.fecha) return { estado: 'por_aprobar', motivo: 'Falta la fecha de la factura' };
  if (ex.vencimiento && ex.vencimiento < ex.fecha) return { estado: 'por_aprobar', motivo: `El vencimiento (${ex.vencimiento}) es anterior a la fecha de la factura (${ex.fecha}): corrígelo o déjalo vacío` };
  // Pago: fecha y tesorería obligatorias (se comprueba antes de crear nada).
  // Sin pagar: no se pide fecha ni tesorería; queda pendiente de pago en Holded.
  let tesoreriaPago = null, treasuryId = null;
  if (!sinPagar) {
    if (!esFecha(pagoFecha)) return { estado: 'por_aprobar', motivo: 'Indica la fecha en que se pagó' };
    tesoreriaPago = pagoTesoreria || TESORERIA_POR_FORMA[String(f.formaPago).trim()];
    if (!TESORERIAS_PAGO.some(t => t.key === tesoreriaPago)) return { estado: 'por_aprobar', motivo: 'Elige desde dónde se pagó (banco o caja)' };
    treasuryId = await h.tesoreriaDeMetodo(tesoreriaPago);
    if (!treasuryId) return { estado: 'por_aprobar', motivo: `La tesorería ${tesoreriaPago} no está enlazada con Holded` };
  }
  if (!sinPagar && pagoFecha <= h.FECHA_CORTE) return { estado: 'por_aprobar', motivo: `Ese pago es anterior a 2027 y ya está en el saldo inicial. Acéptala con «Aún no está pagada» y cruza el anticipo a mano en Holded` };
  if (leasingDe(ex) && !noEsLeasing && !(Array.isArray(reparto) && reparto.length)) return { estado: 'por_aprobar', motivo: 'Es una cuota de leasing: confirma el desglose (capital, intereses y seguro) antes de aceptarla' };
  let numCuenta, items, repartoFinal = null;
  if (Array.isArray(reparto) && reparto.length) {
    // Reparto en varias cuentas (leasing): mismo IVA en todas las líneas.
    const r = await prepararReparto(reparto, c, ex, usuario, leasingFinal);
    if (r.motivo) return { estado: 'por_aprobar', motivo: r.motivo };
    items = r.items; numCuenta = r.cuentaPrincipal; repartoFinal = r.lineas;
  } else {
    numCuenta = Number(cuenta || fila.cuenta_gasto || c.prov.cuenta_gasto);
    if (!numCuenta) return { estado: 'por_aprobar', motivo: 'Elige la cuenta de gasto' };
    const enPlan = (await planConLeasing()).find(x => x.numero === numCuenta);
    if (!enPlan) return { estado: 'por_aprobar', motivo: `La cuenta ${numCuenta} no está en el plan de cuentas (Config. Cuentas de gasto)` };
    let enHolded = (await cuentasHolded()).find(x => x.numero === numCuenta);
    if (!enHolded) {
      try { enHolded = await crearCuentaHolded(numCuenta, enPlan.nombre); }
      catch (e) { return { estado: 'por_aprobar', motivo: `La cuenta ${numCuenta} ${enPlan.nombre} no existe en Holded y no se ha podido crear: ${e.message}` }; }
    }
    items = c.lineas.map(l => ({ ...l, account: enHolded.id }));
    if (guardarHabitual) await supabase.from('holded_proveedores').update({ cuenta_gasto: numCuenta, actualizado_por: usuario, actualizado_en: new Date().toISOString() }).eq('proveedor', f.proveedor);
  }

  const contacto = await contactoProveedor(c.nif, c.prov.nombre_fiscal || ex.emisor_nombre || f.proveedor, tipoContactoDe(c.prov, numCuenta));
  if (c.prov.holded_contact_id !== contacto.id) await supabase.from('holded_proveedores').update({ holded_contact_id: contacto.id }).eq('proveedor', f.proveedor);
  const ruta = rutaDe(ex), esAbono = ruta === RUTA_COMPRA.abono;
  const notas = [esAbono ? 'ABONO DE PROVEEDOR' : null, `Desde ORUM Central (Drive: ${f.nombreArchivo})`, `Aprobada por ${usuario}`, sinPagar ? 'PENDIENTE DE PAGO' : null, f.formaPago ? `Forma de pago: ${f.formaPago}` : null, f.reparto.length ? `Reparto: ${f.reparto.join(', ')}` : null, ex.dudas ? `Dudas de la lectura: ${ex.dudas}` : null].filter(Boolean).join(' · ');
  const payload = { contact_id: contacto.id, date: ex.fecha, number: ex.numero, items, notes: notas };
  if (ex.vencimiento) payload.due_date = ex.vencimiento;
  const base = { file_id: f.fileId, proveedor: f.proveedor, nombre_archivo: f.nombreArchivo, ...c.datos, cuenta_gasto: numCuenta, reparto: repartoFinal, aprobado_por: usuario, aprobado_en: new Date().toISOString() };

  let creada;
  try {
    creada = await h.holded('POST', ruta, payload);
  } catch (e) {
    await guardar({ ...base, estado: 'por_aprobar', error: `Holded rechazó ${esAbono ? 'el abono' : 'la compra'}: ${e.message}`, payload, respuesta: e.respuesta || null });
    return { estado: 'error', motivo: e.message };
  }
  const id = creada && (creada.id || (creada.data && creada.data.id));
  if (!id) {
    await guardar({ ...base, estado: 'por_aprobar', error: 'Holded no devolvió id de compra', payload, respuesta: creada });
    return { estado: 'error', motivo: 'Holded no devolvió id de compra' };
  }
  const avisos = [];
  let estado = 'aprobada';
  try { await h.holded('POST', `${ruta}/${id}/approve`); }
  catch (e) { estado = 'borrador'; avisos.push(`Creada en borrador, no se pudo aprobar: ${e.message}`); }
  try {
    const pdf = c.pdf || await appsScript.archivo(f.fileId);
    await adjuntarPdf(ruta, id, pdf.base64, f.nombreArchivo, pdf.mime);
  } catch (e) { avisos.push(`No se pudo adjuntar el PDF: ${e.message}`); }
  // Pago (la compra entra ya pagada). Se paga el total que ha calculado
  // Holded: si por redondeo del IVA difiere en céntimos del de la factura, se
  // avisa (si se pagara el de la factura quedaría ese céntimo pendiente).
  let pagoOk = false;
  if (sinPagar) { /* queda pendiente de pago en Holded: se paga con registrarPago */ }
  else if (estado === 'aprobada') {
    try {
      const doc = await h.holded('GET', `${ruta}/${id}`);
      const d = (doc && (doc.data || doc)) || {};
      const totalHolded = r2(Math.abs(h.numHolded(d.total)));
      const importe = isFinite(totalHolded) && totalHolded > 0 ? totalHolded : r2(ex.total);
      if (Math.abs(importe - r2(ex.total)) >= 0.01) avisos.push(`Holded calculó ${importe} € y la factura es de ${r2(ex.total)} € (redondeo del IVA): se ha pagado ${importe} €`);
      // En un abono es el cobro de la devolución, también en positivo sobre el propio abono.
      await h.holded('POST', `${ruta}/${id}/payments`, { amount: importe, treasury_id: treasuryId, date: pagoFecha, description: `${esAbono ? 'Devolución' : 'Pago'} ${f.formaPago} · ${f.proveedor} ${ex.numero || ''}`.trim() });
      pagoOk = true;
    } catch (e) { avisos.push(`${esAbono ? 'Abono aprobado' : 'Compra aprobada'}, pero no se pudo registrar el ${esAbono ? 'cobro de la devolución' : 'pago'}: ${e.message}`); }
  } else avisos.push('El pago no se ha registrado porque la compra quedó en borrador');
  // Factura antigua con «Tarjeta» a secas: queda escrito con cuál de las dos se pagó.
  const tarjeta = String(f.formaPago || '').trim() === TARJETA_ANTIGUA && Object.keys(TESORERIA_POR_FORMA).find(k => k.startsWith('Tarjeta') && TESORERIA_POR_FORMA[k] === tesoreriaPago);
  if (tarjeta) {
    try { for (const fila of f.filas) await appsScript.datos.actualizarCampo(fila, 'formaPago', tarjeta, `${usuario} (al aceptar en Holded)`); f.formaPago = tarjeta; }
    catch (e) { avisos.push(`No se pudo guardar «${tarjeta}» en Facturas Proveedores: ${e.message}`); }
  }
  // Facturas Proveedores: casilla «Contabilizada» marcada al quedar aprobada en
  // Holded (19 nov 2026), en todas las filas (periodos) de la factura; queda en
  // su historial con el nombre de quien aceptó.
  if (estado === 'aprobada') {
    try {
      for (const fila of f.filas) {
        const d = await appsScript.datos.actualizarCampo(fila, 'contabilizada', true, `${usuario} (al aceptar en Holded)`);
        if (d && d.error) throw new Error(d.error);
      }
    } catch (e) { avisos.push(`No se pudo marcar «Contabilizada» en Facturas Proveedores: ${e.message}`); }
  }
  const aviso = avisos.join(' · ') || null;
  await guardar({ ...base, estado, holded_purchase_id: id, payload, respuesta: creada, error: aviso, forma_pago: String(f.formaPago || '').trim() || null, pago_fecha: pagoOk ? pagoFecha : null, pago_tesoreria: pagoOk ? tesoreriaPago : null, sin_pagar: sinPagar });
  return { estado, holded_purchase_id: id, aviso, pagada: pagoOk, sin_pagar: sinPagar, abono: esAbono };
}

// «Volcar sin pagar» desde Pendiente de asignar pago (20 nov 2026): la factura
// pasa a Por aprobar marcada sin pagar.
async function volcarSinPagar(fileId) {
  const f = (await facturasSheet()).find(x => x.fileId === String(fileId));
  if (!f) return { estado: 'error', motivo: 'Esa factura ya no está en la Sheet de proveedores' };
  return procesarFactura(f, { sinPagar: true });
}

// Pago de una factura que entró en Holded sin pagar (20 nov 2026): se registra
// sobre la misma compra lo que quede pendiente en Holded, se escribe la forma
// de pago en Facturas Proveedores y sale de «En Holded, pendientes de pago».
const pagandoCompra = new Set();
async function registrarPago(fileId, { formaPago, pagoFecha, pagoTesoreria } = {}, usuario) {
  const k = String(fileId);
  if (pagandoCompra.has(k)) return { ok: false, motivo: 'El pago de esta factura ya se está registrando' };
  pagandoCompra.add(k);
  try {
    if (!FORMAS_PAGO_FACTURA.includes(formaPago)) return { ok: false, motivo: 'Elige la forma de pago' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pagoFecha || ''))) return { ok: false, motivo: 'Indica la fecha en que se pagó' };
    if (pagoFecha <= h.FECHA_CORTE) return { ok: false, motivo: 'Ese pago es anterior a 2027: ya está en el saldo inicial' };
    const tes = pagoTesoreria || TESORERIA_POR_FORMA[formaPago];
    if (!TESORERIAS_PAGO.some(t => t.key === tes)) return { ok: false, motivo: 'Elige desde dónde se pagó (banco o caja)' };
    const { data: fila } = await supabase.from('holded_sync_compras').select('*').eq('file_id', k).maybeSingle();
    if (!fila || !fila.holded_purchase_id) return { ok: false, motivo: 'Esta factura no está en Holded' };
    if (fila.pago_fecha) return { ok: false, motivo: 'Esta factura ya tiene el pago registrado' };
    const treasuryId = await h.tesoreriaDeMetodo(tes);
    if (!treasuryId) return { ok: false, motivo: `La tesorería ${tes} no está enlazada con Holded` };
    const ruta = rutaDe(fila.extraccion || {}), esAbono = ruta === RUTA_COMPRA.abono;
    const doc = await h.holded('GET', `${ruta}/${fila.holded_purchase_id}`);
    const d = (doc && (doc.data || doc)) || {};
    const total = r2(Math.abs(h.numHolded(d.total)));
    const pend = d.paymentsPending != null ? r2(Math.abs(h.numHolded(d.paymentsPending))) : NaN;
    const importe = isFinite(pend) ? pend : (isFinite(total) && total > 0 ? total : r2(fila.total));
    if (!(importe > 0)) return { ok: false, motivo: 'En Holded esta factura ya no tiene nada pendiente de pago' };
    await h.holded('POST', `${ruta}/${fila.holded_purchase_id}/payments`, { amount: importe, treasury_id: treasuryId, date: pagoFecha, description: `${esAbono ? 'Devolución' : 'Pago'} ${formaPago} · ${fila.proveedor} ${fila.numero || ''}`.trim() });
    await guardar({ file_id: k, forma_pago: formaPago, pago_fecha: pagoFecha, pago_tesoreria: tes, sin_pagar: false });
    const avisos = [];
    try {
      const f = (await facturasSheet()).find(x => x.fileId === k);
      for (const filaSheet of (f ? f.filas : [])) {
        const r = await appsScript.datos.actualizarCampo(filaSheet, 'formaPago', formaPago, `${usuario} (pago registrado en Holded)`);
        if (r && r.error) throw new Error(r.error);
      }
      if (!f) avisos.push('No se ha encontrado la factura en Facturas Proveedores para poner la forma de pago');
    } catch (e) { avisos.push(`Pago registrado en Holded, pero no se pudo poner la forma de pago en Facturas Proveedores: ${e.message}`); }
    return { ok: true, importe, aviso: avisos.join(' · ') || null };
  } finally { pagandoCompra.delete(k); }
}

// Prepara todas las facturas de gastos posteriores al corte que falten (las
// deja por aprobar o bloqueadas). No envía nada a Holded.
let volcando = false;
// ---- Facturas anteriores al corte que se pagan después ----
// No pasan a Holded: están en el saldo inicial del proveedor. Al pagarlas se
// apunta un asiento contra ese saldo (lib/holdedSaldo.js). Salen las que no tienen
// forma de pago y las que vencen después del corte (domiciliaciones de enero).
// Lo ya resuelto queda en holded_sync_compras con estado 'saldo_…'.
const SALDO = { enviando: 'saldo_enviando', enviado: 'saldo_pagada', error: 'saldo_error', antes: 'saldo_antes' };
async function pagosDelSaldo() {
  if (h.hoyMadrid() <= h.FECHA_CORTE) return [];
  const desde = h.FECHA_CORTE.slice(0, 4) + '-01-01';
  const facturas = (await facturasSheet()).filter(f => f.fecha && f.fecha >= desde && f.fecha <= h.FECHA_CORTE && f.neto);
  const leidas = {}, hechas = {}, ids = facturas.map(f => f.fileId);
  for (let i = 0; i < ids.length; i += 200) {
    const tanda = ids.slice(i, i + 200);
    const [a, b] = await Promise.all([
      supabase.from('facturas_proveedores').select('file_id,nif,vencimiento').in('file_id', tanda),
      supabase.from('holded_sync_compras').select('file_id,estado,error').in('file_id', tanda)
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    (a.data || []).forEach(x => { leidas[x.file_id] = x; });
    (b.data || []).forEach(x => { hechas[x.file_id] = x; });
  }
  return facturas.map(f => ({ f, l: leidas[f.fileId] || {}, s: hechas[f.fileId] || {} }))
    .filter(({ f, l, s }) => ![SALDO.enviado, SALDO.antes].includes(s.estado) && (!f.formaPago || String(l.vencimiento || '') > h.FECHA_CORTE))
    .map(({ f, l, s }) => ({
      file_id: f.fileId, proveedor: f.proveedor, numero: f.numero, fecha: f.fecha, total: Math.abs(f.neto), es_abono: f.neto < 0, nif: normalizarNif(l.nif),
      vencimiento: l.vencimiento || null, forma_pago: f.formaPago, pdf_url: `/api/facturas-proveedores/${encodeURIComponent(f.fileId)}/archivo`,
      sin_confirmar: s.estado === SALDO.enviando,
      aviso: s.estado === SALDO.enviando ? 'Holded no contestó: comprueba en el libro diario si el asiento está' : s.estado === SALDO.error ? s.error : null
    }))
    .sort((a, b) => String(a.vencimiento || '9999').localeCompare(String(b.vencimiento || '9999')));
}

async function pagarDelSaldo(fileId, { formaPago, pagoFecha, pagoTesoreria, yaPagada = false } = {}, usuario) {
  const k = String(fileId);
  if (pagandoCompra.has(k)) return { ok: false, motivo: 'El pago de esta factura ya se está registrando' };
  pagandoCompra.add(k);
  try {
    const x = (await pagosDelSaldo()).find(y => y.file_id === k);
    if (!x) return { ok: false, motivo: 'Esta factura no está pendiente en el saldo inicial' };
    const fila = { file_id: k, proveedor: x.proveedor, numero: x.numero || null, fecha: x.fecha, total: x.total, aprobado_por: usuario, aprobado_en: new Date().toISOString() };
    const apuntar = async ({ id, estado, ...campos }) => {
      const { error } = await supabase.from('holded_sync_compras').upsert({ ...fila, ...campos, estado: SALDO[estado], actualizado_en: new Date().toISOString() });
      if (error) throw new Error(`No se pudo guardar el registro del pago: ${error.message}`);
    };
    // Ya estaba pagada en 2026, o el asiento sí llegó a entrar: solo se quita de la lista.
    if (yaPagada) { await apuntar({ estado: 'antes', error: null }); return { ok: true, quitada: true }; }
    if (x.sin_confirmar) return { ok: false, motivo: x.aviso };
    if (!FORMAS_PAGO_FACTURA.includes(formaPago)) return { ok: false, motivo: 'Elige la forma de pago' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pagoFecha || ''))) return { ok: false, motivo: 'Indica la fecha en que se pagó' };
    if (pagoFecha <= h.FECHA_CORTE) return { ok: false, motivo: 'Si se pagó antes de 2027 no hay que apuntarla: pulsa «Ya estaba pagada»' };
    if (pagoFecha > h.hoyMadrid()) return { ok: false, motivo: 'La fecha del pago todavía no ha llegado' };
    const tes = pagoTesoreria || TESORERIA_POR_FORMA[formaPago];
    if (!TESORERIAS_PAGO.some(t => t.key === tes)) return { ok: false, motivo: 'Elige desde dónde se pagó (banco o caja)' };
    const { data: prov } = await supabase.from('holded_proveedores').select('nif').eq('proveedor', x.proveedor).maybeSingle();
    const a = await h.saldo.prepararAsiento({
      lado: 'proveedor', nif: normalizarNif((prov && prov.nif) || x.nif), importe: x.es_abono ? -x.total : x.total, metodo: tes, fecha: pagoFecha,
      texto: `${x.es_abono ? 'Devolución' : 'Pago'} ${formaPago} · ${x.proveedor} ${x.numero || ''} (saldo inicial)`.replace(/\s+/g, ' ')
    }, await h.saldo.leerSaldos());
    if (a.motivo) return { ok: false, motivo: a.motivo };
    Object.assign(fila, { forma_pago: formaPago, pago_fecha: pagoFecha, pago_tesoreria: tes });
    const r = await h.saldo.enviar(a, apuntar);
    if (!r.ok) return r;
    let aviso = null;
    try {
      const f = (await facturasSheet()).find(y => y.fileId === k);
      for (const filaSheet of (f ? f.filas : [])) {
        const d = await appsScript.datos.actualizarCampo(filaSheet, 'formaPago', formaPago, `${usuario} (pago del saldo inicial en Holded)`);
        if (d && d.error) throw new Error(d.error);
      }
    } catch (e) { aviso = `Asiento hecho en Holded, pero no se pudo poner la forma de pago en Facturas Proveedores: ${e.message}`; }
    return { ok: true, importe: x.total, aviso };
  } finally { pagandoCompra.delete(k); }
}

async function volcarGastos({ origen = 'auto-gastos', usuario = null } = {}) {
  if (volcando) return { ok: false, motivo: 'Ya hay una preparación de gastos en marcha' };
  volcando = true;
  const hasta = h.ayerMadrid();
  const { data: ej } = await supabase.from('holded_sync_ejecuciones').insert({ origen, usuario, hasta_fecha: hasta }).select('id').single();
  const resumen = { compras_por_aprobar: 0, compras_bloqueadas: 0, compras_pendientes_pago: 0, compras_error: 0, errores: [] };
  try {
    const facturas = await facturasDesdeCorte();
    const { data: hechas } = await supabase.from('holded_sync_compras').select('file_id,holded_purchase_id');
    const yaEnviadas = new Set((hechas || []).filter(x => x.holded_purchase_id).map(x => x.file_id));
    for (const f of facturas.filter(x => !yaEnviadas.has(x.fileId))) {
      try {
        const r = await procesarFactura(f);
        if (r.estado === 'por_aprobar') resumen.compras_por_aprobar++;
        else if (r.estado === 'bloqueada') resumen.compras_bloqueadas++;
        else if (r.estado === 'pendiente_pago') resumen.compras_pendientes_pago++;
      } catch (e) {
        resumen.compras_error++; resumen.errores.push(`${f.nombreArchivo}: ${e.message}`);
        await guardar({ file_id: f.fileId, proveedor: f.proveedor, nombre_archivo: f.nombreArchivo, estado: 'error', error: e.message });
      }
    }
    const ok = resumen.compras_error === 0;
    if (ej) await supabase.from('holded_sync_ejecuciones').update({ fin: new Date().toISOString(), ok, resumen }).eq('id', ej.id);
    console.log(`[Holded gastos] Preparación ${origen}:`, JSON.stringify({ ...resumen, errores: resumen.errores.length }));
    return { ok, resumen };
  } catch (e) {
    console.error('[Holded gastos] Error preparando gastos:', e);
    if (ej) await supabase.from('holded_sync_ejecuciones').update({ fin: new Date().toISOString(), ok: false, resumen, error: e.message }).eq('id', ej.id);
    return { ok: false, resumen, motivo: e.message };
  } finally {
    volcando = false;
  }
}

// "Asignar pago" desde /holded.html: pone la forma de pago en todas las filas
// de la factura en Facturas Proveedores (misma acción del Apps Script que usa
// el listado, actualizarCampo) y la prepara al momento: pasa a "por aprobar".
// Tesorería de Holded desde la que se registra el pago de la compra al
// aceptarla (decidido por el usuario 9 oct 2026): transferencia, domiciliación
// → Banco; efectivo → caja de Marbella o de Monda, la elige el contable;
// "Otro" → la elige el contable. La clave es la de h.TESORERIAS.
// 24 dic 2026 (Sergio): dos tarjetas de empresa, 55500101 (Sergio) y 55500102
// (Alberto); a fin de mes, cuando el banco las carga, se pasan a mano al banco.
const TESORERIAS_PAGO = [
  { key: 'transferencia', nombre: 'Banco (57200001)' },
  { key: 'tarjeta-sergio', nombre: 'Tarjeta Sergio (55500101)' },
  { key: 'tarjeta-alberto', nombre: 'Tarjeta Alberto (55500102)' },
  { key: 'banca-march', nombre: 'PayPal · Banca March (57200003)' },
  { key: 'efectivo-marbella', nombre: 'Efectivo Marbella (57000100)' },
  { key: 'efectivo-monda', nombre: 'Efectivo Monda (57000200)' },
];
const TESORERIA_POR_FORMA = { 'Transferencia': 'transferencia', 'Domiciliación': 'transferencia', 'Tarjeta Sergio': 'tarjeta-sergio', 'Tarjeta Alberto': 'tarjeta-alberto', 'PayPal': 'banca-march' };
async function asignarFormaPago(fileId, formaPago, usuario) {
  if (!FORMAS_PAGO_FACTURA.includes(formaPago)) throw new Error('Forma de pago no válida');
  const f = (await facturasSheet()).find(x => x.fileId === String(fileId));
  if (!f) return { estado: 'error', motivo: 'Esa factura ya no está en la Sheet de proveedores' };
  if (!f.filas.length) return { estado: 'error', motivo: 'No se ha encontrado la fila de la factura en la Sheet' };
  for (const fila of f.filas) {
    const d = await appsScript.datos.actualizarCampo(fila, 'formaPago', formaPago, usuario);
    if (d.error) throw new Error(`Guardar forma de pago: ${d.error}`);
  }
  return procesarFactura({ ...f, formaPago });
}

// Corregir una factura bloqueada (20 nov 2026, Holded glass): datos de la
// lectura (fecha, nº, NIF, cuadro de IVA, total) y ficha del proveedor (IVA 0 %,
// retención, NIF), y se vuelve a comprobar. La corrección se guarda en
// holded_sync_compras.correccion y se aplica también al aceptarla.
async function corregir(fileId, b = {}, usuario) {
  const { data: fila } = await supabase.from('holded_sync_compras').select('*').eq('file_id', String(fileId)).maybeSingle();
  if (!fila) return { estado: 'error', motivo: 'Factura no encontrada' };
  if (fila.holded_purchase_id) return { estado: fila.estado, motivo: 'Ya está en Holded' };
  const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const numero = v => { const n = Number(String(v).replace(',', '.')); return isFinite(n) ? r2(n) : null; };
  const c = { ...(fila.correccion || {}) };
  if (esFecha(b.fecha)) c.fecha = b.fecha;
  if (b.vencimiento === '' || b.vencimiento === null) c.vencimiento = null; else if (esFecha(b.vencimiento)) c.vencimiento = b.vencimiento;
  if (b.nif) c.nif = normalizarNif(b.nif);
  if (b.numero) c.numero = String(b.numero).trim();
  if (b.total !== undefined && b.total !== '' && numero(b.total) != null) c.total = numero(b.total);
  if (b.retencion_importe !== undefined && b.retencion_importe !== '' && numero(b.retencion_importe) != null) c.retencion_importe = numero(b.retencion_importe);
  if (Array.isArray(b.lineas_iva)) {
    const ls = b.lineas_iva.map(l => ({ tipo: numero(l.tipo), base: numero(l.base), cuota: numero(l.cuota) })).filter(l => l.tipo != null && l.base != null);
    if (ls.length) c.lineas_iva = ls.map(l => ({ ...l, cuota: l.cuota != null ? l.cuota : r2(l.base * l.tipo / 100) }));
  }
  if (b.moneda) c.moneda = String(b.moneda).toUpperCase();
  await supabase.from('holded_sync_compras').update({ correccion: c }).eq('file_id', String(fileId));
  // Ficha del proveedor
  const cambios = {};
  if (b.ivaCero !== undefined) cambios.iva_cero = b.ivaCero || null;
  if (b.retencion !== undefined) cambios.retencion = b.retencion || null;
  if (b.nifFicha) cambios.nif = normalizarNif(b.nifFicha);
  if (Object.keys(cambios).length) {
    const { error } = await supabase.from('holded_proveedores').update({ ...cambios, actualizado_por: usuario, actualizado_en: new Date().toISOString() }).eq('proveedor', fila.proveedor);
    if (error) return { estado: 'error', motivo: 'No se pudo guardar la ficha del proveedor: ' + error.message };
  }
  return reintentar(fileId);
}

async function reintentar(fileId, { releer = false } = {}) {
  const f = (await facturasSheet()).find(x => x.fileId === String(fileId));
  if (!f) return { estado: 'error', motivo: 'Esa factura ya no está en la Sheet de proveedores' };
  return procesarFactura(f, { releer });
}

// Datos de /holded.html: por aprobar, bloqueadas y últimas volcadas.
async function estadoGastos() {
  const [{ data: filas }, { data: provs }, plan] = await Promise.all([
    supabase.from('holded_sync_compras').select('file_id,proveedor,nombre_archivo,nif,numero,fecha,total,estado,holded_purchase_id,error,cuenta_gasto,aprobado_por,aprobado_en,extraccion,correccion,actualizado_en,forma_pago,pago_fecha,pago_tesoreria,sin_pagar').order('fecha', { ascending: true }),
    supabase.from('holded_proveedores').select('*'), // * : tipo_contacto puede no existir aún (sql/holded_proveedores_tipo.sql)
    planConLeasing({ soloActivas: true })
  ]);
  const habitual = {}, fichas = {};
  (provs || []).forEach(p => { habitual[p.proveedor] = p.cuenta_gasto; fichas[p.proveedor] = { nif: p.nif || '', iva_cero: p.iva_cero || '', retencion: p.retencion || '', cuenta_gasto: p.cuenta_gasto || null, tipo_contacto: p.tipo_contacto || '', tipo_disponible: 'tipo_contacto' in p }; });
  // Lo anterior al corte que no llegó a Holded no se enseña aquí: va en el saldo inicial.
  const todas = (filas || []).filter(x => x.holded_purchase_id || !x.fecha || x.fecha > h.FECHA_CORTE);
  const pagarSaldo = await pagosDelSaldo();
  const resumenLectura = x => {
    const ex = x.extraccion || {};
    const lineas = ex.lineas_iva || [];
    return { es_abono: !!ex.es_rectificativa, concepto: ex.concepto || null, dudas: ex.dudas || null, vencimiento: ex.vencimiento || null, base: r2(lineas.reduce((s, l) => s + Number(l.base || 0), 0)), iva: r2(lineas.reduce((s, l) => s + Number(l.cuota || 0), 0)), retencion: r2(ex.retencion_importe), tipos: lineas.map(l => Number(l.tipo)) };
  };
  const sinExtraccion = ({ extraccion, correccion, ...x }) => x;
  // Vencimiento: el corregido por el contable o el leído del PDF.
  const vencimientoDe = x => (x.correccion && 'vencimiento' in x.correccion) ? x.correccion.vencimiento : ((x.extraccion || {}).vencimiento || null);
  const porAprobar = todas.filter(x => !x.holded_purchase_id && x.estado === 'por_aprobar');
  const hist = await historicoSage(porAprobar.map(x => x.nif));
  // Leasing: reparto propuesto con las cuentas del contrato (null = se creará al aceptar).
  const { data: contratos } = await supabase.from('holded_leasing').select('*');
  const vehiculos = veh.vehiculosDe(plan);
  // Matrícula y tipo de gasto de cada factura (Facturas Proveedores): si es de un
  // vehículo, se propone la cuenta de ese vehículo.
  const deVehiculo = {};
  const ids = porAprobar.map(x => x.file_id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data: ls } = await supabase.from('facturas_proveedores_lineas').select('file_id,matricula,gasto_vehiculo').in('file_id', ids.slice(i, i + 200));
    (ls || []).forEach(l => { if (l.gasto_vehiculo && !(deVehiculo[l.file_id] && deVehiculo[l.file_id].matricula)) deVehiculo[l.file_id] = { matricula: l.matricula || '', gastoVehiculo: l.gasto_vehiculo }; });
  }
  const propuesta = x => {
    const v = deVehiculo[x.file_id] && vehiculos.length ? veh.cuentaDeGasto(vehiculos, deVehiculo[x.file_id]) : null;
    const hab = veh.serieDe(habitual[x.proveedor]);
    // «Otros vehículos» o el depósito como habitual también valen si no se sabe la matrícula.
    const serie = v ? v.serie : null;
    return { cuenta: x.cuenta_gasto || (v && v.cuenta) || (serie && !hab ? null : habitual[x.proveedor]) || null, serie_vehiculo: serie && !v.cuenta && !x.cuenta_gasto && !hab ? serie : null, matricula: (deVehiculo[x.file_id] || {}).matricula || null };
  };
  // Luz: una cuenta por nave. El proveedor solo tiene una habitual, así que se pregunta la nave.
  const pideNave = x => !x.cuenta_gasto && (CUENTAS_LUZ.includes(Number(habitual[x.proveedor]))
    || (!habitual[x.proveedor] && ((hist[normalizarNif(x.nif)] || {}).cuentas || []).some(c => CUENTAS_LUZ.includes(Number(c.cuenta)))));
  const porContrato = {};
  (contratos || []).forEach(c => { porContrato[c.contrato] = c; });
  const reparto = x => {
    const r = leasingDe(x.extraccion);
    if (!r) return null;
    const c = porContrato[r.contrato], s = c ? veh.serieDe(c.cuenta_amortizacion) : null;
    r.final = s && s.serie === 'leasing' ? s.final : null;
    r.lineas.forEach(l => {
      l.cuenta = SERIE_LEASING[l.tipo] ? (r.final ? veh.numeroCuenta(SERIE_LEASING[l.tipo], r.final) : null) : (x.cuenta_gasto || habitual[x.proveedor] || null);
    });
    return r;
  };
  return {
    por_aprobar: porAprobar.map(x => ({ ...sinExtraccion(x), ...resumenLectura(x), reparto: reparto(x), ficha: fichas[x.proveedor] || null, cuenta_propuesta: propuesta(x).cuenta, serie_vehiculo: propuesta(x).serie_vehiculo, matricula: propuesta(x).matricula, pide_nave: pideNave(x), cuenta_habitual: habitual[x.proveedor] || null, sage: (hist[normalizarNif(x.nif)] || {}).cuentas || [], pdf_url: `/api/facturas-proveedores/${encodeURIComponent(x.file_id)}/archivo` })), // archivo en Supabase (oct 2026), antes Drive
    pendientes: todas.filter(x => !x.holded_purchase_id && !['por_aprobar', 'pendiente_pago'].includes(x.estado)).map(x => {
      const ex = { ...(x.extraccion || {}), ...(x.correccion || {}) };
      return { ...sinExtraccion(x), vencimiento: vencimientoDe(x), lectura: x.extraccion ? { numero: ex.numero || '', fecha: ex.fecha || '', vencimiento: ex.vencimiento || '', nif: ex.nif || '', total: ex.total, moneda: ex.moneda || 'EUR', retencion_importe: ex.retencion_importe || 0, retencion_porcentaje: ex.retencion_porcentaje || 0, lineas_iva: ex.lineas_iva || [], emisor: ex.emisor_nombre || '' } : null, ficha: fichas[x.proveedor] || null, pdf_url: `/api/facturas-proveedores/${encodeURIComponent(x.file_id)}/archivo` };
    }).reverse(),
    opciones_iva_cero: OPCIONES_IVA_CERO, opciones_retencion: OPCIONES_RETENCION, fecha_corte: h.FECHA_CORTE,
    pendientes_pago: todas.filter(x => !x.holded_purchase_id && x.estado === 'pendiente_pago').map(x => ({ ...sinExtraccion(x), ficha: fichas[x.proveedor] || null })),
    // Volcadas sin pagar (20 nov 2026): pendientes de registrar el pago, por vencimiento.
    pagar_en_holded: todas.filter(x => x.holded_purchase_id && x.sin_pagar && !x.pago_fecha)
      .map(x => ({ ...sinExtraccion(x), vencimiento: vencimientoDe(x), es_abono: !!(x.extraccion || {}).es_rectificativa, pdf_url: `/api/facturas-proveedores/${encodeURIComponent(x.file_id)}/archivo` }))
      .sort((a, b) => String(a.vencimiento || '9999').localeCompare(String(b.vencimiento || '9999'))),
    pagar_del_saldo: pagarSaldo,
    enviadas: todas.filter(x => x.holded_purchase_id).sort((a, b) => String(b.aprobado_en || b.actualizado_en).localeCompare(String(a.aprobado_en || a.actualizado_en))).slice(0, 15).map(sinExtraccion),
    total_enviadas: todas.filter(x => x.holded_purchase_id).length,
    cuentas: plan,
    formas_pago: FORMAS_PAGO_FACTURA,
    tesorerias_pago: TESORERIAS_PAGO,
    tesoreria_por_forma: TESORERIA_POR_FORMA,
    vehiculos,
    volcando
  };
}

// ---- Config. Cuentas de gasto (Financiero) ----
async function configCuentas() {
  const [plan, { data: provs }, holdedRes] = await Promise.all([
    planCuentas(),
    supabase.from('holded_proveedores').select('*').order('proveedor'),
    cuentasHolded().then(l => ({ lista: l }), e => ({ error: e.message }))
  ]);
  const enHolded = new Set((holdedRes.lista || []).map(c => c.numero));
  const hist = await historicoSage((provs || []).map(p => p.nif));
  return {
    cuentas: plan.map(c => ({ ...c, en_holded: holdedRes.lista ? enHolded.has(c.numero) : null })),
    error_holded: holdedRes.error || null,
    proveedores: (provs || []).map(p => ({ ...p, sage: (hist[normalizarNif(p.nif)] || {}).cuentas || [] })),
    opciones_iva_cero: OPCIONES_IVA_CERO, opciones_retencion: OPCIONES_RETENCION
  };
}

// Siguiente número libre de un subgrupo (20 nov 2026): «629» → la mayor 629xxxxx
// del plan de ORUM (activas o no) o de Holded, más uno. Si no hay ninguna, la
// primera del subgrupo (62900000 → se usa 62900001 si la 0 es la cabecera).
async function siguienteCuentaGasto(prefijo) {
  const p = String(prefijo || '').replace(/\D/g, '');
  if (!/^6\d{2,6}$/.test(p)) throw new Error('Escribe el principio de la cuenta: de 3 a 7 cifras empezando por 6 (p. ej. 629)');
  const usados = new Set((await planCuentas()).map(c => Number(c.numero)));
  let holded = true;
  try { (await cuentasHolded()).forEach(a => usados.add(Number(a.numero))); } catch (e) { holded = false; }
  const delGrupo = [...usados].filter(n => String(n).length === 8 && String(n).startsWith(p));
  let n = delGrupo.length ? Math.max(...delGrupo) + 1 : Number(p.padEnd(8, '0')) + 1;
  while (usados.has(n)) n++;
  if (!String(n).startsWith(p)) throw new Error(`El subgrupo ${p} está lleno`);
  const ultima = delGrupo.length ? Math.max(...delGrupo) : null;
  return { numero: n, ultima, comprobado_holded: holded };
}

// Alta / cambio de cuentas del plan. lineas: [{numero, nombre, activa?}].
async function guardarCuentas(lineas, usuario) {
  const filas = [];
  for (const l of lineas || []) {
    const numero = Number(String(l.numero || '').replace(/\D/g, ''));
    const nombre = String(l.nombre || '').trim();
    if (!numero || !nombre) continue;
    if (!/^6\d{7}$/.test(String(numero))) throw new Error(`La cuenta ${l.numero} no es del grupo 6 con 8 dígitos`);
    filas.push({ numero, nombre, activa: l.activa !== false, actualizado_por: usuario, actualizado_en: new Date().toISOString() });
  }
  if (!filas.length) throw new Error('No hay ninguna cuenta válida (número de 8 dígitos y nombre)');
  const { error } = await supabase.from('cuentas_gasto').upsert(filas);
  if (error) throw error;
  // Las activas que no estén en Holded se crean allí con el mismo número.
  const creadas_holded = [], errores_holded = [];
  try {
    const enHolded = new Set((await cuentasHolded()).map(a => a.numero));
    for (const f of filas.filter(x => x.activa && !enHolded.has(x.numero))) {
      try { await crearCuentaHolded(f.numero, f.nombre); creadas_holded.push(f.numero); }
      catch (e) { errores_holded.push(`${f.numero}: ${e.message}`); }
    }
  } catch (e) { errores_holded.push(`No se pudo consultar Holded: ${e.message}`); }
  return { ok: true, guardadas: filas.length, creadas_holded, errores_holded };
}

async function guardarProveedor({ proveedor, nif, cuenta_gasto, iva_cero, retencion }, usuario) {
  if (!proveedor) throw new Error('Falta el proveedor');
  const fila = { proveedor, nif: nif ? normalizarNif(nif) : null, cuenta_gasto: cuenta_gasto ? Number(cuenta_gasto) : null, iva_cero: iva_cero || null, retencion: retencion || null, actualizado_por: usuario, actualizado_en: new Date().toISOString() };
  const { error } = await supabase.from('holded_proveedores').upsert(fila);
  if (error) throw error;
  return { ok: true };
}

// ---- Ficha del proveedor desde cualquier factura (23 nov 2026, usuario:
// «que pueda configurar siempre el proveedor desde esa pantalla») ----
// Solo cambia lo que llega (no borra el resto) y vuelve a comprobar la factura:
// el IVA al 0 % o la retención pueden bloquearla o desbloquearla.
async function guardarFicha(fileId, b = {}, usuario) {
  const { data: fila } = await supabase.from('holded_sync_compras').select('file_id,proveedor,holded_purchase_id,estado').eq('file_id', String(fileId)).maybeSingle();
  if (!fila) return { estado: 'error', motivo: 'Factura no encontrada' };
  const cambios = {};
  if (b.nif !== undefined) cambios.nif = b.nif ? normalizarNif(b.nif) : null;
  if (b.cuenta_gasto !== undefined) cambios.cuenta_gasto = Number(String(b.cuenta_gasto || '').replace(/\D/g, '')) || null;
  if (b.iva_cero !== undefined) {
    if (b.iva_cero && !OPCIONES_IVA_CERO.some(o => o.key === b.iva_cero)) return { estado: 'error', motivo: 'Tipo de IVA al 0 % no válido' };
    cambios.iva_cero = b.iva_cero || null;
  }
  if (b.retencion !== undefined) {
    if (b.retencion && !OPCIONES_RETENCION.some(o => o.key === b.retencion)) return { estado: 'error', motivo: 'Retención no válida' };
    cambios.retencion = b.retencion || null;
  }
  if (b.tipo_contacto !== undefined) {
    if (b.tipo_contacto && !['proveedor', 'acreedor'].includes(b.tipo_contacto)) return { estado: 'error', motivo: 'Tipo de contacto no válido' };
    cambios.tipo_contacto = b.tipo_contacto || null;
  }
  if (!Object.keys(cambios).length) return { estado: fila.estado, motivo: 'Nada que guardar' };
  const { data: existe } = await supabase.from('holded_proveedores').select('proveedor').eq('proveedor', fila.proveedor).maybeSingle();
  const q = existe
    ? supabase.from('holded_proveedores').update({ ...cambios, actualizado_por: usuario, actualizado_en: new Date().toISOString() }).eq('proveedor', fila.proveedor)
    : supabase.from('holded_proveedores').insert({ proveedor: fila.proveedor, ...cambios, actualizado_por: usuario });
  const { error } = await q;
  if (error) return { estado: 'error', motivo: /tipo_contacto/.test(error.message) ? 'Falta aplicar sql/holded_proveedores_tipo.sql en Supabase para guardar proveedor/acreedor' : 'No se pudo guardar la ficha: ' + error.message };
  if (fila.holded_purchase_id) return { estado: fila.estado, ok: true };
  return { ok: true, ...(await reintentar(fileId)) };
}

// ---- Asiento que generará la factura en Holded (vista previa) ----
// Reproduce lo que hace Holded al aprobar una compra (comprobado en la empresa
// de prueba 20 nov 2026): 6xx D base · 47200000 D IVA / 4xx H total; y al
// pagar 4xx D / tesorería H. Abono de proveedor: todo al revés.
// opciones (lo que el contable tiene en pantalla sin guardar): cuenta,
// reparto [{tipo,cuenta,importe}], sinPagar, pagoTesoreria.
const IVA_PCT = { p_iva_21: 21, p_iva_10: 10, p_iva_5: 5, p_iva_4: 4 };
const AUTORREPERCUTIDO = { p_iva_adqintras_21: 21, p_iva_adqintrab_21: 21, p_iva_invsuj: 21 };
const RET_PCT = { p_ret_15: 15, p_ret_7: 7, p_retrent_19: 19, p_ret_19: 19 };
const CUENTA_TESORERIA = { 'transferencia': 57200001, 'tarjeta-sergio': 55500101, 'tarjeta-alberto': 55500102, 'banca-march': 57200003, 'efectivo-marbella': 57000100, 'efectivo-monda': 57000200 };
async function asientoPrevio(fileId, o = {}) {
  const { data: fila } = await supabase.from('holded_sync_compras').select('*').eq('file_id', String(fileId)).maybeSingle();
  if (!fila) return { motivo: 'Factura no encontrada' };
  const f = (await facturasSheet()).find(x => x.fileId === String(fileId));
  if (!f) return { motivo: 'Esa factura ya no está en la Sheet de proveedores' };
  const c = await comprobarFactura(f, { correccion: fila.correccion || null });
  if (!c.ok) return { motivo: c.motivo };
  const plan = await planConLeasing();
  const nombreDe = n => ((plan.find(x => x.numero === Number(n)) || {}).nombre) || '';
  const L = [], linea = (cuenta, nombre, debe, haber, nota) => L.push({ cuenta, nombre, debe: r2(debe), haber: r2(haber), nota: nota || null });

  // Líneas de gasto: reparto (leasing) o una cuenta para toda la base.
  const reparto = Array.isArray(o.reparto) && o.reparto.length ? o.reparto : null;
  const cuenta = Number(String(o.cuenta || fila.cuenta_gasto || c.prov.cuenta_gasto || '').replace(/\D/g, '')) || null;
  const gastos = reparto
    ? reparto.map(l => ({ cuenta: Number(String(l.cuenta || '').replace(/\D/g, '')) || null, importe: r2(Number(String(l.importe).replace(',', '.'))), taxes: c.lineas[0] ? c.lineas[0].taxes : [] }))
    : c.lineas.map(l => ({ cuenta, importe: r2(l.price), taxes: l.taxes }));
  const principal = gastos.reduce((a, g) => (!a || g.importe > a.importe ? g : a), null);

  // Cuenta del proveedor: la que ya tiene en Holded, o la que le dará al
  // crearlo (tipo elegido en la ficha o, si no, regla 60x → 400 / resto → 410).
  const tipo = tipoContactoDe(c.prov, principal && principal.cuenta);
  const tipoAuto = !(c.prov.tipo_contacto === 'proveedor' || c.prov.tipo_contacto === 'acreedor');
  let cuentaProv = null, nombreProv = c.prov.nombre_fiscal || f.proveedor, avisoProv = null, tipoHolded = null;
  try {
    const ct = c.prov.holded_contact_id ? { id: c.prov.holded_contact_id } : await h.buscarContactoHolded(c.nif);
    if (ct && ct.id) {
      const det = await h.holded('GET', `/contacts/${ct.id}`);
      const d = (det && det.data) || det || {};
      tipoHolded = d.type || null;
      cuentaProv = (d.supplier_record && d.supplier_record.num) || null;
      nombreProv = d.name || nombreProv;
      if (cuentaProv && String(cuentaProv).slice(0, 3) !== (tipo === 'acreedor' ? '410' : '400'))
        avisoProv = `En Holded este contacto ya usa la cuenta ${cuentaProv}, pero ${tipoAuto ? 'por su cuenta de gasto' : 'en la ficha'} le tocaría ${tipo === 'acreedor' ? '410 (acreedor)' : '400 (proveedor)'}: aquí no se cambia, hay que cambiarla en el contacto de Holded.`;
    }
  } catch (e) { avisoProv = 'No se ha podido consultar el contacto en Holded: ' + e.message; }
  const etqProv = cuentaProv ? String(cuentaProv) : (tipo === 'acreedor' ? '410xxxxx' : '400xxxxx');
  const notaProv = cuentaProv ? null : `nueva: la numera Holded al crear el contacto${tipoAuto ? ' (tipo según la cuenta de gasto)' : ''}`;

  let iva = 0, autorrep = 0, ret = 0;
  gastos.forEach(g => {
    linea(g.cuenta || '¿cuenta?', g.cuenta ? nombreDe(g.cuenta) : 'Elige la cuenta de gasto', g.importe, 0);
    (g.taxes || []).forEach(k => {
      if (IVA_PCT[k]) iva += g.importe * IVA_PCT[k] / 100;
      if (AUTORREPERCUTIDO[k]) autorrep += g.importe * AUTORREPERCUTIDO[k] / 100;
      if (RET_PCT[k]) ret += g.importe * RET_PCT[k] / 100;
    });
  });
  if (iva) linea(47200000, 'H.P. IVA soportado', iva, 0);
  if (autorrep) { linea(47200000, 'H.P. IVA soportado (autorrepercutido)', autorrep, 0); linea(47700000, 'H.P. IVA repercutido (autorrepercutido)', 0, autorrep); }
  const total = r2(gastos.reduce((s, g) => s + g.importe, 0) + r2(iva) - r2(ret));
  if (ret) linea(47510000, 'H.P. acreedora por retenciones practicadas', 0, ret);
  const esAcreedor = cuentaProv ? String(cuentaProv).startsWith('41') : tipo === 'acreedor';
  linea(etqProv, `${esAcreedor ? 'Acreedor' : 'Proveedor'} · ${nombreProv}`, 0, total, notaProv);
  const esAbono = !!c.ex.es_rectificativa;
  if (esAbono) L.forEach(l => { const d = l.debe; l.debe = l.haber; l.haber = d; });
  const asientos = [{ titulo: esAbono ? 'Abono del proveedor (al aceptar)' : 'Factura (al aceptar)', lineas: L }];

  // Pago
  const sinPagar = !!o.sinPagar || (!String(f.formaPago || '').trim() && !!fila.sin_pagar) || !String(f.formaPago || '').trim();
  if (!sinPagar) {
    const tes = o.pagoTesoreria || TESORERIA_POR_FORMA[String(f.formaPago).trim()] || null;
    const t = TESORERIAS_PAGO.find(x => x.key === tes);
    const P = [{ cuenta: etqProv, nombre: nombreProv, debe: total, haber: 0, nota: notaProv },
      { cuenta: tes ? CUENTA_TESORERIA[tes] : '¿tesorería?', nombre: t ? t.nombre.replace(/\s*\(\d+\)$/, '') : 'Elige desde dónde se pagó', debe: 0, haber: total }];
    if (esAbono) P.forEach(l => { const d = l.debe; l.debe = l.haber; l.haber = d; });
    asientos.push({ titulo: esAbono ? 'Devolución cobrada' : 'Pago', lineas: P });
  }
  return { ok: true, tipo, tipo_holded: tipoHolded, cuenta_proveedor: cuentaProv, aviso: avisoProv, asientos, total, sin_pagar: sinPagar };
}

// A las 7:00 (Madrid): después de la lectura de PDFs de las 6:00.
function programarVolcadoGastos() {
  const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  const obj = new Date(ahora); obj.setHours(7, 0, 0, 0);
  if (obj <= ahora) obj.setDate(obj.getDate() + 1);
  setTimeout(async () => {
    try { await volcarGastos(); } catch (e) { console.error('[Holded gastos] preparación automática:', e.message); }
    finally { programarVolcadoGastos(); }
  }, obj - ahora);
}

module.exports = { facturasDesdeCorte, planCuentas, crearCuentaHolded, leasingDe, traducirCuentasSage, guardarFicha, asientoPrevio, corregir, volcarSinPagar, registrarPago, pagosDelSaldo, pagarDelSaldo, siguienteCuentaGasto, configurar, volcarGastos, reintentar, asignarFormaPago, FORMAS_PAGO_FACTURA, aceptar, estadoGastos, configCuentas, guardarCuentas, guardarProveedor, programarVolcadoGastos };
