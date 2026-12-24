// «Preguntar» en Financiero → Holded (24 dic 2026): María pregunta a Sergio por una
// factura o un cobro y él contesta en la misma pantalla. Tabla holded_preguntas
// (sql/holded_sencillo.sql); si aún no existe, la pantalla funciona sin preguntas.
const TIPOS = ['gasto', 'cobro', 'venta'];
const faltaTabla = e => !!e && (['42P01', 'PGRST205'].includes(e.code) || /holded_preguntas.*(does not exist|schema cache)/i.test(e.message || ''));

function crear({ supabase, enviarPush }) {
  const push = (usuarios, titulo, cuerpo) => Promise.resolve()
    .then(() => enviarPush && enviarPush(usuarios, { titulo, cuerpo, url: '/#/fin-holded' }))
    .catch(e => console.error('[Holded preguntas] aviso:', e.message));

  async function listar() {
    const { data, error } = await supabase.from('holded_preguntas').select('*').order('preguntado_en', { ascending: true });
    if (faltaTabla(error)) return { disponible: false, preguntas: [] };
    if (error) throw new Error(error.message);
    return { disponible: true, preguntas: data || [] };
  }
  async function preguntar({ tipo, clave, titulo, pregunta }, usuario) {
    const texto = String(pregunta || '').trim().slice(0, 1000);
    if (!TIPOS.includes(tipo) || !clave) throw new Error('Falta de qué es la pregunta');
    if (!texto) throw new Error('Escribe la pregunta');
    const { error } = await supabase.from('holded_preguntas').insert({
      tipo, clave: String(clave), titulo: String(titulo || '').slice(0, 200), pregunta: texto,
      preguntado_por: usuario.nombre || usuario.usuario, preguntado_usuario: usuario.usuario
    });
    if (faltaTabla(error)) throw new Error('Falta aplicar sql/holded_sencillo.sql en Supabase');
    if (error) throw new Error(error.message);
    push(['sergio'], `Pregunta de ${usuario.nombre || usuario.usuario}`, `${titulo || ''}: ${texto}`);
    return { ok: true };
  }
  async function responder(id, respuesta, usuario) {
    const texto = String(respuesta || '').trim().slice(0, 1000);
    if (usuario.rol !== 'Direccion') { const e = new Error('Solo Dirección puede responder'); e.status = 403; throw e; }
    if (!texto) throw new Error('Escribe la respuesta');
    const { data: p, error } = await supabase.from('holded_preguntas').select('*').eq('id', Number(id)).maybeSingle();
    if (error) throw new Error(error.message);
    if (!p) throw new Error('Esa pregunta ya no existe');
    const r = await supabase.from('holded_preguntas').update({ respuesta: texto, respondido_por: usuario.nombre || usuario.usuario, respondido_en: new Date().toISOString() }).eq('id', p.id);
    if (r.error) throw new Error(r.error.message);
    if (p.preguntado_usuario) push([p.preguntado_usuario], 'Respuesta de ' + (usuario.nombre || usuario.usuario), `${p.titulo || ''}: ${texto}`);
    return { ok: true };
  }
  return { listar, preguntar, responder };
}
module.exports = { crear };
