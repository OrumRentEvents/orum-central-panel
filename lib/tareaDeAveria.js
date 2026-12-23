// Toda incidencia de Mantenimiento crea sola su tarea (dic 2026, Sergio): para los
// tres responsables del almacén y para el equipo de Mantenimiento en general (la
// cuenta compartida de su tablet). Ellos la asignan a quien toque.
const ENCARGADOS = ['leo', 'jesus', 'rafa'];
const esEquipo = u => u.rol === 'Mantenimiento' && (!u.pin_hash || String(u.usuario).toLowerCase() === 'mantenimiento');

async function q(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}
async function destinatarios(supabase) {
  const users = (await q(supabase.from('usuarios').select('usuario,nombre,rol,activo,pin_hash')))
    .filter(u => String(u.usuario || '').trim() && u.activo !== false);
  return {
    encargados: users.filter(u => ENCARGADOS.includes(String(u.usuario).toLowerCase())).map(u => u.usuario),
    equipo: users.filter(esEquipo).map(u => u.usuario)
  };
}

async function crear(supabase, inc, u) {
  const d = await destinatarios(supabase);
  const responsables = [...new Set([...d.encargados, ...d.equipo, ...(inc.responsables || [])])];
  const nombre = u.nombre || u.usuario;
  const primera = String(inc.texto || '').split('\n')[0].trim();
  const [primeraCol] = await q(supabase.from('tareas').select('orden').eq('archivada', false).eq('estado', 'pendiente').order('orden', { ascending: true }).limit(1));
  const [t] = await q(supabase.from('tareas').insert({
    titulo: ('Incidencia #' + inc.id + ': ' + primera).slice(0, 200), descripcion: inc.texto,
    area: 'mantenimiento', areas: ['mantenimiento'], responsables, responsable: responsables[0] || null,
    prioridad: inc.prioridad === 'urgente' ? 'urgente' : 'media', estado: 'pendiente',
    orden: primeraCol ? Number(primeraCol.orden) - 1 : 1, incidencia_id: inc.id,
    creado_por: u.usuario, creado_por_nombre: nombre
  }).select());
  await q(supabase.from('tareas_seguimiento').insert({ tarea_id: t.id, tipo: 'creada', texto: 'Desde la incidencia #' + inc.id, usuario: u.usuario, nombre }));
  await q(supabase.from('incidencias_seguimiento').insert({ incidencia_id: inc.id, tipo: 'comentario', texto: '📋 Se ha creado la tarea sola en Tareas', usuario: u.usuario, nombre }));
  return t;
}

module.exports = { crear, destinatarios, esEquipo };
