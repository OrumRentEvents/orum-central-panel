// Archivos y facturas compartidos entre una incidencia y su tarea (14 dic 2026, Sergio:
// «que se suban a ambos sitios»). Una incidencia puede tener tareas enlazadas
// (tareas.incidencia_id). Lo que se sube o asocia en un lado se apunta también en el
// otro, sin copiar el archivo: las dos filas señalan el mismo objeto del bucket.
//   · Adjuntos: incidencias_adjuntos ↔ tareas_adjuntos (columna bucket; vacía = tareas-adjuntos).
//   · Fotos de la incidencia (bucket incidencias-fotos) → también como adjuntos de la tarea.
//   · Facturas de proveedor: incidencias_facturas ↔ tareas_facturas (suman como compras en la tarea).
// Quitar un adjunto o una factura en un lado lo quita en los dos.
const BUCKET_TAREAS = 'tareas-adjuntos';
const BUCKET_FOTOS = 'incidencias-fotos';

// Nombre limpio para la ruta del bucket (multer da el original en latin1)
function nombreArchivo(original) {
  const nombre = Buffer.from(original || 'archivo', 'latin1').toString('utf8').slice(0, 200);
  const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
  return { nombre, limpio };
}
const rutaNueva = (carpeta, limpio) => carpeta + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + limpio;

// Fila de adjunto para la otra tabla (sin id ni la clave del lado de origen)
const copiaAdjunto = a => ({ ruta: a.ruta, nombre: a.nombre, mime: a.mime || null, tamano: a.tamano || null, usuario: a.usuario, usuario_nombre: a.usuario_nombre || null });

function crear(supabase) {
  async function q(promesa) {
    const { data, error } = await promesa;
    if (error) throw error;
    return data;
  }
  const tareasDe = incidenciaId => q(supabase.from('tareas').select('id').eq('incidencia_id', incidenciaId).eq('archivada', false));
  const aviso = (que, e) => console.error('[Incidencia ↔ tarea] ' + que + ':', e.message);

  return {
    // Adjunto nuevo en la incidencia → también en sus tareas
    async adjuntoATareas(incidenciaId, fila, bucket) {
      try {
        const ts = await tareasDe(incidenciaId);
        if (ts.length) await q(supabase.from('tareas_adjuntos').insert(ts.map(t => ({ ...copiaAdjunto(fila), tarea_id: t.id, bucket: bucket && bucket !== BUCKET_TAREAS ? bucket : null }))));
      } catch (e) { aviso('adjunto a la tarea', e); }
    },
    // Adjunto nuevo en una tarea enlazada → también en la incidencia
    async adjuntoAIncidencia(tarea, fila) {
      if (!tarea.incidencia_id) return;
      try { await q(supabase.from('incidencias_adjuntos').insert({ ...copiaAdjunto(fila), incidencia_id: tarea.incidencia_id, bucket: BUCKET_TAREAS })); } catch (e) { aviso('adjunto a la incidencia', e); }
    },
    // Quitar un adjunto (de tareas-adjuntos) en los dos lados y su archivo
    async quitarAdjunto(ruta, bucket) {
      bucket = bucket || BUCKET_TAREAS;
      await q(supabase.from('incidencias_adjuntos').delete().eq('ruta', ruta).eq('bucket', bucket));
      if (bucket === BUCKET_TAREAS) await q(supabase.from('tareas_adjuntos').delete().eq('ruta', ruta).is('bucket', null));
      else await q(supabase.from('tareas_adjuntos').delete().eq('ruta', ruta).eq('bucket', bucket));
      await supabase.storage.from(bucket).remove([ruta]);
    },
    // Factura asociada en un lado → también en el otro (sin duplicar)
    async facturaATareas(incidenciaId, fileId, usuario) {
      try {
        const ts = await tareasDe(incidenciaId);
        if (ts.length) await q(supabase.from('tareas_facturas').upsert(ts.map(t => ({ tarea_id: t.id, file_id: fileId, usuario })), { onConflict: 'tarea_id,file_id', ignoreDuplicates: true }));
      } catch (e) { aviso('factura a la tarea', e); }
    },
    async facturaAIncidencia(tarea, fileId, usuario) {
      if (!tarea.incidencia_id) return;
      try { await q(supabase.from('incidencias_facturas').upsert({ incidencia_id: tarea.incidencia_id, file_id: fileId, usuario }, { onConflict: 'incidencia_id,file_id', ignoreDuplicates: true })); } catch (e) { aviso('factura a la incidencia', e); }
    },
    async quitarFactura(incidenciaId, fileId) {
      if (!incidenciaId) return;
      await q(supabase.from('incidencias_facturas').delete().eq('incidencia_id', incidenciaId).eq('file_id', fileId));
      const ts = await tareasDe(incidenciaId);
      if (ts.length) await q(supabase.from('tareas_facturas').delete().in('tarea_id', ts.map(t => t.id)).eq('file_id', fileId));
    },
    // Al crear la incidencia desde la tarea: le pasa lo que la tarea ya tenía
    async copiarAIncidencia(tareaId, incidenciaId) {
      try {
        const [adj, facts] = await Promise.all([
          q(supabase.from('tareas_adjuntos').select('*').eq('tarea_id', tareaId).order('id')),
          q(supabase.from('tareas_facturas').select('file_id,usuario').eq('tarea_id', tareaId))
        ]);
        if (adj.length) await q(supabase.from('incidencias_adjuntos').insert(adj.map(a => ({ ...copiaAdjunto(a), incidencia_id: incidenciaId, bucket: a.bucket || BUCKET_TAREAS }))));
        if (facts.length) await q(supabase.from('incidencias_facturas').upsert(facts.map(f => ({ incidencia_id: incidenciaId, file_id: f.file_id, usuario: f.usuario })), { onConflict: 'incidencia_id,file_id', ignoreDuplicates: true }));
      } catch (e) { aviso('copiar a la incidencia nueva', e); }
    },
    // Al crear la tarea desde la incidencia: le pasa lo que la incidencia ya tenía
    async copiarATarea(incidenciaId, tareaId) {
      try {
        const [adj, fotos, facts] = await Promise.all([
          q(supabase.from('incidencias_adjuntos').select('*').eq('incidencia_id', incidenciaId).order('id')),
          q(supabase.from('incidencias_fotos').select('id,ruta,usuario').eq('incidencia_id', incidenciaId).order('id')),
          q(supabase.from('incidencias_facturas').select('file_id,usuario').eq('incidencia_id', incidenciaId))
        ]);
        const filas = adj.map(a => ({ ...copiaAdjunto(a), tarea_id: tareaId, bucket: a.bucket && a.bucket !== BUCKET_TAREAS ? a.bucket : null }))
          .concat(fotos.map((f, n) => ({ tarea_id: tareaId, ruta: f.ruta, nombre: 'Foto ' + (n + 1) + ' de la incidencia.jpg', mime: 'image/jpeg', usuario: f.usuario, bucket: BUCKET_FOTOS })));
        if (filas.length) await q(supabase.from('tareas_adjuntos').insert(filas));
        if (facts.length) await q(supabase.from('tareas_facturas').upsert(facts.map(f => ({ tarea_id: tareaId, file_id: f.file_id, usuario: f.usuario })), { onConflict: 'tarea_id,file_id', ignoreDuplicates: true }));
      } catch (e) { aviso('copiar a la tarea nueva', e); }
    }
  };
}

module.exports = { crear, nombreArchivo, rutaNueva, copiaAdjunto, BUCKET_TAREAS, BUCKET_FOTOS };
