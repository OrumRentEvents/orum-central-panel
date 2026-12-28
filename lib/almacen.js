// Inventario del almacén y pedidos de material — /api/almacen/*. Ver sql/almacen.sql.
// Stock común: lo que se coge resta, y lo pedido suma al recibirlo con su albarán.
// Pantallas: public/stock.js (botón Stock de Preparación) y public/almacen.js (panel).
// En la tablet cada operación se firma con el PIN personal (el mismo de fichar).
const multer = require('multer');
const { numero, stockPorArticulo, estadoStock, cantidadMovimiento } = require('./vehiculosInventario');
const { emparejar, prefijo, cubre, MARCA } = require('./almacenAlbaran');

const BUCKET = 'almacen';
// Familias del inventario (columna «areas» del artículo; puede estar en varias y el
// stock es el mismo). Qué tablet entra lo decide ROL_AREA: Office, Lavandería y Mantenimiento.
const AREAS = { office: 'Office', lavanderia: 'Lavandería', mantenimiento: 'Mantenimiento', almacen: 'Almacén', uniforme: 'Uniforme', herramientas: 'Herramientas y maquinaria' };
// La ropa creada con categoría «Uniformes» sale en la pestaña Uniforme aunque no se marcara la casilla
const conUniforme = a => (/uniform|unbiform/i.test(a.categoria || '') && !(a.areas || []).includes('uniforme') ? [...(a.areas || []), 'uniforme'] : a.areas);
const RESPONSABLES = ['leo', 'jesus', 'rafa', 'sergio']; // aprueban, piden y reciben
const ROLES_PANEL = ['Direccion', 'Contabilidad', 'Logistica'];
const ROL_AREA = { Office: 'office', Lavanderia: 'lavanderia', Mantenimiento: 'mantenimiento' };
const MAX_FALLOS = 8, BLOQUEO_MS = 2 * 60 * 1000;

const esResponsable = u => !!u && !u.solo_lectura && RESPONSABLES.includes(String(u.usuario || '').toLowerCase());
const puedeVer = u => !!u && (ROLES_PANEL.includes(u.rol) || !!ROL_AREA[u.rol]);

// [{ articulo_id | texto, cantidad }] → líneas limpias y sin repetir, o { error }
function limpiarLineas(lista, admiteTexto) {
  const por = new Map();
  for (const l of Array.isArray(lista) ? lista.slice(0, 100) : []) {
    const id = Number(l && l.articulo_id) || null;
    const texto = id ? null : String((l && l.texto) || '').trim().slice(0, 200) || null;
    if (!id && !(admiteTexto && texto)) return { error: 'Artículo no válido' };
    const n = numero(l.cantidad);
    if (n === null || n <= 0 || n > 10000) return { error: 'Indica la cantidad de cada artículo' };
    const k = id || 't:' + texto.toLowerCase();
    const x = por.get(k) || { articulo_id: id, texto, cantidad: 0 };
    x.cantidad = Math.round((x.cantidad + n) * 100) / 100;
    por.set(k, x);
  }
  return por.size ? { lineas: [...por.values()] } : { error: 'No has elegido nada' };
}

// Lo que sigue en camino por artículo: líneas de pedidos aprobados sin recibir
function enCamino(pedidos, lineas) {
  const abiertos = new Set(pedidos.filter(p => p.estado === 'pedido').map(p => p.id)), r = {};
  lineas.forEach(l => {
    const falta = Number(l.cantidad) - Number(l.recibido || 0);
    if (l.articulo_id && abiertos.has(l.pedido_id) && falta > 0) r[l.articulo_id] = (r[l.articulo_id] || 0) + falta;
  });
  return r;
}

// Lo apuntado en la ficha → { compra } o { error }. El precio es por unidad, sin IVA.
function datosCompra(b) {
  const t = v => String(v == null ? '' : v).trim().slice(0, 200) || null;
  const precio = Number(String(b.precio == null ? '' : b.precio).trim().replace(',', '.'));
  if (!t(b.proveedor)) return { error: 'Indica el proveedor' };
  if (t(b.precio) === null || !Number.isFinite(precio) || precio < 0) return { error: 'Indica el precio por unidad' };
  const cantidad = t(b.cantidad) === null ? null : numero(b.cantidad);
  if (t(b.cantidad) !== null && (cantidad === null || cantidad <= 0)) return { error: 'Cantidad no válida' };
  if (t(b.fecha) && !/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) return { error: 'Fecha no válida' };
  return { compra: { proveedor: t(b.proveedor), precio: Math.round(precio * 10000) / 10000, cantidad, nota: t(b.nota), ...(t(b.fecha) ? { fecha: b.fecha } : {}) } };
}

class ErrorUsuario extends Error {}

function registrar(app, { supabase, requiereLogin, bcrypt, enviarPush, leerDocumento, leerArchivos }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
  const subir = (req, res, next) => upload.single('archivo')(req, res, err => err ? res.status(400).json({ error: 'El archivo pesa demasiado (máximo 10 MB)' }) : next());
  const fallos = new Map();

  async function q(consulta) {
    const { data, error } = await consulta;
    if (error) {
      if (/almacen_|inventario_compras/.test(error.message || '') && /does not exist|schema cache/.test(error.message)) throw new ErrorUsuario('Falta crear las tablas (sql/almacen.sql y sql/almacen_compras.sql)');
      throw new Error(error.message);
    }
    return data || [];
  }
  async function todo(crear) {
    const r = [];
    for (let i = 0; ; i += 1000) {
      const t = await q(crear().range(i, i + 999));
      r.push(...t);
      if (t.length < 1000) return r;
    }
  }
  const ruta = (nombre, fn) => async (req, res) => {
    try {
      if (!puedeVer(req.session.usuario)) return res.status(403).json({ error: 'No autorizado para este apartado' });
      if (req.method !== 'GET' && req.session.usuario.solo_lectura) return res.status(403).json({ error: 'Tu usuario es de solo consulta' });
      res.json({ ok: true, ...(await fn(req)) });
    } catch (err) {
      if (err instanceof ErrorUsuario) return res.status(400).json({ error: err.message });
      console.error('Error en ' + nombre + ':', err);
      res.status(500).json({ error: 'Error en el almacén: ' + err.message });
    }
  };
  const soloResponsable = req => { if (!esResponsable(req.session.usuario)) throw new ErrorUsuario('Solo Leo, Jesús, Rafa y Sergio pueden hacer esto'); };
  const idDe = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new ErrorUsuario('No encontrado'); return n; };
  const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 200) || null;
  const nombreDe = u => [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario;
  const ahora = () => new Date().toISOString();
  // La tablet de una zona solo trabaja con la suya
  function areaDe(req, valor) {
    const area = ROL_AREA[req.session.usuario.rol] || String(valor || '');
    if (!AREAS[area]) throw new ErrorUsuario('Zona no válida');
    return area;
  }

  // Quién firma: el dueño del PIN. Sin PIN solo vale un responsable con su propia sesión.
  async function firmante(req) {
    const pin = String((req.body || {}).pin || '');
    if (!pin && esResponsable(req.session.usuario)) return nombreDe(req.session.usuario);
    const clave = req.sessionID || req.ip, f = fallos.get(clave);
    if (f && Date.now() - f.desde >= BLOQUEO_MS) fallos.delete(clave);
    else if (f && f.n >= MAX_FALLOS) throw new ErrorUsuario('Demasiados PIN incorrectos. Espera un par de minutos.');
    if (/^\d{4}$/.test(pin)) {
      const us = await q(supabase.from('usuarios').select('*').not('pin_hash', 'is', null));
      for (const u of us) if (u.activo !== false && await bcrypt.compare(pin, u.pin_hash)) { fallos.delete(clave); return nombreDe(u); }
    }
    const x = fallos.get(clave) || { n: 0, desde: Date.now() }; x.n++; fallos.set(clave, x);
    throw new ErrorUsuario('PIN incorrecto');
  }

  const movimientosDe = ids => todo(() => supabase.from('almacen_movimientos').select('id,articulo_id,cantidad,anulado_en').in('articulo_id', ids).order('id'));
  async function articulo(id) {
    const [a] = await q(supabase.from('almacen_articulos').select('*').eq('id', idDe(id)));
    if (!a) throw new ErrorUsuario('Artículo no encontrado');
    return a;
  }
  async function pedido(id, estado) {
    const [p] = await q(supabase.from('almacen_pedidos').select('*').eq('id', idDe(id)));
    if (!p) throw new ErrorUsuario('Pedido no encontrado');
    if (p.estado !== estado) throw new ErrorUsuario('El pedido ya no está en ese estado. Recarga la pantalla.');
    return p;
  }
  // Cada línea tiene que ser un artículo activo que esa zona pueda ver
  async function articulosDe(lineas, area) {
    const ids = lineas.map(l => l.articulo_id).filter(Boolean);
    const arts = ids.length ? await q(supabase.from('almacen_articulos').select('*').in('id', ids)) : [];
    return new Map(ids.map(id => {
      const a = arts.find(x => x.id === id && x.activo !== false && (conUniforme(x) || []).includes(area));
      if (!a) throw new ErrorUsuario('Artículo no encontrado');
      return [id, a];
    }));
  }

  app.get('/api/almacen', requiereLogin, ruta('GET almacen', async req => {
    const u = req.session.usuario, suArea = ROL_AREA[u.rol];
    const [todos, movs, pedidos, lineas] = await Promise.all([
      todo(() => supabase.from('almacen_articulos').select('*').order('categoria').order('articulo')),
      todo(() => supabase.from('almacen_movimientos').select('id,articulo_id,cantidad,anulado_en').order('id')),
      todo(() => supabase.from('almacen_pedidos').select('*').order('id', { ascending: false })),
      todo(() => supabase.from('almacen_pedido_lineas').select('*').order('id'))
    ]);
    const stock = stockPorArticulo(movs), camino = enCamino(pedidos, lineas);
    const visibles = todos.filter(a => a.activo !== false && (!suArea || (a.areas || []).includes(suArea)));
    const rutas = visibles.map(a => a.foto_ruta).filter(Boolean), fotos = {};
    if (rutas.length) {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rutas, 8 * 3600);
      (data || []).forEach(f => { fotos[f.path] = f.signedUrl; });
    }
    const nombres = new Map(todos.map(a => [a.id, a]));
    // Abiertos todos; cerrados, los 30 últimos
    let cerrados = 0;
    const lista = pedidos.filter(p => (!suArea || p.area === suArea) && (['pendiente', 'pedido'].includes(p.estado) || cerrados++ < 30))
      .map(({ albaran_ruta, ...p }) => ({ ...p, tiene_albaran: !!albaran_ruta, lineas: lineas.filter(l => l.pedido_id === p.id).map(l => {
        const a = nombres.get(l.articulo_id);
        return { id: l.id, articulo_id: l.articulo_id, nombre: a ? a.articulo : l.texto, unidad: a ? a.unidad : '', proveedor: a ? a.proveedor : null, cantidad: Number(l.cantidad), recibido: Number(l.recibido || 0) };
      }) }));
    return {
      responsable: esResponsable(u), areas: AREAS, area: suArea || null,
      articulos: visibles.map(({ foto_ruta, ...a }) => ({ ...a, areas: conUniforme(a), foto: fotos[foto_ruta] || null, stock: stock[a.id] || 0, estado: estadoStock(stock[a.id] || 0, a.minimo), en_camino: camino[a.id] || 0 })),
      pedidos: lista
    };
  }));

  // La tablet pregunta quién es antes de dejar coger o pedir
  app.post('/api/almacen/pin', requiereLogin, ruta('POST almacen/pin', async req => ({ persona: await firmante(req) })));

  app.post('/api/almacen/coger', requiereLogin, ruta('POST almacen/coger', async req => {
    const b = req.body || {}, area = areaDe(req, b.area), r = limpiarLineas(b.lineas, false);
    if (r.error) throw new ErrorUsuario(r.error);
    const persona = await firmante(req);
    const arts = await articulosDe(r.lineas, area);
    const stock = stockPorArticulo(await movimientosDe(r.lineas.map(l => l.articulo_id)));
    const filas = r.lineas.map(l => {
      const c = cantidadMovimiento('uso', l.cantidad, stock[l.articulo_id] || 0);
      if (c.error) throw new ErrorUsuario(arts.get(l.articulo_id).articulo + ': ' + c.error.toLowerCase() + '. Avisa a tu responsable para que lo recuente.');
      return { articulo_id: l.articulo_id, tipo: 'uso', cantidad: c.cantidad, area, persona };
    });
    await q(supabase.from('almacen_movimientos').insert(filas));
    return { persona };
  }));

  app.post('/api/almacen/pedidos', requiereLogin, ruta('POST almacen/pedidos', async req => {
    const b = req.body || {}, area = areaDe(req, b.area), r = limpiarLineas(b.lineas, true);
    if (r.error) throw new ErrorUsuario(r.error);
    const persona = await firmante(req);
    await articulosDe(r.lineas, area);
    const [p] = await q(supabase.from('almacen_pedidos').insert({ area, solicitado_por: persona, nota: texto(b.nota) }).select());
    await q(supabase.from('almacen_pedido_lineas').insert(r.lineas.map(l => ({ pedido_id: p.id, ...l }))));
    if (enviarPush) Promise.resolve(enviarPush(RESPONSABLES, { titulo: 'Pedido de material por aprobar', cuerpo: AREAS[area] + ': ' + persona + ' pide ' + r.lineas.length + (r.lineas.length === 1 ? ' artículo' : ' artículos'), url: '/', tag: 'almacen-' + p.id }))
      .catch(err => console.error('[Almacén] Aviso:', err.message));
    return { id: p.id, persona };
  }));

  app.post('/api/almacen/pedidos/:id/pedir', requiereLogin, ruta('POST almacen/pedir', async req => {
    soloResponsable(req);
    const p = await pedido(req.params.id, 'pendiente');
    await q(supabase.from('almacen_pedidos').update({ estado: 'pedido', pedido_por: nombreDe(req.session.usuario), pedido_en: ahora() }).eq('id', p.id));
    return {};
  }));
  app.post('/api/almacen/pedidos/:id/rechazar', requiereLogin, ruta('POST almacen/rechazar', async req => {
    soloResponsable(req);
    const p = await pedido(req.params.id, 'pendiente');
    await q(supabase.from('almacen_pedidos').update({ estado: 'rechazado', cerrado_por: nombreDe(req.session.usuario), cerrado_en: ahora() }).eq('id', p.id));
    return {};
  }));

  // Recibir: con el albarán comprobado, lo que ha llegado suma al stock. Si falta
  // algo, el pedido sigue en camino salvo que se cierre con faltas.
  app.post('/api/almacen/pedidos/:id/recibir', requiereLogin, subir, ruta('POST almacen/recibir', async req => {
    soloResponsable(req);
    const p = await pedido(req.params.id, 'pedido'), b = req.body || {};
    if (String(b.comprobado) !== 'true') throw new ErrorUsuario('Marca que has comprobado el albarán');
    let llegado;
    try { llegado = JSON.parse(b.lineas || '{}'); } catch (e) { throw new ErrorUsuario('Cantidades no válidas'); }
    const lineas = await q(supabase.from('almacen_pedido_lineas').select('*').eq('pedido_id', p.id));
    const cambios = lineas.map(l => {
      const v = llegado[l.id], n = v === undefined || v === '' ? 0 : numero(v);
      if (n === null || n < 0 || n > 10000) throw new ErrorUsuario('Cantidades no válidas');
      return { l, n };
    });
    const cerrar = String(b.cerrar) === 'true';
    if (!cambios.some(c => c.n > 0) && !cerrar) throw new ErrorUsuario('Indica cuánto ha llegado');
    let albaran = p.albaran_ruta;
    if (req.file) {
      const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'application/pdf': '.pdf' }[req.file.mimetype];
      if (!ext) throw new ErrorUsuario('El albarán tiene que ser una foto o un PDF');
      albaran = 'albaranes/' + p.id + '-' + Date.now() + ext;
      const { error } = await supabase.storage.from(BUCKET).upload(albaran, req.file.buffer, { contentType: req.file.mimetype });
      if (error) throw error;
    }
    const persona = nombreDe(req.session.usuario);
    for (const { l, n } of cambios.filter(c => c.n > 0)) {
      await q(supabase.from('almacen_pedido_lineas').update({ recibido: Math.round((Number(l.recibido || 0) + n) * 100) / 100 }).eq('id', l.id));
      if (l.articulo_id) await q(supabase.from('almacen_movimientos').insert({ articulo_id: l.articulo_id, tipo: 'entrada', cantidad: n, area: p.area, persona, pedido_id: p.id }));
    }
    const completo = cerrar || cambios.every(c => Number(c.l.recibido || 0) + c.n >= Number(c.l.cantidad));
    await q(supabase.from('almacen_pedidos').update({ albaran_ruta: albaran, ...(completo ? { estado: 'recibido', cerrado_por: persona, cerrado_en: ahora() } : {}) }).eq('id', p.id));
    return { completo };
  }));
  app.get('/api/almacen/pedidos/:id/albaran', requiereLogin, ruta('GET almacen/albaran', async req => {
    const [p] = await q(supabase.from('almacen_pedidos').select('albaran_ruta').eq('id', idDe(req.params.id)));
    if (!p || !p.albaran_ruta) throw new ErrorUsuario('Sin albarán');
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(p.albaran_ruta, 300);
    if (error) throw error;
    return { url: data.signedUrl };
  }));

  function datosArticulo(b) {
    const d = { articulo: texto(b.articulo), categoria: texto(b.categoria, 80), unidad: texto(b.unidad, 40) || 'Unidad', ubicacion: texto(b.ubicacion, 100), proveedor: texto(b.proveedor, 100) };
    if (!d.articulo) throw new ErrorUsuario('Indica el artículo');
    if (!d.categoria) throw new ErrorUsuario('Indica la categoría');
    d.minimo = numero(b.minimo === undefined || b.minimo === '' ? 1 : b.minimo);
    if (d.minimo === null || d.minimo < 0) throw new ErrorUsuario('El mínimo tiene que ser un número');
    d.areas = [].concat(b.areas || []).filter(a => AREAS[a]);
    if (!d.areas.length) throw new ErrorUsuario('Elige al menos una familia');
    return d;
  }
  // Deja el stock en lo contado (si cambia)
  async function recontar(req, a, valor) {
    const stock = stockPorArticulo(await movimientosDe([a.id]))[a.id] || 0;
    const c = cantidadMovimiento('ajuste', valor, stock);
    if (c.error === 'Ya constaba esa cantidad') return;
    if (c.error) throw new ErrorUsuario(c.error);
    await q(supabase.from('almacen_movimientos').insert({ articulo_id: a.id, tipo: 'ajuste', cantidad: c.cantidad, persona: nombreDe(req.session.usuario) }));
  }
  // «lavanderia » y «Lavandería» son la misma categoría: se usa la que ya existe
  async function sinDuplicarCategoria(d) {
    if (!d.categoria) return;
    const igual = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const todos = await todo(() => supabase.from('almacen_articulos').select('categoria').order('categoria'));
    const ya = todos.find(a => igual(a.categoria) === igual(d.categoria));
    if (ya) d.categoria = ya.categoria;
  }
  app.post('/api/almacen/articulos', requiereLogin, ruta('POST almacen/articulos', async req => {
    soloResponsable(req);
    const b = req.body || {}, d = datosArticulo(b);
    const hay = b.stock === undefined || b.stock === '' ? 0 : numero(b.stock);
    if (hay === null || hay < 0) throw new ErrorUsuario('La cantidad que hay no es válida');
    await sinDuplicarCategoria(d);
    const [a] = await q(supabase.from('almacen_articulos').insert({ ...d, creado_por: nombreDe(req.session.usuario) }).select());
    if (hay > 0) await recontar(req, a, hay);
    return { id: a.id };
  }));
  app.put('/api/almacen/articulos/:id', requiereLogin, ruta('PUT almacen/articulos', async req => {
    soloResponsable(req);
    const a = await articulo(req.params.id), b = req.body || {};
    const d = b.activo === false ? { activo: false } : datosArticulo(b);
    if (b.stock !== undefined && b.stock !== '') await recontar(req, a, b.stock);
    // Al editar sin cambiar de categoría se respeta la que tiene
    if (d.categoria !== a.categoria) await sinDuplicarCategoria(d);
    await q(supabase.from('almacen_articulos').update(d).eq('id', a.id));
    return {};
  }));
  app.post('/api/almacen/articulos/:id/foto', requiereLogin, subir, ruta('POST almacen/foto', async req => {
    soloResponsable(req);
    const a = await articulo(req.params.id);
    if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) throw new ErrorUsuario('La foto tiene que ser JPG, PNG o WEBP');
    const destino = 'fotos/' + a.id + '-' + Date.now() + '.' + req.file.mimetype.split('/')[1];
    const { error } = await supabase.storage.from(BUCKET).upload(destino, req.file.buffer, { contentType: req.file.mimetype });
    if (error) throw error;
    await q(supabase.from('almacen_articulos').update({ foto_ruta: destino }).eq('id', a.id));
    if (a.foto_ruta) await supabase.storage.from(BUCKET).remove([a.foto_ruta]);
    return {};
  }));

  // ── Ficha del artículo: a quién se compra y cuánto se paga ──
  // origen = 'almacen' o 'vehiculos'. Las tablets no ven precios.
  const TABLA_ORIGEN = { almacen: 'almacen_articulos', vehiculos: 'vehiculos_inventario' };
  async function fichaDe(req) {
    if (!ROLES_PANEL.includes(req.session.usuario.rol)) throw new ErrorUsuario('No autorizado para ver precios');
    const origen = req.params.origen, id = idDe(req.params.id);
    if (!TABLA_ORIGEN[origen]) throw new ErrorUsuario('Artículo no encontrado');
    const [a] = await q(supabase.from(TABLA_ORIGEN[origen]).select('id').eq('id', id));
    if (!a) throw new ErrorUsuario('Artículo no encontrado');
    return { origen, id };
  }
  // Proveedores conocidos, para elegirlos al apuntar un precio o dar de alta un artículo
  app.get('/api/almacen/proveedores', requiereLogin, ruta('GET almacen/proveedores', async req => {
    soloResponsable(req);
    const listas = await Promise.all(['facturas_proveedores', 'albaranes_proveedores', 'inventario_compras', 'almacen_articulos']
      .map(t => todo(() => supabase.from(t).select('proveedor').order('proveedor'))));
    const nombres = new Map();
    listas.flat().forEach(f => { const n = String(f.proveedor || '').trim(); if (n && !nombres.has(n.toLowerCase())) nombres.set(n.toLowerCase(), n); });
    return { proveedores: [...nombres.values()].sort((a, b) => a.localeCompare(b, 'es')) };
  }));
  app.get('/api/almacen/ficha/:origen/:id', requiereLogin, ruta('GET almacen/ficha', async req => {
    const { origen, id } = await fichaDe(req);
    const filas = await q(supabase.from('inventario_compras').select('*').eq('origen', origen).eq('articulo_id', id).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200));
    return { compras: filas.filter(c => !c.anulado_en), puede: esResponsable(req.session.usuario) };
  }));
  app.post('/api/almacen/ficha/:origen/:id', requiereLogin, ruta('POST almacen/ficha', async req => {
    soloResponsable(req);
    const { origen, id } = await fichaDe(req), c = datosCompra(req.body || {});
    if (c.error) throw new ErrorUsuario(c.error);
    await q(supabase.from('inventario_compras').insert({ ...c.compra, origen, articulo_id: id, registrado_por: nombreDe(req.session.usuario) }));
    return {};
  }));
  app.put('/api/almacen/compras/:id', requiereLogin, ruta('PUT almacen/compras', async req => {
    soloResponsable(req);
    const c = datosCompra(req.body || {});
    if (c.error) throw new ErrorUsuario(c.error);
    await q(supabase.from('inventario_compras').update({ cantidad: null, nota: null, ...c.compra }).eq('id', idDe(req.params.id)));
    return {};
  }));
  app.delete('/api/almacen/compras/:id', requiereLogin, ruta('DELETE almacen/compras', async req => {
    soloResponsable(req);
    await q(supabase.from('inventario_compras').update({ anulado_en: ahora(), anulado_por: nombreDe(req.session.usuario) }).eq('id', idDe(req.params.id)));
    return {};
  }));

  app.get('/api/almacen/movimientos', requiereLogin, ruta('GET almacen/movimientos', async req => {
    soloResponsable(req);
    const movs = await q(supabase.from('almacen_movimientos').select('*').order('id', { ascending: false }).limit(300));
    const arts = await todo(() => supabase.from('almacen_articulos').select('id,articulo').order('id'));
    return { movimientos: movs.map(m => ({ ...m, articulo: (arts.find(a => a.id === m.articulo_id) || {}).articulo || '' })) };
  }));
  // Botones − y + de la tabla: un responsable apunta lo que sale o entra
  app.post('/api/almacen/movimientos', requiereLogin, ruta('POST almacen/movimientos', async req => {
    soloResponsable(req);
    const b = req.body || {}, a = await articulo(b.articulo_id);
    if (!['uso', 'entrada'].includes(b.tipo)) throw new ErrorUsuario('Movimiento no válido');
    const stock = stockPorArticulo(await movimientosDe([a.id]))[a.id] || 0;
    const c = cantidadMovimiento(b.tipo, b.cantidad, stock);
    if (c.error) throw new ErrorUsuario(c.error);
    await q(supabase.from('almacen_movimientos').insert({ articulo_id: a.id, tipo: b.tipo, cantidad: c.cantidad, area: AREAS[b.area] ? b.area : null, persona: nombreDe(req.session.usuario), nota: texto(b.nota) }));
    return {};
  }));
  // ── Cargar en el stock un albarán o una factura subidos en Proveedores ──
  // (lib/almacenAlbaran.js). Lo que ya entró por el otro documento no se vuelve a sumar.
  const apuntesDocumento = () => todo(() => supabase.from('almacen_movimientos').select('id,articulo_id,cantidad,nota,anulado_en').order('id'))
    .then(l => l.filter(m => !m.anulado_en && MARCA.test(m.nota || '')));
  const hay = (apuntes, tipo, id) => apuntes.some(m => m.nota.startsWith(prefijo(tipo, id)));
  const listaAlbaranes = () => q(supabase.from('albaranes_proveedores').select('*').order('fecha', { ascending: false }).limit(300));
  const listaFacturas = () => q(supabase.from('facturas_proveedores').select('file_id,proveedor,numero,fecha,concepto,albaranes,es_rectificativa').order('fecha', { ascending: false }).limit(300));
  const cargando = new Set();
  async function documento(req) {
    const tipo = req.params.tipo, id = String(req.params.id);
    if (tipo !== 'albaran' && tipo !== 'factura') throw new ErrorUsuario('Documento no encontrado');
    const [d] = await q(tipo === 'albaran' ? supabase.from('albaranes_proveedores').select('*').eq('id', id) : supabase.from('facturas_proveedores').select('*').eq('file_id', id));
    if (!d) throw new ErrorUsuario('Documento no encontrado');
    return { ...d, tipo, clave: id, file_id: d.file_id };
  }
  // Unidades por artículo que ya entraron con los documentos relacionados
  async function yaEntrado(doc, apuntes) {
    const otros = doc.tipo === 'factura'
      ? (await listaAlbaranes()).filter(a => cubre(doc, a)).map(a => prefijo('albaran', a.id))
      : (await listaFacturas()).filter(f => cubre(f, doc)).map(f => prefijo('factura', f.file_id));
    const r = {};
    apuntes.filter(m => otros.some(p => m.nota.startsWith(p))).forEach(m => { r[m.articulo_id] = (r[m.articulo_id] || 0) + Number(m.cantidad); });
    return r;
  }
  // Entradas que no vienen de un documento (pedido, a mano o recuento) desde unos
  // días antes de su fecha: puede que ese material ya esté contado
  async function entradasSueltas(doc) {
    const base = doc.fecha ? new Date(String(doc.fecha).slice(0, 10) + 'T00:00:00Z') : new Date(Date.now() - 12 * 864e5);
    const desde = new Date(base.getTime() - 3 * 864e5).toISOString();
    const movs = await todo(() => supabase.from('almacen_movimientos').select('*').order('id'));
    const r = {};
    movs.filter(m => !m.anulado_en && Number(m.cantidad) > 0 && m.tipo !== 'uso' && !MARCA.test(m.nota || '') && String(m.creado_en) >= desde)
      .forEach(m => (r[m.articulo_id] = r[m.articulo_id] || []).push({ cantidad: Number(m.cantidad), fecha: String(m.creado_en).slice(0, 10), como: m.pedido_id ? 'de un pedido' : m.tipo === 'ajuste' ? 'por recuento' : 'a mano' }));
    return r;
  }
  // Precios ya apuntados desde un documento (aunque no sumara)
  const nombreDoc = d => (d.tipo === 'factura' ? 'Factura ' : 'Albarán ') + (d.numero || d.clave || d.id);
  const comprasDocumento = () => todo(() => supabase.from('inventario_compras').select('*').order('id'))
    .then(l => new Set(l.filter(c => !c.anulado_en).map(c => c.proveedor + '|' + c.nota)));
  app.get('/api/almacen/documentos', requiereLogin, ruta('GET almacen/documentos', async req => {
    soloResponsable(req);
    const [albaranes, facturas, apuntes, compras] = await Promise.all([listaAlbaranes(), listaFacturas(), apuntesDocumento(), comprasDocumento()]);
    const docs = albaranes.map(a => ({ tipo: 'albaran', id: a.id, proveedor: a.proveedor, numero: a.numero, fecha: a.fecha, concepto: a.concepto, cargado: hay(apuntes, 'albaran', a.id) }))
      .concat(facturas.filter(f => !f.es_rectificativa).map(f => ({ tipo: 'factura', id: f.file_id, proveedor: f.proveedor, numero: f.numero, fecha: f.fecha, concepto: f.concepto, cargado: hay(apuntes, 'factura', f.file_id) })));
    docs.forEach(d => { d.precios = compras.has(d.proveedor + '|' + nombreDoc(d)); });
    return { documentos: docs.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))) };
  }));
  app.get('/api/almacen/documentos/:tipo/:id/lineas', requiereLogin, ruta('GET almacen/documentos/lineas', async req => {
    soloResponsable(req);
    const doc = await documento(req);
    return casar(doc, await leerDocumento(doc.file_id));
  }));
  // Lo mismo con un documento que se está revisando y aún no está guardado. Con
  // «lineas» no se vuelve a leer: solo se casan otra vez (cambió proveedor o tipo).
  const subidaDoc = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }).array('archivos', 15);
  const recibir = (req, res, next) => subidaDoc(req, res, e => (e ? res.status(400).json({ error: 'No se ha podido recibir el archivo' }) : next()));
  app.post('/api/almacen/lineas-documento', requiereLogin, recibir, ruta('POST almacen/lineas-documento', async req => {
    soloResponsable(req);
    let b;
    try { b = JSON.parse(req.body.datos); } catch (e) { throw new ErrorUsuario('Faltan los datos del documento'); }
    const doc = { tipo: b.tipo === 'factura' ? 'factura' : 'albaran', proveedor: texto(b.proveedor), numero: texto(b.numero), fecha: /^\d{4}-\d{2}-\d{2}$/.test(b.fecha || '') ? b.fecha : null, albaranes: [].concat(b.albaranes || []).map(String) };
    const leidas = Array.isArray(b.lineas) ? b.lineas.slice(0, 200).map(l => ({ descripcion: texto(l.descripcion) || '', cantidad: Number(l.cantidad) || 0, precio: Number(l.precio) || 0, unidad: texto(l.unidad, 40) || 'Unidad', envase_dudoso: !!l.envase_dudoso })) : await leerArchivos(req.files);
    return casar(doc, leidas);
  }));
  // Líneas leídas → a qué artículo van y cuánto falta por sumar
  async function casar(doc, lineas) {
    const [arts, apuntes] = await Promise.all([todo(() => supabase.from('almacen_articulos').select('*').order('id')), apuntesDocumento()]);
    const activos = arts.filter(x => x.activo !== false), ya = await yaEntrado(doc, apuntes), sueltas = await entradasSueltas(doc);
    return { lineas: lineas.map(l => {
      const articulo_id = emparejar(l.descripcion, activos, apuntes);
      const entrado = Math.min(ya[articulo_id] || 0, l.cantidad);
      if (entrado) ya[articulo_id] -= entrado;
      return { ...l, articulo_id, avisos: (sueltas[articulo_id] || []).slice(-3), ya: entrado, sumar: Math.round((l.cantidad - entrado) * 100) / 100 };
    }), relacionado: Object.keys(ya).length > 0 };
  }
  app.post('/api/almacen/documentos/:tipo/:id/cargar', requiereLogin, ruta('POST almacen/documentos/cargar', async req => {
    soloResponsable(req);
    const doc = await documento(req), b = req.body || {}, persona = nombreDe(req.session.usuario);
    const area = AREAS[b.area] ? b.area : 'almacen', marca = prefijo(doc.tipo, doc.clave);
    const nombre = (doc.tipo === 'factura' ? 'Factura ' : 'Albarán ') + (doc.numero || doc.clave);
    if (cargando.has(marca)) throw new ErrorUsuario('Ya se está cargando');
    cargando.add(marca);
    try {
      if (hay(await apuntesDocumento(), doc.tipo, doc.clave)) throw new ErrorUsuario('Este documento ya está cargado');
      // Todo se comprueba antes de guardar nada. Cantidad 0 = solo apuntar el precio
      const lineas = [];
      for (const l of [].concat(b.lineas || []).slice(0, 100)) {
        const n = numero(l.cantidad), precio = numero(l.precio) || 0, descripcion = texto(l.descripcion) || '';
        if (n === null || n < 0 || n > 10000) throw new ErrorUsuario('Revisa las cantidades');
        if (l.articulo_id === 'nuevo' && !descripcion) throw new ErrorUsuario('Falta el nombre del artículo nuevo');
        if (n === 0 && (l.articulo_id === 'nuevo' || !precio)) continue;
        lineas.push({ n, precio, descripcion, area: AREAS[l.area] ? l.area : area, unidad: texto(l.unidad, 40) || 'Unidad', art: l.articulo_id === 'nuevo' ? null : await articulo(l.articulo_id) });
      }
      if (!lineas.length) throw new ErrorUsuario('No hay nada que meter');
      for (const l of lineas) {
        if (!l.art) [l.art] = await q(supabase.from('almacen_articulos').insert({ articulo: l.descripcion, categoria: l.area === 'uniforme' ? 'Uniformes' : 'Sin clasificar', unidad: l.unidad, minimo: 1, areas: [l.area], proveedor: doc.proveedor, creado_por: persona }).select());
        if (l.n > 0) await q(supabase.from('almacen_movimientos').insert({ articulo_id: l.art.id, tipo: 'entrada', cantidad: l.n, area: l.area, persona, nota: marca + l.descripcion }));
        if (l.precio > 0) await q(supabase.from('inventario_compras').insert({ origen: 'almacen', articulo_id: l.art.id, proveedor: doc.proveedor, precio: l.precio, cantidad: l.n || null, nota: nombre, registrado_por: persona, ...(doc.fecha ? { fecha: String(doc.fecha).slice(0, 10) } : {}) }));
      }
      const pedidos = await cerrarPedidos(lineas, persona);
      return { lineas: lineas.length, pedidos };
    } finally { cargando.delete(marca); }
  }));
  // Inventario desde el móvil (public/recuento.js): deja el stock en lo contado
  app.post('/api/almacen/recuento', requiereLogin, ruta('POST almacen/recuento', async req => {
    soloResponsable(req);
    // Todo se comprueba antes de guardar nada
    const lineas = [];
    for (const l of [].concat((req.body || {}).lineas || []).slice(0, 500)) {
      const n = numero(l.stock);
      if (n === null || n < 0 || n > 100000) throw new ErrorUsuario('Revisa las cantidades');
      lineas.push({ n, art: await articulo(l.articulo_id) });
    }
    if (!lineas.length) throw new ErrorUsuario('No hay cambios que guardar');
    for (const l of lineas) await recontar(req, l.art, l.n);
    return { lineas: lineas.length };
  }));
  // Un apunte equivocado se anula (no se borra)
  // Lo que entra con un albarán o factura se descuenta de los pedidos abiertos de
  // ese artículo (del más antiguo al más nuevo) para que no queden pendientes.
  // Las existencias ya las ha sumado el documento: aquí no se vuelven a sumar.
  async function cerrarPedidos(entradas, persona) {
    const [abiertos, todas] = await Promise.all([
      todo(() => supabase.from('almacen_pedidos').select('*').in('estado', ['pendiente', 'pedido']).order('id')),
      todo(() => supabase.from('almacen_pedido_lineas').select('*').order('id'))
    ]);
    const queda = new Map();
    entradas.forEach(e => queda.set(e.art.id, (queda.get(e.art.id) || 0) + e.n));
    const cerrados = [];
    for (const p of abiertos) {
      const lineas = todas.filter(l => l.pedido_id === p.id);
      let tocado = false;
      for (const l of lineas) {
        const falta = Number(l.cantidad) - Number(l.recibido || 0), n = Math.min(falta, queda.get(l.articulo_id) || 0);
        if (!(n > 0)) continue;
        l.recibido = Math.round((Number(l.recibido || 0) + n) * 100) / 100;
        queda.set(l.articulo_id, queda.get(l.articulo_id) - n);
        tocado = true;
        await q(supabase.from('almacen_pedido_lineas').update({ recibido: l.recibido }).eq('id', l.id));
      }
      if (!tocado) continue;
      const completo = lineas.every(l => Number(l.recibido || 0) >= Number(l.cantidad));
      if (completo) cerrados.push(p.id);
      await q(supabase.from('almacen_pedidos').update(completo ? { estado: 'recibido', cerrado_por: persona, cerrado_en: ahora() } : { estado: 'pedido' }).eq('id', p.id));
    }
    return cerrados;
  }

  // Anular un pedido que aún no se ha aprobado (o ya rechazado): desaparece de la lista
  app.delete('/api/almacen/pedidos/:id', requiereLogin, ruta('DELETE almacen/pedidos', async req => {
    soloResponsable(req);
    const [p] = await q(supabase.from('almacen_pedidos').select('*').eq('id', idDe(req.params.id)));
    if (!p || !['pendiente', 'rechazado'].includes(p.estado)) throw new ErrorUsuario('Solo se puede anular un pedido sin aprobar. Recarga la pantalla.');
    await q(supabase.from('almacen_pedido_lineas').delete().eq('pedido_id', p.id));
    await q(supabase.from('almacen_pedidos').delete().eq('id', p.id));
    return {};
  }));

  app.delete('/api/almacen/movimientos/:id', requiereLogin, ruta('DELETE almacen/movimientos', async req => {
    soloResponsable(req);
    const [m] = await q(supabase.from('almacen_movimientos').select('*').eq('id', idDe(req.params.id)));
    if (!m || m.anulado_en) throw new ErrorUsuario('Ya estaba anulado');
    if (m.pedido_id) throw new ErrorUsuario('Es la entrada de un pedido: corrígelo con un recuento del artículo');
    const stock = stockPorArticulo(await movimientosDe([m.articulo_id]))[m.articulo_id] || 0;
    if (stock - Number(m.cantidad) < 0) throw new ErrorUsuario('No se puede anular: el stock quedaría en negativo');
    await q(supabase.from('almacen_movimientos').update({ anulado_en: ahora(), anulado_por: nombreDe(req.session.usuario) }).eq('id', m.id));
    return {};
  }));
}

module.exports = { registrar, datosCompra, limpiarLineas, enCamino, esResponsable, puedeVer };
