// Lo de antes del corte que se cobra o se paga después (28 dic 2026, Sergio).
// Las facturas de 2026 no pasan a Holded: lo que quedó pendiente está en el
// asiento de apertura, en la cuenta de cada cliente (430) o proveedor (400/410).
// Cuando se cobran o pagan en 2027 se apunta un asiento contra ese saldo:
//   cobro:  tesorería D / 430 del cliente H      (al revés si se devuelve)
//   pago:   400/410 del proveedor D / tesorería H (al revés si es un abono)
// Solo se apunta si el saldo de esa cuenta lo cubre: mientras no esté el asiento
// de apertura no sale nada, y no se cobra dos veces la misma deuda.
//
// Holded no detecta un asiento repetido, así que el registro se reserva antes de
// enviarlo ('enviando'). Si Holded no contesta se queda así y NO se reintenta:
// hay que mirar el libro diario.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const eur = n => r2(n).toFixed(2).replace('.', ',') + ' €';
const GENERICAS = [43000000, 40000000, 41000000];

const LADOS = {
  cliente: { ficha: 'client_record', quien: 'El cliente', saldo: c => r2(c.debit - c.credit) },
  proveedor: { ficha: 'supplier_record', quien: 'El proveedor', saldo: c => r2(c.credit - c.debit) }
};

function crear({ supabase, holded, rentman, buscarContactoHolded, numHolded, resolverEmpresa, clasificarCobros, fechaFila, TESORERIAS, FECHA_CORTE }) {
  // Saldo de cada cuenta en Holded. Se lee una vez por tanda y se va restando.
  async function leerSaldos() {
    const d = await holded('GET', '/accounting-accounts?include_empty=true');
    const saldos = {};
    ((d && (d.items || d.data || d)) || []).forEach(c => { saldos[Number(c.number || c.num)] = { debit: numHolded(c.debit || 0), credit: numHolded(c.credit || 0) }; });
    return saldos;
  }

  // Monta el asiento y comprueba que se puede apuntar. `importe` > 0 reduce la
  // deuda; < 0 es una devolución. Devuelve { motivo } o { cuerpo, aplicar }.
  async function prepararAsiento({ lado, nif, importe, metodo, fecha, texto }, saldos) {
    const L = LADOS[lado], total = r2(Math.abs(importe));
    if (!fecha || fecha <= FECHA_CORTE) return { motivo: `Con fecha ${fecha || 'vacía'} no se puede apuntar: solo se envía lo posterior al ${FECHA_CORTE}` };
    if (!total) return { motivo: 'Importe a 0 €' };
    if (!nif) return { motivo: `${L.quien} no tiene NIF` };
    const t = TESORERIAS[metodo], emp = await resolverEmpresa();
    const tesoreria = t && [t.cuenta, t.respaldo].find(n => n && emp.idPorCuenta[n]);
    if (!tesoreria) return { motivo: `Falta en Holded la cuenta de "${metodo}"` };
    let contacto = await buscarContactoHolded(nif);
    if (!contacto) return { motivo: `${L.quien} no está en Holded (NIF ${nif}): falta en los saldos iniciales` };
    if (!contacto[L.ficha]) { const c = await holded('GET', `/contacts/${contacto.id}`); contacto = (c && (c.data || c)) || contacto; }
    const ficha = contacto[L.ficha], cuenta = Number(ficha && typeof ficha === 'object' ? ficha.num : ficha);
    if (!cuenta || GENERICAS.includes(cuenta)) return { motivo: `${L.quien} no tiene cuenta contable propia en Holded` };
    const s = saldos[cuenta] || { debit: 0, credit: 0 }, saldo = L.saldo(s);
    if (importe > 0 ? saldo < total - 0.02 : saldo > -total + 0.02) {
      return { motivo: `El saldo en Holded (${eur(saldo)}, cuenta ${cuenta}) no cubre ${eur(importe)}: revisa el saldo inicial` };
    }
    // Un cobro va al haber de la 430; un pago, al debe de la 400.
    const alHaber = (lado === 'cliente') === (importe > 0);
    const linea = (account, haber) => ({ account, debit: (haber ? 0 : total).toFixed(2), credit: (haber ? total : 0).toFixed(2), description: texto });
    return {
      cuerpo: { date: fecha, notes: texto, contact_id: contacto.id, lines: [linea(tesoreria, !alHaber), linea(cuenta, alHaber)] },
      aplicar: () => { const x = saldos[cuenta] = { ...s }; x[alHaber ? 'credit' : 'debit'] += total; }
    };
  }

  // Envía un asiento ya preparado. `apuntar(campos)` guarda el registro y lanza si no puede.
  async function enviar(asiento, apuntar) {
    await apuntar({ estado: 'enviando', error: null, respuesta: null });
    let resp;
    try { resp = await holded('POST', '/ledger-entries', asiento.cuerpo); }
    catch (e) {
      // Con respuesta de Holded: rechazado, se puede repetir. Sin ella: no se sabe si entró.
      if (e.respuesta === undefined) return { ok: false, motivo: `Holded no ha contestado: comprueba en el libro diario si el asiento está antes de repetirlo (${e.message})` };
      await apuntar({ estado: 'error', error: e.message, respuesta: e.respuesta });
      return { ok: false, motivo: e.message };
    }
    asiento.aplicar();
    const id = (resp && (resp.id || (resp.data && resp.data.id))) || null;
    await apuntar({ estado: 'enviado', error: null, respuesta: resp, id });
    return { ok: true, id };
  }

  // Cobros posteriores al corte de facturas anteriores al corte, con su forma de pago de Caja.
  async function cobros(hasta = null) {
    const pagos = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await supabase.from('pagos').select('pago_id,factura_id,numero_factura,importe,fecha_pago_ts,fecha_pago_raw')
        .or(`fecha_pago_ts.gte.${FECHA_CORTE}T00:00:00Z,fecha_pago_ts.is.null`).order('pago_id').range(off, off + 999);
      if (error) throw error;
      pagos.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const enPlazo = pagos.filter(p => { const f = fechaFila(p.fecha_pago_ts, p.fecha_pago_raw); return f > FECHA_CORTE && (!hasta || f <= hasta); });
    const numeros = [...new Set(enPlazo.map(p => Number(p.numero_factura)).filter(Boolean))], facturas = {};
    for (let i = 0; i < numeros.length; i += 200) {
      const { data, error } = await supabase.from('facturas').select('factura_id,numero,cliente,fecha_emision_ts,fecha_emision_raw').in('numero', numeros.slice(i, i + 200));
      if (error) throw error;
      (data || []).forEach(f => { facturas[String(f.numero)] = { ...f, fecha: fechaFila(f.fecha_emision_ts, f.fecha_emision_raw) }; });
    }
    const deAntes = enPlazo.filter(p => { const f = facturas[String(p.numero_factura)]; return f && f.fecha && f.fecha <= FECHA_CORTE; });
    if (!deAntes.length) return [];
    return (await clasificarCobros(deAntes)).map(c => {
      const f = facturas[String(c.numero_factura)];
      return { ...c, cliente: f.cliente || '', rentman_invoice_id: f.factura_id, contra_saldo: true };
    });
  }

  async function nifCliente(rentmanInvoiceId) {
    const inv = (await rentman(`/invoices/${rentmanInvoiceId}`)).data || {};
    const cliente = inv.customer ? (await rentman(`/contacts/${String(inv.customer).split('/').pop()}`)).data : null;
    return cliente && cliente.VAT_code ? String(cliente.VAT_code).trim().toUpperCase().replace(/[\s.-]/g, '') : '';
  }

  async function enviarCobros(hasta) {
    const listos = (await cobros(hasta)).filter(c => c.estado === 'listo');
    if (!listos.length) return [];
    const saldos = await leerSaldos(), nifs = {}, resultados = [];
    for (const c of listos) {
      const base = { pago_id: c.pago_id, split_idx: c.split_idx, rentman_invoice_id: c.rentman_invoice_id, numero_factura: String(c.numero_factura), metodo_pago: c.metodo, importe: c.importe, fecha: c.fecha };
      const apuntar = async ({ id, ...campos }) => {
        const { error } = await supabase.from('holded_sync_cobros').upsert({ ...base, ...campos, holded_ref: id || null, actualizado_en: new Date().toISOString() });
        if (error) throw new Error(`No se pudo guardar el registro del cobro: ${error.message}`);
      };
      try {
        const nif = nifs[c.rentman_invoice_id] = nifs[c.rentman_invoice_id] || await nifCliente(c.rentman_invoice_id);
        const a = await prepararAsiento({ lado: 'cliente', nif, importe: c.importe, metodo: c.metodo, fecha: c.fecha, texto: `${c.importe < 0 ? 'Devolución' : 'Cobro'} factura ${c.numero_factura} (saldo inicial) · Rentman pago ${c.pago_id}` }, saldos);
        if (a.motivo) { await apuntar({ estado: 'error', error: a.motivo, respuesta: null }); resultados.push({ ...c, estado: 'error', motivo: a.motivo }); continue; }
        const r = await enviar(a, apuntar);
        resultados.push({ ...c, estado: r.ok ? 'enviado' : 'error', motivo: r.motivo || null });
      } catch (e) { resultados.push({ ...c, estado: 'error', motivo: e.message }); }
    }
    return resultados;
  }

  return { cobros, enviarCobros, prepararAsiento, enviar, leerSaldos };
}

module.exports = { crear };
