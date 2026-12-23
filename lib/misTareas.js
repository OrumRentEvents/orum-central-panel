// «Mis tareas» de mantenimiento (tablet y móvil). En la tablet compartida (rol
// Mantenimiento) cada uno entra con su PIN y ve solo las tareas que tiene
// asignadas; en su propio usuario las ve sin PIN. Desde la tarea se empieza, se
// coge material (descuenta el stock), se añaden notas y fotos y se termina.
// Sin costes ni facturas.

const multer = require('multer');
const archivosInc = require('./incidenciasArchivos');
const { esEquipo } = require('./tareaDeAveria');

const ROLES_EQUIPO = ['Mantenimiento', 'Trabajador'];
const TABLET = 'Mantenimiento';
const CADUCA_MS = 5 * 60e3, FALLOS = 5, BLOQUEO_MS = 2 * 60e3;

function registrar(app, { supabase, requiereLogin, bcrypt, q, fallo, ruta, cargar, seguir, sincronizarIncidencia, responsablesDe, bucket }) {
  const fallos = new Map();
  const nombreDe = u => u.nombre || u.usuario;
  const gente = () => q(supabase.from('usuarios').select('usuario,nombre,rol,activo,pin_hash').order('nombre'))
    .then(l => l.filter(u => String(u.usuario || '').trim() && u.activo !== false));

  async function persona(req) {
    const s = req.session.usuario;
    if (s.rol !== TABLET) return { usuario: s.usuario, nombre: nombreDe(s) };
    const p = req.session.misTareas;
    if (!p || Date.now() > p.hasta) throw fallo(401, 'Pon tu PIN');
    p.hasta = Date.now() + CADUCA_MS;
    return { usuario: p.usuario, nombre: p.nombre };
  }
  const hecho = fn => async req => fn(req, await persona(req));

  // Suya, o del equipo (asignada a la cuenta de la tablet) si la mira en esa tablet
  const leToca = (req, p, t) => responsablesDe(t).includes(p.usuario) || req.session.usuario.rol === TABLET && responsablesDe(t).includes(req.session.usuario.usuario);

  // La tarea, solo si es de quien la pide
  async function suya(req, p) {
    const t = await cargar(req.params.id);
    if (!leToca(req, p, t)) throw fallo(403, 'Esa tarea no es tuya');
    return t;
  }
  const abierta = t => { if (t.estado === 'hecha') throw fallo(409, 'Esa tarea ya está terminada'); };
  const marca = t => 'Tarea #' + t.id + ' · ';
  const tocar = (t, cambios) => q(supabase.from('tareas').update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', t.id));

  app.post('/api/mis-tareas/entrar', requiereLogin, ruta('POST mis-tareas/entrar', async req => {
    const clave = req.sessionID, t = Date.now();
    let f = fallos.get(clave);
    if (f && t - f.desde >= BLOQUEO_MS) { fallos.delete(clave); f = null; }
    if (f && f.n >= FALLOS) throw fallo(429, 'Demasiados PIN incorrectos. Espera un par de minutos.');
    const pin = String((req.body || {}).pin || '');
    if (/^\d{4}$/.test(pin)) {
      for (const u of await gente()) {
        if (u.pin_hash && u.rol !== 'Fichaje' && await bcrypt.compare(pin, u.pin_hash)) {
          fallos.delete(clave);
          req.session.misTareas = { usuario: u.usuario, nombre: u.nombre || u.usuario, hasta: t + CADUCA_MS };
          return { nombre: u.nombre || u.usuario };
        }
      }
    }
    fallos.set(clave, { n: (f ? f.n : 0) + 1, desde: f ? f.desde : t });
    throw fallo(403, 'PIN incorrecto');
  }));
  app.post('/api/mis-tareas/salir', requiereLogin, ruta('POST mis-tareas/salir', async req => { delete req.session.misTareas; return {}; }));

  app.get('/api/mis-tareas', requiereLogin, ruta('GET mis-tareas', hecho(async (req, p) => {
    const todas = await q(supabase.from('tareas').select('*').eq('archivada', false).neq('estado', 'hecha').order('fecha_limite').order('id').limit(2000));
    const orden = { urgente: 0, alta: 1, media: 2, baja: 3 };
    const mias = todas.filter(t => leToca(req, p, t)).sort((a, b) => orden[a.prioridad] - orden[b.prioridad]);
    const nombres = new Map((await gente()).map(u => [u.usuario, u.nombre || u.usuario]));
    return { nombre: p.nombre, tareas: mias.map(t => ({ id: t.id, titulo: t.titulo, prioridad: t.prioridad, estado: t.estado, fecha_limite: t.fecha_limite,
      con: responsablesDe(t).filter(r => r !== p.usuario).map(r => nombres.get(r) || r) })) };
  })));

  async function ficha(t, p) {
    const [seg, adj, users, movs, arts] = await Promise.all([
      q(supabase.from('tareas_seguimiento').select('*').eq('tarea_id', t.id).order('id')),
      q(supabase.from('tareas_adjuntos').select('*').eq('tarea_id', t.id).order('id')),
      gente(),
      q(supabase.from('almacen_movimientos').select('id,articulo_id,cantidad,nota,anulado_en').like('nota', marca(t) + '%')),
      q(supabase.from('almacen_articulos').select('id,articulo').order('id'))
    ]);
    const fotos = await Promise.all(adj.filter(a => /^image\//.test(a.mime || '')).map(async a =>
      ((await supabase.storage.from(a.bucket || bucket).createSignedUrl(a.ruta, 3600)).data || {}).signedUrl));
    const inicio = [...seg].reverse().find(s => String(s.texto || '').startsWith('▶'));
    const resp = responsablesDe(t);
    return {
      yo: p.usuario,
      inicio: inicio ? inicio.creado_en : null,
      tarea: { id: t.id, titulo: t.titulo, descripcion: t.descripcion, estado: t.estado, prioridad: t.prioridad, fecha_limite: t.fecha_limite },
      minutos: inicio ? Math.max(0, Math.round((Date.now() - new Date(inicio.creado_en)) / 60000)) : null,
      equipo: users.filter(u => !esEquipo(u) && (resp.includes(u.usuario) || ROLES_EQUIPO.includes(u.rol) && u.pin_hash))
        .map(u => ({ usuario: u.usuario, nombre: u.nombre || u.usuario, asignado: resp.includes(u.usuario) })),
      material: movs.filter(m => !m.anulado_en && String(m.nota || '').startsWith(marca(t)))
        .map(m => ({ articulo: (arts.find(a => a.id === m.articulo_id) || {}).articulo || '', cantidad: -Number(m.cantidad) })),
      notas: seg.filter(s => s.tipo === 'comentario').map(s => ({ texto: s.texto, nombre: s.nombre })),
      fotos: fotos.filter(Boolean)
    };
  }
  app.get('/api/mis-tareas/:id', requiereLogin, ruta('GET mis-tareas/:id', hecho(async (req, p) => ficha(await suya(req, p), p))));

  app.post('/api/mis-tareas/:id/empezar', requiereLogin, ruta('POST mis-tareas/empezar', hecho(async (req, p) => {
    const t = await suya(req, p); abierta(t);
    await tocar(t, { estado: 'en_curso' });
    await seguir(t.id, 'estado', '▶ Empezada', p);
    return {};
  })));

  app.post('/api/mis-tareas/:id/nota', requiereLogin, ruta('POST mis-tareas/nota', hecho(async (req, p) => {
    const t = await suya(req, p); abierta(t);
    const texto = String((req.body || {}).texto || '').trim().slice(0, 1000);
    if (!texto) throw fallo(400, 'Escribe la nota');
    await seguir(t.id, 'comentario', texto, p);
    return {};
  })));

  app.post('/api/mis-tareas/:id/material', requiereLogin, ruta('POST mis-tareas/material', hecho(async (req, p) => {
    const t = await suya(req, p); abierta(t);
    const b = req.body || {};
    const n = Number(String(b.cantidad).replace(',', '.'));
    const [a] = await q(supabase.from('almacen_articulos').select('*').eq('id', parseInt(b.articulo_id) || 0));
    if (!a || a.activo === false) throw fallo(400, 'Elige el material');
    const movs = await q(supabase.from('almacen_movimientos').select('cantidad,anulado_en').eq('articulo_id', a.id).limit(10000));
    const stock = movs.filter(m => !m.anulado_en).reduce((s, m) => s + Number(m.cantidad), 0);
    if (!(n > 0)) throw fallo(400, 'Pon cuántas coges');
    if (n > stock + 1e-9) throw fallo(400, 'Solo quedan ' + Math.max(0, Math.round(stock * 100) / 100));
    await q(supabase.from('almacen_movimientos').insert({ articulo_id: a.id, tipo: 'uso', cantidad: -n, area: 'mantenimiento', persona: p.nombre, nota: marca(t) + t.titulo }));
    await seguir(t.id, 'comentario', '📦 Cogió ' + n + ' × ' + a.articulo, p);
    return {};
  })));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
  const subir = (req, res, next) => upload.single('foto')(req, res, err => err ? res.status(400).json({ error: 'La foto pesa demasiado' }) : next());
  app.post('/api/mis-tareas/:id/foto', requiereLogin, subir, ruta('POST mis-tareas/foto', hecho(async (req, p) => {
    const t = await suya(req, p); abierta(t);
    const f = req.file;
    if (!f || !/^image\/(jpeg|png|webp)$/.test(f.mimetype)) throw fallo(400, 'Elige una foto');
    const { nombre, limpio } = archivosInc.nombreArchivo(f.originalname);
    const destino = archivosInc.rutaNueva(String(t.id), limpio);
    const { error } = await supabase.storage.from(bucket).upload(destino, f.buffer, { contentType: f.mimetype });
    if (error) throw error;
    const fila = { tarea_id: t.id, ruta: destino, nombre, mime: f.mimetype, tamano: f.size, usuario: p.usuario, usuario_nombre: p.nombre };
    await q(supabase.from('tareas_adjuntos').insert(fila));
    await archivosInc.crear(supabase).adjuntoAIncidencia(t, fila);
    await seguir(t.id, 'comentario', '📷 Añadió una foto', p);
    return {};
  })));

  app.post('/api/mis-tareas/:id/terminar', requiereLogin, ruta('POST mis-tareas/terminar', hecho(async (req, p) => {
    const t = await suya(req, p); abierta(t);
    const b = req.body || {};
    const hizo = String(b.resolucion || '').trim().slice(0, 1000);
    const minutos = Math.round(Number(b.minutos));
    const users = await gente();
    const quien = users.filter(u => [].concat(b.quien || []).includes(u.usuario));
    if (!quien.length) throw fallo(400, 'Marca quién lo ha hecho');
    if (!(minutos > 0 && minutos <= 24 * 60)) throw fallo(400, 'Pon cuánto habéis tardado');
    if (!hizo) throw fallo(400, 'Escribe qué se ha hecho');
    // En la tablet compartida se confirma con el PIN de quien ha entrado
    if (req.session.usuario.rol === TABLET) {
      const yo = users.find(u => u.usuario === p.usuario);
      if (!yo || !yo.pin_hash || !await bcrypt.compare(String(b.pin || ''), yo.pin_hash)) throw fallo(403, 'PIN incorrecto');
    }
    const horas = Math.round((Number(t.horas_reales || 0) + minutos * quien.length / 60) * 100) / 100;
    await tocar(t, { estado: 'hecha', hecha_en: new Date().toISOString(), horas_reales: horas });
    await seguir(t.id, 'comentario', '✅ Qué se ha hecho: ' + hizo + ' — ' + quien.map(u => u.nombre || u.usuario).join(', ') + ' · ' + minutos + ' min cada uno', p);
    await seguir(t.id, 'estado', 'Terminada', p);
    if (t.incidencia_id) await sincronizarIncidencia(t, true, p);
    return {};
  })));
}

module.exports = { registrar, ROLES_EQUIPO };
