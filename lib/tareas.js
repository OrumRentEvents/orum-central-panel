// Panel de Tareas (dic 2026) — /api/tareas/*. Tablero tipo Trello para todo el
// equipo: columnas por fase, tarjetas con área, responsable (un usuario del
// panel), prioridad, fecha límite, horas y coste previstos / reales, checklist
// y comentarios. Tablas en sql/tareas.sql; pantalla en public/pantallas/tareas.js.
// Subtareas (14 dic 2026): una tarea grande (padre_id = null) agrupa tareas más
// pequeñas (padre_id = su id), un solo nivel. Su avance = subtareas hechas / total.
//
// Quién: Dirección, Contabilidad, Logística y Comercial (las tablets no). Todos
// ven y mueven todas las tareas (es un tablero común). Archivar: quien la creó,
// su responsable o Dirección. Nada se borra: los comentarios y cambios de fase
// o de responsable quedan en tareas_seguimiento.

const ROLES = ['Direccion', 'Contabilidad', 'Logistica', 'Comercial'];
const AREAS = { comercial: 'Comercial', almacen: 'Almacén', administracion: 'Administración', naves: 'Naves', sistemas: 'Sistemas' };
const ESTADOS = { pendiente: 'Pendiente', en_curso: 'En curso', revision: 'En revisión', bloqueada: 'Bloqueada', hecha: 'Hecha' };
const PRIORIDADES = { baja: 'Baja', media: 'Media', alta: 'Alta', urgente: 'Urgente' };
const MAX_TITULO = 200;
const MAX_TEXTO = 4000;
const MAX_CHECK = 50;

// ── Reglas (sin red; probadas en test/tareas.test.js) ──
const puedeUsar = u => !!u && ROLES.includes(u.rol) && !u.solo_lectura;
const puedeVer = u => !!u && ROLES.includes(u.rol);
const puedeArchivar = (t, u) => puedeUsar(u) && (u.rol === 'Direccion' || t.creado_por === u.usuario || t.responsable === u.usuario);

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
  if (b.area !== undefined) { if (!AREAS[b.area]) return { error: 'Área no válida' }; c.area = b.area; }
  if (b.prioridad !== undefined) { if (!PRIORIDADES[b.prioridad]) return { error: 'Prioridad no válida' }; c.prioridad = b.prioridad; }
  if (b.estado !== undefined) { if (!ESTADOS[b.estado]) return { error: 'Fase no válida' }; c.estado = b.estado; }
  if (b.responsable !== undefined) {
    const r = String(b.responsable || '').trim();
    if (r && usuariosValidos && !usuariosValidos.has(r)) return { error: 'Ese responsable no es un usuario del panel' };
    c.responsable = r || null;
  }
  if (b.fecha_limite !== undefined) { const f = fechaOVacio(b.fecha_limite); if (f === undefined) return { error: 'Fecha límite no válida' }; c.fecha_limite = f; }
  for (const campo of ['horas_estimadas', 'horas_reales', 'coste_previsto', 'coste_real']) {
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
    costePrevisto += Number(t.coste_previsto || 0); costeReal += Number(t.coste_real || 0);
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
    coste_previsto: suma('coste_previsto'), coste_real: suma('coste_real')
  };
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

function registrar(app, { supabase, requiereLogin }) {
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
    const filas = await q(supabase.from('usuarios').select('usuario,nombre,rol,activo').in('rol', ROLES).order('nombre'));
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
  const seguir = (tareaId, tipo, texto, u) => q(supabase.from('tareas_seguimiento').insert({ tarea_id: tareaId, tipo, texto, usuario: u.usuario, nombre: nombreDe(u) }));

  // Tablero completo: tareas activas + nº de comentarios, usuarios y resumen
  app.get('/api/tareas', requiereLogin, ver, ruta('GET /api/tareas', async req => {
    const [tareas, users, coms] = await Promise.all([
      q(supabase.from('tareas').select('*').eq('archivada', false).order('estado').order('orden').order('id').limit(2000)),
      usuarios(),
      q(supabase.from('tareas_seguimiento').select('tarea_id').eq('tipo', 'comentario').limit(10000))
    ]);
    const nComs = {}; coms.forEach(c => { nComs[c.tarea_id] = (nComs[c.tarea_id] || 0) + 1; });
    const U = new Map(users.map(x => [x.usuario, x.nombre]));
    const hoy = hoyMadrid();
    const u = req.session.usuario;
    return {
      hoy,
      usuarios: users,
      areas: AREAS, estados: ESTADOS, prioridades: PRIORIDADES,
      permisos: { editar: puedeUsar(u), direccion: u.rol === 'Direccion' },
      yo: u.usuario,
      resumen: resumen(tareas, hoy),
      tareas: tareas.map(t => ({
        ...t,
        padre_titulo: t.padre_id ? ((tareas.find(x => x.id === t.padre_id) || {}).titulo || null) : null,
        progreso: t.padre_id ? null : progreso(t, tareas.filter(h => h.padre_id === t.id)),
        responsable_nombre: t.responsable ? (U.get(t.responsable) || t.responsable) : null,
        comentarios: nComs[t.id] || 0,
        aviso: aviso(t, hoy),
        puede_archivar: puedeArchivar(t, u)
      }))
    };
  }));

  // Nº de tareas vencidas o que vencen pronto asignadas a mí (contador del menú)
  app.get('/api/tareas/contador', requiereLogin, ver, ruta('GET /api/tareas/contador', async req => {
    const mias = await q(supabase.from('tareas').select('estado,fecha_limite').eq('archivada', false).eq('responsable', req.session.usuario.usuario).neq('estado', 'hecha'));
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
      const [ultima] = await q(supabase.from('tareas').select('orden').eq('archivada', false).eq('estado', estado).order('orden', { ascending: false }).limit(1));
      cambios.orden = ultima ? Number(ultima.orden) + 1 : 1;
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
    if (cambios.estado && cambios.estado !== t.estado) await seguir(t.id, 'estado', ESTADOS[t.estado] + ' → ' + ESTADOS[cambios.estado], u);
    if (cambios.responsable !== undefined && cambios.responsable !== t.responsable) {
      const users = await usuarios(); const U = new Map(users.map(x => [x.usuario, x.nombre]));
      await seguir(t.id, 'responsable', cambios.responsable ? (U.get(cambios.responsable) || cambios.responsable) : 'Sin responsable', u);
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

module.exports = { registrar, puedeUsar, puedeVer, puedeArchivar, datosTarea, progreso, errorPadre, aviso, resumen, diasHasta, limpiarChecklist, AREAS, ESTADOS, PRIORIDADES };
