// Fichaje (dic 2026): registro diario de jornada (art. 34.9 ET) — sql/fichaje.sql.
// Pantallas: public/perfil.html (cada uno ficha y ve lo suyo), public/fichar.html
// (tablet de la nave, rol «Fichaje») y public/fichajes.html (Sergio y Leo).
//
// Decisiones del usuario (3 dic 2026):
// - La pausa no cuenta como trabajo: se ficha y se resta.
// - Fichan todos los que tienen ficha enlazada, salvo los que Sergio excluya.
// - Ven y corrigen Sergio (todos) y Leo (personal de Logística). El trabajador pide
//   la corrección desde su perfil; ellos la aprueban o la hacen directamente.
// - Las horas de más frente al turno las propone ORUM y Sergio las pasa a la Bolsa.
// La hora la pone siempre el servidor. Nada se borra: se anula con una corrección.
const { fechaValida } = require('./bolsa');
const A = require('./ausencias');
const crypto = require('crypto');
const path = require('path');

const TIPOS = { entrada: 'Entrada', pausa: 'Pausa', vuelta: 'Vuelta de la pausa', salida: 'Salida' };
// Ausencias que salen al fichar (vacaciones de la Bolsa, descansos, permisos y las de Horarios)
const NOMBRE_AUSENCIA = { vacaciones: 'de vacaciones', descanso: 'de descanso', permiso: 'de permiso', baja: 'de baja', medico: 'con cita médica', asuntos: 'de asuntos propios', falta: 'con una falta apuntada', otro: 'con una ausencia apuntada' };
// Un día entero de ausencia no deja fichar la entrada (dic 2026: José Enríquez fichaba estando de vacaciones)
const ausenciaBloquea = a => !!a && !a.medio;
const ACCIONES = { fuera: ['entrada'], dentro: ['pausa', 'salida'], pausa: ['vuelta', 'salida'] };
const HORAS_JORNADA_ABIERTA = 16;  // una entrada sin salida más antigua se da por olvidada
const MIN_PROPONER = 15;           // horas de más: se proponen a partir de 15 minutos
const DIAS_CORREGIR = 400;         // hasta cuándo atrás se puede corregir
// Quién ve y corrige: Sergio a todos, Leo a Logística (decisión del usuario)
const RESPONSABLES = { sergio: null, leo: ['Logística'] };
const FALLOS_TABLET = 8, BLOQUEO_TABLET_MS = 2 * 60 * 1000; // PIN mal en la tablet
const DESCANSO_DEFECTO = 30, DESCANSOS = [0, 15, 20, 30, 45, 60, 90]; // minutos incluidos en la jornada

class ErrorUsuario extends Error {}

// ── Hora de Madrid ──
const FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function madrid(momento) {
  const [fecha, hora] = FMT.format(new Date(momento)).split(' ');
  return { fecha, hora };
}
// «2026-12-03» + «08:05» de Madrid → ISO. null si la hora no existe (cambio de hora)
function deMadrid(fecha, hora) {
  if (!fechaValida(fecha) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(hora || ''))) return null;
  const [y, m, d] = fecha.split('-').map(Number), [h, mi] = hora.split(':').map(Number);
  for (const off of [60, 120]) {
    const t = Date.UTC(y, m - 1, d, h, mi) - off * 60000;
    const x = madrid(t);
    if (x.fecha === fecha && x.hora === hora) return new Date(t).toISOString();
  }
  return null;
}
const minutosEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 60000);
const ordenar = evs => evs.slice().sort((a, b) => Date.parse(a.momento) - Date.parse(b.momento) || (Number(a.id) || 0) - (Number(b.id) || 0));

// ── Jornadas ──
// De los fichajes vivos de una persona saca sus jornadas: { fecha (la de la entrada),
// entrada, salida, pausas [{ inicio, fin }], trabajado y pausa en minutos, abierta }.
// Una entrada con la anterior sin salida deja aquella como olvidada (sin_salida).
// errores: fichajes que no encajan (una pausa sin entrada, una vuelta sin pausa…).
function jornadas(eventos, ahora) {
  const out = [], errores = [];
  let j = null;
  const fin = x => x.salida || (x.olvidada ? null : new Date(ahora).toISOString());
  for (const e of ordenar(eventos)) {
    if (e.tipo === 'entrada') {
      if (j) j.olvidada = true;
      j = { fecha: madrid(e.momento).fecha, entrada: e.momento, salida: null, pausas: [], ids: [e.id], enPausa: false, olvidada: false };
      out.push(j);
      continue;
    }
    if (!j) { errores.push({ id: e.id, error: TIPOS[e.tipo] + ' sin entrada antes' }); continue; }
    if (e.tipo === 'pausa') {
      if (j.enPausa) { errores.push({ id: e.id, error: 'Dos pausas seguidas' }); continue; }
      j.pausas.push({ inicio: e.momento, fin: null }); j.enPausa = true;
    } else if (e.tipo === 'vuelta') {
      if (!j.enPausa) { errores.push({ id: e.id, error: 'Vuelta sin pausa antes' }); continue; }
      j.pausas[j.pausas.length - 1].fin = e.momento; j.enPausa = false;
    } else if (e.tipo === 'salida') {
      if (j.enPausa) { j.pausas[j.pausas.length - 1].fin = e.momento; j.enPausa = false; }
      j.salida = e.momento; j.ids.push(e.id);
      j = null;
      continue;
    }
    j.ids.push(e.id);
  }
  out.forEach(x => {
    if (!x.salida && !x.olvidada && minutosEntre(x.entrada, new Date(ahora).toISOString()) > HORAS_JORNADA_ABIERTA * 60) x.olvidada = true;
    x.abierta = !x.salida && !x.olvidada;
    const f = fin(x);
    if (!f) { x.trabajado = null; x.pausa = null; return; }
    x.pausa = x.pausas.reduce((s, p) => s + Math.max(0, minutosEntre(p.inicio, p.fin || f)), 0);
    x.trabajado = Math.max(0, minutosEntre(x.entrada, f) - x.pausa);
  });
  return { jornadas: out, errores };
}

// Estado ahora y qué se puede fichar
function estadoActual(eventos, ahora) {
  const { jornadas: js } = jornadas(eventos, ahora);
  const u = js[js.length - 1];
  const estado = u && u.abierta ? (u.enPausa ? 'pausa' : 'dentro') : 'fuera';
  const desde = !u || !u.abierta ? (u && u.salida) || null : u.enPausa ? u.pausas[u.pausas.length - 1].inicio : (u.pausas.length ? u.pausas[u.pausas.length - 1].fin : u.entrada);
  return { estado, desde, acciones: ACCIONES[estado], jornada: u && u.abierta ? u : null };
}

// Avisos de cada jornada (art. 34 ET): sin salida, más de 9 h, más de 6 h sin
// 15 min de pausa, menos de 12 h de descanso desde la anterior.
function controles(js) {
  return js.map((x, i) => {
    const avisos = [];
    if (x.olvidada) avisos.push('sin_salida');
    if (x.trabajado != null && x.trabajado > 9 * 60) avisos.push('mas_de_9h');
    if (x.trabajado != null && x.trabajado > 6 * 60 && x.pausa < 15) avisos.push('sin_pausa');
    const prev = js[i - 1];
    if (prev && prev.salida && minutosEntre(prev.salida, x.entrada) < 12 * 60) avisos.push('descanso_corto');
    return { ...x, avisos };
  });
}
const AVISOS = {
  sin_salida: 'Sin salida', mas_de_9h: 'Más de 9 h', sin_pausa: 'Más de 6 h sin 15 min de pausa', descanso_corto: 'Menos de 12 h desde la jornada anterior'
};

// Minutos del turno de un día (turnoDelDia de lib/ausencias). null si no tiene turno.
function minutosTurno(t) {
  if (!t) return null;
  if (t.libre) return 0;
  const m = (a, b) => {
    if (!a || !b) return 0;
    const [ha, ma] = a.split(':').map(Number), [hb, mb] = b.split(':').map(Number);
    return ((hb * 60 + mb) - (ha * 60 + ma) + 1440) % 1440;
  };
  return m(t.entrada, t.salida) + m(t.entrada2, t.salida2);
}

// Turno de hoy para la tablet: texto y minutos de trabajo esperados. El descanso va
// dentro del turno seguido (8:00–16:30 con 30 min = 8 h); en turno partido el hueco
// entre los dos tramos ya es el descanso.
function turnoTablet(t, descanso) {
  if (!t) return null;
  if (t.libre) return { texto: 'Libre', libre: true, objetivo: 0 };
  const total = minutosTurno(t), partido = !!(t.entrada2 && t.salida2);
  return { texto: [t.entrada && t.salida ? t.entrada + '–' + t.salida : null, partido ? t.entrada2 + '–' + t.salida2 : null].filter(Boolean).join(' y '),
    entrada: t.entrada, partido, objetivo: Math.max(0, partido ? total : total - (descanso || 0)) };
}

// Horas de más de un día: trabajado − turno, si el día está cerrado y tiene turno.
// { minutos } o { motivo } cuando no se puede calcular.
function deMasDelDia(jornadasDelDia, turno) {
  if (!jornadasDelDia.length) return { motivo: 'sin_fichajes' };
  if (jornadasDelDia.some(x => !x.salida)) return { motivo: 'sin_cerrar' };
  const tm = minutosTurno(turno);
  if (tm === null) return { motivo: 'sin_turno' };
  const trabajado = jornadasDelDia.reduce((s, x) => s + x.trabajado, 0);
  return { trabajado, turno: tm, minutos: trabajado - tm };
}

// Comprueba lo pedido en una corrección. { correccion } o { error }
// b = { fecha, anadir: [{ tipo, fecha?, hora }], quitar: [ids], motivo }
function validarCorreccion(b, idsPosibles, ahora) {
  b = b || {};
  const fecha = String(b.fecha || '');
  if (!fechaValida(fecha)) return { error: 'Indica el día' };
  const hoy = madrid(ahora).fecha;
  if (fecha > hoy) return { error: 'El día no puede ser futuro' };
  if (fecha < A.sumarDias(hoy, -DIAS_CORREGIR)) return { error: 'Ese día queda demasiado atrás' };
  const motivo = String(b.motivo == null ? '' : b.motivo).trim().slice(0, 500);
  if (motivo.length < 3) return { error: 'Explica el motivo de la corrección' };
  const anadir = [];
  for (const x of Array.isArray(b.anadir) ? b.anadir : []) {
    if (!x || !Object.prototype.hasOwnProperty.call(TIPOS, x.tipo)) return { error: 'Elige qué fichaje falta' };
    const f = x.fecha ? String(x.fecha) : fecha;
    if (f !== fecha && f !== A.sumarDias(fecha, 1)) return { error: 'Un fichaje corregido tiene que ser de ese día o del siguiente (turno de noche)' };
    const momento = deMadrid(f, x.hora);
    if (!momento) return { error: 'Revisa la hora (HH:MM)' };
    if (Date.parse(momento) > Date.parse(new Date(ahora).toISOString())) return { error: 'Un fichaje no puede quedar en el futuro' };
    anadir.push({ tipo: x.tipo, momento });
  }
  const quitar = [...new Set((Array.isArray(b.quitar) ? b.quitar : []).map(Number))];
  if (quitar.some(id => !idsPosibles.includes(id))) return { error: 'Solo se pueden quitar fichajes de ese día' };
  if (!anadir.length && !quitar.length) return { error: 'Indica qué falta o qué sobra' };
  if (anadir.length > 8) return { error: 'Como mucho 8 fichajes en una corrección' };
  return { correccion: { fecha, anadir, quitar, motivo } };
}

// Cómo quedarían los fichajes con la corrección. { eventos, errores }
function simular(eventos, correccion, ahora) {
  const nuevos = eventos.filter(e => !correccion.quitar.includes(Number(e.id)))
    .concat(correccion.anadir.map((x, i) => ({ id: 'n' + i, tipo: x.tipo, momento: x.momento })));
  return { eventos: nuevos, errores: jornadas(nuevos, ahora).errores };
}

// Lo que ve cada responsable. null = todos
function alcance(usuario) {
  const u = String(usuario || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(RESPONSABLES, u) ? { areas: RESPONSABLES[u] } : null;
}
const veA = (al, e) => !!al && (al.areas === null || al.areas.includes(e.area));

// CSV para la Inspección o para el propio trabajador (separador ;)
function csv(filas) {
  const celda = v => { const s = v == null ? '' : String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + filas.map(f => f.map(celda).join(';')).join('\r\n') + '\r\n';
}
const hm = min => min == null ? '' : (min < 0 ? '−' : '') + Math.floor(Math.abs(min) / 60) + ':' + String(Math.abs(min) % 60).padStart(2, '0');
function filasCsv(personas) {
  const filas = [['Trabajador', 'Fecha', 'Entrada', 'Salida', 'Pausas (h:mm)', 'Trabajado (h:mm)', 'Fichajes', 'Avisos', 'Correcciones']];
  personas.forEach(p => p.jornadas.forEach(j => {
    filas.push([p.nombre, j.fecha, madrid(j.entrada).hora, j.salida ? madrid(j.salida).fecha.slice(5) === j.fecha.slice(5) ? madrid(j.salida).hora : madrid(j.salida).hora + ' (' + madrid(j.salida).fecha + ')' : '',
      hm(j.pausa), hm(j.trabajado), (j.detalle || []).join(' · '), j.avisos.map(a => AVISOS[a]).join(' · '), (j.correcciones || []).join(' · ')]);
  }));
  return filas;
}

function registrar(app, { supabase, requiereLogin, bolsa, calendario, bcrypt, enviarPush }) {
  const quien = req => req.session.usuario.nombre || req.session.usuario.usuario;
  const ahora = () => Date.now();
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
    try {
      const r = await fn(req, res);
      if (r !== undefined) res.json({ ok: true, ...r });
    } catch (err) {
      if (err instanceof ErrorUsuario) return res.status(err.status || 400).json({ error: err.message });
      console.error('Error en ' + etiqueta + ':', err);
      res.status(500).json({ error: err.message });
    }
  };
  const fallo = (msg, status) => Object.assign(new ErrorUsuario(msg), { status });
  const idDe = s => { const n = Number(s); if (!Number.isInteger(n) || n <= 0) throw fallo('Identificador no válido'); return n; };
  const avisar = (usuarios, contenido) => { if (enviarPush && usuarios.length) enviarPush(usuarios, contenido).catch(err => console.error('[Fichaje] Aviso:', err.message)); };
  const ipDe = req => String(req.headers['x-forwarded-for'] || req.ip || '').split(',').pop().trim().slice(0, 60);
  const dispositivoDe = req => /Mobi|Android|iPhone|iPad/i.test(req.get('user-agent') || '') ? 'Móvil' : 'Ordenador';

  // ── Datos ──
  const eventosDe = (clave, desde, hasta) => todo(() => {
    let c = supabase.from('fichajes').select('id,tipo,momento,origen,usuario,correccion_id').eq('clave', clave).is('anulado_en', null).order('momento').order('id');
    if (desde) c = c.gte('momento', desde);
    if (hasta) c = c.lt('momento', hasta);
    return c;
  });
  const eventosDeTodos = (desde, hasta) => todo(() => supabase.from('fichajes').select('id,clave,tipo,momento,origen,usuario').is('anulado_en', null).gte('momento', desde).lt('momento', hasta).order('momento').order('id'));
  // Inicio del día de Madrid en ISO, con margen para el turno de noche
  const isoDia = fecha => deMadrid(fecha, '00:00') || fecha + 'T00:00:00Z';
  async function exentos() { return new Set((await q(supabase.from('fichaje_exentos').select('clave'))).map(x => x.clave)); }
  // Ajustes de fichaje por persona — sql/fichaje-ajustes.sql: minutos de descanso
  // incluidos en su jornada. El PIN es el de su usuario de ORUM Central.
  async function ajustes() { const m = {}; (await q(supabase.from('fichaje_ajustes').select('clave,descanso_min'))).forEach(x => { m[x.clave] = x; }); return m; }
  async function personas() {
    const [datos, usuarios, ex, aj] = await Promise.all([
      bolsa.cargar(),
      q(supabase.from('usuarios').select('usuario,nombre,rol,trabajador_clave,pin_hash,activo').not('trabajador_clave', 'is', null)),
      exentos(),
      ajustes()
    ]);
    const deClave = {}; usuarios.forEach(u => { deClave[u.trabajador_clave] = u; });
    return datos.empleados.map(e => {
      const u = deClave[e.clave], a = aj[e.clave] || {};
      return { clave: e.clave, nombre: e.nombre, area: e.area, usuario: u ? u.usuario : null,
        con_pin: !!(u && u.pin_hash),
        descanso_min: a.descanso_min == null ? DESCANSO_DEFECTO : Number(a.descanso_min),
        activo: !u || u.activo !== false, exento: ex.has(e.clave) };
    });
  }
  async function turnos(desde, hasta) {
    const [semana, dias] = await Promise.all([
      todo(() => supabase.from('turnos_semana').select('*').order('clave').order('dia')),
      todo(() => supabase.from('turnos_dia').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha'))
    ]);
    return (clave, fecha) => A.turnoDelDia(clave, fecha, semana, dias);
  }
  async function miFicha(req) {
    const [u] = await q(supabase.from('usuarios').select('trabajador_clave').eq('usuario', req.session.usuario.usuario));
    if (!u || !u.trabajador_clave) throw fallo('Tu usuario no está enlazado con tu ficha de trabajador. Díselo a Sergio.');
    const ps = await personas();
    const p = ps.find(x => x.clave === u.trabajador_clave);
    if (!p) throw fallo('Tu ficha ya no está en la plantilla. Díselo a Sergio.');
    return p;
  }
  const soloResponsable = (req, res, next) => {
    if (!alcance(req.session.usuario.usuario)) return res.status(403).json({ error: 'Solo Sergio y Leo ven los fichajes' });
    next();
  };
  const soloSergio = (req, res, next) => {
    if (String(req.session.usuario.usuario || '').toLowerCase() !== 'sergio') return res.status(403).json({ error: 'Solo Sergio puede hacer esto' });
    next();
  };
  const resp = [requiereLogin, soloResponsable];
  async function personaVisible(req, clave) {
    const p = (await personas()).find(x => x.clave === clave);
    if (!p || !veA(alcance(req.session.usuario.usuario), p)) throw fallo('No puedes ver los fichajes de esa persona', 403);
    return p;
  }
  // Responsables que deben enterarse de lo de una persona
  const responsablesDe = p => Object.keys(RESPONSABLES).filter(u => RESPONSABLES[u] === null || RESPONSABLES[u].includes(p.area)).filter(u => u !== p.usuario);

  // Fichar: comprueba el estado y guarda con la hora del servidor
  // La ausencia de hoy de una persona ({ tipo, medio, texto }) o null
  async function ausenciaDeHoy(clave, nombre, hoy) {
    if (!calendario) return null;
    let aus = {};
    try { aus = await calendario.ausencias(hoy, hoy); } catch (err) { console.error('[Fichaje] Ausencias:', err.message); return null; }
    const a = A.ausenciaDe(aus && aus[hoy], clave, nombre);
    return a ? { tipo: a.tipo, medio: !!a.medio, texto: 'Hoy estás ' + (NOMBRE_AUSENCIA[a.tipo] || 'con una ausencia apuntada') + (a.medio ? ' (medio día)' : '') } : null;
  }
  const accionesConAusencia = (acciones, a) => ausenciaBloquea(a) ? acciones.filter(x => x !== 'entrada') : acciones;

  async function fichar(p, tipo, origen, req, usuario) {
    if (!Object.prototype.hasOwnProperty.call(TIPOS, tipo)) throw fallo('Fichaje no válido');
    if (p.exento) throw fallo('No tienes que fichar. Si crees que es un error, díselo a Sergio.');
    if (tipo === 'entrada') {
      const a = await ausenciaDeHoy(p.clave, p.nombre, madrid(ahora()).fecha);
      if (ausenciaBloquea(a)) throw fallo(a.texto + ': no puedes fichar la entrada. Si vienes a trabajar, pide a tu responsable que quite la ausencia de hoy.');
    }
    const t = ahora();
    const evs = await eventosDe(p.clave, new Date(t - (HORAS_JORNADA_ABIERTA + 24) * 3600e3).toISOString());
    const e = estadoActual(evs, t);
    if (!e.acciones.includes(tipo)) throw fallo(e.estado === 'fuera' ? 'Ahora toca fichar la entrada' : e.estado === 'pausa' ? 'Estás en pausa: ficha la vuelta o la salida' : 'Ya has fichado la entrada');
    const [f] = await q(supabase.from('fichajes').insert({
      clave: p.clave, nombre: p.nombre, usuario, tipo, momento: new Date(t).toISOString(), origen,
      dispositivo: origen === 'tablet' ? (req.enlaceFichaje ? 'Enlace de fichaje: ' + req.enlaceFichaje.nombre : 'Tablet de la nave') : dispositivoDe(req), ip: ipDe(req)
    }).select());
    return { fichaje: { tipo, momento: f.momento, hora: madrid(f.momento).hora } };
  }

  // Registro de un mes de una persona: jornadas con avisos, detalle y correcciones
  async function registroMes(p, mes, eventos, correcciones) {
    const ini = mes + '-01', fin = A.sumarDias(new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10), 1);
    const evs = eventos.filter(e => e.clave === undefined || e.clave === p.clave);
    const js = controles(jornadas(evs, ahora()).jornadas).filter(j => j.fecha >= ini && j.fecha < fin);
    const deCorr = {};
    correcciones.filter(c => c.clave === p.clave && c.estado === 'aprobada').forEach(c => { (deCorr[c.fecha] = deCorr[c.fecha] || []).push((c.revisado_por || '') + ': ' + c.motivo); });
    js.forEach(j => {
      j.detalle = evs.filter(e => j.ids.includes(e.id)).map(e => TIPOS[e.tipo] + ' ' + madrid(e.momento).hora + (e.origen === 'correccion' ? ' (corregido)' : ''));
      j.correcciones = deCorr[j.fecha] || [];
    });
    return js;
  }
  const mesValido = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
  const rangoMes = mes => {
    const ultimo = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
    // Desde el día anterior (por si un turno empezó antes) hasta el día siguiente al último
    return { desde: isoDia(A.sumarDias(mes + '-01', -1)), hasta: isoDia(A.sumarDias(ultimo, 2)) };
  };
  const enviarCsv = (res, nombre, filas) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + nombre.replace(/[^\w.-]+/g, '_') + '"');
    res.send(csv(filas));
  };

  // Aplica una corrección ya validada (pide confirmación de que sigue cuadrando)
  async function aplicar(c, p, req) {
    const cambios = c.cambios;
    const desde = isoDia(A.sumarDias(c.fecha, -2)), hasta = isoDia(A.sumarDias(c.fecha, 3));
    const evs = await eventosDe(p.clave, desde, hasta);
    if (cambios.quitar.some(id => !evs.some(e => Number(e.id) === Number(id)))) throw fallo('Algún fichaje de la corrección ya no existe o ya está anulado');
    const s = simular(evs, cambios, ahora());
    if (s.errores.length) throw fallo('Así los fichajes no cuadrarían: ' + s.errores[0].error.toLowerCase());
    const ahoraIso = new Date(ahora()).toISOString(), por = quien(req);
    if (cambios.quitar.length) await q(supabase.from('fichajes').update({ anulado_en: ahoraIso, anulado_por: por, anulado_correccion_id: c.id }).in('id', cambios.quitar).is('anulado_en', null).select());
    if (cambios.anadir.length) await q(supabase.from('fichajes').insert(cambios.anadir.map(x => ({
      clave: p.clave, nombre: p.nombre, usuario: req.session.usuario.usuario, tipo: x.tipo, momento: x.momento, origen: 'correccion', correccion_id: c.id, dispositivo: dispositivoDe(req), ip: ipDe(req)
    }))).select());
  }
  // Fichajes de las jornadas que empezaron ese día (con la madrugada siguiente si
  // era turno de noche) y los sueltos de ese día que no encajan en ninguna
  async function eventosDelDia(clave, fecha) {
    const evs = await eventosDe(clave, isoDia(A.sumarDias(fecha, -1)), isoDia(A.sumarDias(fecha, 2)));
    const { jornadas: js, errores } = jornadas(evs, ahora());
    const ids = new Set();
    js.filter(j => j.fecha === fecha).forEach(j => j.ids.forEach(id => ids.add(id)));
    errores.forEach(e => { const x = evs.find(v => v.id === e.id); if (x && madrid(x.momento).fecha === fecha) ids.add(e.id); });
    return evs.filter(e => ids.has(e.id));
  }
  const idsDelDia = async (clave, fecha) => fechaValida(fecha) ? (await eventosDelDia(clave, fecha)).map(e => Number(e.id)) : [];
  async function comprobarCorreccion(b, p) {
    const v = validarCorreccion(b, await idsDelDia(p.clave, String((b || {}).fecha || '')), ahora());
    if (v.error) throw fallo(v.error);
    const evs = await eventosDe(p.clave, isoDia(A.sumarDias(v.correccion.fecha, -2)), isoDia(A.sumarDias(v.correccion.fecha, 3)));
    const s = simular(evs, v.correccion, ahora());
    if (s.errores.length) throw fallo('Así los fichajes no cuadrarían: ' + s.errores[0].error.toLowerCase());
    return v.correccion;
  }
  const cambiosDe = c => ({ anadir: c.anadir, quitar: c.quitar });

  // ── El trabajador ──
  app.get('/api/trabajador/fichaje', requiereLogin, ruta('GET trabajador/fichaje', async req => {
    const p = await miFicha(req);
    const t = ahora(), hoy = madrid(t).fecha;
    const [evs, corr, aus] = await Promise.all([
      eventosDe(p.clave, isoDia(A.sumarDias(hoy, -36))),
      q(supabase.from('fichaje_correcciones').select('*').eq('clave', p.clave).order('creado_en', { ascending: false }).limit(30)),
      ausenciaDeHoy(p.clave, p.nombre, hoy)
    ]);
    const e = estadoActual(evs, t);
    const js = controles(jornadas(evs, t).jornadas).filter(j => j.fecha >= A.sumarDias(hoy, -31)).reverse();
    js.forEach(j => { j.eventos = evs.filter(x => j.ids.includes(x.id)).map(x => ({ id: x.id, tipo: x.tipo, momento: x.momento, corregido: x.origen === 'correccion' })); });
    return {
      exento: p.exento, hoy, estado: e.estado, desde: e.desde, acciones: p.exento ? [] : accionesConAusencia(e.acciones, aus), ausencia: aus,
      jornada: e.jornada ? { entrada: e.jornada.entrada, trabajado: e.jornada.trabajado, pausa: e.jornada.pausa } : null,
      jornadas: js.map(j => ({ fecha: j.fecha, entrada: j.entrada, salida: j.salida, trabajado: j.trabajado, pausa: j.pausa, abierta: j.abierta, avisos: j.avisos, eventos: j.eventos })),
      correcciones: corr.map(c => ({ id: c.id, fecha: c.fecha, motivo: c.motivo, estado: c.estado, respuesta: c.respuesta, revisado_por: c.revisado_por, pedido_por: c.pedido_por, cambios: c.cambios, creado_en: c.creado_en }))
    };
  }));
  app.post('/api/trabajador/fichaje', requiereLogin, ruta('POST trabajador/fichaje', async req => {
    const p = await miFicha(req);
    return fichar(p, String((req.body || {}).tipo || ''), 'app', req, req.session.usuario.usuario);
  }));
  // Su registro de un mes en CSV
  app.get('/api/trabajador/fichaje/mes', requiereLogin, ruta('GET trabajador/fichaje/mes', async (req, res) => {
    const p = await miFicha(req), mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw fallo('Mes no válido');
    const r = rangoMes(mes);
    const [evs, corr] = await Promise.all([eventosDe(p.clave, r.desde, r.hasta), q(supabase.from('fichaje_correcciones').select('*').eq('clave', p.clave).eq('estado', 'aprobada'))]);
    enviarCsv(res, 'fichajes-' + mes + '.csv', filasCsv([{ nombre: p.nombre, jornadas: await registroMes(p, mes, evs, corr) }]));
  }));
  app.post('/api/trabajador/fichaje/correcciones', requiereLogin, ruta('POST trabajador/fichaje/correcciones', async req => {
    const p = await miFicha(req);
    const c = await comprobarCorreccion(req.body, p);
    if ((await q(supabase.from('fichaje_correcciones').select('id').eq('clave', p.clave).eq('fecha', c.fecha).eq('estado', 'pendiente'))).length) throw fallo('Ya tienes una corrección pendiente de ese día');
    const [fila] = await q(supabase.from('fichaje_correcciones').insert({
      clave: p.clave, nombre: p.nombre, fecha: c.fecha, cambios: cambiosDe(c), motivo: c.motivo, estado: 'pendiente', pedido_por: quien(req), pedido_usuario: req.session.usuario.usuario
    }).select());
    avisar(responsablesDe(p), { titulo: 'Corrección de fichaje', cuerpo: p.nombre + ' pide corregir el ' + c.fecha.slice(8, 10) + '/' + c.fecha.slice(5, 7), url: '/fichajes', tag: 'fichaje-corr-' + fila.id });
    return { id: fila.id };
  }));
  app.post('/api/trabajador/fichaje/correcciones/:id/cancelar', requiereLogin, ruta('POST cancelar corrección', async req => {
    const p = await miFicha(req);
    const [c] = await q(supabase.from('fichaje_correcciones').update({ estado: 'cancelada', revisado_en: new Date().toISOString() }).eq('id', idDe(req.params.id)).eq('clave', p.clave).eq('estado', 'pendiente').select());
    if (!c) throw fallo('Ya no está pendiente');
    return {};
  }));

  // ── Tablet de la nave (rol «Fichaje», modo quiosco): el trabajador teclea su PIN,
  // la tablet le reconoce, ve su turno y sus contadores y ficha. Pantalla public/fichar.html.
  const fallosTablet = new Map(); // tablet -> { n, desde }
  // Enlace de fichaje (16 dic 2026): /fichaje/<llave> abre solo la pantalla de fichar,
  // sin entrar en ORUM Central. La llave va en la cabecera X-Fichaje-Llave; se guarda su
  // huella en fichaje_enlaces (sql/fichaje-enlaces.sql) y Sergio la anula cuando quiera.
  const huellaLlave = l => crypto.createHash('sha256').update('fichaje:' + String(l)).digest('hex');
  const enlacesCache = new Map(); // huella -> { enlace, hasta }
  async function enlaceDe(llave) {
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(String(llave || ''))) return null;
    const h = huellaLlave(llave), c = enlacesCache.get(h);
    if (c && c.hasta > Date.now()) return c.enlace;
    const [e] = await q(supabase.from('fichaje_enlaces').select('id,nombre').eq('llave_huella', h).is('anulado_en', null));
    enlacesCache.set(h, { enlace: e || null, hasta: Date.now() + 30000 });
    return e || null;
  }
  // Vale la sesión de la tablet (rol «Fichaje») o un enlace de fichaje vivo
  const soloTablet = async (req, res, next) => {
    try {
      if (req.session.usuario && req.session.usuario.rol === 'Fichaje') return next();
      const e = await enlaceDe(req.get('x-fichaje-llave'));
      if (e) { req.enlaceFichaje = e; return next(); }
      res.status(401).json({ error: 'Este enlace de fichaje ya no es válido. Pide uno nuevo a Sergio.', enlace: 'invalido' });
    } catch (err) { res.status(500).json({ error: err.message }); }
  };
  app.get('/fichaje/:llave', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'fichar.html')));
  // ¿De quién es este PIN? El de su usuario de ORUM Central (no se repite entre usuarios)
  async function identificar(pin) {
    if (!/^\d{4}$/.test(pin)) return null;
    const us = await q(supabase.from('usuarios').select('trabajador_clave,pin_hash,activo').not('trabajador_clave', 'is', null).not('pin_hash', 'is', null));
    for (const u of us) if (u.activo !== false && await bcrypt.compare(pin, u.pin_hash)) return (await personas()).find(x => x.clave === u.trabajador_clave) || null;
    return null;
  }
  async function deTablet(req) {
    const id = (req.enlaceFichaje ? 'enlace' + req.enlaceFichaje.id + ':' + ipDe(req) : req.sessionID || ipDe(req)), t = ahora(), f = fallosTablet.get(id);
    if (f && t - f.desde >= BLOQUEO_TABLET_MS) fallosTablet.delete(id);
    if (fallosTablet.get(id) && fallosTablet.get(id).n >= FALLOS_TABLET) throw fallo('Demasiados PIN incorrectos. Espera un par de minutos.', 429);
    const p = await identificar(String((req.body || {}).pin || ''));
    if (!p || !p.activo) {
      const x = fallosTablet.get(id) || { n: 0, desde: t }; x.n++; fallosTablet.set(id, x);
      throw fallo('PIN incorrecto');
    }
    fallosTablet.delete(id);
    if (p.exento) throw fallo('No tienes que fichar. Si crees que es un error, díselo a Sergio.');
    return p;
  }
  // Lo que ve el trabajador: turno de hoy, descanso incluido, estado y la jornada en curso
  // (o la última de hoy ya cerrada) con sus horas, para que la tablet cuente en vivo.
  async function fichaTablet(p) {
    const t = ahora(), hoy = madrid(t).fecha;
    const [evs, turnoDe, aus] = await Promise.all([eventosDe(p.clave, new Date(t - (HORAS_JORNADA_ABIERTA + 24) * 3600e3).toISOString()), turnos(hoy, hoy), ausenciaDeHoy(p.clave, p.nombre, hoy)]);
    const e = estadoActual(evs, t), tu = turnoDe(p.clave, hoy);
    const js = jornadas(evs, t).jornadas;
    const j = e.jornada || js.filter(x => x.fecha === hoy && x.salida).pop() || null;
    const hechas = js.filter(x => x.fecha === hoy && x.salida && x !== j);
    return {
      clave: p.clave, nombre: p.nombre, area: p.area, estado: e.estado, acciones: accionesConAusencia(e.acciones, aus), ausencia: aus,
      turno: turnoTablet(tu, p.descanso_min), descanso_min: p.descanso_min,
      jornada: j ? { entrada: j.entrada, salida: j.salida, pausas: j.pausas, trabajado: j.trabajado, pausa: j.pausa } : null,
      antes: { trabajado: hechas.reduce((s, x) => s + (x.trabajado || 0), 0), pausa: hechas.reduce((s, x) => s + (x.pausa || 0), 0) },
      ahora: new Date(t).toISOString()
    };
  }
  app.post('/api/fichaje-tablet/entrar', soloTablet, ruta('POST fichaje-tablet/entrar', async req => ({ persona: await fichaTablet(await deTablet(req)) })));
  app.post('/api/fichaje-tablet/fichar', soloTablet, ruta('POST fichaje-tablet/fichar', async req => {
    const p = await deTablet(req);
    const r = await fichar(p, String((req.body || {}).tipo || ''), 'tablet', req, p.usuario || null);
    return { ...r, persona: await fichaTablet(p) };
  }));

  // ── Sergio y Leo ──
  app.get('/api/fichajes/hoy', resp, ruta('GET fichajes/hoy', async req => {
    const al = alcance(req.session.usuario.usuario), t = ahora(), hoy = madrid(t).fecha, ahoraHm = madrid(t).hora;
    const ps = (await personas()).filter(p => veA(al, p));
    const [evs, turnoDe, aus, pend] = await Promise.all([
      eventosDeTodos(new Date(t - 8 * 864e5).toISOString(), new Date(t + 60000).toISOString()),
      turnos(hoy, hoy),
      calendario ? calendario.ausencias(hoy, hoy).catch(() => ({})) : {},
      q(supabase.from('fichaje_correcciones').select('clave').eq('estado', 'pendiente'))
    ]);
    // Quién está de vacaciones, de baja o libre hoy (no se le avisa de «sin fichar»)
    const ausenteHoy = p => { const a = A.ausenciaDe(aus && aus[hoy], p.clave, p.nombre); return !!a && !a.medio; };
    return {
      hoy, hora: ahoraHm,
      personas: ps.map(p => {
        const mis = evs.filter(e => e.clave === p.clave), e = estadoActual(mis, t);
        const js = jornadas(mis, t).jornadas.filter(j => j.fecha === hoy);
        const tu = turnoDe(p.clave, hoy);
        const trabajadoHoy = js.reduce((s, j) => s + (j.trabajado || 0), 0);
        const debia = tu && !tu.libre && tu.entrada && tu.entrada <= ahoraHm && !js.length && e.estado === 'fuera' && !ausenteHoy(p);
        return {
          clave: p.clave, nombre: p.nombre, area: p.area, usuario: p.usuario, con_pin: p.con_pin, descanso_min: p.descanso_min, exento: p.exento,
          estado: e.estado, desde: e.desde, ausente: ausenteHoy(p), trabajado: trabajadoHoy, turno: tu ? (tu.libre ? 'Libre' : [tu.entrada + '–' + tu.salida, tu.entrada2 ? tu.entrada2 + '–' + tu.salida2 : null].filter(Boolean).join(' y ')) : null,
          sin_fichar: !!debia && !p.exento, olvido: jornadas(mis, t).jornadas.some(j => j.olvidada && j.fecha >= A.sumarDias(hoy, -7)),
          correcciones: pend.filter(c => c.clave === p.clave).length
        };
      })
    };
  }));
  app.get('/api/fichajes/contador', requiereLogin, ruta('GET fichajes/contador', async req => {
    const al = alcance(req.session.usuario.usuario);
    if (!al) return { pendientes: 0 };
    const pend = await q(supabase.from('fichaje_correcciones').select('clave').eq('estado', 'pendiente'));
    if (!pend.length) return { pendientes: 0 };
    const ps = await personas();
    return { pendientes: pend.filter(c => { const p = ps.find(x => x.clave === c.clave); return p && veA(al, p) && p.usuario !== req.session.usuario.usuario; }).length };
  }));
  app.get('/api/fichajes/registro', resp, ruta('GET fichajes/registro', async (req, res) => {
    const al = alcance(req.session.usuario.usuario), mes = String(req.query.mes || ''), clave = req.query.clave ? String(req.query.clave) : null;
    if (!mesValido(mes)) throw fallo('Mes no válido');
    const ps = (await personas()).filter(p => veA(al, p) && (!clave || p.clave === clave));
    const r = rangoMes(mes);
    const [evs, corr] = await Promise.all([eventosDeTodos(r.desde, r.hasta), q(supabase.from('fichaje_correcciones').select('*').eq('estado', 'aprobada').gte('fecha', A.sumarDias(mes + '-01', -1)).lte('fecha', mes + '-31'))]);
    const lista = [];
    for (const p of ps) {
      const mis = evs.filter(e => e.clave === p.clave);
      if (!mis.length && clave === null && p.exento) continue;
      lista.push({ clave: p.clave, nombre: p.nombre, area: p.area, usuario: p.usuario, exento: p.exento, jornadas: await registroMes(p, mes, mis, corr) });
    }
    if (req.query.formato === 'csv') return enviarCsv(res, 'fichajes-' + mes + (clave && lista[0] ? '-' + lista[0].nombre : '') + '.csv', filasCsv(lista));
    return {
      mes, personas: lista.map(p => ({ ...p, total: p.jornadas.reduce((s, j) => s + (j.trabajado || 0), 0), avisos: p.jornadas.reduce((s, j) => s + j.avisos.length, 0),
        jornadas: p.jornadas.map(j => ({ fecha: j.fecha, entrada: j.entrada, salida: j.salida, trabajado: j.trabajado, pausa: j.pausa, abierta: j.abierta, avisos: j.avisos, detalle: j.detalle, correcciones: j.correcciones, ids: j.ids })) }))
    };
  }));
  // Fichajes vivos de una persona en un día, para corregir
  app.get('/api/fichajes/dia', resp, ruta('GET fichajes/dia', async req => {
    const p = await personaVisible(req, String(req.query.clave || '')), fecha = String(req.query.fecha || '');
    if (!fechaValida(fecha)) throw fallo('Fecha no válida');
    const evs = await eventosDelDia(p.clave, fecha);
    return { nombre: p.nombre, eventos: evs.map(e => ({ id: e.id, tipo: e.tipo, momento: e.momento, corregido: e.origen === 'correccion' })) };
  }));
  app.get('/api/fichajes/correcciones', resp, ruta('GET fichajes/correcciones', async req => {
    const al = alcance(req.session.usuario.usuario);
    const [ps, lista] = await Promise.all([personas(), q(supabase.from('fichaje_correcciones').select('*').order('creado_en', { ascending: false }).limit(300))]);
    const vis = lista.filter(c => { const p = ps.find(x => x.clave === c.clave); return p && veA(al, p); });
    const conEventos = async c => {
      if (c.estado !== 'pendiente') return c;
      const evs = await eventosDelDia(c.clave, c.fecha);
      return { ...c, eventos: evs.map(e => ({ id: e.id, tipo: e.tipo, momento: e.momento })), propia: (ps.find(x => x.clave === c.clave) || {}).usuario === req.session.usuario.usuario };
    };
    return {
      pendientes: await Promise.all(vis.filter(c => c.estado === 'pendiente').map(conEventos)),
      revisadas: vis.filter(c => c.estado !== 'pendiente').slice(0, 60)
    };
  }));
  app.post('/api/fichajes/correcciones/:id/:que(aprobar|rechazar)', resp, ruta('POST revisar corrección', async req => {
    const id = idDe(req.params.id), que = req.params.que;
    const [c] = await q(supabase.from('fichaje_correcciones').select('*').eq('id', id));
    if (!c || c.estado !== 'pendiente') throw fallo('Ya no está pendiente');
    const p = await personaVisible(req, c.clave);
    if (p.usuario && p.usuario === req.session.usuario.usuario && String(req.session.usuario.usuario).toLowerCase() !== 'sergio') throw fallo('Tu propia corrección la revisa Sergio');
    const respuesta = String((req.body || {}).respuesta || '').trim().slice(0, 500) || null;
    if (que === 'rechazar' && !respuesta) throw fallo('Escribe por qué la rechazas');
    if (que === 'aprobar') await aplicar(c, p, req);
    const [hecha] = await q(supabase.from('fichaje_correcciones').update({ estado: que === 'aprobar' ? 'aprobada' : 'rechazada', revisado_por: quien(req), revisado_en: new Date().toISOString(), respuesta })
      .eq('id', id).eq('estado', 'pendiente').select());
    if (!hecha) throw fallo('Ya no está pendiente');
    if (p.usuario) avisar([p.usuario], { titulo: que === 'aprobar' ? 'Corrección aprobada' : 'Corrección rechazada', cuerpo: 'Tu fichaje del ' + c.fecha.slice(8, 10) + '/' + c.fecha.slice(5, 7), url: '/perfil', tag: 'fichaje-corr-' + id });
    return {};
  }));
  // Corrección directa de un responsable: queda aprobada al momento, con su motivo
  app.post('/api/fichajes/corregir', resp, ruta('POST fichajes/corregir', async req => {
    const p = await personaVisible(req, String((req.body || {}).clave || ''));
    if (p.usuario && p.usuario === req.session.usuario.usuario && String(req.session.usuario.usuario).toLowerCase() !== 'sergio') throw fallo('Tus propios fichajes los corrige Sergio');
    const c = await comprobarCorreccion(req.body, p);
    const [fila] = await q(supabase.from('fichaje_correcciones').insert({
      clave: p.clave, nombre: p.nombre, fecha: c.fecha, cambios: cambiosDe(c), motivo: c.motivo, estado: 'pendiente', pedido_por: quien(req), pedido_usuario: req.session.usuario.usuario
    }).select());
    try { await aplicar(fila, p, req); } catch (err) {
      await q(supabase.from('fichaje_correcciones').update({ estado: 'cancelada', respuesta: 'No se pudo aplicar: ' + err.message }).eq('id', fila.id).select());
      throw err;
    }
    await q(supabase.from('fichaje_correcciones').update({ estado: 'aprobada', revisado_por: quien(req), revisado_en: new Date().toISOString() }).eq('id', fila.id).select());
    if (p.usuario && p.usuario !== req.session.usuario.usuario) avisar([p.usuario], { titulo: 'Fichaje corregido', cuerpo: quien(req) + ' ha corregido tu fichaje del ' + c.fecha.slice(8, 10) + '/' + c.fecha.slice(5, 7), url: '/perfil', tag: 'fichaje-corr-' + fila.id });
    return { id: fila.id };
  }));
  // Quién no ficha (solo Sergio)
  app.post('/api/fichajes/exentos', requiereLogin, soloSergio, ruta('POST fichajes/exentos', async req => {
    const b = req.body || {};
    const p = (await personas()).find(x => x.clave === String(b.clave || ''));
    if (!p) throw fallo('Persona no encontrada');
    if (b.exento) await q(supabase.from('fichaje_exentos').upsert({ clave: p.clave, nombre: p.nombre, motivo: String(b.motivo || '').trim().slice(0, 300) || null, registrado_por: quien(req) }).select());
    else await q(supabase.from('fichaje_exentos').delete().eq('clave', p.clave).select());
    return {};
  }));

  // Enlaces de fichaje (solo Sergio): crear, ver y anular
  app.get('/api/fichajes/enlaces', requiereLogin, soloSergio, ruta('GET fichajes/enlaces', async () => ({
    enlaces: await q(supabase.from('fichaje_enlaces').select('id,nombre,creado_por,creado_en').is('anulado_en', null).order('creado_en'))
  })));
  app.post('/api/fichajes/enlaces', requiereLogin, soloSergio, ruta('POST fichajes/enlaces', async req => {
    const nombre = String((req.body || {}).nombre || '').trim().slice(0, 60) || 'Tablet de la nave';
    const llave = crypto.randomBytes(24).toString('base64url');
    const [e] = await q(supabase.from('fichaje_enlaces').insert({ nombre, llave_huella: huellaLlave(llave), creado_por: quien(req) }).select('id,nombre'));
    return { enlace: e, ruta: '/fichaje/' + llave };
  }));
  app.post('/api/fichajes/enlaces/:id/anular', requiereLogin, soloSergio, ruta('POST anular enlace', async req => {
    await q(supabase.from('fichaje_enlaces').update({ anulado_en: new Date().toISOString(), anulado_por: quien(req) }).eq('id', idDe(req.params.id)).select());
    enlacesCache.clear();
    return {};
  }));

  // Descanso incluido en la jornada de cada persona (solo Sergio)
  async function guardarAjuste(p, cambios, req) {
    const [x] = await q(supabase.from('fichaje_ajustes').select('clave').eq('clave', p.clave));
    const fila = { ...cambios, nombre: p.nombre, actualizado_por: quien(req), actualizado_en: new Date().toISOString() };
    if (x) await q(supabase.from('fichaje_ajustes').update(fila).eq('clave', p.clave).select());
    else await q(supabase.from('fichaje_ajustes').insert({ clave: p.clave, ...fila }).select());
  }
  app.post('/api/fichajes/descanso', requiereLogin, soloSergio, ruta('POST fichajes/descanso', async req => {
    const b = req.body || {}, m = Number(b.minutos);
    const p = (await personas()).find(x => x.clave === String(b.clave || ''));
    if (!p) throw fallo('Persona no encontrada');
    if (!DESCANSOS.includes(m)) throw fallo('Descanso no válido');
    await guardarAjuste(p, { descanso_min: m }, req);
    return {};
  }));

  // Horas de más frente al turno (propone ORUM, decide Sergio). Leo las ve de los suyos.
  app.get('/api/fichajes/horas-de-mas', resp, ruta('GET fichajes/horas-de-mas', async req => {
    const al = alcance(req.session.usuario.usuario), mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw fallo('Mes no válido');
    const ultimo = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
    const r = rangoMes(mes), t = ahora(), hoy = madrid(t).fecha;
    const ps = (await personas()).filter(p => veA(al, p) && !p.exento);
    const [evs, turnoDe, hechas, anio] = await Promise.all([
      eventosDeTodos(r.desde, r.hasta), turnos(mes + '-01', ultimo),
      q(supabase.from('fichaje_bolsa').select('*').gte('fecha', mes + '-01').lte('fecha', ultimo)),
      q(supabase.from('fichaje_bolsa').select('clave,minutos').eq('decision', 'bolsa').gte('fecha', mes.slice(0, 4) + '-01-01').lte('fecha', mes.slice(0, 4) + '-12-31'))
    ]);
    const propuestas = [], sinTurno = new Set();
    ps.forEach(p => {
      const js = jornadas(evs.filter(e => e.clave === p.clave), t).jornadas;
      [...new Set(js.map(j => j.fecha))].filter(f => f >= mes + '-01' && f <= ultimo && f < hoy).forEach(fecha => {
        const d = deMasDelDia(js.filter(j => j.fecha === fecha), turnoDe(p.clave, fecha));
        if (d.motivo === 'sin_turno') { sinTurno.add(p.nombre); return; }
        const hecha = hechas.find(h => h.clave === p.clave && h.fecha === fecha);
        if (hecha) { propuestas.push({ clave: p.clave, nombre: p.nombre, fecha, minutos: hecha.minutos, decision: hecha.decision, decidido_por: hecha.decidido_por }); return; }
        if (d.minutos >= MIN_PROPONER) propuestas.push({ clave: p.clave, nombre: p.nombre, fecha, minutos: d.minutos, trabajado: d.trabajado, turno: d.turno, decision: null });
        else if (d.motivo === 'sin_cerrar') propuestas.push({ clave: p.clave, nombre: p.nombre, fecha, minutos: null, decision: null, sin_cerrar: true });
      });
    });
    const anioPor = {}; anio.forEach(h => { anioPor[h.clave] = (anioPor[h.clave] || 0) + h.minutos; });
    return {
      mes, puede_decidir: String(req.session.usuario.usuario).toLowerCase() === 'sergio',
      propuestas: propuestas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, 'es')),
      sin_turno: [...sinTurno].sort(), en_el_anio: ps.filter(p => anioPor[p.clave]).map(p => ({ nombre: p.nombre, minutos: anioPor[p.clave] }))
    };
  }));
  app.post('/api/fichajes/horas-de-mas', requiereLogin, soloSergio, ruta('POST fichajes/horas-de-mas', async req => {
    const b = req.body || {}, fecha = String(b.fecha || ''), decision = b.decision === 'bolsa' ? 'bolsa' : b.decision === 'descartada' ? 'descartada' : null;
    if (!decision || !fechaValida(fecha)) throw fallo('Petición no válida');
    const p = (await personas()).find(x => x.clave === String(b.clave || ''));
    if (!p) throw fallo('Persona no encontrada');
    const t = ahora();
    if (fecha >= madrid(t).fecha) throw fallo('Solo días ya cerrados');
    const evs = await eventosDe(p.clave, isoDia(A.sumarDias(fecha, -1)), isoDia(A.sumarDias(fecha, 2)));
    const turnoDe = await turnos(fecha, fecha);
    const d = deMasDelDia(jornadas(evs, t).jornadas.filter(j => j.fecha === fecha), turnoDe(p.clave, fecha));
    if (d.motivo) throw fallo(d.motivo === 'sin_turno' ? 'No tiene turno ese día' : 'Ese día tiene un fichaje sin cerrar');
    if (d.minutos < MIN_PROPONER) throw fallo('Ese día no tiene horas de más');
    if ((await q(supabase.from('fichaje_bolsa').select('clave').eq('clave', p.clave).eq('fecha', fecha))).length) throw fallo('Ese día ya está decidido');
    // Primero se reserva el día (clave primaria): así no se apunta dos veces
    const { error } = await supabase.from('fichaje_bolsa').insert({ clave: p.clave, fecha, nombre: p.nombre, minutos: d.minutos, decision, decidido_por: quien(req) });
    if (error) throw fallo(error.code === '23505' ? 'Ese día ya está decidido' : error.message);
    if (decision === 'bolsa') {
      try {
        const [m] = await q(supabase.from('bolsa_movimientos').insert({ clave: p.clave, nombre: p.nombre, tipo: 'horas', cantidad: Math.round(d.minutos / 60 * 100) / 100, fecha, nota: 'Fichaje: ' + hm(d.minutos) + ' h más que su turno', registrado_por: quien(req) }).select());
        await q(supabase.from('fichaje_bolsa').update({ movimiento_id: m.id }).eq('clave', p.clave).eq('fecha', fecha).select());
      } catch (err) {
        await supabase.from('fichaje_bolsa').delete().eq('clave', p.clave).eq('fecha', fecha);
        throw err;
      }
    }
    return {};
  }));
}

module.exports = { registrar, turnoTablet, madrid, deMadrid, jornadas, estadoActual, controles, minutosTurno, deMasDelDia, validarCorreccion, simular, alcance, veA, csv, filasCsv, TIPOS, AVISOS, RESPONSABLES };
