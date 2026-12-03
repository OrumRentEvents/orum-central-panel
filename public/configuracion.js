// ================================================================
// ORUM Central · Configuración (dic 2026) — estilos en public/apariencia.css
//
// - Portada: todos los ajustes del panel en tarjetas por áreas. Cada tarjeta
//   abre la pantalla de siempre (mismas funciones y mismos permisos del MENU);
//   solo salen las que el usuario puede abrir.
// - Apariencia: modo, fondo, letra, tamaño, densidad y acento de cada usuario
//   (public/apariencia.js, guardado en usuarios.accesos.interfaz).
// - Botón «⚙ Configurar» (solo Sergio): en las pantallas de datos con ajustes
//   propios abre esos ajustes en una ventana lateral (un iframe del panel con
//   /?panel=<destino>) y al cerrarla vuelve a cargar la pantalla.
// ================================================================
(function () {
  const AP = window.ORUMApariencia;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICONOS = {
    paleta: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.2-4-7.6-9-7.6z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/><circle cx="17" cy="11" r="1"/>'),
    calendario: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
    factura: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
    libro: svg('<path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 20a4 4 0 0 1 0-8h10"/>'),
    repetir: svg('<path d="M4 12V9a3 3 0 0 1 3-3h13l-3-3M20 12v3a3 3 0 0 1-3 3H4l3 3"/>'),
    personas: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>'),
    moneda: svg('<circle cx="12" cy="12" r="9"/><path d="M15 9a3 3 0 0 0-3-1.5c-1.7 0-3 .9-3 2.2 0 3.1 6 1.6 6 4.7 0 1.3-1.3 2.1-3 2.1a3.4 3.4 0 0 1-3-1.5M12 6v1.5M12 16.5V18"/>'),
    reloj: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    volante: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 14v7M10 12H3M14 12h7"/>'),
    usuario: svg('<circle cx="10" cy="8" r="4"/><path d="M3 20a7 7 0 0 1 11-5.7"/><circle cx="18" cy="17" r="2.5"/><path d="M18 13v1.5M18 19.5V21M14 17h1.5M20.5 17H22"/>'),
    actividad: svg('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
    sincro: svg('<path d="M20 11A8 8 0 0 0 5.3 6.7L3 9M4 13a8 8 0 0 0 14.7 4.3L21 15"/><path d="M3 4v5h5M21 20v-5h-5"/>'),
    engranaje: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    atras: svg('<path d="m15 6-6 6 6 6"/>')
  };

  // ── Todos los ajustes del panel ──
  // menu: id del MENU que abre (y que decide quién lo ve). personal: ajuste de cada usuario.
  // antes: preparación para abrir esa pantalla directamente en sus ajustes.
  const DESTINOS = [
    { id: 'apariencia', grupo: 'Mi cuenta', icono: 'paleta', titulo: 'Apariencia', desc: 'Modo claro u oscuro, fondo, letra, tamaño y color', menu: 'apariencia', personal: true },
    { id: 'calendario-google', grupo: 'Mi cuenta', icono: 'calendario', titulo: 'Calendario de Google', desc: 'Conectar tu calendario para ver reuniones y visitas', menu: 'calendario', personal: true },
    { id: 'fin-fact-config', grupo: 'Financiero', icono: 'factura', titulo: 'Facturas de proveedores', desc: 'Departamento y tipo de gasto de cada proveedor', menu: 'fin-fact-config' },
    { id: 'fin-cuentas-gasto', grupo: 'Financiero', icono: 'libro', titulo: 'Cuentas de gasto', desc: 'Cuenta contable de cada proveedor para Holded', menu: 'fin-cuentas-gasto' },
    { id: 'fin-gastos-anuales', grupo: 'Financiero', icono: 'repetir', titulo: 'Pagos anuales', desc: 'Gastos fijos del año y su vigencia', menu: 'fin-gastos-anuales' },
    { id: 'per-config', grupo: 'Personal', icono: 'personas', titulo: 'Departamentos', desc: 'Departamento de cada persona y fusión de fichas', menu: 'per-config' },
    { id: 'tarifas-extras', grupo: 'Personal', icono: 'moneda', titulo: 'Tarifas de extras', desc: 'Precios por hora, importes fijos y descansos', menu: 'per-aprobar-extras',
      antes: () => { if (typeof gestionExtras !== 'undefined') gestionExtras.pestana = 'ajustes'; } },
    { id: 'bolsa-config', grupo: 'Personal', icono: 'reloj', titulo: 'Bolsa de horas', desc: 'Saldo de horas de cada persona', menu: 'bolsa-config' },
    { id: 'ranking', grupo: 'Operaciones', icono: 'volante', titulo: 'Ranking de conductores', desc: 'Límites de velocidad y peso de cada falta', menu: 'veh-ranking',
      antes: () => { if (typeof vehRankAjustes !== 'undefined') vehRankAjustes = true; } },
    { id: 'usuarios', grupo: 'Sistema', icono: 'usuario', titulo: 'Usuarios', desc: 'Altas, roles, contraseñas y PIN', menu: 'usuarios' },
    { id: 'actividad', grupo: 'Sistema', icono: 'actividad', titulo: 'Actividad y accesos', desc: 'Quién entra, desde dónde y qué hace', menu: 'actividad' },
    { id: 'sync-status', grupo: 'Sistema', icono: 'sincro', titulo: 'Sincronización con Rentman', desc: 'Estado de la copia de datos (se abre aparte)', menu: 'sync-status' }
  ];
  const GRUPOS = ['Mi cuenta', 'Financiero', 'Personal', 'Operaciones', 'Sistema'];

  // Pantalla de datos → sus ajustes (botón ⚙, solo Sergio).
  const AJUSTES_DE_PANTALLA = {
    'fin-fact-listado': 'fin-fact-config',
    'fin-cierre-mensual': 'fin-cuentas-gasto', 'fin-holded': 'fin-cuentas-gasto',
    'fin-resumen': 'fin-gastos-anuales',
    'per-nominas': 'per-config', 'per-informe': 'per-config', 'per-analisis': 'per-config', 'per-historico': 'per-config', 'per-comparador': 'per-config',
    'per-aprobar-extras': 'tarifas-extras', 'per-extras': 'tarifas-extras',
    'per-bolsa': 'bolsa-config',
    'veh-ranking': 'ranking'
  };

  const esSergio = () => typeof usuarioActual !== 'undefined' && usuarioActual && String(usuarioActual.usuario || '').toLowerCase() === 'sergio';
  const destino = id => DESTINOS.find(d => d.id === id);
  const accesos = () => (typeof accesosDisponibles === 'function' ? accesosDisponibles() : {});
  // personal: ajustes de cada uno. El resto solo para quien tiene la Configuración completa
  // (no Comercial, Logística ni solo consulta, aunque puedan ver esa pantalla de datos).
  const configCompleta = () => {
    const c = typeof menuVisibleUsuario === 'function' && menuVisibleUsuario().find(i => i.id === 'config');
    return !!(c && c.submenu.some(s => !s.personal && itemVisibleUsuario(s)));
  };
  const visible = d => !!(d && accesos()[d.menu] && (d.personal || configCompleta()));
  function abrirDestino(id) {
    const d = destino(id), a = d && accesos()[d.menu];
    if (!a) return false;
    if (d.antes) d.antes();
    a.abrir();
    return true;
  }

  // ── Portada ──
  // Estas pantallas no tienen datos con fecha: sin el indicador «Actualizado…» de la cabecera
  function sinFecha() { const i = document.getElementById('last-update-indicator'); if (i) i.classList.add('cfg-sin-fecha'); }
  function cargarPortada() {
    document.getElementById('content-title').textContent = 'Configuración';
    sinFecha();
    const lista = DESTINOS.filter(visible);
    const body = document.getElementById('content-body');
    body.innerHTML = `<div class="cfg">
      <p class="cfg-intro">Todos los ajustes de ORUM Central en un solo sitio. Pulsa una tarjeta para abrirla.</p>
      ${GRUPOS.map(g => {
        const ds = lista.filter(d => d.grupo === g);
        if (!ds.length) return '';
        return `<section class="cfg-grupo"><p class="cfg-grupo-titulo">${esc(g)}</p><div class="cfg-rejilla">
          ${ds.map(d => `<button type="button" class="cfg-tarjeta" data-destino="${d.id}"><span class="cfg-icono">${ICONOS[d.icono]}</span><span><span class="cfg-titulo">${esc(d.titulo)}</span><span class="cfg-desc">${esc(d.desc)}</span></span></button>`).join('')}
        </div></section>`;
      }).join('')}
    </div>`;
    body.querySelectorAll('[data-destino]').forEach(b => b.addEventListener('click', () => abrirDestino(b.dataset.destino)));
  }

  // ── Apariencia ──
  const puedeInterfazNueva = () => {
    const it = typeof MENU !== 'undefined' && MENU.find(i => i.id === 'nueva-interfaz');
    return !!(it && typeof itemVisibleUsuario === 'function' && itemVisibleUsuario(it));
  };
  const enGlass = () => document.documentElement.classList.contains('glass');
  function botonVolver() {
    return accesos()['config-inicio'] ? `<button type="button" class="cfg-volver" data-volver>${ICONOS.atras.replace('<svg', '<svg width="16" height="16"')} Configuración</button>` : '';
  }
  function cargarApariencia() {
    document.getElementById('content-title').textContent = 'Apariencia';
    sinFecha();
    pintarApariencia();
  }
  function pintarApariencia() {
    const body = document.getElementById('content-body');
    if (!body) return;
    const p = AP.prefs();
    const op = (clave, valor, contenido, extra) => `<button type="button" class="cfg-opcion${extra ? ' ' + extra : ''}${p[clave] === valor ? ' activa' : ''}" data-clave="${clave}" data-valor="${valor}" aria-pressed="${p[clave] === valor}">${contenido}</button>`;
    const muestra = (fondo, panel, linea) => `<span class="cfg-muestra" style="background:${fondo}"><i style="top:10px; width:40%; background:${linea}"></i><i style="top:26px; background:${panel}; height:36px"></i></span>`;
    const glassUsuario = puedeInterfazNueva();
    const fondoFoto = 'linear-gradient(135deg, #cdb79a, #8e9fa8 55%, #d9c6ad)';
    body.innerHTML = `<div class="cfg">
      ${botonVolver()}
      <p class="cfg-intro">Elige cómo quieres ver ORUM Central. Los cambios se aplican al momento y te siguen en cualquier ordenador; los demás usuarios no se ven afectados.</p>

      <section class="cfg-seccion"><h3>Modo</h3><p class="cfg-ayuda">Claro para el día a día; oscuro descansa la vista con poca luz.</p>
        <div class="cfg-opciones">
          ${op('modo', 'claro', muestra('#F4F1EC', '#FFFFFF', '#D8D2C8') + 'Claro')}
          ${op('modo', 'oscuro', muestra('#1A1917', '#2C2A27', '#4A4640') + 'Oscuro')}
        </div></section>

      <section class="cfg-seccion"><h3>Fondo</h3><p class="cfg-ayuda">La foto de cada módulo (liquid glass) o un color liso suave.${glassUsuario ? ' En el diseño clásico la foto se ve como el fondo de siempre.' : ''}</p>
        <div class="cfg-opciones">
          ${op('fondo', 'foto', `<span class="cfg-circulo" style="background:${fondoFoto}"></span>Foto`, 'color')}
          ${Object.entries(AP.FONDOS).filter(([k]) => k !== 'foto').map(([k, f]) => op('fondo', k, `<span class="cfg-circulo" style="background:${f.claro}"></span>${esc(f.nombre)}`, 'color')).join('')}
        </div></section>

      <section class="cfg-seccion"><h3>Tipo de letra</h3><p class="cfg-ayuda">«Lectura fácil» está pensada para distinguir bien números y letras parecidas.</p>
        <div class="cfg-opciones">
          ${Object.entries(AP.LETRAS).map(([k, f]) => op('letra', k, `<span class="cfg-aa" style="${f.css ? 'font-family:' + esc(f.css) : ''}">Aa 1,5 €</span>${esc(f.nombre)}`)).join('')}
        </div></section>

      <section class="cfg-seccion"><h3>Tamaño del texto</h3><p class="cfg-ayuda">Amplía o reduce todo el panel por igual: textos, tablas y botones.</p>
        <div class="cfg-opciones">
          ${['s', 'normal', 'l', 'xl'].map((k, i) => op('tamano', k, `<span class="cfg-aa" style="font-size:${[18, 22, 27, 32][i]}px">A</span>${esc(AP.TAMANOS[k].nombre)}`)).join('')}
        </div></section>

      <section class="cfg-seccion"><h3>Densidad de las tablas</h3><p class="cfg-ayuda">Compacta mete más filas en pantalla.</p>
        <div class="cfg-opciones">
          ${op('densidad', 'comoda', '<span class="cfg-aa" style="font-size:18px; letter-spacing:2px">☰</span>Cómoda')}
          ${op('densidad', 'compacta', '<span class="cfg-aa" style="font-size:14px; letter-spacing:2px">≡</span>Compacta')}
        </div></section>

      <section class="cfg-seccion"><h3>Color de acento</h3><p class="cfg-ayuda">El color de botones, pestañas y lo seleccionado.</p>
        <div class="cfg-opciones">
          ${Object.entries(AP.ACENTOS).map(([k, a]) => op('acento', k, `<span class="cfg-circulo" style="background:${a.color}"></span>${esc(a.nombre)}`, 'color')).join('')}
        </div></section>

      <section class="cfg-seccion"><h3>Más opciones</h3>
        ${glassUsuario ? `<div class="cfg-interruptor"><span>Interfaz<small>La nueva (liquid glass) o el diseño clásico de siempre.</small></span>
          <span class="cfg-opciones"><button type="button" class="cfg-boton${enGlass() ? ' lleno' : ''}" data-interfaz="nueva">Nueva</button><button type="button" class="cfg-boton${enGlass() ? '' : ' lleno'}" data-interfaz="clasica">Clásica</button></span></div>
        <div class="cfg-interruptor"><span>Menú lateral plegado al entrar<small>Solo en la interfaz nueva: deja más sitio a los datos.</small></span>
          <span class="cfg-opciones">${op('menu', 'abierto', 'Abierto')}${op('menu', 'plegado', 'Plegado')}</span></div>` : ''}
        <div class="cfg-interruptor"><span>Animaciones<small>Quítalas si el ordenador va lento o te marean.</small></span>
          <span class="cfg-opciones">${op('animaciones', 'si', 'Con animaciones')}${op('animaciones', 'no', 'Sin animaciones')}</span></div>
      </section>

      <p style="margin:18px 0 0"><button type="button" class="cfg-boton" data-restablecer>Volver a la apariencia de siempre</button></p>
    </div>`;
    body.querySelectorAll('[data-clave]').forEach(b => b.addEventListener('click', () => {
      AP.fijar(b.dataset.clave, b.dataset.valor);
      if (b.dataset.clave === 'menu') { const m = document.getElementById('g-menu'); if (m) m.classList.toggle('plegado', b.dataset.valor === 'plegado'); }
      pintarApariencia(); avisar('Guardado');
    }));
    body.querySelectorAll('[data-interfaz]').forEach(b => b.addEventListener('click', async () => {
      const nueva = b.dataset.interfaz === 'nueva';
      if (nueva === enGlass()) return;
      AP.poner('clasica', !nueva); await AP.guardar(); location.hash = ''; location.reload();
    }));
    const r = body.querySelector('[data-restablecer]');
    if (r) r.addEventListener('click', async () => { await AP.restablecer(); pintarApariencia(); avisar('Apariencia de siempre'); });
    const v = body.querySelector('[data-volver]');
    if (v) v.addEventListener('click', () => { const a = accesos()['config-inicio']; if (a) a.abrir(); });
  }
  let avisoT = null;
  function avisar(texto) {
    let el = document.getElementById('cfg-aviso');
    if (!el) { el = document.createElement('div'); el.id = 'cfg-aviso'; el.className = 'cfg-aviso'; document.body.appendChild(el); }
    el.textContent = '✓ ' + texto; el.classList.add('visible');
    clearTimeout(avisoT); avisoT = setTimeout(() => el.classList.remove('visible'), 1600);
  }

  // ── Botón ⚙ y ventana lateral (solo Sergio) ──
  let pantallaActual = null;
  function alCambiarPantalla(idCompleto) {
    pantallaActual = String(idCompleto || '').replace(/^menu-item-/, '');
    const ind = document.getElementById('last-update-indicator');
    if (ind) ind.classList.remove('cfg-sin-fecha');
    if (document.documentElement.classList.contains('cfg-modo-panel')) return;
    const cab = document.querySelector('.main-header');
    let b = document.getElementById('cfg-engranaje');
    const d = esSergio() && destino(AJUSTES_DE_PANTALLA[pantallaActual]);
    if (!d || !visible(d)) { if (b) b.remove(); return; }
    if (!cab) return;
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.id = 'cfg-engranaje'; b.className = 'cfg-engranaje';
      cab.insertBefore(b, document.getElementById('last-update-indicator'));
    }
    b.innerHTML = ICONOS.engranaje + 'Configurar';
    b.title = 'Abrir ' + d.titulo + ' sin salir de esta pantalla';
    b.onclick = () => abrirPanel(d.id);
  }
  function abrirPanel(id) {
    const d = destino(id);
    if (!d || document.getElementById('cfg-panel')) return;
    const velo = document.createElement('div');
    velo.className = 'cfg-panel-velo'; velo.id = 'cfg-panel-velo';
    const panel = document.createElement('aside');
    panel.className = 'cfg-panel'; panel.id = 'cfg-panel';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', d.titulo);
    panel.innerHTML = `<header><span>${esc(d.titulo)}</span><button type="button" id="cfg-panel-cerrar">Cerrar y actualizar</button></header><iframe src="/?panel=${encodeURIComponent(id)}" title="${esc(d.titulo)}"></iframe>`;
    document.body.appendChild(velo); document.body.appendChild(panel);
    requestAnimationFrame(() => { velo.classList.add('abierto'); panel.classList.add('abierto'); });
    const pantalla = pantallaActual;
    const cerrar = () => {
      velo.classList.remove('abierto'); panel.classList.remove('abierto');
      document.removeEventListener('keydown', tecla);
      setTimeout(() => { velo.remove(); panel.remove(); }, 300);
      // Vuelve a cargar la pantalla de datos con los ajustes nuevos
      const a = pantalla && accesos()[pantalla];
      if (a) a.abrir();
    };
    const tecla = e => { if (e.key === 'Escape') cerrar(); };
    velo.addEventListener('click', cerrar);
    panel.querySelector('#cfg-panel-cerrar').addEventListener('click', cerrar);
    document.addEventListener('keydown', tecla);
  }

  // Dentro de la ventana lateral (/?panel=<destino>): solo esa pantalla de ajustes.
  const pedidoPanel = () => new URLSearchParams(location.search).get('panel');
  function modoPanel() {
    const id = pedidoPanel();
    if (!id || !esSergio() || !destino(id)) return false;
    document.documentElement.classList.add('cfg-modo-panel');
    document.documentElement.classList.add('ap-clasica'); // sin guardarlo: la ventana de fuera puede ser la interfaz nueva
    const abrir = () => { if (!abrirDestino(id)) document.getElementById('content-body').innerHTML = '<p class="loading-text">No se ha podido abrir este ajuste.</p>'; };
    // Algunas pantallas viven en scripts aparte (vehiculos.js, bolsa.js…)
    if (document.readyState === 'complete') abrir(); else window.addEventListener('load', abrir, { once: true });
    return true;
  }

  // ── Buscador y filtros para las listas largas de ajustes (dic 2026) ──
  // Barra con buscador, botones de filtro y desplegables encima de una lista.
  // No toca los datos: solo oculta filas, así «Guardar» sigue guardándolo todo.
  //   clave: recuerda lo elegido al volver a pintar la pantalla
  //   antes: elemento delante del que va la barra
  //   filas(): filas a filtrar (tr o div)
  //   chips: [{ k, label, test(fila) }]   selects: [{ k, label, opciones: [[valor, texto]], test(fila, valor) }]
  //   extra: html a la derecha (p. ej. el botón Guardar)
  const estadosFiltro = {};
  const sinAcentos = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function textoFila(fila) {
    const partes = [];
    const w = document.createTreeWalker(fila, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest('select, option, datalist, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    while (w.nextNode()) partes.push(w.currentNode.nodeValue);
    fila.querySelectorAll('input[type=text], input:not([type])').forEach(i => partes.push(i.value));
    fila.querySelectorAll('select').forEach(sel => { const o = sel.options[sel.selectedIndex]; if (o && o.value) partes.push(o.text); });
    return sinAcentos(partes.join(' '));
  }
  function barraFiltros(o) {
    const st = estadosFiltro[o.clave] = estadosFiltro[o.clave] || { texto: '', chip: '', sel: {} };
    const barra = document.createElement('div');
    barra.className = 'cfg-filtros' + (o.fija ? ' fija' : '');
    barra.innerHTML = `<label class="cfg-buscar">${svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>')}<input type="search" placeholder="${esc(o.placeholder || 'Buscar…')}" value="${esc(st.texto)}" aria-label="Buscar"></label>
      ${(o.chips || []).length ? `<div class="cfg-chips"><button type="button" class="cfg-chip" data-chip="">Todos</button>${o.chips.map(c => `<button type="button" class="cfg-chip" data-chip="${esc(c.k)}">${esc(c.label)}<span class="cfg-chip-n"></span></button>`).join('')}</div>` : ''}
      ${(o.selects || []).map(sl => `<select class="cfg-filtro-sel" data-sel="${esc(sl.k)}" aria-label="${esc(sl.label)}"><option value="">${esc(sl.label)}: todos</option>${sl.opciones.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`).join('')}
      <span class="cfg-contador"></span>${o.extra ? `<span class="cfg-filtros-extra">${o.extra}</span>` : ''}`;
    o.antes.parentNode.insertBefore(barra, o.antes);
    barra.querySelectorAll('[data-sel]').forEach(el => { el.value = st.sel[el.dataset.sel] || ''; });
    const aplicar = () => {
      const filas = [...o.filas()];
      const q = sinAcentos(st.texto).trim().split(/\s+/).filter(Boolean);
      const chip = (o.chips || []).find(c => c.k === st.chip);
      let n = 0;
      filas.forEach(f => {
        let ok = (!q.length || (t => q.every(p => t.includes(p)))(textoFila(f)))
          && (!chip || chip.test(f))
          && (o.selects || []).every(sl => !st.sel[sl.k] || sl.test(f, st.sel[sl.k]));
        f.style.display = ok ? '' : 'none';
        if (ok) n++;
      });
      barra.querySelectorAll('[data-chip]').forEach(b => {
        b.classList.toggle('activa', b.dataset.chip === st.chip);
        const c = (o.chips || []).find(x => x.k === b.dataset.chip);
        const ne = b.querySelector('.cfg-chip-n');
        if (c && ne) ne.textContent = ' ' + filas.filter(c.test).length;
      });
      barra.querySelector('.cfg-contador').textContent = n === filas.length ? filas.length + ' en total' : 'Mostrando ' + n + ' de ' + filas.length;
      if (o.alFiltrar) o.alFiltrar(n);
    };
    barra.querySelector('input').addEventListener('input', e => { st.texto = e.target.value; aplicar(); });
    barra.querySelectorAll('[data-chip]').forEach(b => b.addEventListener('click', () => { st.chip = b.dataset.chip; aplicar(); }));
    barra.querySelectorAll('[data-sel]').forEach(el => el.addEventListener('change', () => { st.sel[el.dataset.sel] = el.value; aplicar(); }));
    aplicar();
    return { barra, aplicar };
  }
  // Pestañas de sección dentro de una pantalla (solo muestran/ocultan, no recargan)
  const seccionElegida = {};
  function pestanasSeccion(o) {
    const nav = document.createElement('div');
    nav.className = 'cfg-secciones';
    nav.innerHTML = o.secciones.map(sc => `<button type="button" class="cfg-seccion-boton" data-sec="${esc(sc.k)}">${esc(sc.label)}${sc.aviso ? ` <span class="cfg-aviso-n">${esc(sc.aviso)}</span>` : ''}</button>`).join('');
    o.antes.parentNode.insertBefore(nav, o.antes);
    const elegir = k => {
      seccionElegida[o.clave] = k;
      o.secciones.forEach(sc => sc.elementos().forEach(el => { el.style.display = sc.k === k ? '' : 'none'; }));
      nav.querySelectorAll('[data-sec]').forEach(b => b.classList.toggle('activa', b.dataset.sec === k));
      if (o.alElegir) o.alElegir(k);
    };
    nav.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => elegir(b.dataset.sec)));
    elegir(o.secciones.some(sc => sc.k === seccionElegida[o.clave]) ? seccionElegida[o.clave] : o.secciones[0].k);
    return { nav, elegir };
  }
  window.CfgFiltros = { barra: barraFiltros, secciones: pestanasSeccion, textoFila };

  window.ORUMConfig = { DESTINOS, AJUSTES_DE_PANTALLA, abrirDestino, alCambiarPantalla, abrirPanel, modoPanel, pedidoPanel };
  window.cargarPortadaConfiguracion = cargarPortada;
  window.cargarApariencia = cargarApariencia;
})();
