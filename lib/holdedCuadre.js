// Cuadre con Holded (24 dic 2026, Holded → Hoy): cuántas facturas de venta,
// cobros y gastos hay en ORUM Central desde la fecha de corte, cuántos están
// en Holded y cuáles faltan, en total y por meses. Lo que está en Holded sale
// del registro de envíos (holded_sync_*); comprobarEnHolded() lo contrasta con
// los documentos que hay de verdad en Holded. Solo lectura.
const cent = n => Math.round((Number(n) || 0) * 100);

// `lineas`: [{ fecha, importe, dentro, importe_holded?, ... }]
function bloque(lineas) {
  const nuevo = () => ({ total: 0, dentro: 0, importe_total: 0, importe_dentro: 0 });
  const t = nuevo(), meses = {};
  lineas.forEach(l => {
    const mes = String(l.fecha || '').slice(0, 7) || 'sin fecha';
    [t, meses[mes] = meses[mes] || nuevo()].forEach(x => {
      x.total++; x.importe_total += cent(l.importe);
      if (l.dentro) { x.dentro++; x.importe_dentro += cent(l.importe_holded != null ? l.importe_holded : l.importe); }
    });
  });
  const euros = x => ({ ...x, importe_total: x.importe_total / 100, importe_dentro: x.importe_dentro / 100 });
  return {
    ...euros(t),
    meses: Object.fromEntries(Object.entries(meses).map(([m, x]) => [m, euros(x)])),
    faltan: lineas.filter(l => !l.dentro)
      .map(({ dentro, importe_holded, ...l }) => l)
      .sort((a, b) => (a.sola ? 1 : 0) - (b.sola ? 1 : 0) || String(a.fecha || '').localeCompare(String(b.fecha || '')))
  };
}

// `hasta`: último día que entra en la importación automática (ayer).
function cuadrar({ facturas, sync, cobros, gastos, compras, hasta }) {
  const enHolded = n => !!sync[String(n)] && sync[String(n)].estado === 'aprobada';
  const espera = fecha => fecha > hasta ? 'De hoy: entra esta noche' : 'Entra en la próxima importación';
  const cliente = {};
  facturas.forEach(f => { cliente[String(f.numero)] = f.cliente || ''; });

  const ventas = facturas.map(f => {
    const s = sync[String(f.numero)], signo = Number(f.importe_con_iva) < 0 ? -1 : 1; // las rectificativas van en positivo a Holded
    const holded = s && (s.total_holded != null ? s.total_holded : s.total_enviado);
    return {
      numero: f.numero, nombre: f.cliente || '', fecha: f.fecha, importe: f.importe_con_iva,
      dentro: enHolded(f.numero), importe_holded: holded == null ? null : signo * Math.abs(holded), sola: !s,
      motivo: !s ? espera(f.fecha) : s.error || (s.estado === 'borrador' ? 'Creada en borrador, falta aprobarla' : 'No ha podido entrar')
    };
  });

  const pagos = cobros.filter(c => cent(c.importe) !== 0).map(c => {
    const sinFactura = !enHolded(c.numero_factura), sola = c.estado === 'listo' && !sinFactura;
    const motivo = c.estado === 'sin_clasificar' ? 'Falta decir cómo pagaron'
      : c.estado === 'listo' ? (sinFactura ? 'Su factura todavía no está en Holded' : espera(c.fecha))
        : c.estado === 'sin_cuenta' ? 'Fianza o compensación: se apunta a mano en Holded' : c.motivo || 'No ha podido entrar';
    return { numero: c.numero_factura, nombre: cliente[String(c.numero_factura)] || '', fecha: c.fecha, importe: c.importe, dentro: ['enviado', 'modificado'].includes(c.estado), sola, motivo };
  });

  const porFichero = {};
  compras.forEach(c => { porFichero[c.file_id] = c; });
  const MOTIVO = { por_aprobar: 'Por aprobar', pendiente_pago: 'Falta la forma de pago' };
  const compra = gastos.map(g => {
    const c = porFichero[g.fileId], signo = Number(g.neto) < 0 ? -1 : 1; // los abonos van en positivo a Holded
    return {
      file_id: g.fileId, numero: (c && c.numero) || g.numero, nombre: g.proveedor, fecha: g.fecha, importe: g.neto,
      dentro: !!(c && c.holded_purchase_id), importe_holded: c && c.total != null ? signo * Math.abs(c.total) : null, sola: !c,
      motivo: !c ? 'Aún no se ha traído: «Importar ahora» en Gastos' : MOTIVO[c.estado] || c.error || 'Bloqueada'
    };
  });
  return { ventas: bloque(ventas), cobros: bloque(pagos), gastos: bloque(compra) };
}

// Documentos que ORUM Central da por enviados y ya no existen en Holded.
// `listar(ruta)` da los que hay; antes de decir que falta uno se pregunta por él
// (solo un 404 lo confirma), por si el listado de Holded no lo trae todo.
const RUTAS = { F: '/invoices', C: '/credit-notes', compra: '/purchases', abono: '/purchase-refunds' };
const MAX_DUDOSOS = 60;
async function comprobarEnHolded(documentos, { listar, existe }) {
  const res = { comprobados: 0, no_estan: [], sin_comprobar: 0 };
  for (const [tipo, ruta] of Object.entries(RUTAS)) {
    const mios = documentos.filter(d => d.tipo === tipo);
    if (!mios.length) continue;
    const hay = new Set((await listar(ruta)).map(d => String(d.id)));
    const dudosos = mios.filter(d => !hay.has(String(d.id)));
    res.comprobados += mios.length - dudosos.length;
    for (const d of dudosos.slice(0, MAX_DUDOSOS)) {
      const si = await existe(`${ruta}/${d.id}`);
      if (si === true) res.comprobados++; else if (si === false) res.no_estan.push(d); else res.sin_comprobar++;
    }
    res.sin_comprobar += Math.max(0, dudosos.length - MAX_DUDOSOS);
  }
  return res;
}

function crear(supabase, h, comprasLib) {
  async function compras() {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase.from('holded_sync_compras').select('file_id,proveedor,numero,fecha,total,estado,error,holded_purchase_id,abono:extraccion->es_rectificativa').order('file_id').range(desde, desde + 999);
      if (error) throw error;
      filas.push(...(data || []));
      if (!data || data.length < 1000) return filas;
    }
  }
  async function cuadre() {
    const [facturas, sync, gastos, filas] = await Promise.all([h.facturasDesdeCorte(null), h.filasSync(), comprasLib.facturasDesdeCorte(), compras()]);
    const cobros = await h.clasificarCobros(await h.pagosDeFacturas(facturas.map(f => f.numero)));
    return { fecha_corte: h.FECHA_CORTE, ...cuadrar({ facturas, sync, cobros, gastos, compras: filas, hasta: h.ayerMadrid() }) };
  }
  async function comprobar() {
    const [sync, filas] = await Promise.all([h.filasSync(), compras()]);
    const docs = Object.values(sync).filter(s => s.estado === 'aprobada' && s.holded_invoice_id)
      .map(s => ({ tipo: s.tipo === 'C' ? 'C' : 'F', id: s.holded_invoice_id, numero: s.numero, nombre: 'Venta' }))
      .concat(filas.filter(c => c.holded_purchase_id).map(c => ({ tipo: c.abono === true ? 'abono' : 'compra', id: c.holded_purchase_id, numero: c.numero, nombre: c.proveedor })));
    return comprobarEnHolded(docs, {
      listar: ruta => h.listarPaginado(ruta, 400),
      existe: async ruta => {
        try { await h.holded('GET', ruta); return true; } catch (e) { return / devolvió 404/.test(e.message) ? false : null; }
      }
    });
  }
  return { cuadre, comprobar };
}

module.exports = { crear, cuadrar, comprobarEnHolded };
