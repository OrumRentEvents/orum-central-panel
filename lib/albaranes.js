// ================================================================
// ALBARANES DE PROVEEDORES (3 dic 2026)
// ================================================================
// Algunos proveedores entregan con albarán y facturan a final de mes. El
// albarán se sube como una factura (mismo diálogo, «Albarán»), lo lee la IA
// y queda PENDIENTE hasta cruzarlo con la factura que lo incluye.
// Decisión del usuario: un albarán NO cuenta como gasto (ni como previsto);
// solo cuenta la factura. Por eso vive en su propia tabla
// (albaranes_proveedores, sql/albaranes_proveedores.sql) y no aparece en el
// resumen del mes, en Holded ni en los gastos de vehículos.
// El archivo se guarda con facturasArchivos (file_id ALB_<uuid>), así el
// visor de facturas sirve también para el albarán.
// ================================================================

const DIAS_AVISO = 45; // un albarán con más días sin factura sale marcado

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
// Igual que claveFacturaProveedor de server.js: la IA confunde I/1 y O/0
const normNum = s => String(s ?? '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
// «A-0055» citado en la factura = albarán «55»; «ALB2026/118» = «118»
function mismoNumero(a, b) {
  a = normNum(a); b = normNum(b);
  if (!a || !b) return false;
  if (a === b) return true;
  // Sin la serie de letras delante: «A0055» → «55» (siempre del mismo proveedor)
  const sinSerie = x => x.replace(/^[A-Z]+/, '').replace(/^0+/, '');
  if (sinSerie(a) && sinSerie(a) === sinSerie(b)) return true;
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  return corto.length >= 3 && /\d/.test(corto) && largo.endsWith(corto);
}
const normProv = s => String(s || '').trim().toUpperCase();
const ddmmAIso = s => { const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? String(s).slice(0, 10) : null); };

module.exports = crearAlbaranes;
module.exports.mismoNumero = mismoNumero;
function crearAlbaranes(app, { supabase, requiereLogin, bloquearComercial, soloLecturaLogistica, facturasArchivos, lecturaFacturas, proveedorPorNif, proveedorPorNombre }) {
  const comprobar = (r, que) => { if (r.error) throw new Error(que + ': ' + r.error.message); return r.data; };
  const nombreUsuario = req => req.session.usuario.nombre || req.session.usuario.usuario;
  const puedeBorrar = req => ['Direccion', 'Contabilidad'].includes(req.session.usuario.rol);

  async function proveedorDe(lectura) {
    let proveedor = await proveedorPorNif(lectura.nif, '') || await proveedorPorNombre(lectura.emisor_nombre);
    if (!proveedor && lectura.nif) {
      // También los proveedores que solo tienen albaranes de momento
      const { data } = await supabase.from('albaranes_proveedores').select('proveedor').eq('nif', lectura.nif).not('proveedor', 'is', null).limit(1);
      proveedor = data && data[0] && data[0].proveedor;
    }
    return proveedor ? { proveedor, nuevo: false } : { proveedor: String(lectura.emisor_nombre || 'SIN PROVEEDOR').trim().toUpperCase(), nuevo: true };
  }
  // ¿Ya subido? Mismo proveedor y número (y mismo año si hay fecha)
  async function buscarDuplicado(proveedor, lectura) {
    if (!normNum(lectura.numero)) return null;
    const { data } = await supabase.from('albaranes_proveedores').select('id, file_id, proveedor, numero, fecha, nombre_archivo').limit(5000);
    return (data || []).find(a => normProv(a.proveedor) === normProv(proveedor) && normNum(a.numero) === normNum(lectura.numero)
      && (!a.fecha || !lectura.fecha || String(a.fecha).slice(0, 4) === lectura.fecha.slice(0, 4))) || null;
  }
  async function guardar({ fileId, nombreArchivo, mime, base64, proveedor, lectura, usuario }) {
    const anio = lectura.fecha ? Number(lectura.fecha.slice(0, 4)) : null;
    await facturasArchivos.guardar({ fileId, nombreArchivo, mime, base64, proveedor, usuario, origen: 'albaran', anio });
    const r = await supabase.from('albaranes_proveedores').insert({
      file_id: fileId, proveedor, nif: lectura.nif || null, emisor_nombre: lectura.emisor_nombre || null, numero: lectura.numero || null,
      fecha: lectura.fecha, concepto: lectura.concepto || null, base: lectura.base || null, total: lectura.total || null,
      matricula: lectura.matricula || null, confianza: lectura.confianza, dudas: lectura.dudas || null,
      nombre_archivo: nombreArchivo, subido_por: usuario
    }).select().single();
    if (r.error) { await facturasArchivos.borrar(fileId).catch(() => {}); throw new Error('Guardando el albarán: ' + r.error.message); }
    return r.data;
  }

  // ── Subir (lo llama POST /api/facturas-proveedores/subir con tipo=albaran) ──
  async function subir({ base64, mime, nombreArchivo, proveedorElegido, usuario }) {
    const lectura = await lecturaFacturas.leerAlbaran({ base64, proveedor: proveedorElegido, nombreArchivo, mime });
    if (lectura.es_factura) {
      return { status: 422, body: { error: 'Este documento parece una FACTURA, no un albarán: súbelo como factura para que cuente como gasto.' } };
    }
    let proveedor = proveedorElegido, proveedorNuevo = false;
    if (!proveedor) ({ proveedor, nuevo: proveedorNuevo } = await proveedorDe(lectura));
    const dup = await buscarDuplicado(proveedor, lectura);
    if (dup) return { status: 200, body: { ok: false, duplicada: true, tipo: 'albaran', proveedor, numero: lectura.numero, duplicadaDe: dup.nombre_archivo || '' } };
    const fileId = 'ALB_' + require('crypto').randomUUID();
    const fila = await guardar({ fileId, nombreArchivo, mime, base64, proveedor, lectura, usuario });
    return { status: 200, body: { ok: true, tipo: 'albaran', fileId, id: fila.id, proveedor, proveedor_nuevo: proveedorNuevo, lectura: { numero: lectura.numero, fecha: lectura.fecha, total: lectura.total, confianza: lectura.confianza, dudas: lectura.dudas, emisor: lectura.emisor_nombre } } };
  }

  // ── Propuesta de cruce para una factura ──
  // Pendientes del mismo proveedor (por nombre o NIF). Se marcan los que cita
  // la factura; si no cita ninguno, los de fecha igual o anterior a la factura.
  async function sugerenciasFactura(fileId) {
    fileId = String(fileId);
    const [lecR, linR, vincR] = await Promise.all([
      supabase.from('facturas_proveedores').select('proveedor, nif, fecha, total, albaranes').eq('file_id', fileId).maybeSingle(),
      supabase.from('facturas_proveedores_lineas').select('proveedor, fecha, importe_total').eq('file_id', fileId),
      supabase.from('albaranes_proveedores').select('*').eq('factura_file_id', fileId).order('fecha')
    ]);
    const lectura = comprobar(lecR, 'lectura') || {};
    const lineas = comprobar(linR, 'líneas') || [];
    const vinculados = comprobar(vincR, 'albaranes') || [];
    const proveedor = (lineas[0] && lineas[0].proveedor) || lectura.proveedor || '';
    const totalFactura = lineas.length ? r2(lineas.reduce((s, l) => s + (Number(l.importe_total) || 0), 0)) : r2(lectura.total);
    const fechaFactura = lectura.fecha || ddmmAIso(lineas[0] && lineas[0].fecha);
    const citados = (lectura.albaranes || []).filter(Boolean);
    // Los pendientes son pocos: se filtran aquí (nombres con comas o puntos complican el filtro de PostgREST)
    const todos = comprobar(await supabase.from('albaranes_proveedores').select('*').is('factura_file_id', null).order('fecha'), 'pendientes') || [];
    const pendientes = todos.filter(a => normProv(a.proveedor) === normProv(proveedor) || (lectura.nif && a.nif === lectura.nif));
    const sugeridos = pendientes.map(a => {
      const porNumero = citados.some(c => mismoNumero(c, a.numero));
      const preseleccionado = citados.length ? porNumero : (!a.fecha || !fechaFactura || String(a.fecha) <= fechaFactura);
      return { ...a, por_numero: porNumero, preseleccionado };
    });
    const conocidos = vinculados.concat(pendientes);
    const citadosSinSubir = citados.filter(c => !conocidos.some(a => mismoNumero(c, a.numero)));
    return { proveedor, total_factura: totalFactura, fecha_factura: fechaFactura, citados, citados_sin_subir: citadosSinSubir, vinculados, sugeridos };
  }

  // Resumen corto para la respuesta de la subida de una factura
  async function resumenParaSubida(fileId) {
    try {
      const s = await sugerenciasFactura(fileId);
      if (!s.sugeridos.length) return null;
      const pre = s.sugeridos.filter(a => a.preseleccionado);
      return { pendientes: s.sugeridos.length, ids: pre.map(a => a.id), numeros: pre.map(a => a.numero || '—'), suma: r2(pre.reduce((t, a) => t + (Number(a.total) || 0), 0)), total_factura: s.total_factura, por_numero: pre.some(a => a.por_numero) };
    } catch (e) { return null; }
  }

  // Al borrar una factura, sus albaranes vuelven a pendientes
  async function soltarDeFactura(fileId) {
    await supabase.from('albaranes_proveedores').update({ factura_file_id: null, cruzado_por: null, cruzado_en: null }).eq('factura_file_id', String(fileId));
  }

  // ── Rutas ──
  app.get('/api/albaranes', requiereLogin, bloquearComercial, async (req, res) => {
    try {
      let q = supabase.from('albaranes_proveedores').select('*').order('fecha', { ascending: false, nullsFirst: true }).limit(3000);
      if (req.query.estado === 'pendiente') q = q.is('factura_file_id', null);
      else if (req.query.estado === 'facturado') q = q.not('factura_file_id', 'is', null);
      const albaranes = comprobar(await q, 'albaranes') || [];
      // Datos mínimos de las facturas a las que están cruzados (para enlazarlas)
      const ids = [...new Set(albaranes.map(a => a.factura_file_id).filter(Boolean))];
      const facturas = {};
      for (let i = 0; i < ids.length; i += 200) {
        const d = comprobar(await supabase.from('facturas_proveedores_lineas').select('file_id, numero_factura, fecha').in('file_id', ids.slice(i, i + 200)), 'facturas') || [];
        d.forEach(f => { if (!facturas[f.file_id]) facturas[f.file_id] = { numero: f.numero_factura, fecha: f.fecha }; });
      }
      res.json({ ok: true, albaranes, facturas, dias_aviso: DIAS_AVISO, requieren: await proveedoresQueRequieren() });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // ── «Requiere albarán» por proveedor (9 dic 2026) ──
  // Sus facturas sin albarán cruzado salen con el aviso «Falta albarán».
  // Tabla proveedores_requiere_albaran (sql/albaranes_requiere.sql): estar en
  // ella = lo requiere. Si la tabla aún no existe, la lista sale vacía.
  async function proveedoresQueRequieren() {
    const r = await supabase.from('proveedores_requiere_albaran').select('proveedor');
    if (r.error) return [];
    return (r.data || []).map(x => x.proveedor).filter(Boolean);
  }
  app.post('/api/albaranes/requiere', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
    try {
      const proveedor = normProv(req.body && req.body.proveedor);
      if (!proveedor) return res.status(400).json({ error: 'Falta el proveedor' });
      if (req.body.requiere) {
        comprobar(await supabase.from('proveedores_requiere_albaran').upsert({ proveedor, marcado_por: nombreUsuario(req), marcado_en: new Date().toISOString() }, { onConflict: 'proveedor' }), 'guardar');
      } else {
        comprobar(await supabase.from('proveedores_requiere_albaran').delete().eq('proveedor', proveedor), 'quitar');
      }
      res.json({ ok: true, requieren: await proveedoresQueRequieren() });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/albaranes/factura/:fileId', requiereLogin, bloquearComercial, async (req, res) => {
    try { res.json({ ok: true, ...(await sugerenciasFactura(req.params.fileId)) }); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/albaranes/cruzar', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
    try {
      const fileId = String((req.body && req.body.fileId) || '');
      const ids = ((req.body && req.body.ids) || []).map(String).filter(Boolean);
      if (!fileId || !ids.length) return res.status(400).json({ error: 'Faltan la factura o los albaranes' });
      const lin = comprobar(await supabase.from('facturas_proveedores_lineas').select('id').eq('file_id', fileId).limit(1), 'factura');
      if (!lin || !lin.length) return res.status(404).json({ error: 'Factura no encontrada' });
      const r = comprobar(await supabase.from('albaranes_proveedores')
        .update({ factura_file_id: fileId, cruzado_por: nombreUsuario(req), cruzado_en: new Date().toISOString() })
        .in('id', ids).is('factura_file_id', null).select('id'), 'cruzar');
      res.json({ ok: true, cruzados: (r || []).length });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/albaranes/:id/soltar', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
    try {
      comprobar(await supabase.from('albaranes_proveedores').update({ factura_file_id: null, cruzado_por: null, cruzado_en: null }).eq('id', req.params.id), 'soltar');
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  const CAMPOS = { proveedor: 'texto', numero: 'texto', fecha: 'fecha', concepto: 'texto', base: 'num', total: 'num', matricula: 'texto', notas: 'texto', confianza: 'revisado' };
  app.post('/api/albaranes/:id/editar', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
    try {
      const campo = String((req.body && req.body.campo) || '');
      if (!CAMPOS[campo]) return res.status(400).json({ error: 'Campo no editable' });
      let valor = req.body.valor;
      // «Marcar como revisado»: la lectura dudosa de la IA ya se ha comprobado (como en las facturas)
      if (CAMPOS[campo] === 'revisado') valor = 'alta';
      else if (CAMPOS[campo] === 'num') valor = valor === '' || valor == null ? null : r2(String(valor).replace(',', '.'));
      else if (CAMPOS[campo] === 'fecha') { valor = ddmmAIso(valor); if (req.body.valor && !valor) return res.status(400).json({ error: 'Fecha no válida' }); }
      else { valor = String(valor ?? '').trim() || null; if (campo === 'proveedor' && valor) valor = valor.toUpperCase(); }
      if (campo === 'proveedor' && !valor) return res.status(400).json({ error: 'El proveedor no puede quedar vacío' });
      const r = comprobar(await supabase.from('albaranes_proveedores').update({ [campo]: valor }).eq('id', req.params.id).select().single(), 'guardar');
      res.json({ ok: true, albaran: r });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.delete('/api/albaranes/:id', requiereLogin, async (req, res) => {
    if (!puedeBorrar(req)) return res.status(403).json({ error: 'Solo Dirección o Contabilidad pueden eliminar albaranes' });
    try {
      const a = comprobar(await supabase.from('albaranes_proveedores').select('file_id, factura_file_id').eq('id', req.params.id).maybeSingle(), 'albarán');
      if (!a) return res.status(404).json({ error: 'Albarán no encontrado' });
      if (a.factura_file_id) return res.status(409).json({ error: 'Está cruzado con una factura: suéltalo primero' });
      await facturasArchivos.borrar(a.file_id).catch(() => {});
      comprobar(await supabase.from('albaranes_proveedores').delete().eq('id', req.params.id), 'eliminar');
      console.log('[Albaranes] Eliminado por ' + nombreUsuario(req) + ': ' + a.file_id);
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  return { subir, proveedorDe, buscarDuplicado, guardar, sugerenciasFactura, resumenParaSubida, soltarDeFactura, _test: { mismoNumero, normNum } };
};
