// Horarios rotativos (16 dic 2026, Sergio: «a partir de marzo, que sea fácil»).
// Una rotación es un ciclo de semanas (Semana 1, Semana 2…) con el horario de cada día.
// Se asigna a una persona desde un lunes, empezando por una de sus semanas, y el
// cuadrante propone el turno que le toca cada fecha. Lógica pura: test/rotaciones.test.js.
const horaValida = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));

function lunesDe(fecha) {
  const d = new Date(fecha + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const diaSemana = fecha => ((new Date(fecha + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo
const diasEntre = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);

// Un día de una semana de la rotación, limpio: { libre } o { entrada, salida[, entrada2, salida2] } o null (sin horario)
function diaLimpio(x) {
  if (!x) return null;
  if (x.libre) return { libre: true, entrada: null, salida: null, entrada2: null, salida2: null };
  if (!horaValida(x.entrada) || !horaValida(x.salida)) return null;
  const dos = horaValida(x.entrada2) && horaValida(x.salida2);
  return { libre: false, entrada: x.entrada, salida: x.salida, entrada2: dos ? x.entrada2 : null, salida2: dos ? x.salida2 : null };
}
// Semanas guardables: de 1 a 12, cada una con 7 días (lunes a domingo). Lanza un Error con el motivo.
function validarSemanas(semanas) {
  if (!Array.isArray(semanas) || !semanas.length) throw new Error('Pon al menos una semana');
  if (semanas.length > 12) throw new Error('Como mucho 12 semanas');
  return semanas.map((s, i) => {
    if (!Array.isArray(s) || s.length !== 7) throw new Error('La semana ' + (i + 1) + ' tiene que tener los 7 días');
    return s.map((d, j) => {
      if (d && !d.libre && (d.entrada || d.salida) && !diaLimpio(d)) throw new Error('Revisa las horas de la semana ' + (i + 1) + ', ' + ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][j]);
      return diaLimpio(d);
    });
  });
}
// Turno que propone la rotación para una fecha, o null. asignacion: { desde, semana_inicio }; rotacion: { semanas }
function turnoDeRotacion(asignacion, rotacion, fecha) {
  if (!asignacion || !rotacion || !Array.isArray(rotacion.semanas) || !rotacion.semanas.length) return null;
  const inicio = lunesDe(asignacion.desde);
  if (fecha < asignacion.desde) return null;
  const n = rotacion.semanas.length;
  const semana = ((Math.floor(diasEntre(inicio, fecha) / 7) + (Number(asignacion.semana_inicio) || 0)) % n + n) % n;
  const d = diaLimpio((rotacion.semanas[semana] || [])[diaSemana(fecha) - 1]);
  return d ? { ...d, semana: semana + 1 } : null;
}
// De varias asignaciones de una persona, la que vale en una fecha (la que empezó más tarde sin pasarse)
function asignacionEn(asignaciones, fecha) {
  return (asignaciones || []).filter(a => !a.anulado_en && a.desde <= fecha).sort((a, b) => (a.desde < b.desde ? 1 : a.desde > b.desde ? -1 : (b.id || 0) - (a.id || 0)))[0] || null;
}
module.exports = { turnoDeRotacion, asignacionEn, validarSemanas, lunesDe, diaSemana };
