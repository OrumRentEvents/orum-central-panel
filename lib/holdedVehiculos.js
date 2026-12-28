// Cuentas de Holded de cada vehículo y máquina (24 dic 2026, decidido por Sergio):
// una cuenta por concepto y vehículo, con el mismo final en todas las series y el
// nombre siempre «CONCEPTO - MODELO - MATRÍCULA». Final 00 = depósito de la nave
// (solo combustible) y 99 = vehículos sin cuenta propia.
const SERIES = {
  combustible: { prefijo: '629200', concepto: 'COMBUSTIBLE' },
  reparaciones: { prefijo: '622100', concepto: 'REPARACIONES' },
  seguro: { prefijo: '625100', concepto: 'SEGURO' },
  impuesto: { prefijo: '631100', concepto: 'IMPUESTO CIRCULACIÓN' },
  otros: { prefijo: '629100', concepto: 'ITV, PEAJES Y OTROS' },
  leasing: { prefijo: '524100', concepto: 'LEASING' },
  leasing_largo: { prefijo: '174100', concepto: 'LEASING LARGO PLAZO' },
  intereses: { prefijo: '662310', concepto: 'INTERESES' },
  renting: { prefijo: '621100', concepto: 'RENTING' }
};
const BASICAS = ['combustible', 'reparaciones', 'seguro', 'impuesto', 'otros'];
const SERIES_DE = { propio: BASICAS, alquilado: BASICAS, leasing: [...BASICAS, 'leasing', 'leasing_largo', 'intereses'], renting: [...BASICAS, 'renting'] };
const OTROS = 99;

// Tipo de gasto leído en la factura (lib/lecturaFacturas.js) → serie.
const SERIE_DE_GASTO = {
  combustible: 'combustible', adblue: 'combustible', neumaticos: 'reparaciones', reparacion: 'reparaciones', revision: 'reparaciones',
  itv: 'otros', lavado: 'otros', peajes: 'otros', otro: 'otros', seguro: 'seguro', renting: 'renting'
};

const numeroCuenta = (serie, final) => Number(SERIES[serie].prefijo + String(final).padStart(2, '0'));
function serieDe(numero) {
  const n = String(numero || '');
  if (n.length !== 8) return null;
  const s = Object.keys(SERIES).find(k => n.startsWith(SERIES[k].prefijo));
  return s ? { serie: s, final: Number(n.slice(6)) } : null;
}
const limpiarMatricula = m => String(m || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const nombreCuenta = (serie, nombre) => `${SERIES[serie].concepto} - ${nombre}`;

// cuentas: [{numero, nombre}] del plan y/o de Holded → un vehículo por final.
function vehiculosDe(cuentas) {
  const porFinal = {};
  (cuentas || []).forEach(c => {
    const s = serieDe(c.numero);
    if (!s || s.final === 0) return;
    const v = porFinal[s.final] = porFinal[s.final] || { final: s.final, nombre: '', modelo: '', matricula: '', cuentas: {} };
    v.cuentas[s.serie] = Number(c.numero);
    const inicio = SERIES[s.serie].concepto + ' - ';
    if (!v.nombre && String(c.nombre || '').toUpperCase().startsWith(inicio)) {
      v.nombre = String(c.nombre).slice(inicio.length).trim();
      const partes = v.nombre.split(' - ');
      const ultima = limpiarMatricula(partes[partes.length - 1]);
      if (partes.length > 1 && /\d/.test(ultima)) { v.matricula = ultima; v.modelo = partes.slice(0, -1).join(' - '); } else v.modelo = v.nombre;
    }
  });
  return Object.values(porFinal).filter(v => v.nombre).sort((a, b) => a.final - b.final);
}

const buscarPorMatricula = (vehiculos, matricula) => { const m = limpiarMatricula(matricula); return m ? vehiculos.find(v => v.matricula === m) || null : null; };

// Cuenta que toca a un gasto de vehículo. Devuelve {serie, cuenta}; cuenta null = falta elegir el vehículo.
function cuentaDeGasto(vehiculos, { matricula, gastoVehiculo }) {
  const serie = SERIE_DE_GASTO[gastoVehiculo];
  if (!serie) return null;
  const v = buscarPorMatricula(vehiculos, matricula);
  if (v) return { serie, cuenta: v.cuentas[serie] || null };
  return { serie, cuenta: null };
}

function siguienteFinal(cuentas) {
  const usados = (cuentas || []).map(c => serieDe(c.numero)).filter(s => s && s.final < OTROS).map(s => s.final);
  const n = Math.max(0, ...usados) + 1;
  if (n >= OTROS) throw new Error('No quedan números libres para más vehículos');
  return n;
}

// Qué cuentas hay que crear para un vehículo: las que le falten de su tipo.
function planVehiculo(cuentas, { modelo, matricula, propiedad }) {
  const mat = limpiarMatricula(matricula);
  if (!mat) throw new Error('Falta la matrícula');
  const series = SERIES_DE[propiedad || 'propio'];
  if (!series) throw new Error('Tipo de vehículo no válido');
  const ya = buscarPorMatricula(vehiculosDe(cuentas), mat);
  const mod = String(modelo || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!ya && !mod) throw new Error('Falta el nombre del vehículo');
  const nombre = ya ? ya.nombre : `${mod} - ${mat}`;
  const final = ya ? ya.final : siguienteFinal(cuentas);
  return { final, nombre, matricula: mat, existia: !!ya, crear: series.filter(s => !ya || !ya.cuentas[s]).map(s => ({ serie: s, numero: numeroCuenta(s, final), nombre: nombreCuenta(s, nombre) })) };
}

// deps: planCuentas() (cuentas_gasto), todasHolded() ([{numero,nombre}]) y crearCuentaHolded(numero, nombre).
function crear({ supabase, planCuentas, todasHolded, crearCuentaHolded }) {
  const activos = async () => {
    const { data, error } = await supabase.from('vehiculos').select('matricula,marca,modelo,propiedad').eq('activo', true).not('matricula', 'is', null).order('id');
    if (error) throw new Error(error.message);
    return data || [];
  };
  async function cuentas({ exigirHolded = false } = {}) {
    const lista = new Map((await planCuentas({ soloActivas: true })).map(c => [Number(c.numero), c]));
    try { (await todasHolded()).forEach(c => { if (serieDe(c.numero) && !lista.has(Number(c.numero))) lista.set(Number(c.numero), c); }); }
    catch (e) { if (exigirHolded) throw new Error('No se ha podido consultar Holded: ' + e.message); }
    return [...lista.values()];
  }
  async function listado() {
    const [cs, flota] = await Promise.all([cuentas(), activos().catch(() => [])]);
    const vehiculos = vehiculosDe(cs);
    const sin_cuentas = flota.map(v => {
      const ya = buscarPorMatricula(vehiculos, v.matricula);
      const faltan = (SERIES_DE[v.propiedad] || BASICAS).filter(s => !ya || !ya.cuentas[s]);
      return { matricula: limpiarMatricula(v.matricula), modelo: [v.marca, v.modelo].filter(Boolean).join(' '), propiedad: v.propiedad || 'propio', tiene: !!ya, faltan: faltan.map(s => SERIES[s].concepto) };
    }).filter(v => v.faltan.length);
    return { vehiculos, sin_cuentas, deposito: (cs.find(c => Number(c.numero) === 62900014) || {}).numero || null };
  }
  let creando = false;
  async function anadir(datos, usuario) {
    if (creando) throw new Error('Ya se están creando las cuentas de otro vehículo');
    creando = true;
    try {
      const existentes = await cuentas({ exigirHolded: true });
      const plan = planVehiculo(existentes, datos);
      if (!plan.crear.length) throw new Error('Ese vehículo ya tiene todas sus cuentas');
      const enHolded = new Set((await todasHolded()).map(c => Number(c.numero)));
      const creadas = [], errores = [];
      for (const c of plan.crear) {
        try {
          if (!enHolded.has(c.numero)) await crearCuentaHolded(c.numero, c.nombre);
          if (String(c.numero).startsWith('6')) {
            const { error } = await supabase.from('cuentas_gasto').upsert({ numero: c.numero, nombre: c.nombre, activa: true, actualizado_por: usuario || null, actualizado_en: new Date().toISOString() });
            if (error) throw new Error(error.message);
          }
          creadas.push(c);
        } catch (e) { errores.push(`${c.numero} ${c.nombre}: ${e.message}`); }
      }
      return { ok: !errores.length, final: plan.final, nombre: plan.nombre, creadas, errores };
    } finally { creando = false; }
  }
  return { listado, anadir, cuentas };
}

module.exports = { crear, SERIES, OTROS, numeroCuenta, nombreCuenta, serieDe, vehiculosDe, buscarPorMatricula, cuentaDeGasto, planVehiculo, siguienteFinal };
