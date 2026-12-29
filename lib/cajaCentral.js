// Financiero/Caja dentro de ORUM Central (fase 1): saldo, cobrar, entradas y
// salidas. Escribe en las mismas tablas que la app Caja (caja_registros,
// caja_retiradas, caja_nc_formulario, caja_historial) para que convivan.
// Una entrada de dinero es una retirada con importe negativo (tipo 'entrada'
// o 'fianza'): así la app Caja antigua calcula el mismo saldo sin cambiarla.
const crypto = require('crypto');

const TZ = 'Europe/Madrid';
const METODOS = {
  'efectivo-marbella': { nombre: 'Efectivo Marbella', caja: 'marbella', tipo: 'efectivo', fianza: '3' },
  'tpv-marbella': { nombre: 'TPV Marbella', caja: 'marbella', tipo: 'tpv', fianza: '6' },
  'efectivo-monda': { nombre: 'Efectivo Monda', caja: 'monda', tipo: 'efectivo', fianza: '4' },
  'tpv-monda': { nombre: 'TPV Monda', caja: 'monda', tipo: 'tpv', fianza: '7' },
  'transferencia': { nombre: 'Transferencia', caja: null, tipo: 'transferencia', fianza: '0' }
};

// Qué puede usar cada uno (Sergio, 29 dic 2026).
function permisos(u) {
  const usuario = String((u && u.usuario) || '').toLowerCase();
  let cajas = [], transferencia = false;
  if (u && !u.solo_lectura) {
    if (usuario === 'sergio' || usuario === 'maria') { cajas = ['monda', 'marbella']; transferencia = true; }
    else if (u.rol === 'Logistica') cajas = ['monda'];
    else if (usuario === 'danilo' || usuario === 'lucas') cajas = ['marbella'];
  }
  const metodos = Object.keys(METODOS).filter(k => METODOS[k].caja ? cajas.includes(METODOS[k].caja) : transferencia);
  // Por recibir: Contabilidad marca lo que recibe y Sergio lo verifica antes.
  // Histórico: solo María y Sergio.
  const activo = !!u && !u.solo_lectura;
  const recibe = activo && u.rol === 'Contabilidad' && usuario !== 'sergio' && usuario !== 'maria';
  const verifica = activo && usuario === 'sergio';
  const historico = activo && (usuario === 'sergio' || usuario === 'maria');
  // Corregir o anular: solo Sergio (29 dic 2026)
  const corregir = activo && usuario === 'sergio';
  const anular = corregir;
  return { cajas, metodos, historico, recibe, verifica, porRecibir: recibe || verifica, corregir, anular };
}
// La clave con la que la Caja antigua marca el efectivo recibido por Contabilidad
const claveRegistro = r => (parseInt(r.split_idx) || 1) > 1 ? `${r.pago_id}_${r.split_idx}` : String(r.pago_id);

class ErrorCaja extends Error { constructor(msg, status) { super(msg); this.status = status || 400; } }
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
const diaMadrid = d => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(d);
function partes(d) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return Object.fromEntries(p.map(x => [x.type, x.value]));
}
const raw = d => { const g = partes(d); return `${g.day}/${g.month}/${g.year} ${g.hour}:${g.minute}`; };
// "dd/mm/yyyy hh:mm" (hora de Madrid) → "yyyy-mm-dd"
const diaDeRaw = t => { const m = /^(\d\d)\/(\d\d)\/(\d{4})/.exec(String(t || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

// rentman: { leer(ruta), pagar(facturaId, cuerpo), fianza(proyectoId, campos) }
function crear({ supabase, rentman, sincronizar = () => {}, ahora = () => new Date() }) {
  const ok = (r, que) => { if (r.error) throw new Error(`${que}: ${r.error.message}`); return r.data; };
  const enCurso = new Set(); // evita el doble clic: un cobro por proyecto a la vez
  const nombre = u => u.nombre || u.usuario;

  const exigirCaja = (u, caja) => { if (!permisos(u).cajas.includes(caja)) throw new ErrorCaja('No tienes permiso para esa caja', 403); };

  async function historial(accion, u, datos) {
    const { error } = await supabase.from('caja_historial').insert({ accion, usuario: nombre(u), datos: { ...datos, origen: 'ORUM Central' } });
    if (error) console.error('[Caja central] historial:', error.message);
  }

  // El TPV se apunta después de guardar en Rentman: si falla, no se deshace el cobro, se avisa
  async function apunteTpv(u, fila) {
    const r = await supabase.from('caja_tpv').insert({ ...fila, usuario: nombre(u), ts: ahora().toISOString() }).select('id').single();
    if (r.error) { console.error('[Caja central] TPV:', r.error.message); return null; }
    return r.data.id;
  }

  async function apunte(u, caja, importe, desc, tipo, nc = false) {
    return ok(await supabase.from('caja_retiradas').insert({ caja, es_nc: nc, importe, descripcion: desc, tipo, usuario: nombre(u) }).select('id').single(), 'apunte de caja');
  }

  async function todas(consulta) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const d = ok(await consulta().range(i, i + 999), 'banco') || [];
      out.push(...d);
      if (d.length < 1000) return out;
    }
  }

  // Una línea por operación (lo que se verá en el banco), separando factura, fianza y devolución.
  // caja null = transferencias (todo el histórico); con caja = TPV de los últimos 62 días.
  // Junta lo apuntado desde Central (caja_tpv) con lo marcado en la Caja antigua (caja_registros).
  async function bancarios(caja) {
    const desde = caja ? new Date(ahora().getTime() - 62 * 864e5).toISOString() : null;
    const tpv = await todas(() => {
      let q = supabase.from('caja_tpv').select('ts,concepto,numero_proyecto,cliente,importe,num_operacion,usuario');
      q = caja ? q.eq('caja', caja).gte('ts', desde) : q.is('caja', null);
      return q.order('ts', { ascending: false });
    });
    const metodos = caja ? ['tpv-' + caja] : ['transferencia', 'fianza-transferencia'];
    const registros = await todas(() => {
      let q = supabase.from('caja_registros').select('pago_id,factura_id,metodo_pago,importe,numero,cliente,usuario,fecha_pago_raw,num_operacion').in('metodo_pago', metodos);
      if (desde) q = q.gte('fecha_pago_ts', desde);
      return q.order('pago_id');
    });
    const facturas = await enBloques('facturas', 'factura_id,proyecto_id', 'factura_id', [...new Set(registros.map(r => Number(r.factura_id)).filter(Boolean))]);
    const proyectos = new Map((await enBloques('proyectos', 'id,numero', 'id', [...new Set(facturas.map(f => f.proyecto_id).filter(Boolean))])).map(p => [String(p.id), String(p.numero)]));
    const numeroDe = new Map(facturas.map(f => [String(f.factura_id), proyectos.get(String(f.proyecto_id))]));

    const grupos = new Map();
    const sumar = (dia, hora, op, numero, factura, cliente, quien, concepto, importe) => {
      const k = [dia, op, numero || factura, concepto === 'devolucion'].join('|');
      const g = grupos.get(k) || { dia, hora, operacion: op, numero, facturas: [], cliente, quien, cobro: 0, fianza: 0, devolucion: 0, aplicada: 0, total: 0 };
      if (factura && !g.facturas.includes(factura)) g.facturas.push(factura);
      g[concepto] = r2(g[concepto] + Number(importe));
      // La fianza aplicada a una factura es dinero que ya estaba en el banco: no suma
      if (concepto !== 'aplicada') g.total = r2(g.total + Number(importe));
      grupos.set(k, g);
    };
    const yaEnCentral = new Set(tpv.filter(t => t.concepto === 'cobro').map(t => diaMadrid(new Date(t.ts)) + '|' + t.numero_proyecto));
    for (const t of tpv) {
      const f = new Date(t.ts);
      sumar(diaMadrid(f), raw(f).slice(11), t.num_operacion || '', String(t.numero_proyecto || ''), '', t.cliente, t.usuario, t.concepto, t.importe);
    }
    for (const r of registros) {
      const dia = diaDeRaw(r.fecha_pago_raw), numero = numeroDe.get(String(r.factura_id)) || '';
      if (!dia || yaEnCentral.has(dia + '|' + numero)) continue;
      sumar(dia, String(r.fecha_pago_raw).slice(11, 16), r.num_operacion || '', numero, String(r.numero || ''), r.cliente, r.usuario,
        String(r.metodo_pago).startsWith('fianza-') ? 'aplicada' : 'cobro', r.importe);
    }
    return [...grupos.values()].sort((a, b) => (b.dia + b.hora).localeCompare(a.dia + a.hora));
  }

  async function estado(u, caja, pnc) {
    const p = permisos(u);
    if (pnc && p.cajas.length) { caja = caja || p.cajas[0]; exigirCaja(u, caja); return estadoNC(u, caja); }
    if (!p.cajas.length) {
      if (!p.porRecibir && !p.historico) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
      return { cajas: [], caja: '', metodos: [], saldo: 0, movimientos: [], sin_factura: [], sin_entregar: [], tpv: [], ver_transferencias: false, historico: p.historico, porRecibir: p.porRecibir };
    }
    caja = caja || p.cajas[0];
    exigirCaja(u, caja);
    // Todo lo que no depende entre sí se pide a la vez: es lo que más tarda
    const leerCaja = async () => {
      const cierre = (ok(await supabase.from('caja_cierres').select('hasta,saldo_final,ts').eq('caja', caja).order('ts', { ascending: false }).limit(1), 'cierres') || [])[0];
      const registros = [];
      for (let i = 0; ; i += 1000) {
        let q = supabase.from('caja_registros').select('pago_id,metodo_pago,importe,cliente,numero,usuario,fecha_pago_raw,es_abrebotellas')
          .eq('metodo_pago', 'efectivo-' + caja).eq('es_abrebotellas', false);
        // desde el día siguiente al último cierre (medianoche de Madrid ≈ 22-23 h UTC: se afina abajo)
        if (cierre) q = q.gte('fecha_pago_ts', cierre.hasta + 'T00:00:00Z');
        const d = ok(await q.order('pago_id').range(i, i + 999), 'registros') || [];
        registros.push(...d);
        if (d.length < 1000) break;
      }
      return { cierre, registros };
    };
    const [{ cierre, registros }, apuntesR, sinR, tpv, pendiente] = await Promise.all([
      leerCaja(),
      supabase.from('caja_retiradas').select('importe,descripcion,tipo,usuario,ts').eq('caja', caja).eq('es_nc', false).is('cerrada_en', null),
      supabase.from('caja_cobros_sin_factura').select('numero_proyecto,cliente,importe,metodo,usuario,ts,caja').is('facturado_en', null),
      bancarios(caja),
      sobres(u, { caja })
    ]);
    const cobros = registros.filter(r => !cierre || diaDeRaw(r.fecha_pago_raw) > cierre.hasta);
    const apuntes = ok(apuntesR, 'apuntes') || [];
    const saldo = r2((cierre ? Number(cierre.saldo_final) : 0)
      + cobros.reduce((t, r) => t + Number(r.importe || 0), 0) - apuntes.reduce((t, r) => t + Number(r.importe || 0), 0));
    const hoy = diaMadrid(ahora());
    const movimientos = [
      ...cobros.filter(r => diaDeRaw(r.fecha_pago_raw) === hoy).map(r => ({ hora: String(r.fecha_pago_raw).slice(11, 16), concepto: `Factura ${r.numero || ''} · ${r.cliente || ''}`, quien: r.usuario || '', importe: r2(r.importe) })),
      ...apuntes.filter(r => diaMadrid(new Date(r.ts)) === hoy).map(r => ({ hora: raw(new Date(r.ts)).slice(11), concepto: r.descripcion || r.tipo, quien: r.usuario || '', importe: r2(-r.importe) }))
    ].sort((a, b) => b.hora.localeCompare(a.hora));
    const sinFactura = ok(sinR, 'sin factura') || [];
    const { filas: sin_entregar, desde } = pendiente;
    return { tpv, ver_transferencias: p.metodos.includes('transferencia'), sin_entregar, desde, historico: p.historico, porRecibir: p.porRecibir, puede_corregir: p.corregir, puede_anular: p.anular, caja, cajas: p.cajas, metodos: p.metodos.map(id => ({ id, nombre: METODOS[id].nombre, caja: METODOS[id].caja })), saldo, movimientos,
      sin_factura: sinFactura.filter(s => p.cajas.length > 1 || s.caja === caja) };
  }

  // El histórico de transferencias pesa: solo se pide al abrir su pestaña
  async function transferencias(u) {
    if (!permisos(u).metodos.includes('transferencia')) throw new ErrorCaja('No tienes permiso para ver las transferencias', 403);
    return { lista: await bancarios(null) };
  }

  // ── No confirmados (PNC): caja aparte, con sus cobros y sus salidas ──
  // Los cobros viven en caja_nc_formulario y lo que recibe Contabilidad en
  // caja_nc_confirmaciones, las mismas tablas que la Caja antigua.
  async function cobrosNC(caja) {
    const [filas, metodos] = await Promise.all([
      todas(() => supabase.from('caja_nc_formulario').select('id_unico,fecha,numero_proyecto,cliente,importe,metodo,registrado_por,creado_en').is('eliminado_en', null).order('id_unico')),
      todas(() => supabase.from('caja_registros').select('factura_id,metodo_pago,pago_id').eq('es_abrebotellas', true).order('pago_id'))
    ]);
    // La forma puesta a mano en Caja Diaria manda sobre la del formulario
    const puesta = new Map(metodos.map(r => [String(r.factura_id), r.metodo_pago]));
    return filas.filter(f => (puesta.get(String(f.id_unico)) || (Object.keys(METODOS).find(k => METODOS[k].nombre === f.metodo))) === 'efectivo-' + caja);
  }
  async function confirmadosNC(ids) {
    return new Map((await enBloques('caja_nc_confirmaciones', 'nc_id,confirmado,usuario,ts', 'nc_id', ids)).filter(c => c.confirmado).map(c => [String(c.nc_id), c]));
  }

  async function filasNC(caja, { desde, hasta, usados }) {
    const cobros = await cobrosNC(caja);
    const recibidos = await confirmadosNC(cobros.map(c => String(c.id_unico)));
    const pendientes = cobros.filter(c => !recibidos.has(String(c.id_unico)) && !usados.has('nc:' + c.id_unico));
    hasta = esDia(hasta) ? hasta : diaMadrid(ahora());
    desde = esDia(desde) ? desde : pendientes.map(c => c.fecha).filter(Boolean).sort()[0] || hasta;
    const validos = pendientes.filter(c => !c.fecha || (c.fecha >= desde && c.fecha <= hasta));
    const numeros = [...new Set(validos.map(c => Number(c.numero_proyecto)).filter(Boolean))];
    const proyectos = new Map((await enBloques('proyectos', 'numero,cliente,valor', 'numero', numeros)).map(x => [String(x.numero), x]));
    const filas = new Map();
    for (const c of validos) {
      const numero = c.numero_proyecto ? String(c.numero_proyecto) : '', pr = proyectos.get(numero);
      const k = 'N' + (numero || c.id_unico);
      const x = filas.get(k) || { clave: k, numero, cliente: c.cliente || (pr && pr.cliente) || '', valor: pr ? r2(pr.valor) : null, facturado: 0, facturas: [], cobrado: 0, pagos: [], sin_factura: false };
      x.cobrado = r2(x.cobrado + Number(c.importe || 0));
      x.pagos.push('nc:' + c.id_unico);
      filas.set(k, x);
    }
    return { desde, hasta, filas: [...filas.values()].sort((a, b) => a.numero.localeCompare(b.numero)) };
  }

  async function estadoNC(u, caja) {
    const p = permisos(u);
    const [cobros, apuntesR, cerradosR] = await Promise.all([
      cobrosNC(caja),
      supabase.from('caja_retiradas').select('importe,descripcion,tipo,usuario,ts').eq('caja', caja).eq('es_nc', true).is('cerrada_en', null),
      supabase.from('caja_sobres').select('claves').eq('caja', caja).eq('estado', 'cerrado')
    ]);
    const apuntes = ok(apuntesR, 'apuntes') || [];
    const usados = new Set((ok(cerradosR, 'sobres') || []).flatMap(h => h.claves || []));
    const { filas, desde } = await filasNC(caja, { usados });
    const hoy = diaMadrid(ahora());
    const movimientos = [
      ...cobros.filter(c => c.fecha === hoy).map(c => ({ hora: c.creado_en ? raw(new Date(c.creado_en)).slice(11) : '', concepto: `Cobro proyecto ${c.numero_proyecto || ''} · ${c.cliente || ''}`, quien: c.registrado_por || '', importe: r2(c.importe) })),
      ...apuntes.filter(r => diaMadrid(new Date(r.ts)) === hoy).map(r => ({ hora: raw(new Date(r.ts)).slice(11), concepto: r.descripcion || r.tipo, quien: r.usuario || '', importe: r2(-r.importe) }))
    ].sort((a, b) => b.hora.localeCompare(a.hora));
    const saldo = r2(cobros.reduce((t, c) => t + Number(c.importe || 0), 0) - apuntes.reduce((t, r) => t + Number(r.importe || 0), 0));
    return { pnc: true, caja, cajas: p.cajas, metodos: p.metodos.filter(id => METODOS[id].tipo === 'efectivo').map(id => ({ id, nombre: METODOS[id].nombre, caja: METODOS[id].caja })),
      saldo, movimientos, sin_factura: [], sin_entregar: filas, desde, tpv: [], ver_transferencias: p.metodos.includes('transferencia'), historico: p.historico, porRecibir: p.porRecibir, puede_corregir: p.corregir, puede_anular: p.anular };
  }

  // ── Cierre por sobres: se cuenta el efectivo de cada proyecto y se entrega ──
  // No toca caja_cierres: la entrega es una retirada, así cuadra también en la Caja antigua.
  const cerrandose = new Set();
  const esDia = t => /^\d{4}-\d\d-\d\d$/.test(String(t || ''));
  const masDias = (dia, n) => new Date(Date.parse(dia + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  async function enBloques(tabla, columnas, campo, valores) {
    const out = [];
    for (let i = 0; i < valores.length; i += 200) out.push(...(ok(await supabase.from(tabla).select(columnas).in(campo, valores.slice(i, i + 200)), tabla) || []));
    return out;
  }

  async function sobres(u, { caja, desde, hasta, pnc } = {}) {
    exigirCaja(u, caja);
    if (pnc) {
      const hechos = ok(await supabase.from('caja_sobres').select('*').eq('caja', caja).order('ts', { ascending: false }).limit(500), 'sobres') || [];
      const usados = new Set(hechos.filter(h => h.estado === 'cerrado').flatMap(h => h.claves || []));
      const borrador = hechos.find(h => h.estado === 'borrador');
      return { pnc: true, caja, ...(await filasNC(caja, { desde, hasta, usados })), contados: (borrador && borrador.contados) || {} };
    }
    const cierre = (ok(await supabase.from('caja_cierres').select('hasta,ts').eq('caja', caja).order('ts', { ascending: false }).limit(1), 'cierres') || [])[0];
    const hechos = ok(await supabase.from('caja_sobres').select('*').eq('caja', caja).order('ts', { ascending: false }).limit(500), 'sobres') || [];
    const cerrados = hechos.filter(h => h.estado === 'cerrado');
    const usados = new Set(cerrados.flatMap(h => h.claves || []));
    hasta = esDia(hasta) ? hasta : diaMadrid(ahora());
    desde = esDia(desde) ? desde : cierre ? masDias(cierre.hasta, 1) : masDias(hasta, -30);
    const registros = [];
    for (let i = 0; ; i += 1000) {
      let q = supabase.from('caja_registros').select('pago_id,split_idx,factura_id,importe,numero,cliente,fecha_pago_raw')
        .in('metodo_pago', ['efectivo-' + caja, 'fianza-efectivo-' + caja]).eq('es_abrebotellas', false);
      q = q.gte('fecha_pago_ts', masDias(desde, -1) + 'T00:00:00Z');
      const d = ok(await q.order('pago_id').range(i, i + 999), 'registros') || [];
      registros.push(...d);
      if (d.length < 1000) break;
    }
    const clave = claveRegistro;
    // Lo que Ana ya marcó recibido (aquí o en la Caja antigua) no está por entregar
    for (const r of await enBloques('caja_efectivo_recibido', 'clave', 'clave', [...new Set(registros.map(clave))])) usados.add(String(r.clave));
    const validos = registros.filter(r => { const dia = diaDeRaw(r.fecha_pago_raw); return dia >= desde && dia <= hasta && (!cierre || dia > cierre.hasta) && !usados.has(clave(r)) && !usados.has(`${r.pago_id}-${r.split_idx || 1}`); });
    const facturas = await enBloques('facturas', 'factura_id,proyecto_id,numero,importe_con_iva', 'factura_id', [...new Set(validos.map(r => Number(r.factura_id)).filter(Boolean))]);
    const porFactura = new Map(facturas.map(f => [String(f.factura_id), f]));
    const sin = (ok(await supabase.from('caja_cobros_sin_factura').select('id,proyecto_id,numero_proyecto,cliente,importe,ts').eq('caja', caja).eq('metodo', 'efectivo-' + caja).is('facturado_en', null), 'sin factura') || [])
      .filter(s => diaMadrid(new Date(s.ts)) <= hasta);
    const ids = [...new Set([...facturas.map(f => f.proyecto_id), ...sin.map(s => s.proyecto_id)].filter(Boolean))];
    const proyectos = new Map((await enBloques('proyectos', 'id,numero,cliente,valor', 'id', ids)).map(p => [String(p.id), p]));
    const filas = new Map();
    for (const r of validos) {
      const f = porFactura.get(String(r.factura_id)), pr = f && proyectos.get(String(f.proyecto_id));
      const k = pr ? 'P' + pr.id : 'F' + r.factura_id;
      const x = filas.get(k) || { clave: k, numero: pr ? String(pr.numero) : '', cliente: (pr && pr.cliente) || r.cliente || '', valor: pr ? r2(Number(pr.valor) * 1.21) : null, facturado: 0, facturas: [], cobrado: 0, pagos: [], sin_factura: false };
      const num = String((f && f.numero) || r.numero || '');
      if (!x.facturas.includes(num)) { x.facturas.push(num); x.facturado = r2(x.facturado + Number(f ? f.importe_con_iva : r.importe)); }
      x.cobrado = r2(x.cobrado + Number(r.importe || 0));
      x.pagos.push(clave(r));
      filas.set(k, x);
    }
    for (const s of sin) {
      const pr = proyectos.get(String(s.proyecto_id));
      filas.set('S' + s.id, { clave: 'S' + s.id, numero: String(s.numero_proyecto || ''), cliente: s.cliente || '', valor: pr ? r2(Number(pr.valor) * 1.21) : null, facturado: 0, facturas: [], cobrado: r2(s.importe), pagos: [], sin_factura: true });
    }
    const borrador = hechos.find(h => h.estado === 'borrador');
    return { caja, desde, hasta, filas: [...filas.values()].sort((a, b) => a.numero.localeCompare(b.numero)), contados: (borrador && borrador.contados) || {} };
  }

  // ── Histórico de entregas y confirmación de Contabilidad ──
  const clavesDe = h => (h.documento && h.documento.pnc ? [] : h.claves || []).map(k => String(k).replace(/-1$/, '').replace('-', '_'));
  async function registrosDe(claves) {
    const validas = new Set(claves);
    const filas = await enBloques('caja_registros', 'pago_id,split_idx,metodo_pago,importe,numero,cliente,fecha_pago_raw', 'pago_id', [...new Set(claves.map(k => Number(k.split('_')[0])))]);
    return filas.filter(r => validas.has(claveRegistro(r)));
  }
  const idsNC = linea => (linea.claves || []).map(k => k.slice(3));
  function registrosDeLinea(h, linea, registros) {
    const claves = new Set(clavesDe(h)), facturas = String(linea.facturas || '').split(', ');
    return registros.filter(r => claves.has(claveRegistro(r)) && facturas.includes(String(r.numero || '')));
  }

  async function historico(u) {
    const p = permisos(u);
    if (!p.historico && !p.porRecibir) throw new ErrorCaja('No tienes permiso para ver las entregas', 403);
    const cerrados = ok(await supabase.from('caja_sobres').select('*').eq('estado', 'cerrado').order('ts', { ascending: false }).limit(300), 'sobres') || [];
    const recibidos = new Map((await enBloques('caja_efectivo_recibido', 'clave,recibido_por,recibido_en', 'clave', cerrados.flatMap(clavesDe))).map(r => [String(r.clave), r]));
    const registros = await registrosDe(cerrados.flatMap(clavesDe));
    const marca = claves => {
      const r = claves.length && claves.every(k => recibidos.has(k)) && recibidos.get(claves[0]);
      return r ? { por: r.recibido_por || '', dia: diaMadrid(new Date(r.recibido_en)), hora: raw(new Date(r.recibido_en)).slice(11) } : null;
    };
    const nc = await confirmadosNC(cerrados.filter(h => h.documento.pnc).flatMap(h => h.documento.lineas.flatMap(idsNC)));
    const marcaNC = ids => {
      const c = ids.length && ids.every(id => nc.has(id)) && nc.get(ids[0]);
      return c ? { por: c.usuario || '', dia: diaMadrid(new Date(c.ts)), hora: raw(new Date(c.ts)).slice(11) } : null;
    };
    const entregas = cerrados.map(h => {
      const lineas = h.documento.lineas.map(l => ({ ...l, recibido: h.documento.pnc ? marcaNC(idsNC(l)) : marca(registrosDeLinea(h, l, registros).map(claveRegistro)) }));
      // Pasa al histórico cuando Contabilidad confirma el total, no antes
      return { id: h.id, ...h.documento, lineas, confirmado: h.documento.confirmado || null };
    });
    return { recibe: p.recibe, verifica: p.verifica,
      entregas: entregas.filter(e => e.confirmado ? p.historico : p.porRecibir) };
  }

  // ── Archivo: lo de antes (Caja antigua incluida), solo para consultar ──
  async function archivo(u, { tipo, mes } = {}) {
    if (!permisos(u).historico) throw new ErrorCaja('El histórico es solo de María y Sergio', 403);
    const cajaDe = m => (/(monda|marbella)$/i.exec(String(m || '')) || [''])[0].toLowerCase();
    const forma = m => { const k = String(m || '').replace(/^fianza-/, ''); return (METODOS[k] && METODOS[k].nombre) || m || ''; };
    if (tipo === 'cierres') {
      const cierres = await todas(() => supabase.from('caja_cierres').select('*').order('ts', { ascending: false }));
      return { filas: cierres.map(c => ({ dia: diaMadrid(new Date(c.ts)), caja: c.caja, desde: c.desde, hasta: c.hasta, quien: c.usuario || '',
        efectivo: r2(c.total_ef), tpv: r2(c.total_tpv), transferencia: r2(c.total_transf), anterior: r2(c.saldo_anterior), final: r2(c.saldo_final),
        retiradas: (Array.isArray(c.retiradas) ? c.retiradas : []).map(r => ({ que: r.descripcion || r.concepto || '', quien: r.usuario || '', importe: r2(r.importe) })) })) };
    }
    if (tipo === 'ana') {
      const filas = await todas(() => supabase.from('caja_efectivo_recibido').select('clave,metodo,importe,numero,cliente,recibido_por,recibido_en').order('recibido_en', { ascending: false }));
      return { filas: filas.map(r => ({ dia: diaMadrid(new Date(r.recibido_en)), caja: cajaDe(r.metodo), factura: String(r.numero || ''), cliente: r.cliente || '', quien: r.recibido_por || '', importe: r2(r.importe) })) };
    }
    mes = /^\d{4}-\d{2}$/.test(mes || '') ? mes : diaMadrid(ahora()).slice(0, 7);
    const [a, m] = mes.split('-').map(Number), ini = mes + '-01', fin = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
    // Un día de margen por la hora de Madrid; el mes exacto se filtra abajo
    const desde = masDias(ini, -1) + 'T00:00:00Z', hasta = fin + 'T00:00:00Z';
    const [registros, apuntes, nc] = await Promise.all([
      todas(() => supabase.from('caja_registros').select('pago_id,split_idx,metodo_pago,importe,numero,cliente,usuario,fecha_pago_raw,es_abrebotellas').gte('fecha_pago_ts', desde).lt('fecha_pago_ts', hasta).order('pago_id')),
      todas(() => supabase.from('caja_retiradas').select('id,caja,es_nc,importe,descripcion,usuario,ts').gte('ts', desde).lt('ts', hasta).order('id')),
      todas(() => supabase.from('caja_nc_formulario').select('id_unico,fecha,numero_proyecto,cliente,importe,metodo,registrado_por').is('eliminado_en', null).gte('fecha', ini).lt('fecha', fin).order('id_unico'))
    ]);
    const filas = [
      ...registros.filter(r => !r.es_abrebotellas).map(r => ({ dia: diaDeRaw(r.fecha_pago_raw), caja: cajaDe(r.metodo_pago), tipo: 'Cobro', que: `Factura ${r.numero || ''} · ${r.cliente || ''}`, forma: forma(r.metodo_pago), quien: r.usuario || '', importe: r2(r.importe) })),
      // En la caja las entradas se guardan como retiradas en negativo
      ...apuntes.map(r => ({ dia: diaMadrid(new Date(r.ts)), caja: r.caja, tipo: (Number(r.importe) < 0 ? 'Entrada' : 'Salida') + (r.es_nc ? ' PNC' : ''), que: r.descripcion || '', forma: '', quien: r.usuario || '', importe: r2(-Number(r.importe)) })),
      ...nc.map(r => ({ dia: r.fecha, caja: cajaDe(r.metodo), tipo: 'Cobro PNC', que: `Proyecto ${r.numero_proyecto || ''} · ${r.cliente || ''}`, forma: r.metodo || '', quien: r.registrado_por || '', importe: r2(r.importe) }))
    ].filter(f => f.dia && f.dia.startsWith(mes)).sort((x, y) => y.dia.localeCompare(x.dia));
    return { mes, filas };
  }

  async function confirmarEntrega(u, { id }) {
    if (!permisos(u).recibe) throw new ErrorCaja('Solo Contabilidad confirma lo recibido', 403);
    const e = (await historico(u)).entregas.find(x => String(x.id) === String(id));
    if (!e) throw new ErrorCaja('Esa entrega ya no está pendiente', 409);
    const faltan = e.lineas.filter(l => !l.recibido);
    if (faltan.length) throw new ErrorCaja('Falta el OK de: ' + faltan.map(l => l.numero || l.facturas).join(', '), 409);
    const h = ok(await supabase.from('caja_sobres').select('*').eq('id', id).limit(1), 'sobres')[0];
    const confirmado = { por: nombre(u), dia: diaMadrid(ahora()), hora: raw(ahora()).slice(11) };
    ok(await supabase.from('caja_sobres').update({ documento: { ...h.documento, confirmado } }).eq('id', h.id), 'confirmar');
    await historial('entrega_confirmada', u, { caja: h.caja, entrega: h.id, total: h.documento.total });
    return { ok: true };
  }

  async function verificarEntrega(u, { id }) {
    if (!permisos(u).verifica) throw new ErrorCaja('Solo Sergio verifica las entregas', 403);
    const h = (ok(await supabase.from('caja_sobres').select('*').eq('estado', 'cerrado').eq('id', id).limit(1), 'sobres') || [])[0];
    if (!h) throw new ErrorCaja('No encuentro esa entrega', 404);
    ok(await supabase.from('caja_sobres').update({ documento: { ...h.documento, verificado: { por: nombre(u), dia: diaMadrid(ahora()) } } }).eq('id', h.id), 'verificar');
    await historial('entrega_verificada', u, { caja: h.caja, entrega: h.id });
    return { ok: true };
  }

  // Contabilidad da el OK proyecto a proyecto
  async function recibirEntrega(u, { id, linea }) {
    if (!permisos(u).recibe) throw new ErrorCaja('Solo Contabilidad confirma lo recibido', 403);
    const h = (ok(await supabase.from('caja_sobres').select('*').eq('estado', 'cerrado').eq('id', id).limit(1), 'sobres') || [])[0];
    if (!h) throw new ErrorCaja('No encuentro esa entrega', 404);
    const l = h.documento.lineas[linea];
    if (!l) throw new ErrorCaja('No encuentro ese proyecto en la entrega', 404);
    if (h.documento.pnc) {
      const ids = idsNC(l), ya = await confirmadosNC(ids);
      const cobros = await enBloques('caja_nc_formulario', 'id_unico,numero_proyecto,cliente,importe,metodo', 'id_unico', ids.filter(x => !ya.has(x)));
      for (const c of cobros) {
        ok(await supabase.from('caja_nc_confirmaciones').delete().eq('nc_id', c.id_unico), 'confirmación anterior');
        ok(await supabase.from('caja_nc_confirmaciones').insert({ nc_id: c.id_unico, confirmado: true, usuario: nombre(u), ts: ahora().toISOString(),
          metodo: c.metodo, importe: c.importe, cliente: c.cliente, numero: parseInt(c.numero_proyecto, 10) || null, sincronizado_en: ahora().toISOString() }), 'marcar recibido');
      }
      await historial('nc_confirmar_recepcion', u, { caja: h.caja, entrega: h.id, proyecto: l.numero, importe: l.importe });
      return { ok: true };
    }
    const suyos = registrosDeLinea(h, l, await registrosDe(clavesDe(h)));
    if (!suyos.length) throw new ErrorCaja('Ese cobro ya no figura como efectivo', 409);
    const ya = new Set((await enBloques('caja_efectivo_recibido', 'clave', 'clave', suyos.map(claveRegistro))).map(r => String(r.clave)));
    const filas = suyos.filter(r => !ya.has(claveRegistro(r))).map(r => ({
      clave: claveRegistro(r), pago_id: r.pago_id, metodo: r.metodo_pago, importe: r.importe, numero: parseInt(r.numero, 10) || null,
      cliente: r.cliente, fecha_pago_raw: r.fecha_pago_raw, recibido_por: nombre(u), recibido_en: ahora().toISOString()
    }));
    if (filas.length) ok(await supabase.from('caja_efectivo_recibido').insert(filas), 'marcar recibido');
    await historial('efectivo_recibido', u, { caja: h.caja, entrega: h.id, proyecto: l.numero, importe: l.importe });
    return { ok: true };
  }

  const borrarBorrador = caja => supabase.from('caja_sobres').delete().eq('caja', caja).eq('estado', 'borrador');
  function limpiarContados(contados) {
    return Object.fromEntries(Object.entries(contados || {}).filter(([, v]) => v !== '' && v !== null && Number.isFinite(Number(v))).map(([k, v]) => [k, r2(v)]));
  }

  // Un borrador por caja: guarda lo contado de las dos (las claves PNC empiezan por N)
  async function guardarBorrador(u, caja, contados, pnc) {
    const antes = (ok(await supabase.from('caja_sobres').select('contados').eq('caja', caja).eq('estado', 'borrador').limit(1), 'borrador') || [])[0];
    const otros = Object.fromEntries(Object.entries((antes && antes.contados) || {}).filter(([k]) => k.startsWith('N') !== !!pnc));
    ok(await borrarBorrador(caja), 'borrador');
    const todos = { ...otros, ...contados };
    if (Object.keys(todos).length) ok(await supabase.from('caja_sobres').insert({ caja, estado: 'borrador', usuario: nombre(u), contados: todos }), 'guardar');
  }
  async function guardarSobres(u, { caja, contados, pnc }) {
    exigirCaja(u, caja);
    await guardarBorrador(u, caja, limpiarContados(contados), pnc);
    return { ok: true };
  }

  async function cerrarSobres(u, { caja, desde, hasta, contados, claves, entrega, pnc }) {
    exigirCaja(u, caja);
    if (cerrandose.has(caja)) throw new ErrorCaja('Esa caja se está cerrando ahora mismo', 409);
    cerrandose.add(caja);
    try {
      const d = await sobres(u, { caja, desde, hasta, pnc });
      const lineas = d.filas.filter(f => !f.sin_factura);
      if (!lineas.length) throw new ErrorCaja(pnc ? 'No hay sobres en esas fechas' : 'No hay sobres con factura en esas fechas', 409);
      const vistas = new Set(claves || []), ahoraHay = lineas.flatMap(f => f.pagos);
      if (vistas.size !== ahoraHay.length || ahoraHay.some(k => !vistas.has(k))) throw new ErrorCaja('Han cambiado los cobros mientras contabas. Vuelve a abrir el cierre y revísalo.', 409);
      const c = limpiarContados(contados);
      // Las devoluciones (en negativo) no tienen sobre que contar
      const falta = lineas.filter(f => f.cobrado > 0 && !(c[f.clave] >= 0));
      if (falta.length) throw new ErrorCaja('Faltan por contar: ' + falta.map(f => f.numero || f.facturas[0]).join(', '));
      const total = r2(lineas.reduce((t, f) => t + f.cobrado, 0));
      const contado = r2(lineas.reduce((t, f) => t + (f.cobrado > 0 ? c[f.clave] : f.cobrado), 0));
      const diferencia = r2(contado - total);
      const fechas = `del ${d.desde.split('-').reverse().join('/')} al ${d.hasta.split('-').reverse().join('/')}`;
      const documento = { caja, desde: d.desde, hasta: d.hasta, fecha: diaMadrid(ahora()), entrega: String(entrega || '').trim(), cerrado_por: nombre(u), total, contado, diferencia,
        lineas: lineas.map(f => ({ numero: f.numero, facturas: f.facturas.join(', '), cliente: f.cliente, importe: f.cobrado, contado: f.cobrado > 0 ? c[f.clave] : f.cobrado, ...(pnc ? { claves: f.pagos } : {}) })) };
      if (pnc) documento.pnc = true;
      const hecho = ok(await supabase.from('caja_sobres').insert({ caja, estado: 'cerrado', usuario: nombre(u), contados: c, claves: ahoraHay, documento }).select('id').single(), 'cierre');
      try {
        if (total !== 0) await apunte(u, caja, total, `Entrega a Ana · sobres ${fechas}`, 'retirada', !!pnc);
      } catch (e) { await supabase.from('caja_sobres').delete().eq('id', hecho.id); throw e; }
      // Con la diferencia apuntada, el saldo queda igual que el dinero que hay de verdad
      if (diferencia !== 0) await apunte(u, caja, -diferencia, `${diferencia > 0 ? 'Sobra' : 'Falta'} en los sobres ${fechas}`, diferencia > 0 ? 'entrada' : 'retirada', !!pnc);
      await guardarBorrador(u, caja, {}, pnc);
      await historial('cierre_sobres', u, { caja, pnc: !!pnc, total, contado, diferencia });
      return { ok: true, documento };
    } finally { cerrandose.delete(caja); }
  }

  async function proyecto(u, numero) {
    if (!permisos(u).cajas.length) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
    const n = parseInt(numero, 10);
    if (!n) throw new ErrorCaja('Escribe el número de proyecto');
    const fila = (ok(await supabase.from('proyectos').select('id,numero,nombre,cliente,valor,es_abrebotellas,cancelado').eq('numero', n).limit(1), 'proyecto') || [])[0];
    if (!fila) throw new ErrorCaja('No encuentro el proyecto ' + n, 404);
    // Facturas y fianza en vivo: la copia de Supabase puede ir unos minutos por detrás
    const [p, facturas] = await Promise.all([rentman.leer('/projects/' + fila.id), rentman.leer('/invoices?project=/projects/' + fila.id + '&limit=50')]);
    const custom = (p && p.custom) || {};
    const lista = facturas || [];
    const pendientes = lista.filter(f => Number(f.outstanding_balance) > 0.005)
      .map(f => ({ id: f.id, numero: f.number, pendiente: Number(f.outstanding_balance) }));
    const sin = ok(await supabase.from('caja_cobros_sin_factura').select('importe,usuario').eq('proyecto_id', fila.id).is('facturado_en', null), 'sin factura') || [];
    const pnc = !!fila.es_abrebotellas && !lista.length;
    // No confirmado: solo la base. Sin factura todavía: base + 21 % (se puede corregir).
    const sugerido = pnc ? r2(fila.valor) : lista.length ? r2(pendientes.reduce((t, f) => t + f.pendiente, 0)) : r2(Number(fila.valor) * 1.21);
    return { id: fila.id, numero: fila.numero, nombre: fila.nombre, cliente: fila.cliente, cancelado: !!fila.cancelado,
      tipo: pnc ? 'pnc' : lista.length ? 'factura' : 'sin_factura', facturas: pendientes, importe: sugerido,
      ya_cobrado_sin_factura: sin[0] ? r2(sin[0].importe) : 0,
      fianza: { importe: r2(custom.custom_3), estado: String(custom.custom_5 ?? '0') } };
  }

  async function cobrar(u, { numero, metodo, importe, fianza, fianza_importe, operacion }) {
    const m = METODOS[metodo];
    if (!m || !permisos(u).metodos.includes(metodo)) throw new ErrorCaja('No puedes cobrar con esa forma de pago', 403);
    // Con TPV el número de operación del terminal es obligatorio
    const op = m.tipo === 'tpv' ? String(operacion || '').trim() : '';
    if (m.tipo === 'tpv' && !op) throw new ErrorCaja('Escribe el número de operación del TPV');
    const clave = String(parseInt(numero, 10));
    if (enCurso.has(clave)) throw new ErrorCaja('Ese proyecto se está cobrando ahora mismo', 409);
    enCurso.add(clave);
    try {
      const d = await proyecto(u, numero);
      if (d.cancelado) throw new ErrorCaja('El proyecto está cancelado', 409);
      const cuanto = r2(importe);
      // El importe de la fianza se puede poner o corregir mientras no esté cobrada
      const libre = ['0', '3'].includes(d.fianza.estado);
      const importeFianza = fianza_importe === undefined ? d.fianza.importe : r2(fianza_importe);
      if (importeFianza < 0) throw new ErrorCaja('La fianza no puede ser negativa');
      const conFianza = !!fianza && libre && importeFianza > 0;
      if (!(cuanto > 0) && !conFianza) throw new ErrorCaja('No hay nada que cobrar');
      if (cuanto < 0) throw new ErrorCaja('El importe no puede ser negativo');
      const momento = ahora();
      const hechos = [];
      if (cuanto > 0 && d.tipo === 'factura') {
        const total = r2(d.facturas.reduce((t, f) => t + f.pendiente, 0));
        if (cuanto > total + 0.005) throw new ErrorCaja(`En Rentman solo quedan ${total.toFixed(2)} € pendientes`, 409);
        let resto = cuanto;
        for (const f of d.facturas) {
          if (resto <= 0.005) break;
          // Si se paga entera, se envía el pendiente exacto de Rentman (guarda 3 decimales)
          const parte = resto >= r2(f.pendiente) - 0.005 ? f.pendiente : resto;
          const pago = await rentman.pagar(f.id, { moment: momento.toISOString(), amount: parte, description: m.nombre });
          resto = r2(resto - parte);
          ok(await supabase.from('caja_registros').insert({
            factura_id: String(f.id), pago_id: pago.id, split_idx: 1, metodo_pago: metodo, ubicacion: m.caja, tipo: m.tipo,
            importe: r2(parte), cliente: d.cliente, numero: f.numero, es_abrebotellas: false, usuario: nombre(u), num_operacion: op,
            fecha_pago_raw: raw(momento), updated_raw: momento.toISOString(), updated_ts: momento.toISOString(), sincronizado_en: momento.toISOString()
          }), `Cobrado en Rentman, pero no se ha guardado en Caja (factura ${f.numero})`);
          hechos.push('factura ' + f.numero);
        }
      } else if (cuanto > 0 && d.tipo === 'pnc') {
        if (m.tipo !== 'efectivo') throw new ErrorCaja('Los no confirmados se cobran en efectivo');
        ok(await supabase.from('caja_nc_formulario').insert({
          id_unico: crypto.randomUUID(), timestamp_raw: raw(momento), fecha: diaMadrid(momento), email: null, numero_proyecto: d.numero,
          cliente: d.cliente, importe: cuanto, metodo: m.nombre, registrado_por: nombre(u), creado_en: momento.toISOString(), origen: 'caja', sincronizado_en: momento.toISOString()
        }), 'no confirmado');
        hechos.push('no confirmado');
      } else if (cuanto > 0) {
        if (d.ya_cobrado_sin_factura) throw new ErrorCaja('Este proyecto ya tiene un cobro pendiente de factura', 409);
        const ap = m.tipo === 'efectivo' ? await apunte(u, m.caja, -cuanto, `Cobro proyecto ${d.numero} (sin factura) · ${d.cliente || ''}`, 'entrada') : null;
        ok(await supabase.from('caja_cobros_sin_factura').insert({ proyecto_id: d.id, numero_proyecto: String(d.numero), cliente: d.cliente, importe: cuanto, metodo, caja: m.caja, usuario: nombre(u), num_operacion: op || null, retirada_id: ap && ap.id }), 'cobro sin factura');
        hechos.push('pendiente de facturar');
      }
      if (conFianza) {
        await rentman.fianza(d.id, { custom_3: importeFianza, custom_4: m.fianza, custom_5: '1', ...(op ? { custom_10: op } : {}) });
        if (m.tipo === 'efectivo') await apunte(u, m.caja, -importeFianza, `Fianza proyecto ${d.numero} · ${d.cliente || ''}`, 'fianza');
        hechos.push('fianza');
      }
      const tpv = {};
      if (m.tipo !== 'efectivo') {
        const base = { caja: m.caja, numero_proyecto: String(d.numero), cliente: d.cliente };
        if (cuanto > 0) tpv.cobro = await apunteTpv(u, { ...base, concepto: 'cobro', importe: cuanto, num_operacion: op });
        if (conFianza) tpv.fianza = await apunteTpv(u, { ...base, concepto: 'fianza', importe: importeFianza, num_operacion: op });
      }
      await historial('cobro', u, { numero: d.numero, cliente: d.cliente, importe: cuanto, fianza: conFianza ? importeFianza : 0, fianza_en_rentman: d.fianza.importe, metodo_pago: metodo, num_operacion: op || undefined });
      sincronizar(d.id);
      return { ok: true, hechos, tpv };
    } finally { enCurso.delete(clave); }
  }

  async function movimiento(u, { tipo, caja, importe, motivo, pnc }) {
    exigirCaja(u, caja);
    const v = r2(importe), texto = String(motivo || '').trim();
    if (!['entrada', 'salida'].includes(tipo)) throw new ErrorCaja('Tipo no válido');
    if (!(v > 0)) throw new ErrorCaja('Escribe un importe');
    if (!texto) throw new ErrorCaja('El motivo es obligatorio');
    await apunte(u, caja, tipo === 'entrada' ? -v : v, texto, tipo === 'entrada' ? 'entrada' : 'retirada', !!pnc);
    await historial('caja_' + tipo, u, { caja, importe: v, desc: texto, pnc: !!pnc });
    return { ok: true };
  }

  // ── Entregas de dinero para compras ──
  // Facturas pagadas en efectivo (una entrada por file_id, sumando sus líneas)
  async function facturasEfectivo() {
    const desde = new Date(ahora().getTime() - 60 * 864e5).toISOString();
    const lineas = ok(await supabase.from('facturas_proveedores_lineas').select('file_id,proveedor,numero_factura,importe_total')
      .eq('forma_pago', 'Efectivo').gte('procesado_en', desde).order('procesado_en', { ascending: false }).limit(500), 'facturas') || [];
    const porArchivo = new Map();
    lineas.forEach(l => {
      const f = porArchivo.get(l.file_id) || { file_id: l.file_id, descripcion: [l.proveedor, l.numero_factura].filter(Boolean).join(' · '), importe: 0 };
      f.importe = r2(f.importe + Number(l.importe_total || 0));
      porArchivo.set(l.file_id, f);
    });
    return porArchivo;
  }

  async function entregas(u) {
    const { cajas } = permisos(u);
    if (!cajas.length) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
    const abiertas = (ok(await supabase.from('caja_entregas').select('id,caja,persona,motivo,importe,usuario,ts').is('cerrada_en', null).order('ts'), 'entregas') || [])
      .filter(e => cajas.includes(e.caja));
    const vinculos = ok(await supabase.from('caja_entregas_facturas').select('entrega_id,file_id,descripcion,importe'), 'facturas de entregas') || [];
    const usadas = new Set(vinculos.map(v => v.file_id).filter(Boolean));
    const libres = [...(await facturasEfectivo()).values()].filter(f => !usadas.has(f.file_id));
    return {
      libres,
      abiertas: abiertas.map(e => {
        const suyas = vinculos.filter(v => String(v.entrega_id) === String(e.id));
        return { ...e, importe: r2(e.importe), facturas: suyas, debe_devolver: r2(e.importe - suyas.reduce((t, v) => t + Number(v.importe), 0)) };
      })
    };
  }

  async function abrirEntrega(u, { caja, persona, motivo, importe }) {
    exigirCaja(u, caja);
    const v = r2(importe), quien = String(persona || '').trim(), para = String(motivo || '').trim();
    if (!quien || !para || !(v > 0)) throw new ErrorCaja('Faltan la persona, para qué es o el importe');
    ok(await supabase.from('caja_entregas').insert({ caja, persona: quien, motivo: para, importe: v, usuario: nombre(u) }), 'entrega');
    await apunte(u, caja, v, `Entregado a ${quien}: ${para}`, 'retirada');
    await historial('caja_entrega', u, { caja, importe: v, desc: `${quien}: ${para}` });
    return { ok: true };
  }

  async function abierta(u, id) {
    const e = (ok(await supabase.from('caja_entregas').select('id,caja,persona,motivo,importe,cerrada_en').eq('id', Number(id)).limit(1), 'entrega') || [])[0];
    if (!e) throw new ErrorCaja('No encuentro esa entrega', 404);
    exigirCaja(u, e.caja);
    if (e.cerrada_en) throw new ErrorCaja('Esa entrega ya está cerrada', 409);
    return e;
  }

  // Con fileId: factura de Proveedores pagada en efectivo. Sin él: ticket suelto.
  async function vincular(u, { entrega, fileId, descripcion, importe }) {
    const e = await abierta(u, entrega);
    let fila;
    if (fileId) {
      const f = (await facturasEfectivo()).get(String(fileId));
      if (!f) throw new ErrorCaja('Esa factura no está como pagada en efectivo', 409);
      const ya = ok(await supabase.from('caja_entregas_facturas').select('id').eq('file_id', String(fileId)).limit(1), 'vínculo') || [];
      if (ya.length) throw new ErrorCaja('Esa factura ya está en una entrega', 409);
      fila = f;
    } else {
      fila = { file_id: null, descripcion: String(descripcion || '').trim(), importe: r2(importe) };
      if (!fila.descripcion || !(fila.importe > 0)) throw new ErrorCaja('Escribe qué es el ticket y su importe');
    }
    ok(await supabase.from('caja_entregas_facturas').insert({ entrega_id: e.id, ...fila, usuario: nombre(u) }), 'vincular factura');
    return { ok: true };
  }

  async function cerrarEntrega(u, { entrega, devuelto }) {
    const e = await abierta(u, entrega);
    const v = r2(devuelto);
    if (v < 0 || v > r2(e.importe)) throw new ErrorCaja('La vuelta no puede ser negativa ni mayor que lo entregado');
    const facturas = ok(await supabase.from('caja_entregas_facturas').select('importe').eq('entrega_id', e.id), 'facturas') || [];
    const gastado = r2(facturas.reduce((t, f) => t + Number(f.importe), 0));
    // Si gastó más de lo entregado y ya se le ha pagado la diferencia, sale de la caja
    const extra = r2(gastado - e.importe);
    ok(await supabase.from('caja_entregas').update({ devuelto: v, cerrada_en: ahora().toISOString(), cerrada_por: nombre(u) }).eq('id', e.id), 'cerrar entrega');
    if (v > 0) await apunte(u, e.caja, -v, `Vuelta de ${e.persona}: ${e.motivo}`, 'entrada');
    if (extra > 0) await apunte(u, e.caja, extra, `Diferencia pagada a ${e.persona}: ${e.motivo}`, 'retirada');
    await historial('caja_entrega_cerrada', u, { caja: e.caja, importe: v, gastado, desc: `${e.persona}: ${e.motivo}` });
    return { ok: true };
  }

  // ── Cobros sin factura: cuando Rentman ya tiene la factura, se apunta el pago solo ──
  let facturando = false;
  async function facturarPendientes() {
    if (facturando) return 0;
    facturando = true;
    let hechos = 0;
    try {
      const pendientes = ok(await supabase.from('caja_cobros_sin_factura').select('*').is('facturado_en', null), 'sin factura') || [];
      for (const c of pendientes) {
        try {
          const facturas = (await rentman.leer('/invoices?project=/projects/' + c.proyecto_id + '&limit=50')) || [];
          const f = facturas.find(x => Number(x.outstanding_balance) > 0.005);
          if (!f) continue;
          const parte = Number(c.importe) >= r2(f.outstanding_balance) - 0.005 && Number(c.importe) <= r2(f.outstanding_balance) + 0.02
            ? Number(f.outstanding_balance) : Math.min(Number(c.importe), Number(f.outstanding_balance));
          const cuando = new Date(c.ts), m = METODOS[c.metodo];
          // Se marca antes de pagar: un pago en Rentman no se puede borrar, mejor no repetirlo nunca
          ok(await supabase.from('caja_cobros_sin_factura').update({ facturado_en: ahora().toISOString(), factura_numero: String(f.number) }).eq('id', c.id), 'marcar facturado');
          let pago;
          try { pago = await rentman.pagar(f.id, { moment: cuando.toISOString(), amount: parte, description: m.nombre }); }
          catch (e) {
            await supabase.from('caja_cobros_sin_factura').update({ facturado_en: null, factura_numero: null }).eq('id', c.id);
            throw e;
          }
          // Con la fecha del cobro real: si esa caja ya se cerró, no vuelve a sumar
          ok(await supabase.from('caja_registros').insert({
            factura_id: String(f.id), pago_id: pago.id, split_idx: 1, metodo_pago: c.metodo, ubicacion: m.caja, tipo: m.tipo,
            importe: r2(parte), cliente: c.cliente, numero: f.number, es_abrebotellas: false, usuario: c.usuario, num_operacion: c.num_operacion || '',
            fecha_pago_raw: raw(cuando), updated_raw: ahora().toISOString(), updated_ts: ahora().toISOString(), sincronizado_en: ahora().toISOString()
          }), 'registro de caja');
          // El apunte provisional deja de contar (si no entró ya en un cierre)
          if (c.retirada_id) ok(await supabase.from('caja_retiradas').delete().eq('id', c.retirada_id).is('cerrada_en', null), 'quitar apunte');
          sincronizar(c.proyecto_id);
          hechos++;
        } catch (e) { console.error('[Caja central] facturar proyecto ' + c.numero_proyecto + ':', e.message); }
      }
    } finally { facturando = false; }
    return hechos;
  }

  // ── Fianzas: pedir → autorizar (María o Sergio) → devuelta ──
  const autoriza = u => ['sergio', 'maria'].includes(String(u.usuario || '').toLowerCase()) && !u.solo_lectura;
  const METODO_DEV = { '0': 'transferencia', '3': 'efectivo-marbella', '4': 'efectivo-monda', '5': 'tpv-monda', '6': 'tpv-marbella', '7': 'tpv-monda' };

  // Lo que se le cobra de la fianza: los costes adicionales del proyecto (rotos, no devuelto…)
  async function calculoFianza(u, numero) {
    const d = await proyecto(u, numero);
    const filas = (await rentman.leer('/costs?project=/projects/' + d.id + '&limit=50')) || [];
    const costes = filas.filter(c => !c.is_template).map(c => ({ concepto: c.name || c.displayname || 'Coste', cantidad: Number(c.quantity) || 0, importe: r2((Number(c.quantity) || 0) * (Number(c.sale_price) || 0)) }))
      .filter(c => c.importe > 0);
    const base = r2(costes.reduce((t, c) => t + c.importe, 0));
    const conIva = r2(base * 1.21);
    return { numero: d.numero, cliente: d.cliente, fianza: d.fianza, costes, base, con_iva: conIva, a_devolver: r2(Math.max(0, d.fianza.importe - conIva)) };
  }

  async function fianzas(u) {
    if (!permisos(u).cajas.length) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
    const lista = ok(await supabase.from('fianza_solicitudes').select('*').eq('estado', 'PENDIENTE').order('fecha_solicitud'), 'fianzas') || [];
    return { retenidas: await retenidas(), puede_autorizar: autoriza(u), solicitudes: lista.map(s => ({ id: s.id, numero: s.numero_proyecto, cliente: s.cliente, importe: r2(s.importe), metodo: s.metodo_devolucion || s.metodo, notas: s.notas, por: s.solicitado_por, autorizada: !s.requiere_autorizacion || !!s.autorizada_en })) };
  }

  async function pedirFianza(u, { numero, importe, metodo, notas }) {
    const d = await proyecto(u, numero);
    if (d.fianza.estado !== '1' || !(d.fianza.importe > 0)) throw new ErrorCaja('Ese proyecto no tiene una fianza pagada pendiente de devolver', 409);
    const v = r2(importe), texto = String(notas || '').trim();
    if (v < 0 || v > d.fianza.importe) throw new ErrorCaja('Se puede devolver entre 0 y ' + d.fianza.importe.toFixed(2) + ' €');
    if (v < d.fianza.importe && !texto) throw new ErrorCaja('Si nos quedamos una parte, escribe el motivo');
    if (!METODOS[metodo]) throw new ErrorCaja('Elige cómo se devuelve');
    const { error } = await supabase.from('fianza_solicitudes').insert({
      id: 'SOL-' + ahora().getTime(), proyecto_id: d.id, numero_proyecto: String(d.numero), cliente: d.cliente, importe: v,
      metodo: METODOS[metodo].nombre, metodo_devolucion: METODOS[metodo].nombre, // Efectivo y TPV no necesitan autorización (Sergio, 29 dic 2026)
      requiere_autorizacion: METODOS[metodo].tipo === 'transferencia', solicitado_por: nombre(u), notas: texto || null
    });
    if (error) throw new ErrorCaja(error.code === '23505' ? 'Ya hay una devolución pedida para ese proyecto' : error.message, 409);
    return { ok: true };
  }

  async function solicitud(id) {
    const s = (ok(await supabase.from('fianza_solicitudes').select('*').eq('id', String(id)).limit(1), 'fianza') || [])[0];
    if (!s || s.estado !== 'PENDIENTE') throw new ErrorCaja('Esa devolución ya no está pendiente', 409);
    return s;
  }

  async function autorizarFianza(u, { id }) {
    if (!autoriza(u)) throw new ErrorCaja('Solo María o Sergio autorizan', 403);
    const s = await solicitud(id);
    ok(await supabase.from('fianza_solicitudes').update({ autorizada_en: ahora().toISOString(), autorizada_por: nombre(u) }).eq('id', s.id), 'autorizar');
    return { ok: true };
  }

  async function devolverFianza(u, { id, operacion }) {
    const s = await solicitud(id);
    if (s.requiere_autorizacion && !s.autorizada_en) throw new ErrorCaja('Falta que María o Sergio la autoricen', 409);
    const nombreMetodo = s.metodo_devolucion || s.metodo;
    const metodo = Object.keys(METODOS).find(k => METODOS[k].nombre === nombreMetodo)
      || (/transfer/i.test(nombreMetodo || '') ? 'transferencia' : Object.values(METODO_DEV).find(k => METODOS[k].nombre === nombreMetodo));
    if (!metodo || !permisos(u).metodos.includes(metodo)) throw new ErrorCaja('No puedes devolver con esa forma de pago', 403);
    const m = METODOS[metodo], v = r2(s.importe);
    const op = m.tipo === 'tpv' ? String(operacion || '').trim() : '';
    if (m.tipo === 'tpv' && v > 0 && !op) throw new ErrorCaja('Escribe el número de operación del TPV');
    await rentman.fianza(Number(s.proyecto_id), { custom_5: '2', custom_6: v, ...(op ? { custom_15: op } : {}) });
    ok(await supabase.from('fianza_solicitudes').update({ estado: 'DEVUELTA', fecha_devolucion: ahora().toISOString(), devuelta_por: nombre(u) }).eq('id', s.id), 'devolver');
    if (m.tipo === 'efectivo' && v > 0) await apunte(u, m.caja, v, `Devolución fianza proyecto ${s.numero_proyecto} · ${s.cliente || ''}`, 'retirada');
    const tpv = {};
    if (m.tipo !== 'efectivo' && v > 0) tpv.devolucion = await apunteTpv(u, { caja: m.caja, concepto: 'devolucion', numero_proyecto: String(s.numero_proyecto), cliente: s.cliente, importe: -v, num_operacion: op });
    await historial('fianza_devuelta', u, { numero: s.numero_proyecto, cliente: s.cliente, importe: v, metodo_pago: metodo, num_operacion: op || undefined });
    sincronizar(Number(s.proyecto_id));
    return { ok: true, tpv };
  }

  // ── Fianza retenida: lo que nos quedamos y aún no ha pagado una factura ──
  const RETENIDAS_DESDE = '2026-12-29'; // las anteriores se gestionaron en la Caja antigua
  async function retenidas() {
    const hechas = (ok(await supabase.from('fianza_solicitudes').select('proyecto_id,numero_proyecto,cliente,importe,fecha_devolucion').eq('estado', 'DEVUELTA'), 'devueltas') || [])
      .filter(s => String(s.fecha_devolucion || '') >= RETENIDAS_DESDE);
    if (!hechas.length) return [];
    const ids = [...new Set(hechas.map(s => Number(s.proyecto_id)))];
    const proyectos = new Map((await enBloques('proyectos', 'id,importe_fianza,forma_pago_fianza_id', 'id', ids)).map(x => [String(x.id), x]));
    const facturas = await enBloques('facturas', 'factura_id,proyecto_id', 'proyecto_id', ids);
    const deProyecto = new Map(facturas.map(f => [String(f.factura_id), String(f.proyecto_id)]));
    const aplicadas = (await enBloques('caja_registros', 'factura_id,metodo_pago,importe', 'factura_id', facturas.map(f => String(f.factura_id))))
      .filter(r => String(r.metodo_pago).startsWith('fianza-'));
    return hechas.map(s => {
      const pr = proyectos.get(String(s.proyecto_id)) || {};
      const aplicado = aplicadas.filter(r => deProyecto.get(String(r.factura_id)) === String(s.proyecto_id)).reduce((t, r) => t + Number(r.importe), 0);
      const metodo = METODO_DEV[String(pr.forma_pago_fianza_id ?? '0')] || 'transferencia';
      return { numero: String(s.numero_proyecto), cliente: s.cliente || '', metodo, forma: METODOS[metodo].nombre, importe: r2(Number(pr.importe_fianza || 0) - Number(s.importe) - aplicado) };
    }).filter(x => x.importe > 0.005);
  }

  const aplicando = new Set();
  async function pagarConFianza(u, { numero }) {
    if (!permisos(u).cajas.length) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
    if (aplicando.has(String(numero))) throw new ErrorCaja('Se está apuntando ahora mismo', 409);
    aplicando.add(String(numero));
    try {
      const r = (await retenidas()).find(x => x.numero === String(numero));
      if (!r) throw new ErrorCaja('Ese proyecto no tiene fianza retenida pendiente', 409);
      const d = await proyecto(u, numero);
      if (!d.facturas.length) throw new ErrorCaja('Aún no hay factura pendiente en Rentman', 409);
      const m = METODOS[r.metodo], momento = ahora(), registro = 'fianza-' + r.metodo;
      let resto = r.importe;
      for (const f of d.facturas) {
        if (resto <= 0.005) break;
        const parte = resto >= r2(f.pendiente) - 0.005 ? f.pendiente : resto;
        const pago = await rentman.pagar(f.id, { moment: momento.toISOString(), amount: parte, description: 'Fianza ' + m.nombre });
        resto = r2(resto - parte);
        ok(await supabase.from('caja_registros').insert({
          factura_id: String(f.id), pago_id: pago.id, split_idx: 1, metodo_pago: registro, ubicacion: m.caja, tipo: m.tipo,
          importe: r2(parte), cliente: d.cliente, numero: f.numero, es_abrebotellas: false, usuario: nombre(u), num_operacion: '',
          fecha_pago_raw: raw(momento), updated_raw: momento.toISOString(), updated_ts: momento.toISOString(), sincronizado_en: momento.toISOString()
        }), `Pagado en Rentman, pero no se ha guardado en Caja (factura ${f.numero})`);
      }
      const usado = r2(r.importe - resto);
      // Si la fianza se cobró en la Caja antigua, ese efectivo no estaba sumado en el saldo
      if (m.tipo === 'efectivo') {
        const ya = ok(await supabase.from('caja_retiradas').select('descripcion').eq('caja', m.caja).eq('tipo', 'fianza'), 'apuntes') || [];
        if (!ya.some(a => String(a.descripcion).startsWith(`Fianza proyecto ${d.numero} ·`))) await apunte(u, m.caja, -usado, `Fianza proyecto ${d.numero} · retenida`, 'entrada');
      }
      await historial('fianza_aplicada', u, { numero: d.numero, cliente: d.cliente, importe: usado, metodo_pago: registro });
      sincronizar(d.id);
      return { ok: true, importe: usado };
    } finally { aplicando.delete(String(numero)); }
  }

  // ── Listado de fianzas (la copia de Rentman que mantiene Central) ──
  // Una fianza cobrada está «por devolver» solo cuando Rentman da el proyecto por realizado
  const TERMINADOS = ['ejecucion realizada', 'returned', 'controlado', 'redondeado'];
  const terminado = x => TERMINADOS.includes(String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim());
  async function listaFianzas(u) {
    if (!permisos(u).cajas.length) throw new ErrorCaja('No tienes ninguna caja asignada', 403);
    const filas = await todas(() => supabase.from('proyectos')
      .select('id,numero,cliente,estado,cancelado,es_abrebotellas,importe_fianza,estado_fianza_id,forma_pago_fianza_id,importe_devuelto_fianza')
      .gt('importe_fianza', 0).order('numero', { ascending: false }));
    const forma = Object.fromEntries(Object.values(METODOS).map(m => [m.fianza, m.nombre]));
    Object.assign(forma, { 3: 'Efectivo Marbella', 4: 'Efectivo Monda', 5: 'TPV' });
    return { lista: filas.filter(x => !x.cancelado && !x.es_abrebotellas && !['pending', 'concept', 'inquiry'].includes(String(x.estado || '').toLowerCase()))
      .map(x => { const e = String(x.estado_fianza_id ?? '0'); return { numero: String(x.numero), cliente: x.cliente || '', importe: r2(x.importe_fianza), estado: e === '1' ? (terminado(x.estado) ? '1' : 'curso') : e === '2' ? e : '0',
        forma: e === '0' ? '' : forma[String(x.forma_pago_fianza_id ?? '0')] || '', devuelto: r2(x.importe_devuelto_fianza) }; }) };
  }

  // ── Correcciones: siempre con motivo y quedando quién, qué y cuándo ──
  const AUTOMATICOS = /^(Entrega a Ana|Sobra en|Falta en|Entregado a|Devolución fianza|Fianza proyecto|Cobro proyecto|Vuelta)/;
  const exigirAnular = u => { if (!permisos(u).anular) throw new ErrorCaja('Solo Sergio puede anular', 403); };
  const exigirCorregir = u => { const p = permisos(u); if (!p.corregir) throw new ErrorCaja('Solo Sergio puede corregir', 403); return p; };
  async function yaEntregadas() {
    return new Set((ok(await supabase.from('caja_sobres').select('claves').eq('estado', 'cerrado'), 'sobres') || []).flatMap(h => h.claves || []));
  }

  async function correcciones(u) {
    const p = exigirCorregir(u);
    const desde = new Date(ahora().getTime() - 30 * 864e5), dia = diaMadrid(desde);
    const [apuntes, registros, nc, sin, log] = await Promise.all([
      todas(() => supabase.from('caja_retiradas').select('id,caja,es_nc,importe,descripcion,usuario,ts').is('cerrada_en', null).gte('ts', desde.toISOString()).order('id')),
      todas(() => supabase.from('caja_registros').select('pago_id,split_idx,metodo_pago,ubicacion,importe,numero,cliente,usuario,fecha_pago_raw').eq('es_abrebotellas', false).gte('fecha_pago_ts', desde.toISOString()).order('pago_id')),
      todas(() => supabase.from('caja_nc_formulario').select('id_unico,fecha,numero_proyecto,cliente,importe,metodo,registrado_por').is('eliminado_en', null).gte('fecha', dia).order('id_unico')),
      supabase.from('caja_cobros_sin_factura').select('id,caja,numero_proyecto,cliente,importe,metodo,usuario,ts').is('facturado_en', null),
      supabase.from('caja_historial').select('accion,usuario,datos,ts').in('accion', ['correccion_anular', 'correccion_forma', 'fianza_solicitud_anulada']).order('ts', { ascending: false }).limit(100)
    ]);
    const suya = caja => caja ? p.cajas.includes(caja) : p.metodos.includes('transferencia');
    const filas = [];
    for (const a of apuntes) if (suya(a.caja) && !AUTOMATICOS.test(a.descripcion || '')) filas.push({ tipo: 'apunte', id: a.id, dia: diaMadrid(new Date(a.ts)), que: `${a.importe < 0 ? 'Entrada' : 'Salida'}${a.es_nc ? ' PNC' : ''}: ${a.descripcion || ''}`, caja: a.caja, quien: a.usuario || '', importe: r2(-a.importe) });
    for (const r of registros) {
      const m = METODOS[r.metodo_pago];
      if (m && suya(m.caja)) filas.push({ tipo: 'forma', id: r.pago_id, dia: diaDeRaw(r.fecha_pago_raw), que: `Factura ${r.numero || ''} · ${r.cliente || ''}`, caja: m.caja, metodo: r.metodo_pago, quien: r.usuario || '', importe: r2(r.importe) });
    }
    for (const c of nc) {
      const caja = c.metodo === 'Efectivo Monda' ? 'monda' : c.metodo === 'Efectivo Marbella' ? 'marbella' : null;
      if (caja && suya(caja)) filas.push({ tipo: 'pnc', id: c.id_unico, dia: c.fecha, que: `Cobro PNC ${c.numero_proyecto || ''} · ${c.cliente || ''}`, caja, quien: c.registrado_por || '', importe: r2(c.importe) });
    }
    for (const c of ok(sin, 'sin factura') || []) if (suya(c.caja)) filas.push({ tipo: 'sinfactura', id: c.id, dia: diaMadrid(new Date(c.ts)), que: `Cobro sin factura ${c.numero_proyecto} · ${c.cliente || ''}`, caja: c.caja, quien: c.usuario || '', importe: r2(c.importe) });
    return { puede_anular: p.anular, filas: filas.sort((a, b) => String(b.dia).localeCompare(String(a.dia))),
      registro: (ok(log, 'registro') || []).map(h => ({ cuando: raw(new Date(h.ts)), quien: h.usuario || '', ...(h.datos || {}) })) };
  }

  async function corregir(u, { tipo, id, motivo, metodo, operacion }) {
    const p = exigirCorregir(u), porque = String(motivo || '').trim();
    if (!porque) throw new ErrorCaja('Escribe el motivo de la corrección');
    if (tipo !== 'forma') exigirAnular(u);
    const suya = caja => { if (!(caja ? p.cajas.includes(caja) : p.metodos.includes('transferencia'))) throw new ErrorCaja('No tienes permiso para esa caja', 403); };
    const uno = async (tabla, campo, valor) => (ok(await supabase.from(tabla).select('*').eq(campo, valor).limit(1), tabla) || [])[0];
    const apuntar = (accion, datos) => historial(accion, u, { ...datos, motivo: porque });
    const anularApunte = async a => ok(await supabase.from('caja_retiradas').update({ cerrada_en: ahora().toISOString(), cerrada_por: 'Anulado · ' + nombre(u) }).eq('id', a), 'anular');

    if (tipo === 'apunte') {
      const a = await uno('caja_retiradas', 'id', id);
      if (!a || a.cerrada_en) throw new ErrorCaja('Ese movimiento ya no se puede anular', 409);
      suya(a.caja);
      if (AUTOMATICOS.test(a.descripcion || '')) throw new ErrorCaja('Ese apunte lo genera la caja y no se anula a mano', 409);
      await anularApunte(a.id);
      await apuntar('correccion_anular', { que: a.descripcion, caja: a.caja, importe: r2(-a.importe) });
    } else if (tipo === 'pnc') {
      const c = await uno('caja_nc_formulario', 'id_unico', id);
      if (!c || c.eliminado_en) throw new ErrorCaja('Ese cobro ya no está', 409);
      suya(c.metodo === 'Efectivo Monda' ? 'monda' : 'marbella');
      if ((await yaEntregadas()).has('nc:' + id) || (await confirmadosNC([String(id)])).size) throw new ErrorCaja('Ese cobro ya se entregó: no se puede anular', 409);
      ok(await supabase.from('caja_nc_formulario').update({ eliminado_en: ahora().toISOString(), eliminado_por: nombre(u) + ' (anulado)' }).eq('id_unico', id), 'anular');
      await apuntar('correccion_anular', { que: `Cobro PNC ${c.numero_proyecto || ''} · ${c.cliente || ''}`, importe: r2(c.importe) });
    } else if (tipo === 'sinfactura') {
      const c = await uno('caja_cobros_sin_factura', 'id', id);
      if (!c || c.facturado_en) throw new ErrorCaja('Ese cobro ya está facturado', 409);
      suya(c.caja);
      ok(await supabase.from('caja_cobros_sin_factura').delete().eq('id', c.id), 'anular');
      if (c.retirada_id) await anularApunte(c.retirada_id);
      await apuntar('correccion_anular', { que: `Cobro sin factura ${c.numero_proyecto} · ${c.cliente || ''}`, importe: r2(c.importe) });
    } else if (tipo === 'forma') {
      const actuales = ok(await supabase.from('caja_registros').select('*').eq('pago_id', Number(id)), 'registro') || [];
      if (actuales.length !== 1) throw new ErrorCaja('Ese cobro está partido en varias formas o ya no está', 409);
      const r = actuales[0], antes = METODOS[r.metodo_pago], m = METODOS[metodo];
      if (!antes || !m || !p.metodos.includes(metodo)) throw new ErrorCaja('Forma de pago no válida', 403);
      suya(antes.caja);
      const op = m.tipo === 'tpv' ? String(operacion || '').trim() : '';
      if (m.tipo === 'tpv' && !op) throw new ErrorCaja('Escribe el número de operación del TPV');
      if ((await yaEntregadas()).has(claveRegistro(r)) || (await uno('caja_efectivo_recibido', 'clave', claveRegistro(r)))) throw new ErrorCaja('Ese efectivo ya se entregó: no se puede cambiar', 409);
      const holded = ok(await supabase.from('holded_sync_cobros').select('estado').eq('pago_id', Number(id)).eq('estado', 'enviado').limit(1), 'Holded') || [];
      if (holded.length) throw new ErrorCaja('Ese cobro ya está en Holded: hay que corregirlo también allí', 409);
      ok(await supabase.from('caja_registros').update({ metodo_pago: metodo, ubicacion: m.caja, tipo: m.tipo, num_operacion: op }).eq('pago_id', Number(id)), 'cambiar');
      // La línea del banco que se apuntó al cobrar ya no vale
      if (antes.tipo !== 'efectivo') {
        const factura = await uno('facturas', 'factura_id', Number(r.factura_id)), proyecto = factura && await uno('proyectos', 'id', factura.proyecto_id);
        const lineas = proyecto ? ok(await supabase.from('caja_tpv').select('id,ts,caja,concepto').eq('numero_proyecto', String(proyecto.numero)).eq('concepto', 'cobro'), 'banco') || [] : [];
        for (const l of lineas.filter(l => (l.caja ?? null) === antes.caja && diaMadrid(new Date(l.ts)) === diaDeRaw(r.fecha_pago_raw))) ok(await supabase.from('caja_tpv').delete().eq('id', l.id), 'banco');
      }
      await apuntar('correccion_forma', { que: `Factura ${r.numero || ''} · ${r.cliente || ''}`, importe: r2(r.importe), antes: antes.nombre, despues: m.nombre });
    } else throw new ErrorCaja('No sé qué corregir');
    return { ok: true };
  }

  async function anularSolicitud(u, { id, motivo }) {
    exigirAnular(u);
    const porque = String(motivo || '').trim();
    if (!porque) throw new ErrorCaja('Escribe el motivo de la anulación');
    const s = await solicitud(id);
    ok(await supabase.from('fianza_solicitudes').delete().eq('id', s.id), 'anular');
    await historial('fianza_solicitud_anulada', u, { que: `Devolución de fianza ${s.numero_proyecto} · ${s.cliente || ''}`, importe: r2(s.importe), motivo: porque });
    return { ok: true };
  }

  return { pagarConFianza, listaFianzas, correcciones, corregir, anularSolicitud, sobres, guardarSobres, cerrarSobres, historico, archivo, recibirEntrega, verificarEntrega, transferencias, confirmarEntrega, calculoFianza, facturarPendientes, fianzas, pedirFianza, autorizarFianza, devolverFianza, estado, proyecto, cobrar, movimiento, entregas, abrirEntrega, vincular, cerrarEntrega };
}

function registrar(app, { requiereLogin, ...deps }) {
  const caja = crear(deps);
  const ruta = fn => async (req, res) => {
    try { res.json(await fn(req.session.usuario, req)); }
    catch (e) { if (!e.status) console.error('[Caja central]', e.message); res.status(e.status || 500).json({ error: e.message }); }
  };
  app.get('/api/caja-central/sobres', requiereLogin, ruta((u, req) => caja.sobres(u, req.query)));
  app.post('/api/caja-central/sobres', requiereLogin, ruta((u, req) => caja.guardarSobres(u, req.body || {})));
  app.post('/api/caja-central/sobres/cerrar', requiereLogin, ruta((u, req) => caja.cerrarSobres(u, req.body || {})));
  app.get('/api/caja-central/historico', requiereLogin, ruta(u => caja.historico(u)));
  app.get('/api/caja-central/archivo', requiereLogin, ruta((u, req) => caja.archivo(u, req.query)));
  app.post('/api/caja-central/historico/verificar', requiereLogin, ruta((u, req) => caja.verificarEntrega(u, req.body || {})));
  app.post('/api/caja-central/historico/confirmar', requiereLogin, ruta((u, req) => caja.confirmarEntrega(u, req.body || {})));
  app.post('/api/caja-central/historico/recibir', requiereLogin, ruta((u, req) => caja.recibirEntrega(u, req.body || {})));
  app.get('/api/caja-central/transferencias', requiereLogin, ruta(u => caja.transferencias(u)));
  app.get('/api/caja-central/fianzas/lista', requiereLogin, ruta(u => caja.listaFianzas(u)));
  app.post('/api/caja-central/fianzas/pagar', requiereLogin, ruta((u, req) => caja.pagarConFianza(u, req.body || {})));
  app.post('/api/caja-central/fianzas/anular', requiereLogin, ruta((u, req) => caja.anularSolicitud(u, req.body || {})));
  app.get('/api/caja-central/correcciones', requiereLogin, ruta(u => caja.correcciones(u)));
  app.post('/api/caja-central/correcciones', requiereLogin, ruta((u, req) => caja.corregir(u, req.body || {})));
  app.get('/api/caja-central/estado', requiereLogin, ruta((u, req) => caja.estado(u, req.query.caja, req.query.pnc === '1')));
  app.get('/api/caja-central/proyecto/:numero', requiereLogin, ruta((u, req) => caja.proyecto(u, req.params.numero)));
  app.post('/api/caja-central/cobrar', requiereLogin, ruta((u, req) => caja.cobrar(u, req.body || {})));
  app.get('/api/caja-central/fianzas', requiereLogin, ruta(u => caja.fianzas(u)));
  app.get('/api/caja-central/fianzas/calculo/:numero', requiereLogin, ruta((u, req) => caja.calculoFianza(u, req.params.numero)));
  app.post('/api/caja-central/fianzas', requiereLogin, ruta((u, req) => caja.pedirFianza(u, req.body || {})));
  app.post('/api/caja-central/fianzas/autorizar', requiereLogin, ruta((u, req) => caja.autorizarFianza(u, req.body || {})));
  app.post('/api/caja-central/fianzas/devolver', requiereLogin, ruta((u, req) => caja.devolverFianza(u, req.body || {})));
  // Cada 5 minutos: cobros sin factura que ya la tengan
  setInterval(() => caja.facturarPendientes().catch(e => console.error('[Caja central]', e.message)), 5 * 60 * 1000).unref();
  app.get('/api/caja-central/entregas', requiereLogin, ruta(u => caja.entregas(u)));
  app.post('/api/caja-central/entregas', requiereLogin, ruta((u, req) => caja.abrirEntrega(u, req.body || {})));
  app.post('/api/caja-central/entregas/factura', requiereLogin, ruta((u, req) => caja.vincular(u, req.body || {})));
  app.post('/api/caja-central/entregas/cerrar', requiereLogin, ruta((u, req) => caja.cerrarEntrega(u, req.body || {})));
  app.post('/api/caja-central/movimiento', requiereLogin, ruta((u, req) => caja.movimiento(u, req.body || {})));
}

// Escrituras en Rentman
function escritorRentman(leer, fetch = require('node-fetch')) {
  async function enviar(method, ruta, body) {
    const resp = await fetch('https://api.rentman.net' + ruta, { method, headers: { Authorization: 'Bearer ' + process.env.RENTMAN_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 20000 });
    if (!resp.ok) throw new ErrorCaja(`Rentman no lo ha guardado (${resp.status})`, 502);
    return (await resp.json()).data;
  }
  return { leer: r => leer(r, { opcional: true }), pagar: (id, cuerpo) => enviar('POST', `/invoices/${id}/payments`, cuerpo), fianza: (id, custom) => enviar('PATCH', `/projects/${id}`, { custom }) };
}

module.exports = { crear, registrar, permisos, escritorRentman, METODOS, ErrorCaja };
