// Formas de pago de las facturas de proveedores (24 dic 2026: dos tarjetas de
// empresa, la de Sergio y la de Alberto). Solo Dirección y Contabilidad pueden
// elegir la de Alberto; el resto del equipo (Logística, tablets…) usa la de Sergio.
const FORMAS_PAGO = ['Transferencia', 'Tarjeta Sergio', 'Tarjeta Alberto', 'Domiciliación', 'Efectivo', 'PayPal', 'Otro'];
const SOLO_ADMINISTRACION = ['Tarjeta Alberto'];
const ROLES_ADMINISTRACION = ['Direccion', 'Contabilidad'];
// Las facturas antiguas llevan «Tarjeta» a secas: se conserva, pero ya no se elige.
const TARJETA_ANTIGUA = 'Tarjeta';

const formasPagoDe = rol => FORMAS_PAGO.filter(f => ROLES_ADMINISTRACION.includes(rol) || !SOLO_ADMINISTRACION.includes(f));

// null si vale; si no, el motivo.
function errorFormaPago(forma, rol) {
  if (!forma) return null; // vacía = pendiente de pago
  if (forma === TARJETA_ANTIGUA) return 'Indica con qué tarjeta se pagó: Tarjeta Sergio o Tarjeta Alberto';
  if (!FORMAS_PAGO.includes(forma)) return 'Forma de pago no válida';
  if (!formasPagoDe(rol).includes(forma)) return `Solo administración puede usar «${forma}»`;
  return null;
}

module.exports = { FORMAS_PAGO, TARJETA_ANTIGUA, formasPagoDe, errorFormaPago };
