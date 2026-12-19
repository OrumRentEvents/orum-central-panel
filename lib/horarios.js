// Horarios (16 dic 2026): pantalla única Personal → Horarios (public/pantallas/horarios.js).
// Junta lo del horario que estaba repartido: hoy en la nave, cuadrante, fichajes,
// ausencias, una ficha por persona y los ajustes. Lo que ya existía sigue en su sitio
// (lib/fichaje.js, lib/calendario.js, lib/trabajador.js); aquí va lo nuevo:
//   · Ausencias justificadas (baja, cita médica, permiso, asuntos propios, falta…) con
//     justificantes (bucket privado horarios-justificantes). Notas y archivos: solo quien
//     gestiona los fichajes (Sergio todo, Leo Logística).
//   · Faltas por justificar: días pasados con turno, sin fichar y sin ausencia apuntada.
//     Sergio: «No podemos tener una falta sin justificar».
//   · Rotaciones (lib/rotaciones.js): ciclos de semanas que se asignan a una persona.
// Tablas en sql/horarios.sql.
const multer = require('multer');
const A = require('./ausencias');
const ROT = require('./rotaciones');
const F = require('./fichaje');
const { puedeApuntar } = require('./bolsa');

const BUCKET = 'horarios-justificantes';
const TIPOS = { baja: 'Baja médica', medico: 'Cita médica', permiso: 'Permiso retribuido', asuntos: 'Asuntos propios', falta: 'Falta sin justificar', otro: 'Otra ausencia' };
const DIAS_FALTAS = 45; // hasta cuántos días atrás se buscan faltas
const MAX_ARCHIVO = 15 * 1024 * 1024, MAX_ARCHIVOS = 5;
const fechaValida = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !isNaN(new Date(f + 'T00:00:00Z'));
const esSergio = u => String((u && u.usuario) || '').toLowerCase() === 'sergio';

function registrar(app, { supabase, requiereLogin, bolsa, calendario }) {
  const quien = req => req.session.usuario.nombre || req.session.usuario.usuario;
  const fallo = (msg, estado) => Object.assign(new Error(msg), { estado: estado || 400 });
  async function q(promesa) {
    const { data, error } = await promesa;
    if (error) throw new Error(error.message);
    return data || [];
  }
  async function todo(consulta) {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const trozo = await q(consulta().range(desde, desde + 999));
      filas.push(...trozo);
      if (trozo.length < 1000) return filas;
    }
  }
  const ruta = (etiqueta, fn) => async (req, res) => {
    try { res.json({ ok: true, ...(await fn(req, res)) }); }
    catch (err) {
      if (err.estado) return res.status(err.estado).json({ error: err.message });
      console.error('Error en ' + etiqueta + ':', err);
      res.status(500).json({ error: err.message });
    }
  };
  const hoy = () => F.madrid(Date.now()).fecha;
  const alcanceDe = req => F.alcance(req.session.usuario.usuario);
  // Ver la pantalla: quien ve fichajes (Sergio, Leo) o quien cambia turnos
  const entra = (req, res, next) => (alcanceDe(req) || puedeApuntar(req.session.usuario)) ? next() : res.status(403).json({ error: 'No tienes acceso a Horarios' });
  const gestiona = (req, res, next) => alcanceDe(req) ? next() : res.status(403).json({ error: 'Esto lo llevan Sergio y Leo' });
  const editaTurnos = (req, res, next) => puedeApuntar(req.session.usuario) ? next() : res.status(403).json({ error: 'Los turnos los cambian Leo, Jesús Aguilera, Rafa Pérez y Sergio' });
  const mw = [requiereLogin, entra];

  // ── Personas (la plantilla de la Bolsa de horas) con lo de su horario ──
  async function rotaciones() {
    const [rots, asig] = await Promise.all([
      q(supabase.from('horario_rotaciones').select('*').is('anulado_en', null).order('id')),
      q(supabase.from('horario_rotacion_personas').select('*').is('anulado_en', null).order('desde'))
    ]);
    return { rots, asig };
  }
  async function personas(req) {
    const al = alcanceDe(req);
    const [datos, usuarios, ex, aj, semana, R] = await Promise.all([
      bolsa.cargar(),
      q(supabase.from('usuarios').select('usuario,nombre,rol,trabajador_clave,pin_hash,activo').not('trabajador_clave', 'is', null)),
      q(supabase.from('fichaje_exentos').select('clave')),
      q(supabase.from('fichaje_ajustes').select('clave,descanso_min')),
      todo(() => supabase.from('turnos_semana').select('*').order('clave').order('dia')),
      rotaciones().catch(() => ({ rots: [], asig: [] }))
    ]);
    const u = {}; usuarios.forEach(x => { u[x.trabajador_clave] = x; });
    const exento = new Set(ex.map(x => x.clave));
    const desc = {}; aj.forEach(x => { if (x.descanso_min != null) desc[x.clave] = Number(x.descanso_min); });
    const rot = {}; R.rots.forEach(r => { rot[r.id] = r; });
    const h = hoy();
    return datos.empleados.filter(e => !al || F.veA(al, e) || puedeApuntar(req.session.usuario)).map(e => {
      const us = u[e.clave];
      const futuras = R.asig.filter(a => a.clave === e.clave && rot[a.rotacion_id]);
      const actual = ROT.asignacionEn(futuras, h) || futuras.filter(a => a.desde > h)[0] || null;
      return {
        clave: e.clave, nombre: e.nombre, area: e.area,
        usuario: us ? us.usuario : null, usuario_activo: !!us && us.activo !== false, con_pin: !!(us && us.pin_hash), rol: us ? us.rol : null,
        ficha: !exento.has(e.clave), descanso_min: e.clave in desc ? desc[e.clave] : 30,
        semana: semana.filter(s => s.clave === e.clave).map(s => ({ dia: s.dia, entrada: s.entrada && s.entrada.slice(0, 5), salida: s.salida && s.salida.slice(0, 5), entrada2: s.entrada2 && s.entrada2.slice(0, 5), salida2: s.salida2 && s.salida2.slice(0, 5), libre: s.libre })),
        rotacion: actual ? { id: actual.id, rotacion_id: actual.rotacion_id, nombre: rot[actual.rotacion_id].nombre, desde: actual.desde, semana_inicio: actual.semana_inicio, semanas: rot[actual.rotacion_id].semanas.length } : null
      };
    });
  }

  // ── Resumen para las pestañas (qué puede hacer cada uno y los números rojos) ──
  app.get('/api/horarios/resumen', mw, ruta('GET horarios/resumen', async req => {
    const u = req.session.usuario, al = alcanceDe(req);
    const [corr, sol] = await Promise.all([
      al ? q(supabase.from('fichaje_correcciones').select('clave').eq('estado', 'pendiente')) : [],
      esSergio(u) ? q(supabase.from('trabajador_solicitudes').select('id').eq('estado', 'pendiente')).catch(() => []) : []
    ]);
    let faltas = 0;
    if (al) { try { faltas = (await buscarFaltas(req)).length; } catch (e) { console.error('[Horarios] faltas:', e.message); } }
    return {
      usuario: u.usuario, sergio: esSergio(u),
      puede: { fichajes: !!al, cuadrante: puedeApuntar(u), ausencias: !!al, solicitudes: esSergio(u), ajustes: esSergio(u) || puedeApuntar(u), tablet: esSergio(u) },
      n: { correcciones: corr.length, solicitudes: sol.length, faltas }
    };
  }));
  app.get('/api/horarios/personas', mw, ruta('GET horarios/personas', async req => ({ personas: await personas(req) })));

  // ── Faltas por justificar ──
  async function buscarFaltas(req) {
    const al = alcanceDe(req), h = hoy(), hasta = A.sumarDias(h, -1);
    const [primero] = await q(supabase.from('fichajes').select('momento').is('anulado_en', null).order('momento').limit(1));
    if (!primero) return [];
    let desde = F.madrid(primero.momento).fecha;
    if (desde < A.sumarDias(h, -DIAS_FALTAS)) desde = A.sumarDias(h, -DIAS_FALTAS);
    if (hasta < desde) return [];
    const [datos, ex, semana, dias, aus, evs] = await Promise.all([
      bolsa.cargar(),
      q(supabase.from('fichaje_exentos').select('clave')),
      todo(() => supabase.from('turnos_semana').select('*').order('clave').order('dia')),
      todo(() => supabase.from('turnos_dia').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha')),
      calendario.ausencias(desde, hasta),
      todo(() => supabase.from('fichajes').select('clave,momento').is('anulado_en', null).gte('momento', desde + 'T00:00:00Z').lt('momento', A.sumarDias(hasta, 2) + 'T00:00:00Z').order('momento'))
    ]);
    const exento = new Set(ex.map(x => x.clave));
    const fichado = new Set(evs.map(e => e.clave + '|' + F.madrid(e.momento).fecha));
    const out = [];
    datos.empleados.filter(e => F.veA(al, e) && !exento.has(e.clave)).forEach(e => {
      A.diasDelRango(desde, hasta).forEach(fecha => {
        const t = A.turnoDelDia(e.clave, fecha, semana, dias);
        if (!t || t.libre || !t.entrada) return;
        if (fichado.has(e.clave + '|' + fecha)) return;
        const a = A.ausenciaDe(aus && aus[fecha], e.clave, e.nombre);
        if (a && !a.medio) return;
        out.push({ clave: e.clave, nombre: e.nombre, area: e.area, fecha, turno: t.entrada + '–' + t.salida + (t.entrada2 ? ' y ' + t.entrada2 + '–' + t.salida2 : '') });
      });
    });
    return out.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(a.nombre).localeCompare(String(b.nombre), 'es')));
  }
  app.get('/api/horarios/faltas', requiereLogin, gestiona, ruta('GET horarios/faltas', async req => ({ faltas: await buscarFaltas(req), desde_dias: DIAS_FALTAS })));

  // ── Ausencias justificadas ──
  async function personaVisible(req, clave) {
    const datos = await bolsa.cargar();
    const e = datos.empleados.find(x => x.clave === clave);
    if (!e || !F.veA(alcanceDe(req), e)) throw fallo('No puedes gestionar a esa persona', 403);
    return e;
  }
  app.get('/api/horarios/ausencias', requiereLogin, gestiona, ruta('GET horarios/ausencias', async req => {
    const h = hoy();
    const desde = fechaValida(req.query.desde) ? req.query.desde : A.sumarDias(h, -90);
    const hasta = fechaValida(req.query.hasta) ? req.query.hasta : A.sumarDias(h, 180);
    const al = alcanceDe(req);
    const datos = await bolsa.cargar();
    const area = {}; datos.empleados.forEach(e => { area[e.clave] = e.area; });
    const filas = (await q(supabase.from('horario_ausencias').select('*').is('anulado_en', null).lte('fecha_inicio', hasta).gte('fecha_fin', desde).order('fecha_inicio', { ascending: false })))
      .filter(a => F.veA(al, { area: area[a.clave] }));
    const ids = filas.map(a => a.id);
    const archivos = ids.length ? await q(supabase.from('horario_ausencias_archivos').select('*').in('ausencia_id', ids).order('id')) : [];
    const conUrl = await Promise.all(archivos.map(async f => {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrl(f.ruta, 900);
      return { id: f.id, ausencia_id: f.ausencia_id, nombre: f.nombre, mime: f.mime, url: data ? data.signedUrl : null };
    }));
    return {
      tipos: TIPOS,
      ausencias: filas.map(a => ({ ...a, area: area[a.clave] || null, archivos: conUrl.filter(f => f.ausencia_id === a.id), justificada: a.tipo !== 'falta' && conUrl.some(f => f.ausencia_id === a.id) }))
    };
  }));
  app.post('/api/horarios/ausencias', requiereLogin, gestiona, ruta('POST horarios/ausencias', async req => {
    const b = req.body || {};
    const e = await personaVisible(req, String(b.clave || ''));
    if (!TIPOS[b.tipo]) throw fallo('Elige el tipo de ausencia');
    const ini = String(b.fecha_inicio || ''), fin = String(b.fecha_fin || b.fecha_inicio || '');
    if (!fechaValida(ini) || !fechaValida(fin) || fin < ini) throw fallo('Revisa las fechas');
    if (A.diasDelRango(ini, fin).length > 366) throw fallo('Como mucho un año');
    const fila = { clave: e.clave, nombre: e.nombre, tipo: b.tipo, fecha_inicio: ini, fecha_fin: fin, medio: !!b.medio && ini === fin, nota: String(b.nota || '').trim().slice(0, 500) || null, registrado_por: quien(req) };
    if (b.id) {
      const [ya] = await q(supabase.from('horario_ausencias').select('id,clave').eq('id', Number(b.id)).is('anulado_en', null));
      if (!ya || ya.clave !== e.clave) throw fallo('Esa ausencia ya no existe', 404);
      await q(supabase.from('horario_ausencias').update(fila).eq('id', ya.id).select());
      return { id: ya.id };
    }
    const [nueva] = await q(supabase.from('horario_ausencias').insert(fila).select('id'));
    return { id: nueva.id };
  }));
  async function ausenciaVisible(req, id) {
    const [a] = await q(supabase.from('horario_ausencias').select('*').eq('id', Number(id) || 0).is('anulado_en', null));
    if (!a) throw fallo('Esa ausencia ya no existe', 404);
    await personaVisible(req, a.clave);
    return a;
  }
  app.post('/api/horarios/ausencias/:id/anular', requiereLogin, gestiona, ruta('POST anular ausencia', async req => {
    const a = await ausenciaVisible(req, req.params.id);
    await q(supabase.from('horario_ausencias').update({ anulado_en: new Date().toISOString(), anulado_por: quien(req) }).eq('id', a.id).select());
    return {};
  }));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ARCHIVO, files: MAX_ARCHIVOS } });
  const subir = (req, res, next) => upload.array('archivos', MAX_ARCHIVOS)(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Un archivo supera los 15 MB' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Como mucho ' + MAX_ARCHIVOS + ' archivos a la vez' : err.message });
    next();
  });
  app.post('/api/horarios/ausencias/:id/archivos', requiereLogin, gestiona, subir, ruta('POST justificante', async req => {
    const a = await ausenciaVisible(req, req.params.id);
    const archivos = req.files || [];
    if (!archivos.length) throw fallo('Elige el justificante');
    for (const f of archivos) {
      if (!/^(image\/|application\/pdf)/.test(f.mimetype || '')) throw fallo('El justificante tiene que ser una foto o un PDF');
      const nombre = Buffer.from(f.originalname || 'justificante', 'latin1').toString('utf8').slice(0, 200);
      const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
      const ruta = a.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + limpio;
      const { error } = await supabase.storage.from(BUCKET).upload(ruta, f.buffer, { contentType: f.mimetype });
      if (error) throw new Error(error.message);
      await q(supabase.from('horario_ausencias_archivos').insert({ ausencia_id: a.id, ruta, nombre, mime: f.mimetype, tamano: f.size, subido_por: quien(req) }).select());
    }
    return { subidos: archivos.length };
  }));
  app.delete('/api/horarios/ausencias/:id/archivos/:aid', requiereLogin, gestiona, ruta('DELETE justificante', async req => {
    const a = await ausenciaVisible(req, req.params.id);
    const [f] = await q(supabase.from('horario_ausencias_archivos').select('*').eq('id', Number(req.params.aid) || 0).eq('ausencia_id', a.id));
    if (!f) throw fallo('Ese archivo ya no está', 404);
    await q(supabase.from('horario_ausencias_archivos').delete().eq('id', f.id));
    await supabase.storage.from(BUCKET).remove([f.ruta]);
    return {};
  }));

  // ── Rotaciones ──
  app.get('/api/horarios/rotaciones', mw, ruta('GET horarios/rotaciones', async () => {
    const R = await rotaciones();
    return { rotaciones: R.rots.map(r => ({ id: r.id, nombre: r.nombre, semanas: r.semanas, personas: R.asig.filter(a => a.rotacion_id === r.id).map(a => ({ id: a.id, clave: a.clave, nombre: a.nombre, desde: a.desde, semana_inicio: a.semana_inicio })) })) };
  }));
  app.post('/api/horarios/rotaciones', requiereLogin, editaTurnos, ruta('POST horarios/rotaciones', async req => {
    const b = req.body || {};
    const nombre = String(b.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!nombre) throw fallo('Ponle un nombre a la rotación');
    let semanas;
    try { semanas = ROT.validarSemanas(b.semanas); } catch (e) { throw fallo(e.message); }
    if (b.id) {
      const [ya] = await q(supabase.from('horario_rotaciones').select('id').eq('id', Number(b.id)).is('anulado_en', null));
      if (!ya) throw fallo('Esa rotación ya no existe', 404);
      await q(supabase.from('horario_rotaciones').update({ nombre, semanas, actualizado_por: quien(req), actualizado_en: new Date().toISOString() }).eq('id', ya.id).select());
      return { id: ya.id };
    }
    const [nueva] = await q(supabase.from('horario_rotaciones').insert({ nombre, semanas, creado_por: quien(req) }).select('id'));
    return { id: nueva.id };
  }));
  app.post('/api/horarios/rotaciones/:id/anular', requiereLogin, editaTurnos, ruta('POST anular rotación', async req => {
    const id = Number(req.params.id) || 0, ahora = new Date().toISOString();
    await q(supabase.from('horario_rotacion_personas').update({ anulado_en: ahora, anulado_por: quien(req) }).eq('rotacion_id', id).is('anulado_en', null).select());
    await q(supabase.from('horario_rotaciones').update({ anulado_en: ahora, anulado_por: quien(req) }).eq('id', id).is('anulado_en', null).select());
    return {};
  }));
  // Asignar una rotación a una persona desde una fecha (sustituye a las que empiezan ese día o después)
  app.post('/api/horarios/rotaciones/asignar', requiereLogin, editaTurnos, ruta('POST asignar rotación', async req => {
    const b = req.body || {};
    const datos = await bolsa.cargar();
    const e = datos.empleados.find(x => x.clave === String(b.clave || ''));
    if (!e) throw fallo('Persona no encontrada');
    const desde = String(b.desde || '');
    if (!fechaValida(desde)) throw fallo('Indica desde qué fecha');
    const ahora = new Date().toISOString();
    if (!b.rotacion_id) { // quitar la rotación desde esa fecha
      await q(supabase.from('horario_rotacion_personas').update({ anulado_en: ahora, anulado_por: quien(req) }).eq('clave', e.clave).gte('desde', desde).is('anulado_en', null).select());
      return {};
    }
    const [r] = await q(supabase.from('horario_rotaciones').select('id,semanas').eq('id', Number(b.rotacion_id)).is('anulado_en', null));
    if (!r) throw fallo('Esa rotación ya no existe');
    const semana = Math.max(0, Math.min(r.semanas.length - 1, Number(b.semana_inicio) || 0));
    await q(supabase.from('horario_rotacion_personas').update({ anulado_en: ahora, anulado_por: quien(req) }).eq('clave', e.clave).gte('desde', desde).is('anulado_en', null).select());
    const [n] = await q(supabase.from('horario_rotacion_personas').insert({ clave: e.clave, nombre: e.nombre, rotacion_id: r.id, desde, semana_inicio: semana, registrado_por: quien(req) }).select('id'));
    return { id: n.id };
  }));
}

module.exports = { registrar, TIPOS };
