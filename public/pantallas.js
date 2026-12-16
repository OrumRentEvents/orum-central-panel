// Pantallas que se ven igual en el panel y en su página suelta del móvil (dic 2026).
// Cada pantalla vive en public/pantallas/<nombre>.js (+ .css) y se pinta dentro de
// un contenedor, sin iframes. Su código es el de la página de siempre: aquí se le da
// un «document» que solo ve su contenedor, intervalos que se paran al salir de la
// pantalla y los onclick="…" del HTML ligados a sus propias funciones.
//   ORUMPantallas.definir(nombre, html, fn)                (lo llama cada pantalla)
//   ORUMPantallas.montar(nombre, contenedor, { panel, params })
(function () {
  var definidas = {};

  function documentoDe(raiz, capa) {
    var escuchas = [];
    var buscar = function (s) { return raiz.querySelector(s) || (capa && capa.querySelector(s)); };
    var propios = {
      getElementById: function (id) { return buscar('#' + CSS.escape(id)); },
      querySelector: buscar,
      querySelectorAll: function (s) { return capa ? [].slice.call(raiz.querySelectorAll(s)).concat([].slice.call(capa.querySelectorAll(s))) : raiz.querySelectorAll(s); },
      getElementsByClassName: function (c) { return raiz.getElementsByClassName(c); },
      body: capa || raiz, // lo que la pantalla cuelga del body (visores, ventanas) va a la capa flotante
      // visibilitychange solo existe en el documento de verdad: se quita al salir de la pantalla
      addEventListener: function (tipo, fn, op) {
        if (tipo !== 'visibilitychange') return raiz.addEventListener(tipo, fn, op);
        var envuelta = function (e) { if (!raiz.isConnected) return document.removeEventListener(tipo, envuelta); fn.call(this, e); };
        escuchas.push(envuelta);
        document.addEventListener(tipo, envuelta, op);
      },
      removeEventListener: function (tipo, fn, op) { raiz.removeEventListener(tipo, fn, op); }
    };
    return new Proxy(document, {
      get: function (t, p) {
        if (Object.prototype.hasOwnProperty.call(propios, p)) return propios[p];
        var v = t[p];
        return typeof v === 'function' ? v.bind(t) : v;
      },
      set: function (t, p, v) { if (p !== 'title') t[p] = v; return true; }
    });
  }

  function intervaloDe(raiz) {
    return function (fn, ms) {
      var id = setInterval(function () { if (!raiz.isConnected) return clearInterval(id); fn(); }, ms);
      return id;
    };
  }

  // Cambia cada onclick="…" (y onchange, oninput…) por una función que evalúa ese
  // código dentro de la pantalla, así ve sus variables y funciones sin ser globales.
  function enlazar(raiz, evaluar, capa) {
    var procesar = function (nodo) {
      if (nodo.nodeType !== 1) return;
      var todos = [nodo].concat([].slice.call(nodo.querySelectorAll('*')));
      todos.forEach(function (el) {
        // Una pantalla dentro de otra (p. ej. el Cuadrante dentro de Horarios): sus onclick son suyos
        var duena = el.closest('.pantalla');
        if (duena && duena !== raiz && duena !== capa && raiz.contains(duena)) return;
        [].slice.call(el.attributes).forEach(function (a) {
          if (a.name.slice(0, 2) !== 'on') return;
          var codigo = a.value, tipo = a.name;
          el.removeAttribute(tipo);
          el[tipo] = function (event) { return evaluar.call(this, codigo, event); };
        });
      });
    };
    var observador = new MutationObserver(function (ms) {
      ms.forEach(function (m) { [].forEach.call(m.addedNodes, procesar); });
    });
    [raiz, capa].forEach(function (n) { if (n) { observador.observe(n, { childList: true, subtree: true }); procesar(n); } });
  }

  function definir(nombre, html, fn) { definidas[nombre] = { html: html, fn: fn }; }

  function montar(nombre, raiz, op) {
    op = op || {};
    var d = definidas[nombre];
    if (!d) { raiz.innerHTML = '<p class="loading-text">No se ha podido cargar esta pantalla.</p>'; return; }
    var params = new URLSearchParams(op.params || (op.panel ? '' : location.search));
    if (op.panel) params.set('embebido', '1');
    raiz.className = 'pantalla mod-' + nombre + (op.panel ? ' modp' : '');
    raiz.innerHTML = d.html;
    // En el panel, las ventanas y avisos flotantes (#modal, #toast, visores…) van en una capa
    // sobre toda la página: dentro del contenido quedarían recortados por sus marcos.
    var capa = null;
    if (raiz._capa) raiz._capa.remove();
    if (op.panel) {
      capa = raiz._capa = document.createElement('div');
      capa.className = raiz.className + ' pantalla-capa';
      [].slice.call(raiz.children).forEach(function (el) {
        if (/modal|toast|visor|ventana|overlay/i.test(el.id || '')) capa.appendChild(el);
      });
      document.body.appendChild(capa);
      var vigilar = setInterval(function () { if (!raiz.isConnected) { clearInterval(vigilar); capa.remove(); } }, 1000);
      // Los enlaces a una sección (#…) no deben cambiar la dirección: el panel usa el # para sus pantallas
      raiz.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href^="#"]');
        if (!a) return;
        e.preventDefault();
        var destino = a.getAttribute('href').length > 1 && raiz.querySelector('#' + CSS.escape(decodeURIComponent(a.getAttribute('href').slice(1))));
        if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    d.fn(raiz, documentoDe(raiz, capa), intervaloDe(raiz), params, op, capa);
  }

  window.ORUMPantallas = { definir: definir, montar: montar, enlazar: enlazar };
})();
