// Inventario → «Cargar albarán o factura»: mete en el stock los artículos de un
// documento subido en Proveedores. La IA lee las líneas; una persona las comprueba
// antes de sumar. En la nota de cada entrada queda «Albarán #id · texto del
// proveedor»: evita cargarlo dos veces y recuerda a qué artículo corresponde.
const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const { mismoNumero } = require('./albaranes');
const prefijo = (tipo, id) => (tipo === 'factura' ? 'Factura #' : 'Albarán #') + id + ' · ';
const MARCA = /^(Albarán|Factura) #[^·]+ · /;
const mismoProveedor = (a, b) => normal(a) === normal(b);

// ¿Esta factura incluye este albarán? Por el cruce de Proveedores o porque lo
// cita; si la factura no cita ninguno, los pendientes del proveedor hasta su fecha.
function cubre(factura, alb) {
  if (alb.factura_file_id) return String(alb.factura_file_id) === String(factura.file_id);
  if (!mismoProveedor(factura.proveedor, alb.proveedor)) return false;
  const citados = (factura.albaranes || []).filter(Boolean);
  if (citados.length) return citados.some(c => mismoNumero(c, alb.numero));
  return !alb.fecha || !factura.fecha || String(alb.fecha) <= String(factura.fecha);
}

// Artículo del inventario que corresponde a una línea, o null
function emparejar(descripcion, articulos, apuntes) {
  const d = normal(descripcion);
  if (!d) return null;
  const antes = apuntes.find(m => MARCA.test(m.nota || '') && normal(m.nota.replace(MARCA, '')) === d && articulos.some(a => a.id === m.articulo_id));
  if (antes) return antes.articulo_id;
  const palabras = new Set(d.split(' ').filter(p => p.length > 1));
  let mejor = null, nota = 0;
  articulos.forEach(a => {
    const suyas = normal(a.articulo).split(' ').filter(p => p.length > 1);
    const comunes = suyas.filter(p => palabras.has(p)).length;
    const n = comunes >= 2 || (comunes === 1 && suyas.length === 1) ? comunes / suyas.length : 0;
    if (n > nota) { nota = n; mejor = a.id; }
  });
  return nota >= 0.6 ? mejor : null;
}

module.exports = { emparejar, prefijo, cubre, MARCA };
