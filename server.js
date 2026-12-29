// ================================================================
// ORUM CENTRAL — Panel de administración con login por roles
// server.js
// ================================================================

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const fetch = require('node-fetch');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');
const { selectAll, llamarOrumCentralSupabase, obtenerMaterialDeProyecto, obtenerDetalleProyecto, obtenerConductores, obtenerEstadoVehiculos, obtenerEstadisticasRutas, obtenerEstadisticasMaterial, obtenerParadasParaEvolucion, ACCIONES: ACCIONES_SUPABASE, supabase } = require('./lib/supabaseSource');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);
// FIX (28 ago 2026): Express genera un ETag por defecto en toda respuesta.
// Si el navegador repite una petición GET con el mismo contenido (ej.
// recargar la misma pantalla dos veces seguidas), Express responde 304 sin
// cuerpo - y el fetch() del frontend intenta parsear ese cuerpo vacío como
// JSON y explota ("Error de conexión"), aunque el backend funcione bien.
// Esta app es un panel de datos en vivo (nunca queremos servir una
// respuesta cacheada), así que se desactiva el ETag entero.
app.set('etag', false);

const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL || 'PEGA_AQUI_LA_URL_DEL_DOGET';
const APPS_SCRIPT_TOKEN = process.env.APPS_SCRIPT_TOKEN || 'ORUMx2026CentralData9Q';

// (RUTAS_SCRIPT_URL ya no se usa: choferes e historial de Rutas están en
// Supabase desde oct 2026 - ver lib/rutasGuardado.js.)

// ── Hoja de Sheets "HORAS EXTRAS 2026" (Financiero → Personal → Extras) ──
// Compartida por el usuario como "Cualquiera con el enlace, Lector" (11 sep
// 2026) — se lee en vivo vía el endpoint público de Google Visualization
// (gviz), sin necesidad de OAuth ni Apps Script, pidiendo la pestaña
// "PAGOS <MES> <AÑO>" por nombre. Ver sincronizarExtrasDelMes() más abajo.
const EXTRAS_SHEET_ID = process.env.EXTRAS_SHEET_ID || '1CSit6DHHhpiCT63791dPu_SvgPsjohKQJhtfHCdWlbs';

// ── Fianzas (9 sep 2026, v2) ────────────────────────────────────
// El estado de la fianza vive en Rentman (campos personalizados del
// proyecto, panel "FIANZA" en la UI). /api/fianzas ya NO lo lee en vivo -
// desde el v2 lo lee de Supabase (proyectos.importe_fianza y compañía),
// volcado por OrumCentral.gs en cada webhook de proyecto + un backfill de
// un solo uso para el histórico (ver [[orum-caja-sistema]]). RENTMAN_TOKEN
// solo se usa aquí para el botón manual "recargar desde Rentman"
// (/api/fianzas/recargar) - añade en Railway la variable RENTMAN_TOKEN
// (mismo valor que ya usa caja-orum en su .env/Railway).
const RENTMAN_TOKEN = process.env.RENTMAN_TOKEN || 'PEGA_AQUI_EL_TOKEN_DE_RENTMAN';
const RENTMAN_URL = 'https://api.rentman.net';
// Campos personalizados del proyecto en Rentman (id del extrainputfield =
// sufijo "custom_N"). Verificado en vivo el 9 sep 2026 - si algún día se
// añade/quita un campo del panel FIANZA en Rentman, comprobar de nuevo con
// GET /extrainputfields antes de tocar estos números.
//   custom_3  = Importe Fianza
//   custom_4  = Forma de pago Fianza (enum)
//   custom_5  = Estado Fianza (enum)
//   custom_6  = Importe Devuelto Fianza
//   custom_9  = 4 últimos dígitos CC
//   custom_10 = Número operación TPV (cobro)
//   custom_15 = Número operación TPV (devolución) - campo añadido por el
//               usuario el 9 sep 2026, específicamente para poder localizar
//               una devolución de fianza por su nº de operación, distinto
//               del nº de operación del cobro original.
// Mapeo custom_4 → forma de pago (idéntico al ya usado en caja-orum/server.js,
// verificado cruzando caja_registros.metodo_pago='fianza-transferencia' de
// Supabase contra el custom_4 real del proyecto correspondiente en Rentman).
const FIANZA_METODOS = {
  '0': 'Transferencia Bancaria',
  '3': 'Efectivo Marbella',
  '4': 'Efectivo Monda',
  '5': 'TPV',
  '6': 'TPV Marbella',
  '7': 'TPV Monda'
};
// Mismo mapeo que caja-orum. '3' ("Sin Fianza", 4ª opción vista en el
// desplegable de Rentman) no está confirmado con un caso real todavía - si
// aparece, se muestra el código crudo en vez de una etiqueta inventada.
const FIANZA_ESTADOS = { '0': 'Pendiente', '1': 'Pagada', '2': 'Devuelta' };

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'orum-central-secret-cambiar-en-produccion',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 12,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production'
  }
}));

// Control de accesos e histórico de actividad (lib/actividad.js): va justo
// después de la sesión para ver todas las peticiones /api. También bloquea a
// los usuarios desactivados y los cambios de los de solo consulta.
require('./lib/actividad').registrar(app, { supabase, requiereLogin });

// Caché en memoria de las respuestas de ORUM CENTRAL (Apps Script). Apps
// Script tarda varios segundos en leer hojas grandes (PROYECTOS ya tiene
// 1750+ filas) — con esto, cualquier petición repetida en los siguientes
// segundos (cambiar de pestaña, otro usuario pidiendo lo mismo) se sirve
// al instante en vez de releer la hoja entera cada vez.
const CACHE_ORUM_CENTRAL = new Map(); // action -> { data, timestamp }
const CACHE_TTL_MS = 45 * 1000;

async function llamarOrumCentral(action, extraParams = {}) {
  // Solo cacheamos llamadas simples (sin parámetros extra) y nunca 'usuarios'
  // (login/contraseñas: siempre al día, coste bajo por ser poco frecuente).
  const cacheable = Object.keys(extraParams).length === 0 && action !== 'usuarios';
  if (cacheable) {
    const cacheado = CACHE_ORUM_CENTRAL.get(action);
    if (cacheado && (Date.now() - cacheado.timestamp) < CACHE_TTL_MS) {
      // Copia superficial: varias rutas hacen "resultado.data = resultado.data.filter(...)"
      // — sin esto, esa reasignación mutaría el objeto cacheado para todo el mundo.
      return { ...cacheado.data };
    }
  }

  // Fuente principal: Supabase (rápido, sincronizado en tiempo real + cron
  // cada 15 min como red de seguridad). Solo para acciones sin parámetros
  // extra - las que llevan extraParams siguen yendo a Apps Script tal cual.
  if (ACCIONES_SUPABASE[action] && Object.keys(extraParams).length === 0) {
    const data = await llamarOrumCentralSupabase(action);
    if (cacheable && !data.error) CACHE_ORUM_CENTRAL.set(action, { data, timestamp: Date.now() });
    return data;
  }

  const params = new URLSearchParams({ token: APPS_SCRIPT_TOKEN, action, ...extraParams });
  const url = `${APPS_SCRIPT_URL}?${params.toString()}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Apps Script respondió con status ${resp.status}`);
  const data = await resp.json();
  if (cacheable && !data.error) CACHE_ORUM_CENTRAL.set(action, { data, timestamp: Date.now() });
  return data;
}

async function llamarOrumCentralPost(body) {
  const resp = await fetch(APPS_SCRIPT_URL.replace('/exec', '/exec'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, token: 'ORUMx2026RutasWrite' })
  });
  if (!resp.ok) throw new Error('Apps Script POST error ' + resp.status);
  return resp.json();
}

function requiereLogin(req, res, next) {
  if (!req.session.usuario) return res.status(401).json({ error: 'No autenticado' });
  next();
}

// El rol Comercial solo puede ver su propio apartado (Proyectos, ya filtrado por
// comercial_filtro). Cualquier otro endpoint de datos queda bloqueado en el
// backend, no solo escondido en el menú — así una llamada directa a la URL
// tampoco expone datos de otros departamentos. Usar tras requiereLogin.
function bloquearComercial(req, res, next) {
  if (req.session.usuario.rol === 'Comercial') return res.status(403).json({ error: 'No autorizado para este apartado' });
  next();
}
// Facturas Proveedores (24 nov 2026, usuario): los responsables de Logística
// las ven pero no las cambian. Subir y completar (forma de pago y matrícula al
// subir desde el móvil) siguen permitidos, como hasta ahora.
function soloLecturaLogistica(req, res, next) {
  if (req.session.usuario.rol === 'Logistica') return res.status(403).json({ error: 'Logística solo puede consultar las facturas de proveedores' });
  next();
}

// Servicios Isabella (VMS Horeca, Isabella Mobiliario, Isabella al Carbón,
// Isabella Mobil Home): los responsables de Logística dan de alta los
// servicios prestados pero no ven coste real/margen; Dirección y
// Contabilidad ven todo, igual que en Facturas Proveedores.
const ROLES_ISABELLA_LECTURA = ['Logistica', 'Direccion', 'Contabilidad'];
const ROLES_ISABELLA_ADMIN = ['Direccion', 'Contabilidad'];
function permiteIsabella(req, res, next) {
  if (!ROLES_ISABELLA_LECTURA.includes(req.session.usuario.rol)) return res.status(403).json({ error: 'No autorizado para este apartado' });
  next();
}
// Quién puede corregir un servicio ya registrado (pedido 4 dic 2026): Dirección y
// Contabilidad, Leo (responsable de Logística) y quien lo registró, el suyo.
const USUARIOS_ISABELLA_EDITAN = ['leo'];
function puedeEditarIsabella(u, fila) {
  if (!u) return false;
  if (ROLES_ISABELLA_ADMIN.includes(u.rol) || USUARIOS_ISABELLA_EDITAN.includes(String(u.usuario || '').toLowerCase())) return true;
  const autor = String(fila.creado_por || '').trim().toLowerCase();
  return !!autor && [u.nombre, u.usuario].some(x => String(x || '').trim().toLowerCase() === autor);
}
function soloIsabellaAdmin(req, res, next) {
  if (!ROLES_ISABELLA_ADMIN.includes(req.session.usuario.rol)) return res.status(403).json({ error: 'No autorizado para este apartado' });
  next();
}

// Financiero · Personal (nóminas): datos de sueldos, más sensible que el
// resto de Financiero — se restringe a Dirección y Contabilidad, no al
// resto de roles que sí ven Facturas Proveedores/Cierre Mensual.
const ROLES_PERSONAL = ['Direccion', 'Contabilidad'];
function soloPersonal(req, res, next) {
  if (!ROLES_PERSONAL.includes(req.session.usuario.rol)) return res.status(403).json({ error: 'No autorizado para este apartado' });
  next();
}

// Módulo Vehículos (flota, vencimientos, mantenimientos, documentos) — ver lib/vehiculosRutas.js
// Avisos por email: mismo transporte que el informe diario (lib/informeComerciales.js).
const vehiculosModulo = require('./lib/vehiculosRutas')(app, {
  supabase, requiereLogin,
  enviarCorreo: (para, asunto, html) => require('./lib/informeComerciales')._test.enviarCorreo(para, asunto, html)
});

// ── Rutas sin Google: asignaciones, paradas manuales, choferes e historial
// se guardan directo en Supabase (ver lib/rutasGuardado.js) ──
const rutasGuardado = require('./lib/rutasGuardado').crearRutasGuardado(supabase);
// Paradas fijas L-X-V "Caminos Isabella al Carbon": se crean solas con 3
// semanas de antelación al arrancar y cada 6 horas.
function generarParadasFijasRutas() {
  rutasGuardado.asegurarParadasFijas()
    .then(creadas => { if (creadas.length) { console.log('[Rutas] Paradas fijas creadas:', creadas.join(', ')); emitirRutas('paradas', {}); } })
    .catch(err => console.error('[Rutas] Paradas fijas:', err.message));
}
setTimeout(generarParadasFijasRutas, 15000).unref();
setInterval(generarParadasFijasRutas, 6 * 3600 * 1000).unref();

// ── Usuarios del panel: Sistema → Usuarios (solo Sergio), en Supabase ──
const { ROLES_SOLO_MOVIL } = require('./lib/usuariosAdmin');
require('./lib/usuariosAdmin').registrar(app, { supabase, bcrypt });
// Chat por departamento (Office, Lavandería, Mantenimiento) — lib/chat.js
const chatModulo = require('./lib/chat').registrar(app, { supabase, requiereLogin });
// Bolsa de horas: horas, festivos, descansos y vacaciones de la plantilla — lib/bolsa.js
const bolsaModulo = require('./lib/bolsa').registrar(app, { supabase, requiereLogin, datosExtras: () => datosExtrasParaBolsa(), crearExtras: (u, datos, estado) => crearRegistrosExtras(u, datos, estado) });
// Calendario (nov 2026): Google Calendar + vacaciones/descansos de la Bolsa + turnos + citas de taller
const calendarioModulo = require('./lib/calendario').registrar(app, { supabase, requiereLogin, datosExtras: () => datosExtrasParaBolsa(), enviarPush: (u, c) => enviarPushUsuarios(u, c) });
// Perfil del trabajador (dic 2026): sus saldos, calendario y solicitudes; aprueba Sergio — lib/trabajador.js
async function enviarPushUsuarios(usuarios, contenido) {
  const { data, error } = await supabase.from('avisos_suscripciones').select('*').in('usuario', usuarios);
  if (error) throw new Error(error.message);
  await require('./lib/chatPush').enviar(data || [], contenido, supabase, 'avisos_suscripciones');
}
require('./lib/trabajador').registrar(app, { supabase, requiereLogin, bolsa: bolsaModulo, calendario: calendarioModulo, enviarPush: enviarPushUsuarios });
// Fichaje (dic 2026): registro de jornada; lo ven y corrigen Sergio y Leo — lib/fichaje.js
require('./lib/fichaje').registrar(app, { supabase, requiereLogin, bolsa: bolsaModulo, calendario: calendarioModulo, bcrypt, enviarPush: enviarPushUsuarios });
require('./lib/horarios').registrar(app, { supabase, requiereLogin, bolsa: bolsaModulo, calendario: calendarioModulo });
// Incidencias: crear, asignar y seguir hasta cerrarla — lib/incidencias.js
require('./lib/incidencias').registrar(app, { supabase, requiereLogin, bcrypt });
// Inventario del almacén y pedidos de material — lib/almacen.js
require('./lib/almacen').registrar(app, { supabase, requiereLogin, bcrypt, enviarPush: enviarPushUsuarios,
  // facturasArchivos y lecturaFacturas se declaran más abajo: solo se usan al llegar una petición
  leerDocumento: async fileId => {
    const archivo = await facturasArchivos.leer(fileId);
    if (!archivo) throw new Error('No encuentro el archivo del documento en ORUM Central');
    return lecturaFacturas.leerLineasAlbaran(archivo);
  },
  // Documento que se está subiendo y aún no está guardado (public/subir-documentos.js)
  leerArchivos: async archivos => lecturaFacturas.leerLineasAlbaran(await require('./lib/revisarDocumento').documentoDe(archivos)) });
// Panel de Tareas (dic 2026): tablero tipo Trello de todo el equipo — lib/tareas.js
require('./lib/tareas').registrar(app, { supabase, requiereLogin, bcrypt });
// Financiero → Informe semanal (No Confirmados / Resto en PDF guardado) — lib/informeSemanalProyectos.js
require('./lib/informeSemanalProyectos').registrarRutas(app, { supabase, requiereLogin });

// ── Auditoría de Rutas: quién hizo qué (tabla rutas_historial) ──
// Fire-and-forget: nunca bloquea ni rompe la respuesta al frontend si falla.
function logHistorialRutas(usuario, accion, detalle) {
  rutasGuardado.logHistorial(usuario, accion, detalle).catch(() => {});
}

// ================================================================
// RUTAS DE AUTENTICACIÓN
// ================================================================

app.post('/api/login', async (req, res) => {
  try {
    const { usuario, password } = req.body;
    if (!usuario || !password) return res.status(400).json({ error: 'Usuario y contraseña requeridos' });

    const resultado = await llamarOrumCentral('usuarios');
    if (resultado.error) return res.status(500).json({ error: 'Error leyendo usuarios: ' + resultado.error });

    const usuarioEncontrado = resultado.data.find(
      u => String(u.usuario).toLowerCase() === String(usuario).toLowerCase()
    );

    if (!usuarioEncontrado) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

    const passwordValida = bcrypt.compareSync(password, usuarioEncontrado.password_hash);
    if (!passwordValida) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    // El rol Trabajador sí entra por aquí: el panel lo lleva a /perfil
    if (ROLES_SOLO_MOVIL.includes(usuarioEncontrado.rol) && usuarioEncontrado.rol !== 'Trabajador') return res.status(403).json({ error: 'Este usuario solo entra desde la app móvil (/movil) con su PIN' });
    if (usuarioEncontrado.activo === false) return res.status(403).json({ error: 'Tu usuario está desactivado' });

    req.session.usuario = {
      usuario: usuarioEncontrado.usuario,
      nombre: usuarioEncontrado.nombre,
      rol: usuarioEncontrado.rol,
      comercial_filtro: usuarioEncontrado.comercial_filtro || null,
      solo_lectura: usuarioEncontrado.solo_lectura === true
    };

    res.json({ ok: true, usuario: req.session.usuario });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ error: 'Error interno al iniciar sesión' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/sesion', (req, res) => {
  if (!req.session.usuario) return res.status(401).json({ error: 'No autenticado' });
  res.json({ usuario: req.session.usuario });
});

// ================================================================
// ESTADO DE SINCRONIZACIÓN — panel de salud de Supabase
// ================================================================

const TABLAS_ESTADO = [
  { tabla: 'proyectos', etiqueta: 'Proyectos' },
  { tabla: 'facturas', etiqueta: 'Facturas' },
  { tabla: 'pagos', etiqueta: 'Pagos' },
  { tabla: 'presupuestos', etiqueta: 'Presupuestos' },
  { tabla: 'servicios', etiqueta: 'Servicios' },
  { tabla: 'equipment', etiqueta: 'Equipment' },
  { tabla: 'leads', etiqueta: 'Leads' },
  { tabla: 'usuarios', etiqueta: 'Usuarios' },
  { tabla: 'caja', etiqueta: 'Caja' },
  { tabla: 'rutas', etiqueta: 'Rutas' },
];

app.get('/api/sync-status', requiereLogin, async (req, res) => {
  try {
    // Últimas ~200 filas de sync_log (de sobra para cubrir al menos una
    // pasada completa de las 10 tablas) y nos quedamos con la más
    // reciente de cada una.
    const { data: logRows, error } = await supabase
      .from('sync_log')
      .select('tabla,exito,resumen,duracion_ms,terminado_en')
      .order('terminado_en', { ascending: false })
      .limit(200);
    if (error) throw error;

    const ultimaPorTabla = {};
    (logRows || []).forEach((r) => {
      if (!ultimaPorTabla[r.tabla]) ultimaPorTabla[r.tabla] = r;
    });

    const ahora = Date.now();
    const cron = TABLAS_ESTADO.map(({ tabla, etiqueta }) => {
      const r = ultimaPorTabla[tabla];
      return {
        tabla,
        etiqueta,
        exito: r ? r.exito : null,
        resumen: r ? r.resumen : null,
        terminado_en: r ? r.terminado_en : null,
        hace_minutos: r ? Math.round((ahora - new Date(r.terminado_en).getTime()) / 60000) : null,
      };
    });

    // Conteos rápidos de las tablas principales, para ver de un vistazo
    // que no se han quedado a cero por accidente.
    const tablasConteo = ['proyectos', 'facturas', 'pagos', 'presupuestos', 'equipment', 'rutas_paradas', 'caja_registros'];
    const conteos = {};
    await Promise.all(tablasConteo.map(async (t) => {
      const { count } = await supabase.from(t).select('*', { count: 'exact', head: true });
      conteos[t] = count;
    }));

    res.json({ ok: true, generado_en: new Date().toISOString(), cron, conteos });
  } catch (err) {
    console.error('Error en /api/sync-status:', err);
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// RUTAS DE DATOS (requieren login)
// ================================================================

app.get('/api/proyectos', requiereLogin, async (req, res) => {
  try {
    const resultado = await llamarOrumCentral('proyectos');
    const { rol, comercial_filtro } = req.session.usuario;
    if (rol === 'Comercial' && comercial_filtro) {
      resultado.data = resultado.data.filter(p => p.comercial === comercial_filtro);
    }
    res.json(resultado);
  } catch (err) {
    console.error('Error obteniendo proyectos:', err);
    res.status(500).json({ error: 'Error al obtener proyectos desde ORUM CENTRAL' });
  }
});

app.get('/api/presupuestos', requiereLogin, async (req, res) => {
  try {
    const [resultado, proyectosResp] = await Promise.all([
      llamarOrumCentral('presupuestos'),
      llamarOrumCentral('proyectos')
    ]);
    // La hoja PRESUPUESTOS no guarda la fecha del evento (solo vive en
    // PROYECTOS) - se cruza aquí por proyecto_id para no duplicar el dato.
    const eventoPorProyecto = {};
    (proyectosResp.data || []).forEach(pr => { eventoPorProyecto[String(pr.id)] = pr.evento_inicio; });
    const { rol, comercial_filtro } = req.session.usuario;
    if (rol === 'Comercial' && comercial_filtro) {
      resultado.data = resultado.data.filter(p => p.comercial === comercial_filtro);
    }
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    resultado.data = resultado.data.map(p => {
      const fechaCaducidad = parsearFechaDDMMYYYY(p.fecha_caducidad);
      let diasRestantes = null;
      let semaforo = 'gris';
      // "Todavía sin decidir" = mismos 3 estados que ya usa Financiero
      // (ESTADOS_PIPELINE_NOMBRE). Cualquier otro estado (Confirmed,
      // Canceled, y las fases logísticas post-confirmación: Returned,
      // Cargado, On location, Controlado, Preparado...) ya está resuelto
      // y no debe seguir marcado como "caducado sin confirmar".
      const enPipeline = ESTADOS_PIPELINE_NOMBRE.includes(normalizarTexto(p.estado));
      if (fechaCaducidad) {
        diasRestantes = Math.round((fechaCaducidad - hoy) / (1000 * 60 * 60 * 24));
        if (!enPipeline) semaforo = normalizarTexto(p.estado) === 'canceled' ? 'perdido' : 'ganado';
        else if (diasRestantes < 0) semaforo = 'negro';
        else if (diasRestantes <= 3) semaforo = 'rojo';
        else if (diasRestantes <= 7) semaforo = 'amarillo';
        else semaforo = 'verde';
      }
      return { ...p, dias_restantes: diasRestantes, semaforo, en_pipeline: enPipeline, evento_inicio: eventoPorProyecto[String(p.proyecto_id)] || '' };
    });
    res.json(resultado);
  } catch (err) {
    console.error('Error obteniendo presupuestos:', err);
    res.status(500).json({ error: 'Error al obtener presupuestos desde ORUM CENTRAL' });
  }
});

// Leads: sin filtro por comercial_filtro (la hoja de marketing no asigna
// comercial por fila) — visibles para cualquier usuario logueado, incluido
// rol Comercial, ya que forman parte de su propio apartado.
app.get('/api/leads', requiereLogin, async (req, res) => {
  try {
    const resultado = await llamarOrumCentral('leads');
    res.json(resultado);
  } catch (err) {
    console.error('Error obteniendo leads:', err);
    res.status(500).json({ error: 'Error al obtener leads desde ORUM CENTRAL' });
  }
});

// ── DETALLE DE UN PROYECTO: material + servicios adicionales ──
// Botón 📦 en Proyectos/Presupuestos (mismo dato que ya se ve en Rutas, con
// el desglose de transporte/personal-montaje/seguro/otros/venta añadido).
app.get('/api/proyecto/detalle-material', requiereLogin, async (req, res) => {
  try {
    const proyectoId = String(req.query.proyecto_id || '');
    if (!proyectoId) return res.status(400).json({ error: 'Falta proyecto_id' });
    const detalle = await obtenerDetalleProyecto(proyectoId);
    res.json({ ok: true, ...detalle });
  } catch (err) {
    console.error('Error en GET /api/proyecto/detalle-material:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/financiero', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const [proyectosResp, facturasResp, cajaResp] = await Promise.all([
      llamarOrumCentral('proyectos'),
      llamarOrumCentral('facturas'),
      llamarOrumCentral('caja')
    ]);

    const proyectos = proyectosResp.data || [];
    const facturas = facturasResp.data || [];
    const registros = cajaResp.registros || [];
    const ncConfirmaciones = cajaResp.nc_confirmaciones || [];
    const ncFormulario = cajaResp.nc_formulario || [];

    const proyectoPorId = {};
    proyectos.forEach(p => { proyectoPorId[String(p.id)] = p; });

    const facturaPorNumero = {};
    facturas.forEach(f => { facturaPorNumero[String(f.numero)] = f; });

    const registrosPorNumeroFactura = {};
    registros.forEach(r => {
      const num = String(r.numero);
      if (!registrosPorNumeroFactura[num]) registrosPorNumeroFactura[num] = [];
      registrosPorNumeroFactura[num].push(r);
    });

    const ncPorNumeroProyecto = {};
    ncFormulario.forEach(r => {
      const num = String(r['Nº Proyecto']);
      if (!ncPorNumeroProyecto[num]) ncPorNumeroProyecto[num] = [];
      ncPorNumeroProyecto[num].push(r);
    });

    // Incluye las variantes "fianza-..." (1 sep 2026, caja-orum): fianza
    // aplicada al pago en vez de devuelta - cuenta como dinero real en Caja
    // igual que su equivalente normal, mismo tipo/ubicación de origen.
    const FORMAS_PAGO_REALES = ['transferencia', 'efectivo-marbella', 'efectivo-monda', 'tpv-marbella', 'tpv-monda', 'fianza-efectivo-marbella', 'fianza-efectivo-monda', 'fianza-transferencia'];
    const cruceFacturas = facturas.map(f => {
      const proyecto = proyectoPorId[String(f.proyecto_id)] || null;
      const pagosCaja = registrosPorNumeroFactura[String(f.numero)] || [];
      const primerPago = pagosCaja[0] || null;
      const esRectificativaACero = primerPago && primerPago.metodo_pago === 'factura0';
      const importeFactura = Math.round((parseFloat(f.importe_con_iva) || 0) * 100) / 100;
      const importeCobradoReal = Math.round(pagosCaja.reduce((sum, p) => sum + (parseFloat(p.importe) || 0), 0) * 100) / 100;
      const difFacturaCobro = Math.round((importeFactura - importeCobradoReal) * 100) / 100;
      // FIX (3 sep 2026): una factura puede tener varios pagos de Rentman
      // (split), cada uno con su propio método - antes solo se miraba el
      // primer pago (primerPago.metodo_pago) tanto para mostrar "Forma de
      // pago" como para el desglose por método, perdiendo en silencio
      // cualquier pago posterior con un método distinto (o incluso igual,
      // pero contado solo una vez en el desglose). Ahora se listan todos los
      // métodos DISTINTOS realmente usados en esa factura - si son todos
      // iguales sigue apareciendo uno solo, si son distintos aparecen todos.
      const metodosDistintos = [...new Set(pagosCaja.map(p => p.metodo_pago).filter(Boolean))];
      const metodosRealesDistintos = metodosDistintos.filter(m => FORMAS_PAGO_REALES.includes(m));

      let diasRetraso = null;
      if (f.esta_pagada !== 'SI' && f.fecha_vencimiento) {
        const partes = f.fecha_vencimiento.split('/');
        if (partes.length === 3) {
          const vencimiento = new Date(partes[2], partes[1] - 1, partes[0]);
          const hoyLocal = new Date();
          hoyLocal.setHours(0, 0, 0, 0);
          diasRetraso = Math.floor((hoyLocal - vencimiento) / (1000 * 60 * 60 * 24));
        }
      }

      return {
        factura_id: f.factura_id, numero_factura: f.numero, proyecto_id: f.proyecto_id,
        proyecto_numero: proyecto ? proyecto.numero : null, cliente: f.cliente,
        comercial: proyecto ? proyecto.comercial : null, estado_proyecto: proyecto ? proyecto.estado : null,
        fecha_entrega: proyecto ? proyecto.entrega_fecha : null, fecha_emision: f.fecha_emision,
        fecha_vencimiento: f.fecha_vencimiento, dias_retraso: diasRetraso,
        importe_sin_iva: f.importe_sin_iva != null && f.importe_sin_iva !== '' ? parseFloat(f.importe_sin_iva) || 0 : Math.round((parseFloat(f.importe_con_iva) || 0) / 1.21 * 100) / 100,
        importe_con_iva: importeFactura, importe_cobrado_real: importeCobradoReal,
        diferencia_factura_cobro: difFacturaCobro, cuadra_con_cobro: Math.abs(difFacturaCobro) < 0.05,
        esta_pagada: f.esta_pagada, pendiente_cobro: f.pendiente_cobro, pagos_caja: pagosCaja,
        // Compat: forma_pago sigue siendo un único valor (el primer método) -
        // lo que cambia es formas_pago (array con TODOS los métodos distintos
        // de esta factura), que es lo que ahora usa el frontend para pintar.
        forma_pago: primerPago ? primerPago.metodo_pago : null, es_rectificativa_a_cero: esRectificativaACero,
        formas_pago: metodosDistintos,
        forma_pago_real: primerPago && FORMAS_PAGO_REALES.includes(primerPago.metodo_pago) ? primerPago.metodo_pago : null,
        formas_pago_reales: metodosRealesDistintos,
        sin_registro_caja: pagosCaja.length === 0 && f.esta_pagada === 'SI'
      };
    });

    const proyectosPNC = proyectos.filter(p => p.es_abrebotellas === 'SI' || p.es_abrebotellas === true);
    const crucePNC = proyectosPNC.map(p => {
      const cobros = ncPorNumeroProyecto[String(p.numero)] || [];
      const totalCobrado = cobros.reduce((sum, c) => sum + (parseFloat(c['Importe']) || 0), 0);
      const valorEsperado = parseFloat(p.valor) || 0;
      const diferencia = Math.round((valorEsperado - totalCobrado) * 100) / 100;
      return {
        id: p.id, numero: p.numero, cliente: p.cliente, comercial: p.comercial, estado: p.estado,
        fecha_entrega: p.entrega_fecha, valor_esperado: valorEsperado,
        total_cobrado_formulario: Math.round(totalCobrado * 100) / 100,
        diferencia, cuadra: Math.abs(diferencia) < 0.05, cobros_formulario: cobros
      };
    });

    const IVA = 1.21;
    const facturasPorProyectoId = {};
    cruceFacturas.forEach(cf => {
      const pid = String(cf.proyecto_id);
      if (!facturasPorProyectoId[pid]) facturasPorProyectoId[pid] = [];
      facturasPorProyectoId[pid].push(cf);
    });

    const cruceProyectos = proyectos.map(p => {
      const esPNC = p.es_abrebotellas === 'SI' || p.es_abrebotellas === true;
      const valorSinIva = Math.round((parseFloat(p.valor) || 0) * 100) / 100;
      if (esPNC) {
        const cobros = ncPorNumeroProyecto[String(p.numero)] || [];
        const totalCobrado = Math.round(cobros.reduce((sum, c) => sum + (parseFloat(c['Importe']) || 0), 0) * 100) / 100;
        const formasPagoPNC = [...new Set(cobros.map(c => c['Método']).filter(Boolean))];
        return {
          id: p.id, numero: p.numero, cliente: p.cliente, comercial: p.comercial,
          estado: p.estado, fecha_entrega: p.entrega_fecha, es_pnc: true,
          valor_proyecto_sin_iva: valorSinIva, valor_proyecto: valorSinIva,
          total_facturado: 0, total_cobrado: totalCobrado, pendiente_facturar: 0,
          pendiente_cobrar: Math.round((valorSinIva - totalCobrado) * 100) / 100, formas_pago: formasPagoPNC
        };
      } else {
        const valorConIva = Math.round(valorSinIva * IVA * 100) / 100;
        const facturasDelProyecto = facturasPorProyectoId[String(p.id)] || [];
        const totalFacturado = Math.round(facturasDelProyecto.reduce((sum, f) => sum + (parseFloat(f.importe_con_iva) || 0), 0) * 100) / 100;
        const totalCobrado = Math.round(facturasDelProyecto.reduce((sum, f) => sum + (parseFloat(f.importe_cobrado_real) || 0), 0) * 100) / 100;
        const formasPagoNormales = [...new Set(facturasDelProyecto.map(f => f.sin_registro_caja ? 'Sin registro' : (f.es_rectificativa_a_cero ? 'Rectificativa' : f.forma_pago)).filter(Boolean))];
        return {
          id: p.id, numero: p.numero, cliente: p.cliente, comercial: p.comercial,
          estado: p.estado, fecha_entrega: p.entrega_fecha, es_pnc: false,
          valor_proyecto_sin_iva: valorSinIva, valor_proyecto: valorConIva,
          total_facturado: totalFacturado, total_cobrado: totalCobrado,
          pendiente_facturar: Math.round((valorConIva - totalFacturado) * 100) / 100,
          pendiente_cobrar: Math.round((totalFacturado - totalCobrado) * 100) / 100,
          formas_pago: formasPagoNormales
        };
      }
    });

    const hoy = new Date();
    let totalFacturado = 0, totalCobrado = 0, totalPendiente = 0, totalVencidas = 0;
    const desglosePorFormaPago = {};
    facturas.forEach(f => {
      const importe = parseFloat(f.importe_con_iva) || 0;
      totalFacturado += importe;
      if (f.esta_pagada === 'SI') {
        totalCobrado += importe;
      } else {
        totalPendiente += parseFloat(f.pendiente_cobro) || 0;
        const vencimiento = f.fecha_vencimiento ? new Date(f.fecha_vencimiento.split('/').reverse().join('-')) : null;
        if (vencimiento && vencimiento < hoy) totalVencidas += parseFloat(f.pendiente_cobro) || 0;
      }
    });
    // FIX (3 sep 2026): antes solo sumaba el importe del PRIMER pago de cada
    // factura al método de ESE primer pago - una factura partida en 2+ pagos
    // (normal desde la migración de Caja del 1 sep) perdía en silencio el
    // resto. Ahora se recorren TODOS los pagos de TODAS las facturas y cada
    // uno suma a su propio método, sea el mismo que sus hermanos o distinto.
    cruceFacturas.forEach(cf => {
      (cf.pagos_caja || []).forEach(pago => {
        const metodo = pago.metodo_pago;
        if (!metodo || !FORMAS_PAGO_REALES.includes(metodo)) return;
        const importe = Math.abs(parseFloat(pago.importe) || 0);
        desglosePorFormaPago[metodo] = (desglosePorFormaPago[metodo] || 0) + importe;
      });
    });

    // Cifras sin IVA (6 oct 2026): base imponible de las facturas de Rentman
    // (abonos restan) + PNC, que no lleva factura ni IVA - su "valor" es lo
    // realmente cobrado en el formulario; el valor esperado (proyectos PNC no
    // cancelados) va aparte como referencia.
    const facturadoSinIva = facturas.reduce((s, f) => s + (f.importe_sin_iva != null && f.importe_sin_iva !== ''
      ? (parseFloat(f.importe_sin_iva) || 0) : (parseFloat(f.importe_con_iva) || 0) / IVA), 0);
    const pncCobrado = crucePNC.reduce((s, p) => s + p.total_cobrado_formulario, 0);
    const pncValorEsperado = crucePNC.filter(p => normalizarTexto(p.estado) !== 'canceled').reduce((s, p) => s + p.valor_esperado, 0);

    const kpis = {
      facturado_sin_iva: Math.round(facturadoSinIva * 100) / 100,
      pnc_sin_iva: Math.round(pncCobrado * 100) / 100,
      pnc_valor_esperado: Math.round(pncValorEsperado * 100) / 100,
      total_sin_iva: Math.round((facturadoSinIva + pncCobrado) * 100) / 100,
      total_facturado: Math.round(totalFacturado * 100) / 100,
      total_cobrado: Math.round(totalCobrado * 100) / 100,
      total_pendiente: Math.round(totalPendiente * 100) / 100,
      total_vencidas: Math.round(totalVencidas * 100) / 100,
      desglose_forma_pago: Object.keys(desglosePorFormaPago).map(k => ({ forma_pago: k, total: Math.round(desglosePorFormaPago[k] * 100) / 100 }))
    };

    const facturadoPorComercial = {};
    cruceFacturas.forEach(cf => {
      if (!cf.comercial) return;
      facturadoPorComercial[cf.comercial] = (facturadoPorComercial[cf.comercial] || 0) + (parseFloat(cf.importe_con_iva) || 0);
    });
    const desgloseComercial = Object.keys(facturadoPorComercial)
      .map(c => ({ comercial: c, total: Math.round(facturadoPorComercial[c] * 100) / 100 }))
      .sort((a, b) => b.total - a.total);

    // NUEVO (3 sep 2026): pestaña Financiero → Clientes - salud financiera
    // basada en lo que dice RENTMAN (esta_pagada/pendiente_cobro), NO en lo
    // registrado en Caja como topClientesPendientes de arriba - esa otra
    // tabla se ha visto varias veces hoy con cifras desactualizadas cuando
    // Rentman ya daba una factura por pagada pero nadie había registrado
    // todavía el cobro en Caja. Aquí se usa la misma fuente fiable que ya
    // usa Vencidas y morosidad.
    const LIMITE_CREDITO_CLIENTE = 5000;
    const clientesMap = {};
    cruceFacturas.forEach(cf => {
      const clave = cf.cliente || 'Sin cliente';
      if (!clientesMap[clave]) {
        clientesMap[clave] = {
          cliente: clave, comercial: cf.comercial,
          total_facturado: 0, total_pendiente: 0, total_rectificativas: 0,
          n_facturas: 0, n_pendientes: 0, n_vencidas: 0,
          dias_retraso_max: 0, fecha_vencimiento_mas_antigua: null, proyectos: []
        };
      }
      const c = clientesMap[clave];
      c.n_facturas++;
      c.total_facturado += parseFloat(cf.importe_con_iva) || 0;
      const pendiente = parseFloat(cf.pendiente_cobro) || 0;
      if (pendiente < -0.01) {
        // Rectificativa/nota de abono - no es deuda del cliente, aparte.
        c.total_rectificativas += pendiente;
        return;
      }
      if (pendiente <= 0.05) return;
      c.total_pendiente += pendiente;
      c.n_pendientes++;
      if (cf.proyecto_numero != null && !c.proyectos.includes(cf.proyecto_numero)) c.proyectos.push(cf.proyecto_numero);
      if (cf.dias_retraso !== null && cf.dias_retraso > 0) {
        c.n_vencidas++;
        if (cf.dias_retraso > c.dias_retraso_max) c.dias_retraso_max = cf.dias_retraso;
        if (cf.fecha_vencimiento) {
          const actual = new Date(cf.fecha_vencimiento.split('/').reverse().join('-'));
          const previa = c.fecha_vencimiento_mas_antigua ? new Date(c.fecha_vencimiento_mas_antigua.split('/').reverse().join('-')) : null;
          if (!previa || actual < previa) c.fecha_vencimiento_mas_antigua = cf.fecha_vencimiento;
        }
      }
    });
    const clientesLista = Object.values(clientesMap).map(c => ({
      ...c,
      total_facturado: Math.round(c.total_facturado * 100) / 100,
      total_pendiente: Math.round(c.total_pendiente * 100) / 100,
      total_rectificativas: Math.round(c.total_rectificativas * 100) / 100,
      salud: c.n_vencidas > 0 ? 'moroso' : (c.total_pendiente > 0.05 ? 'pendiente' : 'al_dia'),
      supera_limite_credito: c.total_pendiente > LIMITE_CREDITO_CLIENTE,
      limite_credito: LIMITE_CREDITO_CLIENTE
    }));

    // FIX (10 sep 2026): "Top clientes con pendiente de cobro" vivía antes de
    // cruceProyectos (valor de proyecto, incluía PNC/abrebotellas calculados
    // sobre "valor esperado" en vez de facturas reales - clientes como
    // abrebotellas aparecían con pendiente que no era deuda de factura de
    // verdad). Ahora se construye desde clientesLista: solo facturas reales,
    // mismo pendiente_cobro de Rentman que ya usa Vencidas y morosidad -
    // misma fuente fiable, sin mezclar valor de proyecto.
    const topClientesPendientes = clientesLista
      .filter(c => c.total_pendiente > 0.05)
      .map(c => ({ cliente: c.cliente, comercial: c.comercial, proyectos: c.proyectos, pendiente: c.total_pendiente }))
      .sort((a, b) => b.pendiente - a.pendiente)
      .slice(0, 20);

    const pncCuadran = crucePNC.filter(p => p.cuadra).length;
    const proyectosPendientesFacturar = cruceProyectos.filter(p => !p.es_pnc && Math.abs(p.pendiente_facturar) >= 0.05).length;
    const facturasVencidas = cruceFacturas.filter(f => f.dias_retraso !== null && f.dias_retraso > 0).sort((a, b) => b.dias_retraso - a.dias_retraso);
    const auditoria = {
      facturas_sin_registro: cruceFacturas.filter(f => f.sin_registro_caja),
      pnc_no_cuadran: crucePNC.filter(p => !p.cuadra),
      proyectos_pendientes_facturar: cruceProyectos.filter(p => !p.es_pnc && Math.abs(p.pendiente_facturar) >= 0.05)
    };

    res.json({
      kpis, desglose_comercial: desgloseComercial, top_clientes_pendientes: topClientesPendientes,
      total_proyectos: proyectos.length, total_facturas: facturas.length,
      total_proyectos_pnc: proyectosPNC.length, pnc_cuadran: pncCuadran,
      total_registros_caja: registros.length, total_nc_formulario: ncFormulario.length,
      total_nc_confirmaciones: ncConfirmaciones.length,
      facturas_sin_registro_caja: cruceFacturas.filter(f => f.sin_registro_caja).length,
      pnc_que_no_cuadran: crucePNC.filter(p => !p.cuadra).length,
      proyectos_pendientes_facturar: proyectosPendientesFacturar,
      facturas_vencidas: facturasVencidas, auditoria,
      cruce_proyectos: cruceProyectos, cruce_facturas: cruceFacturas,
      cruce_pnc: crucePNC, nc_confirmaciones: ncConfirmaciones
    });
  } catch (err) {
    console.error('Error en /api/financiero:', err);
    res.status(500).json({ error: 'Error al cruzar datos financieros: ' + err.message });
  }
});

// ================================================================
// FIANZAS (v2, 9 sep 2026) — lee de Supabase (proyectos.importe_fianza y
// compañía), no de Rentman en directo. Esos campos los vuelca OrumCentral.gs
// en cada webhook de proyecto (procesarProyectoCompleto → sincronizarProyecto
// ASupabase_) y el backfillFianzas() de un solo uso para el histórico - ver
// [[orum-caja-sistema]]. "Recargar desde Rentman" sigue disponible como
// botón manual para el caso raro de necesitar el dato al segundo, antes de
// que llegue el webhook (normalmente 30s-1min).
// ================================================================
const PIPELINE_COMERCIAL_FIANZAS = ['pending', 'concept', 'inquiry']; // mismo criterio que el resto de Financiero
function filasFianzasDesdeProyectos(proyectosData) {
  return (proyectosData || [])
    .filter(p => (parseFloat(p.importe_fianza) || 0) > 0)
    .filter(p => {
      const est = String(p.estado || '').toLowerCase();
      if (PIPELINE_COMERCIAL_FIANZAS.includes(est)) return false;
      if (p.cancelado === true) return false;
      if (p.es_abrebotellas === true) return false;
      return true;
    })
    .map(p => {
      const c4 = p.forma_pago_fianza_id != null ? String(p.forma_pago_fianza_id) : '0';
      const c5 = p.estado_fianza_id != null ? String(p.estado_fianza_id) : '0';
      const importeFianza = Math.round((parseFloat(p.importe_fianza) || 0) * 100) / 100;
      const importeDevuelto = Math.round((parseFloat(p.importe_devuelto_fianza) || 0) * 100) / 100;
      return {
        proyecto_id: p.id,
        numero_proyecto: p.numero,
        cliente: p.cliente,
        comercial: p.comercial,
        estado_proyecto: p.estado,
        fecha_evento: p.entrega_fecha_raw || null,
        estado_fianza: FIANZA_ESTADOS[c5] || c5,
        estado_fianza_id: c5,
        importe_fianza: importeFianza,
        importe_devuelto: importeDevuelto,
        pendiente_devolver: c5 === '1' ? Math.round((importeFianza - importeDevuelto) * 100) / 100 : 0,
        forma_pago: FIANZA_METODOS[c4] || c4,
        forma_pago_id: c4,
        num_operacion_tpv_cobro: p.num_operacion_tpv_cobro || null,
        num_operacion_tpv_devolucion: p.num_operacion_tpv_devolucion || null
      };
    });
}
function kpisFianzas(fianzas) {
  const kpis = {
    total_pendientes_cobro: fianzas.filter(f => f.estado_fianza_id === '0').reduce((s, f) => s + f.importe_fianza, 0),
    n_pendientes_cobro: fianzas.filter(f => f.estado_fianza_id === '0').length,
    total_pagadas_sin_devolver: fianzas.filter(f => f.estado_fianza_id === '1').reduce((s, f) => s + f.pendiente_devolver, 0),
    n_pagadas_sin_devolver: fianzas.filter(f => f.estado_fianza_id === '1').length,
    total_devuelto: fianzas.filter(f => f.estado_fianza_id === '2').reduce((s, f) => s + f.importe_devuelto, 0),
    n_devueltas: fianzas.filter(f => f.estado_fianza_id === '2').length
  };
  Object.keys(kpis).forEach(k => { if (typeof kpis[k] === 'number') kpis[k] = Math.round(kpis[k] * 100) / 100; });
  return kpis;
}
app.get('/api/fianzas', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase no configurado' });
    const { data, error } = await supabase
      .from('proyectos')
      .select('id,numero,cliente,comercial,estado,cancelado,es_abrebotellas,entrega_fecha_raw,importe_fianza,forma_pago_fianza_id,estado_fianza_id,importe_devuelto_fianza,num_operacion_tpv_cobro,num_operacion_tpv_devolucion,updated_raw')
      .gt('importe_fianza', 0);
    if (error) throw error;
    const fianzas = filasFianzasDesdeProyectos(data);
    const ultimaAct = (data || []).reduce((max, p) => (p.updated_raw && p.updated_raw > max ? p.updated_raw : max), '');
    res.json({ ok: true, data: fianzas, kpis: kpisFianzas(fianzas), ultima_actualizacion: ultimaAct || null });
  } catch (err) {
    console.error('Error en /api/fianzas:', err);
    res.status(500).json({ error: 'Error al leer fianzas: ' + err.message });
  }
});
// Fuerza una relectura en vivo de Rentman (todos los proyectos, paginado) y
// vuelca solo los campos de fianza a Supabase - mismo cálculo que
// backfillFianzas() en OrumCentral.gs, aquí para poder pulsar un botón desde
// el panel sin esperar al webhook. No usa RENTMAN_TOKEN salvo aquí.
app.post('/api/fianzas/recargar', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase no configurado' });
    let all = [];
    let offset = 0;
    const limit = 300;
    while (true) {
      const r = await fetch(`${RENTMAN_URL}/projects?limit=${limit}&offset=${offset}`, {
        headers: { Authorization: `Bearer ${RENTMAN_TOKEN}` }
      });
      if (!r.ok) throw new Error(`Rentman /projects devolvió ${r.status}`);
      const data = await r.json();
      const items = data.data || [];
      all = all.concat(items);
      if (items.length < limit) break;
      offset += limit;
    }
    const conFianza = all.filter(p => (parseFloat((p.custom || {}).custom_3) || 0) > 0);

    // Solo tocamos proyectos que YA existen en Supabase - descubierto en vivo
    // (9 sep 2026): un upsert parcial exige igualmente todas las columnas
    // NOT NULL aunque la fila ya exista (PostgREST no fusiona de verdad en
    // esta instancia), así que hace falta un UPDATE real por fila, no un
    // upsert por lotes. Un proyecto nunca sincronizado recibirá su fianza en
    // su próxima sincronización normal por webhook.
    let idsConocidos = new Set();
    {
      let off = 0;
      while (true) {
        const { data, error } = await supabase.from('proyectos').select('id').range(off, off + 999);
        if (error) throw error;
        (data || []).forEach(r => idsConocidos.add(r.id));
        if (!data || data.length < 1000) break;
        off += 1000;
      }
    }
    const filas = conFianza
      .filter(p => idsConocidos.has(p.id))
      .map(p => {
        const c = p.custom || {};
        return {
          id: p.id,
          importe_fianza: parseFloat(c.custom_3) || 0,
          forma_pago_fianza_id: c.custom_4 != null ? String(c.custom_4) : null,
          estado_fianza_id: c.custom_5 != null ? String(c.custom_5) : null,
          importe_devuelto_fianza: parseFloat(c.custom_6) || 0,
          num_operacion_tpv_cobro: c.custom_10 || null,
          num_operacion_tpv_devolucion: c.custom_15 || null,
          updated_raw: new Date().toISOString()
        };
      });
    const CONCURRENCIA = 20;
    let errores = 0;
    for (let i = 0; i < filas.length; i += CONCURRENCIA) {
      const tanda = filas.slice(i, i + CONCURRENCIA);
      const resultados = await Promise.all(tanda.map(({ id, ...campos }) =>
        supabase.from('proyectos').update(campos).eq('id', id)
      ));
      resultados.forEach(({ error }) => { if (error) { errores++; console.error('Error actualizando fianza:', error.message); } });
    }
    res.json({ ok: true, revisados: all.length, con_fianza: filas.length, errores, omitidos_sin_sync: conFianza.length - filas.length });
  } catch (err) {
    console.error('Error en /api/fianzas/recargar:', err);
    res.status(500).json({ error: 'Error al recargar desde Rentman: ' + err.message });
  }
});

// ================================================================
// PREPARACIÓN — Lavandería / Office / Almacén
// ================================================================

const ESTADOS_EXCLUIR_NOMBRE = ['pending', 'concept', 'inquiry', 'cancelado', 'canceled'].map(normalizarTexto);
const ESTADOS_LISTO_NOMBRE = ['returned', 'cargado', 'marbella', 'on location', 'controlado', 'preparado', 'ejecucion realizada', 'redondeado'].map(normalizarTexto);

function normalizarTexto(str) {
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

const FAMILIAS_LAVANDERIA = ['manteleria'].map(normalizarTexto);
const FAMILIAS_OFFICE = ['cuberteria', 'cristaleria', 'buffet', 'vajilla', 'catering'].map(normalizarTexto);

// Contenedores que cuenta Office al preparar un proyecto (sql/preparacion_zona.sql)
const CONTENEDORES_OFFICE = [
  { id: 'racks', nombre: 'Racks' },
  { id: 'cajas_pequenas', nombre: 'Cajas grises pequeñas' },
  { id: 'cajas_grandes', nombre: 'Cajas grises grandes' },
  { id: 'platibox', nombre: 'Platibox' },
  { id: 'pallet', nombre: 'Pallet' },
  { id: 'carro_platos', nombre: 'Carro porta platos' }
];
// PostgREST: tabla que todavía no existe (falta ejecutar su SQL)
const tablaNoExiste = error => error && (error.code === '42P01' || error.code === 'PGRST205');

// Quién ha preparado y contenedores de cada zona, por proyecto: { pid: { office: {...}, lavanderia: {...} } }
async function leerPreparacionZona() {
  const { data, error } = await supabase.from('preparacion_zona').select('area,proyecto_id,preparadores,contenedores,contenedores_lineas,preparando,usuario,actualizado_en');
  if (tablaNoExiste(error)) return {};
  if (error) throw error;
  const porProyecto = {};
  (data || []).forEach(z => {
    (porProyecto[String(z.proyecto_id)] = porProyecto[String(z.proyecto_id)] || {})[z.area] =
      { preparadores: z.preparadores || [], contenedores: z.contenedores || {}, contenedores_lineas: z.contenedores_lineas || [], preparando: z.preparando || '', usuario: z.usuario, actualizado_en: z.actualizado_en };
  });
  return porProyecto;
}

// Personas que preparan en cada zona, para «¿Quién prepara?» (sql/preparacion_zona.sql,
// tabla preparacion_personas). Lista propia y editable: la plantilla de nóminas
// traía gente que no prepara. Nombre y apellido, siempre con tilde.
async function personalPreparacion() {
  const { data, error } = await supabase.from('preparacion_personas').select('area,nombre');
  if (tablaNoExiste(error)) return { lavanderia: [], office: [] };
  if (error) throw error;
  const personal = { lavanderia: [], office: [] };
  (data || []).forEach(p => { if (personal[p.area]) personal[p.area].push(p.nombre); });
  Object.values(personal).forEach(l => l.sort((a, b) => a.localeCompare(b, 'es')));
  return personal;
}

// Zona de un artículo según su familia (las líneas sin familia de estas zonas no cuentan)
function zonaDeFamilia(familia) {
  return familiaPerteneceA(familia, FAMILIAS_LAVANDERIA) ? 'lavanderia' : familiaPerteneceA(familia, FAMILIAS_OFFICE) ? 'office' : null;
}

// Zonas con todo preparado en cada proyecto: { pid: { office: true/false, lavanderia: true/false } }.
// Mismo criterio que Preparación: cada artículo marcado con la cantidad que tiene ahora en Rentman.
async function zonasPreparadas(equipment) {
  const { data, error } = await supabase.from('preparacion_checks').select('area,proyecto_id,articulo,cantidad');
  if (error) throw error;
  const marcado = {};
  (data || []).forEach(c => { marcado[c.area + '|' + c.proyecto_id + '|' + c.articulo] = Number(c.cantidad); });
  const cantidad = {};
  (equipment || []).forEach(e => {
    const zona = e.familia ? zonaDeFamilia(e.familia) : null;
    if (!zona) return;
    const k = zona + '|' + e.proyecto_id + '|' + (e.articulo || '');
    cantidad[k] = (cantidad[k] || 0) + (parseFloat(e.cantidad) || 0);
  });
  const resultado = {};
  Object.keys(cantidad).forEach(k => {
    const [zona, pid] = k.split('|');
    const ok = marcado[k] !== undefined && Math.round(marcado[k] * 100) === Math.round(cantidad[k] * 100);
    const z = resultado[pid] = resultado[pid] || {};
    z[zona] = (z[zona] === undefined || z[zona]) && ok;
  });
  return resultado;
}

function familiaPerteneceA(familia, listaNormalizada) {
  const f = normalizarTexto(familia);
  return listaNormalizada.some(x => f.indexOf(x) !== -1 || x.indexOf(f) !== -1);
}

function parsearFechaDDMMYYYY(str) {
  if (!str) return null;
  // Algunos campos _raw de Supabase (confirmado en la tabla "servicios": 1313/1313
  // filas) llegan como "15/05/2026 00:00" en vez de solo "15/05/2026" — la hora
  // pegada rompía el split por '/' (el trozo del año quedaba "2026 00:00", que
  // Number() no puede convertir) y toda fecha con hora se descartaba en
  // silencio. Nos quedamos solo con la parte de fecha, antes del espacio.
  const soloFecha = String(str).trim().split(' ')[0];
  const partes = soloFecha.split('/');
  if (partes.length !== 3) return null;
  const anio = Number(partes[2]), mes = Number(partes[1]), dia = Number(partes[0]);
  if (!Number.isFinite(anio) || !Number.isFinite(mes) || !Number.isFinite(dia)) return null;
  const d = new Date(anio, mes - 1, dia);
  // new Date(NaN, NaN, NaN) no devuelve null, devuelve un objeto Date "Invalid
  // Date" — sigue siendo truthy en JS, así que sin este chequeo se cuela por
  // cualquier "if (!fecha) return" de quien llame a esta función y explota
  // más tarde (p.ej. RangeError: Invalid time value al hacer toISOString()).
  if (isNaN(d.getTime())) return null;
  return d;
}

function inicioDelDia(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function lunesDeLaSemana(d) {
  const x = inicioDelDia(d);
  const dia = x.getDay() || 7;
  x.setDate(x.getDate() - dia + 1);
  return x;
}

function clasificarPeriodo(fechaEntrega, modo) {
  if (!fechaEntrega) return null;
  const hoy = inicioDelDia(new Date());
  const fecha = inicioDelDia(fechaEntrega);
  const diffDias = Math.round((fecha - hoy) / 86400000);
  if (modo === 'semanas') {
    if (diffDias === 0) return 'HOY';
    if (diffDias === 1) return 'MAÑANA';
    const lunesEstaSemana = lunesDeLaSemana(hoy);
    const lunesProxima = new Date(lunesEstaSemana); lunesProxima.setDate(lunesProxima.getDate() + 7);
    const lunesSiguiente = new Date(lunesProxima); lunesSiguiente.setDate(lunesSiguiente.getDate() + 7);
    if (fecha >= lunesEstaSemana && fecha < lunesProxima) return 'ESTA SEMANA';
    if (fecha >= lunesProxima && fecha < lunesSiguiente) return 'PRÓXIMA SEMANA';
    return null;
  } else {
    if (diffDias === 0) return 'HOY';
    if (diffDias === 1) return 'MAÑANA';
    if (diffDias === 2) return 'PASADO MAÑANA';
    if (diffDias >= 3 && diffDias <= 7) return 'PRÓXIMOS 5 DÍAS';
    return null;
  }
}

const ORDEN_PERIODOS_SEMANAS = ['HOY', 'MAÑANA', 'ESTA SEMANA', 'PRÓXIMA SEMANA'];
const ORDEN_PERIODOS_DIAS = ['HOY', 'MAÑANA', 'PASADO MAÑANA', 'PRÓXIMOS 5 DÍAS'];

// Función reutilizable para construir la respuesta de preparación
async function construirRespuestaPreparacion(vista) {
  const modo = vista === 'almacen' ? 'dias' : 'semanas';
  const ordenPeriodos = modo === 'dias' ? ORDEN_PERIODOS_DIAS : ORDEN_PERIODOS_SEMANAS;

  const [proyectosResp, equipmentResp] = await Promise.all([
    llamarOrumCentral('proyectos'),
    llamarOrumCentral('equipment')
  ]);

  const proyectos = (proyectosResp.data || []).filter(p => p.cancelado !== 'SI');
  const proyectosConfirmados = proyectos.filter(p => !ESTADOS_EXCLUIR_NOMBRE.includes(normalizarTexto(p.estado)));
  const proyectoPorId = {};
  proyectosConfirmados.forEach(p => { proyectoPorId[String(p.id)] = p; });

  const equipment = equipmentResp.data || [];
  let equipmentFiltrado = equipment;
  if (vista === 'lavanderia') equipmentFiltrado = equipment.filter(e => familiaPerteneceA(e.familia, FAMILIAS_LAVANDERIA));
  else if (vista === 'office') equipmentFiltrado = equipment.filter(e => familiaPerteneceA(e.familia, FAMILIAS_OFFICE));
  equipmentFiltrado = equipmentFiltrado.filter(e => proyectoPorId[String(e.proyecto_id)]);

  // Checks por artículo de Lavandería/Office (sql/preparacion_checks.sql). Un
  // check vale mientras la cantidad en Rentman sea la que había al marcarlo.
  // En Almacén se ven los de las dos zonas (cada línea según su familia).
  const area = (vista === 'lavanderia' || vista === 'office') ? vista : null;
  const areaDe = familia => area || (familiaPerteneceA(familia, FAMILIAS_LAVANDERIA) ? 'lavanderia' : familiaPerteneceA(familia, FAMILIAS_OFFICE) ? 'office' : null);
  const claveArt = (zona, pid, art) => zona + '|' + String(pid) + '|' + (art || '');
  const cantidadesArt = {};
  equipmentFiltrado.forEach(e => {
    const zona = areaDe(e.familia);
    if (!zona) return;
    const k = claveArt(zona, e.proyecto_id, e.articulo);
    cantidadesArt[k] = (cantidadesArt[k] || 0) + (parseFloat(e.cantidad) || 0);
  });
  const checks = {};
  {
    let q = supabase.from('preparacion_checks').select('area,proyecto_id,articulo,cantidad,usuario,preparado_por,marcado_en');
    if (area) q = q.eq('area', area);
    const { data, error } = await q;
    if (error) throw error;
    (data || []).forEach(c => { checks[claveArt(c.area, c.proyecto_id, c.articulo)] = c; });
  }
  const estadoCheck = (pid, art, familia) => {
    const zona = areaDe(familia);
    if (!zona) return null;
    const k = claveArt(zona, pid, art), c = checks[k];
    if (!c) return { zona, marcado: false };
    const ahora = Math.round((cantidadesArt[k] || 0) * 100) / 100, antes = Math.round(Number(c.cantidad) * 100) / 100;
    if (ahora !== antes) return { zona, marcado: false, cambio: { antes, ahora } };
    // usuario = quién lo marcó: la persona elegida en la tablet (o el usuario, en marcas antiguas)
    return { zona, marcado: true, usuario: c.preparado_por || c.usuario, persona: c.preparado_por || null, marcado_en: c.marcado_en };
  };
  const progreso = {}; // 'zona|pid' -> { marcados, total }
  Object.keys(cantidadesArt).forEach(k => {
    const [zona, pid] = k.split('|');
    const art = k.slice(zona.length + pid.length + 2);
    const pk = zona + '|' + pid;
    if (!progreso[pk]) progreso[pk] = { marcados: 0, total: 0 };
    progreso[pk].total++;
    const c = checks[k];
    if (c && Math.round(Number(c.cantidad) * 100) === Math.round(cantidadesArt[k] * 100)) progreso[pk].marcados++;
  });
  const progresoArea = {}; // pid -> { marcados, total } de la zona de esta vista
  if (area) Object.keys(progreso).forEach(pk => { const [zona, pid] = pk.split('|'); if (zona === area) progresoArea[pid] = progreso[pk]; });
  const zonasDe = pid => {
    const z = {};
    ['lavanderia', 'office'].forEach(zona => { const pr = progreso[zona + '|' + pid]; if (pr) z[zona] = pr; });
    return z;
  };

  // Notas de Preparación por proyecto (sql/preparacion_notas.sql): las ven todas las zonas
  const notasPorProyecto = {};
  {
    const { data, error } = await supabase.from('preparacion_notas').select('id,proyecto_id,zona,texto,usuario,autor,creado_en,editado_en').order('creado_en');
    if (error) throw error;
    (data || []).forEach(n => { (notasPorProyecto[String(n.proyecto_id)] = notasPorProyecto[String(n.proyecto_id)] || []).push(n); });
  }

  // Quién ha preparado cada zona y contenedores de Office (sql/preparacion_zona.sql)
  const [prepZona, personal] = await Promise.all([leerPreparacionZona(), personalPreparacion()]);
  // En Almacén el proyecto pasa a preparado cuando todas sus zonas (Lavandería/Office) tienen todo marcado
  const zonasListas = pid => {
    const z = zonasDe(pid), nombres = Object.keys(z);
    return nombres.length > 0 && nombres.every(n => z[n].total && z[n].marcados === z[n].total);
  };

  const idsProyectosConEquipo = new Set(equipmentFiltrado.map(e => String(e.proyecto_id)));
  const proyectosVista = vista === 'almacen'
    ? proyectosConfirmados
    : proyectosConfirmados.filter(p => idsProyectosConEquipo.has(String(p.id)));

  const porProyecto = {};
  ordenPeriodos.forEach(per => { porProyecto[per] = { confirmado: [], preparado: [] }; });
  proyectosVista.forEach(p => {
    const fechaEntrega = parsearFechaDDMMYYYY(p.entrega_fecha);
    const periodo = clasificarPeriodo(fechaEntrega, modo);
    if (!periodo) return;
    // En Lavandería/Office, "preparado" también cuando su zona tiene todo marcado
    const prog = progresoArea[String(p.id)];
    const zonaLista = !!(prog && prog.total && prog.marcados === prog.total);
    // Preparado = lo marcado en las tablets. Rentman pone «En curso» ya la víspera (con el
    // periodo de planificación), así que su estado solo cuenta en proyectos sin material
    // de Lavandería/Office (en Almacén).
    const tieneZonas = Object.keys(zonasDe(String(p.id))).length > 0;
    const estaListo = area ? zonaLista
      : (tieneZonas ? zonasListas(String(p.id)) : ESTADOS_LISTO_NOMBRE.includes(normalizarTexto(p.estado)));
    const item = { id: p.id, subproyecto_id: p.subproyecto_id, numero: p.numero, cliente: p.cliente, comercial: p.comercial, estado: p.estado, fecha_entrega: p.entrega_fecha, entrega_hora: p.entrega_hora, localizacion: p.localizacion, es_nuevo_hoy: false, zona_preparada: area ? zonaLista : zonasListas(String(p.id)), zona_marcados: prog ? prog.marcados : 0, zona_total: prog ? prog.total : 0, zonas: area ? undefined : zonasDe(String(p.id)), prep_zona: prepZona[String(p.id)] || {}, notas: notasPorProyecto[String(p.id)] || [] };
    if (estaListo) porProyecto[periodo].preparado.push(item);
    else porProyecto[periodo].confirmado.push(item);
  });

  const porMaterial = {};
  equipmentFiltrado.forEach(e => {
    const proyecto = proyectoPorId[String(e.proyecto_id)];
    if (!proyecto) return;
    const fechaEntrega = parsearFechaDDMMYYYY(proyecto.entrega_fecha);
    const periodo = clasificarPeriodo(fechaEntrega, modo);
    if (!periodo) return;
    const familia = e.familia || 'Sin familia';
    const articulo = e.articulo || 'Sin artículo';
    if (!porMaterial[familia]) porMaterial[familia] = {};
    if (!porMaterial[familia][articulo]) porMaterial[familia][articulo] = { total: 0, detalle: [] };
    const cantidad = parseFloat(e.cantidad) || 0;
    porMaterial[familia][articulo].total += cantidad;
    porMaterial[familia][articulo].detalle.push({ proyecto_id: proyecto.id, proyecto_numero: proyecto.numero, cliente: proyecto.cliente, fecha_entrega: proyecto.entrega_fecha, periodo, cantidad, check: estadoCheck(proyecto.id, e.articulo, e.familia) });
  });

  const porMaterialArray = Object.keys(porMaterial).sort().map(familia => ({
    familia,
    articulos: Object.keys(porMaterial[familia]).sort().map(articulo => ({
      articulo,
      total: Math.round(porMaterial[familia][articulo].total * 100) / 100,
      // Ordena primero por periodo (HOY antes que PRÓXIMOS 5 DÍAS) y, dentro
      // del mismo periodo, por fecha real - así la columna "Fecha entrega"
      // que ahora se muestra en el panel tiene un orden cronológico con sentido.
      detalle: porMaterial[familia][articulo].detalle.sort((a, b) => {
        const porPeriodo = ordenPeriodos.indexOf(a.periodo) - ordenPeriodos.indexOf(b.periodo);
        if (porPeriodo !== 0) return porPeriodo;
        const fa = parsearFechaDDMMYYYY(a.fecha_entrega), fb = parsearFechaDDMMYYYY(b.fecha_entrega);
        return (fa ? fa.getTime() : 0) - (fb ? fb.getTime() : 0);
      })
    }))
  }));

  const resumenPeriodos = ordenPeriodos.map(per => {
    const confirmado = porProyecto[per].confirmado.length;
    const preparado = porProyecto[per].preparado.length;
    return { periodo: per, listos: preparado, total: confirmado + preparado, pendientes: confirmado };
  });

  const equipmentDetalle = equipmentFiltrado.map(e => ({
    proyecto_id: e.proyecto_id, familia: e.familia || 'Sin familia',
    articulo: e.articulo || '', cantidad: parseFloat(e.cantidad) || 0, check: estadoCheck(e.proyecto_id, e.articulo, e.familia)
  }));

  // Vista "Por día": todo el material de cada día, de 3 días atrás a 30 por
  // delante, para elegir la fecha en pantalla sin volver a pedir datos.
  const hoy0 = inicioDelDia(new Date()).getTime();
  const lineasDia = [];
  equipmentFiltrado.forEach(e => {
    const p = proyectoPorId[String(e.proyecto_id)];
    const f = p && parsearFechaDDMMYYYY(p.entrega_fecha);
    if (!f) return;
    const dias = Math.round((inicioDelDia(f).getTime() - hoy0) / 86400000);
    if (dias < -3 || dias > 30) return;
    lineasDia.push({
      dia: f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0') + '-' + String(f.getDate()).padStart(2, '0'),
      proyecto_id: p.id, numero: p.numero, cliente: p.cliente, hora: p.entrega_hora || '',
      familia: e.familia || 'Sin familia', articulo: e.articulo || '', cantidad: parseFloat(e.cantidad) || 0, check: estadoCheck(p.id, e.articulo, e.familia)
    });
  });

  const respuesta = { vista, modo, area, orden_periodos: ordenPeriodos, resumen_periodos: resumenPeriodos, por_proyecto: porProyecto, por_material: porMaterialArray, equipment_detalle: equipmentDetalle, lineas_dia: lineasDia, contenedores_office: CONTENEDORES_OFFICE, personal, ultima_actualizacion: proyectosResp.ultima_actualizacion };

  if (vista === 'almacen') {
    const serviciosResp = await llamarOrumCentral('servicios');
    const servicios = serviciosResp.data || [];
    const hoyMs = inicioDelDia(new Date()).getTime();
    const limite14diasMs = hoyMs + 14 * 86400000;
    const serviciosVentana = servicios.filter(s => {
      const fecha = parsearFechaDDMMYYYY(s.fecha_entrega);
      if (!fecha) return false;
      const fechaMs = inicioDelDia(fecha).getTime();
      return fechaMs >= hoyMs && fechaMs <= limite14diasMs;
    }).map(s => ({ proyecto_numero: s.numero, cliente: (proyectoPorId[String(s.proyecto_id)] || {}).cliente || '', servicio: s.servicio, cantidad: s.cantidad, fecha_entrega: s.fecha_entrega }));

    const porCliente = {};
    serviciosVentana.forEach(s => { const c = s.cliente || 'Sin cliente'; if (!porCliente[c]) porCliente[c] = []; porCliente[c].push(s); });
    const porTipo = {};
    serviciosVentana.forEach(s => { const t = s.servicio || 'Sin especificar'; if (!porTipo[t]) porTipo[t] = []; porTipo[t].push(s); });

    respuesta.servicios = {
      por_cliente: Object.keys(porCliente).sort().map(c => ({ cliente: c, items: porCliente[c].sort((a, b) => (a.fecha_entrega || '').localeCompare(b.fecha_entrega || '')) })),
      por_tipo: Object.keys(porTipo).sort().map(t => ({ tipo: t, items: porTipo[t].sort((a, b) => (a.fecha_entrega || '').localeCompare(b.fecha_entrega || '')) }))
    };

    const idsLavanderia = new Set(equipment.filter(e => familiaPerteneceA(e.familia, FAMILIAS_LAVANDERIA)).map(e => String(e.proyecto_id)));
    const idsOffice = new Set(equipment.filter(e => familiaPerteneceA(e.familia, FAMILIAS_OFFICE)).map(e => String(e.proyecto_id)));
    const proyectosEnVentana = proyectosConfirmados.filter(p => {
      const fecha = parsearFechaDDMMYYYY(p.entrega_fecha);
      if (!fecha) return false;
      const fechaMs = inicioDelDia(fecha).getTime();
      return fechaMs >= hoyMs && fechaMs <= limite14diasMs;
    });
    const mapear = p => {
      const pid = String(p.id), listo = zonasListas(pid);
      return { id: p.id, subproyecto_id: p.subproyecto_id, numero: p.numero, cliente: p.cliente, fecha_entrega: p.entrega_fecha, entrega_hora: p.entrega_hora, localizacion: p.localizacion, estado: p.estado,
        zona_preparada: listo, zonas: zonasDe(pid), prep_zona: prepZona[pid] || {}, notas: notasPorProyecto[pid] || [] };
    };
    respuesta.logistica = {
      lavanderia: proyectosEnVentana.filter(p => idsLavanderia.has(String(p.id))).map(mapear).sort((a, b) => (a.fecha_entrega || '').localeCompare(b.fecha_entrega || '')),
      office: proyectosEnVentana.filter(p => idsOffice.has(String(p.id))).map(mapear).sort((a, b) => (a.fecha_entrega || '').localeCompare(b.fecha_entrega || ''))
    };
  }

  return respuesta;
}

// ================================================================
// MANTENIMIENTO — Fase 1: aviso de material de "especial cuidado"
// ================================================================
// Rentman no tiene ninguna marca de "especial cuidado" en el material (sin
// tags, sin categoría dedicada) - cada categoría de abajo se detecta
// buscando que TODAS sus palabras (normalizadas, sin acentos) aparezcan en
// el nombre del artículo, en cualquier orden - así "sombrilla" encuentra
// todos los modelos de sombrilla, y "mesa vintage" no confunde con otras
// mesas. Las categorías con más palabras van primero (p.ej. "Mesa Ola
// Vintage" antes que "Mesa Vintage") para que un artículo que cumple ambas
// caiga en la más específica. Lista abierta: se amplía a mano según lo
// vaya pidiendo Logística.
const CATEGORIAS_ESPECIAL_CUIDADO = [
  { etiqueta: 'Nevera torre', palabras: ['nevera', 'torre'] },
  { etiqueta: 'Nevera botellero', palabras: ['nevera', 'botellero'] },
  { etiqueta: 'Paellera', palabras: ['paellera'] },
  { etiqueta: 'Fogón', palabras: ['fogon'] },
  { etiqueta: 'Microondas', palabras: ['microondas'] },
  { etiqueta: 'Freidora', palabras: ['freidora'] },
  { etiqueta: 'Congelador', palabras: ['congelador'] },
  { etiqueta: 'Barbacoa', palabras: ['barbacoa'] },
  { etiqueta: 'Armario caliente', palabras: ['armario', 'caliente'] },
  { etiqueta: 'Horno', palabras: ['horno'] },
  { etiqueta: 'Placa de inducción', palabras: ['induccion'] },
  { etiqueta: 'Estufa', palabras: ['estufa'] },
  { etiqueta: 'Sombrilla', palabras: ['sombrilla'] },
  { etiqueta: 'Sofá', palabras: ['sofa'] },
  { etiqueta: 'Puff', palabras: ['puff'] },
  { etiqueta: 'Mesa Ola Vintage', palabras: ['mesa', 'ola', 'vintage'] },
  { etiqueta: 'Mesa Vintage', palabras: ['mesa', 'vintage'] },
  { etiqueta: 'Mesa Isabel', palabras: ['mesa', 'isabel'] },
  { etiqueta: 'Mesa Teka', palabras: ['mesa', 'teka'] },
  { etiqueta: 'Sillón Emmanuel', palabras: ['sillon', 'emmanuel'] },
  { etiqueta: 'Mesa Bambú', palabras: ['mesa', 'bambu'] },
  { etiqueta: 'Mesa Tijera', palabras: ['mesa', 'tijera'] },
  { etiqueta: 'Mesa Donut', palabras: ['mesa', 'donut'] },
  { etiqueta: 'Barra', palabras: ['barra'] },
].map(c => ({ etiqueta: c.etiqueta, palabras: c.palabras.map(normalizarTexto) }));

// Familias de Rentman que entran enteras (oct 2026: el chill out no tiene
// palabras comunes en sus nombres). Van antes que las categorías por palabras,
// así un "PUFF ... CHILL OUT" cuenta como Chill Out y no como Puff.
const FAMILIAS_ESPECIAL_CUIDADO = [
  { etiqueta: 'Chill Out', familia: normalizarTexto('Chill Out') },
];
function categoriaEspecialCuidado(articulo, familia) {
  const f = normalizarTexto(familia);
  const porFamilia = f && FAMILIAS_ESPECIAL_CUIDADO.find(c => f === c.familia);
  if (porFamilia) return porFamilia;
  const a = normalizarTexto(articulo);
  return CATEGORIAS_ESPECIAL_CUIDADO.find(c => c.palabras.every(palabra => a.indexOf(palabra) !== -1)) || null;
}

// Dos casillas por salida (sql/mantenimiento_responsables.sql):
// "mantenimiento" la marca el equipo de Mantenimiento (rol Mantenimiento, o
// Leo, que es de Logística y también hace mantenimiento); "responsables" la
// marcan los responsables de Logística. Dirección puede marcar las dos.
const USUARIOS_MANTENIMIENTO = ['leo'];
function permisosMantenimiento(u) {
  const usuario = String(u.usuario || '').toLowerCase();
  return {
    mantenimiento: u.rol === 'Mantenimiento' || u.rol === 'Direccion' || USUARIOS_MANTENIMIENTO.includes(usuario),
    responsables: u.rol === 'Logistica' || u.rol === 'Direccion'
  };
}

// Piezas/accesorios que van SIEMPRE pegados al artículo principal (p.ej. el
// pie y el protector de una sombrilla) - comparten palabra clave con la
// categoría pero no son un modelo en sí mismo, así que no se muestran como
// fila propia (si no, "sombrilla" salía 3 veces por cada sombrilla real).
const PALABRAS_ACCESORIO = ['pie', 'protector', 'funda', 'soporte', 'cajon', 'base', 'peana', 'anclaje', 'lastre', 'contrapeso'].map(normalizarTexto);
function esAccesorio(articulo) {
  const a = normalizarTexto(articulo);
  return PALABRAS_ACCESORIO.some(palabra => a.indexOf(palabra) !== -1);
}

app.get('/api/mantenimiento', requiereLogin, async (req, res) => {
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase no configurado' });
    const [proyectosResp, equipmentResp, checksResp] = await Promise.all([
      llamarOrumCentral('proyectos'),
      llamarOrumCentral('equipment'),
      supabase.from('mantenimiento_checks').select('*')
    ]);
    if (checksResp.error) throw checksResp.error;

    const proyectosConfirmados = (proyectosResp.data || []).filter(p => p.cancelado !== 'SI' && !ESTADOS_EXCLUIR_NOMBRE.includes(normalizarTexto(p.estado)));
    const proyectoPorId = {};
    proyectosConfirmados.forEach(p => { proyectoPorId[String(p.id)] = p; });

    const checksPorClave = {};
    (checksResp.data || []).forEach(c => { checksPorClave[c.clave] = c; });

    // Ventana de 15 días desde hoy (oct 2026; antes 14).
    const hoy = inicioDelDia(new Date());
    const limite = new Date(hoy); limite.setDate(limite.getDate() + 15);

    // Los accesorios (pie, protector...) no cuentan como fila propia. El
    // artículo principal a veces aparece DUPLICADO tal cual en Rentman
    // (misma línea repetida) - se agrupan aquí por proyecto + categoría +
    // artículo EXACTO, con la cantidad máxima vista entre esos duplicados
    // (nunca sumada, para no inflar por el duplicado). Cada modelo distinto
    // (p.ej. dos sombrillas diferentes en el mismo proyecto) sí se queda
    // como su propia fila - es justo lo que se quiere ver por separado.
    const gruposPorProyectoYArticulo = {};
    (equipmentResp.data || []).forEach(e => {
      const categoria = categoriaEspecialCuidado(e.articulo, e.familia);
      if (!categoria) return;
      if (esAccesorio(e.articulo)) return;
      const proyecto = proyectoPorId[String(e.proyecto_id)];
      if (!proyecto) return;
      const fecha = parsearFechaDDMMYYYY(proyecto.entrega_fecha);
      if (!fecha) return;
      const fechaDia = inicioDelDia(fecha);
      if (fechaDia < hoy || fechaDia > limite) return;
      const key = String(e.proyecto_id) + '::' + categoria.etiqueta + '::' + normalizarTexto(e.articulo);
      if (!gruposPorProyectoYArticulo[key]) {
        gruposPorProyectoYArticulo[key] = { proyecto, categoria: categoria.etiqueta, articulo: e.articulo, cantidad: 0 };
      }
      const grupo = gruposPorProyectoYArticulo[key];
      const cantidad = parseFloat(e.cantidad) || 0;
      if (cantidad > grupo.cantidad) grupo.cantidad = cantidad;
    });

    // Agrupado por tipo de material (categoría) - dentro de cada tipo, una
    // fila por artículo real y salida (proyecto), ordenadas por fecha.
    const tiposPorEtiqueta = {};
    Object.values(gruposPorProyectoYArticulo).forEach(g => {
      if (!tiposPorEtiqueta[g.categoria]) tiposPorEtiqueta[g.categoria] = { tipo: g.categoria, total_unidades: 0, pendientes: 0, salidas: [] };
      const tipo = tiposPorEtiqueta[g.categoria];
      // Clave = proyecto + categoría + artículo real: identifica ESE modelo
      // en ESA salida concreta. Si el mismo modelo vuelve a salir en otro
      // proyecto más adelante, es una clave distinta y aparece sin marcar -
      // revisión "por salida concreta", no permanente.
      const clave = String(g.proyecto.id) + '::' + g.categoria + '::' + normalizarTexto(g.articulo);
      const check = checksPorClave[clave];
      const revisado = !!(check && check.revisado);
      const respRevisado = !!(check && check.resp_revisado);
      tipo.total_unidades += g.cantidad;
      if (!revisado) tipo.pendientes++;
      const f = parsearFechaDDMMYYYY(g.proyecto.entrega_fecha);
      tipo.salidas.push({
        clave,
        proyecto_id: g.proyecto.id,
        subproyecto_id: g.proyecto.subproyecto_id || null,
        proyecto_numero: g.proyecto.numero,
        cliente: g.proyecto.cliente,
        localizacion: g.proyecto.localizacion,
        google_maps_url: g.proyecto.google_maps_url || null,
        fecha_entrega: g.proyecto.entrega_fecha,
        articulo: g.articulo,
        cantidad: g.cantidad,
        revisado,
        revisado_por: check ? check.revisado_por : null,
        revisado_ts: check && check.revisado ? check.revisado_ts : null,
        resp_revisado: respRevisado,
        resp_por: check ? check.resp_por : null,
        resp_ts: check && check.resp_revisado ? check.resp_ts : null,
        dia: f ? f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0') + '-' + String(f.getDate()).padStart(2, '0') : null,
        entrega_hora: g.proyecto.entrega_hora || ''
      });
    });

    const tipos = Object.values(tiposPorEtiqueta).sort((a, b) => a.tipo.localeCompare(b.tipo));
    tipos.forEach(t => t.salidas.sort((a, b) => parsearFechaDDMMYYYY(a.fecha_entrega) - parsearFechaDDMMYYYY(b.fecha_entrega)));

    res.json({ ok: true, tipos, permisos: permisosMantenimiento(req.session.usuario), ultima_actualizacion: proyectosResp.ultima_actualizacion });
  } catch (err) {
    console.error('Error en /api/mantenimiento:', err);
    res.status(500).json({ error: 'Error al leer mantenimiento: ' + err.message });
  }
});

// Marca/desmarca la revisión de mantenimiento de una salida concreta
// (proyecto + categoría + artículo real). Sin fila en la tabla = no
// revisado; con fila y revisado=true = comprobado por mantenimiento para
// ESE modelo en ESA salida.
app.post('/api/mantenimiento/check', requiereLogin, async (req, res) => {
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase no configurado' });
    const b = req.body || {};
    const { clave, proyecto_id, articulo } = b;
    if (!clave || !proyecto_id || !articulo) return res.status(400).json({ error: 'Faltan datos' });
    // tipo: 'mantenimiento' (por defecto, la casilla de siempre) o 'responsables'
    const tipo = b.tipo === 'responsables' ? 'responsables' : 'mantenimiento';
    const marcado = b.marcado !== undefined ? !!b.marcado : !!b.revisado;
    if (!permisosMantenimiento(req.session.usuario)[tipo]) return res.status(403).json({ error: tipo === 'responsables' ? 'Esta casilla la marcan los responsables de Logística' : 'Esta casilla la marca el equipo de Mantenimiento' });
    const quien = req.session.usuario.nombre || req.session.usuario.usuario, ahora = new Date().toISOString();
    const { data: previa, error: e1 } = await supabase.from('mantenimiento_checks').select('*').eq('clave', clave);
    if (e1) throw e1;
    const fila = Object.assign({ clave, proyecto_id: String(proyecto_id), articulo, revisado: false, resp_revisado: false }, (previa && previa[0]) || {}, { updated_raw: ahora });
    if (tipo === 'mantenimiento') Object.assign(fila, { revisado: marcado, revisado_por: marcado ? quien : null, revisado_ts: marcado ? ahora : null });
    else Object.assign(fila, { resp_revisado: marcado, resp_por: marcado ? quien : null, resp_ts: marcado ? ahora : null });
    // Sin ninguna de las dos casillas marcada no se guarda nada
    const r = !fila.revisado && !fila.resp_revisado
      ? await supabase.from('mantenimiento_checks').delete().eq('clave', clave)
      : await supabase.from('mantenimiento_checks').upsert(fila);
    if (r.error) throw r.error;
    res.json({ ok: true, por: marcado ? quien : null, ts: marcado ? ahora : null });
  } catch (err) {
    console.error('Error en /api/mantenimiento/check:', err);
    res.status(500).json({ error: 'Error al guardar la revisión: ' + err.message });
  }
});

// Las tablets de Lavandería y Office (roles del mismo nombre) solo ven su zona.
const VISTA_PREPARACION_POR_ROL = { Lavanderia: 'lavanderia', Office: 'office' };
app.get('/api/preparacion', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const vista = VISTA_PREPARACION_POR_ROL[req.session.usuario.rol] || req.query.vista || 'almacen';
    res.json(await construirRespuestaPreparacion(vista));
  } catch (err) {
    console.error('Error en /api/preparacion:', err);
    res.status(500).json({ error: 'Error al construir vista de preparación: ' + err.message });
  }
});

// ── Histórico de Preparación (incidencia #37, dic 2026) ──
// Pedidos que ya salieron, para que Lavandería y Office comprueben las
// devoluciones. Se ordenan por la fecha de recogida (cuando vuelve el
// material). Sin búsqueda: recogidas de 30 días atrás a 14 por delante; con
// búsqueda (cliente o nº de proyecto): cualquier pedido ya entregado.
const GRUPOS_HISTORICO = ['VUELVE HOY', 'VUELVE MAÑANA', 'PRÓXIMOS DÍAS', 'VOLVIÓ AYER', 'ÚLTIMOS 7 DÍAS', 'HACE MÁS DE UNA SEMANA'];
function grupoHistorico(dias) {
  if (dias === 0) return 'VUELVE HOY';
  if (dias === 1) return 'VUELVE MAÑANA';
  if (dias > 1) return 'PRÓXIMOS DÍAS';
  if (dias === -1) return 'VOLVIÓ AYER';
  if (dias >= -7) return 'ÚLTIMOS 7 DÍAS';
  return 'HACE MÁS DE UNA SEMANA';
}
async function construirHistoricoPreparacion(vista, busqueda) {
  const [proyectosResp, equipmentResp, prepZona] = await Promise.all([
    llamarOrumCentral('proyectos'), llamarOrumCentral('equipment'), leerPreparacionZona()
  ]);
  const area = (vista === 'lavanderia' || vista === 'office') ? vista : null;
  const q = normalizarTexto(busqueda || '');
  const hoy0 = inicioDelDia(new Date()).getTime();
  const lineasPorProyecto = {};
  (equipmentResp.data || []).forEach(e => {
    if (area === 'lavanderia' && !familiaPerteneceA(e.familia, FAMILIAS_LAVANDERIA)) return;
    if (area === 'office' && !familiaPerteneceA(e.familia, FAMILIAS_OFFICE)) return;
    const pid = String(e.proyecto_id), art = e.articulo || 'Sin artículo', fam = e.familia || 'Sin familia';
    const porArt = lineasPorProyecto[pid] = lineasPorProyecto[pid] || {};
    const k = fam + '|' + art;
    if (!porArt[k]) porArt[k] = { familia: fam, articulo: art, cantidad: 0 };
    porArt[k].cantidad += parseFloat(e.cantidad) || 0;
  });
  const items = [];
  (proyectosResp.data || []).forEach(p => {
    if (p.cancelado === 'SI' || ESTADOS_EXCLUIR_NOMBRE.includes(normalizarTexto(p.estado))) return;
    const pid = String(p.id), lineas = lineasPorProyecto[pid];
    if (!lineas) return;
    const entrega = parsearFechaDDMMYYYY(p.entrega_fecha);
    if (!entrega || inicioDelDia(entrega).getTime() > hoy0) return; // todavía no ha salido
    const recogida = parsearFechaDDMMYYYY(p.recogida_fecha) || entrega;
    const dias = Math.round((inicioDelDia(recogida).getTime() - hoy0) / 86400000);
    if (q) {
      if (normalizarTexto(p.cliente).indexOf(q) === -1 && String(p.numero || '').indexOf(q) === -1) return;
    } else if (dias < -30 || dias > 14) return;
    const pz = prepZona[pid] || {};
    items.push({
      id: p.id, numero: p.numero, cliente: p.cliente, estado: p.estado,
      entrega_fecha: p.entrega_fecha, recogida_fecha: p.recogida_fecha || p.entrega_fecha, recogida_hora: p.recogida_hora || '',
      dias, grupo: grupoHistorico(dias),
      lineas: Object.values(lineas).map(l => ({ familia: l.familia, articulo: l.articulo, cantidad: Math.round(l.cantidad * 100) / 100 }))
        .sort((a, b) => a.familia.localeCompare(b.familia, 'es') || a.articulo.localeCompare(b.articulo, 'es')),
      prep_zona: area ? { [area]: pz[area] } : pz
    });
  });
  // Lo que vuelve: el más cercano primero; lo que ya volvió: el más reciente primero
  items.sort((a, b) => (a.dias >= 0 && b.dias >= 0) ? a.dias - b.dias : b.dias - a.dias);
  const limite = 80;
  return { vista, area, busqueda: busqueda || '', grupos: GRUPOS_HISTORICO, proyectos: items.slice(0, limite), total: items.length, limite, contenedores_office: CONTENEDORES_OFFICE };
}
app.get('/api/preparacion/historico', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const vista = VISTA_PREPARACION_POR_ROL[req.session.usuario.rol] || req.query.vista || 'almacen';
    res.json(await construirHistoricoPreparacion(vista, String(req.query.q || '').slice(0, 60)));
  } catch (err) {
    console.error('Error en /api/preparacion/historico:', err);
    res.status(500).json({ error: 'Error al cargar el histórico: ' + err.message });
  }
});

// Marcar / desmarcar un artículo como preparado en Lavandería u Office. La
// zona marca lo suyo; Dirección y Logística (almacén) pueden corregir ambas.
// La cantidad se toma de Supabase en ese momento (no del navegador).
app.post('/api/preparacion/check', requiereLogin, async (req, res) => {
  try {
    const u = req.session.usuario;
    const { proyecto_id, area, articulo, marcado } = req.body || {};
    // Nombre de la persona que prepara (las tablets comparten usuario)
    // (puede ser más de una: «Juan Morales, Jorge Cuesta»)
    const persona = String((req.body || {}).persona || '').trim().slice(0, 300) || null;
    if (!['lavanderia', 'office'].includes(area)) return res.status(400).json({ error: 'Zona no válida' });
    const zonaPropia = VISTA_PREPARACION_POR_ROL[u.rol];
    if (!(zonaPropia === area || (!zonaPropia && ['Direccion', 'Logistica'].includes(u.rol)))) return res.status(403).json({ error: 'No puedes marcar artículos de esta zona' });
    const pid = Number(proyecto_id);
    if (!pid || !articulo) return res.status(400).json({ error: 'Faltan datos' });
    if (!marcado) {
      const { error } = await supabase.from('preparacion_checks').delete().eq('area', area).eq('proyecto_id', pid).eq('articulo', articulo);
      if (error) throw error;
      emitirRutas('preparacion', { proyecto_id: pid });
      return res.json({ ok: true, check: { zona: area, marcado: false } });
    }
    const familias = area === 'lavanderia' ? FAMILIAS_LAVANDERIA : FAMILIAS_OFFICE;
    const { data, error } = await supabase.from('equipment').select('familia,articulo,cantidad').eq('proyecto_id', pid).eq('articulo', articulo);
    if (error) throw error;
    const lineas = (data || []).filter(e => familiaPerteneceA(e.familia, familias));
    if (!lineas.length) return res.status(404).json({ error: 'Ese artículo ya no está en el proyecto: recarga' });
    const cantidad = Math.round(lineas.reduce((t, e) => t + (parseFloat(e.cantidad) || 0), 0) * 100) / 100;
    const fila = { area, proyecto_id: pid, articulo, cantidad, usuario: u.nombre || u.usuario, preparado_por: persona, marcado_en: new Date().toISOString() };
    const r = await supabase.from('preparacion_checks').upsert(fila, { onConflict: 'area,proyecto_id,articulo' });
    if (r.error) throw r.error;
    // Rutas pinta la casilla de Office/Lavandería según lo preparado aquí
    emitirRutas('preparacion', { proyecto_id: pid });
    res.json({ ok: true, check: { zona: area, marcado: true, usuario: persona || fila.usuario, persona, marcado_en: fila.marcado_en } });
  } catch (err) {
    console.error('Error en /api/preparacion/check:', err);
    res.status(500).json({ error: 'No se ha podido guardar: ' + err.message });
  }
});

// Lista de personas de cada zona («¿Quién prepara?»): la editan Logística y Dirección.
// POST añade { area, nombre }; DELETE quita { area, nombre }. Devuelve la lista nueva.
function puedeEditarPersonas(u) { return ['Direccion', 'Logistica'].includes(u.rol); }
app.post('/api/preparacion/personas', requiereLogin, async (req, res) => {
  try {
    if (!puedeEditarPersonas(req.session.usuario)) return res.status(403).json({ error: 'Solo Logística y Dirección cambian la lista' });
    const { area } = req.body || {};
    const nombre = String((req.body || {}).nombre || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!['lavanderia', 'office'].includes(area)) return res.status(400).json({ error: 'Zona no válida' });
    if (!nombre) return res.status(400).json({ error: 'Escribe el nombre' });
    const u = req.session.usuario;
    const { error } = await supabase.from('preparacion_personas').upsert({ area, nombre, usuario: u.nombre || u.usuario }, { onConflict: 'area,nombre' });
    if (error) throw error;
    res.json({ ok: true, personal: await personalPreparacion() });
  } catch (err) {
    console.error('Error en POST /api/preparacion/personas:', err);
    res.status(500).json({ error: 'No se ha podido guardar: ' + err.message });
  }
});
app.delete('/api/preparacion/personas', requiereLogin, async (req, res) => {
  try {
    if (!puedeEditarPersonas(req.session.usuario)) return res.status(403).json({ error: 'Solo Logística y Dirección cambian la lista' });
    const { area, nombre } = req.body || {};
    if (!['lavanderia', 'office'].includes(area) || !nombre) return res.status(400).json({ error: 'Faltan datos' });
    const { error } = await supabase.from('preparacion_personas').delete().eq('area', area).eq('nombre', nombre);
    if (error) throw error;
    res.json({ ok: true, personal: await personalPreparacion() });
  } catch (err) {
    console.error('Error en DELETE /api/preparacion/personas:', err);
    res.status(500).json({ error: 'No se ha podido quitar: ' + err.message });
  }
});

// Quién ha preparado una zona de un proyecto y, en Office, cuántos contenedores
// lleva. Mismos permisos que marcar artículos. Se manda solo lo que cambia.
app.post('/api/preparacion/zona', requiereLogin, async (req, res) => {
  try {
    const u = req.session.usuario;
    const b = req.body || {};
    const area = b.area;
    if (!['lavanderia', 'office'].includes(area)) return res.status(400).json({ error: 'Zona no válida' });
    const zonaPropia = VISTA_PREPARACION_POR_ROL[u.rol];
    if (!(zonaPropia === area || (!zonaPropia && ['Direccion', 'Logistica'].includes(u.rol)))) return res.status(403).json({ error: 'No puedes cambiar esta zona' });
    const pid = Number(b.proyecto_id);
    if (!pid) return res.status(400).json({ error: 'Faltan datos' });
    const { data: previa, error: e1 } = await supabase.from('preparacion_zona').select('preparadores,contenedores,contenedores_lineas,preparando').eq('area', area).eq('proyecto_id', pid);
    if (tablaNoExiste(e1)) return res.status(500).json({ error: 'Falta crear la tabla preparacion_zona en Supabase (sql/preparacion_zona.sql)' });
    if (e1) throw e1;
    const fila = Object.assign({ preparadores: [], contenedores: {} }, (previa && previa[0]) || {}, { area, proyecto_id: pid, usuario: u.nombre || u.usuario, actualizado_en: new Date().toISOString() });
    // Quién está preparando este proyecto ahora (una o varias personas; se cambia con «Cambiar»).
    // Varias se guardan juntas separadas por coma, en la misma columna de texto.
    if (Array.isArray(b.preparando) || typeof b.preparando === 'string') {
      const nombres = [].concat(b.preparando).map(n => String(n || '').trim().slice(0, 80)).filter(Boolean);
      fila.preparando = [...new Set(nombres)].slice(0, 6).join(', ') || null;
    }
    if (Array.isArray(b.preparadores)) {
      fila.preparadores = [...new Set(b.preparadores.map(n => String(n || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 20);
    }
    // Contenedores de Office, apuntados poco a poco: anadir_contenedor { tipo, cantidad }
    // suma una anotación; quitar_contenedor (posición) quita una equivocada. El total por
    // tipo (contenedores) se recalcula siempre a partir de las anotaciones.
    if (area === 'office' && (b.anadir_contenedor || b.quitar_contenedor !== undefined)) {
      let lineas = Array.isArray(fila.contenedores_lineas) ? fila.contenedores_lineas.slice() : [];
      // Totales de antes de las anotaciones (versión con + y −): pasan a ser una anotación
      if (!lineas.length) Object.keys(fila.contenedores || {}).forEach(tipo => { if (fila.contenedores[tipo]) lineas.push({ tipo, cantidad: fila.contenedores[tipo], persona: 'Anterior', en: fila.actualizado_en }); });
      if (b.anadir_contenedor) {
        const tipo = String(b.anadir_contenedor.tipo || '');
        const cantidad = parseInt(b.anadir_contenedor.cantidad, 10);
        if (!CONTENEDORES_OFFICE.some(t => t.id === tipo)) return res.status(400).json({ error: 'Elige el contenedor' });
        if (!(cantidad >= 1 && cantidad <= 999)) return res.status(400).json({ error: 'Escribe una cantidad entre 1 y 999' });
        lineas.push({ tipo, cantidad, persona: fila.preparando || u.nombre || u.usuario, en: fila.actualizado_en });
      } else {
        const i = parseInt(b.quitar_contenedor, 10);
        if (!(i >= 0 && i < lineas.length)) return res.status(400).json({ error: 'Esa anotación ya no está: recarga' });
        lineas.splice(i, 1);
      }
      const totales = {};
      lineas.forEach(l => { totales[l.tipo] = (totales[l.tipo] || 0) + (Number(l.cantidad) || 0); });
      fila.contenedores_lineas = lineas;
      fila.contenedores = totales;
    }
    const r = await supabase.from('preparacion_zona').upsert(fila, { onConflict: 'area,proyecto_id' });
    if (r.error) throw r.error;
    emitirRutas('preparacion', { proyecto_id: pid });
    res.json({ ok: true, zona: { preparadores: fila.preparadores, contenedores: fila.contenedores, contenedores_lineas: fila.contenedores_lineas || [], preparando: fila.preparando || '', usuario: fila.usuario, actualizado_en: fila.actualizado_en } });
  } catch (err) {
    console.error('Error en /api/preparacion/zona:', err);
    res.status(500).json({ error: 'No se ha podido guardar: ' + err.message });
  }
});

// Notas de Preparación: cualquiera que entre en Preparación (no comerciales)
// escribe; cada uno corrige o borra las suyas; Dirección y Logística borran
// cualquiera. La zona es la de la tablet o la pestaña desde la que se escribe.
const ZONAS_NOTA = ['almacen', 'lavanderia', 'office'];
app.post('/api/preparacion/notas', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const u = req.session.usuario;
    const b = req.body || {};
    const texto = String(b.texto || '').trim().slice(0, 1000);
    const pid = Number(b.proyecto_id);
    if (!texto || !pid) return res.status(400).json({ error: 'Escribe la nota' });
    const zona = VISTA_PREPARACION_POR_ROL[u.rol] || (ZONAS_NOTA.includes(b.zona) ? b.zona : 'almacen');
    const { data, error } = await supabase.from('preparacion_notas').insert({ proyecto_id: pid, zona, texto, usuario: u.usuario, autor: u.nombre || u.usuario, creado_en: new Date().toISOString() }).select('id,proyecto_id,zona,texto,usuario,autor,creado_en,editado_en');
    if (error) throw error;
    res.json({ ok: true, nota: data && data[0] });
  } catch (err) { console.error('Error en POST /api/preparacion/notas:', err); res.status(500).json({ error: 'No se ha podido guardar la nota: ' + err.message }); }
});
async function notaPropia(req, res, permitirAdmin) {
  const u = req.session.usuario;
  const { data, error } = await supabase.from('preparacion_notas').select('id,usuario').eq('id', Number(req.params.id));
  if (error) throw error;
  const n = data && data[0];
  if (!n) { res.status(404).json({ error: 'La nota ya no existe' }); return null; }
  if (n.usuario !== u.usuario && !(permitirAdmin && ['Direccion', 'Logistica'].includes(u.rol))) { res.status(403).json({ error: 'Solo puedes cambiar tus notas' }); return null; }
  return n;
}
app.put('/api/preparacion/notas/:id', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    if (!(await notaPropia(req, res, false))) return;
    const texto = String((req.body || {}).texto || '').trim().slice(0, 1000);
    if (!texto) return res.status(400).json({ error: 'La nota no puede quedar vacía' });
    const { error } = await supabase.from('preparacion_notas').update({ texto, editado_en: new Date().toISOString() }).eq('id', Number(req.params.id));
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'No se ha podido guardar: ' + err.message }); }
});
app.delete('/api/preparacion/notas/:id', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    if (!(await notaPropia(req, res, true))) return;
    const { error } = await supabase.from('preparacion_notas').delete().eq('id', Number(req.params.id));
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'No se ha podido borrar: ' + err.message }); }
});

// ── Tokens de acceso por perfil (sin login) ──
const TOKENS_PREPARACION = { 'ORUMx2026Lav': 'lavanderia', 'ORUMx2026Off': 'office', 'ORUMx2026Alm': 'almacen' };

app.get('/api/preparacion-publica', async (req, res) => {
  const token = req.query.token || '';
  const perfil = TOKENS_PREPARACION[token];
  if (!perfil) return res.status(401).json({ error: 'Acceso no autorizado' });
  try {
    const vistasPermitidas = { lavanderia: ['lavanderia'], office: ['office'], almacen: ['almacen', 'lavanderia', 'office'] };
    const vistaParam = req.query.vista || perfil;
    const vista = (vistasPermitidas[perfil] || []).includes(vistaParam) ? vistaParam : perfil;
    res.json(await construirRespuestaPreparacion(vista));
  } catch (err) {
    console.error('Error en /api/preparacion-publica:', err);
    res.status(500).json({ error: 'Error al construir vista: ' + err.message });
  }
});

app.get('/api/preparacion-publica/historico', async (req, res) => {
  const perfil = TOKENS_PREPARACION[req.query.token || ''];
  if (!perfil) return res.status(401).json({ error: 'Acceso no autorizado' });
  try {
    const vistasPermitidas = { lavanderia: ['lavanderia'], office: ['office'], almacen: ['almacen', 'lavanderia', 'office'] };
    const vista = (vistasPermitidas[perfil] || []).includes(req.query.vista) ? req.query.vista : perfil;
    res.json(await construirHistoricoPreparacion(vista, String(req.query.q || '').slice(0, 60)));
  } catch (err) {
    console.error('Error en /api/preparacion-publica/historico:', err);
    res.status(500).json({ error: 'Error al cargar el histórico: ' + err.message });
  }
});

app.get('/preparacion', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'preparacion.html'));
});

// Mantenimiento (oct 2026): misma pantalla en la app y dentro del panel — public/mantenimiento.html.
app.get('/mantenimiento', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'mantenimiento.html'));
});

// Chat por departamento (oct 2026): misma pantalla en la app, las tablets y el panel — public/chat.html.
app.get('/chat', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'chat.html'));
});

// Tareas (dic 2026): misma pantalla en la app móvil y en el panel — public/tareas.html.
app.get('/tareas', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tareas.html'));
});

// Incidencias (oct 2026): misma pantalla en la app y en el panel — public/incidencias.html.
app.get('/incidencias', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'incidencias.html'));
});

// Calendario (nov 2026): misma pantalla en la app y en el panel — public/calendario.html.
app.get('/calendario', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'calendario.html'));
});

// Perfil del trabajador y solicitudes (dic 2026)
app.get('/perfil', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'perfil.html'));
});
app.get('/solicitudes', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'solicitudes.html'));
});
// Fichaje (dic 2026): tablet de la nave y control de Sergio y Leo
app.get('/fichar', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'fichar.html'));
});
app.get('/fichajes', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'fichajes.html'));
});

// App móvil (oct 2026): entrada con PIN y botones según el rol — public/movil.html.
app.get('/movil', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'movil.html'));
});

// ================================================================
// SERVICIOS EXTRA — próximos 15 días (Logística). Engloba los servicios
// adicionales que contratan los clientes (desplazamiento, montaje,
// nocturnidad, domingo, etc. — lo que sea que traiga Rentman en la tabla
// "servicios") agrupados por día, para tenerlos en cuenta de cara a la ruta.
// Misma tabla Supabase que ya usa la pestaña "Servicios" de Preparación
// (Almacén), pero aquí en ventana de 15 días y agrupado día a día en vez
// de solo "próximos 14 días" sin fecha exacta.
// ================================================================

// Festivos puntuales entregados a mano por el usuario ("Días importantes"),
// formato dd-mm-yyyy tal cual. Lista concreta, no recurrente — si el usuario
// quiere que cubra más años hay que ampliarla (los festivos locales de
// Marbella, p.ej., no siguen ninguna fórmula, no se pueden calcular).
const FESTIVOS_FIJOS = [
  '25-12-2024', '06-12-2025', '08-12-2025', '24-12-2025', '01-01-2026', '06-01-2026',
  '28-02-2026', '01-05-2026', '11-06-2026', '15-08-2026', '12-10-2026', '19-10-2026',
  '01-11-2026', '31-12-2026'
];
// Jueves y Viernes Santo cambian cada año (dependen de la Pascua) — se
// calculan con el algoritmo de Meeus/Jones/Butcher (calendario gregoriano)
// en vez de tenerlos a mano, para no tener que acordarse de actualizarlos.
function calcularDomingoPascua(anio) {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(anio, mes - 1, dia);
}
function festivosSemanaSanta(anio) {
  const pascua = calcularDomingoPascua(anio);
  const viernesSanto = new Date(pascua); viernesSanto.setDate(pascua.getDate() - 2);
  const juevesSanto = new Date(pascua); juevesSanto.setDate(pascua.getDate() - 3);
  return [juevesSanto, viernesSanto];
}
function fechaAIso_(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function construirSetFestivos() {
  const anioActual = new Date().getFullYear();
  const fechas = new Set();
  FESTIVOS_FIJOS.forEach(f => {
    const [d, m, y] = f.split('-');
    fechas.add(y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'));
  });
  for (let y = anioActual - 1; y <= anioActual + 2; y++) {
    festivosSemanaSanta(y).forEach(dt => fechas.add(fechaAIso_(dt)));
  }
  return fechas;
}
const FESTIVOS_SET = construirSetFestivos();
function esFechaFestiva(d) { return !!d && FESTIVOS_SET.has(fechaAIso_(d)); }

// Confirmado con datos reales de Rentman (/projectfunctions): "TRANSPORTE"
// aparece en casi todos los proyectos (no es una "extra" real, es la base) y
// "RECOGIDA DIA SIGUIENTE" tampoco cuenta como extra a efectos de ruta —
// "MATERIAL OPCIONAL BARRA" tampoco (pedido explícito del usuario). El resto
// (montaje/desmontaje, nocturno, domingo, desplazamiento...) sí interesa.
const SERVICIOS_EXTRA_EXCLUIR = ['transporte', 'recogida dia siguiente', 'material opcional barra'];
function esServicioExtraRelevante(nombre) {
  const n = normalizarTexto(nombre);
  return !SERVICIOS_EXTRA_EXCLUIR.some(ex => n.indexOf(ex) !== -1);
}
// La tabla "servicios" solo guarda UNA fecha por línea (la de entrega del
// proyecto — así la escribe el sync en OrumCentral.gs), pero varios tipos de
// servicio en realidad corresponden a otro día del proyecto. Corregido según
// lo pedido explícitamente por el usuario, usando entrega_fecha/recogida_fecha
// del propio proyecto:
//  - MONTAJE (no DESMONTAJE)  → día de entrega
//  - DESMONTAJE               → día de recogida
//  - DOMINGO/FESTIVO          → el que de los dos (entrega o recogida) caiga
//                               en domingo O en la lista FESTIVOS_SET (fija +
//                               Jueves/Viernes Santo calculados). Si ninguno
//                               coincide, se deja en el día de entrega.
//  - DESPLAZAMIENTO           → sale EN AMBOS días (entrega y recogida, si
//                               son distintos) para que no se olvide en
//                               ninguno de los dos viajes.
//  - cualquier otro (nocturno, material...) → se queda en el día de entrega
//    tal cual venía — no hay forma de saber a qué noche concreta se refiere.
// Devuelve un array de fechas (normalmente 1, dos para desplazamiento).
function fechasEfectivasServicio(servicioNombre, proyecto, fechaOriginal) {
  const n = normalizarTexto(servicioNombre);
  const entrega = parsearFechaDDMMYYYY(proyecto.entrega_fecha) || fechaOriginal;
  const recogida = parsearFechaDDMMYYYY(proyecto.recogida_fecha);

  if (n.indexOf('desmontaje') !== -1) return [recogida || entrega];
  if (n.indexOf('montaje') !== -1) return [entrega];
  if (n.indexOf('desplaz') !== -1) {
    const out = entrega ? [entrega] : [];
    if (recogida && (!entrega || recogida.getTime() !== entrega.getTime())) out.push(recogida);
    return out.length ? out : [fechaOriginal];
  }
  if (n.indexOf('doming') !== -1 || n.indexOf('festivo') !== -1) {
    if (entrega && (entrega.getDay() === 0 || esFechaFestiva(entrega))) return [entrega];
    if (recogida && (recogida.getDay() === 0 || esFechaFestiva(recogida))) return [recogida];
    return [entrega];
  }
  return [fechaOriginal || entrega];
}
async function construirServiciosExtra() {
  const [serviciosResp, proyectosResp] = await Promise.all([
    llamarOrumCentral('servicios'),
    llamarOrumCentral('proyectos')
  ]);
  // Solo fase confirmada: fuera cancelados y fuera todavía-en-comercial
  // (Pending/Concept/Inquiry — mismo criterio "todavía sin decidir" que ya
  // usan Financiero y Presupuestos, ESTADOS_PIPELINE_NOMBRE).
  const proyectos = (proyectosResp.data || []).filter(p =>
    p.cancelado !== 'SI' && !ESTADOS_PIPELINE_NOMBRE.includes(normalizarTexto(p.estado))
  );
  const proyectoPorId = {};
  proyectos.forEach(p => { proyectoPorId[String(p.id)] = p; });

  const hoy = inicioDelDia(new Date());
  const hoyMs = hoy.getTime();
  const limiteMs = hoyMs + 15 * 86400000;

  const items = [];
  (serviciosResp.data || []).forEach(s => {
    if (!esServicioExtraRelevante(s.servicio)) return;
    const proyecto = proyectoPorId[String(s.proyecto_id)] || {};
    const fechaOriginal = parsearFechaDDMMYYYY(s.fecha_entrega);
    const fechas = fechasEfectivasServicio(s.servicio, proyecto, fechaOriginal);
    fechas.forEach(fecha => {
      if (!fecha) return;
      const fechaDia = inicioDelDia(fecha);
      const fechaMs = fechaDia.getTime();
      if (fechaMs < hoyMs || fechaMs > limiteMs) return;
      items.push({
        fecha_ms: fechaMs, fecha_iso: fechaDia.toISOString().slice(0, 10),
        proyecto_id: s.proyecto_id, subproyecto_id: proyecto.subproyecto_id || null, proyecto_numero: s.numero || proyecto.numero || null,
        proyecto_nombre: proyecto.nombre || '', cliente: proyecto.cliente || '', comercial: proyecto.comercial || '',
        estado: proyecto.estado || '', localizacion: proyecto.localizacion || '', google_maps_url: proyecto.google_maps_url || '',
        entrega_hora: proyecto.entrega_hora || '', recogida_fecha: proyecto.recogida_fecha || '', recogida_hora: proyecto.recogida_hora || '',
        servicio: s.servicio || 'Sin especificar', cantidad: s.cantidad, importe: s.importe
      });
    });
  });
  items.sort((a, b) => a.fecha_ms - b.fecha_ms || String(a.cliente).localeCompare(String(b.cliente)));

  // Agrupado día → proyecto: si un proyecto tiene varios servicios extra el
  // mismo día (p.ej. NOCTURNO + DOMINGO/FESTIVO + DESPLAZAMIENTO), sale en
  // una sola tarjeta con varios badges, no una tarjeta por servicio.
  const porDiaMap = {};
  items.forEach(it => {
    if (!porDiaMap[it.fecha_iso]) {
      porDiaMap[it.fecha_iso] = { fecha_iso: it.fecha_iso, dias_desde_hoy: Math.round((it.fecha_ms - hoyMs) / 86400000), proyectos: {} };
    }
    const dia = porDiaMap[it.fecha_iso];
    const clave = String(it.proyecto_id);
    if (!dia.proyectos[clave]) {
      dia.proyectos[clave] = {
        proyecto_id: it.proyecto_id, subproyecto_id: it.subproyecto_id, proyecto_numero: it.proyecto_numero, proyecto_nombre: it.proyecto_nombre,
        cliente: it.cliente, comercial: it.comercial, estado: it.estado, localizacion: it.localizacion,
        google_maps_url: it.google_maps_url, entrega_hora: it.entrega_hora, recogida_fecha: it.recogida_fecha, recogida_hora: it.recogida_hora,
        servicios: []
      };
    }
    dia.proyectos[clave].servicios.push({ servicio: it.servicio, cantidad: it.cantidad, importe: it.importe });
  });
  const porDia = Object.keys(porDiaMap).sort().map(k => {
    const d = porDiaMap[k];
    const proyectos = Object.keys(d.proyectos).map(pk => d.proyectos[pk])
      .sort((a, b) => String(a.cliente).localeCompare(String(b.cliente)));
    return { fecha_iso: d.fecha_iso, dias_desde_hoy: d.dias_desde_hoy, proyectos };
  });
  const tipos = [...new Set(items.map(it => it.servicio))].sort();

  // Alerta: entrega o recogida que cae en domingo/festivo pero el proyecto
  // NO tiene ningún servicio "Domingo/Festivo" dado de alta — para pillar el
  // despiste antes de que llegue el día (pedido explícito del usuario).
  const proyectoIdsConDomingoFestivo = new Set();
  (serviciosResp.data || []).forEach(s => {
    const n = normalizarTexto(s.servicio);
    if (n.indexOf('doming') !== -1 || n.indexOf('festivo') !== -1) proyectoIdsConDomingoFestivo.add(String(s.proyecto_id));
  });
  const alertas = [];
  proyectos.forEach(p => {
    [['entrega', p.entrega_fecha], ['recogida', p.recogida_fecha]].forEach(([tipoFecha, fechaStr]) => {
      const fecha = parsearFechaDDMMYYYY(fechaStr);
      if (!fecha) return;
      const fechaDia = inicioDelDia(fecha);
      const fechaMs = fechaDia.getTime();
      if (fechaMs < hoyMs || fechaMs > limiteMs) return;
      const esDomingo = fechaDia.getDay() === 0;
      const esFestivo = esFechaFestiva(fechaDia);
      if (!esDomingo && !esFestivo) return;
      if (proyectoIdsConDomingoFestivo.has(String(p.id))) return; // ya contemplado
      alertas.push({
        proyecto_id: p.id, proyecto_numero: p.numero, cliente: p.cliente,
        tipo_fecha: tipoFecha, fecha_iso: fechaAIso_(fechaDia), motivo: esDomingo ? 'domingo' : 'festivo'
      });
    });
  });
  alertas.sort((a, b) => a.fecha_iso.localeCompare(b.fecha_iso));

  // ultima_actualizacion real (de la tabla "proyectos" en Supabase) — antes
  // esta pantalla no lo devolvía y el reloj "Actualizado" de arriba se
  // quedaba con la hora de la última página que sí lo pintaba, dando la
  // falsa impresión de que los datos estaban desactualizados.
  return { ok: true, total: items.length, tipos, por_dia: porDia, alertas, ultima_actualizacion: proyectosResp.ultima_actualizacion || null };
}

app.get('/api/logistica/servicios-extra', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    res.json(await construirServiciosExtra());
  } catch (err) {
    console.error('Error en /api/logistica/servicios-extra:', err);
    res.status(500).json({ error: 'Error al construir servicios extra: ' + err.message });
  }
});

app.get('/sync-status', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sync-status.html'));
});

// ================================================================
// RUTAS — endpoints
// ================================================================

app.get('/api/rutas', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const { desde, hasta } = req.query;
    // Antes: llamaba a Apps Script en directo (10+ s). Ahora: Supabase,
    // con las asignaciones/paradas manuales ya sincronizadas en tiempo
    // real (ver parche de rutasSetAsignacion/rutasAddParadaManual/etc.
    // en OrumCentral.gs), así que no hay pérdida de frescura.
    const data = await llamarOrumCentralSupabase('rutas', { desde, hasta });
    res.json(data);
  } catch (err) {
    console.error('Error en /api/rutas:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rutas/manual', async (req, res) => {
  if (req.body.clientToken !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const usuario = req.session.usuario ? (req.session.usuario.nombre || req.session.usuario.usuario) : (req.body.usuario || 'Logistica');
    // Antes iba al Apps Script "ORUM CENTRAL" (hoja + copia a Supabase).
    // Ahora directo a Supabase, en cola por parada para que dos clics
    // seguidos no se pisen.
    const b = req.body || {};
    const action = b.action || 'set_asignacion';
    // Vehículos marcados como no disponibles (Vehículos → No disponibles): no se
    // les puede añadir ninguna parada ese día.
    if (['set_asignacion', 'add_manual', 'update_manual'].includes(action) && b.vehiculo) {
      let previa = null;
      const claveP = action === 'set_asignacion' ? b.clave : action === 'update_manual' ? 'MAN_' + b.id : null;
      if (claveP) {
        const { data: fila } = await supabase.from('rutas_paradas').select('vehiculo,fecha').eq('clave', String(claveP)).maybeSingle();
        previa = fila;
      }
      const fecha = b.fecha || (previa && previa.fecha);
      await vehiculosModulo.comprobarDisponibles(b.vehiculo, fecha, previa && previa.vehiculo, previa && previa.fecha);
    }
    let data;
    if (action === 'set_asignacion') {
      await enColaRutas('asig_' + b.clave, () => rutasGuardado.setAsignacion(b));
      data = { ok: true };
    } else if (action === 'add_manual') {
      data = { ok: true, id: await rutasGuardado.addManual(b, usuario) };
    } else if (action === 'update_manual') {
      await enColaRutas('asig_MAN_' + b.id, () => rutasGuardado.updateManual(b));
      data = { ok: true };
    } else if (action === 'del_manual') {
      await enColaRutas('asig_MAN_' + b.id, () => rutasGuardado.delManual(b.id));
      data = { ok: true };
    } else {
      return res.status(400).json({ error: 'Accion no reconocida: ' + action });
    }
    logHistorialRutas(usuario, req.body.action || 'set_asignacion', {
      clave: req.body.clave, id: req.body.id, proyecto_id: req.body.proyecto_id, tipo: req.body.tipo,
      fecha: req.body.fecha, vehiculo: req.body.vehiculo, vuelta: req.body.vuelta, notas: req.body.notas,
      descripcion: req.body.descripcion, direccion: req.body.direccion, numero: req.body.numero
    });
    // Vehículo, orden, notas o paradas manuales: las demás pantallas recargan las paradas.
    if (!data || !data.error) emitirRutas('paradas', {}, req.body.cid);
    res.json(data);
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('Error en /api/rutas/manual:', err);
    res.status(500).json({ error: err.message });
  }
});

// El backup "RUTA HOY" ya no es una hoja de Google: rutas.html descarga un
// archivo con las rutas de los próximos 7 días (generarBackupHoy). Esta ruta
// solo apunta en el historial que se descargó.
app.post('/api/rutas/backup-hoy', async (req, res) => {
  if (req.body.clientToken !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const usuario = req.session.usuario ? (req.session.usuario.nombre || req.session.usuario.usuario) : (req.body.usuario || 'Logistica');
  logHistorialRutas(usuario, 'generar_backup_hoy', { fecha: req.body.fecha || '' });
  res.json({ ok: true });
});

// ── TIEMPO REAL: aviso a todas las pantallas de Rutas abiertas ──
// Server-Sent Events: cada pantalla mantiene abierta GET /api/rutas/eventos
// y el servidor le manda una línea cada vez que alguien guarda algo. No se
// consulta nada mientras tanto (ni Supabase, ni Google, ni Rentman).
// "cid" identifica a la pantalla que hizo el cambio, para que no se aplique
// a sí misma su propio aviso. Vale con memoria local porque hay una sola
// instancia del servidor en Railway.
const CLIENTES_EVENTOS_RUTAS = new Set();
function emitirRutas(tipo, datos, cid) {
  const linea = 'data: ' + JSON.stringify({ tipo, datos: datos || {}, cid: cid || '' }) + '\n\n';
  CLIENTES_EVENTOS_RUTAS.forEach(cliente => { try { cliente.write(linea); } catch (e) {} });
}
// Latido: los proxies cortan las conexiones que pasan mucho rato en silencio.
setInterval(() => {
  CLIENTES_EVENTOS_RUTAS.forEach(cliente => { try { cliente.write(': latido\n\n'); } catch (e) {} });
}, 25000).unref();

app.get('/api/rutas/eventos', (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  CLIENTES_EVENTOS_RUTAS.add(res);
  req.on('close', () => CLIENTES_EVENTOS_RUTAS.delete(res));
});

// ── Conductores, estado de ruta y estado de parada: Supabase es la fuente ──
// Hasta oct 2026 la pantalla leía y escribía estos tres datos en la hoja
// "RUTA ORUM 2026" (Apps Script) y el script los copiaba a Supabase. Esa
// copia perdía cambios: dos clics seguidos sobre el mismo vehículo se
// ejecutaban en paralelo en Google, dejaban filas duplicadas en la hoja y
// llegaban a Supabase en orden inverso. Ahora server.js escribe en Supabase
// directamente, la pantalla lee de Supabase, y la hoja de Google se sigue
// actualizando como copia de seguridad.

// Cola por dato: las escrituras sobre un mismo vehículo+vuelta+día (o una
// misma parada) se ejecutan de una en una y en orden de llegada, para que un
// guardado viejo todavía en curso no pise a uno más nuevo.
const COLAS_RUTAS = new Map();
function enColaRutas(clave, tarea) {
  const previa = COLAS_RUTAS.get(clave) || Promise.resolve();
  const actual = previa.catch(() => {}).then(tarea);
  COLAS_RUTAS.set(clave, actual);
  actual.catch(() => {}).finally(() => { if (COLAS_RUTAS.get(clave) === actual) COLAS_RUTAS.delete(clave); });
  return actual;
}

// La lista de choferes (nombres que salen al asignar conductores) vive en
// rutas_config (antes, pestaña CONFIG de la hoja de Google). Cambia muy
// poco, así que se guarda en memoria un rato.
let CACHE_CHOFERES = { lista: null, timestamp: 0 };
const CACHE_CHOFERES_TTL_MS = 10 * 60 * 1000;
async function obtenerChoferes() {
  if (CACHE_CHOFERES.lista && (Date.now() - CACHE_CHOFERES.timestamp) < CACHE_CHOFERES_TTL_MS) return CACHE_CHOFERES.lista;
  try {
    CACHE_CHOFERES = { lista: await rutasGuardado.getChoferes(), timestamp: Date.now() };
  } catch (err) {
    console.error('No se pudo leer la lista de choferes:', err.message);
  }
  // Si falla se sirve la última lista conocida; si no hay ninguna, el
  // frontend usa la suya por defecto.
  return CACHE_CHOFERES.lista || [];
}

function usuarioRutas(req) {
  return req.session.usuario ? (req.session.usuario.nombre || req.session.usuario.usuario) : (req.body.usuario || 'Logistica');
}

// ── CONDUCTORES: asignación por vehículo+vuelta+día ──
// GET /api/rutas/conductores?desde=2026-07-13&hasta=2026-07-13
app.get('/api/rutas/conductores', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const { desde, hasta } = req.query;
    const [data, choferes] = await Promise.all([obtenerConductores(desde, hasta), obtenerChoferes()]);
    // Quién está de vacaciones o de descanso cada día (Bolsa de horas), para no
    // planificarlo. Si falla, Rutas funciona igual sin el aviso.
    let ausencias = {};
    try { ausencias = await calendarioModulo.ausenciasRutas(desde, hasta, choferes); } catch (e) { console.error('[Rutas] Ausencias:', e.message); }
    // Igual con los vehículos en el taller, averiados… (Vehículos → No disponibles)
    let vehiculos_no_disponibles = {};
    try { vehiculos_no_disponibles = await vehiculosModulo.noDisponiblesRutas(desde, hasta); } catch (e) { console.error('[Rutas] Vehículos no disponibles:', e.message); }
    res.json({ ok: true, asignaciones: data.asignaciones, choferes, ausencias, vehiculos_no_disponibles });
  } catch (err) {
    console.error('Error en GET /api/rutas/conductores:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rutas/conductores — set_conductores o set_choferes
app.post('/api/rutas/conductores', async (req, res) => {
  if (req.body.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const { action, token, cid, ...resto } = req.body;
    if (action !== 'set_conductores' && action !== 'set_choferes') {
      return res.status(400).json({ error: 'Accion no reconocida' });
    }
    const usuarioLog = resto.usuario || usuarioRutas(req);
    if (action === 'set_choferes') {
      CACHE_CHOFERES = { lista: await rutasGuardado.setChoferes(resto.choferes), timestamp: Date.now() };
      emitirRutas('choferes', { choferes: CACHE_CHOFERES.lista }, cid);
    } else {
      const fecha = resto.fecha, vehiculo = resto.vehiculo, vuelta = parseInt(resto.vuelta) || 1;
      if (!fecha || !vehiculo) return res.status(400).json({ error: 'Faltan datos' });
      const conductores = resto.conductores || [];
      // Quién conduce (solo si va más de uno y está en la lista): Rutas guarda
      // la lista en orden alfabético, así que no vale "el primero". Lo usa el
      // módulo Vehículos (uso y ranking de conductores).
      let conductor = conductores.length > 1 && conductores.includes(resto.conductor) ? resto.conductor : null;
      await enColaRutas('cond_' + fecha + '_' + vehiculo + '_' + vuelta, async () => {
        // Una pestaña de Rutas abierta desde antes de este cambio no manda
        // "conductor": se conserva el que hubiera si sigue en la lista.
        if (!('conductor' in resto) && conductores.length > 1) {
          const { data: previa } = await supabase.from('rutas_conductores').select('conductor').eq('fecha', fecha).eq('vehiculo', vehiculo).eq('vuelta', vuelta).maybeSingle();
          if (previa && conductores.includes(previa.conductor)) conductor = previa.conductor;
        }
        const { error } = await supabase.from('rutas_conductores').upsert(
          { fecha, vehiculo, vuelta, conductores, conductor, updated: new Date().toISOString() },
          { onConflict: 'fecha,vehiculo,vuelta' });
        if (error) throw error;
        emitirRutas('conductores', { fecha, vehiculo, vuelta, conductores, conductor }, cid);
      });
    }
    logHistorialRutas(usuarioLog, action, resto);
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/rutas/conductores:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── ESTADO DE VEHÍCULO: EN RUTA / FINALIZADO por vehiculo+vuelta+día ──
// GET /api/rutas/estado-vehiculos?desde=2026-07-13&hasta=2026-07-13
app.get('/api/rutas/estado-vehiculos', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const { desde, hasta } = req.query;
    res.json(await obtenerEstadoVehiculos(desde, hasta));
  } catch (err) {
    console.error('Error en GET /api/rutas/estado-vehiculos:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rutas/estado-vehiculos — el frontend solo lo llama con un PIN de rol logistica
app.post('/api/rutas/estado-vehiculos', async (req, res) => {
  if (req.body.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const usuario = usuarioRutas(req);
    const fecha = req.body.fecha, vehiculo = req.body.vehiculo, vuelta = parseInt(req.body.vuelta) || 1;
    const estado = req.body.estado || '';
    if (!fecha || !vehiculo) return res.status(400).json({ error: 'Faltan datos' });
    await enColaRutas('estveh_' + fecha + '_' + vehiculo + '_' + vuelta, async () => {
      const { error } = await supabase.from('rutas_estado_vehiculos').upsert(
        { fecha, vehiculo, vuelta, estado: estado || null, usuario, updated: new Date().toISOString() },
        { onConflict: 'fecha,vehiculo,vuelta' });
      if (error) throw error;
      emitirRutas('estado_vehiculo', { fecha, vehiculo, vuelta, estado }, req.body.cid);
    });
    logHistorialRutas(usuario, 'set_estado_vehiculo', { fecha, vehiculo, vuelta, estado });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/rutas/estado-vehiculos:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── ESTADOS DE PARADA: preparado / cargado / incidencia ──
// Tabla propia (rutas_estados_parada, ver sql/rutas_estados_parada.sql).
app.get('/api/rutas/estados-parada', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    // completado* = el conductor dio la parada por hecha (sql/preparacion_zona.sql). Hasta
    // que se ejecute ese SQL las columnas no existen: se leen las de siempre.
    let data;
    try { data = await selectAll('rutas_estados_parada', 'clave,preparado,cargado,incidencia,incidencia_texto,usuario,completado,completado_en,completado_por'); }
    catch (e) { data = await selectAll('rutas_estados_parada', 'clave,preparado,cargado,incidencia,incidencia_texto,usuario'); }
    res.json({ ok: true, estados: data });
  } catch (err) {
    console.error('Error en GET /api/rutas/estados-parada:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── HISTORIAL DE CAMBIOS — solo lectura, usado por la pestaña "Historial" (Sergio) ──
app.get('/api/rutas/historial', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    res.json({ ok: true, historial: await rutasGuardado.getHistorial(req.query.limit) });
  } catch (err) {
    console.error('Error en GET /api/rutas/historial:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rutas/estados-parada', async (req, res) => {
  if (req.body.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const usuario = usuarioRutas(req);
    const clave = req.body.clave;
    if (!clave) return res.status(400).json({ error: 'Faltan datos' });
    const estado = {
      preparado: !!req.body.preparado, cargado: !!req.body.cargado, incidencia: !!req.body.incidencia,
      incidencia_texto: req.body.incidencia_texto || ''
    };
    await enColaRutas('estpar_' + clave, async () => {
      const { error } = await supabase.from('rutas_estados_parada').upsert(
        { clave, ...estado, incidencia_texto: estado.incidencia_texto || null, usuario, updated_raw: new Date().toISOString() });
      if (error) throw error;
      emitirRutas('estado_parada', { clave, ...estado }, req.body.cid);
    });
    logHistorialRutas(usuario, 'set_estado_parada', { clave, ...estado });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/rutas/estados-parada:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── TRANSPALÉ: paradas que necesitan llevar transpalé ──
// Tabla rutas_transpale (ver sql/rutas_transpale.sql). La clave de las paradas de proyecto es
// "<proyecto_id>_ENTREGA" / "<proyecto_id>_RECOGIDA", sin fecha, para que la marca no se pierda
// si el proyecto cambia de día. Marcar la ENTREGA marca también la RECOGIDA del mismo proyecto
// (si hizo falta para descargar, hará falta para cargar); esa marca automática se quita sola al
// desmarcar la entrega, salvo que alguien la hubiera tocado a mano en la recogida.
app.get('/api/rutas/transpale', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const data = await selectAll('rutas_transpale', 'clave,transpale,auto', q => q.eq('transpale', true));
    res.json({ ok: true, transpale: data });
  } catch (err) {
    console.error('Error en GET /api/rutas/transpale:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rutas/transpale — el frontend solo lo llama con un PIN de rol logistica
app.post('/api/rutas/transpale', async (req, res) => {
  if (req.body.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const usuario = usuarioRutas(req);
    const clave = String(req.body.clave || '');
    const valor = !!req.body.valor;
    if (!clave) return res.status(400).json({ error: 'Faltan datos' });
    const ahora = new Date().toISOString();
    const filas = [{ clave, transpale: valor, auto: false, usuario, updated_raw: ahora }];

    const entrega = clave.match(/^(\d+)_ENTREGA$/);
    if (entrega) {
      const claveRecogida = entrega[1] + '_RECOGIDA';
      const { data: previa, error: errPrevia } = await supabase.from('rutas_transpale').select('transpale,auto').eq('clave', claveRecogida).maybeSingle();
      if (errPrevia) throw errPrevia;
      const marcadaAMano = previa && previa.transpale && !previa.auto;
      if (valor && !marcadaAMano) filas.push({ clave: claveRecogida, transpale: true, auto: true, usuario, updated_raw: ahora });
      if (!valor && previa && previa.transpale && previa.auto) filas.push({ clave: claveRecogida, transpale: false, auto: false, usuario, updated_raw: ahora });
    }

    const { error } = await supabase.from('rutas_transpale').upsert(filas);
    if (error) throw error;
    const cambios = filas.map(f => ({ clave: f.clave, transpale: f.transpale, auto: f.auto }));
    emitirRutas('transpale', { filas: cambios }, req.body.cid);
    logHistorialRutas(usuario, 'set_transpale', { clave, valor, recogida_automatica: filas.length > 1 });
    res.json({ ok: true, filas: cambios });
  } catch (err) {
    console.error('Error en POST /api/rutas/transpale:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── CHECKS DE ÁREA: parada asignada a Office / Lavandería ──
// Tabla rutas_checks_area en Supabase (ver sql/rutas_checks_area.sql).
app.get('/api/rutas/checks-area', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const data = await selectAll('rutas_checks_area', 'clave,office,lavanderia');
    res.json({ ok: true, checks: data });
  } catch (err) {
    console.error('Error en GET /api/rutas/checks-area:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rutas/checks-area — el frontend solo lo llama con un PIN de rol logistica
app.post('/api/rutas/checks-area', async (req, res) => {
  if (req.body.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const usuario = req.session.usuario ? (req.session.usuario.nombre || req.session.usuario.usuario) : (req.body.usuario || 'Logistica');
    const { clave, campo } = req.body;
    const valor = !!req.body.valor;
    if (!clave || (campo !== 'office' && campo !== 'lavanderia')) return res.status(400).json({ error: 'Faltan datos' });
    // Solo se envía la columna que cambia: el upsert no toca la otra casilla.
    const { error } = await supabase.from('rutas_checks_area').upsert({
      clave, [campo]: valor, usuario, updated_raw: new Date().toISOString()
    });
    if (error) throw error;
    emitirRutas('check_area', { clave, campo, valor }, req.body.cid);
    logHistorialRutas(usuario, 'set_check_area', { clave, campo, valor });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/rutas/checks-area:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── MATERIAL DE UN PROYECTO (para el detalle en Rutas) ──
// GET /api/rutas/material?proyecto_id=1234
app.get('/api/rutas/material', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const proyectoId = String(req.query.proyecto_id || '');
    if (!proyectoId) return res.status(400).json({ error: 'Falta proyecto_id' });
    // Antes: traía las 11.000+ filas de Equipment enteras y filtraba en
    // memoria. Ahora: consulta indexada por proyecto_id directo en Supabase.
    const equipment = await obtenerMaterialDeProyecto(proyectoId, String(req.query.clave || ''));
    res.json({ ok: true, material: equipment });
  } catch (err) {
    console.error('Error en GET /api/rutas/material:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── ESTADO DE PAGO + SERVICIOS EXTRA por proyecto (App de Rutas) ──
// Pedido por el usuario (11 sep 2026): que Leo, al organizar la ruta, vea
// si el proyecto está pagado antes de sacarlo de almacén, y si tiene
// servicios extra de personal contratados (montaje, desplazamiento,
// domingo/festivo...).
// Semáforo (mismo criterio que /api/financiero):
//   rojo     → no hay factura emitida (PNC: nada confirmado en Caja)
//   amarillo → factura emitida pero no cobrada del todo (PNC: confirmado parcial)
//   verde    → factura emitida y cobrada del todo (PNC: importe esperado ya confirmado en Caja)
//   azul     → cliente con crédito, sin pasar su límite (no cobrado aún)
//   morado   → cliente con crédito que debe más que su límite (no cobrado aún)
// Dic 2026: el azul ya no usa una lista fija. Sergio elige en Configuración →
// Clientes con crédito a quién y con qué límite (lib/clientesCredito.js). Un proyecto
// de esos clientes que aún no está cobrado sale AZUL si lo que debe el cliente
// (facturas pendientes) no pasa del límite y MORADO si lo pasa. Cobrado → verde.
const clientesCredito = require('./lib/clientesCredito');
const clientesCreditoModulo = clientesCredito.registrar(app, { supabase, requiereLogin, llamarOrumCentral });
app.get('/api/rutas/estado-pago', async (req, res) => {
  if (req.query.token !== 'ORUMx2026RutasPublic' && !req.session.usuario) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    const [proyectosResp, facturasResp, cajaResp, serviciosResp, equipmentResp] = await Promise.all([
      llamarOrumCentral('proyectos'),
      llamarOrumCentral('facturas'),
      llamarOrumCentral('caja'),
      llamarOrumCentral('servicios'),
      llamarOrumCentral('equipment')
    ]);
    const creditos = await clientesCreditoModulo.leer();
    const deudas = clientesCredito.deudaPorCliente(facturasResp.data);
    // Proyectos con material de Lavandería / Office (mismas familias que
    // Preparación): la app de Rutas solo deja marcar la casilla de un área
    // si el proyecto lleva material suyo. Las líneas sin familia no cuentan.
    const equipmentConFamilia = (equipmentResp.data || []).filter(e => e.familia);
    const idsLavanderia = new Set(equipmentConFamilia.filter(e => familiaPerteneceA(e.familia, FAMILIAS_LAVANDERIA)).map(e => String(e.proyecto_id)));
    const idsOffice = new Set(equipmentConFamilia.filter(e => familiaPerteneceA(e.familia, FAMILIAS_OFFICE)).map(e => String(e.proyecto_id)));
    // Las casillas de Office / Lavandería de Rutas se ponen verdes solas cuando
    // esa zona tiene todo marcado en Preparación (ya no se marcan a mano).
    const preparadas = await zonasPreparadas(equipmentConFamilia);
    const proyectos = (proyectosResp.data || []).filter(p => p.cancelado !== 'SI');
    const facturas = facturasResp.data || [];
    const ncConfirmaciones = cajaResp.nc_confirmaciones || [];
    const servicios = serviciosResp.data || [];

    const facturasPorProyectoId = {};
    facturas.forEach(f => {
      const pid = String(f.proyecto_id);
      if (!facturasPorProyectoId[pid]) facturasPorProyectoId[pid] = [];
      facturasPorProyectoId[pid].push(f);
    });
    // Solo cuenta lo que Contabilidad ya confirmó como recibido en Caja
    // (caja_nc_confirmaciones), no el formulario en bruto de cobro.
    const ncConfirmadoPorNumero = {};
    ncConfirmaciones.forEach(c => {
      if (c.confirmado !== true && c.confirmado !== 'SI') return;
      const num = String(c.numero);
      ncConfirmadoPorNumero[num] = (ncConfirmadoPorNumero[num] || 0) + (parseFloat(c.importe) || 0);
    });
    const serviciosPorProyectoId = {};
    servicios.forEach(s => {
      if (!esServicioExtraRelevante(s.servicio)) return;
      const pid = String(s.proyecto_id);
      if (!serviciosPorProyectoId[pid]) serviciosPorProyectoId[pid] = [];
      serviciosPorProyectoId[pid].push({ servicio: s.servicio, cantidad: s.cantidad, importe: s.importe });
    });

    const resultado = {};
    proyectos.forEach(p => {
      const esPNC = p.es_abrebotellas === 'SI' || p.es_abrebotellas === true;
      let estadoPago, detallePago;
      if (esPNC) {
        const valorEsperado = parseFloat(p.valor) || 0;
        const confirmado = ncConfirmadoPorNumero[String(p.numero)] || 0;
        if (confirmado <= 0) estadoPago = 'rojo';
        else if (confirmado + 0.05 < valorEsperado) estadoPago = 'amarillo';
        else estadoPago = 'verde';
        detallePago = { es_pnc: true, valor_esperado: Math.round(valorEsperado * 100) / 100, confirmado_en_caja: Math.round(confirmado * 100) / 100 };
      } else {
        const facturasProyecto = facturasPorProyectoId[String(p.id)] || [];
        if (facturasProyecto.length === 0) {
          estadoPago = 'rojo';
          detallePago = { es_pnc: false, total_facturado: 0, pendiente_cobro: 0 };
        } else {
          const totalFacturado = facturasProyecto.reduce((s, f) => s + (parseFloat(f.importe_con_iva) || 0), 0);
          const pendiente = facturasProyecto.reduce((s, f) => s + (parseFloat(f.pendiente_cobro) || 0), 0);
          estadoPago = pendiente > 0.05 ? 'amarillo' : 'verde';
          detallePago = { es_pnc: false, total_facturado: Math.round(totalFacturado * 100) / 100, pendiente_cobro: Math.round(pendiente * 100) / 100 };
        }
      }
      // Cliente con crédito: lo que no está cobrado pasa a azul (dentro del límite) o morado (pasado)
      const credito = clientesCredito.estadoCredito(p.cliente, creditos, deudas);
      if (credito && estadoPago !== 'verde') {
        estadoPago = credito.color;
        detallePago = { ...detallePago, credito: true, limite_credito: credito.limite, deuda_cliente: credito.deuda };
      }
      const serviciosExtra = serviciosPorProyectoId[String(p.id)] || [];
      resultado[String(p.id)] = { estado_pago: estadoPago, detalle_pago: detallePago, servicios_extra: serviciosExtra, comercial: p.comercial || '',
        tiene_lavanderia: idsLavanderia.has(String(p.id)), tiene_office: idsOffice.has(String(p.id)),
        prep_lavanderia: !!(preparadas[String(p.id)] || {}).lavanderia, prep_office: !!(preparadas[String(p.id)] || {}).office,
        // Teléfono para la ruta: solo el de la persona de contacto del proyecto. Si no lo tiene no se
        // enseña ninguno (a propósito no se usa el general del cliente): así se ve que falta y se le
        // reclama al comercial que lo pida.
        telefono: p.contacto_telefono || '',
        telefono_nombre: p.contacto_telefono ? (p.contacto_nombre || '') : '' };
    });

    res.json({ ok: true, estado_pago: resultado });
  } catch (err) {
    console.error('Error en GET /api/rutas/estado-pago:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── ESTADÍSTICAS DE RUTAS & CONDUCTORES ──
// GET /api/rutas/estadisticas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
// Entregas/recogidas por conductor y por vehículo en un rango de fechas.
app.get('/api/rutas/estadisticas', requiereLogin, async (req, res) => {
  try {
    const { desde, hasta, nave } = req.query;
    const data = await obtenerEstadisticasRutas(desde || null, hasta || null, nave || null);
    res.json(data);
  } catch (err) {
    console.error('Error en GET /api/rutas/estadisticas:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── EVOLUCIÓN MENSUAL DE RUTAS (para la gráfica comparativa) ──
// Cada semana cuenta entera en el mes que tenga más días de esa semana -
// misma regla que usa el Informe Mensual, para que "mes" signifique lo
// mismo en todo el panel.
app.get('/api/rutas/evolucion-mensual', requiereLogin, async (req, res) => {
  try {
    const paradas = await obtenerParadasParaEvolucion();
    const porMes = {};
    paradas.forEach(r => {
      if (!r.fecha) return;
      const [y, m, d] = r.fecha.split('-').map(Number);
      const fecha = new Date(y, m - 1, d);
      const lunes = lunesDeLaSemana(fecha);
      const pertenece = mesConMasDias(lunes);
      const key = pertenece.anio + '-' + String(pertenece.mes).padStart(2, '0');
      if (!porMes[key]) porMes[key] = { anio: pertenece.anio, mes: pertenece.mes, entregas: 0, recogidas: 0, total: 0 };
      porMes[key].total++;
      if (r.tipo === 'ENTREGA') porMes[key].entregas++;
      else if (r.tipo === 'RECOGIDA') porMes[key].recogidas++;
    });
    const MESES_ES = ['', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const meses = Object.keys(porMes).sort().map(k => {
      const m = porMes[k];
      return { label: MESES_ES[m.mes] + ' ' + m.anio, anio: m.anio, mes: m.mes, entregas: m.entregas, recogidas: m.recogidas, total: m.total };
    });
    res.json({ ok: true, meses });
  } catch (err) {
    console.error('Error en GET /api/rutas/evolucion-mensual:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── ESTADÍSTICAS DE MATERIAL ──
// Más/menos alquilado, lo que más ingresa por artículo/familia, y roturas.
app.get('/api/material/estadisticas', requiereLogin, async (req, res) => {
  try {
    const data = await obtenerEstadisticasMaterial();
    res.json(data);
  } catch (err) {
    console.error('Error en GET /api/material/estadisticas:', err);
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// FACTURAS PROVEEDORES
// ================================================================

// El Apps Script de facturas ya solo se usa para Google Drive (listar la
// carpeta de PDFs y descargar cada PDF al sincronizar). Listado, reparto,
// campos editables, historial y errores están en Supabase desde oct 2026
// (lib/facturasProveedoresDatos.js) - antes cada pantalla esperaba a la Sheet.
const APPS_SCRIPT_FACTURAS_URL = process.env.APPS_SCRIPT_FACTURAS_URL || 'PEGA_AQUI_LA_URL_DEL_SCRIPT_DE_FACTURAS';
const APPS_SCRIPT_FACTURAS_TOKEN = 'ORUMx2026#Facturas$Sync';
const facturasDatos = require('./lib/facturasProveedoresDatos').crearDatos(supabase);
// Los PDF/fotos de las facturas viven en Supabase Storage (lib/facturasArchivos.js)
const facturasArchivos = require('./lib/facturasArchivos').crearArchivos(supabase);
// Descarga un PDF de Google Drive (solo para los que aún no se han copiado a
// Supabase - copiar-pdfs-drive - y como respaldo del volcado a Holded).
async function descargarPdfDrive(fileId) {
  const params = new URLSearchParams({ token: APPS_SCRIPT_FACTURAS_TOKEN, action: 'descargarArchivo', fileId });
  const resp = await fetch(`${APPS_SCRIPT_FACTURAS_URL}?${params.toString()}`);
  const texto = await resp.text();
  try { return JSON.parse(texto); } catch (e) { throw new Error('Drive/Apps Script no respondió bien'); }
}
// Archivo de una factura: primero Supabase; si no está, Drive (facturas antiguas sin copiar).
async function archivoFactura(fileId) {
  const a = await facturasArchivos.leer(fileId);
  if (a) return a;
  if (String(fileId).startsWith('SUP_')) throw new Error('El archivo de esta factura no está en Supabase');
  const d = await descargarPdfDrive(fileId);
  if (d.error || !d.base64) throw new Error('Drive: ' + (d.error || 'sin contenido'));
  return { base64: d.base64, mime: 'application/pdf', nombreArchivo: d.nombreArchivo };
}

// ACTUALIZADO (5 oct 2026): la lectura de cada PDF la hace ahora
// lib/lecturaFacturas.js UNA sola vez y la guarda completa en Supabase
// (facturas_proveedores: NIF, cuadro de IVA, retención, periodos...). Las
// filas de la Sheet (una por periodo, como desde el 15 sep) salen de esa
// lectura, y el volcado a Holded (lib/holdedCompras.js) también, sin volver
// a leer el PDF.
const lecturaFacturas = require('./lib/lecturaFacturas');

// NUEVO (6 oct 2026): duplicados. A veces el mismo PDF de factura está dos
// veces en la carpeta del proveedor con distinto nombre (p. ej. FENIE
// 2026081709183). Una factura es la misma si coinciden proveedor (carpeta),
// número y año; si ya está en la Sheet desde otro PDF, no se vuelve a cargar
// (contaría doble) ni se muestra como error. Mismo criterio que holdedCompras.
function anioFechaFactura(fecha) {
  const s = String(fecha || '');
  let m = s.match(/^(\d{4})-\d{2}-\d{2}/);
  if (m) return m[1];
  m = s.match(/\/(\d{4}|\d{2})\s*$/);
  if (m) return m[1].length === 2 ? '20' + m[1] : m[1];
  return null;
}
function claveFacturaProveedor(proveedor, numero, fecha) {
  // Los números largos llegan de la Sheet como número ("2026081709183.0").
  const n = String(numero ?? '').replace(/\.0+$/, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
  // (19 nov 2026) I/L→1 y O→0: la IA a veces lee «4061I7» donde pone «406117» (Q8 duplicada)
  const anio = anioFechaFactura(fecha);
  // Sin dígitos ("No visible") o de un solo carácter (tickets "1") no identifica nada.
  if (!/\d/.test(n) || n.length < 2 || !anio) return null;
  return `${String(proveedor || '').trim().toUpperCase()}|${n}|${anio}`;
}
// (20 nov 2026) Segunda clave SIN proveedor: número + fecha + total. Leo subió
// otra vez la 26/001694 de Cenachero; la IA leyó mal el NIF, el proveedor salió
// con otro nombre («… S.L.U.») y la clave con proveedor no la reconoció.
function fechaClave(fecha) {
  const s = String(fecha || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}`;
  return null;
}
function claveSinProveedor(numero, fecha, total) {
  const k = claveFacturaProveedor('', numero, fecha);
  const f = fechaClave(fecha), t = Math.abs(Number(total)); // abonos: en el listado van en negativo
  if (!k || !f || !isFinite(t) || !t) return null;
  const n = k.split('|')[1];
  if (n.length < 4) return null; // tickets «12», «105»: demasiado comunes
  return `#|${n}|${f}|${Math.round(t * 100)}`;
}
// clave → { fileId, nombreArchivo } de lo que ya está en FACTURAS_LOG.
function indiceFacturasSheet(facturas) {
  const indice = new Map();
  const porFile = new Map(); // total de cada factura (una línea por periodo)
  (facturas || []).forEach(f => {
    const clave = claveFacturaProveedor(f.proveedor, f.numeroFactura, f.fecha);
    if (clave && !indice.has(clave)) indice.set(clave, { fileId: String(f.fileId), nombreArchivo: f.nombreArchivo });
    const p = porFile.get(String(f.fileId)) || { f, total: 0 };
    p.total += Number(f.importeTotal) || 0;
    porFile.set(String(f.fileId), p);
  });
  porFile.forEach(({ f, total }, fileId) => {
    const k2 = claveSinProveedor(f.numeroFactura, f.fecha, total);
    if (k2 && !indice.has(k2)) indice.set(k2, { fileId, nombreArchivo: f.nombreArchivo, proveedor: f.proveedor });
  });
  return indice;
}
// Devuelve la fila ya cargada desde OTRO PDF de la que esta lectura es copia, o null.
function duplicadaEnSheet(lectura, indice) {
  if (!lectura || !indice) return null;
  const claves = [claveFacturaProveedor(lectura.proveedor, lectura.numero, lectura.fecha), claveSinProveedor(lectura.numero, lectura.fecha, lectura.total)];
  for (const clave of claves) {
    const existente = clave && indice.get(clave);
    if (existente && existente.fileId !== String(lectura.file_id)) return existente;
  }
  return null;
}
async function listadoFacturasSheet() {
  return facturasDatos.listado();
}

// ── SUBIR FACTURAS DESDE EL PANEL (oct 2026) ──
// Sustituye a la carpeta de Google Drive que se leía a las 6:00 (y con el
// botón "Actualizar facturas"): el PDF o la foto se sube aquí, se guarda en
// Supabase Storage, se lee con la IA en ese momento y aparece en el listado.
// Si no se elige proveedor, se toma el que ya tenga ese NIF en facturas
// anteriores o, si es nuevo, el nombre del emisor en mayúsculas.
const subidaFactura = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
async function proveedorPorNif(nif, fileIdExcluir) {
  if (!nif) return null;
  const { data } = await supabase.from('facturas_proveedores').select('proveedor').eq('nif', nif).neq('file_id', fileIdExcluir).not('proveedor', 'is', null);
  const cuenta = {};
  (data || []).forEach(r => { const p = String(r.proveedor || '').trim(); if (p) cuenta[p] = (cuenta[p] || 0) + 1; });
  const mejor = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0];
  return mejor ? mejor[0] : null;
}
// (20 nov 2026) Si el NIF no coincide (la IA puede leer mal una cifra), se
// busca un proveedor ya existente con el mismo nombre sin la forma jurídica:
// «BIOPLASTICOS CENACHERO S.L.U.» → «BIOPLASTICOS CENACHERO».
const nombreBaseProveedor = n => String(n || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\s,]+(S\.?\s?L\.?\s?U\.?|S\.?\s?L\.?|S\.?\s?A\.?\s?U\.?|S\.?\s?A\.?|S\.?\s?C\.?|C\.?\s?B\.?|SOCIEDAD LIMITADA|SOCIEDAD ANONIMA)\s*$/, '')
  .replace(/[^A-Z0-9]+/g, ' ').trim();
async function proveedorPorNombre(nombre) {
  const base = nombreBaseProveedor(nombre);
  if (base.length < 4) return null;
  const lista = await facturasDatos.proveedores();
  return lista.find(p => nombreBaseProveedor(p) === base) || null;
}
// Albaranes (3 dic 2026): se suben por el mismo sitio con tipo=albaran y quedan
// pendientes hasta cruzarlos con su factura. No cuentan como gasto. Ver lib/albaranes.js
const albaranesModulo = require('./lib/albaranes')(app, { supabase, requiereLogin, bloquearComercial, soloLecturaLogistica, facturasArchivos, lecturaFacturas, proveedorPorNif, proveedorPorNombre });
app.post('/api/facturas-proveedores/subir', requiereLogin, bloquearComercial, subidaFactura.single('archivo'), async (req, res) => {
  const archivo = req.file;
  if (!archivo) return res.status(400).json({ error: 'Falta el archivo' });
  let mime = archivo.mimetype === 'image/jpg' ? 'image/jpeg' : archivo.mimetype;
  if (/\.pdf$/i.test(archivo.originalname) && mime === 'application/octet-stream') mime = 'application/pdf';
  if (!facturasArchivos.MIMES[mime]) return res.status(400).json({ error: 'Tipo de archivo no admitido: sube un PDF o una foto (JPG, PNG o WebP)' });
  const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
  const nombreArchivo = archivo.originalname || 'factura';
  const base64 = archivo.buffer.toString('base64');
  const fileId = 'SUP_' + require('crypto').randomUUID();
  const elegido = String((req.body && req.body.proveedor) || '').trim();
  if (req.body && req.body.tipo === 'albaran') {
    try {
      const r = await albaranesModulo.subir({ base64, mime, nombreArchivo, proveedorElegido: elegido, usuario });
      return res.status(r.status).json(r.body);
    } catch (e) {
      console.error('Error subiendo albarán:', e);
      return res.status(422).json({ error: 'No se ha podido leer el albarán: ' + e.message });
    }
  }
  let lectura;
  try {
    lectura = await lecturaFacturas.leerYGuardar({ fileId, proveedor: elegido, nombreArchivo, base64, mime });
  } catch (e) {
    await facturasDatos.registrarErrores([{ fileId, proveedor: elegido, nombreArchivo, error: e.message }]).catch(() => {});
    return res.status(422).json({ error: 'No se ha podido leer la factura: ' + e.message });
  }
  try {
    let proveedor = elegido, proveedorNuevo = false;
    if (!proveedor) {
      proveedor = await proveedorPorNif(lectura.nif, fileId) || await proveedorPorNombre(lectura.emisor_nombre);
      if (!proveedor) { proveedor = String(lectura.emisor_nombre || 'SIN PROVEEDOR').trim().toUpperCase(); proveedorNuevo = true; }
      await supabase.from('facturas_proveedores').update({ proveedor }).eq('file_id', fileId);
      lectura = { ...lectura, proveedor };
    }
    // ¿Ya está cargada (otro PDF de la misma factura)? Entonces no se guarda nada.
    const original = duplicadaEnSheet(lectura, indiceFacturasSheet(await facturasDatos.listado()));
    if (original) {
      await supabase.from('facturas_proveedores').delete().eq('file_id', fileId);
      // Si la factura ya cargada no tiene archivo (p. ej. su PDF desapareció de
      // Drive antes de copiarlo), se le adjunta este en vez de descartarlo.
      if (!(await facturasArchivos.info(original.fileId))) {
        const anioOrig = lectura.fecha ? Number(String(lectura.fecha).slice(0, 4)) : null;
        await facturasArchivos.guardar({ fileId: original.fileId, nombreArchivo, mime, base64, proveedor, usuario, origen: 'panel', anio: anioOrig });
        return res.json({ ok: true, adjuntado: true, fileId: original.fileId, proveedor, lineas: 0, lectura: { numero: lectura.numero, fecha: lectura.fecha, total: lectura.total, confianza: lectura.confianza, emisor: lectura.emisor_nombre } });
      }
      return res.json({ ok: false, duplicada: true, proveedor, numero: lectura.numero, duplicadaDe: original.nombreArchivo });
    }
    const anio = lectura.fecha ? Number(String(lectura.fecha).slice(0, 4)) : null;
    await facturasArchivos.guardar({ fileId, nombreArchivo, mime, base64, proveedor, usuario, origen: 'panel', anio });
    const lineas = lecturaFacturas.lineasSheet(lectura);
    const r = await facturasDatos.guardarLineas({ fileId, proveedor, nombreArchivo, lineas });
    // Web del proveedor (para su logo), si la factura la trae y aún no la tenía
    if (lectura.emisor_web) supabase.from('proveedores_web').upsert({ proveedor, dominio: lectura.emisor_web }, { onConflict: 'proveedor', ignoreDuplicates: true }).then(() => {}, () => {});
    vehiculosModulo.sincronizarConfirmaciones();
    res.json({
      ok: true, fileId, proveedor, proveedor_nuevo: proveedorNuevo, lineas: r.lineas_guardadas,
      lectura: { emisor: lectura.emisor_nombre, nif: lectura.nif, numero: lectura.numero, fecha: lectura.fecha, total: lectura.total, confianza: lectura.confianza, dudas: lectura.dudas },
      albaranes: await albaranesModulo.resumenParaSubida(fileId), // albaranes pendientes que puede cubrir
      ...(await datosParaCompletarFactura(proveedor, lectura.matricula_leida))
    });
  } catch (e) {
    console.error('Error guardando factura subida:', e);
    await facturasArchivos.borrar(fileId).catch(() => {});
    await supabase.from('facturas_proveedores').delete().eq('file_id', fileId);
    res.status(500).json({ error: 'Error guardando la factura: ' + e.message });
  }
});

// Subir revisando antes de guardar (28 dic 2026) — lib/revisarDocumento.js. Es lo que
// usan la app y Facturas Proveedores; /subir sigue para Tareas, Vehículos e Inventario.
require('./lib/revisarDocumento').registrar(app, {
  supabase, permisos: [requiereLogin, bloquearComercial], subida: subidaFactura, facturasArchivos, facturasDatos, albaranes: albaranesModulo,
  leerParaRevisar: lecturaFacturas.leerParaRevisar, lineasSheet: lecturaFacturas.lineasSheet, proveedorPorNif, proveedorPorNombre,
  buscarDuplicada: async lectura => duplicadaEnSheet(lectura, indiceFacturasSheet(await facturasDatos.listado())),
  datosParaCompletar: datosParaCompletarFactura,
  alGuardarFactura: (proveedor, lectura) => {
    if (lectura.emisor_web) supabase.from('proveedores_web').upsert({ proveedor, dominio: lectura.emisor_web }, { onConflict: 'proveedor', ignoreDuplicates: true }).then(() => {}, () => {});
    vehiculosModulo.sincronizarConfirmaciones();
  }
});

// Tras leer una factura subida se pregunta la forma de pago y, si es de un
// vehículo, la matrícula (26 oct 2026), para que la factura quede completa
// para el volcado a Holded sin tener que buscarla luego en el listado.
// "De vehículo": el tipo de gasto del proveedor (Config.) o, si no tiene, el
// sugerido por su nombre; o que la IA haya leído una matrícula de la flota.
async function datosParaCompletarFactura(proveedor, matriculaLeida) {
  try {
    const { data } = await supabase.from('proveedores_tipo_gasto').select('tipo').eq('proveedor', proveedor).maybeSingle();
    const tipo = (data && data.tipo) || sugerirTipoGasto(proveedor);
    let matriculaSugerida = '';
    if (matriculaLeida) {
      const { data: flota } = await supabase.from('vehiculos').select('matricula').eq('activo', true).not('matricula', 'is', null);
      const v = (flota || []).find(x => String(x.matricula).toUpperCase().replace(/[\s-]+/g, '') === matriculaLeida);
      if (v) matriculaSugerida = v.matricula;
    }
    return { es_vehiculo: tipo === 'vehiculos' || !!matriculaSugerida, matricula_sugerida: matriculaSugerida, matricula_leida: matriculaLeida || '' };
  } catch (e) {
    return { es_vehiculo: false, matricula_sugerida: '', matricula_leida: matriculaLeida || '' };
  }
}
// Dos tarjetas de empresa (24 dic 2026): Logística y las tablets solo la de Sergio.
const { errorFormaPago, formasPagoDe } = require('./lib/formasPago');
app.get('/api/formas-pago', requiereLogin, (req, res) => res.json({ ok: true, formas: formasPagoDe(req.session.usuario.rol) }));
// Guarda forma de pago y matrícula en todas las líneas de la factura (una por
// periodo). Forma de pago vacía = pendiente de pago (no se vuelca a Holded).
app.post('/api/facturas-proveedores/:fileId/completar', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const formaPago = String((req.body && req.body.formaPago) || '').trim();
    const matricula = String((req.body && req.body.matricula) || '').trim();
    const motivoForma = errorFormaPago(formaPago, req.session.usuario.rol);
    if (motivoForma) return res.status(400).json({ error: motivoForma });
    const { data: lineas, error } = await supabase.from('facturas_proveedores_lineas').select('id').eq('file_id', req.params.fileId);
    if (error) throw error;
    if (!lineas || !lineas.length) return res.status(404).json({ error: 'Factura no encontrada' });
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    for (const l of lineas) {
      for (const [campo, valor] of [['formaPago', formaPago], ['matricula', matricula]]) {
        const d = await facturasDatos.actualizarCampo(l.id, campo, valor, usuario);
        if (d.error) throw new Error(d.error);
      }
    }
    vehiculosModulo.sincronizarConfirmaciones(); // aviso «factura por confirmar» en el vehículo
    res.json({ ok: true, lineas: lineas.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Eliminar una factura errónea (26 oct 2026): solo Dirección, y nunca si ya
// está en Holded (quedaría allí una compra sin su factura en ORUM: primero se
// borra en Holded). Se borran sus líneas, la lectura de la IA, el archivo y su
// estado de volcado; el historial se conserva con una entrada "ELIMINADA".
app.delete('/api/facturas-proveedores/:fileId', requiereLogin, async (req, res) => {
  if (req.session.usuario.rol !== 'Direccion') return res.status(403).json({ error: 'Solo Dirección puede eliminar facturas' });
  const fileId = String(req.params.fileId);
  try {
    const { data: holded, error: eh } = await supabase.from('holded_sync_compras').select('holded_purchase_id').eq('file_id', fileId).maybeSingle();
    if (eh) throw eh;
    if (holded && holded.holded_purchase_id) return res.status(409).json({ error: 'Esta factura ya está volcada en Holded: bórrala primero allí y avisa para quitar el enlace' });
    const { data: lineas, error: el } = await supabase.from('facturas_proveedores_lineas').select('id,proveedor,numero_factura,fecha,importe_total,nombre_archivo').eq('file_id', fileId);
    if (el) throw el;
    if (!lineas || !lineas.length) return res.status(404).json({ error: 'Factura no encontrada' });
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    const l0 = lineas[0];
    const total = Math.round(lineas.reduce((s, l) => s + (Number(l.importe_total) || 0), 0) * 100) / 100;
    const resumen = `${l0.proveedor || ''} nº ${l0.numero_factura || '—'} · ${l0.fecha || ''} · ${total} € · ${lineas.length} línea(s)`;
    await facturasArchivos.borrar(fileId);
    for (const tabla of ['facturas_proveedores_lineas', 'facturas_proveedores', 'holded_sync_compras']) {
      const { error } = await supabase.from(tabla).delete().eq('file_id', fileId);
      if (error) throw new Error(tabla + ': ' + error.message);
    }
    await albaranesModulo.soltarDeFactura(fileId); // sus albaranes vuelven a pendientes
    await supabase.from('facturas_proveedores_historial').insert({ file_id: fileId, nombre_archivo: l0.nombre_archivo, proveedor: l0.proveedor, campo: 'ELIMINADA', valor_anterior: resumen, valor_nuevo: '', usuario });
    console.log('[Facturas] Eliminada por ' + usuario + ': ' + fileId + ' (' + resumen + ')');
    res.json({ ok: true, lineas: lineas.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Nombres de proveedor para elegir al subir desde el móvil (sin importes:
// Logística también sube facturas y no ve el listado con cifras).
app.get('/api/facturas-proveedores/proveedores', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const { data, error } = await supabase.from('facturas_proveedores').select('proveedor').not('proveedor', 'is', null).limit(5000);
    if (error) throw error;
    res.json({ ok: true, proveedores: [...new Set((data || []).map(r => String(r.proveedor || '').trim()).filter(Boolean))].sort() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Abrir el PDF/foto de una factura: enlace temporal de Supabase; las antiguas
// que aún no se hayan copiado, en Drive como antes.
app.get('/api/facturas-proveedores/:fileId/archivo', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const url = await facturasArchivos.urlFirmada(req.params.fileId);
    // ?info=1 (visor de la ficha): enlace y tipo, para pintar una foto como imagen ajustable
    if (req.query.info === '1') {
      const a = url ? await facturasArchivos.info(req.params.fileId) : null;
      return res.json({ url: url || '/api/facturas-proveedores/' + encodeURIComponent(req.params.fileId) + '/archivo', mime: (a && a.mime) || '' });
    }
    if (url) return res.redirect(url);
    if (String(req.params.fileId).startsWith('SUP_')) return res.status(404).send('Archivo no encontrado');
    res.redirect('https://drive.google.com/file/d/' + encodeURIComponent(req.params.fileId) + '/view');
  } catch (err) { res.status(500).send('Error: ' + err.message); }
});

// Copia única de los PDF de Drive a Supabase (en segundo plano; se consulta
// el avance con GET .../estado). Solo Dirección. Se puede repetir: solo copia
// lo que falta.
const COPIA_PDFS_DRIVE = {};
app.post('/api/facturas-proveedores/copiar-pdfs-drive', requiereLogin, (req, res) => {
  if (req.session.usuario.rol !== 'Direccion') return res.status(403).json({ error: 'Solo Dirección' });
  if (COPIA_PDFS_DRIVE.total != null && !COPIA_PDFS_DRIVE.terminado) return res.json({ ok: true, enMarcha: true, ...COPIA_PDFS_DRIVE });
  Object.keys(COPIA_PDFS_DRIVE).forEach(k => delete COPIA_PDFS_DRIVE[k]);
  COPIA_PDFS_DRIVE.total = null;
  facturasArchivos.copiarDesdeDrive(descargarPdfDrive, COPIA_PDFS_DRIVE)
    .catch(e => { COPIA_PDFS_DRIVE.terminado = true; COPIA_PDFS_DRIVE.fallo = e.message; });
  res.json({ ok: true, iniciado: true });
});
app.get('/api/facturas-proveedores/copiar-pdfs-drive/estado', requiereLogin, (req, res) => {
  res.json({ ok: true, ...COPIA_PDFS_DRIVE });
});

const MESES_ES = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Sacado a función aparte (10 sep 2026) para poder reutilizarla también desde
// /api/cierre-mensual (Gastos del cierre = mismas facturas de proveedores ya
// clasificadas por departamento, agregadas por mes en vez de listadas suelta).
// NUEVO (16 sep 2026): departamentos "externos" - su % del reparto no es un
// centro de coste interno de ORUM, sino la parte de una factura compartida
// que en realidad paga/usa otra empresa (p.ej. Isabella Premium Group usa
// parte de las líneas de móvil de una factura de Vodafone que paga ORUM).
// Esa parte no debe sumar en los totales de gasto propio de ORUM (ni en las
// tarjetas de Facturas Proveedores ni en el Cierre Mensual), aunque sigue
// apareciendo en el desglose por departamento de cada factura para dejar
// constancia de a quién corresponde.
const DEPARTAMENTOS_EXTERNOS_NO_COMPUTAN = ['Isabella Premium Group'];

// NUEVO (5 oct 2026): tipo de gasto de cada proveedor para el Cierre Mensual
// (mismos bloques que el Excel de resultados). Se guarda en Supabase
// (proveedores_tipo_gasto) desde Config. Facturas Proveedores; si un
// proveedor no lo tiene, se sugiere por su nombre.
const TIPOS_GASTO = {
  vehiculos: 'Vehículos', material: 'Compra de material de alquiler', suministros: 'Suministros e impuestos', alquiler: 'Alquiler / renting',
  seguros: 'Seguros propiedades / otros', financiacion: 'Financiación e intereses', otras: 'Otras facturas'
};
function sugerirTipoGasto(proveedor) {
  const n = String(proveedor || '').toUpperCase();
  if (/\bOIL\b|GASOLIN|GASOIL|COMBUSTIBLE|CARBURANTE|\bES\s|ESTACI[OÓ]N DE SERVICIO|REPSOL|CEPSA|GALP|ADBLUE|RECAMBIO|AUTOMOCI|TALLER|NEUM[AÁ]TIC|REPARACIONES|\bITV\b|(?<!PRO)MOTOR|\bCAMI[OÓ]N/.test(n)) return 'vehiculos';
  if (/SEGUR|MAPFRE|ALLIANZ|AXA|GENERALI|ZURICH|MUTUA/.test(n)) return 'seguros';
  if (/LEASING|BANC|BBVA|MARCH|SANTANDER|CAIXA|SABADELL|UNICAJA|FINANC|PR[EÉ]STAMO|HIPOTECA/.test(n)) return 'financiacion';
  if (/\bALQ|ALQUILER|PROMOTORA|RENTING|LEASE ?PLAN|ARRENDA/.test(n)) return 'alquiler';
  if (/FENIE|ENDESA|IBERDROLA|NATURGY|REPSOL LUZ|HOLALUZ|VODAFONE|MOVISTAR|TELEF[OÓ]NICA|ORANGE|DIGI|SECURITAS|PROSEGUR|AQUALIFE|HIDRALIA|ACOSOL|AGUA|COMUNIDAD|AYUNTAMIENTO|TASA|IBI/.test(n)) return 'suministros';
  return 'otras';
}

async function obtenerFacturasProveedoresEnriquecidas() {
  const [facturas, reparto] = await Promise.all([facturasDatos.listado(), facturasDatos.reparto()]);
  const repartoPorProveedor = {};
  reparto.forEach(r => {
    const prov = String(r.proveedor);
    if (!repartoPorProveedor[prov]) repartoPorProveedor[prov] = [];
    repartoPorProveedor[prov].push({ departamento: r.departamento, porcentaje: parseFloat(r.porcentaje) || 0 });
  });

  const facturasEnriquecidas = facturas.map(f => {
    const base = parseFloat(f.importeBase) || 0;
    const iva = parseFloat(f.iva) || 0;
    const total = parseFloat(f.importeTotal) || 0;
    const reglas = repartoPorProveedor[String(f.proveedor)] || null;
    const desglose = reglas
      ? reglas.map(r => ({ departamento: r.departamento, porcentaje: r.porcentaje, importe: Math.round(base * (r.porcentaje / 100) * 100) / 100 }))
      : [{ departamento: 'Sin clasificar', porcentaje: 100, importe: base }];

    // % de la factura que corresponde a un departamento externo - se aplica
    // por igual a base/IVA/total (reparto proporcional) para que los 3
    // importes "propios" resultantes sean coherentes entre sí.
    const porcentajeExterno = reglas
      ? reglas.filter(r => DEPARTAMENTOS_EXTERNOS_NO_COMPUTAN.includes(r.departamento)).reduce((sum, r) => sum + r.porcentaje, 0)
      : 0;
    const factorPropio = Math.max(0, 1 - porcentajeExterno / 100);

    return {
      ...f,
      desglose_departamentos: desglose,
      porcentaje_externo: porcentajeExterno,
      importeBase_propio: Math.round(base * factorPropio * 100) / 100,
      iva_propio: Math.round(iva * factorPropio * 100) / 100,
      importeTotal_propio: Math.round(total * factorPropio * 100) / 100
    };
  });

  return { facturasEnriquecidas, repartoPorProveedor };
}

// Web de un proveedor (19 nov 2026), solo para mostrar su logo en el panel. Vacío = quitarla.
app.post('/api/facturas-proveedores/web', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
  try {
    const proveedor = String((req.body && req.body.proveedor) || '').trim();
    const dominio = String((req.body && req.body.dominio) || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/\s]/)[0];
    if (!proveedor) return res.status(400).json({ error: 'Falta el proveedor' });
    if (dominio && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dominio)) return res.status(400).json({ error: 'Escribe solo la web, p. ej. euromaster.es' });
    const r = dominio
      ? await supabase.from('proveedores_web').upsert({ proveedor, dominio, actualizado_en: new Date().toISOString() })
      : await supabase.from('proveedores_web').delete().eq('proveedor', proveedor);
    if (r.error) throw r.error;
    res.json({ ok: true, dominio });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/facturas-proveedores', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const { facturasEnriquecidas, repartoPorProveedor } = await obtenerFacturasProveedoresEnriquecidas();

    const totalesPorDepartamento = {};
    facturasEnriquecidas.forEach(f => f.desglose_departamentos.forEach(d => { totalesPorDepartamento[d.departamento] = (totalesPorDepartamento[d.departamento] || 0) + d.importe; }));
    const resumenDepartamentos = Object.keys(totalesPorDepartamento).map(dep => ({ departamento: dep, total: Math.round(totalesPorDepartamento[dep] * 100) / 100 })).sort((a, b) => b.total - a.total);

    // 19 nov 2026 (pantalla Proveedores de la interfaz glass): concepto, vencimiento y
    // dudas de la lectura de la IA, y el tipo de gasto del proveedor (para saber si
    // es de vehículo aunque aún no tenga matrícula).
    let webs;
    if (req.query.detalle === '1') {
      const [lecturas, tipos, w] = await Promise.all([
        supabase.from('facturas_proveedores').select('file_id, concepto, vencimiento, dudas, nif, es_rectificativa'),
        supabase.from('proveedores_tipo_gasto').select('proveedor, tipo'),
        supabase.from('proveedores_web').select('proveedor, dominio')
      ]);
      webs = Object.fromEntries((w.data || []).map(x => [x.proveedor, x.dominio])); // logos de proveedor
      const porFile = {}; (lecturas.data || []).forEach(l => { porFile[String(l.file_id)] = l; });
      const tipoProv = {}; (tipos.data || []).forEach(t => { tipoProv[String(t.proveedor)] = t.tipo; });
      facturasEnriquecidas.forEach(f => {
        const l = porFile[String(f.fileId)] || {};
        f.concepto = l.concepto || ''; f.vencimiento = l.vencimiento || ''; f.dudas = l.dudas || ''; f.nif = l.nif || ''; f.rectificativa = !!l.es_rectificativa;
        f.tipoGasto = f.matricula || f.gastoVehiculo ? 'vehiculos' : (tipoProv[String(f.proveedor)] || sugerirTipoGasto(f.proveedor));
      });
    }
    res.json({ ok: true, webs, facturas: facturasEnriquecidas, resumen_departamentos: resumenDepartamentos, proveedores_sin_clasificar: [...new Set(facturasEnriquecidas.filter(f => !repartoPorProveedor[String(f.proveedor)]).map(f => f.proveedor))] });
  } catch (err) {
    console.error('Error en /api/facturas-proveedores:', err);
    res.status(500).json({ error: 'Error al obtener facturas: ' + err.message });
  }
});

// ================================================================
// GASTOS ANUALES (10 sep 2026) — Financiero → Config. Pagos Anuales.
// Partidas que se pagan de golpe una vez al año (seguros de vehículos,
// impuestos, IBI, IAE...) pero que Cierre Mensual reparte a partes iguales
// entre los 12 meses del año — mismo criterio que ya hacía a mano el
// Excel (columna "(ANUAL X€)" dividida entre 12).
//
// Tabla Supabase nueva - crear UNA VEZ desde el SQL editor de Supabase:
//   create table gastos_anuales (
//     id bigint generated always as identity primary key,
//     concepto text not null,
//     categoria text not null,
//     importe_anual numeric not null default 0,
//     anio integer not null,
//     notas text,
//     creado_por text,
//     created_at timestamptz not null default now()
//   );
// NUEVO (6 oct 2026): vigencia por meses, que puede cruzar de año (p. ej.
// IAE de abril 2026 a marzo 2027): desde = anio/mes_desde, hasta =
// anio_hasta/mes_hasta (por defecto ene–dic del mismo año). Cada partida
// reparte importe_anual / 12 SOLO en sus meses, y aparece en todos los años
// que toca. Un cambio de cuota a mitad de periodo (renovación de seguro con
// otro precio) no altera los meses ya cerrados: se cierra la partida vieja en
// el mes anterior y se crea otra desde el mes del cambio.
// También (6 oct 2026): casilla "verificado" con fecha y usuario.
// ================================================================
const CATEGORIAS_GASTO_ANUAL = ['Impuestos', 'Seguros Vehículos', 'Seguros Propiedades', 'Suministros', 'Financiación', 'Alquiler / Renting', 'Otros'];
const mesValido = (v, porDefecto) => { const n = parseInt(v); return n >= 1 && n <= 12 ? n : porDefecto; };
const anioValido = (v, porDefecto) => { const n = parseInt(v); return n >= 2000 && n <= 2100 ? n : porDefecto; };
// Meses [desde, hasta] (1–12) en que la partida cuenta dentro del año dado, o null.
function mesesGastoAnualEnAnio(g, anio) {
  const anioDesde = g.anio, anioHasta = g.anio_hasta || g.anio;
  if (anio < anioDesde || anio > anioHasta) return null;
  return [anio === anioDesde ? (g.mes_desde || 1) : 1, anio === anioHasta ? (g.mes_hasta || 12) : 12];
}
const periodoGastoValido = (anio, mesDesde, anioHasta, mesHasta) => anioHasta * 12 + mesHasta >= anio * 12 + mesDesde;
// Partidas que tocan el año dado (empiezan antes o en él y acaban en él o después).
const gastosAnualesDelAnio = anio => supabase.from('gastos_anuales').select('*').lte('anio', anio).gte('anio_hasta', anio);

app.get('/api/gastos-anuales', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio) || new Date().getFullYear();
    const { data, error } = await gastosAnualesDelAnio(anio).order('categoria').order('concepto');
    if (error) throw error;
    res.json({
      ok: true, categorias: CATEGORIAS_GASTO_ANUAL,
      data: (data || []).map(r => ({ ...r, importe_mensual: Math.round((parseFloat(r.importe_anual) || 0) / 12 * 100) / 100 }))
    });
  } catch (err) {
    console.error('Error en /api/gastos-anuales:', err);
    res.status(500).json({ error: 'Error al leer gastos anuales: ' + err.message });
  }
});

app.post('/api/gastos-anuales', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const b = req.body;
    if (!b.concepto || !b.categoria || b.importe_anual === undefined || b.importe_anual === '') {
      return res.status(400).json({ error: 'Concepto, categoría e importe anual son obligatorios' });
    }
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    const anio = anioValido(b.anio, new Date().getFullYear());
    const mes_desde = mesValido(b.mes_desde, 1), mes_hasta = mesValido(b.mes_hasta, 12);
    const anio_hasta = anioValido(b.anio_hasta, anio);
    if (!periodoGastoValido(anio, mes_desde, anio_hasta, mes_hasta)) return res.status(400).json({ error: 'El inicio no puede ser posterior al fin' });
    const { data, error } = await supabase.from('gastos_anuales').insert({
      concepto: b.concepto, categoria: b.categoria, importe_anual: Number(b.importe_anual) || 0,
      anio, notas: b.notas || null, creado_por: usuario,
      mes_desde, mes_hasta, anio_hasta
    }).select().single();
    if (error) throw error;
    res.json({ ok: true, gasto: data });
  } catch (err) {
    console.error('Error en POST /api/gastos-anuales:', err);
    res.status(500).json({ error: 'Error al guardar: ' + err.message });
  }
});

app.put('/api/gastos-anuales/:id', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const b = req.body;
    const campos = {};
    if (b.concepto !== undefined) campos.concepto = b.concepto;
    if (b.categoria !== undefined) campos.categoria = b.categoria;
    if (b.importe_anual !== undefined) campos.importe_anual = Number(b.importe_anual) || 0;
    if (b.anio !== undefined) campos.anio = anioValido(b.anio, new Date().getFullYear());
    if (b.anio_hasta !== undefined) campos.anio_hasta = anioValido(b.anio_hasta, new Date().getFullYear());
    if (b.notas !== undefined) campos.notas = b.notas || null;
    if (b.mes_desde !== undefined) campos.mes_desde = mesValido(b.mes_desde, 1);
    if (b.mes_hasta !== undefined) campos.mes_hasta = mesValido(b.mes_hasta, 12);
    // Verificado: la fecha y el usuario los pone el servidor.
    if (b.verificado !== undefined) {
      campos.verificado = !!b.verificado;
      campos.verificado_en = campos.verificado ? new Date().toISOString() : null;
      campos.verificado_por = campos.verificado ? (req.session.usuario.nombre || req.session.usuario.usuario) : null;
    }
    // La restricción de la tabla rechaza inicio > fin; mensaje claro aquí.
    if (['anio', 'anio_hasta', 'mes_desde', 'mes_hasta'].some(k => campos[k] !== undefined)) {
      const { data: actual } = await supabase.from('gastos_anuales').select('anio, anio_hasta, mes_desde, mes_hasta').eq('id', req.params.id).single();
      const v = { ...actual, ...campos };
      if (!periodoGastoValido(v.anio, v.mes_desde, v.anio_hasta, v.mes_hasta)) return res.status(400).json({ error: 'El inicio no puede ser posterior al fin' });
    }
    const { data, error } = await supabase.from('gastos_anuales').update(campos).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json({ ok: true, gasto: data });
  } catch (err) {
    console.error('Error en PUT /api/gastos-anuales:', err);
    res.status(500).json({ error: 'Error al actualizar: ' + err.message });
  }
});

app.delete('/api/gastos-anuales/:id', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const { error } = await supabase.from('gastos_anuales').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar: ' + err.message });
  }
});

// ================================================================
// GASTOS DE PERSONAL — NÓMINAS (11 sep 2026) — Financiero → Personal.
// Cada mes se sube el .xls que da la gestoría (una fila por trabajador con
// su coste total, IRPF, SS empresa...) y se guarda el detalle completo de
// cada trabajador (decidido así con el usuario en vez de guardar solo el
// total del mes, para poder informar por trabajador más adelante). El coste
// de cada trabajador se reparte a un único departamento fijo (tabla
// empleados_departamento, se rellena sola con "sin clasificar" al subir una
// nómina con trabajadores nuevos) — a diferencia del reparto en % que usa
// Facturas Proveedores, aquí cada trabajador pertenece a un solo depto.
// "Extras" (segundo gasto de Personal, hoy en una hoja de Sheets aparte)
// queda pendiente de enganchar - falta el enlace de esa hoja.
//
// Tablas Supabase nuevas - crear UNA VEZ desde el SQL editor de Supabase:
//   create table nominas_detalle (
//     id bigint generated always as identity primary key,
//     anio integer not null,
//     mes integer not null,
//     empresa_nif text not null,
//     empresa_nombre text not null,
//     formato_origen text not null default 'nominas_gestoria',
//     num_empleado integer not null,
//     nombre text not null,
//     bruto numeric not null default 0,
//     dcto_irpf numeric not null default 0,
//     otros_desc numeric not null default 0,
//     total_desctos numeric not null default 0,
//     neto numeric not null default 0,
//     bonificacion numeric not null default 0,
//     prestac_it numeric not null default 0,
//     ss_empresa numeric not null default 0,
//     total_ss numeric not null default 0,
//     coste_total numeric not null default 0,
//     subido_por text,
//     created_at timestamptz not null default now(),
//     updated_at timestamptz not null default now(),
//     unique (anio, mes, empresa_nif, formato_origen, num_empleado)
//   );
//   create table empleados_departamento (
//     id bigint generated always as identity primary key,
//     empresa_nif text not null,
//     empresa_nombre text not null,
//     formato_origen text not null default 'nominas_gestoria',
//     num_empleado integer not null,
//     nombre text not null,
//     departamento text,
//     updated_at timestamptz not null default now(),
//     unique (empresa_nif, formato_origen, num_empleado)
//   );
//   -- "Fusiona" un trabajador de un formato antiguo (ej. Resumen Contable
//   -- 2025, código propio de esa gestoría) con su equivalente en el
//   -- formato actual, para poder comparar a la misma persona entre años en
//   -- el Informe. Solo afecta a la vista "por trabajador" - el reparto por
//   -- departamento (Cierre Mensual) NO depende de esto, ya funciona bien
//   -- con formato_origen en la clave de empleados_departamento.
//   create table empleados_alias (
//     empresa_nif text not null,
//     formato_origen text not null,
//     num_empleado integer not null,
//     num_empleado_canonico integer,
//     formato_canonico text, -- null = formato actual; si no, otro código antiguo de la misma persona
//     updated_at timestamptz not null default now(),
//     primary key (empresa_nif, formato_origen, num_empleado)
//   );
//   -- 28 sep 2026: alter table empleados_alias add column if not exists formato_canonico text;
//
//   -- MIGRACIÓN si nominas_detalle/empleados_departamento ya existían de
//   -- antes (11 sep 2026, antes de añadir formato_origen) - ejecutar UNA
//   -- VEZ, sustituye a los "create table" de arriba para esas 2 tablas:
//   alter table nominas_detalle add column if not exists formato_origen text not null default 'nominas_gestoria';
//   alter table nominas_detalle drop constraint if exists nominas_detalle_anio_mes_empresa_nif_num_empleado_key;
//   alter table nominas_detalle add constraint nominas_detalle_anio_mes_empresa_nif_formato_num_key unique (anio, mes, empresa_nif, formato_origen, num_empleado);
//   alter table empleados_departamento add column if not exists formato_origen text not null default 'nominas_gestoria';
//   alter table empleados_departamento drop constraint if exists empleados_departamento_empresa_nif_num_empleado_key;
//   alter table empleados_departamento add constraint empleados_departamento_empresa_nif_formato_origen_num_empleado_key unique (empresa_nif, formato_origen, num_empleado);
// ================================================================
const uploadNomina = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function normalizarCabeceraNomina(v) {
  // NFD + quitar diacríticos ANTES de tirar lo no alfanumérico, si no "Cód."
  // quedaría "CD" en vez de "COD" (mismo motivo que en el matching de
  // nombres del frontend, ver normalizarTokensPersona en index.html).
  return String(v == null ? '' : v).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
}

// Parsea el .xls de nóminas (formato fijo de la gestoría, ver memoria del
// proyecto): cabecera con periodo ("DEL dd/mm/aaaa AL dd/mm/aaaa") y línea
// "Empresa: <nombre> NIF: <nif>", seguido de una fila de títulos de columna
// (con "TRABAJADOR" como ancla) y una fila por trabajador debajo.
function parsearNominaXLS(buffer, nombreArchivo) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null });

  const rePeriodo = /DEL\s+(\d{2})\/(\d{2})\/(\d{4})\s+AL\s+(\d{2})\/(\d{2})\/(\d{4})/i;
  const reEmpresa = /Empresa:\s*(.+?)\s*NIF:\s*([A-Z0-9]+)/i;
  let mes = null, anio = null, empresaNombre = null, empresaNif = null, filaCabecera = -1;

  for (let i = 0; i < filas.length; i++) {
    const fila = filas[i] || [];
    for (const celda of fila) {
      if (celda == null) continue;
      const texto = String(celda);
      if (!mes) {
        const m = texto.match(rePeriodo);
        if (m) { mes = parseInt(m[5]); anio = parseInt(m[6]); }
      }
      if (!empresaNif) {
        const m = texto.match(reEmpresa);
        if (m) { empresaNombre = m[1].trim(); empresaNif = m[2].trim(); }
      }
      if (normalizarCabeceraNomina(celda) === 'TRABAJADOR') filaCabecera = i;
    }
    if (filaCabecera >= 0) break;
  }

  if (filaCabecera < 0) throw new Error('No se encontró la columna "TRABAJADOR" — revisa que el archivo tenga el formato habitual de la gestoría.');
  // 3 dic 2026: el listado reducido de septiembre 2026 no trae la línea del
  // periodo — en ese caso se toma "<MES> <AÑO>" del nombre del archivo.
  if ((!mes || !anio) && nombreArchivo) {
    const f = mesAnioDesdeNombreArchivo(nombreArchivo);
    if (f) { mes = f.mes; anio = f.anio; }
  }
  if (!mes || !anio) throw new Error('No se encontró el periodo ("DEL .../.../... AL .../.../...") en el archivo ni el mes y año en el nombre del archivo (ej. "... SEPTIEMBRE 2026.xls").');
  if (!empresaNif) throw new Error('No se encontró la línea "Empresa: ... NIF: ..." en el archivo.');

  const col = {};
  (filas[filaCabecera] || []).forEach((celda, idx) => {
    const n = normalizarCabeceraNomina(celda);
    if (n === 'TRABAJADOR') { col.nombre = idx; col.numero = idx - 1; }
    else if (n === 'BRUTO') col.bruto = idx;
    else if (n === 'DCTOIRPF') col.dcto_irpf = idx;
    else if (n === 'OTROSDESC') col.otros_desc = idx;
    else if (n === 'TDESCTOS') col.total_desctos = idx;
    else if (n === 'NETO') col.neto = idx;
    else if (n.startsWith('BONIFIC')) col.bonificacion = idx;
    else if (n.startsWith('PRESTAC')) col.prestac_it = idx;
    else if (n === 'SSEMPRESA') col.ss_empresa = idx;
    else if (n === 'TOTALSS') col.total_ss = idx;
    else if (n.startsWith('COSTETOT')) col.coste_total = idx;
  });
  // 3 dic 2026: la gestoría también manda una versión reducida (mismo
  // encabezado y misma numeración de trabajadores, pero solo "COSTE TOT." y
  // "Ret. Espec"). Se acepta: el reparto por departamento solo necesita el
  // coste total; bruto/neto/IRPF/SS quedan a 0 ese mes.
  ['nombre', 'numero', 'coste_total'].forEach(k => {
    if (col[k] === undefined) throw new Error('No se reconoce el formato del archivo: falta la columna "' + (k === 'coste_total' ? 'COSTE TOT.' : k) + '".');
  });

  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n * 100) / 100; };
  const CAMPOS_IMPORTE = ['bruto', 'dcto_irpf', 'otros_desc', 'total_desctos', 'neto', 'bonificacion', 'prestac_it', 'ss_empresa', 'total_ss', 'coste_total'];
  const empleados = [];
  const porNumero = {};
  for (let i = filaCabecera + 1; i < filas.length; i++) {
    const fila = filas[i] || [];
    const numero = fila[col.numero];
    const nombre = fila[col.nombre];
    if (numero == null || nombre == null || String(nombre).trim() === '') continue;
    const numeroInt = parseInt(numero);
    if (isNaN(numeroInt)) continue;
    const e = {
      num_empleado: numeroInt, nombre: String(nombre).trim(),
      bruto: num(fila[col.bruto]), dcto_irpf: num(fila[col.dcto_irpf]), otros_desc: num(fila[col.otros_desc]),
      total_desctos: num(fila[col.total_desctos]), neto: num(fila[col.neto]), bonificacion: num(fila[col.bonificacion]),
      prestac_it: num(fila[col.prestac_it]), ss_empresa: num(fila[col.ss_empresa]), total_ss: num(fila[col.total_ss]),
      coste_total: num(fila[col.coste_total])
    };
    // Un trabajador puede venir en varias filas el mismo mes (dos recibos:
    // atrasos, paga, cambio de contrato...): se suman en una sola, porque la
    // tabla guarda una fila por trabajador y mes.
    const previo = porNumero[numeroInt];
    if (previo) { CAMPOS_IMPORTE.forEach(k => { previo[k] = Math.round((previo[k] + e[k]) * 100) / 100; }); continue; }
    porNumero[numeroInt] = e;
    empleados.push(e);
  }
  if (empleados.length === 0) throw new Error('No se encontró ninguna fila de trabajador con datos en el archivo.');

  return { anio, mes, empresaNombre, empresaNif, empleados, formatoOrigen: 'nominas_gestoria' };
}

const MESES_ES_MAYUS = MESES_ES.map(m => m ? m.toUpperCase() : m);

// "SERVICIOS Y ALQUILER RESUMEN CONTABLE SEPTIEMBRE 2026.xls" -> { mes: 9, anio: 2026 }.
// Acepta también "SETIEMBRE" y el mes pegado a otras palabras.
function mesAnioDesdeNombreArchivo(nombre) {
  const t = String(nombre || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace('SETIEMBRE', 'SEPTIEMBRE');
  const m = t.match(new RegExp('(' + MESES_ES_MAYUS.filter(Boolean).join('|') + ')\\D{0,12}(20\\d{2})'));
  if (!m) return null;
  return { mes: MESES_ES_MAYUS.indexOf(m[1]), anio: parseInt(m[2]) };
}

// Segundo formato, usado antes del cambio de gestoría (2025 - abril 2026,
// ver memoria del proyecto): "Resumen Contable" en vez de listado de
// nóminas. Cabecera "Empresa: <nombre> ... Cif: <nif>" (con Cif, no NIF) y
// "Período" con el mes en texto ("Enero del 2025" / "OCTUBRE del Ejercicio
// 2025" - la redacción varía según el mes exportado). Columnas: Cód.,
// Nombre, Centro, Departamento (siempre vacía en la práctica), Tipo, Días,
// Base C.C., Base C.P., Retribuc., Costes Trab., Valor Esp., Deducción,
// Costes Emp., Base IRPF, Ret. IRPF, Otras Ret., Líquido.
//
// OJO — los códigos ("Cód.") de este formato NO son los mismos que los del
// formato nuevo (parsearNominaXLS) para la misma persona: cambiaron de
// sistema de nóminas en algún punto entre abril y agosto de 2026 y
// reasignaron numeración desde cero. Ej.: Jesús Aguilera Martín es código
// 3044 aquí pero 1 en el formato nuevo — y peor, un código puede
// corresponder a una persona distinta en cada formato (código 6 = Arrocha
// Melgar aquí, pero = Calero Valero en el formato nuevo). Por eso
// nominas_detalle y empleados_departamento llevan formato_origen como parte
// de la clave — nunca tratar num_empleado como único sin también mirar
// formato_origen. La fusión "es la misma persona" entre formatos se hace
// aparte y a mano en empleados_alias (Config · Personal), nunca automática.
//
// No trae columna de coste total explícita — se calcula como
// Retribuc. + Costes Emp. (confirmado con el usuario 11 sep 2026,
// cuadrando contra la fila "Total de la cuenta" de varios meses).
function parsearResumenContableXLS(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null });

  const rePeriodo = new RegExp('(' + MESES_ES_MAYUS.filter(Boolean).join('|') + ')\\s+del\\s+(?:Ejercicio\\s+)?(\\d{4})', 'i');
  // "Empresa: ..." y "Cif: ..." van en celdas SEPARADAS de la misma fila
  // (no en un único texto como en parsearNominaXLS) — se busca cada trozo
  // por su cuenta y se combinan si aparecen en la misma fila.
  const reEmpresaNombre = /Empresa:\s*(.+)/i;
  const reEmpresaCif = /Cif:\s*([A-Z0-9]+)/i;
  let mes = null, anio = null, empresaNombre = null, empresaNif = null, filaCabecera = -1;

  for (let i = 0; i < filas.length; i++) {
    const fila = filas[i] || [];
    let tieneCod = false, tieneNombre = false, nombreEnFila = null, cifEnFila = null;
    for (const celda of fila) {
      if (celda == null) continue;
      const texto = String(celda);
      if (!mes) {
        const m = texto.match(rePeriodo);
        if (m) { mes = MESES_ES_MAYUS.indexOf(m[1].toUpperCase()); anio = parseInt(m[2]); }
      }
      const mNombre = texto.match(reEmpresaNombre);
      if (mNombre) nombreEnFila = mNombre[1].trim();
      const mCif = texto.match(reEmpresaCif);
      if (mCif) cifEnFila = mCif[1].trim();
      const n = normalizarCabeceraNomina(celda);
      if (n === 'COD') tieneCod = true;
      if (n === 'NOMBRE') tieneNombre = true;
    }
    if (!empresaNif && nombreEnFila && cifEnFila) { empresaNombre = nombreEnFila; empresaNif = cifEnFila; }
    if (tieneCod && tieneNombre) { filaCabecera = i; break; }
  }

  if (filaCabecera < 0) throw new Error('No se encontró la cabecera "Cód. / Nombre" — no tiene pinta de "Resumen Contable".');
  if (!mes || !anio) throw new Error('No se encontró el periodo ("<Mes> del <Año>") en el archivo.');
  if (!empresaNif) throw new Error('No se encontró la línea "Empresa: ... Cif: ..." en el archivo.');

  const col = {};
  (filas[filaCabecera] || []).forEach((celda, idx) => {
    const n = normalizarCabeceraNomina(celda);
    if (n === 'COD') col.numero = idx;
    else if (n === 'NOMBRE') col.nombre = idx;
    else if (n === 'RETRIBUC') col.retribuc = idx;
    else if (n === 'COSTESTRAB') col.costes_trab = idx;
    else if (n === 'VALORESP') col.valor_esp = idx;
    else if (n === 'COSTESEMP') col.costes_emp = idx;
    else if (n === 'RETIRPF') col.ret_irpf = idx;
    else if (n === 'OTRASRET') col.otras_ret = idx;
    else if (n === 'LIQUIDO') col.liquido = idx;
  });
  ['numero', 'nombre', 'retribuc', 'costes_emp', 'liquido'].forEach(k => {
    if (col[k] === undefined) throw new Error('No se reconoce el formato "Resumen Contable": falta la columna "' + k + '".');
  });

  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n * 100) / 100; };
  const empleados = [];
  for (let i = filaCabecera + 2; i < filas.length; i++) { // +2: se salta la fila en blanco tras la cabecera
    const fila = filas[i] || [];
    const numero = fila[col.numero];
    const nombre = fila[col.nombre];
    if (numero == null || nombre == null || String(nombre).trim() === '' || /^total/i.test(String(nombre).trim())) continue;
    const numeroInt = parseInt(numero);
    if (isNaN(numeroInt)) continue;
    const retribuc = num(fila[col.retribuc]), costesEmp = num(fila[col.costes_emp]), liquido = num(fila[col.liquido]);
    empleados.push({
      num_empleado: numeroInt, nombre: String(nombre).trim(),
      bruto: retribuc,
      dcto_irpf: -num(fila[col.ret_irpf]), otros_desc: -num(fila[col.otras_ret]),
      total_desctos: Math.round((liquido - retribuc) * 100) / 100, // negativo: Líquido - Retribuc.
      neto: liquido, bonificacion: num(fila[col.valor_esp]),
      prestac_it: 0, ss_empresa: costesEmp, total_ss: Math.round((costesEmp + num(fila[col.costes_trab])) * 100) / 100,
      coste_total: Math.round((retribuc + costesEmp) * 100) / 100
    });
  }
  if (empleados.length === 0) throw new Error('No se encontró ninguna fila de trabajador con datos en el archivo.');

  return { anio, mes, empresaNombre, empresaNif, empleados, formatoOrigen: 'resumen_contable' };
}

// Prueba un formato y, si no cuadra ("no tiene pinta de..."), el otro —
// así el usuario puede seleccionar de golpe archivos de ambos formatos (el
// histórico 2025/2026 mezcla los dos) sin tener que separarlos a mano.
function parsearArchivoNomina(buffer, nombreArchivo) {
  try {
    return parsearNominaXLS(buffer, nombreArchivo);
  } catch (errNominas) {
    try {
      return parsearResumenContableXLS(buffer);
    } catch (errResumen) {
      throw new Error('No coincide con ningún formato conocido. Como nóminas: ' + errNominas.message + ' Como Resumen Contable: ' + errResumen.message);
    }
  }
}

// ── Módulo Personal: TODOS los datos en una sola petición (28 sep 2026) ──
// Antes el panel pedía /api/nominas/anio por cada año (≈11 consultas cada
// vez, en dos rondas seguidas) en cada clic del submenú. Además, el 28 sep
// una consulta trivial a extras_detalle se quedó colgada 68 s y 180 s en
// Supabase (coincidiendo con el sync de Rentman) y la página se quedaba en
// "Cargando..." sin límite. Ahora:
//   - 7 consultas en paralelo con todos los años (son tablas pequeñas),
//   - cada consulta con límite de 15 s y un reintento,
//   - caché en memoria de 5 min, invalidada por cualquier escritura de
//     Personal (subir/borrar nóminas, departamentos, fusiones, extras).
let cachePersonalDatos = null; // { ts, data }
const TTL_CACHE_PERSONAL_MS = 5 * 60 * 1000;
app.use(['/api/nominas/subir', '/api/nominas/mes', '/api/empleados-departamento', '/api/empleados-alias',
  '/api/extras/sincronizar', '/api/extras-departamento', '/api/extras-alias', '/api/extras-form'], (req, res, next) => {
  if (req.method !== 'GET') {
    cachePersonalDatos = null;
    res.on('finish', () => { cachePersonalDatos = null; }); // por si alguien la rellenó mientras se escribía
  }
  next();
});
async function consultaSupabaseConReintento(crearConsulta, etiqueta) {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      const { data, error } = await crearConsulta().abortSignal(AbortSignal.timeout(15000));
      if (error) throw error;
      return data || [];
    } catch (err) {
      if (intento === 2) throw new Error(etiqueta + ': ' + (err && err.message ? err.message : err));
      console.warn('Personal: reintentando ' + etiqueta + ' tras error/timeout:', err && err.message);
    }
  }
}
async function selectTodoPersonal(tabla, columnas, orden) {
  const PAGINA = 1000;
  let todas = [], offset = 0;
  while (true) {
    const lote = await consultaSupabaseConReintento(() => {
      let q = supabase.from(tabla).select(columnas).range(offset, offset + PAGINA - 1);
      orden.forEach(campo => { q = q.order(campo); });
      return q;
    }, tabla);
    todas = todas.concat(lote);
    if (lote.length < PAGINA) break;
    offset += PAGINA;
  }
  return todas;
}
app.get('/api/personal/datos', requiereLogin, soloPersonal, async (req, res) => {
  try {
    if (req.query.refrescar !== '1' && cachePersonalDatos && Date.now() - cachePersonalDatos.ts < TTL_CACHE_PERSONAL_MS) {
      return res.json(cachePersonalDatos.data);
    }
    const [detalle, extrasHoja, movimientosHoja, departamentos, extrasDepartamentos, extrasAlias, empleadosAlias, registrosFormulario, inicioFormulario] = await Promise.all([
      selectTodoPersonal('nominas_detalle', '*', ['anio', 'mes', 'empresa_nombre', 'nombre', 'id']),
      selectTodoPersonal('extras_detalle', '*', ['anio', 'mes', 'nombre']),
      selectTodoPersonal('extras_movimientos', 'anio, mes, nombre, fecha, tipo, horas, importe, proyecto, origen', ['id']),
      selectTodoPersonal('empleados_departamento', '*', ['empresa_nombre', 'nombre', 'id']),
      selectTodoPersonal('extras_departamento', '*', ['nombre']),
      selectTodoPersonal('extras_alias', '*', ['nombre']),
      selectTodoPersonal('empleados_alias', '*', ['empresa_nif', 'formato_origen', 'num_empleado']),
      selectTodoPersonal('extras_registros', '*', ['id']),
      leerInicioFormularioExtras()
    ]);
    const { extras, movimientos } = combinarExtrasHojaYFormulario(extrasHoja, movimientosHoja, registrosFormulario, inicioFormulario.ym);
    const porAnio = {};
    const delAnio = (a) => (porAnio[a] = porAnio[a] || { detalle: [], extras: [], movimientos: [] });
    detalle.forEach(d => delAnio(d.anio).detalle.push(d));
    extras.forEach(e => delAnio(e.anio).extras.push(e));
    movimientos.forEach(m => delAnio(m.anio).movimientos.push(m));
    const anios = Object.keys(porAnio).map(Number);
    const aniosDisponibles = [];
    if (anios.length) for (let a = Math.min(...anios); a <= Math.max(...anios); a++) aniosDisponibles.push(a);
    const data = {
      ok: true, por_anio: porAnio, anios_disponibles: aniosDisponibles, departamentos,
      extras_departamentos: extrasDepartamentos, extras_alias: extrasAlias, empleados_alias: empleadosAlias,
      inicio_formulario_extras: inicioFormulario.texto,
      generado: new Date().toISOString()
    };
    cachePersonalDatos = { ts: Date.now(), data };
    res.json(data);
  } catch (err) {
    console.error('Error en /api/personal/datos:', err);
    res.status(500).json({ error: 'Error al leer datos de Personal: ' + err.message });
  }
});

// GET del año completo de TODO Personal (nóminas + extras) + las 2 listas
// de departamentos. El frontend construye desde aquí el histórico de
// nóminas/extras, el informe (por depto/trabajador, meses seleccionables) y
// las 2 config de departamentos, sin más idas y vueltas al servidor.
app.get('/api/nominas/anio', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio) || new Date().getFullYear();
    // Primer y último año con datos (nóminas o extras) — para ofrecer en el
    // Informe los años comparables sin pedir cada año a ciegas.
    const extremoAnio = (tabla, asc) => supabase.from(tabla).select('anio').order('anio', { ascending: asc }).limit(1);
    const [detalleResp, deptoResp, extrasResp, extrasDeptoResp, extrasAliasResp, empleadosAliasResp, ...extremosResp] = await Promise.all([
      supabase.from('nominas_detalle').select('*').eq('anio', anio).order('mes').order('empresa_nombre').order('nombre'),
      supabase.from('empleados_departamento').select('*').order('empresa_nombre').order('nombre'),
      supabase.from('extras_detalle').select('*').eq('anio', anio).order('mes').order('nombre'),
      supabase.from('extras_departamento').select('*').order('nombre'),
      supabase.from('extras_alias').select('*').order('nombre'),
      supabase.from('empleados_alias').select('*'),
      extremoAnio('nominas_detalle', true), extremoAnio('nominas_detalle', false),
      extremoAnio('extras_detalle', true), extremoAnio('extras_detalle', false)
    ]);
    const movimientos = await selectAll('extras_movimientos', 'mes, nombre, fecha, tipo, horas, importe, proyecto, origen', q => q.eq('anio', anio).order('id'));
    const aniosExtremos = extremosResp.flatMap(r => (r.data || []).map(f => f.anio));
    const aniosDisponibles = [];
    if (aniosExtremos.length) for (let a = Math.min(...aniosExtremos); a <= Math.max(...aniosExtremos); a++) aniosDisponibles.push(a);
    if (detalleResp.error) throw detalleResp.error;
    if (deptoResp.error) throw deptoResp.error;
    if (extrasResp.error) throw extrasResp.error;
    if (extrasDeptoResp.error) throw extrasDeptoResp.error;
    if (extrasAliasResp.error) throw extrasAliasResp.error;
    if (empleadosAliasResp.error) throw empleadosAliasResp.error;
    res.json({
      ok: true, anio, detalle: detalleResp.data || [], departamentos: deptoResp.data || [],
      extras: extrasResp.data || [], extras_departamentos: extrasDeptoResp.data || [], extras_alias: extrasAliasResp.data || [],
      empleados_alias: empleadosAliasResp.data || [], anios_disponibles: aniosDisponibles,
      movimientos
    });
  } catch (err) {
    console.error('Error en /api/nominas/anio:', err);
    res.status(500).json({ error: 'Error al leer datos de Personal: ' + err.message });
  }
});

// Actividad del año para Personal · Análisis (28 sep 2026): facturación
// mensual SIN IVA (el coste de personal no lleva IVA; Cierre Mensual usa
// con IVA porque cuadra contra caja) y nº de proyectos no cancelados por
// mes de inicio del evento (o de entrega si no hay fecha de evento). Solo
// hay datos desde que se sincroniza Rentman → Supabase (2026).
app.get('/api/personal/actividad', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio) || new Date().getFullYear();
    const desde = anio + '-01-01T00:00:00Z', hasta = (anio + 1) + '-01-01T00:00:00Z';
    const [facturas, proyectos] = await Promise.all([
      selectAll('facturas', 'fecha_emision_ts, importe_sin_iva', q => q.gte('fecha_emision_ts', desde).lt('fecha_emision_ts', hasta)),
      selectAll('proyectos', 'evento_inicio_ts, entrega_ts, cancelado', q => q.or(
        'and(evento_inicio_ts.gte.' + desde + ',evento_inicio_ts.lt.' + hasta + '),and(evento_inicio_ts.is.null,entrega_ts.gte.' + desde + ',entrega_ts.lt.' + hasta + ')'))
    ]);
    const facturacion = {}, numProyectos = {};
    facturas.forEach(f => {
      const mes = new Date(f.fecha_emision_ts).getUTCMonth() + 1;
      facturacion[mes] = Math.round(((facturacion[mes] || 0) + (parseFloat(f.importe_sin_iva) || 0)) * 100) / 100;
    });
    proyectos.forEach(p => {
      if (p.cancelado) return;
      const mes = new Date(p.evento_inicio_ts || p.entrega_ts).getUTCMonth() + 1;
      numProyectos[mes] = (numProyectos[mes] || 0) + 1;
    });
    res.json({ ok: true, anio, facturacion, proyectos: numProyectos, con_datos: facturas.length > 0 || proyectos.length > 0 });
  } catch (err) {
    console.error('Error en /api/personal/actividad:', err);
    res.status(500).json({ error: 'Error al leer la actividad: ' + err.message });
  }
});

// Admite varios archivos a la vez (histórico: seleccionar de golpe todos
// los .xls de 2025 + lo que falte de 2026, en vez de subirlos uno a uno).
// Cada archivo es independiente — si uno falla (formato raro, mes duplicado
// con datos distintos...) no aborta el resto, se reporta por archivo.
app.post('/api/nominas/subir', requiereLogin, soloPersonal, (req, res, next) => {
  uploadNomina.array('archivos', 40)(req, res, (err) => {
    if (err) return res.status(400).json({ error: 'Error al subir los archivos: ' + err.message });
    next();
  });
}, async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'No se han recibido archivos.' });
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    const ahora = new Date().toISOString();

    const resultados = [];
    const filasNominas = [];
    // Clave "empresa_nif|formato_origen" — el número de trabajador SOLO es
    // único dentro del mismo formato (ver comentario junto a
    // parsearResumenContableXLS: el mismo código puede ser una persona
    // distinta en cada formato).
    const empleadosPorFormato = new Map();
    const empresasNifVistos = new Set();

    for (const [indiceArchivo, archivo] of req.files.entries()) {
      try {
        const { anio, mes, empresaNombre, empresaNif, empleados, formatoOrigen } = parsearArchivoNomina(archivo.buffer, archivo.originalname);
        empleados.forEach(e => filasNominas.push({
          _archivo: indiceArchivo,
          anio, mes, empresa_nif: empresaNif, empresa_nombre: empresaNombre, formato_origen: formatoOrigen,
          num_empleado: e.num_empleado, nombre: e.nombre,
          bruto: e.bruto, dcto_irpf: e.dcto_irpf, otros_desc: e.otros_desc, total_desctos: e.total_desctos,
          neto: e.neto, bonificacion: e.bonificacion, prestac_it: e.prestac_it, ss_empresa: e.ss_empresa,
          total_ss: e.total_ss, coste_total: e.coste_total, subido_por: usuario, updated_at: ahora
        }));
        const claveFormato = empresaNif + '|' + formatoOrigen;
        if (!empleadosPorFormato.has(claveFormato)) empleadosPorFormato.set(claveFormato, new Map());
        const mapaEmp = empleadosPorFormato.get(claveFormato);
        empleados.forEach(e => mapaEmp.set(e.num_empleado, {
          empresa_nif: empresaNif, empresa_nombre: empresaNombre, formato_origen: formatoOrigen,
          num_empleado: e.num_empleado, nombre: e.nombre
        }));
        empresasNifVistos.add(empresaNif);
        const totalCoste = Math.round(empleados.reduce((s, e) => s + e.coste_total, 0) * 100) / 100;
        resultados.push({ archivo: archivo.originalname, ok: true, anio, mes, empresa: empresaNombre, formato: formatoOrigen, num_empleados: empleados.length, total_coste: totalCoste });
      } catch (errArchivo) {
        resultados.push({ archivo: archivo.originalname, ok: false, error: errArchivo.message });
      }
    }

    // Un mismo trabajador puede venir en varias filas del mes (ej. dos
    // nóminas: la ordinaria y atrasos/paga extra, o el mismo archivo elegido
    // dos veces). Postgres no admite dos filas con la misma clave en un
    // upsert ("ON CONFLICT DO UPDATE command cannot affect row a second
    // time", julio 2026) → se suman en una sola fila, que es su coste real.
    const CAMPOS_NUMERICOS_NOMINA = ['bruto', 'dcto_irpf', 'otros_desc', 'total_desctos', 'neto', 'bonificacion', 'prestac_it', 'ss_empresa', 'total_ss', 'coste_total'];
    const porClaveNomina = new Map();
    const archivosPorClave = new Map();
    filasNominas.forEach((f, idx) => {
      const k = [f.anio, f.mes, f.empresa_nif, f.formato_origen, f.num_empleado].join('|');
      const previa = porClaveNomina.get(k);
      // Repetido en OTRO archivo (mismo mes elegido dos veces): el último sustituye, no se suma.
      if (!previa || previa._archivo !== f._archivo) { porClaveNomina.set(k, { ...f }); archivosPorClave.delete(k); return; }
      CAMPOS_NUMERICOS_NOMINA.forEach(c => { previa[c] = Math.round(((previa[c] || 0) + (f[c] || 0)) * 100) / 100; });
      archivosPorClave.set(k, (archivosPorClave.get(k) || 1) + 1);
    });
    const filasUnidas = [...porClaveNomina.values()].map(({ _archivo, ...resto }) => resto);
    const unificados = [...archivosPorClave.entries()].map(([k, n]) => ({ nombre: porClaveNomina.get(k).nombre, mes: porClaveNomina.get(k).mes, filas: n }));

    if (filasUnidas.length > 0) {
      const { error: errNominas } = await supabase.from('nominas_detalle')
        .upsert(filasUnidas, { onConflict: 'anio,mes,empresa_nif,formato_origen,num_empleado' });
      if (errNominas) throw errNominas;

      // Trabajadores nuevos entran en la config sin departamento (ignoreDuplicates
      // respeta el departamento ya asignado si el trabajador ya existía).
      const todosEmpleados = [...empleadosPorFormato.values()].flatMap(m => [...m.values()]);
      const { error: errEmp } = await supabase.from('empleados_departamento')
        .upsert(todosEmpleados, { onConflict: 'empresa_nif,formato_origen,num_empleado', ignoreDuplicates: true });
      if (errEmp) throw errEmp;
    }

    let sinClasificar = [];
    if (empresasNifVistos.size > 0) {
      const { data, error: errSin } = await supabase.from('empleados_departamento')
        .select('empresa_nif, formato_origen, num_empleado, nombre').in('empresa_nif', [...empresasNifVistos]).is('departamento', null);
      if (errSin) throw errSin;
      sinClasificar = data || [];
    }

    res.json({ ok: true, resultados, sin_departamento: sinClasificar, unificados });
  } catch (err) {
    console.error('Error en /api/nominas/subir:', err);
    res.status(500).json({ error: 'Error al procesar las nóminas: ' + err.message });
  }
});

// Corrige un mes/empresa subido por error (no hace falta para el uso normal:
// volver a subir el mismo mes ya sustituye los datos fila a fila).
app.delete('/api/nominas/mes', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio), mes = parseInt(req.query.mes), empresaNif = req.query.empresa_nif, formatoOrigen = req.query.formato_origen;
    if (!anio || !mes || !empresaNif) return res.status(400).json({ error: 'Faltan parámetros (anio, mes, empresa_nif).' });
    let q = supabase.from('nominas_detalle').delete().eq('anio', anio).eq('mes', mes).eq('empresa_nif', empresaNif);
    if (formatoOrigen) q = q.eq('formato_origen', formatoOrigen);
    const { error } = await q;
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en DELETE /api/nominas/mes:', err);
    res.status(500).json({ error: 'Error al eliminar: ' + err.message });
  }
});

app.post('/api/empleados-departamento', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const asignaciones = req.body.asignaciones || [];
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) return res.status(400).json({ error: 'Nada que guardar.' });
    const filas = asignaciones.map(a => ({
      empresa_nif: a.empresa_nif, empresa_nombre: a.empresa_nombre, formato_origen: a.formato_origen || 'nominas_gestoria',
      num_empleado: parseInt(a.num_empleado), nombre: a.nombre, departamento: a.departamento || null,
      // Fijo discontinuo (28 sep 2026): inactivo que volverá — en el
      // histórico sale como "fijo discontinuo" en vez de baja.
      fijo_discontinuo: !!a.fijo_discontinuo,
      // Baja manual (oct 2026, sql/empleados_baja_manual.sql): mes AAAAMM en
      // que se marcó. Vale hasta que tenga una nómina de un mes posterior.
      baja_desde: parseInt(a.baja_desde) || null,
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabase.from('empleados_departamento').upsert(filas, { onConflict: 'empresa_nif,formato_origen,num_empleado' });
    if (error) throw error;
    res.json({ ok: true, guardadas: filas.length });
  } catch (err) {
    console.error('Error en POST /api/empleados-departamento:', err);
    res.status(500).json({ error: 'Error al guardar: ' + err.message });
  }
});

// Fusiona un trabajador de un formato antiguo (ej. código de Resumen
// Contable 2025) con su equivalente en el formato actual — solo afecta a
// cómo se agrupa "por trabajador" en el Informe, NO al reparto por
// departamento de Cierre Mensual (ese ya es correcto con formato_origen en
// la clave de empleados_departamento, se fusione o no a la persona).
app.post('/api/empleados-alias', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const asignaciones = req.body.asignaciones || [];
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) return res.status(400).json({ error: 'Nada que guardar.' });
    const filas = asignaciones.map(a => ({
      empresa_nif: a.empresa_nif, formato_origen: a.formato_origen, num_empleado: parseInt(a.num_empleado),
      num_empleado_canonico: a.num_empleado_canonico ? parseInt(a.num_empleado_canonico) : null,
      formato_canonico: a.num_empleado_canonico && a.formato_canonico ? a.formato_canonico : null,
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabase.from('empleados_alias').upsert(filas, { onConflict: 'empresa_nif,formato_origen,num_empleado' });
    if (error) throw error;
    res.json({ ok: true, guardadas: filas.length });
  } catch (err) {
    console.error('Error en POST /api/empleados-alias:', err);
    res.status(500).json({ error: 'Error al guardar: ' + err.message });
  }
});

// ================================================================
// GASTOS DE PERSONAL — EXTRAS (11 sep 2026) — Financiero → Personal →
// Extras. Segundo gasto de Personal, junto a Nóminas: horas extra/festivos
// pagadas, llevadas por el usuario en la hoja "HORAS EXTRAS 2026" (una
// pestaña "PAGOS <MES> <AÑO>" por mes, con el total ya calculado por
// trabajador en la columna "A PAGAR (€)" — la propia hoja también lleva el
// saldo de días de descanso compensados, que no es gasto en € y no se lee
// aquí). Se sincroniza con un botón manual (igual que "Actualizar facturas"
// en Facturas Proveedores) en vez de leerse en vivo en cada carga, para no
// depender de Google en cada visita a Cierre Mensual.
//
// Los nombres en esta hoja son informales ("Conchi", "Joaquin", sin
// apellidos) y no se corresponden 1:1 con el "APELLIDOS, Nombre" de
// nominas_detalle. Primera versión (11 sep 2026) los llevaba en un reparto a
// departamento independiente sin cruzarlos; a petición del usuario (mismo
// día) se añadió extras_alias para vincular cada nombre de Extras a un
// trabajador concreto de Nóminas — el departamento entonces se hereda del
// trabajador vinculado (empleados_departamento) y extras_departamento queda
// como reserva solo para quien aparece en Extras pero no tiene nómina
// vinculada (personal eventual, por ejemplo). El emparejamiento se sugiere
// en el frontend por coincidencia de palabras del nombre (ver
// sugerirEmpleadoParaExtra en index.html) pero SIEMPRE requiere confirmar y
// Guardar — nunca se vincula solo.
//
// Tablas Supabase nuevas - crear UNA VEZ desde el SQL editor de Supabase:
//   create table extras_detalle (
//     id bigint generated always as identity primary key,
//     anio integer not null,
//     mes integer not null,
//     nombre text not null,
//     extras integer not null default 0,
//     importe numeric not null default 0,
//     updated_at timestamptz not null default now(),
//     unique (anio, mes, nombre)
//   );
//   create table extras_departamento (
//     nombre text primary key,
//     departamento text,
//     updated_at timestamptz not null default now()
//   );
//   create table extras_alias (
//     nombre text primary key,
//     empresa_nif text,
//     formato_origen text,
//     num_empleado integer,
//     updated_at timestamptz not null default now()
//   );
// ================================================================

// Parser CSV mínimo para el export de gviz (siempre entrecomilla cada
// campo y escapa comillas internas como "" — no hace falta más).
function parseCSVGoogle(texto) {
  const filas = [];
  let fila = [], campo = '', dentroComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentroComillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') dentroComillas = false;
      else campo += c;
    } else if (c === '"') dentroComillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); campo = ''; filas.push(fila); fila = [];
    } else campo += c;
  }
  if (campo !== '' || fila.length > 0) { fila.push(campo); filas.push(fila); }
  return filas.filter(f => f.length > 1 || f[0] !== '');
}

// "€5.388,00" / "€50,00" (formato español: punto miles, coma decimal) → número.
function euroEspanolANumero(v) {
  if (v == null) return 0;
  const s = String(v).replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}

// Lee en vivo la pestaña "PAGOS <MES> <AÑO>" de la hoja de Extras. OJO: si
// la pestaña no existe todavía (mes sin cerrar), gviz NO da error — devuelve
// en silencio la primera pestaña del libro ("Respuestas de formulario 1"),
// así que se valida que la cabecera tenga pinta de tabla de pagos antes de
// confiar en el resultado; si no, se trata como "sin datos este mes".
async function leerPagosExtrasDelMes(anio, mes) {
  const nombrePestana = 'PAGOS ' + MESES_ES[mes].toUpperCase() + ' ' + anio;
  const url = `https://docs.google.com/spreadsheets/d/${EXTRAS_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(nombrePestana)}`;
  const resp = await fetch(url);
  if (!resp.ok) return { encontrado: false, empleados: [] };
  const filas = parseCSVGoogle(await resp.text());
  if (filas.length < 2) return { encontrado: false, empleados: [] };
  const cabecera = filas[0].map(normalizarCabeceraNomina);
  if (!cabecera.some(c => c.includes('APAGAR'))) return { encontrado: false, empleados: [] };
  const colExtras = cabecera.findIndex(c => c === 'EXTRAS');
  const colImporte = cabecera.findIndex(c => c.includes('APAGAR'));
  const empleados = [];
  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const nombre = (fila[0] || '').trim();
    if (!nombre || nombre.toUpperCase().startsWith('TOTAL')) continue;
    empleados.push({ nombre, extras: parseInt(fila[colExtras]) || 0, importe: euroEspanolANumero(fila[colImporte]) });
  }
  return { encontrado: true, empleados };
}

// Detalle por movimiento (28 sep 2026) — tabla extras_movimientos (ver
// sql/extras_movimientos.sql): un registro por extra con tipo (Hora Extra,
// Domingo, Nocturno, Festivo, Descanso Disfrutado...), horas, importe y
// proyecto, para el análisis de extras (horas vs festivos, quién acumula,
// relación con la actividad). Sale de la pestaña del formulario de la misma
// hoja; extras_detalle (A PAGAR por mes) sigue siendo la fuente de los
// importes totales. 2025 viene del Excel (origen 'excel_2025', fijo).
async function leerMovimientosExtras(anio) {
  const url = `https://docs.google.com/spreadsheets/d/${EXTRAS_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Respuestas de formulario 1')}`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const filas = parseCSVGoogle(await resp.text());
  if (filas.length < 2) return null;
  const cab = filas[0].map(normalizarCabeceraNomina);
  const col = (pred) => cab.findIndex(pred);
  const cTrab = col(c => c === 'TRABAJADOR'), cFecha = col(c => c === 'FECHA'), cProy = col(c => c.includes('PROYECTO')),
    cTipo = col(c => c.includes('TIPOEXTRA')), cHoras = col(c => c.includes('HORAS')), cImp = col(c => c.startsWith('IMPORTE')),
    cMes = col(c => c === 'MES'), cComp = col(c => c.startsWith('COMPENSACI'));
  if (cTrab < 0 || cTipo < 0 || cImp < 0) return null; // no es la pestaña esperada
  const movimientos = [];
  for (let i = 1; i < filas.length; i++) {
    const f = filas[i];
    const nombre = (f[cTrab] || '').trim(), tipo = (f[cTipo] || '').trim();
    if (!nombre || !tipo) continue;
    const mFecha = String(f[cFecha] || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const mMes = String(cMes >= 0 ? f[cMes] || '' : '').match(/^(\d{4})-(\d{2})/);
    const anioMov = mMes ? parseInt(mMes[1]) : (mFecha ? parseInt(mFecha[3]) : null);
    const mes = mMes ? parseInt(mMes[2]) : (mFecha ? parseInt(mFecha[2]) : null);
    if (anioMov !== anio || !mes) continue;
    movimientos.push({
      anio, mes, nombre, tipo,
      fecha: mFecha ? `${mFecha[3]}-${mFecha[2].padStart(2, '0')}-${mFecha[1].padStart(2, '0')}` : null,
      horas: parseFloat(String(f[cHoras] || '').replace(',', '.')) || 0,
      importe: euroEspanolANumero(f[cImp]),
      proyecto: cProy >= 0 ? ((f[cProy] || '').trim() || null) : null,
      compensacion: cComp >= 0 ? ((f[cComp] || '').trim() || null) : null,
      origen: 'formulario'
    });
  }
  return movimientos;
}

// Años anteriores a la hoja "HORAS EXTRAS 2026" (2025: abr–oct, importado
// una vez desde "HORAS NOE 2025.xlsx", 28 sep 2026 — ver sql/extras_2025.sql)
// son histórico fijo: nunca se sincronizan desde la hoja.
const EXTRAS_PRIMER_ANIO_HOJA = 2026;

app.post('/api/extras/sincronizar', requiereLogin, soloPersonal, async (req, res) => {
  // Oct 2026: retirado. Los extras van por el formulario propio desde sep
  // 2026 y el histórico de la hoja ya está importado; el panel no lee Google.
  return res.status(410).json({ error: 'Ya no se sincroniza con la hoja de Google: los extras se registran en el formulario del panel' });
  // eslint-disable-next-line no-unreachable
  try {
    const anio = parseInt(req.query.anio) || new Date().getFullYear();
    if (anio < EXTRAS_PRIMER_ANIO_HOJA) return res.status(400).json({ error: 'Los extras de ' + anio + ' son histórico importado (fijo) y no se sincronizan desde la hoja.' });
    const mesesSincronizados = [], mesesSinDatos = [];
    const filasExtras = [], nombresVistos = new Map();
    // Desde el mes de inicio del formulario de ORUM Central la hoja ya no manda.
    const inicioFormulario = await leerInicioFormularioExtras();

    for (let mes = 1; mes <= 12; mes++) {
      if (anio * 100 + mes >= inicioFormulario.ym) break;
      const { encontrado, empleados } = await leerPagosExtrasDelMes(anio, mes);
      if (!encontrado) { mesesSinDatos.push(mes); continue; }
      mesesSincronizados.push(mes);
      empleados.forEach(e => {
        filasExtras.push({ anio, mes, nombre: e.nombre, extras: e.extras, importe: e.importe, updated_at: new Date().toISOString() });
        nombresVistos.set(e.nombre, true);
      });
    }

    if (filasExtras.length > 0) {
      const { error: errExtras } = await supabase.from('extras_detalle').upsert(filasExtras, { onConflict: 'anio,mes,nombre' });
      if (errExtras) throw errExtras;
      const { error: errDepto } = await supabase.from('extras_departamento')
        .upsert([...nombresVistos.keys()].map(nombre => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
      if (errDepto) throw errDepto;
      // Placeholder sin vincular — ignoreDuplicates respeta un vínculo ya guardado.
      const { error: errAlias } = await supabase.from('extras_alias')
        .upsert([...nombresVistos.keys()].map(nombre => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
      if (errAlias) throw errAlias;
    }

    // Detalle del formulario: se reemplaza entero el del año (el formulario
    // es la fuente viva; borrar y reinsertar recoge ediciones y borrados).
    const leidos = await leerMovimientosExtras(anio);
    const movimientos = leidos ? leidos.filter(m => anio * 100 + m.mes < inicioFormulario.ym) : null;
    if (movimientos) {
      const { error: errDel } = await supabase.from('extras_movimientos').delete().eq('anio', anio).eq('origen', 'formulario');
      if (errDel) throw errDel;
      if (movimientos.length > 0) {
        const { error: errMov } = await supabase.from('extras_movimientos').insert(movimientos);
        if (errMov) throw errMov;
      }
    }

    // Transición al formulario de ORUM Central: lo nuevo del Google Form desde el mes de inicio entra como pendiente.
    const importadosFormulario = await importarGoogleFormAlFormularioOrum(anio, leidos, inicioFormulario.ym);

    res.json({ ok: true, anio, meses_sincronizados: mesesSincronizados, meses_sin_datos: mesesSinDatos, total_trabajadores: nombresVistos.size, movimientos: movimientos ? movimientos.length : null, importados_formulario: importadosFormulario });
  } catch (err) {
    console.error('Error en /api/extras/sincronizar:', err);
    res.status(500).json({ error: 'Error al sincronizar extras: ' + err.message });
  }
});

app.post('/api/extras-departamento', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const asignaciones = req.body.asignaciones || [];
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) return res.status(400).json({ error: 'Nada que guardar.' });
    const filas = asignaciones.map(a => ({ nombre: a.nombre, departamento: a.departamento || null, updated_at: new Date().toISOString() }));
    const { error } = await supabase.from('extras_departamento').upsert(filas, { onConflict: 'nombre' });
    if (error) throw error;
    res.json({ ok: true, guardadas: filas.length });
  } catch (err) {
    console.error('Error en POST /api/extras-departamento:', err);
    res.status(500).json({ error: 'Error al guardar: ' + err.message });
  }
});

// Vincula un nombre de Extras a un trabajador concreto de Nóminas (para que
// herede su departamento en vez de necesitar uno propio). asignaciones con
// empresa_nif/num_empleado en null desvinculan (vuelve a depender de
// extras_departamento como reserva).
app.post('/api/extras-alias', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const asignaciones = req.body.asignaciones || [];
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) return res.status(400).json({ error: 'Nada que guardar.' });
    const filas = asignaciones.map(a => ({
      nombre: a.nombre,
      empresa_nif: a.empresa_nif || null,
      formato_origen: a.formato_origen || null,
      num_empleado: a.num_empleado ? parseInt(a.num_empleado) : null,
      // revisado (28 sep 2026): lo guardado a mano ya no recibe sugerencia
      // automática — así "Sin vincular" se respeta en vez de volver a
      // proponerse el mismo trabajador cada vez que se abre Configuración.
      revisado: true,
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabase.from('extras_alias').upsert(filas, { onConflict: 'nombre' });
    if (error) throw error;
    res.json({ ok: true, guardadas: filas.length });
  } catch (err) {
    console.error('Error en POST /api/extras-alias:', err);
    res.status(500).json({ error: 'Error al guardar: ' + err.message });
  }
});

// ================================================================
// FORMULARIO DE EXTRAS DE ORUM CENTRAL (28 sep 2026) — sustituye al Google
// Form "HORAS EXTRAS 2026". Flujo: el responsable REGISTRA (rol Logística,
// Dirección o Contabilidad) → Dirección/Contabilidad APRUEBA o RECHAZA → al
// pagar el mes se marca PAGADO. Solo lo aprobado/pagado cuenta como coste
// (Informe, Análisis, Histórico, Cierre Mensual).
//
// Tablas (sql/extras_formulario.sql): extras_tarifas (precios con vigencia:
// cambiar un precio = fila nueva con vigente_desde, lo ya registrado
// conserva su importe), extras_registros, extras_saldo_inicial (días de
// descanso pendientes de antes del formulario), extras_config
// (inicio_formulario = primer mes que ya NO se lee de la hoja de Google).
//
// Reglas (las mismas que tenía el Google Form): Hora Extra por horas
// (admite negativas para descontar), Domingo/Festivo/Nocturno/Sábado tarde
// importe fijo y generan 1 día de descanso, Descanso Disfrutado resta 1 día
// del saldo (0 €), Plus/Descuento importe libre (Descuento siempre en negativo).
// ================================================================
const ROLES_REGISTRO_EXTRAS = ['Direccion', 'Contabilidad', 'Logistica'];
function puedeRegistrarExtras(req, res, next) {
  if (!ROLES_REGISTRO_EXTRAS.includes(req.session.usuario.rol)) return res.status(403).json({ error: 'No autorizado para registrar extras' });
  next();
}
const esGestorExtras = (req) => ROLES_PERSONAL.includes(req.session.usuario.rol);
const ESTADOS_EXTRAS_QUE_CUENTAN = ['aprobado', 'pagado'];

async function leerInicioFormularioExtras() {
  const { data } = await supabase.from('extras_config').select('valor').eq('clave', 'inicio_formulario').maybeSingle();
  const v = (data && data.valor) || '2026-09';
  const [a, m] = v.split('-').map(Number);
  return { texto: v, ym: a * 100 + m };
}
function tarifaVigente(tarifas, tipo, fechaISO) {
  return tarifas.filter(t => t.tipo === tipo && t.vigente_desde <= fechaISO)
    .sort((a, b) => a.vigente_desde === b.vigente_desde ? b.id - a.id : (a.vigente_desde < b.vigente_desde ? 1 : -1))[0] || null;
}
// Calcula importe/horas/descanso de un registro según la tarifa vigente en su
// fecha — el servidor no se fía del importe que mande el navegador salvo en
// los tipos de importe libre.
function calcularRegistroExtra(tarifas, { fecha, tipo, horas, importe }) {
  const t = tarifaVigente(tarifas, tipo, fecha);
  if (!t) throw new Error('No hay tarifa vigente para "' + tipo + '" el ' + fecha + '.');
  if (!t.activo) throw new Error('El tipo "' + tipo + '" está desactivado.');
  const h = Math.round((parseFloat(String(horas).replace(',', '.')) || 0) * 100) / 100;
  const imp = Math.round((parseFloat(String(importe).replace(',', '.')) || 0) * 100) / 100;
  if (t.modo === 'por_hora') {
    if (!h) throw new Error('Indica el número de horas (en negativo para descontar).');
    return { horas: h, importe: Math.round(h * parseFloat(t.importe) * 100) / 100, genera_descanso: !!t.genera_descanso };
  }
  if (t.modo === 'fijo') return { horas: 0, importe: parseFloat(t.importe), genera_descanso: !!t.genera_descanso };
  if (t.modo === 'descanso') return { horas: 0, importe: 0, genera_descanso: false };
  if (!imp) throw new Error('Indica el importe.');
  return { horas: 0, importe: /descuento/i.test(tipo) ? -Math.abs(imp) : imp, genera_descanso: !!t.genera_descanso };
}
// Lista de trabajadores para el formulario: una entrada por persona (los del
// formato antiguo ya fusionados no se repiten), activos = con nómina en el
// último mes subido. Solo nombre y departamento — nada de sueldos, porque
// también lo ve el rol Logística.
async function trabajadoresParaExtras() {
  const [depto, alias, ultimo] = await Promise.all([
    selectTodoPersonal('empleados_departamento', 'empresa_nif, formato_origen, num_empleado, nombre, departamento, fijo_discontinuo, baja_desde', ['empresa_nombre', 'nombre', 'id']),
    selectTodoPersonal('empleados_alias', '*', ['empresa_nif', 'formato_origen', 'num_empleado']),
    consultaSupabaseConReintento(() => supabase.from('nominas_detalle').select('anio, mes').order('anio', { ascending: false }).order('mes', { ascending: false }).limit(1), 'ultimo mes nomina')
  ]);
  const ult = ultimo[0];
  const presentes = new Set();
  const ultYM = ult ? ult.anio * 100 + ult.mes : 0;
  if (ult) {
    const ultFilas = await consultaSupabaseConReintento(() => supabase.from('nominas_detalle').select('empresa_nif, formato_origen, num_empleado').eq('anio', ult.anio).eq('mes', ult.mes), 'nominas ultimo mes');
    ultFilas.forEach(f => presentes.add(f.empresa_nif + '|' + (f.formato_origen || 'nominas_gestoria') + '|' + f.num_empleado));
  }
  const fusionados = new Set(alias.filter(a => a.num_empleado_canonico).map(a => a.empresa_nif + '|' + a.formato_origen + '|' + a.num_empleado));
  return depto.filter(d => !fusionados.has(d.empresa_nif + '|' + (d.formato_origen || 'nominas_gestoria') + '|' + d.num_empleado)).map(d => {
    const f = d.formato_origen || 'nominas_gestoria';
    const activo = presentes.has(d.empresa_nif + '|' + f + '|' + d.num_empleado);
    // Baja manual: cuenta mientras no tenga nómina de un mes posterior a la baja
    const bajaManual = d.baja_desde && !(activo && ultYM > d.baja_desde);
    return { empresa_nif: d.empresa_nif, formato_origen: f, num_empleado: d.num_empleado, nombre: d.nombre, departamento: d.departamento, estado: bajaManual ? 'baja' : activo ? 'activo' : (d.fijo_discontinuo ? 'discontinuo' : 'baja') };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre));
}
// Extras que cuentan como coste para un año: los de la hoja de Google SOLO
// de los meses anteriores al inicio del formulario + los registros del
// formulario aprobados/pagados. Devuelve filas con la misma forma que
// extras_detalle / extras_movimientos; las del formulario llevan además la
// clave del trabajador (empresa_nif, formato_origen, num_empleado) para no
// depender de vincular nombres.
function combinarExtrasHojaYFormulario(extrasHoja, movimientosHoja, registros, inicioYM) {
  const antesDelInicio = (x) => parseInt(x.anio) * 100 + parseInt(x.mes) < inicioYM;
  const extras = extrasHoja.filter(antesDelInicio);
  const movimientos = movimientosHoja.filter(antesDelInicio);
  registros.filter(r => ESTADOS_EXTRAS_QUE_CUENTAN.includes(r.estado)).forEach(r => {
    const clave = r.empresa_nif ? { empresa_nif: r.empresa_nif, formato_origen: r.formato_origen, num_empleado: r.num_empleado } : {};
    const nombre = r.nombre_libre || r.nombre_trabajador;
    if (parseFloat(r.importe)) extras.push({ anio: r.anio, mes: r.mes, nombre, importe: parseFloat(r.importe), origen: 'formulario_orum', ...clave });
    movimientos.push({ anio: r.anio, mes: r.mes, nombre, fecha: r.fecha, tipo: r.tipo, horas: parseFloat(r.horas) || 0, importe: parseFloat(r.importe) || 0, proyecto: r.proyecto, origen: 'formulario_orum', ...clave });
  });
  return { extras, movimientos };
}

// Transición: lo que se siga apuntando en el Google Form a partir del mes de
// inicio se importa al formulario de ORUM Central como "pendiente" (se
// llama desde Sincronizar). Sin duplicar: se cuentan los registros iguales
// (fecha, trabajador, tipo, horas, importe, proyecto) ya importados y solo se
// añaden los que falten — el Google Form tiene extras idénticos legítimos
// (ej. dos pluses de 50 € el mismo día).
async function importarGoogleFormAlFormularioOrum(anio, movimientosGoogle, inicioYM) {
  const nuevos = (movimientosGoogle || []).filter(m => anio * 100 + m.mes >= inicioYM);
  if (!nuevos.length) return 0;
  const [alias, depto, tarifas, yaImportados] = await Promise.all([
    selectTodoPersonal('extras_alias', 'nombre, empresa_nif, formato_origen, num_empleado', ['nombre']),
    selectTodoPersonal('empleados_departamento', 'empresa_nif, formato_origen, num_empleado, nombre', ['id']),
    selectTodoPersonal('extras_tarifas', '*', ['id']),
    consultaSupabaseConReintento(() => supabase.from('extras_registros').select('fecha, empresa_nif, formato_origen, num_empleado, nombre_libre, tipo, horas, importe, proyecto').eq('anio', anio).eq('origen', 'google_form'), 'importados google')
  ]);
  const aliasPorNombre = {};
  alias.forEach(a => { if (a.empresa_nif && a.num_empleado) aliasPorNombre[a.nombre] = a; });
  const claveDedup = (r) => [r.fecha, r.empresa_nif ? r.empresa_nif + '|' + r.formato_origen + '|' + r.num_empleado : 'libre|' + r.nombre_libre, r.tipo, (Number(r.horas) || 0).toFixed(2), (Number(r.importe) || 0).toFixed(2), r.proyecto || ''].join('§');
  const existentes = new Map();
  yaImportados.forEach(r => { const k = claveDedup(r); existentes.set(k, (existentes.get(k) || 0) + 1); });
  const filas = [];
  nuevos.forEach(m => {
    if (!m.fecha) return;
    const a = aliasPorNombre[m.nombre];
    const trab = a
      ? { empresa_nif: a.empresa_nif, formato_origen: a.formato_origen || 'nominas_gestoria', num_empleado: a.num_empleado, nombre_libre: null }
      : { empresa_nif: null, formato_origen: null, num_empleado: null, nombre_libre: m.nombre.trim().toUpperCase() };
    const d = a ? depto.find(x => x.empresa_nif === trab.empresa_nif && (x.formato_origen || 'nominas_gestoria') === trab.formato_origen && x.num_empleado === trab.num_empleado) : null;
    const fila = { ...trab, fecha: m.fecha, tipo: m.tipo, horas: m.horas || 0, importe: m.importe || 0, proyecto: m.proyecto || null };
    const k = claveDedup(fila);
    if (existentes.get(k)) { existentes.set(k, existentes.get(k) - 1); return; }
    const t = tarifaVigente(tarifas, m.tipo, m.fecha);
    filas.push({
      ...fila, anio, mes: m.mes, nombre_trabajador: d ? d.nombre : (trab.nombre_libre || m.nombre),
      genera_descanso: t ? !!t.genera_descanso : /^(domingo|festivo|nocturno|s[aá]bado)/i.test(m.tipo),
      notas: 'Importado del formulario de Google', estado: 'pendiente',
      registrado_por: 'formulario-google', registrado_por_nombre: 'Formulario de Google', origen: 'google_form'
    });
  });
  if (!filas.length) return 0;
  const { error } = await supabase.from('extras_registros').insert(filas);
  if (error) throw error;
  return filas.length;
}

// Contexto del formulario: trabajadores, tarifas, proyectos cercanos y mis
// últimos registros.
app.get('/api/extras-form/contexto', requiereLogin, puedeRegistrarExtras, async (req, res) => {
  try {
    const hoy = new Date();
    const desde = new Date(hoy.getTime() - 60 * 864e5).toISOString(), hasta = new Date(hoy.getTime() + 30 * 864e5).toISOString();
    const usuario = req.session.usuario.usuario;
    const [trabajadores, tarifas, proyectos, misRegistros, nombresExtras, alias, inicio] = await Promise.all([
      trabajadoresParaExtras(),
      selectTodoPersonal('extras_tarifas', '*', ['orden', 'id']),
      consultaSupabaseConReintento(() => supabase.from('proyectos').select('numero, nombre, cliente, evento_inicio_ts, entrega_ts')
        .eq('cancelado', false).gte('entrega_ts', desde).lte('entrega_ts', hasta).order('entrega_ts', { ascending: false }).limit(400), 'proyectos'),
      consultaSupabaseConReintento(() => supabase.from('extras_registros').select('*').eq('registrado_por', usuario)
        .gte('fecha', new Date(hoy.getTime() - 120 * 864e5).toISOString().slice(0, 10)).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300), 'mis registros'),
      selectTodoPersonal('extras_departamento', 'nombre', ['nombre']),
      selectTodoPersonal('extras_alias', 'nombre, empresa_nif', ['nombre']),
      leerInicioFormularioExtras()
    ]);
    // Eventuales ya conocidos (nombres de Extras sin trabajador de nómina)
    const vinculados = new Set(alias.filter(a => a.empresa_nif).map(a => a.nombre));
    const eventuales = nombresExtras.map(n => n.nombre).filter(n => !vinculados.has(n));
    // Dirección no registra horas extras: fuera del desplegable del formulario
    // (sigue en la gestión, por si tuviera saldo o registros antiguos).
    const trabajadoresFormulario = trabajadores.filter(t => t.departamento !== 'Dirección');
    // Quien no gestiona extras (Logística) no recibe importes por este camino
    const gestor = esGestorExtras(req);
    const tarifasVisibles = gestor ? tarifas : tarifas.map(({ importe, ...t }) => t);
    const registrosVisibles = gestor ? misRegistros : misRegistros.map(({ importe, ...r }) => r);
    res.json({ ok: true, trabajadores: trabajadoresFormulario, eventuales, tarifas: tarifasVisibles, proyectos, registros: registrosVisibles, inicio: inicio.texto, puede_gestionar: gestor, usuario: { usuario, nombre: req.session.usuario.nombre, rol: req.session.usuario.rol } });
  } catch (err) {
    console.error('Error en /api/extras-form/contexto:', err);
    res.status(500).json({ error: 'Error al cargar el formulario: ' + err.message });
  }
});

// Crea uno o varios registros (mismo extra para varios trabajadores, ej. un
// nocturno de un montaje con 4 personas).
const esSergio = (req) => String(req.session.usuario.usuario || '').toLowerCase() === 'sergio';
app.post('/api/extras-form/registros', requiereLogin, puedeRegistrarExtras, async (req, res) => {
  try {
    // Se apunta desde la Bolsa de horas (lib/bolsa.js): mismas reglas aquí, para que nadie
    // las salte. Horas, Plus y Descuento mueven dinero directo: solo Sergio (nov 2026).
    const tipoPedido = String((req.body || {}).tipo || '');
    if (!require('./lib/bolsa').puedeApuntar(req.session.usuario)) return res.status(403).json({ error: 'Solo Leo, Jesús Aguilera, Rafa Pérez y Sergio pueden apuntar extras.' });
    if (/^(hora extra|plus|descuento)$/i.test(tipoPedido) && !esSergio(req)) return res.status(403).json({ error: 'Las horas se apuntan en la Bolsa de horas. Solo Sergio puede cambiarlas por dinero o apuntar pluses y descuentos.' });
    res.json({ ok: true, registros: await crearRegistrosExtras(req.session.usuario, req.body || {}) });
  } catch (err) {
    console.error('Error en POST /api/extras-form/registros:', err);
    res.status(400).json({ error: err.message });
  }
});
// También lo usa la Bolsa de horas (lib/bolsa.js)
async function crearRegistrosExtras(u, { fecha, tipo, horas, importe, proyecto, notas, trabajadores }, estado = 'pendiente') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) throw new Error('Fecha no válida.');
    if (!Array.isArray(trabajadores) || trabajadores.length === 0) throw new Error('Elige al menos un trabajador.');
    const [tarifas, depto] = await Promise.all([
      selectTodoPersonal('extras_tarifas', '*', ['id']),
      selectTodoPersonal('empleados_departamento', 'empresa_nif, formato_origen, num_empleado, nombre', ['id'])
    ]);
    const calc = calcularRegistroExtra(tarifas, { fecha, tipo, horas, importe });
    const [anio, mes] = fecha.split('-').map(Number);
    const filas = trabajadores.map(t => {
      if (t.nombre_libre) {
        const nombreLibre = String(t.nombre_libre).trim().toUpperCase();
        if (!nombreLibre) throw new Error('Nombre del eventual vacío.');
        return { nombre_trabajador: nombreLibre, nombre_libre: nombreLibre };
      }
      const d = depto.find(x => x.empresa_nif === t.empresa_nif && (x.formato_origen || 'nominas_gestoria') === t.formato_origen && String(x.num_empleado) === String(t.num_empleado));
      if (!d) throw new Error('Trabajador no encontrado.');
      return { empresa_nif: d.empresa_nif, formato_origen: d.formato_origen || 'nominas_gestoria', num_empleado: d.num_empleado, nombre_trabajador: d.nombre };
    }).map(t => ({
      ...t, fecha, anio, mes, tipo, ...calc,
      proyecto: (proyecto || '').toString().trim() || null, notas: (notas || '').toString().trim() || null,
      estado, ...(estado === 'aprobado' ? { revisado_por: u.nombre, revisado_en: new Date().toISOString() } : {}),
      registrado_por: u.usuario, registrado_por_nombre: u.nombre, origen: 'panel'
    }));
    const { data, error } = await supabase.from('extras_registros').insert(filas).select();
    if (error) throw error;
    // Los eventuales nuevos aparecen en Configuración para asignarles departamento.
    const libres = [...new Set(filas.filter(f => f.nombre_libre).map(f => f.nombre_libre))];
    if (libres.length) {
      await supabase.from('extras_departamento').upsert(libres.map(nombre => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
      await supabase.from('extras_alias').upsert(libres.map(nombre => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
    }
    return data;
}

// Editar / borrar: Logística solo lo suyo y mientras está pendiente;
// Dirección/Contabilidad cualquiera que no esté pagado.
async function cargarRegistroEditable(req, id) {
  const { data: r, error } = await supabase.from('extras_registros').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!r) throw new Error('Registro no encontrado.');
  if (r.estado === 'pagado') throw new Error('Ya está pagado: no se puede modificar.');
  if (!esGestorExtras(req) && (r.registrado_por !== req.session.usuario.usuario || r.estado !== 'pendiente')) throw new Error('Solo puedes cambiar tus registros mientras están pendientes de aprobar.');
  return r;
}
app.put('/api/extras-form/registros/:id', requiereLogin, puedeRegistrarExtras, async (req, res) => {
  try {
    const r = await cargarRegistroEditable(req, parseInt(req.params.id));
    const b = req.body || {};
    if (/^hora extra$/i.test(String(b.tipo || r.tipo)) && !esSergio(req)) throw new Error('Las horas pagadas solo las cambia Sergio.');
    const { data: enlazados } = await supabase.from('bolsa_movimientos').select('id').eq('extra_registro_id', r.id).limit(1);
    if (enlazados && enlazados.length) throw new Error('Viene de la Bolsa de horas: anúlalo allí y vuelve a apuntarlo.');
    const fecha = b.fecha || r.fecha, tipo = b.tipo || r.tipo;
    const tarifas = await selectTodoPersonal('extras_tarifas', '*', ['id']);
    const calc = calcularRegistroExtra(tarifas, { fecha, tipo, horas: b.horas != null ? b.horas : r.horas, importe: b.importe != null ? b.importe : r.importe });
    const [anio, mes] = fecha.split('-').map(Number);
    const cambios = { fecha, anio, mes, tipo, ...calc, proyecto: b.proyecto !== undefined ? ((b.proyecto || '').toString().trim() || null) : r.proyecto, notas: b.notas !== undefined ? ((b.notas || '').toString().trim() || null) : r.notas, updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from('extras_registros').update(cambios).eq('id', r.id).select().single();
    if (error) throw error;
    const { importe: _importe, ...sinImporte } = data;
    res.json({ ok: true, registro: esGestorExtras(req) ? data : sinImporte });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.delete('/api/extras-form/registros/:id', requiereLogin, puedeRegistrarExtras, async (req, res) => {
  try {
    const r = await cargarRegistroEditable(req, parseInt(req.params.id));
    const { error } = await supabase.from('extras_registros').delete().eq('id', r.id);
    if (error) throw error;
    await devolverHorasABolsa([r.id], req.session.usuario.nombre);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Gestión (aprobar / pagar): registros del mes + saldo de descansos de cada
// trabajador (saldo inicial + generados − disfrutados, contando solo lo
// aprobado/pagado) + pendientes de otros meses.
app.get('/api/extras-form/gestion', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio), mes = parseInt(req.query.mes);
    if (!anio || !mes) return res.status(400).json({ error: 'Falta el mes.' });
    const [delMes, todosDescanso, saldosIniciales, pendientes, trabajadores, tarifas, inicio, descansos] = await Promise.all([
      consultaSupabaseConReintento(() => supabase.from('extras_registros').select('*').eq('anio', anio).eq('mes', mes).order('fecha').order('id'), 'registros mes'),
      selectTodoPersonal('extras_registros', 'empresa_nif, formato_origen, num_empleado, nombre_libre, nombre_trabajador, tipo, genera_descanso, estado, anio, mes', ['id']),
      selectTodoPersonal('extras_saldo_inicial', '*', ['id']),
      consultaSupabaseConReintento(() => supabase.from('extras_registros').select('anio, mes').eq('estado', 'pendiente'), 'pendientes'),
      trabajadoresParaExtras(),
      selectTodoPersonal('extras_tarifas', '*', ['orden', 'id']),
      leerInicioFormularioExtras(),
      descansosDeBolsa()
    ]);
    const hastaMes = anio + '-' + String(mes).padStart(2, '0');
    const saldos = calcularSaldosDescanso(saldosIniciales, todosDescanso.filter(r => parseInt(r.anio) * 100 + parseInt(r.mes) <= anio * 100 + mes), trabajadores, descansos.filter(m => String(m.fecha).slice(0, 7) <= hastaMes));
    const pendientesPorMes = {};
    pendientes.forEach(p => { const k = p.anio + '-' + String(p.mes).padStart(2, '0'); pendientesPorMes[k] = (pendientesPorMes[k] || 0) + 1; });
    res.json({ ok: true, anio, mes, registros: delMes, saldos: Object.values(saldos), pendientes_por_mes: pendientesPorMes, trabajadores, tarifas, inicio: inicio.texto });
  } catch (err) {
    console.error('Error en /api/extras-form/gestion:', err);
    res.status(500).json({ error: 'Error al cargar la gestión de extras: ' + err.message });
  }
});
// Saldo de días de descanso por trabajador (saldo inicial + generados −
// disfrutados, contando solo lo aprobado/pagado). Lo comparten la gestión y
// la consulta de saldos de los responsables.
function claveTrabajadorExtra(x) { return x.empresa_nif ? x.empresa_nif + '|' + x.formato_origen + '|' + x.num_empleado : 'libre|' + (x.nombre_libre || ''); }
function calcularSaldosDescanso(saldosIniciales, registros, trabajadores, descansosBolsa = []) {
  const saldos = {};
  const s = (k, nombre) => (saldos[k] = saldos[k] || { clave: k, nombre, inicial: 0, generados: 0, disfrutados: 0 });
  saldosIniciales.forEach(x => { s(claveTrabajadorExtra(x), x.nombre_libre || null).inicial += parseFloat(x.dias) || 0; });
  registros.filter(r => ESTADOS_EXTRAS_QUE_CUENTAN.includes(r.estado)).forEach(r => {
    const x = s(claveTrabajadorExtra(r), r.nombre_libre || r.nombre_trabajador);
    if (r.genera_descanso) x.generados++;
    if (/^descanso/i.test(r.tipo)) x.disfrutados++;
  });
  // Bolsa de horas: cantidad positiva = se le debe; negativa = ya disfrutado (admite medios días)
  descansosBolsa.forEach(m => { s(m.clave, m.nombre).disfrutados -= parseFloat(m.cantidad) || 0; });
  trabajadores.forEach(t => { const k = claveTrabajadorExtra(t); if (saldos[k]) saldos[k].nombre = t.nombre; });
  return saldos;
}
async function descansosDeBolsa() {
  const filas = await selectTodoPersonal('bolsa_movimientos', 'clave, nombre, cantidad, fecha, anulado_en, tipo', ['id']);
  return filas.filter(m => m.tipo === 'descanso' && !m.anulado_en);
}
// Lo que la Bolsa de horas necesita de los extras
async function datosExtrasParaBolsa() {
  const [registros, saldosIniciales, descansos, trabajadores, tarifas] = await Promise.all([
    selectTodoPersonal('extras_registros', '*', ['id']),
    selectTodoPersonal('extras_saldo_inicial', '*', ['id']),
    descansosDeBolsa(),
    trabajadoresParaExtras(),
    selectTodoPersonal('extras_tarifas', '*', ['orden', 'id'])
  ]);
  return {
    trabajadores, tarifas,
    saldosDescanso: calcularSaldosDescanso(saldosIniciales, registros, trabajadores, descansos),
    registros: registros.map(r => ({ ...r, clave: claveTrabajadorExtra(r) }))
  };
}
// Un pago de horas rechazado o borrado: las horas vuelven a la bolsa
async function devolverHorasABolsa(ids, quien) {
  const { error } = await supabase.from('bolsa_movimientos').update({ anulado_por: quien, anulado_en: new Date().toISOString() }).in('extra_registro_id', ids).is('anulado_en', null);
  if (error) throw error;
}
// Saldo del personal para los responsables (también Logística, oct 2026):
// días de descanso y horas extra de cada trabajador. Solo días y horas —
// nada de importes, que Logística no ve.
app.get('/api/extras-form/saldos', requiereLogin, puedeRegistrarExtras, async (req, res) => {
  try {
    const [registros, saldosIniciales, trabajadores, descansos] = await Promise.all([
      selectTodoPersonal('extras_registros', 'empresa_nif, formato_origen, num_empleado, nombre_libre, nombre_trabajador, tipo, horas, genera_descanso, estado, anio, mes', ['id']),
      selectTodoPersonal('extras_saldo_inicial', '*', ['id']),
      trabajadoresParaExtras(),
      descansosDeBolsa()
    ]);
    const hoy = new Date(), anio = hoy.getFullYear(), mes = hoy.getMonth() + 1;
    const saldos = calcularSaldosDescanso(saldosIniciales, registros, trabajadores, descansos);
    const filas = {};
    const fila = (k, nombre) => (filas[k] = filas[k] || { clave: k, nombre, departamento: null, estado: null, dias: 0, dias_pendientes: 0, horas_mes: 0, horas_anio: 0, horas_pendientes: 0 });
    Object.values(saldos).forEach(x => { fila(x.clave, x.nombre).dias = x.inicial + x.generados - x.disfrutados; });
    registros.filter(r => r.estado !== 'rechazado').forEach(r => {
      const pendiente = r.estado === 'pendiente';
      const esDescanso = /^descanso/i.test(r.tipo), h = parseFloat(r.horas) || 0;
      if (!pendiente && !h) return;
      const f = fila(claveTrabajadorExtra(r), r.nombre_libre || r.nombre_trabajador);
      if (pendiente) {
        if (r.genera_descanso) f.dias_pendientes++;
        if (esDescanso) f.dias_pendientes--;
        f.horas_pendientes += h;
      }
      if (parseInt(r.anio) === anio) {
        f.horas_anio += h;
        if (parseInt(r.mes) === mes) f.horas_mes += h;
      }
    });
    trabajadores.forEach(t => {
      const k = claveTrabajadorExtra(t);
      if (t.estado === 'baja' && !filas[k]) return;
      if (t.departamento === 'Dirección' && !filas[k]) return;
      Object.assign(fila(k, t.nombre), { nombre: t.nombre, departamento: t.departamento, estado: t.estado });
    });
    const redondea = (n) => Math.round(n * 100) / 100;
    const lista = Object.values(filas).map(f => ({ ...f, dias: redondea(f.dias), horas_mes: redondea(f.horas_mes), horas_anio: redondea(f.horas_anio), horas_pendientes: redondea(f.horas_pendientes) }))
      .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || '')));
    res.json({ ok: true, anio, mes, trabajadores: lista });
  } catch (err) {
    console.error('Error en /api/extras-form/saldos:', err);
    res.status(500).json({ error: 'Error al cargar los saldos: ' + err.message });
  }
});
// Cambiar estado: aprobar / rechazar / volver a pendiente / pagar / deshacer pago.
app.post('/api/extras-form/estado', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const { ids, estado, motivo } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'Nada seleccionado.' });
    const permitidos = { aprobado: ['pendiente', 'rechazado'], rechazado: ['pendiente', 'aprobado'], pendiente: ['aprobado', 'rechazado'], pagado: ['aprobado'], deshacer_pago: ['pagado'] };
    if (!permitidos[estado]) return res.status(400).json({ error: 'Estado no válido.' });
    const u = req.session.usuario, ahora = new Date().toISOString();
    let cambios;
    if (estado === 'pagado') cambios = { estado: 'pagado', pagado_por: u.nombre, pagado_en: ahora };
    else if (estado === 'deshacer_pago') cambios = { estado: 'aprobado', pagado_por: null, pagado_en: null };
    else cambios = { estado, revisado_por: u.nombre, revisado_en: ahora, motivo_rechazo: estado === 'rechazado' ? (motivo || null) : null };
    cambios.updated_at = ahora;
    const { data, error } = await supabase.from('extras_registros').update(cambios).in('id', ids.map(Number)).in('estado', permitidos[estado]).select('id');
    if (error) throw error;
    const cambiados = (data || []).map(x => x.id);
    if (cambiados.length && estado === 'rechazado') await devolverHorasABolsa(cambiados, u.nombre);
    if (cambiados.length && estado !== 'rechazado') {
      const { error: e2 } = await supabase.from('bolsa_movimientos').update({ anulado_por: null, anulado_en: null }).in('extra_registro_id', cambiados);
      if (e2) throw e2;
    }
    res.json({ ok: true, cambiados: (data || []).length, ignorados: ids.length - (data || []).length });
  } catch (err) {
    console.error('Error en /api/extras-form/estado:', err);
    res.status(500).json({ error: 'Error al cambiar el estado: ' + err.message });
  }
});
// Configuración: tarifas (nueva fila = nuevo precio desde una fecha), mes de
// inicio del formulario y saldos iniciales de descanso.
app.post('/api/extras-form/tarifas', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const { tipo, modo, importe, genera_descanso, vigente_desde, orden, activo } = req.body || {};
    if (!tipo || !['por_hora', 'fijo', 'libre', 'descanso'].includes(modo) || !/^\d{4}-\d{2}-\d{2}$/.test(vigente_desde || '')) return res.status(400).json({ error: 'Datos de tarifa incompletos.' });
    const { error } = await supabase.from('extras_tarifas').insert({
      tipo: String(tipo).trim(), modo, importe: parseFloat(importe) || 0, genera_descanso: !!genera_descanso, vigente_desde,
      orden: parseInt(orden) || 99, activo: activo !== false, creado_por: req.session.usuario.nombre
    });
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post('/api/extras-form/config', requiereLogin, soloPersonal, async (req, res) => {
  try {
    const { inicio_formulario, saldos } = req.body || {};
    if (inicio_formulario) {
      if (!/^\d{4}-\d{2}$/.test(inicio_formulario)) return res.status(400).json({ error: 'Mes de inicio no válido.' });
      const { error } = await supabase.from('extras_config').upsert({ clave: 'inicio_formulario', valor: inicio_formulario, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    if (Array.isArray(saldos)) {
      for (const sld of saldos) {
        let q = supabase.from('extras_saldo_inicial').delete();
        q = sld.nombre_libre ? q.eq('nombre_libre', sld.nombre_libre).is('empresa_nif', null)
          : q.eq('empresa_nif', sld.empresa_nif).eq('formato_origen', sld.formato_origen).eq('num_empleado', sld.num_empleado);
        const { error: e1 } = await q;
        if (e1) throw e1;
        if (parseFloat(sld.dias)) {
          const { error: e2 } = await supabase.from('extras_saldo_inicial').insert({
            empresa_nif: sld.empresa_nif || null, formato_origen: sld.formato_origen || null, num_empleado: sld.num_empleado || null,
            nombre_libre: sld.nombre_libre || null, dias: parseFloat(sld.dias), nota: 'Editado por ' + req.session.usuario.nombre
          });
          if (e2) throw e2;
        }
      }
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================================================================
// CIERRE MENSUAL (10 sep 2026, ampliado 11 sep 2026) — Financiero → Cierre
// Mensual. Ingresos = facturas de Rentman vía ORUM CENTRAL + (5 oct 2026)
// proyectos no confirmados por fecha de entrega. Gastos =
// Facturas Proveedores repartidas por departamento + Gastos Anuales
// repartidos entre 12 meses + Personal: nóminas_detalle (repartido según
// empleados_departamento) + extras_detalle — si el nombre de Extras está
// vinculado a un trabajador de Nóminas (extras_alias) hereda SU
// departamento; si no, cae en extras_departamento como reserva propia.
// Extras se sincroniza con el botón manual de Personal · Extras, no en vivo
// en cada carga de Cierre Mensual.
// ================================================================
app.get('/api/cierre-mensual', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const anio = parseInt(req.query.anio) || new Date().getFullYear();

    const [facturasResp, provResult, gastosAnualesResp, nominasResp, deptoResp, extrasResp, extrasDeptoResp, extrasAliasResp, proyectosResp, tiposGastoResp] = await Promise.all([
      llamarOrumCentral('facturas'),
      obtenerFacturasProveedoresEnriquecidas(),
      gastosAnualesDelAnio(anio),
      supabase.from('nominas_detalle').select('mes, empresa_nif, formato_origen, num_empleado, nombre, bruto, ss_empresa, coste_total').eq('anio', anio),
      supabase.from('empleados_departamento').select('empresa_nif, formato_origen, num_empleado, departamento'),
      supabase.from('extras_detalle').select('mes, nombre, importe').eq('anio', anio),
      supabase.from('extras_departamento').select('nombre, departamento'),
      supabase.from('extras_alias').select('nombre, empresa_nif, formato_origen, num_empleado'),
      llamarOrumCentral('proyectos'),
      supabase.from('proveedores_tipo_gasto').select('proveedor, tipo')
    ]);
    const tipoGastoProveedor = {};
    ((tiposGastoResp && tiposGastoResp.data) || []).forEach(t => { tipoGastoProveedor[t.proveedor] = t.tipo; });
    const [registrosExtrasFormulario, inicioFormularioExtras] = await Promise.all([
      selectTodoPersonal('extras_registros', '*', ['id']).then(rs => rs.filter(r => r.anio === anio)),
      leerInicioFormularioExtras()
    ]);
    const facturas = facturasResp.data || [];
    const { facturasEnriquecidas: facturasProveedores } = provResult;
    if (gastosAnualesResp.error) throw gastosAnualesResp.error;
    const gastosAnuales = gastosAnualesResp.data || [];
    if (nominasResp.error) throw nominasResp.error;
    if (deptoResp.error) throw deptoResp.error;
    if (extrasResp.error) throw extrasResp.error;
    if (extrasDeptoResp.error) throw extrasDeptoResp.error;
    if (extrasAliasResp.error) throw extrasAliasResp.error;
    const nominas = nominasResp.data || [];
    // Extras = hoja de Google (meses anteriores al formulario de ORUM Central)
    // + registros del formulario aprobados/pagados.
    const extras = combinarExtrasHojaYFormulario((extrasResp.data || []).map(e => ({ ...e, anio })), [], registrosExtrasFormulario, inicioFormularioExtras.ym).extras;
    // Clave "empresa_nif|formato_origen|num_empleado" — imprescindible
    // incluir formato_origen: el mismo número puede ser una persona
    // distinta según el formato del archivo de origen (ver parsearResumenContableXLS).
    const mapaDeptoEmpleado = {};
    (deptoResp.data || []).forEach(d => { mapaDeptoEmpleado[d.empresa_nif + '|' + d.formato_origen + '|' + d.num_empleado] = d.departamento; });
    const mapaDeptoExtras = {};
    (extrasDeptoResp.data || []).forEach(d => { mapaDeptoExtras[d.nombre] = d.departamento; });
    const mapaAliasExtras = {};
    (extrasAliasResp.data || []).forEach(a => { if (a.empresa_nif && a.formato_origen && a.num_empleado) mapaAliasExtras[a.nombre] = a.empresa_nif + '|' + a.formato_origen + '|' + a.num_empleado; });

    // NUEVO (5 oct 2026): cada mes guarda también el DETALLE de lo que
    // suma (una línea por persona / factura / pago anual, con su bloque —
    // Personal, Vehículos, Proveedores, Pagos anuales — y su departamento)
    // para poder desplegarlo en la pantalla. gastos_por_departamento se
    // calcula ahora desde ese detalle, así que siempre suma lo mismo que
    // "gastos" (antes las facturas de proveedores sumaban al departamento
    // la base sin IVA y a "gastos" el total con IVA).
    const meses = Array.from({ length: 12 }, (_, i) => ({
      mes: i + 1, nombre: MESES_ES[i + 1],
      ingresos: 0, gastos: 0, detalle: [], semanas: {}, ingresos_confirmados: 0, ingresos_no_confirmados: 0, n_facturas: 0, n_no_confirmados: 0
    }));
    // Ingresos por semana (lunes a domingo, solo los días de ese mes):
    // proyectos confirmados = facturas de Rentman por fecha de emisión;
    // no confirmados (abrebotellas, sin factura) = valor del proyecto por
    // fecha de entrega.
    const semanaDe = (anioF, mes, dia) => {
      const d = new Date(Date.UTC(anioF, mes - 1, dia));
      const lunes = new Date(d); lunes.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      const domingo = new Date(lunes); domingo.setUTCDate(lunes.getUTCDate() + 6);
      const ini = lunes.getUTCMonth() + 1 === mes ? lunes.getUTCDate() : 1;
      const fin = domingo.getUTCMonth() + 1 === mes ? domingo.getUTCDate() : new Date(Date.UTC(anioF, mes, 0)).getUTCDate();
      return { clave: ini, desde: ini, hasta: fin };
    };
    const sumarSemana = (mes, dia, campo, importe) => {
      const sm = semanaDe(anio, mes, dia);
      const w = meses[mes - 1].semanas[sm.clave] = meses[mes - 1].semanas[sm.clave] || { desde: sm.desde, hasta: sm.hasta, confirmados: 0, no_confirmados: 0, n_facturas: 0, n_no_confirmados: 0 };
      w[campo] += importe;
      w[campo === 'confirmados' ? 'n_facturas' : 'n_no_confirmados']++;
    };
    const apuntar = (mes, linea) => { meses[mes - 1].gastos += linea.importe; meses[mes - 1].detalle.push(linea); };

    facturas.forEach(f => {
      if (!f.fecha_emision) return;
      const partes = f.fecha_emision.split('/'); // dd/mm/yyyy
      if (partes.length !== 3) return;
      const mes = parseInt(partes[1]), anioFactura = parseInt(partes[2]);
      if (anioFactura !== anio || mes < 1 || mes > 12) return;
      // Sin IVA (5 oct 2026), como el Excel de resultados: el IVA no es
      // ingreso ni gasto de ORUM.
      const importe = f.importe_sin_iva != null && f.importe_sin_iva !== '' ? (parseFloat(f.importe_sin_iva) || 0) : (parseFloat(f.importe_con_iva) || 0) / 1.21;
      meses[mes - 1].ingresos += importe;
      meses[mes - 1].ingresos_confirmados += importe;
      meses[mes - 1].n_facturas++;
      sumarSemana(mes, parseInt(partes[0]), 'confirmados', importe);
    });

    // NUEVO (5 oct 2026): proyectos no confirmados (abrebotellas) también
    // son ingreso del mes — no tienen factura en Rentman, así que cuentan
    // por su valor y su fecha de entrega (los cancelados no).
    (proyectosResp.data || []).forEach(p => {
      if (p.es_abrebotellas !== 'SI' || p.cancelado === 'SI' || !p.entrega_fecha) return;
      const partes = String(p.entrega_fecha).split('/');
      if (partes.length !== 3) return;
      const mes = parseInt(partes[1]), anioP = parseInt(partes[2]);
      if (anioP !== anio || mes < 1 || mes > 12) return;
      const importe = parseFloat(p.valor) || 0;
      if (!importe) return;
      meses[mes - 1].ingresos += importe;
      meses[mes - 1].ingresos_no_confirmados += importe;
      meses[mes - 1].n_no_confirmados++;
      sumarSemana(mes, parseInt(partes[0]), 'no_confirmados', importe);
    });

    facturasProveedores.forEach(f => {
      const mes = parseInt(f.mes), anioFactura = parseInt(f.anio);
      if (anioFactura !== anio || mes < 1 || mes > 12) return;
      // (5 oct 2026: ahora con la base sin IVA, ver más abajo)
      // NUEVO (16 sep 2026): se usa importeTotal_propio (ya sin la parte
      // repartida a un departamento externo como Isabella Premium Group) en
      // vez del total completo de la factura - esa parte no es gasto de
      // ORUM, la usa/paga un tercero aunque la factura venga a nuestro nombre.
      const totalFactura = parseFloat(f.importeBase) || 0; // base sin IVA
      // Con matrícula → bloque Vehículos (agrupado por vehículo); si no,
      // Proveedores (agrupado por proveedor). Una línea por departamento
      // del reparto, con su % del total con IVA. Los departamentos externos
      // (DEPARTAMENTOS_EXTERNOS_NO_COMPUTAN) no son gasto de ORUM: fuera.
      // Bloque = tipo de gasto del proveedor (configurado o sugerido por su
      // nombre); con matrícula siempre Vehículos.
      const tipoProv = f.matricula ? 'vehiculos' : (tipoGastoProveedor[String(f.proveedor)] || sugerirTipoGasto(f.proveedor));
      const base = {
        tipo: 'proveedor',
        bloque: TIPOS_GASTO[tipoProv] || TIPOS_GASTO.otras,
        grupo: f.matricula ? String(f.matricula).toUpperCase() : String(f.proveedor),
        concepto: String(f.proveedor) + (f.numeroFactura ? ' · ' + f.numeroFactura : ''),
        fecha: f.fecha || null
      };
      const reparto = (f.desglose_departamentos || []).filter(d => !DEPARTAMENTOS_EXTERNOS_NO_COMPUTAN.includes(d.departamento));
      if (!reparto.length) apuntar(mes, { ...base, departamento: 'Sin clasificar', importe: parseFloat(f.importeBase_propio ?? f.importeBase) || 0 });
      reparto.forEach(d => apuntar(mes, { ...base, departamento: d.departamento, porcentaje: d.porcentaje, importe: totalFactura * (parseFloat(d.porcentaje) || 0) / 100 }));
    });

    // Personal: coste total de cada trabajador (nominas_detalle) va entero
    // al departamento que tenga asignado en empleados_departamento; si un
    // trabajador nuevo todavía no está clasificado, cae en un bucket aparte
    // para que se note en el desglose (en vez de desaparecer o mezclarse).
    nominas.forEach(n => {
      const mes = parseInt(n.mes);
      if (mes < 1 || mes > 12) return;
      const coste = parseFloat(n.coste_total) || 0;
      const depto = mapaDeptoEmpleado[n.empresa_nif + '|' + n.formato_origen + '|' + n.num_empleado] || 'Personal sin clasificar';
      apuntar(mes, { tipo: 'nomina', bloque: 'Personal', grupo: 'Nóminas', concepto: n.nombre || ('Nº ' + n.num_empleado), clave: n.empresa_nif + '|' + n.formato_origen + '|' + n.num_empleado, departamento: depto, importe: coste, bruto: parseFloat(n.bruto) || 0, ss_empresa: parseFloat(n.ss_empresa) || 0 });
    });

    // Extras: si el nombre está vinculado a un trabajador de Nóminas
    // (extras_alias) hereda SU departamento; si no, cae en
    // extras_departamento (reserva propia de Extras) o "sin clasificar".
    extras.forEach(e => {
      const mes = parseInt(e.mes);
      if (mes < 1 || mes > 12) return;
      const importe = parseFloat(e.importe) || 0;
      // Los del formulario de ORUM Central ya traen la clave del trabajador.
      const claveEmpleado = e.empresa_nif ? e.empresa_nif + '|' + e.formato_origen + '|' + e.num_empleado : mapaAliasExtras[e.nombre];
      const depto = (claveEmpleado && mapaDeptoEmpleado[claveEmpleado]) || mapaDeptoExtras[e.nombre] || 'Extras sin clasificar';
      apuntar(mes, { tipo: 'extra', bloque: 'Personal', grupo: 'Extras', concepto: e.nombre, clave: claveEmpleado || null, departamento: depto, importe });
    });

    // Gastos anuales (seguros, impuestos...) repartidos a partes iguales
    // entre los 12 meses — se suman a "gastos" y aparecen en el desglose
    // junto a los departamentos de Facturas Proveedores, bajo su categoría.
    gastosAnuales.forEach(g => {
      const mensual = (parseFloat(g.importe_anual) || 0) / 12;
      // Cada categoría va a su bloque del Excel de resultados.
      const bloqueAnual = { 'Seguros Vehículos': TIPOS_GASTO.vehiculos, 'Seguros Propiedades': TIPOS_GASTO.seguros, 'Impuestos': TIPOS_GASTO.suministros, 'Suministros': TIPOS_GASTO.suministros, 'Financiación': TIPOS_GASTO.financiacion, 'Alquiler / Renting': TIPOS_GASTO.alquiler }[g.categoria] || TIPOS_GASTO.otras;
      const esVehiculo = g.categoria === 'Seguros Vehículos';
      // Solo en los meses de vigencia de la partida dentro de este año.
      const [desde, hasta] = mesesGastoAnualEnAnio(g, anio) || [1, 0];
      for (let i = desde - 1; i < hasta; i++) {
        apuntar(i + 1, { tipo: 'anual', bloque: bloqueAnual, grupo: esVehiculo ? 'Seguros' : g.categoria, concepto: g.concepto + ' (' + (Math.round((parseFloat(g.importe_anual) || 0) * 100) / 100) + ' €/año ÷ 12)', departamento: 'General', importe: mensual });
      }
    });

    const r2c = n => Math.round(n * 100) / 100;
    const mesesRedondeados = meses.map(m => {
      const porDepto = {};
      m.detalle.forEach(l => { porDepto[l.departamento] = (porDepto[l.departamento] || 0) + l.importe; });
      return {
        mes: m.mes, nombre: m.nombre,
        ingresos: r2c(m.ingresos),
        gastos: r2c(m.gastos),
        beneficio: r2c(m.ingresos - m.gastos),
        margen: m.ingresos > 0.05 ? Math.round(((m.ingresos - m.gastos) / m.ingresos) * 1000) / 10 : 0,
        gastos_por_departamento: Object.keys(porDepto)
          .map(dep => ({ departamento: dep, total: r2c(porDepto[dep]) }))
          .sort((a, b) => b.total - a.total),
        detalle: m.detalle.map(l => ({ ...l, importe: r2c(l.importe) })),
        n_facturas: m.n_facturas, n_no_confirmados: m.n_no_confirmados,
        ingresos_confirmados: r2c(m.ingresos_confirmados), ingresos_no_confirmados: r2c(m.ingresos_no_confirmados),
        semanas: Object.values(m.semanas).sort((a, b) => a.desde - b.desde).map(w => ({ ...w, confirmados: r2c(w.confirmados), no_confirmados: r2c(w.no_confirmados) }))
      };
    });

    const totalIngresos = mesesRedondeados.reduce((s, m) => s + m.ingresos, 0);
    const totalGastos = mesesRedondeados.reduce((s, m) => s + m.gastos, 0);
    res.json({
      anio, meses: mesesRedondeados,
      totales_anio: {
        ingresos: Math.round(totalIngresos * 100) / 100,
        gastos: Math.round(totalGastos * 100) / 100,
        beneficio: Math.round((totalIngresos - totalGastos) * 100) / 100,
        margen: totalIngresos > 0.05 ? Math.round(((totalIngresos - totalGastos) / totalIngresos) * 1000) / 10 : 0
      }
    });
  } catch (err) {
    console.error('Error en /api/cierre-mensual:', err);
    res.status(500).json({ error: 'Error al calcular el cierre mensual: ' + err.message });
  }
});

app.get('/api/facturas-proveedores/proveedores', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    res.json({ ok: true, proveedores: await facturasDatos.proveedores() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Paso de la Sheet a Supabase (una vez; se puede repetir sin duplicar).
// Lee FACTURAS_LOG, REPARTO_PROVEEDORES, ERRORES_PROCESAMIENTO e
// HISTORIAL_FACTURAS a través del Apps Script. Solo Dirección.
app.post('/api/facturas-proveedores/importar-desde-hoja', requiereLogin, async (req, res) => {
  if (req.session.usuario.rol !== 'Direccion') return res.status(403).json({ error: 'Solo Dirección' });
  try {
    const leerHoja = async (action, extra = {}) => {
      const params = new URLSearchParams({ token: APPS_SCRIPT_FACTURAS_TOKEN, action, ...extra });
      const resp = await fetch(`${APPS_SCRIPT_FACTURAS_URL}?${params.toString()}`);
      const data = await resp.json();
      if (data.error) throw new Error(`Hoja (${action}): ${data.error}`);
      return data;
    };
    res.json({ ok: true, ...(await facturasDatos.importarDesdeHoja(leerHoja)) });
  } catch (err) {
    console.error('Error importando facturas desde la hoja:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/facturas-proveedores/tipos', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const { data, error } = await supabase.from('proveedores_tipo_gasto').select('proveedor, tipo');
    if (error) throw error;
    res.json({ ok: true, tipos: data || [], opciones: TIPOS_GASTO });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/facturas-proveedores/tipos', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
  try {
    const filas = ((req.body && req.body.tipos) || []).filter(t => t.proveedor && TIPOS_GASTO[t.tipo])
      .map(t => ({ proveedor: String(t.proveedor), tipo: t.tipo, actualizado_por: req.session.usuario.nombre, actualizado_en: new Date().toISOString() }));
    if (filas.length) { const { error } = await supabase.from('proveedores_tipo_gasto').upsert(filas); if (error) throw error; }
    res.json({ ok: true, guardados: filas.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.get('/api/facturas-proveedores/reparto', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    res.json({ ok: true, reparto: await facturasDatos.reparto() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/facturas-proveedores/reparto', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
  try {
    res.json(await facturasDatos.guardarReparto(req.body.reparto || []));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Departamento de un proveedor desde la ficha de la factura (24 nov 2026,
// usuario: «clasificar el departamento desde esa pantalla», sencillo): un
// departamento al 100 % para todas sus facturas. Los repartos entre varios se
// siguen haciendo en Config. Facturas Proveedores.
const DEPARTAMENTOS_GASTO = ['Dirección', 'Administración', 'Comercial', 'Logística', 'Office', 'Lavandería', 'Mantenimiento', 'Vehículos', 'Otros Gastos', 'Isabella Premium Group'];
app.post('/api/facturas-proveedores/reparto/proveedor', requiereLogin, async (req, res) => {
  if (!['Direccion', 'Contabilidad'].includes(req.session.usuario.rol)) return res.status(403).json({ error: 'Solo Dirección y Contabilidad clasifican el departamento' });
  try {
    const { proveedor, departamento } = req.body || {};
    if (departamento && !DEPARTAMENTOS_GASTO.includes(departamento)) return res.status(400).json({ error: 'Departamento no válido' });
    res.json(await facturasDatos.guardarRepartoProveedor(proveedor, departamento ? [{ departamento, porcentaje: 100 }] : []));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// NUEVO (28 ago 2026): gestión de las 4 columnas manuales (Forma de Pago,
// Contabilizada, Digitalizada, Matrícula) desde el propio panel, para que
// contabilidad no tenga que tocar la Sheet directamente.
// 19 nov 2026: «Contabilizada» ya no se edita a mano; la marca el sistema al
// aceptar la factura en Financiero → Holded (lib/holdedCompras.js).
const CAMPOS_FACTURA_EDITABLES = ['proveedor', 'numeroFactura', 'fecha', 'importeBase', 'iva', 'importeTotal', 'formaPago', 'digitalizada', 'matricula', 'gastoVehiculo', 'litros', 'notas', 'noDuplicada', 'confianza'];
// ACTUALIZADO (15 sep 2026): se direcciona por "fila" (nº de fila real en
// FACTURAS_LOG) en vez de por fileId - desde que una factura puede ocupar
// varias filas (una por línea/mes), fileId ya no identifica una fila única.
app.post('/api/facturas-proveedores/actualizar', requiereLogin, bloquearComercial, soloLecturaLogistica, async (req, res) => {
  try {
    const { fila, campo, valor } = req.body;
    if (!fila) return res.status(400).json({ error: 'fila requerida' });
    if (!CAMPOS_FACTURA_EDITABLES.includes(campo)) return res.status(400).json({ error: 'Campo no editable: ' + campo });
    // «Marcar como revisada» (19 nov 2026): la confianza solo se puede subir a alta
    if (campo === 'confianza' && valor !== 'alta') return res.status(400).json({ error: 'La confianza solo se puede marcar como revisada (alta)' });
    const motivoForma = campo === 'formaPago' ? errorFormaPago(String(valor || '').trim(), req.session.usuario.rol) : null;
    if (motivoForma) return res.status(400).json({ error: motivoForma });
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    const data = await facturasDatos.actualizarCampo(fila, campo, valor, usuario);
    if (data.error) return res.status(500).json({ error: data.error });
    if (['matricula', 'gastoVehiculo', 'fecha', 'importeBase'].includes(campo)) vehiculosModulo.sincronizarConfirmaciones();
    res.json(data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// NUEVO (15 sep 2026): consulta los fallos de sincronización guardados en
// ERRORES_PROCESAMIENTO (ahora facturas_proveedores_errores) - así se
// puede revisar qué PDFs no se cargaron y por qué sin depender de haber
// visto el aviso justo cuando se sincronizó.
app.get('/api/facturas-proveedores/errores', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const [data, facturasSheet] = await Promise.all([facturasDatos.erroresRecientes(200), facturasDatos.listado()]);
    // NUEVO (5 oct 2026): la tabla de errores guarda el histórico entero;
    // aquí solo se devuelven los de facturas que SIGUEN sin estar cargadas
    // (si una sincronización posterior la procesó, su error ya no importa).
    const procesadas = new Set(facturasSheet.map(f => String(f.fileId)));
    const vistos = new Set();
    data.errores = (data.errores || []).filter(e => {
      if (procesadas.has(String(e.fileId)) || vistos.has(String(e.fileId))) return false;
      vistos.add(String(e.fileId)); // solo el error más reciente de cada PDF
      return true;
    });
    // NUEVO (6 oct 2026): tampoco los de PDFs que son copia de una factura ya
    // cargada desde otro PDF (ver duplicadaEnSheet) - no falta nada.
    const idsConError = data.errores.map(e => String(e.fileId));
    if (idsConError.length && facturasSheet.length) {
      const { data: lecturas } = await supabase.from('facturas_proveedores').select('file_id, proveedor, numero, fecha').in('file_id', idsConError);
      const indice = indiceFacturasSheet(facturasSheet);
      const copias = new Set((lecturas || []).filter(l => duplicadaEnSheet(l, indice)).map(l => String(l.file_id)));
      data.errores = data.errores.filter(e => !copias.has(String(e.fileId)));
    }
    res.json(data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Imprimir desde el visor (9 dic 2026): queda en el historial quién y cuándo.
// Sirve para facturas y albaranes (cada uno con su file_id de archivo).
app.post('/api/facturas-proveedores/:fileId/impresion', requiereLogin, bloquearComercial, async (req, res) => {
  const fileId = String(req.params.fileId);
  const esAlbaran = req.body && req.body.tipo === 'albaran';
  try {
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    let proveedor = null, nombreArchivo = null, doc = '';
    if (esAlbaran) {
      const { data } = await supabase.from('albaranes_proveedores').select('proveedor,numero').eq('file_id', fileId).limit(1).maybeSingle();
      if (data) { proveedor = data.proveedor; doc = data.numero ? ' nº ' + data.numero : ''; }
    } else {
      const { data } = await supabase.from('facturas_proveedores_lineas').select('proveedor,numero_factura,nombre_archivo').eq('file_id', fileId).limit(1).maybeSingle();
      if (data) { proveedor = data.proveedor; nombreArchivo = data.nombre_archivo; doc = data.numero_factura ? ' nº ' + data.numero_factura : ''; }
    }
    const { error } = await supabase.from('facturas_proveedores_historial').insert({
      file_id: fileId, nombre_archivo: nombreArchivo, proveedor, campo: 'IMPRESA', valor_anterior: '', valor_nuevo: (esAlbaran ? 'Albarán' : 'Factura') + doc, usuario
    });
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/facturas-proveedores/:fileId/historial', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    res.json(await facturasDatos.historialFactura(req.params.fileId));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================================================================
// SERVICIOS ISABELLA — apoyo logístico/de personal de ORUM al grupo
// Isabella (VMS Horeca, Isabella Mobiliario, Isabella al Carbón, Isabella
// Mobil Home). Migrado desde el Apps Script standalone original a Supabase
// (tablas isabella_servicios / isabella_config) — ver memoria
// isabella-servicios-orum-central para el contexto completo.
// ================================================================

const ISABELLA_VEH_CONSUMO_KEY = { 1: 'consumo1', 2: 'consumo2', 3: 'consumo3' };

async function obtenerConfigIsabella() {
  const { data, error } = await supabase.from('isabella_config').select('key,value');
  if (error) throw error;
  const cfg = {};
  data.forEach(r => { cfg[r.key] = parseFloat(r.value); });
  return cfg;
}

// Mismo cálculo que calcEstimate() del Apps Script original: vehTipo
// 1=Camión Azul, 2=Camión 3.500Kg, 3=Furgoneta, 0="sin vehículo" (solo
// mano de obra, para montaje de mobil homes, lavandería, etc.).
// tipo === 'combustible' (repostaje): no se calcula por km, se pide el
// número de litros repostados y se usa el precio de combustible ya
// configurado (litros × fuelPrice) — sin desgaste ni mano de obra, y SIN
// margen: es puro suministro repercutido a precio de coste, no un
// servicio de ORUM (a diferencia de vehículo/personal, que sí llevan el
// margen de la tarifa).
function calcularCosteIsabella(cfg, tipo, vehTipo, km, horas, personas, litros) {
  const p = Number(personas) || 1;
  let combustible = 0, desgaste = 0, manoObra = 0;
  if (tipo === 'combustible') {
    combustible = (Number(litros) || 0) * cfg.fuelPrice;
  } else {
    if (Number(vehTipo) > 0) {
      const consumo = cfg[ISABELLA_VEH_CONSUMO_KEY[vehTipo]] || cfg.consumo2;
      combustible = (Number(km) / 100) * consumo * cfg.fuelPrice;
      desgaste = Number(km) * cfg.wear;
    }
    manoObra = Number(horas) * p * cfg.labor;
  }
  const costeNOE = combustible + desgaste + manoObra;
  const importe = tipo === 'combustible' ? costeNOE : costeNOE * (1 + cfg.marginPct / 100);
  const beneficio = importe - costeNOE;
  return { combustible, desgaste, manoObra, costeNOE, importe, beneficio };
}
function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

// Calculadora de coste estimado (antes de registrar el servicio). Logística
// solo recibe el importe a facturar; Dirección/Contabilidad ven también el
// desglose de coste real.
app.post('/api/isabella/calcular', requiereLogin, permiteIsabella, async (req, res) => {
  try {
    const cfg = await obtenerConfigIsabella();
    const { tipo, vehTipo, km, horas, personas, litros } = req.body;
    const r = calcularCosteIsabella(cfg, tipo, vehTipo, km, horas, personas, litros);
    const esAdmin = ROLES_ISABELLA_ADMIN.includes(req.session.usuario.rol);
    res.json({
      ok: true, importe: r2(r.importe),
      ...(esAdmin ? { combustible: r2(r.combustible), desgaste: r2(r.desgaste), manoObra: r2(r.manoObra), costeNOE: r2(r.costeNOE) } : {})
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/isabella/servicios', requiereLogin, permiteIsabella, async (req, res) => {
  try {
    let query = supabase.from('isabella_servicios').select('*').order('fecha', { ascending: false }).order('id', { ascending: false });
    if (req.query.empresa) query = query.eq('empresa', req.query.empresa);
    const { data, error } = await query;
    if (error) throw error;
    let rows = data || [];
    if (req.query.mes) rows = rows.filter(r => String(r.fecha).slice(0, 7) === req.query.mes);
    const esAdmin = ROLES_ISABELLA_ADMIN.includes(req.session.usuario.rol);
    const mapeado = rows.map(r => ({
      id: r.id, fecha: r.fecha, empresa: r.empresa, pedido: r.pedido || '', vehNombre: r.veh_nombre || '',
      vehTipo: r.veh_tipo, tipo: r.tipo || 'vehiculo', personal: r.personal || '', personas: r.personas, km: r.km, horas: r.horas,
      litros: r.litros || 0, desc: r.descripcion || '', importe: r.importe, creadoPor: r.creado_por || '',
      editadoPor: r.editado_por || '', puedeEditar: puedeEditarIsabella(req.session.usuario, r),
      ...(esAdmin ? { costeNOE: r.coste_noe, beneficio: r.beneficio } : {})
    }));
    res.json({ ok: true, data: mapeado });
  } catch (err) {
    console.error('Error en /api/isabella/servicios:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/isabella/servicios', requiereLogin, permiteIsabella, async (req, res) => {
  try {
    const b = req.body;
    if (!b.fecha || !b.empresa) return res.status(400).json({ error: 'Fecha y empresa son obligatorios' });
    const cfg = await obtenerConfigIsabella();
    const tipo = ['vehiculo', 'personal', 'combustible'].includes(b.tipo) ? b.tipo : 'vehiculo';
    const vehTipo = tipo === 'vehiculo' ? (Number(b.vehTipo) || 0) : 0;
    const personas = Number(b.personas) || 1;
    const litros = tipo === 'combustible' ? (Number(b.litros) || 0) : 0;
    const r = calcularCosteIsabella(cfg, tipo, vehTipo, Number(b.km) || 0, Number(b.horas) || 0, personas, litros);
    const usuario = req.session.usuario.nombre || req.session.usuario.usuario;
    const { data, error } = await supabase.from('isabella_servicios').insert({
      fecha: b.fecha, empresa: b.empresa, pedido: b.pedido || '', veh_nombre: b.vehNombre || '',
      veh_tipo: vehTipo, tipo, personal: b.personal || '', personas, km: Number(b.km) || 0, horas: Number(b.horas) || 0, litros,
      descripcion: b.desc || '', combustible: r2(r.combustible), desgaste: r2(r.desgaste), mano_obra: r2(r.manoObra),
      coste_noe: r2(r.costeNOE), importe: r2(r.importe), beneficio: r2(r.beneficio), creado_por: usuario
    }).select().single();
    if (error) throw error;
    res.json({ ok: true, servicio: data });
  } catch (err) {
    console.error('Error en POST /api/isabella/servicios:', err);
    res.status(500).json({ error: err.message });
  }
});

// Corregir un servicio ya registrado (ver puedeEditarIsabella). El importe y el
// coste solo se recalculan si cambia algo que entra en el cálculo, para que un
// cambio de tarifas no altere servicios viejos al corregir solo una nota.
app.put('/api/isabella/servicios/:id', requiereLogin, permiteIsabella, async (req, res) => {
  try {
    const { data: fila, error: e1 } = await supabase.from('isabella_servicios').select('*').eq('id', req.params.id).maybeSingle();
    if (e1) throw e1;
    if (!fila) return res.status(404).json({ error: 'Ese servicio ya no existe' });
    if (!puedeEditarIsabella(req.session.usuario, fila)) return res.status(403).json({ error: 'Solo pueden corregirlo Leo, Dirección/Contabilidad o quien lo registró' });
    const b = req.body || {};
    if (!b.fecha || !b.empresa) return res.status(400).json({ error: 'Fecha y empresa son obligatorios' });
    const tipo = ['vehiculo', 'personal', 'combustible'].includes(b.tipo) ? b.tipo : 'vehiculo';
    const vehTipo = tipo === 'vehiculo' ? (Number(b.vehTipo) || 0) : 0;
    const personas = tipo === 'combustible' ? 1 : (Number(b.personas) || 1);
    const km = tipo === 'vehiculo' ? (Number(b.km) || 0) : 0;
    const horas = tipo === 'combustible' ? 0 : (Number(b.horas) || 0);
    const litros = tipo === 'combustible' ? (Number(b.litros) || 0) : 0;
    const cambios = {
      fecha: b.fecha, empresa: b.empresa, pedido: b.pedido || '', veh_nombre: (tipo === 'personal' ? '' : (b.vehNombre || '')),
      veh_tipo: vehTipo, tipo, personal: b.personal || '', personas, km, horas, litros, descripcion: b.desc || '',
      editado_por: req.session.usuario.nombre || req.session.usuario.usuario, editado_en: new Date().toISOString()
    };
    const recalcular = (fila.tipo || 'vehiculo') !== tipo || Number(fila.veh_tipo) !== vehTipo || Number(fila.personas) !== personas ||
      Number(fila.km) !== km || Number(fila.horas) !== horas || Number(fila.litros || 0) !== litros;
    if (recalcular) {
      const r = calcularCosteIsabella(await obtenerConfigIsabella(), tipo, vehTipo, km, horas, personas, litros);
      Object.assign(cambios, { combustible: r2(r.combustible), desgaste: r2(r.desgaste), mano_obra: r2(r.manoObra), coste_noe: r2(r.costeNOE), importe: r2(r.importe), beneficio: r2(r.beneficio) });
    }
    let { data, error } = await supabase.from('isabella_servicios').update(cambios).eq('id', fila.id).select().single();
    // Si aún no existen las columnas editado_por/editado_en (sql/isabella_editar.sql), guardar sin ellas
    if (error && /editado_/.test(error.message || '')) {
      delete cambios.editado_por; delete cambios.editado_en;
      ({ data, error } = await supabase.from('isabella_servicios').update(cambios).eq('id', fila.id).select().single());
    }
    if (error) throw error;
    res.json({ ok: true, servicio: data, recalculado: recalcular });
  } catch (err) {
    console.error('Error en PUT /api/isabella/servicios:', err);
    res.status(500).json({ error: err.message });
  }
});

// Borrar un servicio: solo Dirección/Contabilidad (igual que el modo admin del Apps Script original)
app.delete('/api/isabella/servicios/:id', requiereLogin, soloIsabellaAdmin, async (req, res) => {
  try {
    const { error } = await supabase.from('isabella_servicios').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Comparativa coste real vs. facturado, por empresa y por mes — solo Dirección/Contabilidad
app.get('/api/isabella/comparativa', requiereLogin, soloIsabellaAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase.from('isabella_servicios').select('empresa,fecha,importe,coste_noe');
    if (error) throw error;
    const porEmpresa = {}, porMes = {};
    let totalIngresos = 0, totalGastos = 0;
    (data || []).forEach(r => {
      const importe = Number(r.importe) || 0, coste = Number(r.coste_noe) || 0;
      totalIngresos += importe; totalGastos += coste;
      porEmpresa[r.empresa] = porEmpresa[r.empresa] || { servicios: 0, ingresos: 0, gastos: 0 };
      porEmpresa[r.empresa].servicios++; porEmpresa[r.empresa].ingresos += importe; porEmpresa[r.empresa].gastos += coste;
      const mes = String(r.fecha).slice(0, 7);
      porMes[mes] = porMes[mes] || { servicios: 0, ingresos: 0, gastos: 0 };
      porMes[mes].servicios++; porMes[mes].ingresos += importe; porMes[mes].gastos += coste;
    });
    res.json({ ok: true, totalIngresos: r2(totalIngresos), totalGastos: r2(totalGastos), porEmpresa, porMes });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Tarifas de cálculo (combustible, consumos, desgaste, mano de obra, margen) — solo Dirección/Contabilidad
app.get('/api/isabella/tarifas', requiereLogin, soloIsabellaAdmin, async (req, res) => {
  try { res.json({ ok: true, config: await obtenerConfigIsabella() }); } catch (err) { res.status(500).json({ error: err.message }); }
});
const ISABELLA_CAMPOS_TARIFA = ['fuelPrice', 'consumo1', 'consumo2', 'consumo3', 'wear', 'labor', 'marginPct'];
app.post('/api/isabella/tarifas', requiereLogin, soloIsabellaAdmin, async (req, res) => {
  try {
    const updates = ISABELLA_CAMPOS_TARIFA.filter(k => req.body[k] !== undefined && req.body[k] !== '');
    for (const k of updates) {
      const { error } = await supabase.from('isabella_config').update({ value: Number(req.body[k]) }).eq('key', k);
      if (error) throw error;
    }
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================================================================
// INFORME MENSUAL — ventas por semana ISO, real vs 2025, objetivo +20%
// ================================================================

// Objetivo semanal (ventas 2025 de la misma semana ISO +20%): ver lib/objetivoSemanal.js
const { VENTAS_2025_SEMANAL, CRECIMIENTO_OBJETIVO_INFORME } = require('./lib/objetivoSemanal');
const ESTADOS_PIPELINE_NOMBRE = ['pending', 'concept', 'inquiry'].map(normalizarTexto);
const MESES_ES_INFORME = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function round2(n) { return Math.round((n || 0) * 100) / 100; }

function fechaISO(d) { return new Date(d).toISOString().slice(0, 10); }

function formatRangoFechas(lunes, domingo) {
  const f = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${f(lunes)} – ${f(domingo)}`;
}

function isoWeekNumber(fecha) {
  const d = new Date(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

// A qué mes "pertenece" una semana lunes-domingo: el que tenga más días
// dentro de esa semana (nunca hay empate, 7 días es impar).
function mesConMasDias(lunes) {
  const conteo = {};
  const cursor = new Date(lunes);
  for (let i = 0; i < 7; i++) {
    const key = cursor.getFullYear() + '-' + cursor.getMonth();
    conteo[key] = (conteo[key] || 0) + 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  let mejorKey = null, mejorCount = -1;
  Object.keys(conteo).forEach(k => { if (conteo[k] > mejorCount) { mejorCount = conteo[k]; mejorKey = k; } });
  const [anioStr, mesIdxStr] = mejorKey.split('-');
  return { anio: parseInt(anioStr, 10), mes: parseInt(mesIdxStr, 10) + 1 };
}

// Cada semana ISO (lunes-domingo) cuenta entera en UN solo mes: el que tenga
// más días de esa semana. Antes se incluía cualquier semana que tocara el
// mes, así que la semana a caballo entre dos meses aparecía completa en
// AMBOS informes (se pisaban / se contaba dos veces). Ahora se recorre un
// margen de una semana de más por cada lado y se filtra por mayoría.
function isoWeeksInMonth(mes, anio) {
  const primerDia = new Date(anio, mes - 1, 1);
  const ultimoDia = new Date(anio, mes, 0);
  const semanas = [];
  let cursor = lunesDeLaSemana(primerDia);
  cursor.setDate(cursor.getDate() - 7);
  const limite = new Date(ultimoDia); limite.setDate(limite.getDate() + 7);
  while (cursor <= limite) {
    const lunes = new Date(cursor);
    const domingo = new Date(cursor); domingo.setDate(domingo.getDate() + 6);
    const pertenece = mesConMasDias(lunes);
    if (pertenece.anio === anio && pertenece.mes === mes) {
      semanas.push({ isoWeek: isoWeekNumber(lunes), lunes, domingo });
    }
    cursor = new Date(cursor); cursor.setDate(cursor.getDate() + 7);
  }
  return semanas;
}

// Rentabilidad = siempre SIN IVA (el IVA solo se usa para control de pagos,
// en ningún otro informe/KPI). Antes esto sumaba el IVA (×1.21) a las ventas
// "Rentman" normales pero no a las PNC, mezclando criterios en la misma fila
// y comparando contra VENTAS_2025_SEMANAL (que sí está en sin IVA) como si
// fueran lo mismo - ambos tipos van sin IVA ahora, sin excepción.
function valorFinalProyecto(p) {
  return parseFloat(p.valor) || 0;
}

async function construirReporteMes(mes, anio) {
  const proyectosResp = await llamarOrumCentral('proyectos');
  const todos = (proyectosResp.data || []).filter(p => p.cancelado !== 'SI');
  const hoy = inicioDelDia(new Date());
  const semanasDef = isoWeeksInMonth(mes, anio);

  const semanas = semanasDef.map(w => {
    const enSemana = todos.filter(p => {
      const f = parsearFechaDDMMYYYY(p.entrega_fecha);
      return f && f >= w.lunes && f <= w.domingo;
    });
    const confirmados = enSemana.filter(p => !ESTADOS_EXCLUIR_NOMBRE.includes(normalizarTexto(p.estado)));
    const pipeline = enSemana.filter(p => ESTADOS_PIPELINE_NOMBRE.includes(normalizarTexto(p.estado)));

    let rentman = 0, pnc = 0, marina = 0, danilo = 0, lucas = 0, pncMarina = 0, pncDanilo = 0;
    confirmados.forEach(p => {
      const esPNC = p.es_abrebotellas === 'SI' || p.es_abrebotellas === true;
      const valorFinal = valorFinalProyecto(p);
      if (esPNC) pnc += valorFinal; else rentman += valorFinal;
      const com = normalizarTexto(p.comercial || '');
      if (com.indexOf('marina') !== -1) { marina += valorFinal; if (esPNC) pncMarina += valorFinal; }
      else if (com.indexOf('danilo') !== -1) { danilo += valorFinal; if (esPNC) pncDanilo += valorFinal; }
      else if (com.indexOf('lucas') !== -1) { lucas += valorFinal; }
    });
    const pipelineTotal = pipeline.reduce((s, p) => s + valorFinalProyecto(p), 0);
    const total = rentman + pnc;

    return {
      isoWeek: w.isoWeek,
      lunes: fechaISO(w.lunes),
      domingo: fechaISO(w.domingo),
      label2026: formatRangoFechas(w.lunes, w.domingo),
      cerrada: w.domingo < hoy,
      y2025: VENTAS_2025_SEMANAL[w.isoWeek] || 0,
      real: {
        rentman: round2(rentman), pnc: round2(pnc), total: round2(total),
        pipeline: round2(pipelineTotal),
        marina: round2(marina), danilo: round2(danilo), lucas: round2(lucas),
        pncMarina: round2(pncMarina), pncDanilo: round2(pncDanilo)
      }
    };
  });

  return { mes, anio, semanas, generado: new Date().toISOString() };
}

function fmtEuroInforme(v) {
  return (v || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' €';
}
function fmtPctInforme(v) {
  return (v >= 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + '%';
}

function renderReporteMesHTML(data) {
  const { mes, anio, semanas } = data;
  let totRentman = 0, totPnc = 0, totTotal = 0, totPipeline = 0, totObjetivo = 0;
  let totMarina = 0, totDanilo = 0, totLucas = 0;

  const filas = semanas.map((s, i) => {
    const objetivo = round2(s.y2025 * (1 + CRECIMIENTO_OBJETIVO_INFORME));
    const falta = round2(objetivo - s.real.total);
    const pctObj = objetivo > 0 ? ((s.real.total / objetivo) - 1) * 100 : 0;
    const pct2025 = s.y2025 > 0 ? ((s.real.total / s.y2025) - 1) * 100 : 0;
    totRentman += s.real.rentman; totPnc += s.real.pnc; totTotal += s.real.total;
    totPipeline += s.real.pipeline; totObjetivo += objetivo;
    totMarina += s.real.marina; totDanilo += s.real.danilo; totLucas += s.real.lucas;

    const badgeBg = !s.cerrada ? '#FFF3DC' : (pctObj >= 0 ? '#EAF3DE' : '#FCEBEB');
    const badgeColor = !s.cerrada ? '#7A4A00' : (pctObj >= 0 ? '#2E6B0A' : '#A32D2D');

    return `<tr style="background:${i % 2 === 0 ? '#FAFAF8' : '#FFFFFF'}">
      <td style="padding:10px 14px;font-weight:700">S${s.isoWeek}</td>
      <td style="padding:10px 14px;color:#555;font-size:12px">${s.label2026}</td>
      <td style="padding:10px 14px;text-align:right;color:#555">${s.y2025 > 0 ? fmtEuroInforme(s.y2025) : '—'}</td>
      <td style="padding:10px 14px;text-align:right;color:#555">${objetivo > 0 ? fmtEuroInforme(objetivo) : '—'}</td>
      <td style="padding:10px 14px;text-align:right;font-weight:700">${fmtEuroInforme(s.real.total)}${!s.cerrada ? ' *' : ''}</td>
      <td style="padding:10px 14px;text-align:right;color:#444">${s.real.rentman > 0 ? fmtEuroInforme(s.real.rentman) : '—'}</td>
      <td style="padding:10px 14px;text-align:right;color:#178a5e">${s.real.pnc > 0 ? fmtEuroInforme(s.real.pnc) : '—'}</td>
      <td style="padding:10px 14px;text-align:right;background:#FBF3E4;font-weight:700;color:#8a6d1e">${s.real.pipeline > 0 ? fmtEuroInforme(s.real.pipeline) : '—'}</td>
      <td style="padding:10px 14px;text-align:center"><span style="padding:2px 10px;border-radius:4px;font-size:12px;font-weight:600;background:${badgeBg};color:${badgeColor}">${objetivo > 0 ? fmtPctInforme(pctObj) : '—'}</span></td>
      <td style="padding:10px 14px;text-align:center"><span style="padding:2px 10px;border-radius:4px;font-size:12px;font-weight:600;background:${badgeBg};color:${badgeColor}">${s.y2025 > 0 ? fmtPctInforme(pct2025) : '—'}</span></td>
      <td style="padding:10px 14px;text-align:right;color:${falta > 0 ? '#A32D2D' : '#2E6B0A'}">${objetivo > 0 ? fmtEuroInforme(Math.abs(falta)) : '—'}</td>
      <td style="padding:10px 14px;color:#777;font-size:12px">${s.cerrada ? 'Cerrada' : 'En curso'}</td>
    </tr>`;
  }).join('');

  const filasComercial = semanas.map((s, i) => {
    const otros = round2(s.real.total - s.real.marina - s.real.danilo - s.real.lucas);
    const pctM = s.real.total > 0 ? Math.round(s.real.marina / s.real.total * 100) : 0;
    const pctD = s.real.total > 0 ? Math.round(s.real.danilo / s.real.total * 100) : 0;
    const pctL = s.real.total > 0 ? Math.round(s.real.lucas / s.real.total * 100) : 0;
    return `<tr style="background:${i % 2 === 0 ? '#FAFAF8' : '#FFFFFF'}">
      <td style="padding:10px 14px;font-weight:700">S${s.isoWeek}</td>
      <td style="padding:10px 14px;color:#555;font-size:12px">${s.label2026}</td>
      <td style="padding:10px 14px;text-align:right;color:#2563a8;font-weight:${s.real.marina > 0 ? 700 : 400}">${fmtEuroInforme(s.real.marina)}</td>
      <td style="padding:10px 14px;text-align:right;color:#2e7d52;font-weight:${s.real.danilo > 0 ? 700 : 400}">${fmtEuroInforme(s.real.danilo)}</td>
      <td style="padding:10px 14px;text-align:right;color:#8e44ad;font-weight:${s.real.lucas > 0 ? 700 : 400}">${fmtEuroInforme(s.real.lucas)}</td>
      <td style="padding:10px 14px;text-align:right;color:#999">${otros > 0 ? fmtEuroInforme(otros) : '—'}</td>
      <td style="padding:10px 14px;text-align:right;font-weight:700">${fmtEuroInforme(s.real.total)}</td>
      <td style="padding:10px 14px;text-align:right;color:#2563a8">${pctM}%</td>
      <td style="padding:10px 14px;text-align:right;color:#2e7d52">${pctD}%</td>
      <td style="padding:10px 14px;text-align:right;color:#8e44ad">${pctL}%</td>
    </tr>`;
  }).join('');

  const total2025 = semanas.reduce((s, w) => s + w.y2025, 0);
  const totFalta = round2(totObjetivo - totTotal);
  const pctVsObjetivo = totObjetivo > 0 ? ((totTotal / totObjetivo) - 1) * 100 : 0;
  const pctVs2025Val = total2025 > 0 ? ((totTotal / total2025) - 1) * 100 : 0;
  const enPresupPct = totObjetivo > 0 ? Math.round(totPipeline / totObjetivo * 100) : 0;
  const totalMarinaPct = totTotal > 0 ? Math.round(totMarina / totTotal * 100) : 0;
  const totalDaniloPct = totTotal > 0 ? Math.round(totDanilo / totTotal * 100) : 0;
  const totalLucasPct = totTotal > 0 ? Math.round(totLucas / totTotal * 100) : 0;
  const totalOtros = round2(totTotal - totMarina - totDanilo - totLucas);

  const mesesBtns = MESES_ES_INFORME.slice(1).map((nombre, idx) => {
    const m = idx + 1;
    const activo = m === mes;
    return `<a href="/api/reporte-mes?mes=${m}&a%C3%B1o=${anio}" style="text-decoration:none;padding:6px 16px;border-radius:20px;font-size:13px;font-weight:${activo ? 700 : 400};background:${activo ? '#1a1a1a' : 'transparent'};color:${activo ? '#fff' : '#666'};margin-right:4px;display:inline-block">${nombre}</a>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8">
<title>ORUM Rent &amp; Events · ${MESES_ES_INFORME[mes]} ${anio}</title>
<style>
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:'DM Sans',-apple-system,Helvetica,Arial,sans-serif; background:#fff; color:#1a1a1a; padding:32px 40px; }
  .btn-print { position:fixed; top:24px; right:32px; background:#1a1a1a; color:#fff; border:none; padding:10px 20px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer; }
  h1 { font-size:26px; font-weight:700; }
  .subtitle { color:#777; font-size:13px; margin-top:4px; }
  .mesnav { background:#f5f4f1; padding:14px 20px; border-radius:6px; margin:24px 0; display:flex; align-items:center; flex-wrap:wrap; gap:2px; }
  .mesnav-label { font-size:11px; letter-spacing:1px; color:#999; margin-right:10px; }
  .kpis { display:flex; border:1px solid #eee; border-radius:6px; overflow:hidden; margin-bottom:28px; }
  .kpi { flex:1; padding:18px 20px; border-right:1px solid #eee; }
  .kpi:last-child { border-right:none; }
  .kpi.highlight { background:#FBF3E4; }
  .kpi-label { font-size:10px; letter-spacing:1px; color:#999; text-transform:uppercase; }
  .kpi-val { font-size:24px; font-weight:700; margin-top:6px; }
  .kpi-sub { font-size:11px; color:#999; margin-top:4px; }
  table { width:100%; border-collapse:collapse; font-size:13px; margin-bottom:28px; }
  thead tr { background:#1a1a1a; color:#fff; }
  th { padding:10px 14px; text-align:left; font-size:11px; letter-spacing:0.5px; font-weight:600; }
  tfoot tr { background:#eee; font-weight:700; border-top:2px solid #1a1a1a; }
  h2 { font-size:16px; margin-bottom:2px; }
  .h2sub { font-size:12px; color:#999; margin-bottom:12px; }
  .footnote { font-size:11px; color:#999; margin-top:8px; }
  @media print { .btn-print { display:none; } .mesnav { display:none; } }
</style></head>
<body>
  <button class="btn-print" onclick="window.print()">Imprimir / PDF</button>
  <h1>ORUM Rent &amp; Events · ${MESES_ES_INFORME[mes]} ${anio}</h1>
  <div class="subtitle">Real vs 2025 · Objetivo +20% · Desglose por comercial</div>
  <div class="mesnav"><span class="mesnav-label">MES:</span>${mesesBtns}</div>
  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Real acumulado</div>
      <div class="kpi-val">${fmtEuroInforme(totTotal)}</div>
      <div class="kpi-sub">Normal: ${fmtEuroInforme(totRentman)} · PNC: ${fmtEuroInforme(totPnc)}</div>
    </div>
    <div class="kpi highlight">
      <div class="kpi-label">En presupuesto</div>
      <div class="kpi-val" style="color:#8a6d1e">${fmtEuroInforme(totPipeline)}</div>
      <div class="kpi-sub">pendiente de cerrar</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Objetivo (+20%)</div>
      <div class="kpi-val">${fmtEuroInforme(totObjetivo)}</div>
      <div class="kpi-sub">vs 2025</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Pendiente objetivo</div>
      <div class="kpi-val" style="color:${totFalta > 0 ? '#A32D2D' : '#2E6B0A'}">${fmtEuroInforme(Math.abs(totFalta))}</div>
      <div class="kpi-sub">pipeline cubre ${enPresupPct}%</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Vs 2025</div>
      <div class="kpi-val" style="color:${pctVs2025Val >= 0 ? '#2E6B0A' : '#A32D2D'}">${fmtPctInforme(pctVs2025Val)}</div>
      <div class="kpi-sub">acumulado cerradas</div>
    </div>
  </div>
  <table>
    <thead><tr>
      <th>SEM</th><th>PERÍODO</th><th style="text-align:right">2025</th><th style="text-align:right">OBJETIVO 2026</th>
      <th style="text-align:right">REAL / PREV.</th><th style="text-align:right;color:#ccc">· Normal</th><th style="text-align:right;color:#8be0bd">· PNC</th><th style="text-align:right;background:#8a6d1e">EN PRESUPUESTO</th>
      <th style="text-align:center">% OBJ.</th><th style="text-align:center">% 2025</th>
      <th style="text-align:right">FALTA</th><th>ESTADO</th>
    </tr></thead>
    <tbody>${filas}</tbody>
    <tfoot><tr>
      <td colspan="2" style="padding:10px 14px">TOTAL</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(total2025)}</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(totObjetivo)}</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(totTotal)}</td>
      <td style="padding:10px 14px;text-align:right;color:#555">${fmtEuroInforme(totRentman)}</td>
      <td style="padding:10px 14px;text-align:right;color:#178a5e">${fmtEuroInforme(totPnc)}</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(totPipeline)}</td>
      <td style="padding:10px 14px;text-align:center">${totObjetivo > 0 ? fmtPctInforme(pctVsObjetivo) : '—'}</td>
      <td style="padding:10px 14px;text-align:center">${total2025 > 0 ? fmtPctInforme(pctVs2025Val) : '—'}</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(Math.abs(totFalta))}</td>
      <td></td>
    </tr></tfoot>
  </table>
  <h2>Desglose por comercial</h2>
  <div class="h2sub">Importe neto por semana según gestor asignado en Rentman</div>
  <table>
    <thead><tr>
      <th>SEM</th><th>PERÍODO</th><th style="text-align:right">Marina R.</th><th style="text-align:right">Danilo C.</th>
      <th style="text-align:right">Lucas S.</th><th style="text-align:right">Otros</th><th style="text-align:right">TOTAL</th>
      <th style="text-align:right">% Marina</th><th style="text-align:right">% Danilo</th><th style="text-align:right">% Lucas</th>
    </tr></thead>
    <tbody>${filasComercial}</tbody>
    <tfoot><tr>
      <td colspan="2" style="padding:10px 14px">TOTAL</td>
      <td style="padding:10px 14px;text-align:right;color:#2563a8">${fmtEuroInforme(totMarina)}</td>
      <td style="padding:10px 14px;text-align:right;color:#2e7d52">${fmtEuroInforme(totDanilo)}</td>
      <td style="padding:10px 14px;text-align:right;color:#8e44ad">${fmtEuroInforme(totLucas)}</td>
      <td style="padding:10px 14px;text-align:right;color:#999">${fmtEuroInforme(totalOtros)}</td>
      <td style="padding:10px 14px;text-align:right">${fmtEuroInforme(totTotal)}</td>
      <td style="padding:10px 14px;text-align:right;color:#2563a8">${totalMarinaPct}%</td>
      <td style="padding:10px 14px;text-align:right;color:#2e7d52">${totalDaniloPct}%</td>
      <td style="padding:10px 14px;text-align:right;color:#8e44ad">${totalLucasPct}%</td>
    </tr></tfoot>
  </table>
  <div class="footnote">* Semanas en curso — datos aún sin cerrar, sujetos a cambio · Objetivo = 2025 +20% · Generado: ${new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}</div>
</body></html>`;
}

app.get('/api/reporte-mes', requiereLogin, bloquearComercial, async (req, res) => {
  try {
    const mes = parseInt(req.query.mes, 10) || (new Date().getMonth() + 1);
    const anio = parseInt(req.query['año'] || req.query.anio, 10) || new Date().getFullYear();
    const data = await construirReporteMes(mes, anio);
    if (req.query.json === '1') return res.json(data);
    res.send(renderReporteMesHTML(data));
  } catch (err) {
    console.error('Error en /api/reporte-mes:', err);
    res.status(500).send('<pre>Error generando informe: ' + err.message + '</pre>');
  }
});

// ================================================================
// PÁGINA PRINCIPAL
// ================================================================

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Informe diario a comerciales (8:00 Madrid) — ver lib/informeComerciales.js
const informeComerciales = require('./lib/informeComerciales');
informeComerciales.registrarRutas(app, requiereLogin);

// Resumen de fianzas pendientes de devolver (viernes 8:00) — ver lib/emailFianzas.js.
// Las solicitudes las gestiona la app Caja en Supabase (fianza_solicitudes).
const emailFianzas = require('./lib/emailFianzas').crearEmailFianzas({
  supabase,
  enviarCorreo: (para, asunto, html) => informeComerciales._test.enviarCorreo(para, asunto, html)
});
emailFianzas.registrarRutas(app, requiereLogin);

// App del conductor: ruta de hoy de cada vehículo, sin importes — ver lib/rutasConductor.js
require('./lib/rutasConductor').registrar(app, { requiereLogin, bloquearComercial, emitirRutas, logHistorialRutas });
// Rutas · Mapa (fase 3): coordenadas y recorrido con Google Maps — lib/rutasMapa.js
require('./lib/rutasMapa').registrar(app, { supabase, requiereLogin });

// Sincronización directa Rentman → Supabase (ver lib/rentmanSync.js). Tras cada
// proyecto sincronizado se vacía la caché de datos y se avisa a las pantallas de Rutas.
const rentmanSync = require('./lib/rentmanSync');
// Avisos de cambios en proyectos a cada departamento (ver lib/avisosProyecto.js).
// Departamentos de un artículo: Lavandería u Office por familia, Mantenimiento
// si es material de especial cuidado (sin sus accesorios), y siempre Logística.
function areasDeLinea(familia, articulo) {
  const areas = ['logistica'];
  if (familiaPerteneceA(familia, FAMILIAS_LAVANDERIA)) areas.push('lavanderia');
  else if (familiaPerteneceA(familia, FAMILIAS_OFFICE)) areas.push('office');
  if (categoriaEspecialCuidado(articulo, familia) && !esAccesorio(articulo)) areas.push('mantenimiento');
  return areas;
}
const avisosProyecto = require('./lib/avisosProyecto').registrar(app, { supabase, requiereLogin, areasDeLinea, chat: chatModulo });
// Ayuda: manuales de la carpeta ayuda/ y chat que contesta con ellos — lib/ayuda.js
require('./lib/ayuda').registrar(app, { supabase, requiereLogin });
app.get('/ayuda', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'ayuda.html'));
});
app.get('/actividad', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'actividad.html'));
});
app.get('/avisos', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'avisos.html'));
});

rentmanSync.registrar(app, requiereLogin, {
  antesDeEscribir: d => avisosProyecto.antesDeEscribir(d),
  alSincronizar: d => { CACHE_ORUM_CENTRAL.clear(); emitirRutas('paradas', {}, ''); avisosProyecto.trasEscribir(d); }
});

// Recuperación de material perdido: lo que Logística marca como recuperado en
// Rentman, confirmado aquí y avisado a Administración — ver lib/recuperacionRutas.js
// Caja dentro de ORUM Central — lib/cajaCentral.js
const cajaCentral = require('./lib/cajaCentral');
cajaCentral.registrar(app, { supabase, requiereLogin, rentman: cajaCentral.escritorRentman(rentmanSync.rentman), sincronizar: id => rentmanSync.encolar(id) });
require('./lib/recuperacionRutas').registrar(app, { supabase, requiereLogin, rentman: rentmanSync.rentman });
// Nueva interfaz (beta, nov 2026): /nueva, solo Sergio — ver lib/nuevaInterfaz.js
require('./lib/nuevaInterfaz').registrar(app, { supabase, requiereLogin });
app.get('/recuperacion', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'recuperacion.html'));
});

// Integración Rentman → Holded (prueba hasta 1 ene 2027) — ver lib/holded.js.
// Pantalla de prueba en /holded.html. Solo Dirección y Contabilidad.
const holdedSync = require('./lib/holded');
function soloHolded(req, res, next) {
  if (!['Direccion', 'Contabilidad'].includes(req.session.usuario.rol)) return res.status(403).json({ error: 'No autorizado para este apartado' });
  next();
}
app.get('/api/holded/factura/:numero', requiereLogin, soloHolded, async (req, res) => {
  try {
    const vista = await holdedSync.prepararFactura(req.params.numero);
    const cobros = await holdedSync.prepararCobros(req.params.numero);
    res.json({ ok: true, vista, cobros });
  } catch (err) {
    console.error('Error en /api/holded/factura:', err);
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/holded/factura/:numero/enviar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedSync.enviarFactura(req.params.numero, { aprobar: !!(req.body && req.body.aprobar) })); }
  catch (err) { console.error('Error en /api/holded/enviar:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/factura/:rentmanId/aprobar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedSync.aprobarFactura(parseInt(req.params.rentmanId, 10))); }
  catch (err) { console.error('Error en /api/holded/aprobar:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/factura/:numero/cobros', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedSync.enviarCobros(req.params.numero)); }
  catch (err) { console.error('Error en /api/holded/cobros:', err); res.status(500).json({ error: err.message }); }
});
// Qué cuentas y tesorerías necesita la integración y si existen en la
// empresa de Holded de la clave actual (para montar una empresa nueva).
app.get('/api/holded/empresa', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedSync.comprobarEmpresa()) }); }
  catch (err) { console.error('Error en /api/holded/empresa:', err); res.status(500).json({ error: err.message }); }
});
// (20 nov 2026) Asignar en Caja la forma de pago de un cobro pendiente desde
// Financiero → Holded → Ventas (lib/cajaMetodo.js). Solo María y Sergio.
// (20 nov 2026) PDF de una factura de venta: Rentman guarda el documento que
// genera como fichero (files, file_itemtype Factuur, file_item = id interno de
// la factura). Se sirve desde aquí (inline) para verlo dentro de Holded glass.
app.get('/api/holded/venta/:numero/archivo', requiereLogin, soloHolded, async (req, res) => {
  try {
    const { data: fac } = await supabase.from('facturas').select('factura_id').eq('numero', parseInt(req.params.numero, 10)).limit(1);
    const id = fac && fac[0] && fac[0].factura_id;
    if (!id) return res.status(404).send('Factura no encontrada');
    const pdf = await holdedSync.pdfVentaRentman(id);
    if (!pdf) return res.status(404).send('Rentman no tiene el PDF de esta factura (puede que aún no se haya generado)');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="Factura_${req.params.numero}.pdf"`, 'Cache-Control': 'private, max-age=600' });
    res.send(pdf);
  } catch (err) { console.error('Error en /api/holded/venta/archivo:', err); res.status(500).send('Error: ' + err.message); }
});
// Adjuntar el PDF de Rentman a facturas de venta ya volcadas: una, o todas las
// que falten (en segundo plano; el avance con GET .../adjuntar-pdf/estado).
app.post('/api/holded/factura/:numero/adjuntar-pdf', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedSync.adjuntarPdfVentaNumero(req.params.numero)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/ventas/adjuntar-pdf', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedSync.adjuntarPdfVentas()); }
  catch (err) { console.error('Error adjuntando PDFs de venta:', err); res.status(500).json({ error: err.message }); }
});
app.get('/api/holded/ventas/adjuntar-pdf/estado', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, progreso: holdedSync.estadoPdfVentas(), pendientes: await holdedSync.pdfVentasPendientes() }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
// Historial de lo volcado (gastos, facturas y cobros) para la pestaña Historial.
const holdedHistorial = require('./lib/holdedHistorial').crear(supabase);
app.get('/api/holded/historial', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedHistorial.historial()) }); }
  catch (err) { console.error('Error en /api/holded/historial:', err); res.status(500).json({ error: err.message }); }
});
const cajaMetodo = require('./lib/cajaMetodo');
const cajaMetodoSrv = cajaMetodo.crear(supabase);
app.post('/api/holded/cobros/:pagoId/metodo-caja', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await cajaMetodoSrv.asignar({ pagoId: req.params.pagoId, metodo: (req.body || {}).metodo }, req.session.usuario)); }
  catch (err) { if (!(err instanceof cajaMetodo.ErrorCaja)) console.error('Error en metodo-caja:', err); res.status(err.status || 500).json({ error: err.message }); }
});
app.get('/api/holded/pendientes', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedSync.pendientes()), metodos_caja: cajaMetodo.METODOS_CAJA, puede_asignar_caja: cajaMetodo.puedeAsignar(req.session.usuario) }); }
  catch (err) { console.error('Error en /api/holded/pendientes:', err); res.status(500).json({ error: err.message }); }
});
// Volcado manual ("forzar"): lo mismo que el de las 6:00; con incluirHoy
// también vuelca lo de hoy. Contesta al momento y el volcado sigue en el
// servidor (una petición larga la corta Railway con 502); la pantalla sigue
// el progreso con /api/holded/volcado/estado.
app.post('/api/holded/volcar', requiereLogin, soloHolded, async (req, res) => {
  if (holdedSync.estadoVolcado().volcando) return res.json({ ok: false, motivo: 'Ya hay un volcado en marcha' });
  holdedSync.volcarTodo({ origen: 'manual', usuario: req.session.usuario.nombre, incluirHoy: !!(req.body && req.body.incluirHoy) })
    .catch(err => console.error('Error en el volcado manual de Holded:', err));
  res.json({ ok: true, iniciado: true });
});
app.get('/api/holded/volcado/estado', requiereLogin, soloHolded, (req, res) => {
  res.json({ ok: true, ...holdedSync.estadoVolcado() });
});

// Facturas de gastos (PDF de proveedores) → Holded (5 oct 2026). Desde el
// 9 oct: se preparan solas y el contable las aprueba aquí antes de volcar —
// ver lib/holdedCompras.js.
const holdedCompras = require('./lib/holdedCompras');
holdedCompras.configurar({ url: APPS_SCRIPT_FACTURAS_URL, token: APPS_SCRIPT_FACTURAS_TOKEN, datos: facturasDatos, archivo: archivoFactura });
// Holded → Hoy: totales de ORUM Central frente a Holded y lo que falta.
const holdedCuadre = require('./lib/holdedCuadre').crear(supabase, holdedSync, holdedCompras);
app.get('/api/holded/cuadre', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedCuadre.cuadre()) }); }
  catch (err) { console.error('Error en /api/holded/cuadre:', err); res.status(500).json({ error: err.message }); }
});
app.get('/api/holded/cuadre/comprobar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedCuadre.comprobar()) }); }
  catch (err) { console.error('Error en /api/holded/cuadre/comprobar:', err); res.status(500).json({ error: err.message }); }
});
app.get('/api/holded/gastos', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedCompras.estadoGastos()) }); }
  catch (err) { console.error('Error en /api/holded/gastos:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/gastos/volcar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.volcarGastos({ origen: 'manual-gastos', usuario: req.session.usuario.nombre })); }
  catch (err) { console.error('Error en /api/holded/gastos/volcar:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/gastos/proveedor', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.guardarProveedor(req.body || {}, req.session.usuario.nombre)); }
  catch (err) { console.error('Error en /api/holded/gastos/proveedor:', err); res.status(500).json({ error: err.message }); }
});
// (23 nov 2026) Ficha del proveedor desde cualquier factura y vista previa del asiento
app.post('/api/holded/gastos/:fileId/ficha', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.guardarFicha(req.params.fileId, req.body || {}, req.session.usuario.nombre)); }
  catch (err) { console.error('Error en /api/holded/gastos/ficha:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/gastos/:fileId/asiento', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.asientoPrevio(req.params.fileId, req.body || {})); }
  catch (err) { console.error('Error en /api/holded/gastos/asiento:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/gastos/:fileId/reintentar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.reintentar(req.params.fileId, { releer: !!(req.body && req.body.releer) })); }
  catch (err) { console.error('Error en /api/holded/gastos/reintentar:', err); res.status(500).json({ error: err.message }); }
});
// (9 oct 2026) Asignar la forma de pago a una factura pendiente de pago (la
// escribe en Facturas Proveedores y la deja por aprobar).
app.post('/api/holded/gastos/:fileId/forma-pago', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.asignarFormaPago(req.params.fileId, (req.body || {}).formaPago, req.session.usuario.nombre || req.session.usuario.usuario)); }
  catch (err) { console.error('Error en /api/holded/gastos/forma-pago:', err); res.status(500).json({ error: err.message }); }
});
// (20 nov 2026) Corregir una factura de compra bloqueada desde Holded glass.
app.post('/api/holded/gastos/:fileId/corregir', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.corregir(req.params.fileId, req.body || {}, req.session.usuario.nombre || req.session.usuario.usuario)); }
  catch (err) { console.error('Error en /api/holded/gastos/corregir:', err); res.status(500).json({ error: err.message }); }
});
// (20 nov 2026) Volcar a Holded una factura sin pagar (queda pendiente de pago)
// y, cuando se pague, registrar el pago sobre esa compra.
app.post('/api/holded/gastos/:fileId/sin-pagar', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.volcarSinPagar(req.params.fileId)); }
  catch (err) { console.error('Error en /api/holded/gastos/sin-pagar:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/gastos/:fileId/pago', requiereLogin, soloHolded, async (req, res) => {
  const b = req.body || {};
  try { res.json(await holdedCompras.registrarPago(req.params.fileId, { formaPago: b.formaPago, pagoFecha: b.pagoFecha, pagoTesoreria: b.pagoTesoreria }, req.session.usuario.nombre || req.session.usuario.usuario)); }
  catch (err) { console.error('Error en /api/holded/gastos/pago:', err); res.status(500).json({ error: err.message }); }
});
// (28 dic 2026) Factura de 2026 pagada en 2027: asiento contra el saldo inicial del proveedor.
app.post('/api/holded/gastos/:fileId/pago-saldo', requiereLogin, soloHolded, async (req, res) => {
  const b = req.body || {};
  try { res.json(await holdedCompras.pagarDelSaldo(req.params.fileId, { formaPago: b.formaPago, pagoFecha: b.pagoFecha, pagoTesoreria: b.pagoTesoreria, yaPagada: b.yaPagada === true }, req.session.usuario.nombre || req.session.usuario.usuario)); }
  catch (err) { console.error('Error en /api/holded/gastos/pago-saldo:', err); res.status(500).json({ error: err.message }); }
});
// (9 oct 2026) El contable acepta la factura → compra aprobada en Holded.
app.post('/api/holded/gastos/:fileId/aceptar', requiereLogin, soloHolded, async (req, res) => {
  const b = req.body || {};
  try { res.json(await holdedCompras.aceptar(req.params.fileId, { cuenta: b.cuenta, guardarHabitual: !!b.guardarHabitual, fecha: b.fecha, vencimiento: b.vencimiento, pagoFecha: b.pagoFecha, pagoTesoreria: b.pagoTesoreria, reparto: Array.isArray(b.reparto) ? b.reparto : null, leasingFinal: b.leasingFinal, noEsLeasing: !!b.noEsLeasing, sinPagar: !!b.sinPagar }, req.session.usuario.nombre)); }
  catch (err) { console.error('Error en /api/holded/gastos/aceptar:', err); res.status(500).json({ error: err.message }); }
});
// (24 dic 2026) Cuentas de cada vehículo y máquina, y alta de las de uno nuevo.
const holdedVehiculos = require('./lib/holdedVehiculos').crear({
  supabase, planCuentas: holdedCompras.planCuentas, crearCuentaHolded: holdedCompras.crearCuentaHolded,
  todasHolded: async () => (await holdedSync.resolverEmpresa({ forzar: true })).cuentas.map(a => ({ numero: Number(a.number || a.num), nombre: a.name }))
});
app.get('/api/holded/vehiculos', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedVehiculos.listado()) }); }
  catch (err) { console.error('Error en /api/holded/vehiculos:', err); res.status(500).json({ error: err.message }); }
});
app.post('/api/holded/vehiculos', requiereLogin, soloHolded, async (req, res) => {
  const b = req.body || {};
  try { res.json(await holdedVehiculos.anadir({ modelo: b.modelo, matricula: b.matricula, propiedad: b.propiedad }, req.session.usuario.nombre || req.session.usuario.usuario)); }
  catch (err) { console.error('Error en POST /api/holded/vehiculos:', err); res.status(400).json({ error: err.message }); }
});
// Financiero → Config. Cuentas de gasto: plan de cuentas 6 y cuenta habitual
// de cada proveedor (la ficha se guarda con /api/holded/gastos/proveedor).
app.get('/api/cuentas-gasto', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedCompras.configCuentas()) }); }
  catch (err) { console.error('Error en /api/cuentas-gasto:', err); res.status(500).json({ error: err.message }); }
});
app.get('/api/cuentas-gasto/siguiente', requiereLogin, soloHolded, async (req, res) => {
  try { res.json({ ok: true, ...(await holdedCompras.siguienteCuentaGasto(req.query.prefijo)) }); }
  catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/cuentas-gasto', requiereLogin, soloHolded, async (req, res) => {
  try { res.json(await holdedCompras.guardarCuentas((req.body || {}).lineas, req.session.usuario.nombre)); }
  catch (err) { console.error('Error en POST /api/cuentas-gasto:', err); res.status(400).json({ error: err.message }); }
});

app.listen(PORT, () => {
  console.log(`ORUM Central Panel escuchando en puerto ${PORT}`);
  informeComerciales.programarInformeDiario();
  vehiculosModulo.avisos.programar();
  emailFianzas.programar();
  holdedSync.programarVolcadoDiario();
  holdedCompras.programarVolcadoGastos();
  holdedSync.recuperarVolcadoDeHoy().catch(e => console.error('[Holded] recuperarVolcadoDeHoy:', e.message));
  // Prueba de modelo para leer facturas (lib/pruebaModelo.js): solo si hay una pedida en pruebas_modelo
  setTimeout(() => require('./lib/pruebaModelo').crearPruebaModelo({ supabase, facturasArchivos, lecturaFacturas }).ejecutarPendiente()
    .catch(e => console.error('[Prueba modelo]', e.message)), 30 * 1000).unref();
});
