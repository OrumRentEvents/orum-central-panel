// Perfil del trabajador, fase 1 (dic 2026) — /api/trabajador/*. Pantallas:
// public/perfil.html (cada uno lo suyo) y public/solicitudes.html (Sergio).
//
// - Cada usuario se enlaza con su ficha de la Bolsa de horas (usuarios.trabajador_clave,
//   Sistema → Usuarios). Con ella ve SOLO lo suyo: saldos, turnos, ausencias y solicitudes.
// - Pide vacaciones, descanso o permiso. Aprueba solo Sergio (decisión del usuario).
// - Al aprobar: vacaciones → bolsa_vacaciones; descanso → bolsa_movimientos (−días);
//   permiso → no toca saldos. Los tres salen en el Calendario y en los avisos de Rutas.
// - El motivo solo lo ven quien lo pide y Sergio: no se copia a la Bolsa ni al Calendario.
// - Nada se borra: se cancela (el trabajador, si está pendiente) o se anula (Sergio).
const { fechaValida, diasEntre } = require('./bolsa');
const { sumarDias, diasDelRango } = require('./ausencias');

const TIPOS = { vacaciones: 'Vacaciones', descanso: 'Descanso', permiso: 'Permiso' };
const MAX_DIAS_PERMISO_ATRAS = 30; // un permiso urgente se puede pedir ya pasado

class ErrorUsuario extends Error {}

// Comprueba lo pedido y calcula los días. { solicitud } o { error }
function validarSolicitud(b, hoy) {
  b = b || {};
  const tipo = String(b.tipo || '');
  if (!Object.prototype.hasOwnProperty.call(TIPOS, tipo)) return { error: 'Elige qué quieres pedir' };
  const medio = tipo === 'descanso' && b.medio === true;
  const inicio = String(b.fecha_inicio || ''), fin = medio ? inicio : String(b.fecha_fin || b.fecha_inicio || '');
  const dias = diasEntre(inicio, fin);
  if (dias === null) return { error: 'Revisa las fechas: la última no puede ser anterior a la primera' };
  if (tipo === 'permiso' ? inicio < sumarDias(hoy, -MAX_DIAS_PERMISO_ATRAS) : inicio < hoy) return { error: tipo === 'permiso' ? 'Como mucho, de los últimos ' + MAX_DIAS_PERMISO_ATRAS + ' días' : 'La fecha no puede ser pasada' };
  if (fin > sumarDias(hoy, 550)) return { error: 'Esa fecha queda demasiado lejos' };
  if (dias > 62) return { error: 'Como mucho 62 días en una solicitud' };
  const nota = String(b.nota == null ? '' : b.nota).trim().slice(0, 500) || null;
  if (tipo === 'permiso' && !nota) return { error: 'Escribe el motivo del permiso' };
  return { solicitud: { tipo, fecha_inicio: inicio, fecha_fin: fin, dias: medio ? 0.5 : dias, nota } };
}

// ¿Se pisa con otra solicitud viva o con vacaciones ya apuntadas? Devuelve cuál.
// `salvo`: id de la solicitud que se está aprobando.
function solapa(s, solicitudes, vacaciones, salvo) {
  const cruza = x => x.fecha_inicio <= s.fecha_fin && x.fecha_fin >= s.fecha_inicio;
  return solicitudes.find(x => x.id !== salvo && ['pendiente', 'aprobada'].includes(x.estado) && cruza(x))
    || vacaciones.find(v => !v.anulado_en && cruza(v)) || null;
}

// Si lo apuntado en la Bolsa se anuló allí, la solicitud ya no está en vigor
function estadoReal(s, anulados) {
  if (s.estado !== 'aprobada') return s.estado;
  if (s.vacaciones_id && anulados.vacaciones.has(Number(s.vacaciones_id))) return 'anulada';
  if (s.movimiento_id && anulados.movimientos.has(Number(s.movimiento_id))) return 'anulada';
  return 'aprobada';
}

function registrar(app, { supabase, requiereLogin, bolsa, calendario, enviarPush }) {
  const quien = req => req.session.usuario.nombre || req.session.usuario.usuario;
  const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  async function q(promesa) {
    const { data, error } = await promesa;
    if (error) throw new Error(error.message);
    return data || [];
  }
  const ruta = (etiqueta, fn) => async (req, res) => {
    try {
      res.json({ ok: true, ...(await fn(req)) });
    } catch (err) {
      if (err instanceof ErrorUsuario) return res.status(400).json({ error: err.message });
      console.error('Error en ' + etiqueta + ':', err);
      res.status(500).json({ error: err.message });
    }
  };
  const idDe = s => {
    const n = Number(s);
    if (!Number.isInteger(n) || n <= 0) throw new ErrorUsuario('Identificador no válido');
    return n;
  };
  const soloSergio = (req, res, next) => {
    if (String(req.session.usuario.usuario || '').toLowerCase() !== 'sergio') return res.status(403).json({ error: 'Solo Sergio revisa las solicitudes' });
    next();
  };
  const admin = [requiereLogin, soloSergio];

  // La ficha se lee siempre de la base: si Sergio cambia el enlace, vale al momento
  async function miClave(req) {
    const [u] = await q(supabase.from('usuarios').select('trabajador_clave').eq('usuario', req.session.usuario.usuario));
    if (!u || !u.trabajador_clave) throw new ErrorUsuario('Tu usuario no está enlazado con tu ficha de trabajador. Díselo a Sergio.');
    return u.trabajador_clave;
  }
  async function solicitudesDe(clave) {
    return conEstado(await q(supabase.from('trabajador_solicitudes').select('*').eq('clave', clave).order('fecha_inicio', { ascending: false }).limit(200)));
  }
  async function conEstado(lista) {
    const ids = campo => [...new Set(lista.map(s => s[campo]).filter(Boolean))];
    const iv = ids('vacaciones_id'), im = ids('movimiento_id');
    const [v, m] = await Promise.all([
      iv.length ? q(supabase.from('bolsa_vacaciones').select('id,anulado_en').in('id', iv)) : [],
      im.length ? q(supabase.from('bolsa_movimientos').select('id,anulado_en').in('id', im)) : []
    ]);
    const anulados = { vacaciones: new Set(v.filter(x => x.anulado_en).map(x => Number(x.id))), movimientos: new Set(m.filter(x => x.anulado_en).map(x => Number(x.id))) };
    return lista.map(s => ({ ...s, dias: Number(s.dias), estado: estadoReal(s, anulados) }));
  }
  const vacacionesDe = clave => q(supabase.from('bolsa_vacaciones').select('*').eq('clave', clave).is('anulado_en', null));

  // ── El trabajador ──
  app.get('/api/trabajador/perfil', requiereLogin, ruta('GET trabajador/perfil', async req => {
    const clave = await miClave(req);
    const [datos, solicitudes] = await Promise.all([bolsa.cargar(), solicitudesDe(clave)]);
    const e = datos.empleados.find(x => x.clave === clave);
    if (!e) throw new ErrorUsuario('Tu ficha ya no está en la plantilla. Díselo a Sergio.');
    const movimientos = datos.movimientos.filter(m => m.clave === clave && !m.anulado_en && ['horas', 'descanso'].includes(m.tipo))
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id).slice(0, 20)
      .map(m => ({ fecha: m.fecha, tipo: m.tipo, cantidad: Number(m.cantidad), motivo: m.motivo }));
    return {
      hoy: datos.hoy, nombre: e.nombre, area: e.area, anio: datos.anio,
      saldos: { horas: e.horas, descanso: e.descanso, vac_pendientes: e.vac_pendientes, vacaciones: e.vacaciones },
      movimientos, solicitudes: solicitudes.map(paraElTrabajador)
    };
  }));
  const paraElTrabajador = s => ({ id: s.id, tipo: s.tipo, fecha_inicio: s.fecha_inicio, fecha_fin: s.fecha_fin, dias: s.dias, nota: s.nota, estado: s.estado, respuesta: s.respuesta, creado_en: s.creado_en });

  // Su calendario: { fecha: { turno, ausencia } }
  app.get('/api/trabajador/calendario', requiereLogin, ruta('GET trabajador/calendario', async req => {
    const desde = String(req.query.desde || ''), hasta = String(req.query.hasta || '');
    if (!fechaValida(desde) || !fechaValida(hasta) || hasta < desde || diasDelRango(desde, hasta).length > 62) throw new ErrorUsuario('Rango de fechas no válido');
    const clave = await miClave(req);
    const [porDia, turnos] = await Promise.all([calendario.ausencias(desde, hasta), calendario.turnosEnRango(desde, hasta)]);
    const dias = {};
    const dia = f => (dias[f] = dias[f] || {});
    turnos.filter(t => t.clave === clave).forEach(t => { dia(t.inicio).turno = { texto: t.titulo, libre: t.libre, cambio: t.cambio }; });
    Object.entries(porDia).forEach(([f, l]) => {
      const a = l.find(x => x.clave === clave);
      if (a) dia(f).ausencia = { tipo: a.tipo, medio: a.medio };
    });
    return { dias };
  }));

  app.post('/api/trabajador/solicitudes', requiereLogin, ruta('POST trabajador/solicitudes', async req => {
    const clave = await miClave(req);
    const { solicitud, error } = validarSolicitud(req.body, hoy());
    if (error) throw new ErrorUsuario(error);
    const [datos, mias, vacaciones] = await Promise.all([bolsa.cargar(), solicitudesDe(clave), vacacionesDe(clave)]);
    const e = datos.empleados.find(x => x.clave === clave);
    if (!e) throw new ErrorUsuario('Tu ficha ya no está en la plantilla. Díselo a Sergio.');
    if (solapa(solicitud, mias, vacaciones)) throw new ErrorUsuario('Ya tienes algo pedido o apuntado en esas fechas');
    const [s] = await q(supabase.from('trabajador_solicitudes').insert({ ...solicitud, clave, nombre: e.nombre, estado: 'pendiente', usuario: req.session.usuario.usuario }).select());
    // El aviso no lleva el motivo: se ve en la pantalla bloqueada
    if (enviarPush) enviarPush(['sergio'], { titulo: 'Nueva solicitud', cuerpo: e.nombre + ' pide ' + TIPOS[s.tipo].toLowerCase() + ' (' + s.fecha_inicio.slice(8, 10) + '/' + s.fecha_inicio.slice(5, 7) + ')', url: '/solicitudes', tag: 'solicitud-' + s.id }).catch(err => console.error('[Trabajador] Aviso:', err.message));
    return { solicitud: paraElTrabajador({ ...s, dias: Number(s.dias) }) };
  }));

  // Cambia el estado solo si sigue en el que se esperaba: dos pulsaciones no cuentan dos veces
  async function pasar(id, de, cambios, filtroClave) {
    let c = supabase.from('trabajador_solicitudes').update(cambios).eq('id', id).eq('estado', de);
    if (filtroClave) c = c.eq('clave', filtroClave);
    const [s] = await q(c.select());
    return s;
  }

  app.post('/api/trabajador/solicitudes/:id/cancelar', requiereLogin, ruta('POST cancelar solicitud', async req => {
    const clave = await miClave(req);
    const s = await pasar(idDe(req.params.id), 'pendiente', { estado: 'cancelada', revisado_por: quien(req), revisado_en: new Date().toISOString() }, clave);
    if (!s) throw new ErrorUsuario('Ya no está pendiente: si quieres cambiarla, habla con Sergio');
    return {};
  }));

  // ── Sergio ──
  app.get('/api/trabajador/solicitudes', admin, ruta('GET trabajador/solicitudes', async () => {
    const [pendientes, revisadas, datos] = await Promise.all([
      q(supabase.from('trabajador_solicitudes').select('*').eq('estado', 'pendiente').order('creado_en')),
      q(supabase.from('trabajador_solicitudes').select('*').neq('estado', 'pendiente').order('revisado_en', { ascending: false }).limit(60)),
      bolsa.cargar()
    ]);
    const conQuien = {};
    if (pendientes.length) {
      const desde = pendientes.map(s => s.fecha_inicio).sort()[0], hasta = pendientes.map(s => s.fecha_fin).sort().pop();
      const porDia = await calendario.ausencias(desde, hasta);
      pendientes.forEach(s => {
        const nombres = new Set();
        diasDelRango(s.fecha_inicio, s.fecha_fin).forEach(f => (porDia[f] || []).forEach(a => { if (a.clave !== s.clave) nombres.add(a.nombre); }));
        conQuien[s.id] = [...nombres];
      });
    }
    return {
      pendientes: pendientes.map(s => {
        const e = datos.empleados.find(x => x.clave === s.clave);
        return { ...s, dias: Number(s.dias), area: e ? e.area : null, saldos: e ? { descanso: e.descanso, vac_pendientes: e.vac_pendientes } : null, ausentes: conQuien[s.id] || [] };
      }),
      revisadas: await conEstado(revisadas)
    };
  }));

  app.get('/api/trabajador/solicitudes/contador', admin, ruta('GET contador solicitudes', async () => ({
    pendientes: (await q(supabase.from('trabajador_solicitudes').select('id').eq('estado', 'pendiente'))).length
  })));

  app.post('/api/trabajador/solicitudes/:id/aprobar', admin, ruta('POST aprobar solicitud', async req => {
    const id = idDe(req.params.id);
    const [previa] = await q(supabase.from('trabajador_solicitudes').select('*').eq('id', id));
    if (!previa) throw new ErrorUsuario('Solicitud no encontrada');
    const [otras, vacaciones, datos] = await Promise.all([solicitudesDe(previa.clave), vacacionesDe(previa.clave), bolsa.cargar()]);
    if (!datos.empleados.some(e => e.clave === previa.clave)) throw new ErrorUsuario('Esa persona ya no está en la plantilla');
    if (solapa(previa, otras.filter(s => s.estado === 'aprobada'), vacaciones, id)) throw new ErrorUsuario('Ya tiene algo aprobado o apuntado en esas fechas');
    const s = await pasar(id, 'pendiente', { estado: 'aprobada', revisado_por: quien(req), revisado_en: new Date().toISOString(), respuesta: respuesta(req) });
    if (!s) throw new ErrorUsuario('Ya no está pendiente');
    const comun = { clave: s.clave, nombre: s.nombre, nota: 'Solicitud aprobada', registrado_por: quien(req) };
    try {
      if (s.tipo === 'vacaciones') {
        const [v] = await q(supabase.from('bolsa_vacaciones').insert({ ...comun, fecha_inicio: s.fecha_inicio, fecha_fin: s.fecha_fin, dias: Number(s.dias) }).select());
        await q(supabase.from('trabajador_solicitudes').update({ vacaciones_id: v.id }).eq('id', id).select());
      } else if (s.tipo === 'descanso') {
        const [m] = await q(supabase.from('bolsa_movimientos').insert({ ...comun, tipo: 'descanso', cantidad: -Number(s.dias), fecha: s.fecha_inicio }).select());
        await q(supabase.from('trabajador_solicitudes').update({ movimiento_id: m.id }).eq('id', id).select());
      }
    } catch (err) {
      // Que no quede aprobada sin estar en la Bolsa
      await q(supabase.from('trabajador_solicitudes').update({ estado: 'pendiente', revisado_por: null, revisado_en: null, respuesta: null }).eq('id', id).is('vacaciones_id', null).is('movimiento_id', null).select());
      throw err;
    }
    await avisarDecision(s, 'aprobada');
    return {};
  }));
  const respuesta = req => String((req.body && req.body.respuesta) || '').trim().slice(0, 500) || null;
  async function avisarDecision(s, que) {
    if (!enviarPush || !s.usuario) return;
    try { await enviarPush([s.usuario], { titulo: 'Solicitud ' + que, cuerpo: TIPOS[s.tipo] + ' del ' + s.fecha_inicio.slice(8, 10) + '/' + s.fecha_inicio.slice(5, 7), url: '/perfil', tag: 'solicitud-' + s.id }); } catch (err) { console.error('[Trabajador] Aviso:', err.message); }
  }

  app.post('/api/trabajador/solicitudes/:id/rechazar', admin, ruta('POST rechazar solicitud', async req => {
    if (!respuesta(req)) throw new ErrorUsuario('Escribe por qué se rechaza: lo verá el trabajador');
    const s = await pasar(idDe(req.params.id), 'pendiente', { estado: 'rechazada', revisado_por: quien(req), revisado_en: new Date().toISOString(), respuesta: respuesta(req) });
    if (!s) throw new ErrorUsuario('Ya no está pendiente');
    await avisarDecision(s, 'rechazada');
    return {};
  }));

  // Deshacer una aprobada: devuelve los días a la Bolsa y la quita del Calendario y de Rutas
  app.post('/api/trabajador/solicitudes/:id/anular', admin, ruta('POST anular solicitud', async req => {
    const id = idDe(req.params.id);
    const s = await pasar(id, 'aprobada', { estado: 'anulada', revisado_por: quien(req), revisado_en: new Date().toISOString(), respuesta: respuesta(req) });
    if (!s) throw new ErrorUsuario('No está aprobada');
    const marca = { anulado_por: quien(req), anulado_en: new Date().toISOString() };
    try {
      if (s.vacaciones_id) await q(supabase.from('bolsa_vacaciones').update(marca).eq('id', s.vacaciones_id).is('anulado_en', null).select());
      if (s.movimiento_id) await q(supabase.from('bolsa_movimientos').update(marca).eq('id', s.movimiento_id).is('anulado_en', null).select());
    } catch (err) {
      await q(supabase.from('trabajador_solicitudes').update({ estado: 'aprobada' }).eq('id', id).select());
      throw err;
    }
    await avisarDecision(s, 'anulada');
    return {};
  }));

  // Para enlazar usuarios con su ficha (Sistema → Usuarios)
  app.get('/api/trabajador/plantilla', admin, ruta('GET trabajador/plantilla', async () => ({
    empleados: (await bolsa.cargar()).empleados.map(e => ({ clave: e.clave, nombre: e.nombre, area: e.area }))
  })));
}

module.exports = { registrar, validarSolicitud, solapa, estadoReal, TIPOS };
