// Inventario del garaje (Vehículos → Inventario): repuestos y consumibles.
// Lógica pura (test/vehiculosInventario.test.js) y API /api/vehiculos/inventario*.
// El stock = suma de los movimientos sin anular. Ver sql/vehiculos_inventario.sql
const TIPOS = ['entrada', 'uso', 'ajuste'];
const CAMPOS = ['categoria', 'subtipo', 'articulo', 'referencia', 'especificacion', 'unidad', 'minimo', 'ubicacion', 'para_toda', 'compatible_texto', 'notas', 'revisar', 'activo'];
const redondear = n => Math.round(n * 100) / 100;

// "1,5" → 1.5; null si no es un número
function numero(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? redondear(v) : null;
  const t = String(v == null ? '' : v).trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? redondear(Number(t)) : null;
}

// { articulo_id: stock }
function stockPorArticulo(movimientos) {
  const s = {};
  (movimientos || []).forEach(m => { if (!m.anulado_en) s[m.articulo_id] = redondear((s[m.articulo_id] || 0) + Number(m.cantidad)); });
  return s;
}

const estadoStock = (stock, minimo) => (stock <= 0 ? 'agotado' : stock < Number(minimo) ? 'reponer' : 'ok');

// Cantidad con signo de un movimiento nuevo, o { error }. En «ajuste» lo que se
// escribe es lo que HAY contado, y se guarda la diferencia.
function cantidadMovimiento(tipo, valor, stock) {
  if (!TIPOS.includes(tipo)) return { error: 'Tipo de movimiento no válido' };
  const n = numero(valor);
  if (n === null || n > 100000) return { error: 'Indica la cantidad' };
  if (tipo === 'ajuste') {
    if (n < 0) return { error: 'Lo contado no puede ser negativo' };
    const dif = redondear(n - stock);
    return dif === 0 ? { error: 'Ya constaba esa cantidad' } : { cantidad: dif };
  }
  if (n <= 0) return { error: 'La cantidad tiene que ser mayor que cero' };
  if (tipo === 'uso' && n > stock) return { error: 'Solo quedan ' + String(stock).replace('.', ',') };
  return { cantidad: tipo === 'uso' ? -n : n };
}

// Une los repuestos repetidos de un mantenimiento: [{ articulo_id, cantidad }]
function unirRepuestos(lista) {
  const por = new Map();
  for (const r of Array.isArray(lista) ? lista : []) {
    const id = Number(r && r.articulo_id), n = numero(r && r.cantidad);
    if (!Number.isInteger(id) || id <= 0) return { error: 'Repuesto no válido' };
    if (n === null || n <= 0) return { error: 'Indica la cantidad de cada repuesto' };
    por.set(id, redondear((por.get(id) || 0) + n));
  }
  return { repuestos: [...por].map(([articulo_id, cantidad]) => ({ articulo_id, cantidad })) };
}

// ctx = piezas de vehiculosRutas.js. Devuelve lo que usan los mantenimientos.
function montar(app, ctx) {
  const { supabase, base, mw, q, ruta, quien, idDe, selectTodo, ErrorUsuario, subirFoto, bucket, choferesRutas } = ctx;
  const url = base + '/inventario';
  const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 300) || null;

  async function articulo(id) {
    const [a] = await q(supabase.from('vehiculos_inventario').select('*').eq('id', idDe(id)));
    if (!a) throw new ErrorUsuario('Artículo no encontrado');
    return a;
  }
  async function stockDe(ids) {
    return stockPorArticulo(await selectTodo('vehiculos_inventario_movimientos', 'id,articulo_id,cantidad,anulado_en', c => c.in('articulo_id', ids)));
  }
  // Se validan antes de escribir nada, para no dejar el artículo a medias
  async function vehiculosValidos(ids) {
    if (ids === undefined) return null;
    if (!Array.isArray(ids)) throw new ErrorUsuario('Vehículos no válidos');
    const unicos = [...new Set(ids.map(idDe))];
    if (!unicos.length) return [];
    const hay = await q(supabase.from('vehiculos').select('id').in('id', unicos));
    if (hay.length !== unicos.length) throw new ErrorUsuario('Vehículo no encontrado');
    return unicos;
  }
  async function ponerVehiculos(id, ids) {
    if (!ids) return;
    const actuales = (await q(supabase.from('vehiculos_inventario_vehiculos').select('vehiculo_id').eq('articulo_id', id))).map(x => x.vehiculo_id);
    const faltan = ids.filter(v => !actuales.includes(v)), sobran = actuales.filter(v => !ids.includes(v));
    if (faltan.length) await q(supabase.from('vehiculos_inventario_vehiculos').insert(faltan.map(v => ({ articulo_id: id, vehiculo_id: v }))));
    if (sobran.length) await q(supabase.from('vehiculos_inventario_vehiculos').delete().eq('articulo_id', id).in('vehiculo_id', sobran));
  }

  app.get(url, mw, ruta('GET inventario', async req => {
    const [articulos, enlaces, movs, vehiculos, personas] = await Promise.all([
      selectTodo('vehiculos_inventario', '*'),
      selectTodo('vehiculos_inventario_vehiculos', '*', null, ['articulo_id', 'vehiculo_id']),
      selectTodo('vehiculos_inventario_movimientos', 'id,articulo_id,cantidad,anulado_en'),
      q(supabase.from('vehiculos').select('id,matricula,marca,modelo').eq('activo', true).order('id')),
      choferesRutas()
    ]);
    const stock = stockPorArticulo(movs), por = {};
    enlaces.forEach(e => { (por[e.articulo_id] = por[e.articulo_id] || []).push(e.vehiculo_id); });
    const rutasFoto = articulos.map(a => a.foto_ruta).filter(Boolean), fotos = {};
    if (rutasFoto.length) {
      const { data } = await supabase.storage.from(bucket).createSignedUrls(rutasFoto, 8 * 3600);
      (data || []).forEach(f => { fotos[f.path] = f.signedUrl; });
    }
    return {
      vehiculos, personas,
      articulos: articulos.filter(a => req.query.inactivos === '1' || a.activo !== false).map(({ foto_ruta, ...a }) => {
        const s = stock[a.id] || 0;
        return { ...a, tiene_foto: !!foto_ruta, foto: fotos[foto_ruta] || null, vehiculos: por[a.id] || [], stock: s, estado: estadoStock(s, a.minimo) };
      })
    };
  }));

  app.get(url + '/:aid/movimientos', mw, ruta('GET inventario/movimientos', async req => {
    const a = await articulo(req.params.aid);
    return { movimientos: await q(supabase.from('vehiculos_inventario_movimientos').select('*').eq('articulo_id', a.id).order('id', { ascending: false }).limit(200)) };
  }));

  function datosArticulo(body, nuevo) {
    const d = {};
    CAMPOS.forEach(c => { if (body[c] !== undefined) d[c] = c === 'para_toda' || c === 'activo' ? body[c] === true : texto(body[c], 500); });
    if ((nuevo || d.categoria !== undefined) && !d.categoria) throw new ErrorUsuario('Indica la categoría');
    if ((nuevo || d.articulo !== undefined) && !d.articulo) throw new ErrorUsuario('Indica el artículo');
    if (d.unidad === null) d.unidad = 'Unidad';
    if (d.minimo !== undefined) {
      d.minimo = numero(d.minimo);
      if (d.minimo === null || d.minimo < 0) throw new ErrorUsuario('El mínimo tiene que ser un número');
    }
    return d;
  }

  app.post(url, mw, ruta('POST inventario', async req => {
    const b = req.body || {};
    const d = datosArticulo(b, true);
    const ids = await vehiculosValidos(b.vehiculos);
    const inicial = b.stock === undefined || b.stock === '' ? 0 : numero(b.stock);
    if (inicial === null || inicial < 0) throw new ErrorUsuario('La cantidad inicial no es válida');
    const [a] = await q(supabase.from('vehiculos_inventario').insert({ ...d, creado_por: quien(req), actualizado_por: quien(req) }).select());
    await ponerVehiculos(a.id, ids);
    if (inicial > 0) await q(supabase.from('vehiculos_inventario_movimientos').insert({ articulo_id: a.id, tipo: 'ajuste', cantidad: inicial, nota: 'Alta', registrado_por: quien(req) }));
    return { id: a.id };
  }));

  app.put(url + '/:aid', mw, ruta('PUT inventario', async req => {
    const a = await articulo(req.params.aid), b = req.body || {};
    const d = datosArticulo(b, false);
    const ids = await vehiculosValidos(b.vehiculos);
    await q(supabase.from('vehiculos_inventario').update({ ...d, actualizado_por: quien(req), actualizado_en: new Date().toISOString() }).eq('id', a.id));
    await ponerVehiculos(a.id, ids);
    return {};
  }));

  app.post(url + '/:aid/movimientos', mw, ruta('POST inventario/movimientos', async req => {
    const a = await articulo(req.params.aid), b = req.body || {};
    if (a.activo === false) throw new ErrorUsuario('Este artículo está retirado');
    const stock = (await stockDe([a.id]))[a.id] || 0;
    const r = cantidadMovimiento(b.tipo, b.cantidad, stock);
    if (r.error) throw new ErrorUsuario(r.error);
    const [vehiculo_id] = b.tipo === 'uso' && b.vehiculo_id ? await vehiculosValidos([b.vehiculo_id]) : [null];
    await q(supabase.from('vehiculos_inventario_movimientos').insert({
      articulo_id: a.id, tipo: b.tipo, cantidad: r.cantidad, vehiculo_id, persona: texto(b.persona, 80), nota: texto(b.nota), registrado_por: quien(req)
    }));
    return { stock: redondear(stock + r.cantidad) };
  }));

  app.delete(url + '/movimientos/:mid', mw, ruta('DELETE inventario/movimientos', async req => {
    const [m] = await q(supabase.from('vehiculos_inventario_movimientos').select('*').eq('id', idDe(req.params.mid)));
    if (!m) throw new ErrorUsuario('Movimiento no encontrado');
    if (m.anulado_en) throw new ErrorUsuario('Ya estaba anulado');
    if (m.mantenimiento_id) throw new ErrorUsuario('Es de un mantenimiento: se anula al borrar ese mantenimiento en la ficha del vehículo');
    const stock = (await stockDe([m.articulo_id]))[m.articulo_id] || 0;
    if (stock - Number(m.cantidad) < 0) throw new ErrorUsuario('No se puede anular: el stock quedaría en negativo. Haz un recuento.');
    await q(supabase.from('vehiculos_inventario_movimientos').update({ anulado_por: quien(req), anulado_en: new Date().toISOString() }).eq('id', m.id));
    return {};
  }));

  app.post(url + '/:aid/foto', mw, subirFoto, ruta('POST inventario/foto', async req => {
    const a = await articulo(req.params.aid);
    if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) throw new ErrorUsuario('La foto tiene que ser JPG, PNG o WEBP');
    const destino = 'inventario/' + a.id + '-' + Date.now() + '.' + req.file.mimetype.split('/')[1];
    const { error } = await supabase.storage.from(bucket).upload(destino, req.file.buffer, { contentType: req.file.mimetype });
    if (error) throw error;
    await q(supabase.from('vehiculos_inventario').update({ foto_ruta: destino, actualizado_por: quien(req), actualizado_en: new Date().toISOString() }).eq('id', a.id));
    if (a.foto_ruta) await supabase.storage.from(bucket).remove([a.foto_ruta]);
    return {};
  }));
  app.get(url + '/:aid/foto', mw, ruta('GET inventario/foto', async req => {
    const a = await articulo(req.params.aid);
    if (!a.foto_ruta) throw new ErrorUsuario('Sin foto');
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(a.foto_ruta, 300);
    if (error) throw error;
    return { url: data.signedUrl };
  }));

  // ── Mantenimientos ── todo se comprueba ANTES de guardar la visita
  async function prepararRepuestos(lista) {
    const r = unirRepuestos(lista);
    if (r.error) throw new ErrorUsuario(r.error);
    if (!r.repuestos.length) return [];
    const ids = r.repuestos.map(x => x.articulo_id);
    const [arts, stock] = await Promise.all([q(supabase.from('vehiculos_inventario').select('id,articulo,activo').in('id', ids)), stockDe(ids)]);
    r.repuestos.forEach(x => {
      const a = arts.find(y => y.id === x.articulo_id && y.activo !== false);
      if (!a) throw new ErrorUsuario('Repuesto no encontrado');
      const c = cantidadMovimiento('uso', x.cantidad, stock[a.id] || 0);
      if (c.error) throw new ErrorUsuario(a.articulo + ': ' + c.error.toLowerCase());
    });
    return r.repuestos;
  }
  async function descontarRepuestos(req, repuestos, vehiculoId, mantenimientoId) {
    if (!repuestos.length) return;
    await q(supabase.from('vehiculos_inventario_movimientos').insert(repuestos.map(x => ({
      articulo_id: x.articulo_id, tipo: 'uso', cantidad: -x.cantidad, vehiculo_id: vehiculoId, mantenimiento_id: mantenimientoId, registrado_por: quien(req)
    }))));
  }
  const devolverRepuestos = (req, mantenimientoId) => q(supabase.from('vehiculos_inventario_movimientos')
    .update({ anulado_por: quien(req), anulado_en: new Date().toISOString(), nota: 'Mantenimiento borrado' })
    .eq('mantenimiento_id', mantenimientoId).is('anulado_en', null));
  // Al editar un mantenimiento: quita (vuelven al inventario) solo los usos que son suyos
  async function quitarRepuestos(req, mantenimientoId, movIds) {
    const ids = (Array.isArray(movIds) ? movIds : []).map(Number).filter(n => Number.isInteger(n) && n > 0);
    if (!ids.length) return;
    const movs = await q(supabase.from('vehiculos_inventario_movimientos').select('id').in('id', ids).eq('mantenimiento_id', mantenimientoId).is('anulado_en', null));
    if (movs.length !== ids.length) throw new ErrorUsuario('Ese repuesto no es de este mantenimiento');
    await q(supabase.from('vehiculos_inventario_movimientos')
      .update({ anulado_por: quien(req), anulado_en: new Date().toISOString(), nota: 'Quitado del mantenimiento' }).in('id', ids));
  }
  // [{ id, mantenimiento_id, articulo, cantidad }] de un vehículo (id = el movimiento)
  async function repuestosDeVehiculo(vehiculoId) {
    const movs = await selectTodo('vehiculos_inventario_movimientos', 'id,articulo_id,cantidad,mantenimiento_id', c => c.eq('vehiculo_id', vehiculoId).not('mantenimiento_id', 'is', null).is('anulado_en', null));
    if (!movs.length) return [];
    const arts = await q(supabase.from('vehiculos_inventario').select('id,articulo').in('id', [...new Set(movs.map(m => m.articulo_id))]));
    return movs.map(m => ({ id: m.id, mantenimiento_id: m.mantenimiento_id, articulo: (arts.find(a => a.id === m.articulo_id) || {}).articulo || '', cantidad: -Number(m.cantidad) }));
  }
  return { prepararRepuestos, descontarRepuestos, devolverRepuestos, quitarRepuestos, repuestosDeVehiculo };
}

module.exports = { montar, numero, stockPorArticulo, estadoStock, cantidadMovimiento, unirRepuestos };
