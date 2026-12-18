// Vehículos → No disponibles (dic 2026): marcar un vehículo como no disponible
// (taller, avería, ITV, roto…) durante unos días o hasta nuevo aviso, igual que
// las vacaciones de un trabajador. Mientras dure, en Rutas sale tachado y no se
// le puede asignar ninguna parada (el servidor también lo impide).
// Usa las utilidades de vehiculos.js (vehApi, vehEsc, vehFecha, vehNombre, VEH_NO_DISP).
// API en lib/vehiculosRutas.js (/api/vehiculos/no-disponible).
let ndDatos = null, ndEditando = null, ndVerPasados = false;
const ND_ESTADO = { actual: ['Ahora no disponible', 'var(--red)'], proximo: ['Programado', 'var(--orange)'], pasado: ['Terminado', 'var(--text-muted)'] };

async function cargarNoDisponiblesVehiculos() {
  document.getElementById('content-title').textContent = 'Vehículos · No disponibles';
  marcarMenuActivo('menu-item-veh-no-disponibles');
  const body = document.getElementById('content-body');
  if (!document.getElementById('nd-lista')) body.innerHTML = '<p class="loading-text">Cargando...</p>';
  try {
    ndDatos = await vehApi('/api/vehiculos/no-disponible');
    pintarNoDisponibles();
  } catch (err) {
    body.innerHTML = '<p class="loading-text">Error: ' + vehEsc(err.message) + '</p>';
  }
}

const ndVeh = id => (ndDatos.vehiculos || []).find(v => v.id === id);
const ndVehTxt = id => { const v = ndVeh(id); return v ? [v.matricula, v.nombre_rutas || vehNombre(v)].filter(Boolean).join(' · ') : 'Vehículo ' + id; };

function ndFormHtml(p) {
  p = p || {};
  const activos = (ndDatos.vehiculos || []).filter(v => v.activo !== false || v.id === p.vehiculo_id);
  const motivos = ndDatos.motivos || VEH_NO_DISP;
  return `<div class="veh-form">
      <div><label>Vehículo</label><select id="nd-veh"><option value="">Elige…</option>${activos.map(v => `<option value="${v.id}" ${v.id === p.vehiculo_id ? 'selected' : ''}>${vehEsc(v.matricula || '')} · ${vehEsc(v.nombre_rutas || vehNombre(v))}${v.nombre_rutas ? '' : ' (sin nombre en Rutas)'}</option>`).join('')}</select></div>
      <div><label>Motivo</label><select id="nd-motivo">${Object.entries(motivos).map(([k, t]) => `<option value="${k}" ${k === (p.motivo || 'taller') ? 'selected' : ''}>${vehEsc(t)}</option>`).join('')}</select></div>
      <div><label>Desde</label><input type="date" id="nd-desde" value="${vehEsc(p.desde || ndDatos.hoy)}"></div>
      <div><label>Hasta (incluido)</label><input type="date" id="nd-hasta" value="${vehEsc(p.hasta || '')}" ${p.id && !p.hasta ? 'disabled' : ''}>
        <label style="display:flex; gap:5px; align-items:center; margin-top:4px; font-size:11.5px;"><input type="checkbox" id="nd-sin-fin" style="width:auto;" ${p.id && !p.hasta ? 'checked' : ''} onchange="document.getElementById('nd-hasta').disabled=this.checked"> Hasta nuevo aviso</label></div>
      <div style="grid-column:1/-1;"><label>Nota (taller, qué le pasa…)</label><input type="text" id="nd-nota" maxlength="300" value="${vehEsc(p.nota || '')}" placeholder="Opcional"></div>
    </div>
    <div class="veh-error" id="nd-error"></div>
    <div style="display:flex; gap:8px; margin-top:10px;">
      <button class="veh-btn prim" onclick="guardarNoDisponible(${p.id || 'null'})">${p.id ? 'Guardar cambios' : 'Marcar como no disponible'}</button>
      ${p.id ? '<button class="veh-btn" onclick="ndEditando=null; pintarNoDisponibles()">Cancelar</button>' : ''}
    </div>`;
}

function pintarNoDisponibles() {
  const todos = ndDatos.periodos || [];
  const ahora = todos.filter(p => p.estado === 'actual'), prox = todos.filter(p => p.estado === 'proximo');
  const lista = todos.filter(p => ndVerPasados || p.estado !== 'pasado');
  const editando = ndEditando ? todos.find(p => p.id === ndEditando) : null;
  const fila = p => {
    const [txt, color] = ND_ESTADO[p.estado];
    return `<tr class="veh-filtrable" data-filtro="${vehEsc(ndVehTxt(p.vehiculo_id) + ' ' + (p.nota || ''))}">
      <td><b>${vehEsc(ndVehTxt(p.vehiculo_id))}</b></td>
      <td>${vehEsc((ndDatos.motivos || VEH_NO_DISP)[p.motivo] || p.motivo)}</td>
      <td>${vehFecha(p.desde)}</td>
      <td>${p.hasta ? vehFecha(p.hasta) : '<i>Hasta nuevo aviso</i>'}</td>
      <td><span class="veh-dot" style="background:${color}"></span>${txt}</td>
      <td style="max-width:260px;">${vehEsc(p.nota || '')}<div style="font-size:11px; color:var(--text-muted);">${vehEsc(p.creado_por || '')}</div></td>
      <td style="white-space:nowrap; text-align:right;">
        ${p.estado === 'actual' ? `<button class="veh-btn mini prim" onclick="noDisponibleYaDisponible(${p.id})" title="Termina hoy: desde hoy se puede volver a asignar en Rutas">✓ Ya está disponible</button>` : ''}
        ${p.estado !== 'pasado' ? `<button class="veh-btn mini" onclick="ndEditando=${p.id}; pintarNoDisponibles()">Editar</button>` : ''}
        <button class="veh-btn mini peligro" onclick="borrarNoDisponible(${p.id})">Borrar</button>
      </td>
    </tr>`;
  };
  document.getElementById('content-body').innerHTML = `
    <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:1rem;">
      ${kpiCard('No disponibles hoy', `<span style="color:${ahora.length ? 'var(--red)' : 'inherit'}">${ahora.length}</span>`)}
      ${kpiCard('Programados', prox.length)}
    </div>
    <div class="veh-aviso-rutas" style="background:#f3f6fb; border-color:#d5def0; color:#33415c;">Mientras un vehículo está aquí como no disponible, en <b>Rutas</b> sale marcado en rojo y <b>no se le puede asignar ninguna parada</b> esos días. Las que ya tuviera se pueden pasar a otro vehículo.</div>
    <div class="veh-seccion"><h3><span>${editando ? 'Editar periodo' : 'Marcar un vehículo como no disponible'}</span></h3>${ndFormHtml(editando)}</div>
    <div class="veh-seccion" id="nd-lista">
      <h3><span>Periodos</span>
        <span style="display:flex; gap:8px; align-items:center;">${vehBuscadorHtml('Buscar vehículo o nota...')}
          <label style="font-size:12.5px; font-weight:500; display:flex; gap:5px; align-items:center;"><input type="checkbox" ${ndVerPasados ? 'checked' : ''} onchange="ndVerPasados=this.checked; pintarNoDisponibles()"> Ver terminados</label></span></h3>
      ${lista.length ? `<div class="veh-tabla-wrap"><table><thead><tr><th>Vehículo</th><th>Motivo</th><th>Desde</th><th>Hasta</th><th>Estado</th><th>Nota</th><th></th></tr></thead><tbody>${lista.map(fila).join('')}</tbody></table></div>`
        : '<p style="font-size:12.5px; color:var(--text-muted); margin:0;">Todos los vehículos están disponibles.</p>'}
    </div>`;
  vehFiltrar();
}

async function guardarNoDisponible(id) {
  const sinFin = document.getElementById('nd-sin-fin').checked;
  const cuerpo = {
    vehiculo_id: Number(document.getElementById('nd-veh').value) || null,
    motivo: document.getElementById('nd-motivo').value,
    desde: document.getElementById('nd-desde').value,
    hasta: sinFin ? null : (document.getElementById('nd-hasta').value || null),
    nota: document.getElementById('nd-nota').value
  };
  if (!sinFin && !cuerpo.hasta) { vehError('nd-error', 'Pon la fecha final o marca «Hasta nuevo aviso»'); return; }
  const v = cuerpo.vehiculo_id && ndVeh(cuerpo.vehiculo_id);
  if (v && !v.nombre_rutas && !confirm('Este vehículo no tiene «Nombre en Rutas» en su ficha, así que en Rutas no se podrá bloquear. ¿Guardarlo igualmente?')) return;
  try {
    await vehApi('/api/vehiculos/no-disponible' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: cuerpo });
    ndEditando = null;
    await cargarNoDisponiblesVehiculos();
  } catch (err) { vehError('nd-error', err.message); }
}

async function noDisponibleYaDisponible(id) {
  if (!confirm('¿El vehículo vuelve a estar disponible desde hoy?')) return;
  try {
    await vehApi('/api/vehiculos/no-disponible/' + id, { method: 'PUT', body: { disponible_ya: true } });
    await cargarNoDisponiblesVehiculos();
  } catch (err) { alert(err.message); }
}

async function borrarNoDisponible(id) {
  if (!confirm('¿Borrar este periodo? (si solo ha vuelto del taller, mejor «Ya está disponible», así queda el historial)')) return;
  try {
    await vehApi('/api/vehiculos/no-disponible/' + id, { method: 'DELETE' });
    if (ndEditando === id) ndEditando = null;
    await cargarNoDisponiblesVehiculos();
  } catch (err) { alert(err.message); }
}
