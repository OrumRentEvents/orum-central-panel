// Chat por departamento (oct 2026) — /api/chat/*. Canales fijos:
// Office, Lavandería, Mantenimiento y Comercial (nov 2026). Cada rol de tablet
// ve el suyo; los comerciales, el Comercial; Logística y Dirección, todos. Texto y fotos; los mensajes no se
// editan y solo Sergio puede borrarlos (decisión del usuario, 27 oct 2026).
// Tablas en sql/chat.sql; 👍 en sql/chat_vistos.sql; respuestas e hilos (dic 2026)
// en sql/chat_respuestas.sql.
//
// Tiempo real: como Rutas, Server-Sent Events en memoria (una sola instancia
// en Railway). Cada pantalla abierta mantiene GET /api/chat/eventos y recibe
// los mensajes nuevos de sus canales.
const multer = require('multer');

const CANALES = { office: 'Office', lavanderia: 'Lavandería', mantenimiento: 'Mantenimiento', comercial: 'Comercial' };
const CANALES_POR_ROL = {
  Office: ['office'],
  Lavanderia: ['lavanderia'],
  Mantenimiento: ['mantenimiento'],
  // Comerciales con los responsables de Logística (pedido del usuario, 10 nov 2026)
  Comercial: ['comercial'],
  Logistica: Object.keys(CANALES),
  Direccion: Object.keys(CANALES)
};
const BUCKET = 'chat-fotos';
const MAX_TEXTO = 2000;
const REACCIONES = ['👍', '❤️', '😂', '👏', '✅', '😮'];
const POR_PAGINA = 50;

const canalesDe = u => (u && CANALES_POR_ROL[u.rol]) || [];

function registrar(app, { supabase, requiereLogin }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
  const subirFoto = (req, res, next) => upload.single('foto')(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'La foto supera los 10 MB' : err.message });
    next();
  });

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
  const fallo = (estado, msg) => Object.assign(new Error(msg), { estado });
  function canalPermitido(req) {
    const canal = String(req.params.canal || '');
    if (!CANALES[canal]) throw fallo(404, 'Ese chat no existe');
    if (!canalesDe(req.session.usuario).includes(canal)) throw fallo(403, 'No tienes acceso a este chat');
    return canal;
  }
  // Lo que ve la pantalla de cada mensaje (la foto se pide aparte, con permiso)
  const publico = m => ({ id: m.id, canal: m.canal, usuario: m.usuario, nombre: m.nombre, rol: m.rol, texto: m.texto, foto: !!m.foto_ruta, creado_en: m.creado_en, responde_a: m.responde_a || null, hilo_id: m.hilo_id || null });

  // ── Tiempo real ──
  const clientes = new Set(); // { res, canales }
  function emitir(mensaje, excluirPush, completo) {
    const linea = 'data: ' + JSON.stringify({ tipo: 'mensaje', mensaje: completo || publico(mensaje) }) + '\n\n';
    clientes.forEach(c => { if (c.canales.includes(mensaje.canal)) { try { c.res.write(linea); } catch (e) {} } });
    avisos.avisar(mensaje, excluirPush); // push a los dispositivos con avisos activados (lib/chatPush.js)
  }
  const avisos = require('./chatPush').registrar(app, { supabase, requiereLogin, CANALES, canalesDe });
  setInterval(() => { clientes.forEach(c => { try { c.res.write(': latido\n\n'); } catch (e) {} }); }, 25000).unref();

  app.get('/api/chat/eventos', requiereLogin, (req, res) => {
    const canales = canalesDe(req.session.usuario);
    if (!canales.length) return res.status(403).json({ error: 'Sin chats' });
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write('retry: 5000\n\n');
    const cliente = { res, canales };
    clientes.add(cliente);
    req.on('close', () => clientes.delete(cliente));
  });

  // Mis canales con los mensajes sin leer y el último mensaje de cada uno
  app.get('/api/chat/canales', requiereLogin, ruta('GET chat/canales', async req => {
    const u = req.session.usuario, mios = canalesDe(u);
    if (!mios.length) return { canales: [] };
    const [lecturas, ultimos] = await Promise.all([
      q(supabase.from('chat_lecturas').select('canal,ultimo_id').eq('usuario', u.usuario)),
      Promise.all(mios.map(c => q(supabase.from('chat_mensajes').select('*').eq('canal', c).order('id', { ascending: false }).limit(1))))
    ]);
    const leido = {}; lecturas.forEach(l => { leido[l.canal] = Number(l.ultimo_id) || 0; });
    const sinLeer = await Promise.all(mios.map(async c => {
      const { count, error } = await supabase.from('chat_mensajes').select('id', { count: 'exact', head: true })
        .eq('canal', c).gt('id', leido[c] || 0).neq('usuario', u.usuario);
      if (error) throw error;
      return count || 0;
    }));
    return { canales: mios.map((c, i) => ({ id: c, nombre: CANALES[c], sin_leer: sinLeer[i], ultimo: ultimos[i][0] ? publico(ultimos[i][0]) : null })) };
  }));

  // Mensajes de un canal: los 50 últimos, o los anteriores a ?antes=id
  app.get('/api/chat/:canal/mensajes', requiereLogin, ruta('GET chat/mensajes', async req => {
    const canal = canalPermitido(req);
    let consulta = supabase.from('chat_mensajes').select('*').eq('canal', canal).order('id', { ascending: false }).limit(POR_PAGINA);
    const antes = parseInt(req.query.antes);
    if (antes > 0) consulta = consulta.lt('id', antes);
    const filas = await q(consulta);
    return { canal, nombre: CANALES[canal], mensajes: await completar(filas.reverse().map(publico)), hay_mas: filas.length === POR_PAGINA };
  }));

  // Hilo (dic 2026): el primer mensaje de la conversación y todas sus respuestas
  app.get('/api/chat/hilo/:id', requiereLogin, ruta('GET chat/hilo', async req => {
    const [m] = await q(supabase.from('chat_mensajes').select('*').eq('id', parseInt(req.params.id) || 0));
    if (!m) throw fallo(404, 'Ese mensaje no existe');
    if (!canalesDe(req.session.usuario).includes(m.canal)) throw fallo(403, 'No tienes acceso a este chat');
    let raiz = m;
    if (m.hilo_id) [raiz] = await q(supabase.from('chat_mensajes').select('*').eq('id', m.hilo_id));
    if (!raiz) raiz = m;
    const respuestas = await q(supabase.from('chat_mensajes').select('*').eq('hilo_id', raiz.id).order('id').limit(300));
    const todos = await completar([raiz].concat(respuestas).map(publico));
    return { raiz: todos[0], mensajes: todos.slice(1) };
  }));

  app.post('/api/chat/:canal/mensajes', requiereLogin, subirFoto, ruta('POST chat/mensajes', async req => {
    const canal = canalPermitido(req);
    const u = req.session.usuario;
    const texto = String((req.body && req.body.texto) || '').trim().slice(0, MAX_TEXTO);
    if (req.file && !/^image\//.test(req.file.mimetype)) throw fallo(400, 'Solo se pueden mandar fotos');
    if (!texto && !req.file) throw fallo(400, 'Escribe algo o manda una foto');
    // Respuesta a un mensaje: se cita y entra en el hilo de ese mensaje
    let hilo = {};
    const respondeA = parseInt(req.body && req.body.responde_a) || 0;
    if (respondeA) {
      const [padre] = await q(supabase.from('chat_mensajes').select('id,canal,hilo_id').eq('id', respondeA));
      if (!padre || padre.canal !== canal) throw fallo(400, 'El mensaje al que respondes ya no existe');
      hilo = { responde_a: padre.id, hilo_id: padre.hilo_id || padre.id };
    }
    let foto_ruta = null;
    if (req.file) {
      const ext = req.file.mimetype === 'image/png' ? 'png' : req.file.mimetype === 'image/webp' ? 'webp' : 'jpg';
      foto_ruta = canal + '/' + new Date().toISOString().slice(0, 7) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
      const { error } = await supabase.storage.from(BUCKET).upload(foto_ruta, req.file.buffer, { contentType: req.file.mimetype });
      if (error) throw error;
    }
    const [m] = await q(supabase.from('chat_mensajes').insert({ canal, usuario: u.usuario, nombre: u.nombre || u.usuario, rol: u.rol, texto: texto || null, foto_ruta, ...hilo }).select());
    // Quien escribe ya ha leído hasta su propio mensaje
    await q(supabase.from('chat_lecturas').upsert({ usuario: u.usuario, canal, ultimo_id: m.id, actualizado_en: new Date().toISOString() }));
    const [completo] = await completar([publico(m)]);
    emitir(m, null, completo);
    return { mensaje: completo };
  }));

  // Marca como leído hasta el mensaje indicado (nunca hacia atrás)
  app.post('/api/chat/:canal/leido', requiereLogin, ruta('POST chat/leido', async req => {
    const canal = canalPermitido(req);
    const u = req.session.usuario, hasta = parseInt(req.body && req.body.ultimo_id) || 0;
    const [actual] = await q(supabase.from('chat_lecturas').select('ultimo_id').eq('usuario', u.usuario).eq('canal', canal));
    if (!actual || Number(actual.ultimo_id) < hasta) {
      await q(supabase.from('chat_lecturas').upsert({ usuario: u.usuario, canal, ultimo_id: hasta, actualizado_en: new Date().toISOString() }));
    }
    return {};
  }));

  // Foto de un mensaje: enlace temporal de Supabase, solo para quien está en ese chat
  app.get('/api/chat/foto/:id', requiereLogin, async (req, res) => {
    try {
      const [m] = await q(supabase.from('chat_mensajes').select('canal,foto_ruta').eq('id', parseInt(req.params.id) || 0));
      if (!m || !m.foto_ruta) return res.status(404).send('No encontrada');
      if (!canalesDe(req.session.usuario).includes(m.canal)) return res.status(403).send('Sin acceso');
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(m.foto_ruta, 600);
      if (error) throw error;
      res.set('Cache-Control', 'private, max-age=500');
      res.redirect(data.signedUrl);
    } catch (err) {
      console.error('Error en GET chat/foto:', err);
      res.status(500).send('Error');
    }
  });

  // Borrar un mensaje: solo Sergio (27 oct 2026). Se borra también su foto y
  // desaparece al momento en las pantallas abiertas.
  app.delete('/api/chat/mensajes/:id', requiereLogin, ruta('DELETE chat/mensajes', async req => {
    if (String(req.session.usuario.usuario || '').toLowerCase() !== 'sergio') throw fallo(403, 'No autorizado');
    const [m] = await q(supabase.from('chat_mensajes').select('id,canal,foto_ruta').eq('id', parseInt(req.params.id) || 0));
    if (!m) throw fallo(404, 'Ese mensaje no existe');
    await q(supabase.from('chat_mensajes').delete().eq('id', m.id));
    if (m.foto_ruta) await supabase.storage.from(BUCKET).remove([m.foto_ruta]);
    const linea = 'data: ' + JSON.stringify({ tipo: 'borrado', id: m.id, canal: m.canal }) + '\n\n';
    clientes.forEach(c => { if (c.canales.includes(m.canal)) { try { c.res.write(linea); } catch (e) {} } });
    return {};
  }));

  // ── 👍 «Entendido» (antes «✓ Visto», nov 2026): para dejar claro que un mensaje se ha recibido ──
  // Tabla chat_vistos. Cada mensaje sale con sus 👍 (vistos), el mensaje que cita
  // (cita) y cuántas respuestas tiene su hilo (respuestas).
  async function vistosDe(ids) {
    // '*': la columna emoji (sql/chat_reacciones.sql) puede no existir todavía
    const filas = await q(supabase.from('chat_vistos').select('*').in('mensaje_id', ids).order('creado_en'));
    const de = {};
    filas.forEach(v => { (de[v.mensaje_id] = de[v.mensaje_id] || []).push({ usuario: v.usuario, nombre: v.nombre, creado_en: v.creado_en, emoji: v.emoji || '👍' }); });
    return de;
  }
  async function completar(mensajes) {
    if (!mensajes.length) return mensajes;
    const ids = mensajes.map(m => m.id);
    const citados = [...new Set(mensajes.map(m => m.responde_a).filter(Boolean))];
    // Sin las columnas de sql/chat_respuestas.sql todavía, el chat sigue funcionando sin hilos
    const [vistos, resp, citas] = await Promise.all([
      vistosDe(ids),
      supabase.from('chat_mensajes').select('hilo_id').in('hilo_id', ids),
      citados.length ? supabase.from('chat_mensajes').select('id,usuario,nombre,texto,foto_ruta').in('id', citados) : Promise.resolve({ data: [] })
    ]);
    const cuantas = {}; (resp.data || []).forEach(r => { cuantas[r.hilo_id] = (cuantas[r.hilo_id] || 0) + 1; });
    const cita = {}; (citas.data || []).forEach(c => { cita[c.id] = { id: c.id, usuario: c.usuario, nombre: c.nombre, texto: (c.texto || '').slice(0, 160), foto: !!c.foto_ruta }; });
    return mensajes.map(m => ({ ...m, vistos: vistos[m.id] || [], respuestas: cuantas[m.id] || 0, cita: m.responde_a ? (cita[m.responde_a] || null) : null }));
  }
  // Pone, cambia o quita mi reacción en un mensaje (no en los míos) y lo avisa a las pantallas abiertas
  app.post('/api/chat/mensajes/:id/visto', requiereLogin, ruta('POST chat/visto', async req => {
    const u = req.session.usuario;
    const [m] = await q(supabase.from('chat_mensajes').select('id,canal,usuario').eq('id', parseInt(req.params.id) || 0));
    if (!m) throw fallo(404, 'Ese mensaje no existe');
    if (!canalesDe(u).includes(m.canal)) throw fallo(403, 'No tienes acceso a este chat');
    if (m.usuario === u.usuario) throw fallo(400, 'Es tu propio mensaje');
    const emoji = (req.body && req.body.emoji) || '👍';
    if (!REACCIONES.includes(emoji)) throw fallo(400, 'Reacción no válida');
    const [ya] = await q(supabase.from('chat_vistos').select('*').eq('mensaje_id', m.id).eq('usuario', u.usuario));
    if (ya && (ya.emoji || '👍') === emoji) await q(supabase.from('chat_vistos').delete().eq('mensaje_id', m.id).eq('usuario', u.usuario).select());
    else {
      // El 👍 se guarda sin nombrar la columna: funciona aunque no se haya ejecutado el SQL
      const { error } = ya
        ? await supabase.from('chat_vistos').update({ emoji }).eq('mensaje_id', m.id).eq('usuario', u.usuario).select()
        : await supabase.from('chat_vistos').insert({ mensaje_id: m.id, usuario: u.usuario, nombre: u.nombre || u.usuario, ...(emoji === '👍' ? {} : { emoji }) }).select();
      if (error) throw /emoji/.test(error.message || '') ? fallo(400, 'De momento solo está el 👍') : error;
    }
    const vistos = (await vistosDe([m.id]))[m.id] || [];
    const linea = 'data: ' + JSON.stringify({ tipo: 'vistos', id: m.id, canal: m.canal, vistos }) + '\n\n';
    clientes.forEach(c => { if (c.canales.includes(m.canal)) { try { c.res.write(linea); } catch (e) {} } });
    return { vistos };
  }));

  // Mensaje automático de los avisos de proyectos (lib/avisosProyecto.js),
  // firmado "Aviso Rentman". excluirPush: dispositivos que ya han recibido el
  // aviso por su cuenta (Logística y Dirección con avisos de proyectos).
  async function publicarAviso(canal, texto, excluirPush) {
    if (!CANALES[canal]) return null;
    const [m] = await q(supabase.from('chat_mensajes').insert({ canal, usuario: 'avisos', nombre: '🔔 Aviso Rentman', rol: null, texto }).select());
    emitir(m, excluirPush);
    return m;
  }
  return { publicarAviso };
}

module.exports = { registrar, CANALES, CANALES_POR_ROL, canalesDe };
