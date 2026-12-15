// ================================================================
// Clientes con crédito (15 dic 2026) — tabla clientes_credito (sql/clientes_credito.sql)
//
// Sergio elige en Configuración qué clientes tienen crédito y su límite.
// Deuda de un cliente = suma de lo pendiente de cobro de todas sus facturas.
// En Rutas (/api/rutas/estado-pago) un proyecto suyo que aún no está cobrado
// sale AZUL si la deuda no pasa del límite y MORADO si lo pasa. Si el
// proyecto ya está cobrado sigue saliendo verde.
// ================================================================
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const esSergio = req => String(((req.session || {}).usuario || {}).usuario || '').toLowerCase() === 'sergio';

// facturas: [{cliente, pendiente_cobro}] → { clienteNormalizado: deuda }
function deudaPorCliente(facturas) {
  const d = {};
  (facturas || []).forEach(f => {
    const p = parseFloat(f.pendiente_cobro) || 0;
    if (p <= 0.05) return;
    const k = norm(f.cliente);
    d[k] = (d[k] || 0) + p;
  });
  return d;
}

// Estado de crédito de un cliente o null si no tiene crédito.
function estadoCredito(cliente, creditos, deudas) {
  const c = (creditos || []).find(x => norm(x.cliente) === norm(cliente));
  if (!c) return null;
  const limite = Number(c.limite) || 0, deuda = r2((deudas || {})[norm(cliente)] || 0);
  return { color: deuda > limite + 0.05 ? 'morado' : 'azul', limite: r2(limite), deuda };
}

function registrar(app, { supabase, requiereLogin, llamarOrumCentral }) {
  async function leer() {
    const r = await supabase.from('clientes_credito').select('cliente, limite, actualizado_por, actualizado_en').order('cliente');
    if (r.error) return [];
    return r.data || [];
  }
  // Pantalla de Configuración: lista con lo que debe hoy cada uno + todos los clientes para elegir
  app.get('/api/clientes-credito', requiereLogin, async (req, res) => {
    if (!esSergio(req)) return res.status(403).json({ error: 'Solo Sergio puede ver y cambiar los clientes con crédito' });
    try {
      const [creditos, facturasResp, proyectosResp] = await Promise.all([leer(), llamarOrumCentral('facturas'), llamarOrumCentral('proyectos')]);
      const deudas = deudaPorCliente(facturasResp.data);
      const nombres = new Set();
      (proyectosResp.data || []).forEach(p => { if (p.cliente) nombres.add(String(p.cliente).trim()); });
      (facturasResp.data || []).forEach(f => { if (f.cliente) nombres.add(String(f.cliente).trim()); });
      res.json({ ok: true,
        creditos: creditos.map(c => ({ ...c, limite: r2(c.limite), ...estadoCredito(c.cliente, creditos, deudas) })),
        clientes: [...nombres].sort((a, b) => a.localeCompare(b, 'es')) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.post('/api/clientes-credito', requiereLogin, async (req, res) => {
    if (!esSergio(req)) return res.status(403).json({ error: 'Solo Sergio puede cambiar los clientes con crédito' });
    try {
      const b = req.body || {};
      const cliente = String(b.cliente || '').trim();
      if (!cliente) return res.status(400).json({ error: 'Falta el cliente' });
      let r;
      if (b.quitar) r = await supabase.from('clientes_credito').delete().eq('cliente', cliente);
      else {
        const txt = String(b.limite == null ? '' : b.limite).trim();
        const limite = txt === '' ? NaN : Number(txt.includes(',') ? txt.replace(/\./g, '').replace(',', '.') : txt);
        if (!(limite >= 0)) return res.status(400).json({ error: 'El límite tiene que ser un importe (0 o más)' });
        r = await supabase.from('clientes_credito').upsert({ cliente, limite: r2(limite), actualizado_por: req.session.usuario.nombre || req.session.usuario.usuario, actualizado_en: new Date().toISOString() }, { onConflict: 'cliente' });
      }
      if (r.error) throw new Error(r.error.message);
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  return { leer };
}

module.exports = { registrar, deudaPorCliente, estadoCredito, norm };
