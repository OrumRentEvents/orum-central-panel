// ================================================================
// ORUM Central · Apariencia por usuario (dic 2026) — public/apariencia.css
//
// Modo claro/oscuro, fondo (foto o color pastel liso), tipo de letra, tamaño
// del texto, densidad de las tablas, color de acento, menú plegado y
// animaciones. Vale igual para la interfaz clásica y la nueva (glass.js).
//
// Se guarda por usuario en usuarios.accesos.interfaz (lista de palabras, la
// misma que ya usaba la interfaz nueva: 'oscuro', 'plegado', 'clasica'), así
// que no hace falta tocar la base de datos y le sigue en cualquier ordenador.
// Una copia en este navegador (localStorage) la aplica antes de pintar nada,
// para que la pantalla no parpadee al entrar.
//
// Mismo archivo para el navegador (window.ORUMApariencia) y para las pruebas
// de node (test/apariencia.test.js).
// ================================================================
(function (raiz, fabrica) {
  const m = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { raiz.ORUMApariencia = m; m.arrancar(); }
})(typeof window !== 'undefined' ? window : this, function () {
  // ── Opciones (el primer valor de cada lista es el de siempre) ──
  const FONDOS = {
    foto: { nombre: 'Foto de cada módulo' },
    arena: { nombre: 'Arena', claro: '#F3EBDD', oscuro: '#2A251E' },
    salvia: { nombre: 'Salvia', claro: '#E3EBDF', oscuro: '#1F2620' },
    cielo: { nombre: 'Cielo', claro: '#E1ECF4', oscuro: '#1C232B' },
    lavanda: { nombre: 'Lavanda', claro: '#E9E4F2', oscuro: '#24212C' },
    rosa: { nombre: 'Rosa', claro: '#F4E3E6', oscuro: '#2B2023' },
    melocoton: { nombre: 'Melocotón', claro: '#F8E6D8', oscuro: '#2C231D' },
    menta: { nombre: 'Menta', claro: '#DDF1EA', oscuro: '#1A2824' },
    perla: { nombre: 'Perla', claro: '#EEEEEC', oscuro: '#222221' }
  };
  const LETRAS = {
    defecto: { nombre: 'La de siempre', css: '' },
    inter: { nombre: 'Moderna', css: "'Inter', system-ui, sans-serif" },
    dm: { nombre: 'Clásica', css: "'DM Sans', system-ui, sans-serif" },
    nunito: { nombre: 'Redondeada', css: "'Nunito', system-ui, sans-serif", google: 'Nunito:wght@400;500;600;700' },
    atkinson: { nombre: 'Lectura fácil', css: "'Atkinson Hyperlegible', system-ui, sans-serif", google: 'Atkinson+Hyperlegible:wght@400;700' }
  };
  const TAMANOS = {
    normal: { nombre: 'Normal', zoom: 1 },
    s: { nombre: 'Pequeño', zoom: 0.9 },
    l: { nombre: 'Grande', zoom: 1.1 },
    xl: { nombre: 'Muy grande', zoom: 1.22 }
  };
  const ACENTOS = {
    champan: { nombre: 'Champán', color: '#B8956A' },
    azul: { nombre: 'Azul', color: '#3B6EA8' },
    verde: { nombre: 'Verde', color: '#3F7D58' },
    burdeos: { nombre: 'Burdeos', color: '#8E3B46' },
    grafito: { nombre: 'Grafito', color: '#55524D' }
  };
  const OPCIONES = {
    modo: ['claro', 'oscuro'],
    fondo: Object.keys(FONDOS),
    letra: Object.keys(LETRAS),
    tamano: Object.keys(TAMANOS),
    densidad: ['comoda', 'compacta'],
    acento: Object.keys(ACENTOS),
    menu: ['abierto', 'plegado'],
    animaciones: ['si', 'no']
  };
  const POR_DEFECTO = Object.fromEntries(Object.entries(OPCIONES).map(([k, v]) => [k, v[0]]));

  // ── Palabras guardadas ⇄ preferencias ──
  // 'oscuro' y 'plegado' son las de la interfaz nueva de noviembre: se respetan tal cual.
  const PREFIJOS = { fondo: 'fondo-', letra: 'letra-', tamano: 'tam-', acento: 'acento-' };
  const SUELTAS = { 'oscuro': ['modo', 'oscuro'], 'compacto': ['densidad', 'compacta'], 'plegado': ['menu', 'plegado'], 'sin-animaciones': ['animaciones', 'no'] };
  function esDeApariencia(t) {
    return Object.prototype.hasOwnProperty.call(SUELTAS, t) || Object.values(PREFIJOS).some(p => t.startsWith(p));
  }
  function desdeTokens(tokens) {
    const p = Object.assign({}, POR_DEFECTO);
    (Array.isArray(tokens) ? tokens : []).forEach(t => {
      if (typeof t !== 'string') return;
      if (SUELTAS[t]) { p[SUELTAS[t][0]] = SUELTAS[t][1]; return; }
      for (const [clave, pre] of Object.entries(PREFIJOS)) {
        if (t.startsWith(pre) && OPCIONES[clave].includes(t.slice(pre.length))) p[clave] = t.slice(pre.length);
      }
    });
    return p;
  }
  // Devuelve la lista nueva: conserva lo que no es de apariencia (p. ej. 'clasica').
  function aTokens(prefs, previos) {
    const p = normalizar(prefs);
    const out = (Array.isArray(previos) ? previos : []).filter(t => typeof t === 'string' && !esDeApariencia(t));
    if (p.modo === 'oscuro') out.push('oscuro');
    if (p.densidad === 'compacta') out.push('compacto');
    if (p.menu === 'plegado') out.push('plegado');
    if (p.animaciones === 'no') out.push('sin-animaciones');
    Object.entries(PREFIJOS).forEach(([clave, pre]) => { if (p[clave] !== POR_DEFECTO[clave]) out.push(pre + p[clave]); });
    return [...new Set(out)];
  }
  function normalizar(prefs) {
    const p = Object.assign({}, POR_DEFECTO);
    Object.keys(OPCIONES).forEach(k => { if (prefs && OPCIONES[k].includes(prefs[k])) p[k] = prefs[k]; });
    return p;
  }
  // Clases y variables que se ponen en <html>.
  function estilo(prefs) {
    const p = normalizar(prefs);
    const clases = [];
    const vars = {};
    if (p.fondo !== 'foto') { clases.push('ap-fondo'); vars['--ap-fondo-claro'] = FONDOS[p.fondo].claro; vars['--ap-fondo-oscuro'] = FONDOS[p.fondo].oscuro; }
    if (p.letra !== 'defecto') { clases.push('ap-letra'); vars['--ap-letra'] = LETRAS[p.letra].css; }
    if (p.tamano !== 'normal') { clases.push('ap-tam'); vars['--ap-zoom'] = String(TAMANOS[p.tamano].zoom); }
    if (p.densidad === 'compacta') clases.push('ap-compacto');
    if (p.acento !== 'champan') { clases.push('ap-acento'); vars['--ap-acento'] = ACENTOS[p.acento].color; }
    if (p.animaciones === 'no') clases.push('ap-sin-animaciones');
    return { oscuro: p.modo === 'oscuro', clases, vars };
  }

  // ── Navegador ──
  const CLAVE_LOCAL = 'orum-apariencia';
  const VARS = ['--ap-fondo-claro', '--ap-fondo-oscuro', '--ap-letra', '--ap-zoom', '--ap-acento'];
  let tokens = [];
  let cargado = false;
  let guardando = Promise.resolve();
  let temporizador = null;
  const oyentes = [];

  function local(leer, valor) {
    try {
      if (leer) return JSON.parse(localStorage.getItem(CLAVE_LOCAL) || 'null');
      localStorage.setItem(CLAVE_LOCAL, JSON.stringify(valor));
    } catch (e) { return null; }
  }
  function cargarFuente(letra) {
    const f = LETRAS[letra];
    if (!f || !f.google || document.getElementById('ap-fuente-' + letra)) return;
    const l = document.createElement('link');
    l.id = 'ap-fuente-' + letra; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=' + f.google + '&display=swap';
    document.head.appendChild(l);
  }
  function aplicar() {
    const h = document.documentElement;
    const e = estilo(desdeTokens(tokens));
    [...h.classList].filter(c => c.startsWith('ap-') && c !== 'ap-clasica').forEach(c => h.classList.remove(c));
    e.clases.forEach(c => h.classList.add(c));
    h.classList.toggle('oscuro', e.oscuro);
    VARS.forEach(v => h.style.removeProperty(v));
    Object.entries(e.vars).forEach(([k, v]) => h.style.setProperty(k, v));
    cargarFuente(desdeTokens(tokens).letra);
    const prev = local(true) || {};
    local(false, Object.assign(prev, { tokens }));
    oyentes.forEach(f => { try { f(); } catch (err) {} });
  }
  // Interfaz que se está viendo: la clásica lleva su propio modo oscuro (apariencia.css).
  function marcarInterfaz(cual) {
    document.documentElement.classList.toggle('ap-clasica', cual === 'clasica');
    const prev = local(true) || {};
    local(false, Object.assign(prev, { interfaz: cual }));
  }
  function arrancar() {
    if (typeof document === 'undefined') return;
    const l = local(true);
    if (l && Array.isArray(l.tokens)) tokens = l.tokens.filter(t => typeof t === 'string');
    if (l && l.interfaz === 'clasica') document.documentElement.classList.add('ap-clasica');
    aplicar();
  }
  function usarTokens(lista) { tokens = (Array.isArray(lista) ? lista : []).filter(t => typeof t === 'string'); cargado = true; aplicar(); }
  async function cargar() {
    try { const d = await (await fetch('/api/mis-accesos')).json(); usarTokens((d.accesos && d.accesos.interfaz) || []); }
    catch (e) { cargado = true; }
  }
  function guardar() {
    clearTimeout(temporizador); temporizador = null;
    const enviar = tokens.slice();
    guardando = guardando.then(() => fetch('/api/mis-accesos', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interfaz: enviar }) })
      .then(r => { if (!r.ok) throw new Error('Error ' + r.status); })).catch(e => { console.error('Apariencia:', e); });
    return guardando;
  }
  function guardarEnUnRato() { clearTimeout(temporizador); temporizador = setTimeout(guardar, 400); }
  // Cambia una preferencia (clave de OPCIONES), la aplica al momento y la guarda.
  function fijar(clave, valor) {
    const p = desdeTokens(tokens);
    if (!OPCIONES[clave] || !OPCIONES[clave].includes(valor)) return;
    p[clave] = valor;
    tokens = aTokens(p, tokens);
    aplicar(); guardarEnUnRato();
  }
  function restablecer() { tokens = aTokens(POR_DEFECTO, tokens); aplicar(); return guardar(); }
  // Palabras sueltas (las usa glass.js: 'oscuro', 'plegado', 'clasica').
  const tiene = t => tokens.includes(t);
  function poner(t, si) { tokens = tokens.filter(x => x !== t); if (si) tokens.push(t); aplicar(); guardarEnUnRato(); }

  return {
    FONDOS, LETRAS, TAMANOS, ACENTOS, OPCIONES, POR_DEFECTO,
    desdeTokens, aTokens, normalizar, estilo,
    arrancar, aplicar, marcarInterfaz, usarTokens, cargar, guardar, fijar, restablecer, tiene, poner,
    prefs: () => desdeTokens(tokens),
    get cargado() { return cargado; },
    alCambiar: f => oyentes.push(f)
  };
});
