// Panel de Tareas (dic 2026) — /api/tareas/*. Tablero tipo Trello para todo el
// equipo: columnas por fase, tarjetas con área, responsable (un usuario del
// panel), prioridad, fecha límite, horas y coste previstos / reales, checklist
// y comentarios. Tablas en sql/tareas.sql; pantalla en public/pantallas/tareas.js.
// Subtareas (14 dic 2026): una tarea grande (padre_id = null) agrupa tareas más
// pequeñas (padre_id = su id), un solo nivel. Su avance = subtareas hechas / total.
// Adjuntos y facturas (14 dic 2026): imágenes/documentos (bucket tareas-adjuntos) y
// facturas de proveedor asociadas. Coste real total = compras (base de sus facturas)
// + tiempo (horas reales × €/hora) + otros gastos (columna coste_real).
const multer = require('multer');
const misTareas = require('./misTareas');
const tareaDeAveria = require('./tareaDeAveria');
const archivosInc = require('./incidenciasArchivos');
const { TIPOS: TIPOS_INCIDENCIA, ROLES: ROLES_INCIDENCIA } = require('./incidencias');
//
// Quién: Dirección, Contabilidad, Logística y Comercial (las tablets no). Todos
// ven y mueven todas las tareas (es un tablero común). Archivar: quien la creó,
// su responsable o Dirección. Nada se borra: los comentarios y cambios de fase
// o de responsable quedan en tareas_seguimiento.

const ROLES = ['Direccion', 'Contabilidad', 'Logistica', 'Comercial'];
// 24 dic 2026, Sergio: + Office, Lavandería, Rutas, Vehículos, Personal y Compras (sql/areas_nuevas.sql)
const AREAS = { comercial: 'Comercial', almacen: 'Almacén', office: 'Office', lavanderia: 'Lavandería', rutas: 'Rutas', vehiculos: 'Vehículos', compras: 'Compras', administracion: 'Administración', personal: 'Personal', naves: 'Naves', mantenimiento: 'Mantenimiento', sistemas: 'Sistemas' };
// Área con la que nace la tarea creada desde una incidencia, según su tipo
const AREA_DE_INCIDENCIA = { material: 'almacen', vehiculo: 'vehiculos', cliente: 'comercial', almacen: 'almacen', office: 'office', lavanderia: 'lavanderia', rutas: 'rutas', personal: 'personal', facturacion: 'administracion', fianza: 'administracion', mantenimiento: 'mantenimiento', sistema: 'sistemas', otro: 'administracion' };
// Al revés: tipo que se propone al crear una incidencia desde una tarea, según su área
const TIPO_DE_AREA = { comercial: 'cliente', almacen: 'almacen', office: 'office', lavanderia: 'lavanderia', rutas: 'rutas', vehiculos: 'vehiculo', compras: 'otro', administracion: 'otro', personal: 'personal', naves: 'mantenimiento', mantenimiento: 'mantenimiento', sistemas: 'sistema' };
// Varias áreas y varios responsables (14 dic 2026): listas «areas» y «responsables»;
// «area» y «responsable» guardan el primero de cada lista (compatibilidad).
const responsablesDe = t => Array.isArray(t.responsables) && t.responsables.length ? t.responsables : (t.responsable ? [t.responsable] : []);
const areasDe = t => Array.isArray(t.areas) && t.areas.length ? t.areas : (t.area ? [t.area] : []);
function lista(v) {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = v.split(','); } }
  return [...new Set([].concat(v == null ? [] : v).map(x => String(x || '').trim()).filter(Boolean))];
}
const ESTADOS = { pendiente: 'Pendiente', en_curso: 'En curso', revision: 'En revisión', bloqueada: 'Bloqueada', hecha: 'Hecha' };
const PRIORIDADES = { baja: 'Baja', media: 'Media', alta: 'Alta', urgente: 'Urgente' };
const MAX_TITULO = 200;
const MAX_TEXTO = 4000;
const MAX_CHECK = 50;
const BUCKET = 'tareas-adjuntos';
const MAX_ADJUNTOS = 10;
const MAX_TAMANO = 20 * 1024 * 1024;
// Facturas: las ven y asocian quienes ven Facturas Proveedores (Comercial no)
const ROLES_FACTURAS = ['Direccion', 'Contabilidad', 'Logistica'];
const puedeFacturas = u => !!u && ROLES_FACTURAS.includes(u.rol);

// ── Reglas (sin red; probadas en test/tareas.test.js) ──
const puedeUsar = u => !!u && ROLES.includes(u.rol) && !u.solo_lectura;
const puedeVer = u => !!u && ROLES.includes(u.rol);
const puedeArchivar = (t, u) => puedeUsar(u) && (u.rol === 'Direccion' || t.creado_por === u.usuario || responsablesDe(t).includes(u.usuario));

const numOVacio = v => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
};
const fechaOVacio = v => {
  if (v === '' || v == null) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : undefined;
};
function limpiarChecklist(v) {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return undefined; } }
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, MAX_CHECK)
    .map(x => ({ texto: String((x && x.texto) || '').trim().slice(0, 300), hecho: !!(x && x.hecho) }))
    .filter(x => x.texto);
}

// Valida y copia los campos editables. Devuelve { cambios } o { error }.
// usuariosValidos: Set de usuarios.usuario que pueden ser responsables.
function datosTarea(b, usuariosValidos, nueva) {
  const c = {};
  if (b.titulo !== undefined || nueva) {
    const t = String(b.titulo || '').trim().slice(0, MAX_TITULO);
    if (!t) return { error: 'Escribe el título de la tarea' };
    c.titulo = t;
  }
  if (b.descripcion !== undefined) c.descripcion = String(b.descripcion || '').trim().slice(0, MAX_TEXTO) || null;
  if (b.areas !== undefined || b.area !== undefined) {
    const as = b.areas !== undefined ? lista(b.areas) : lista(b.area);
    if (!as.length) return { error: 'Elige al menos un área' };
    if (as.some(a => !AREAS[a])) return { error: 'Área no válida' };
    c.areas = as; c.area = as[0];
  }
  if (b.prioridad !== undefined) { if (!PRIORIDADES[b.prioridad]) return { error: 'Prioridad no válida' }; c.prioridad = b.prioridad; }
  if (b.estado !== undefined) { if (!ESTADOS[b.estado]) return { error: 'Fase no válida' }; c.estado = b.estado; }
  if (b.responsables !== undefined || b.responsable !== undefined) {
    const rs = b.responsables !== undefined ? lista(b.responsables) : lista(b.responsable);
    if (usuariosValidos && rs.some(r => !usuariosValidos.has(r))) return { error: 'Algún responsable no es un usuario del panel' };
    c.responsables = rs; c.responsable = rs[0] || null;
  }
  if (b.fecha_limite !== undefined) { const f = fechaOVacio(b.fecha_limite); if (f === undefined) return { error: 'Fecha límite no válida' }; c.fecha_limite = f; }
  for (const campo of ['horas_estimadas', 'horas_reales', 'coste_previsto', 'coste_real', 'precio_hora']) {
    if (b[campo] === undefined) continue;
    const n = numOVacio(b[campo]);
    if (n === undefined) return { error: 'Número no válido en ' + campo.replace('_', ' ') };
    c[campo] = n;
  }
  if (b.checklist !== undefined) { const l = limpiarChecklist(b.checklist); if (!l) return { error: 'Checklist no válida' }; c.checklist = l; }
  if (b.padre_id !== undefined) {
    if (b.padre_id === '' || b.padre_id == null) c.padre_id = null;
    else { const n = Number(b.padre_id); if (!Number.isInteger(n) || n <= 0) return { error: 'Tarea grande no válida' }; c.padre_id = n; }
  }
  if (b.orden !== undefined) { const o = Number(b.orden); if (!Number.isFinite(o)) return { error: 'Orden no válido' }; c.orden = o; }
  return { cambios: c };
}

// Días que faltan (negativo = vencida) respecto a hoy (YYYY-MM-DD)
function diasHasta(fecha, hoy) {
  if (!fecha) return null;
  return Math.round((Date.parse(fecha + 'T00:00:00Z') - Date.parse(hoy + 'T00:00:00Z')) / 86400000);
}
// 'vencida' | 'pronto' (≤ 3 días) | null; las hechas nunca avisan
function aviso(t, hoy) {
  if (t.estado === 'hecha') return null;
  const d = diasHasta(t.fecha_limite, hoy);
  if (d == null) return null;
  return d < 0 ? 'vencida' : d <= 3 ? 'pronto' : null;
}
function resumen(tareas, hoy) {
  const porEstado = Object.fromEntries(Object.keys(ESTADOS).map(e => [e, 0]));
  let vencidas = 0, pronto = 0, costePrevisto = 0, costeReal = 0, horasEst = 0, horasReales = 0;
  tareas.forEach(t => {
    porEstado[t.estado] = (porEstado[t.estado] || 0) + 1;
    const a = aviso(t, hoy);
    if (a === 'vencida') vencidas++; else if (a === 'pronto') pronto++;
    costePrevisto += Number(t.coste_previsto || 0); costeReal += Number(t.coste_total != null ? t.coste_total : t.coste_real || 0);
    horasEst += Number(t.horas_estimadas || 0); horasReales += Number(t.horas_reales || 0);
  });
  const r2 = n => Math.round(n * 100) / 100;
  return { total: tareas.length, por_estado: porEstado, vencidas, pronto, coste_previsto: r2(costePrevisto), coste_real: r2(costeReal), horas_estimadas: r2(horasEst), horas_reales: r2(horasReales) };
}

// Avance de una tarea grande: subtareas hechas / total (sin subtareas, su checklist).
// Suma horas y coste de la propia tarea y de sus subtareas.
function progreso(tarea, hijas) {
  const r2 = n => Math.round(n * 100) / 100;
  const suma = campo => r2([tarea].concat(hijas).reduce((a, t) => a + Number(t[campo] || 0), 0));
  const porEstado = {};
  hijas.forEach(h => { porEstado[h.estado] = (porEstado[h.estado] || 0) + 1; });
  let hechas, total;
  if (hijas.length) { total = hijas.length; hechas = porEstado.hecha || 0; }
  else { const ch = tarea.checklist || []; total = ch.length; hechas = ch.filter(x => x.hecho).length; }
  return {
    subtareas: hijas.length, hechas, total, por_estado: porEstado,
    porcentaje: total ? Math.round(hechas * 100 / total) : (tarea.estado === 'hecha' ? 100 : 0),
    horas_estimadas: suma('horas_estimadas'), horas_reales: suma('horas_reales'),
    coste_previsto: suma('coste_previsto'), coste_real: r2([tarea].concat(hijas).reduce((a, t) => a + Number(t.coste_total != null ? t.coste_total : t.coste_real || 0), 0))
  };
}
// Base sin IVA de una factura de proveedor (suma de lineas_iva; si no hay, el total). Rectificativas en negativo.
function baseFactura(f) {
  const lineas = Array.isArray(f.lineas_iva) ? f.lineas_iva : [];
  let base = lineas.length ? lineas.reduce((a, l) => a + Number(l.base || 0), 0) : Number(f.total || 0);
  base = Math.abs(base);
  return Math.round((f.es_rectificativa ? -base : base) * 100) / 100;
}
// Coste real de una tarea: compras + horas reales × €/hora + otros gastos
function costeTarea(t, compras) {
  const tiempo = Math.round(Number(t.horas_reales || 0) * Number(t.precio_hora || 0) * 100) / 100;
  const otros = Number(t.coste_real || 0);
  const c = Number(compras || 0);
  return { compras: c, tiempo, otros, total: Math.round((c + tiempo + otros) * 100) / 100 };
}
// Comprueba que una tarea puede colgar de otra (un solo nivel, sin bucles)
function errorPadre(tareaId, padre, tieneHijas) {
  if (!padre) return 'Esa tarea grande no existe';
  if (tareaId && padre.id === tareaId) return 'Una tarea no puede ser subtarea de sí misma';
  if (padre.padre_id) return 'Esa tarea ya es una subtarea: elige la tarea grande';
  if (tieneHijas) return 'Esta tarea tiene subtareas: no puede ser subtarea de otra';
  return null;
}

const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

function registrar(app, { supabase, requiereLogin, bcrypt }) {
  const fallo = (estado, msg) => Object.assign(new Error(msg), { estado });
  async function q(promesa) {
    const { data, error } = await promesa;
    if (error) throw error;
    return data;
  }
  const ruta = (etiqueta, fn) => async (req, res) => {
    try {
      res.json({ ok: true, ...(await fn(req, res)) });
    } catch (err) {
      if (err.estado) return res.status(err.estado).json({ error: err.message });
      console.error('Error en ' + etiqueta + ':', err);
      res.status(500).json({ error: err.message });
    }
  };
  const ver = (req, res, next) => puedeVer(req.session.usuario) ? next() : res.status(403).json({ error: 'No autorizado para este apartado' });
  const usar = (req, res, next) => puedeUsar(req.session.usuario) ? next() : res.status(403).json({ error: 'Solo consulta: no puedes cambiar tareas' });
  const nombreDe = u => u.nombre || u.usuario;

  // Responsables posibles: los usuarios del panel con su nombre y apellido (sin tablets ni filas sin usuario)
  async function usuarios() {
    // También el equipo que trabaja sus tareas desde «Mis tareas» (lib/misTareas.js): necesita PIN
    const todas = await q(supabase.from('usuarios').select('usuario,nombre,rol,activo,pin_hash').in('rol', ROLES.concat(misTareas.ROLES_EQUIPO)).order('nombre'));
    // La cuenta de la tablet de Mantenimiento vale como «todo el equipo»
    const filas = todas.filter(f => ROLES.includes(f.rol) || f.pin_hash || tareaDeAveria.esEquipo(f))
      .map(f => tareaDeAveria.esEquipo(f) ? { ...f, nombre: 'Mantenimiento (equipo)' } : f);
    return filas.filter(f => String(f.usuario || '').trim() && f.activo !== false).map(f => ({ usuario: f.usuario, nombre: f.nombre || f.usuario, rol: f.rol }));
  }
  async function cargar(id) {
    const [t] = await q(supabase.from('tareas').select('*').eq('id', parseInt(id) || 0).eq('archivada', false));
    if (!t) throw fallo(404, 'Esa tarea no existe');
    return t;
  }
  async function comprobarPadre(tareaId, padreId) {
    if (!padreId) return;
    const [padre] = await q(supabase.from('tareas').select('id,padre_id').eq('id', padreId).eq('archivada', false));
    const hijas = tareaId ? await q(supabase.from('tareas').select('id').eq('padre_id', tareaId).eq('archivada', false).limit(1)) : [];
    const e = errorPadre(tareaId, padre, hijas.length > 0);
    if (e) throw fallo(400, e);
  }
  async function sincronizarIncidencia(t, hecha, u) {
    try {
      const [inc] = await q(supabase.from('incidencias').select('id,estado').eq('id', t.incidencia_id));
      if (!inc || (hecha ? inc.estado === 'resuelta' : inc.estado !== 'resuelta')) return;
      const ahora = new Date().toISOString();
      const cambios = hecha
        ? { estado: 'resuelta', solucion: 'Resuelta al completar la tarea «' + t.titulo + '»', resuelta_por: u.usuario, resuelta_en: ahora, actualizado_en: ahora }
        : { estado: 'en_curso', solucion: null, resuelta_por: null, resuelta_en: null, actualizado_en: ahora };
      await q(supabase.from('incidencias').update(cambios).eq('id', inc.id));
      await q(supabase.from('incidencias_seguimiento').insert({ incidencia_id: inc.id, tipo: 'estado', texto: hecha ? 'Resuelta — ' + cambios.solucion : 'Reabierta: En curso (se reabrió la tarea)', usuario: u.usuario, nombre: nombreDe(u) }));
    } catch (e) { console.error('[Tareas] No se ha actualizado la incidencia #' + t.incidencia_id + ':', e.message); }
  }
  // Archivos y facturas compartidos con la incidencia enlazada (lib/incidenciasArchivos.js)
  const compartir = archivosInc.crear(supabase);
  const seguir = (tareaId, tipo, texto, u) => q(supabase.from('tareas_seguimiento').insert({ tarea_id: tareaId, tipo, texto, usuario: u.usuario, nombre: nombreDe(u) }));

  misTareas.registrar(app, { supabase, requiereLogin, bcrypt, q, fallo, ruta, cargar, seguir, sincronizarIncidencia, responsablesDe, bucket: BUCKET });

  // Tablero completo: tareas activas + nº de comentarios, usuarios y resumen
  app.get('/api/tareas', requiereLogin, ver, ruta('GET /api/tareas', async req => {
    const [tareasBrutas, users, coms, tfs, adjs] = await Promise.all([
      q(supabase.from('tareas').select('*').eq('archivada', false).order('estado').order('orden').order('id').limit(2000)),
      usuarios(),
      q(supabase.from('tareas_seguimiento').select('tarea_id').eq('tipo', 'comentario').limit(10000)),
      q(supabase.from('tareas_facturas').select('tarea_id,file_id').limit(10000)),
      q(supabase.from('tareas_adjuntos').select('tarea_id').limit(10000))
    ]);
    // Compras de cada tarea = base sin IVA de sus facturas asociadas
    const fileIds = [...new Set(tfs.map(x => x.file_id))];
    const facts = fileIds.length ? await q(supabase.from('facturas_proveedores').select('file_id,total,lineas_iva,es_rectificativa').in('file_id', fileIds)) : [];
    const baseDe = new Map(facts.map(f => [f.file_id, baseFactura(f)]));
    const compras = {}, nFacts = {}, nAdj = {};
    tfs.forEach(x => { compras[x.tarea_id] = (compras[x.tarea_id] || 0) + (baseDe.get(x.file_id) || 0); nFacts[x.tarea_id] = (nFacts[x.tarea_id] || 0) + 1; });
    adjs.forEach(x => { nAdj[x.tarea_id] = (nAdj[x.tarea_id] || 0) + 1; });
    const tareas = tareasBrutas.map(t => { const c = costeTarea(t, compras[t.id]); return { ...t, coste: c, coste_total: c.total, n_facturas: nFacts[t.id] || 0, n_adjuntos: nAdj[t.id] || 0 }; });
    const nComs = {}; coms.forEach(c => { nComs[c.tarea_id] = (nComs[c.tarea_id] || 0) + 1; });
    const U = new Map(users.map(x => [x.usuario, x.nombre]));
    const hoy = hoyMadrid();
    const u = req.session.usuario;
    return {
      hoy,
      usuarios: users,
      tipos_incidencia: TIPOS_INCIDENCIA, tipo_de_area: TIPO_DE_AREA,
      areas: AREAS, estados: ESTADOS, prioridades: PRIORIDADES,
      permisos: { editar: puedeUsar(u), direccion: u.rol === 'Direccion', facturas: puedeFacturas(u) },
      yo: u.usuario,
      resumen: resumen(tareas, hoy),
      tareas: tareas.map(t => ({
        ...t,
        padre_titulo: t.padre_id ? ((tareas.find(x => x.id === t.padre_id) || {}).titulo || null) : null,
        progreso: t.padre_id ? null : progreso(t, tareas.filter(h => h.padre_id === t.id)),
        areas: areasDe(t),
        responsables: responsablesDe(t),
        responsables_nombres: responsablesDe(t).map(r => U.get(r) || r),
        responsable_nombre: responsablesDe(t).length ? responsablesDe(t).map(r => U.get(r) || r).join(', ') : null,
        comentarios: nComs[t.id] || 0,
        aviso: aviso(t, hoy),
        puede_archivar: puedeArchivar(t, u)
      }))
    };
  }));

  // Nº de tareas vencidas o que vencen pronto asignadas a mí (contador del menú)
  app.get('/api/tareas/contador', requiereLogin, ver, ruta('GET /api/tareas/contador', async req => {
    const mias = await q(supabase.from('tareas').select('estado,fecha_limite').eq('archivada', false).contains('responsables', [req.session.usuario.usuario]).neq('estado', 'hecha'));
    const hoy = hoyMadrid();
    return { avisos: mias.filter(t => aviso(t, hoy)).length };
  }));

  app.post('/api/tareas', requiereLogin, usar, ruta('POST /api/tareas', async req => {
    const u = req.session.usuario;
    const validos = new Set((await usuarios()).map(x => x.usuario));
    const { cambios, error } = datosTarea(req.body || {}, validos, true);
    if (error) throw fallo(400, error);
    await comprobarPadre(null, cambios.padre_id);
    const estado = cambios.estado || 'pendiente';
    if (cambios.orden === undefined) {
      // La nueva sale la primera de su columna
      const [primera] = await q(supabase.from('tareas').select('orden').eq('archivada', false).eq('estado', estado).order('orden', { ascending: true }).limit(1));
      cambios.orden = primera ? Number(primera.orden) - 1 : 1;
    }
    const fila = { ...cambios, estado, creado_por: u.usuario, creado_por_nombre: nombreDe(u), hecha_en: estado === 'hecha' ? new Date().toISOString() : null };
    const [t] = await q(supabase.from('tareas').insert(fila).select());
    await seguir(t.id, 'creada', null, u);
    return { tarea: t };
  }));

  app.put('/api/tareas/:id', requiereLogin, usar, ruta('PUT /api/tareas/:id', async req => {
    const u = req.session.usuario;
    const t = await cargar(req.params.id);
    const validos = new Set((await usuarios()).map(x => x.usuario));
    const { cambios, error } = datosTarea(req.body || {}, validos, false);
    if (error) throw fallo(400, error);
    if (!Object.keys(cambios).length) return { tarea: t };
    if (cambios.padre_id !== undefined && cambios.padre_id !== t.padre_id) await comprobarPadre(t.id, cambios.padre_id);
    cambios.actualizado_en = new Date().toISOString();
    if (cambios.estado && cambios.estado !== t.estado) cambios.hecha_en = cambios.estado === 'hecha' ? cambios.actualizado_en : null;
    const [nueva] = await q(supabase.from('tareas').update(cambios).eq('id', t.id).select());
    if (cambios.estado && cambios.estado !== t.estado) {
      await seguir(t.id, 'estado', ESTADOS[t.estado] + ' → ' + ESTADOS[cambios.estado], u);
      // Tarea creada desde una incidencia: Hecha → la incidencia se resuelve; reabierta → la incidencia también
      if (t.incidencia_id && (cambios.estado === 'hecha' || t.estado === 'hecha')) await sincronizarIncidencia(t, cambios.estado === 'hecha', u);
    }
    if (cambios.responsables !== undefined && cambios.responsables.join(',') !== responsablesDe(t).join(',')) {
      const users = await usuarios(); const U = new Map(users.map(x => [x.usuario, x.nombre]));
      await seguir(t.id, 'responsable', cambios.responsables.length ? cambios.responsables.map(r => U.get(r) || r).join(', ') : 'Sin responsable', u);
    }
    return { tarea: nueva };
  }));

  // Archivar (no se borra nada)
  app.delete('/api/tareas/:id', requiereLogin, usar, ruta('DELETE /api/tareas/:id', async req => {
    const u = req.session.usuario;
    const t = await cargar(req.params.id);
    if (!puedeArchivar(t, u)) throw fallo(403, 'Solo puede archivarla quien la creó, su responsable o Dirección');
    const ahora = new Date().toISOString();
    // Al archivar una tarea grande se archivan también sus subtareas
    const hijas = await q(supabase.from('tareas').update({ archivada: true, actualizado_en: ahora }).eq('padre_id', t.id).eq('archivada', false).select('id'));
    await q(supabase.from('tareas').update({ archivada: true, actualizado_en: ahora }).eq('id', t.id));
    await seguir(t.id, 'archivada', hijas.length ? 'con ' + hijas.length + ' subtarea' + (hijas.length === 1 ? '' : 's') : null, u);
    for (const h of hijas) await seguir(h.id, 'archivada', 'con su tarea grande', u);
    return { subtareas_archivadas: hijas.length };
  }));

  // ── Adjuntos: imágenes y documentos (bucket privado, enlace temporal) ──
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_TAMANO, files: MAX_ADJUNTOS } });
  const subir = (req, res, next) => upload.array('archivos', MAX_ADJUNTOS)(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Un archivo supera los 20 MB' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Como mucho ' + MAX_ADJUNTOS + ' archivos a la vez' : err.message });
    next();
  });
  // Adjuntos y facturas de una tarea (con enlaces temporales)
  app.get('/api/tareas/:id/extras', requiereLogin, ver, ruta('GET /api/tareas/:id/extras', async req => {
    const t = await cargar(req.params.id);
    const u = req.session.usuario;
    const [adj, tfs] = await Promise.all([
      q(supabase.from('tareas_adjuntos').select('*').eq('tarea_id', t.id).order('id')),
      q(supabase.from('tareas_facturas').select('file_id').eq('tarea_id', t.id).order('id'))
    ]);
    const adjuntos = await Promise.all(adj.map(async a => {
      const { data } = await supabase.storage.from(a.bucket || BUCKET).createSignedUrl(a.ruta, 3600);
      return { id: a.id, nombre: a.nombre, mime: a.mime, tamano: a.tamano, usuario_nombre: a.usuario_nombre || a.usuario, creado_en: a.creado_en, url: data ? data.signedUrl : null, puede_quitar: puedeUsar(u) && (u.rol === 'Direccion' || a.usuario === u.usuario) };
    }));
    const ids = tfs.map(x => x.file_id);
    const facts = ids.length ? await q(supabase.from('facturas_proveedores').select('file_id,proveedor,numero,fecha,concepto,total,lineas_iva,es_rectificativa').in('file_id', ids)) : [];
    const F = new Map(facts.map(f => [f.file_id, f]));
    const facturas = ids.map(id => { const f = F.get(id); return f ? { file_id: id, proveedor: f.proveedor, numero: f.numero, fecha: f.fecha, concepto: f.concepto, total: Number(f.total || 0), base: baseFactura(f), rectificativa: !!f.es_rectificativa } : { file_id: id, proveedor: 'Factura no encontrada', base: 0 }; });
    return { adjuntos, facturas, coste: costeTarea(t, facturas.reduce((a, f) => a + f.base, 0)) };
  }));
  app.post('/api/tareas/:id/adjuntos', requiereLogin, usar, subir, ruta('POST /api/tareas/:id/adjuntos', async req => {
    const t = await cargar(req.params.id);
    const u = req.session.usuario;
    const archivos = req.files || [];
    if (!archivos.length) throw fallo(400, 'Elige algún archivo');
    for (const f of archivos) {
      // multer da el nombre en latin1: se pasa a utf8 para no romper tildes
      const { nombre, limpio } = archivosInc.nombreArchivo(f.originalname);
      const rutaArchivo = archivosInc.rutaNueva(String(t.id), limpio);
      const { error } = await supabase.storage.from(BUCKET).upload(rutaArchivo, f.buffer, { contentType: f.mimetype });
      if (error) throw error;
      const fila = { tarea_id: t.id, ruta: rutaArchivo, nombre, mime: f.mimetype, tamano: f.size, usuario: u.usuario, usuario_nombre: nombreDe(u) };
      await q(supabase.from('tareas_adjuntos').insert(fila));
      await compartir.adjuntoAIncidencia(t, fila);
    }
    await seguir(t.id, 'comentario', '📎 Adjuntó ' + archivos.length + ' archivo' + (archivos.length === 1 ? '' : 's'), u);
    return { subidos: archivos.length };
  }));
  app.delete('/api/tareas/:id/adjuntos/:aid', requiereLogin, usar, ruta('DELETE /api/tareas/:id/adjuntos/:aid', async req => {
    const t = await cargar(req.params.id);
    const u = req.session.usuario;
    const [a] = await q(supabase.from('tareas_adjuntos').select('*').eq('id', parseInt(req.params.aid) || 0).eq('tarea_id', t.id));
    if (!a) throw fallo(404, 'Ese archivo no existe');
    if (u.rol !== 'Direccion' && a.usuario !== u.usuario) throw fallo(403, 'Solo puede quitarlo quien lo subió o Dirección');
    // Las fotos de la incidencia (otro bucket) solo se quitan de la tarea; lo demás, de los dos sitios
    if (a.bucket && a.bucket !== BUCKET) await q(supabase.from('tareas_adjuntos').delete().eq('id', a.id));
    else await compartir.quitarAdjunto(a.ruta, BUCKET);
    return {};
  }));

  // ── Facturas de proveedor asociadas (coste de compras) ──
  const verFacturas = (req, res, next) => puedeFacturas(req.session.usuario) ? next() : res.status(403).json({ error: 'No autorizado para ver facturas' });
  app.get('/api/tareas/facturas/buscar', requiereLogin, verFacturas, ruta('GET /api/tareas/facturas/buscar', async req => {
    const texto = String(req.query.q || '').trim().replace(/[,()%*]/g, ' ').slice(0, 60);
    let c = supabase.from('facturas_proveedores').select('file_id,proveedor,numero,fecha,concepto,total,lineas_iva,es_rectificativa').order('fecha', { ascending: false, nullsFirst: false }).limit(30);
    if (texto) c = c.or(['proveedor', 'numero', 'concepto', 'emisor_nombre'].map(k => k + '.ilike.%' + texto + '%').join(','));
    const filas = await q(c);
    return { facturas: filas.map(f => ({ file_id: f.file_id, proveedor: f.proveedor, numero: f.numero, fecha: f.fecha, concepto: f.concepto, total: Number(f.total || 0), base: baseFactura(f), rectificativa: !!f.es_rectificativa })) };
  }));
  app.post('/api/tareas/:id/facturas', requiereLogin, usar, verFacturas, ruta('POST /api/tareas/:id/facturas', async req => {
    const t = await cargar(req.params.id);
    const fileId = String((req.body || {}).file_id || '').trim();
    const [f] = fileId ? await q(supabase.from('facturas_proveedores').select('file_id,proveedor,numero').eq('file_id', fileId)) : [];
    if (!f) throw fallo(404, 'Esa factura no existe');
    const { error } = await supabase.from('tareas_facturas').insert({ tarea_id: t.id, file_id: fileId, usuario: req.session.usuario.usuario });
    if (error && error.code === '23505') throw fallo(400, 'Esa factura ya está asociada');
    if (error) throw error;
    await compartir.facturaAIncidencia(t, fileId, req.session.usuario.usuario);
    await seguir(t.id, 'comentario', '🧾 Asoció la factura ' + (f.numero || '') + ' de ' + (f.proveedor || ''), req.session.usuario);
    return {};
  }));
  app.delete('/api/tareas/:id/facturas/:fileId', requiereLogin, usar, verFacturas, ruta('DELETE /api/tareas/:id/facturas/:fileId', async req => {
    const t = await cargar(req.params.id);
    await q(supabase.from('tareas_facturas').delete().eq('tarea_id', t.id).eq('file_id', req.params.fileId));
    if (t.incidencia_id) await compartir.quitarFactura(t.incidencia_id, req.params.fileId);
    return {};
  }));

  // ── Tarea desde una incidencia (al registrarla se pregunta si se crea) ──
  app.post('/api/tareas/desde-incidencia', requiereLogin, usar, ruta('POST /api/tareas/desde-incidencia', async req => {
    const u = req.session.usuario;
    const [inc] = await q(supabase.from('incidencias').select('*').eq('id', parseInt((req.body || {}).incidencia_id) || 0));
    if (!inc) throw fallo(404, 'Esa incidencia no existe');
    const resps = Array.isArray(inc.responsables) && inc.responsables.length ? inc.responsables : (inc.responsable ? [inc.responsable] : []);
    if (!(u.rol === 'Direccion' || inc.creado_por === u.usuario || resps.includes(u.usuario))) throw fallo(403, 'No tienes acceso a esa incidencia');
    const [ya] = await q(supabase.from('tareas').select('id').eq('incidencia_id', inc.id).eq('archivada', false).limit(1));
    if (ya) return { tarea: ya, ya_existia: true };
    const validos = new Set((await usuarios()).map(x => x.usuario));
    const primera = String(inc.texto || '').split('\n')[0].trim();
    const titulo = ('Incidencia #' + inc.id + ': ' + primera).slice(0, MAX_TITULO);
    const extra = [inc.proyecto_numero ? 'Proyecto ' + inc.proyecto_numero : '', inc.vehiculo_id ? 'Vehículo (ver la incidencia)' : ''].filter(Boolean).join(' · ');
    const area = AREA_DE_INCIDENCIA[inc.tipo] || 'administracion';
    const responsables = resps.filter(r => validos.has(r));
    const [primeraCol] = await q(supabase.from('tareas').select('orden').eq('archivada', false).eq('estado', 'pendiente').order('orden', { ascending: true }).limit(1));
    const fila = {
      titulo, descripcion: (String(inc.texto || '') + (extra ? '\n\n' + extra : '')).slice(0, MAX_TEXTO),
      area, areas: [area], responsables, responsable: responsables[0] || null,
      prioridad: inc.prioridad === 'urgente' ? 'urgente' : 'media', estado: 'pendiente',
      orden: primeraCol ? Number(primeraCol.orden) - 1 : 1, incidencia_id: inc.id,
      creado_por: u.usuario, creado_por_nombre: nombreDe(u)
    };
    const [t] = await q(supabase.from('tareas').insert(fila).select());
    await seguir(t.id, 'creada', 'Desde la incidencia #' + inc.id, u);
    await compartir.copiarATarea(inc.id, t.id);
    await supabase.from('incidencias_seguimiento').insert({ incidencia_id: inc.id, tipo: 'comentario', texto: '📋 Se ha creado la tarea «' + titulo + '» en Tareas', usuario: u.usuario, nombre: nombreDe(u) });
    return { tarea: t };
  }));

  // ── Incidencia desde una tarea (24 dic 2026, Sergio) ── Queda enlazada igual que al revés:
  // se resuelven a la par y comparten archivos y facturas. Una sola incidencia por tarea.
  app.post('/api/tareas/:id/incidencia', requiereLogin, usar, ruta('POST /api/tareas/:id/incidencia', async req => {
    const u = req.session.usuario, tipo = String((req.body || {}).tipo || '');
    const t = await cargar(req.params.id);
    if (t.incidencia_id) return { incidencia: { id: t.incidencia_id }, ya_existia: true };
    if (!Object.hasOwn(TIPOS_INCIDENCIA, tipo)) throw fallo(400, 'Elige el tipo de incidencia');
    if (t.estado === 'hecha') throw fallo(400, 'Esta tarea ya está hecha: reábrela para crear su incidencia');
    // Responsables: los de la tarea que usan Incidencias y quien la registra; en Mantenimiento, también los encargados
    const usan = new Set((await q(supabase.from('usuarios').select('usuario,rol').in('rol', ROLES_INCIDENCIA))).map(x => x.usuario));
    const encargados = tipo === 'mantenimiento' ? (await tareaDeAveria.destinatarios(supabase)).encargados : [];
    const responsables = [...new Set([...responsablesDe(t), u.usuario, ...encargados])].filter(r => usan.has(r));
    const [inc] = await q(supabase.from('incidencias').insert({
      texto: (t.titulo + (t.descripcion ? '\n\n' + t.descripcion : '')).slice(0, 2000), tipo,
      prioridad: t.prioridad === 'urgente' ? 'urgente' : 'normal', origen: 'panel',
      estado: t.estado === 'en_curso' || t.estado === 'revision' ? 'en_curso' : 'abierta',
      responsables, responsable: responsables[0] || null, creado_por: u.usuario, creado_por_nombre: nombreDe(u)
    }).select());
    // Solo si nadie la ha enlazado mientras tanto (dos pulsaciones a la vez)
    const enlazada = await q(supabase.from('tareas').update({ incidencia_id: inc.id }).eq('id', t.id).is('incidencia_id', null).select('id'));
    if (!enlazada.length) {
      await q(supabase.from('incidencias').delete().eq('id', inc.id));
      return { incidencia: { id: (await cargar(t.id)).incidencia_id }, ya_existia: true };
    }
    await compartir.copiarAIncidencia(t.id, inc.id);
    await q(supabase.from('incidencias_seguimiento').insert([
      { incidencia_id: inc.id, tipo: 'creada', texto: null, usuario: u.usuario, nombre: nombreDe(u) },
      { incidencia_id: inc.id, tipo: 'comentario', texto: '📋 Creada desde la tarea «' + t.titulo + '»', usuario: u.usuario, nombre: nombreDe(u) }
    ]));
    await seguir(t.id, 'comentario', '⚠ Se ha creado la incidencia #' + inc.id, u);
    return { incidencia: inc };
  }));

  app.get('/api/tareas/:id/seguimiento', requiereLogin, ver, ruta('GET /api/tareas/:id/seguimiento', async req => {
    const t = await cargar(req.params.id);
    const filas = await q(supabase.from('tareas_seguimiento').select('*').eq('tarea_id', t.id).order('id'));
    return { seguimiento: filas };
  }));

  app.post('/api/tareas/:id/comentarios', requiereLogin, usar, ruta('POST /api/tareas/:id/comentarios', async req => {
    const t = await cargar(req.params.id);
    const texto = String((req.body || {}).texto || '').trim().slice(0, MAX_TEXTO);
    if (!texto) throw fallo(400, 'Escribe el comentario');
    await seguir(t.id, 'comentario', texto, req.session.usuario);
    return {};
  }));
}

module.exports = { registrar, AREAS, AREA_DE_INCIDENCIA, TIPO_DE_AREA, responsablesDe, areasDe, puedeUsar, puedeVer, puedeArchivar, puedeFacturas, datosTarea, progreso, errorPadre, baseFactura, costeTarea, aviso, resumen, diasHasta, limpiarChecklist, ESTADOS, PRIORIDADES };
