// Subir facturas y albaranes revisándolos antes de guardar (dic 2026).
// 1) POST /api/facturas-proveedores/leer: la IA lee el documento y propone los
//    datos. No guarda NADA: se puede repetir y abandonar.
// 2) POST /api/facturas-proveedores/guardar: con los datos ya comprobados guarda
//    archivo, lectura, líneas y pago. El id lo trae el móvil: si se repite el
//    envío porque se cortó la conexión, no se guarda dos veces.
// El stock va aparte (lib/almacen.js), después de guardar. Pantalla: public/subir-documentos.js.
const PDFDocument = require('pdfkit');
const { errorFormaPago } = require('./formasPago');
const { normalizarNif, TIPOS_GASTO_VEHICULO } = require('./lecturaFacturas');

const MAX_HOJAS = 15;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const texto = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);
const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(f || '') && !isNaN(new Date(f + 'T00:00:00Z')) && new Date(f + 'T00:00:00Z').toISOString().slice(0, 10) === f;
const esUuid = v => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v || '');
class Aviso extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

// Varias fotos = varias hojas del mismo documento → un solo PDF
function unirHojas(archivos) {
  return new Promise((ok, ko) => {
    try {
      const doc = new PDFDocument({ autoFirstPage: false }), trozos = [];
      doc.on('data', t => trozos.push(t)); doc.on('end', () => ok(Buffer.concat(trozos))); doc.on('error', ko);
      archivos.forEach(a => {
        const img = doc.openImage(a.buffer), ancho = 595, alto = Math.round(ancho * img.height / img.width);
        doc.addPage({ size: [ancho, alto], margin: 0 }).image(img, 0, 0, { width: ancho, height: alto });
      });
      doc.end();
    } catch (e) { ko(e); }
  });
}
async function documentoDe(archivos) {
  if (!archivos || !archivos.length) throw new Aviso('Falta el archivo');
  const l = archivos.map(a => ({ ...a, mime: a.mimetype === 'image/jpg' ? 'image/jpeg' : /\.pdf$/i.test(a.originalname) && a.mimetype === 'application/octet-stream' ? 'application/pdf' : a.mimetype }));
  if (l.some(a => !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(a.mime))) throw new Aviso('Tipo de archivo no admitido: sube un PDF o una foto (JPG, PNG o WebP)');
  const nombre = Buffer.from(l[0].originalname || 'documento', 'latin1').toString('utf8').includes('\ufffd') ? l[0].originalname : Buffer.from(l[0].originalname || 'documento', 'latin1').toString('utf8');
  if (l.length === 1) return { base64: l[0].buffer.toString('base64'), mime: l[0].mime, nombreArchivo: nombre };
  if (l.some(a => !['image/jpeg', 'image/png'].includes(a.mime))) throw new Aviso('Solo se pueden juntar fotos en un mismo documento');
  return { base64: (await unirHojas(l)).toString('base64'), mime: 'application/pdf', nombreArchivo: nombre.replace(/\.\w+$/, '') + '.pdf' };
}

// Lo que llega de la pantalla → lectura con la misma forma que la de la IA
function lecturaRevisada(d, tipo) {
  const l = d.lectura || {}, numero = texto(d.numero, 80), fecha = texto(d.fecha, 10);
  if (!texto(d.proveedor)) throw new Aviso('Falta el proveedor');
  if (!esFecha(fecha)) throw new Aviso('Revisa la fecha');
  const cifra = (v, que) => { if (v === '' || v == null || !isFinite(Number(v)) || Math.abs(Number(v)) > 1e7) throw new Aviso('Revisa ' + que); return r2(Math.abs(Number(v))); };
  const comun = {
    emisor_nombre: texto(l.emisor_nombre) || texto(d.proveedor), nif: normalizarNif(texto(l.nif, 30)), numero, fecha, concepto: texto(l.concepto, 120),
    confianza: 'alta', dudas: null // la ha comprobado una persona
  };
  if (tipo === 'albaran') {
    const base = d.base === '' || d.base == null ? 0 : cifra(d.base, 'la base'), total = d.total === '' || d.total == null ? 0 : cifra(d.total, 'el total');
    return { ...comun, base, total: total || base, matricula: texto(d.matricula || l.matricula, 20).toUpperCase().replace(/[\s-]+/g, '') };
  }
  const iva = [].concat(d.lineas_iva || []).slice(0, 10).map(x => ({ tipo: cifra(x.tipo, 'el tipo de IVA'), base: cifra(x.base, 'la base'), cuota: cifra(x.cuota, 'el IVA') }));
  if (!iva.length) throw new Aviso('Falta la base y el IVA');
  const total = cifra(d.total, 'el total');
  const suma = campo => r2(iva.reduce((s, x) => s + x[campo], 0));
  // Varios periodos (una línea por mes): se respetan si no se han tocado los importes
  const varios = [].concat(l.periodos || []).filter(p => p && esFecha(p.fecha)).slice(0, 60).map(p => ({ fecha: p.fecha, base: r2(p.base), iva: r2(p.iva), total: r2(p.total) }));
  const periodos = varios.length > 1 && !d.importes_cambiados ? varios : [{ fecha, base: suma('base'), iva: suma('cuota'), total: r2(suma('base') + suma('cuota')) }];
  const le = l.leasing;
  return {
    ...comun, emisor_web: texto(l.emisor_web, 100) || null, vencimiento: esFecha(l.vencimiento) ? l.vencimiento : null, es_rectificativa: !!d.es_rectificativa,
    gasto_vehiculo: TIPOS_GASTO_VEHICULO.includes(l.gasto_vehiculo) ? l.gasto_vehiculo : null, litros: Number(l.litros) > 0 ? r2(l.litros) : null,
    lineas_iva: iva, periodos, retencion_porcentaje: r2(l.retencion_porcentaje), retencion_importe: r2(l.retencion_importe), total,
    moneda: texto(l.moneda, 3).toUpperCase() || 'EUR',
    leasing: le && typeof le === 'object' ? { contrato: texto(le.contrato), bien: texto(le.bien).toUpperCase(), amortizacion: r2(le.amortizacion), intereses: r2(le.intereses), seguro: r2(le.seguro), otros: r2(le.otros) } : null,
    albaranes: [].concat(l.albaranes || []).map(a => texto(a, 60)).filter(Boolean).slice(0, 200),
    modelo: texto(l.modelo, 60) || 'manual', leido_en: new Date().toISOString()
  };
}

function registrar(app, { supabase, permisos, subida, leerParaRevisar, lineasSheet, facturasArchivos, facturasDatos, albaranes, proveedorPorNif, proveedorPorNombre, buscarDuplicada, datosParaCompletar, alGuardarFactura }) {
  const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const archivos = (req, res, next) => subida.array('archivos', MAX_HOJAS)(req, res, e => {
    if (e) return res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa demasiado (máximo 25 MB)' : e.code === 'LIMIT_UNEXPECTED_FILE' ? `Como mucho ${MAX_HOJAS} hojas por documento` : 'No se ha podido recibir el archivo' });
    next();
  });
  const ruta = (que, fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (!(e instanceof Aviso)) console.error(que, e);
      res.status(e.status || 500).json({ error: e instanceof Aviso ? e.message : que + ': ' + e.message });
    }
  };
  // Factura ya cargada; si le falta el archivo se le puede adjuntar este
  async function duplicadaFactura(lectura) {
    const d = await buscarDuplicada(lectura);
    return d ? { fileId: d.fileId, de: d.nombreArchivo || '', sin_archivo: !(await facturasArchivos.info(d.fileId)) } : null;
  }
  async function duplicadoAlbaran(proveedor, lectura) {
    const d = await albaranes.buscarDuplicado(proveedor, lectura);
    return d ? { fileId: d.file_id, de: d.nombre_archivo || '', sin_archivo: false } : null;
  }

  app.post('/api/facturas-proveedores/leer', ...permisos, archivos, ruta('No se ha podido leer el documento', async req => {
    const doc = await documentoDe(req.files);
    const { tipo, lectura, dudosos, matricula } = await leerParaRevisar(doc);
    let proveedor, nuevo = false;
    if (tipo === 'albaran') ({ proveedor, nuevo } = await albaranes.proveedorDe(lectura));
    else {
      proveedor = await proveedorPorNif(lectura.nif, '') || await proveedorPorNombre(lectura.emisor_nombre);
      if (!proveedor) { proveedor = String(lectura.emisor_nombre || '').trim().toUpperCase(); nuevo = true; }
    }
    const duplicada = tipo === 'albaran' ? await duplicadoAlbaran(proveedor, lectura) : await duplicadaFactura({ ...lectura, proveedor });
    return { ok: true, tipo, proveedor, proveedor_nuevo: nuevo, lectura, dudosos, duplicada, ...(await datosParaCompletar(proveedor, matricula)) };
  }));

  const guardando = new Set();
  app.post('/api/facturas-proveedores/guardar', ...permisos, archivos, ruta('No se ha podido guardar', async req => {
    let d;
    try { d = JSON.parse((req.body && req.body.datos) || ''); } catch (e) { throw new Aviso('Faltan los datos del documento'); }
    if (!esUuid(d.id)) throw new Aviso('Documento no válido');
    const tipo = d.tipo === 'albaran' ? 'albaran' : 'factura', u = req.session.usuario, usuario = u.nombre || u.usuario;
    if (guardando.has(d.id)) throw new Aviso('Ya se está guardando', 409);
    guardando.add(d.id);
    try {
      // ¿Llegó ya en un envío anterior cuya respuesta se perdió? (también si entonces iba como el otro tipo)
      const [previo] = ok(await supabase.from('albaranes_proveedores').select('*').eq('file_id', 'ALB_' + d.id)) || [];
      if (previo) return { ok: true, tipo: 'albaran', fileId: previo.file_id, id: previo.id, proveedor: previo.proveedor };
      const fileId = 'SUP_' + d.id;
      const antes = ok(await supabase.from('facturas_proveedores_lineas').select('id,proveedor').eq('file_id', fileId)) || [];
      if (antes.length) return { ok: true, tipo: 'factura', fileId, id: fileId, proveedor: antes[0].proveedor, albaranes: await albaranes.resumenParaSubida(fileId) };

      const lectura = lecturaRevisada(d, tipo);
      let proveedor = texto(d.proveedor);
      const lista = await facturasDatos.proveedores();
      proveedor = lista.find(p => p.trim().toUpperCase() === proveedor.toUpperCase()) || await proveedorPorNombre(proveedor) || proveedor.toUpperCase();
      const doc = await documentoDe(req.files);

      if (tipo === 'albaran') {
        const duplicada = await duplicadoAlbaran(proveedor, lectura);
        if (duplicada) return { ok: false, duplicada };
        const fila = await albaranes.guardar({ ...doc, fileId: 'ALB_' + d.id, proveedor, lectura, usuario });
        return { ok: true, tipo, fileId: fila.file_id, id: fila.id, proveedor };
      }

      const anio = Number(lectura.fecha.slice(0, 4));
      const duplicada = await duplicadaFactura({ ...lectura, proveedor, file_id: fileId });
      if (duplicada && duplicada.sin_archivo && d.adjuntar) {
        await facturasArchivos.guardar({ ...doc, fileId: duplicada.fileId, proveedor, usuario, origen: 'panel', anio });
        return { ok: true, tipo, adjuntado: true, fileId: duplicada.fileId, id: duplicada.fileId, proveedor };
      }
      if (duplicada) return { ok: false, duplicada };
      if (!['pagada', 'pendiente'].includes(d.pago)) throw new Aviso('Indica si está pagada o pendiente');
      const formaPago = d.pago === 'pagada' ? texto(d.formaPago) : '';
      if (d.pago === 'pagada' && !formaPago) throw new Aviso('Indica con qué se ha pagado');
      const motivo = errorFormaPago(formaPago, u.rol);
      if (motivo) throw new Aviso(motivo);
      try {
        ok(await supabase.from('facturas_proveedores').upsert({ file_id: fileId, proveedor, nombre_archivo: doc.nombreArchivo, ...lectura }));
        await facturasArchivos.guardar({ ...doc, fileId, proveedor, usuario, origen: 'panel', anio });
        const g = await facturasDatos.guardarLineas({ fileId, proveedor, nombreArchivo: doc.nombreArchivo, lineas: lineasSheet(lectura) });
        if (!g.lineas_guardadas) throw new Aviso('Ya hay una factura de este proveedor con el mismo número y fecha', 409);
        for (const l of ok(await supabase.from('facturas_proveedores_lineas').select('id').eq('file_id', fileId))) {
          for (const [campo, valor] of [['formaPago', formaPago], ['matricula', texto(d.matricula, 60)]]) {
            const r = await facturasDatos.actualizarCampo(l.id, campo, valor, usuario);
            if (r.error) throw new Error(r.error);
          }
        }
      } catch (e) { // nada a medias
        await facturasArchivos.borrar(fileId).catch(() => {});
        await supabase.from('facturas_proveedores_lineas').delete().eq('file_id', fileId);
        await supabase.from('facturas_proveedores').delete().eq('file_id', fileId);
        throw e;
      }
      alGuardarFactura(proveedor, lectura);
      return { ok: true, tipo, fileId, id: fileId, proveedor, albaranes: await albaranes.resumenParaSubida(fileId) };
    } finally { guardando.delete(d.id); }
  }));
}

module.exports = { registrar, documentoDe, lecturaRevisada, Aviso };
