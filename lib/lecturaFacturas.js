// ================================================================
// LECTURA ÚNICA DE FACTURAS DE PROVEEDORES (5 oct 2026)
// ================================================================
// Cada PDF de proveedor se lee UNA vez con Claude y la lectura completa se
// guarda en Supabase (facturas_proveedores). De ahí salen:
//   - las filas de la Sheet FACTURAS_LOG (una por periodo, como antes),
//     ver sincronizarFacturasProveedoresInterno() en server.js;
//   - el volcado a Holded como compra en borrador (lib/holdedCompras.js).
// Solo se vuelve a leer si alguien pulsa "Releer".
// ================================================================

const Anthropic = require('@anthropic-ai/sdk');
const { supabase } = require('./supabaseSource');

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY de Railway
const MODELO = 'claude-opus-5-5';
const EMPRESA = 'Servicios y Alquiler para Eventos SL';

// Tipos de gasto de vehículo (19 nov 2026); mismo orden y nombres en el panel (public/proveedores.js)
const TIPOS_GASTO_VEHICULO = ['combustible', 'adblue', 'neumaticos', 'reparacion', 'revision', 'itv', 'seguro', 'lavado', 'peajes', 'renting', 'otro'];

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

function normalizarNif(nif) {
  let s = String(nif || '').toUpperCase().replace(/[\s.\-\/]/g, '');
  if (/^ES[0-9A-Z]{9}$/.test(s)) s = s.slice(2);
  return s;
}

const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['emisor_nombre', 'emisor_nif', 'numero', 'fecha', 'vencimiento', 'es_rectificativa', 'concepto', 'lineas_iva', 'periodos', 'retencion_porcentaje', 'retencion_importe', 'total', 'moneda', 'confianza', 'dudas', 'matricula', 'gasto_vehiculo', 'litros', 'emisor_web', 'leasing', 'albaranes'],
  properties: {
    emisor_nombre: { type: 'string', description: 'Razón social del proveedor que EMITE la factura' },
    emisor_nif: { type: 'string', description: 'NIF/CIF/VAT del emisor (no el del cliente)' },
    emisor_web: { type: 'string', description: 'Dominio web del EMISOR si aparece en la factura (web o email), sin https ni www, p. ej. euromaster.es; cadena vacía si no aparece. Nunca el de un cliente, banco o plataforma de pago' },
    numero: { type: 'string' },
    fecha: { type: 'string', description: 'Fecha de expedición, YYYY-MM-DD' },
    vencimiento: { type: 'string', description: 'Fecha de vencimiento YYYY-MM-DD, o cadena vacía si no aparece' },
    es_rectificativa: { type: 'boolean', description: 'true si es una factura rectificativa o abono a nuestro favor' },
    concepto: { type: 'string', description: 'Descripción muy breve de lo facturado (máx. 60 caracteres)' },
    lineas_iva: {
      type: 'array',
      description: 'Cuadro de impuestos: una entrada por tipo de IVA con base y cuota totales de ese tipo (las partes exentas o sin IVA con tipo 0)',
      items: {
        type: 'object', additionalProperties: false, required: ['tipo', 'base', 'cuota'],
        properties: { tipo: { type: 'number', description: 'Porcentaje de IVA: 21, 10, 4, 0…' }, base: { type: 'number' }, cuota: { type: 'number' } }
      }
    },
    periodos: {
      type: 'array',
      description: 'Si la factura cobra varios periodos o meses con su propia fecha (p. ej. una línea por mes), una entrada por periodo; si no, una sola entrada con la fecha y los importes de toda la factura',
      items: {
        type: 'object', additionalProperties: false, required: ['fecha', 'base', 'iva', 'total'],
        properties: { fecha: { type: 'string', description: 'YYYY-MM-DD' }, base: { type: 'number' }, iva: { type: 'number' }, total: { type: 'number', description: 'base + iva del periodo' } }
      }
    },
    retencion_porcentaje: { type: 'number', description: 'Porcentaje de retención de IRPF, 0 si no hay' },
    retencion_importe: { type: 'number', description: 'Importe retenido (positivo), 0 si no hay' },
    total: { type: 'number', description: 'Total a pagar de la factura' },
    moneda: { type: 'string', description: 'Código ISO, p. ej. EUR' },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'], description: 'Lo clara y legible que está la factura' },
    dudas: { type: 'string', description: 'Cualquier cosa ilegible o ambigua, o cadena vacía' },
    matricula: { type: 'string', description: 'Matrícula del vehículo al que se refiere la factura si aparece (taller, ITV, neumáticos, combustible…), sin espacios ni guiones; cadena vacía si no aparece' },
    // 19 nov 2026: tipo de gasto de vehículo y litros, para la ficha de cada vehículo (Vehículos → Gastos)
    gasto_vehiculo: { type: 'string', enum: TIPOS_GASTO_VEHICULO.concat(['']), description: 'Si es un gasto de vehículo: combustible (gasolina/gasóleo en gasolinera), adblue, neumaticos, reparacion (taller, piezas, averías), revision (mantenimiento periódico, aceite, filtros), itv, seguro, lavado, peajes (peajes y parking), renting (cuota de renting o alquiler del vehículo), otro. Cadena vacía si no es un gasto de vehículo' },
    litros: { type: 'number', description: 'Litros repostados si es combustible o AdBlue; 0 si no aparece o no aplica' },
    // 3 dic 2026: albaranes que agrupa la factura (para cruzarlos con los albaranes pendientes)
    albaranes: { type: 'array', items: { type: 'string' }, description: 'Números de albarán que la factura dice que incluye (p. ej. «Albarán 1234», «S/Alb. A-55»), tal como aparecen; lista vacía si no cita ninguno' },
    // 19 nov 2026: cuotas de leasing (arrendamiento financiero) repartidas en
    // amortización (524 por contrato), intereses y seguro (625 por contrato).
    leasing: {
      type: 'object', additionalProperties: false,
      required: ['es_leasing', 'contrato', 'bien', 'amortizacion', 'intereses', 'seguro', 'otros'],
      description: 'Solo si es la cuota de un LEASING / arrendamiento financiero (no un renting ni un alquiler): desglose del importe neto (sin IVA). Si no lo es: es_leasing false, textos vacíos e importes 0',
      properties: {
        es_leasing: { type: 'boolean' },
        contrato: { type: 'string', description: 'Número del contrato de leasing tal como aparece' },
        bien: { type: 'string', description: 'Qué se financia si aparece (p. ej. CAMION, MAQUINARIA, LAVADORA), en mayúsculas; vacío si no aparece' },
        amortizacion: { type: 'number', description: 'Amortización / recuperación del coste / capital de la cuota' },
        intereses: { type: 'number', description: 'Intereses de la cuota' },
        seguro: { type: 'number', description: 'Seguro incluido en la cuota, 0 si no hay' },
        otros: { type: 'number', description: 'Cualquier otro concepto de la base que no sea lo anterior (comisiones…), 0 si no hay' }
      }
    }
  }
};

// Al subir (28 dic 2026) no se dice si es factura o albarán: lo distingue la misma
// lectura, que además señala lo que no ve claro para que lo compruebe quien sube.
const ESQUEMA_REVISION = {
  ...ESQUEMA,
  required: ESQUEMA.required.concat(['tipo_documento', 'campos_dudosos']),
  properties: {
    ...ESQUEMA.properties,
    tipo_documento: { type: 'string', enum: ['factura', 'albaran'], description: '«albaran» si es un albarán o nota de entrega, aunque lleve precios; «factura» si es una factura, factura simplificada, ticket, recibo o abono' },
    campos_dudosos: { type: 'array', items: { type: 'string', enum: ['proveedor', 'numero', 'fecha', 'base', 'iva', 'total'] }, description: 'Datos que no se leen con claridad o pueden estar mal; lista vacía si todo está claro' }
  }
};

// NUEVO (6 oct 2026): algunos PDFs descargados de webs (p. ej. los recibos de
// COMUNIDAD PROPIETARIOS HIPERCORN) vienen envueltos en una cabecera MIME
// ("--uuid:… Content-Type: application/pdf …") antes de "%PDF-" y otra
// línea al final. Los visores lo toleran, la API de Claude no ("The PDF
// specified was not valid"). Se recorta al PDF real: de "%PDF-" al último "%%EOF".
function limpiarPdfBase64(base64) {
  const buf = Buffer.from(base64, 'base64');
  const ini = buf.indexOf('%PDF-');
  if (ini < 0) throw new Error('El archivo no es un PDF (puede ser una imagen o una web guardada con extensión .pdf): ábrelo y guárdalo de nuevo como PDF');
  const fin = buf.lastIndexOf('%%EOF');
  const corte = fin > ini ? fin + 5 : buf.length;
  // PDF normal (empieza por %PDF- y tras %%EOF solo hay saltos de línea): tal cual.
  if (ini === 0 && !/\S/.test(buf.subarray(corte).toString('latin1'))) return base64;
  return buf.subarray(ini, corte).toString('base64');
}

// Fotos (móvil o escáner) desde oct 2026, al subir facturas desde el panel.
const MIME_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];

async function leerConClaude(base64, proveedor, nombreArchivo, mime, revision = false) {
  if (MIME_IMAGEN.includes(mime)) return leerConClaudeLimpio(base64, proveedor, nombreArchivo, mime, MODELO, false, revision);
  base64 = limpiarPdfBase64(base64);
  try {
    return await leerConClaudeLimpio(base64, proveedor, nombreArchivo, 'application/pdf', MODELO, false, revision);
  } catch (e) {
    // PDF protegido con contraseña/cifrado: la API no lo acepta y aquí no se puede descifrar.
    if (/PDF specified was not valid/i.test(e.message) && Buffer.from(base64, 'base64').includes('/Encrypt')) {
      throw new Error('PDF protegido (cifrado): ábrelo, "Imprimir → Guardar como PDF" y sustituye el archivo en la carpeta del proveedor');
    }
    throw e;
  }
}

// modelo: el de siempre (MODELO, con fallbacks del servidor) u otro para pruebas
// (lib/pruebaModelo.js). conUso: devuelve también tokens y tiempo.
async function leerConClaudeLimpio(base64, proveedor, nombreArchivo, mime, modelo = MODELO, conUso = false, revision = false) {
  const adjunto = MIME_IMAGEN.includes(mime)
    ? { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } }
    : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  const deProveedor = proveedor ? `Carpeta del proveedor: "${proveedor}"` : 'Proveedor sin indicar (dedúcelo de la factura)';
  const t0 = Date.now();
  // Los fallbacks del servidor solo existen para Opus/Fable/Sonnet; Haiku va sin ellos.
  const extra = modelo === MODELO ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
  const response = await anthropic.beta.messages.create({
    model: modelo,
    max_tokens: 16000,
    ...extra,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: revision ? ESQUEMA_REVISION : ESQUEMA } },
    messages: [{ role: 'user', content: [
      adjunto,
      { type: 'text', text: `${revision ? 'Factura o albarán de compra recibido' : 'Factura de gasto recibida'} por ${EMPRESA} (somos el cliente: nuestro NIF y nombre NO son los del emisor). ${deProveedor}, archivo: ${nombreArchivo}.
Extrae los datos para contabilizarla. Importes siempre en positivo, también en un abono (márcalo con es_rectificativa).${revision ? ' Si es un albarán sin precios, deja lineas_iva y periodos vacíos y el total a 0.' : ''}` }
    ]}]
  });
  if (response.stop_reason === 'refusal') throw new Error('Claude no ha podido leer la factura (refusal)');
  const texto = (response.content || []).find(b => b.type === 'text');
  if (!texto) throw new Error('Respuesta de Claude sin texto');
  const ex = JSON.parse(texto.text);
  return conUso ? { ex, usage: response.usage, ms: Date.now() - t0, modelo: response.model } : ex;
}

// Solo para pruebas de modelo: lee sin guardar nada.
async function leerConModelo(base64, proveedor, nombreArchivo, mime, modelo) {
  if (!MIME_IMAGEN.includes(mime)) base64 = limpiarPdfBase64(base64);
  return leerConClaudeLimpio(base64, proveedor, nombreArchivo, MIME_IMAGEN.includes(mime) ? mime : 'application/pdf', modelo, true);
}

// Respuesta de la IA → columnas de facturas_proveedores
function camposLectura(ex) {
  return {
    emisor_nombre: ex.emisor_nombre, nif: normalizarNif(ex.emisor_nif), numero: ex.numero,
    emisor_web: String(ex.emisor_web || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/\s]/)[0] || null,
    fecha: ex.fecha || null, vencimiento: ex.vencimiento || null, es_rectificativa: !!ex.es_rectificativa,
    concepto: ex.concepto, gasto_vehiculo: TIPOS_GASTO_VEHICULO.includes(ex.gasto_vehiculo) ? ex.gasto_vehiculo : null,
    litros: Number(ex.litros) > 0 ? r2(ex.litros) : null, lineas_iva: ex.lineas_iva || [], periodos: ex.periodos || [],
    retencion_porcentaje: r2(ex.retencion_porcentaje), retencion_importe: r2(ex.retencion_importe),
    total: r2(ex.total), moneda: (ex.moneda || 'EUR').toUpperCase(), confianza: ex.confianza, dudas: ex.dudas || null,
    leasing: ex.leasing && ex.leasing.es_leasing ? {
      contrato: String(ex.leasing.contrato || '').trim(), bien: String(ex.leasing.bien || '').trim().toUpperCase(),
      amortizacion: r2(ex.leasing.amortizacion), intereses: r2(ex.leasing.intereses), seguro: r2(ex.leasing.seguro), otros: r2(ex.leasing.otros)
    } : null,
    albaranes: (ex.albaranes || []).map(a => String(a).trim()).filter(Boolean).slice(0, 200),
    modelo: MODELO, leido_en: new Date().toISOString()
  };
}
const limpiarMatricula = m => String(m || '').toUpperCase().replace(/[\s-]+/g, '');

// Lee sin guardar nada, para revisarlo antes (lib/revisarDocumento.js)
async function leerParaRevisar({ base64, mime, nombreArchivo }) {
  const ex = await leerConClaude(base64, '', nombreArchivo, mime, true);
  const lectura = camposLectura(ex), matricula = limpiarMatricula(ex.matricula);
  if (ex.tipo_documento === 'albaran') Object.assign(lectura, { base: r2(lectura.lineas_iva.reduce((s, l) => s + Number(l.base || 0), 0)), matricula });
  return { tipo: ex.tipo_documento === 'albaran' ? 'albaran' : 'factura', lectura, dudosos: ex.campos_dudosos || [], matricula };
}

// Lee el PDF y guarda la lectura. Devuelve la fila guardada.
async function leerYGuardar({ fileId, proveedor, nombreArchivo, base64, mime }) {
  const ex = await leerConClaude(base64, proveedor, nombreArchivo, mime || 'application/pdf');
  const fila = { file_id: String(fileId), proveedor, nombre_archivo: nombreArchivo, ...camposLectura(ex) };
  const { error } = await supabase.from('facturas_proveedores').upsert(fila);
  if (error) throw new Error('Guardando la lectura en Supabase: ' + error.message);
  // La matrícula leída no se guarda en la lectura: solo sirve para proponerla al
  // subir la factura (26 oct 2026); la que vale es la de las líneas.
  return { ...fila, matricula_leida: limpiarMatricula(ex.matricula) };
}

// ── Albaranes (3 dic 2026) ──
// Un albarán no se contabiliza: solo se guarda para cruzarlo con la factura
// de fin de mes (ver lib/albaranes.js). Lectura propia, más corta.
const ESQUEMA_ALBARAN = {
  type: 'object', additionalProperties: false,
  required: ['es_factura', 'emisor_nombre', 'emisor_nif', 'numero', 'fecha', 'concepto', 'base', 'total', 'matricula', 'confianza', 'dudas'],
  properties: {
    es_factura: { type: 'boolean', description: 'true si el documento es en realidad una FACTURA (no un albarán / nota de entrega)' },
    emisor_nombre: { type: 'string', description: 'Razón social del proveedor que emite el albarán' },
    emisor_nif: { type: 'string', description: 'NIF/CIF del emisor (no el del cliente); vacío si no aparece' },
    numero: { type: 'string', description: 'Número del albarán' },
    fecha: { type: 'string', description: 'Fecha del albarán, YYYY-MM-DD' },
    concepto: { type: 'string', description: 'Qué se entrega, muy breve (máx. 60 caracteres)' },
    base: { type: 'number', description: 'Importe sin IVA si aparece; 0 si el albarán no lleva precios' },
    total: { type: 'number', description: 'Importe total con IVA si aparece; si solo hay importe sin IVA, ese mismo; 0 si no lleva precios' },
    matricula: { type: 'string', description: 'Matrícula del vehículo si aparece, sin espacios ni guiones; vacío si no' },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
    dudas: { type: 'string', description: 'Algo ilegible o ambiguo, o cadena vacía' }
  }
};
async function leerAlbaran({ base64, proveedor, nombreArchivo, mime }) {
  mime = mime || 'application/pdf';
  const esImagen = MIME_IMAGEN.includes(mime);
  if (!esImagen) base64 = limpiarPdfBase64(base64);
  const adjunto = esImagen
    ? { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } }
    : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  const response = await anthropic.beta.messages.create({
    model: MODELO, max_tokens: 8000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: ESQUEMA_ALBARAN } },
    messages: [{ role: 'user', content: [adjunto, { type: 'text', text: `Albarán de entrega recibido por ${EMPRESA} (somos el cliente: nuestro NIF y nombre NO son los del emisor). ${proveedor ? 'Proveedor: "' + proveedor + '"' : 'Proveedor sin indicar'}, archivo: ${nombreArchivo}.
Extrae sus datos. Importes en positivo.` }] }]
  });
  if (response.stop_reason === 'refusal') throw new Error('Claude no ha podido leer el albarán');
  const texto = (response.content || []).find(b => b.type === 'text');
  if (!texto) throw new Error('Respuesta de Claude sin texto');
  const ex = JSON.parse(texto.text);
  return {
    es_factura: !!ex.es_factura, emisor_nombre: ex.emisor_nombre || '', nif: normalizarNif(ex.emisor_nif), numero: String(ex.numero || '').trim(),
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(ex.fecha || '') ? ex.fecha : null, concepto: ex.concepto || '', base: r2(ex.base), total: r2(ex.total || ex.base),
    matricula: String(ex.matricula || '').toUpperCase().replace(/[\s-]+/g, ''), confianza: ex.confianza || 'media', dudas: ex.dudas || ''
  };
}

// Líneas de producto de un albarán, para meterlas en el inventario
const ESQUEMA_LINEAS = {
  type: 'object', additionalProperties: false, required: ['lineas'],
  properties: { lineas: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['descripcion', 'cantidad', 'unidad', 'precio', 'envase_dudoso'],
    properties: {
      descripcion: { type: 'string', description: 'Artículo tal como lo escribe el proveedor, sin el código' },
      cantidad: { type: 'number', description: 'Cuánto se ha entregado, contado en «unidad»: 500 tornillos en cajas de 100 son 5. Lo SERVIDO, nunca lo pedido ni lo pendiente. «U/E» o «UE» es la unidad de embalaje (las piezas que trae cada caja): «100 · 1×U/E 100» es 1 «Caja de 100»' },
      unidad: { type: 'string', description: 'En qué se cuenta. Piezas pequeñas que vienen muchas juntas (tornillos, tuercas, arandelas, bridas, tacos, remaches, grapas, terminales…): por caja, paquete o bolsa, con las piezas que trae si se sabe («Caja de 100», «Paquete de 50», «Caja»). Lo demás: «Unidad», o el envase en que se vende («Garrafa», «Rollo»)' },
      envase_dudoso: { type: 'boolean', description: 'true si son piezas pequeñas que deberían contarse por cajas o paquetes pero el documento no deja saber cuántas trae cada uno: entonces cantidad en piezas y unidad «Unidad»' },
      precio: { type: 'number', description: 'Precio sin IVA, ya con descuento, de UNA «unidad» (de la caja si se cuenta por cajas; ojo si el documento lo da por pieza o por cada 100): cantidad × precio = importe de la línea, así que si hay columna de importe es importe ÷ cantidad (100 piezas en una caja con importe 3,32: precio 3.32); 0 si no aparece' }
    }
  } } }
};
async function leerLineasAlbaran({ base64, nombreArchivo, mime }) {
  const esImagen = MIME_IMAGEN.includes(mime);
  if (!esImagen) base64 = limpiarPdfBase64(base64);
  const adjunto = { type: esImagen ? 'image' : 'document', source: { type: 'base64', media_type: esImagen ? mime : 'application/pdf', data: base64 } };
  const response = await anthropic.beta.messages.create({
    model: MODELO, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: ESQUEMA_LINEAS } },
    messages: [{ role: 'user', content: [adjunto, { type: 'text', text: `Albarán o factura de compra recibido por ${EMPRESA}, archivo: ${nombreArchivo}. Extrae cada línea de producto. No incluyas portes, impuestos ni totales.` }] }]
  });
  if (response.stop_reason !== 'end_turn') throw new Error('Claude no ha podido leer el albarán');
  const texto = (response.content || []).find(b => b.type === 'text');
  if (!texto) throw new Error('Respuesta de Claude sin texto');
  return JSON.parse(texto.text).lineas;
}

async function lecturaGuardada(fileId) {
  const { data } = await supabase.from('facturas_proveedores').select('*').eq('file_id', String(fileId)).maybeSingle();
  return data || null;
}

// Filas para la Sheet FACTURAS_LOG (mismo formato que antes: una por periodo).
function lineasSheet(lectura) {
  const ddmm = iso => iso ? iso.split('-').reverse().join('/') : '';
  const periodos = (lectura.periodos && lectura.periodos.length) ? lectura.periodos
    : [{ fecha: lectura.fecha, base: (lectura.lineas_iva || []).reduce((s, l) => s + Number(l.base || 0), 0), iva: (lectura.lineas_iva || []).reduce((s, l) => s + Number(l.cuota || 0), 0) }];
  // Abono / devolución (9 dic 2026): en el listado va en NEGATIVO para que reste
  // en los totales (la lectura y Holded siguen en positivo: allí es devolución de compra).
  const signo = lectura.es_rectificativa ? -1 : 1;
  const imp = n => r2(signo * Math.abs(Number(n || 0)));
  return periodos.map(p => ({
    numeroFactura: lectura.numero || '',
    fecha: ddmm(p.fecha || lectura.fecha),
    importeBase: imp(p.base),
    iva: imp(p.iva),
    importeTotal: imp(Math.abs(Number(p.base || 0)) + Math.abs(Number(p.iva || 0))),
    confianza: lectura.confianza || '',
    gastoVehiculo: lectura.gasto_vehiculo || '',
    litros: periodos.length === 1 ? (lectura.litros || null) : null
  }));
}

module.exports = { leerLineasAlbaran, leerAlbaran, MODELO, TIPOS_GASTO_VEHICULO, leerYGuardar, leerParaRevisar, leerConModelo, lecturaGuardada, lineasSheet, normalizarNif, limpiarPdfBase64 };
