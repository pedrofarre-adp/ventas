// Pantalla "Actividad" (solo admin, plan 012): todo lo que hizo el equipo en un rango de fechas. Solo lectura.
import { sb, datos } from '../api.js';
import { $, errorVisible, opciones } from '../ui.js';
import { esc, hoyAR, sumarDias } from '../util.js';
import { textoMovimiento, fechaHoraAR } from '../historial.js';

const TIPOS = [['', 'Todo'], ['cambios', 'Cambios y borrados'], ['cobros', 'Cobros'], ['novedades', 'Novedades'],
  ['correcciones', 'Correcciones'], ['notas', 'Notas'], ['ventas', 'Ventas y reembolsos']];
const LIMITE = 1000;

export async function actividad(raiz) {
  const hoy = hoyAR();
  raiz.innerHTML = `<h1>Actividad</h1>
    <section class="tarjeta"><form id="form-actividad" class="grilla">
      <label>Desde <input type="date" id="act-desde" value="${sumarDias(hoy, -6)}" required></label>
      <label>Hasta <input type="date" id="act-hasta" value="${hoy}" required></label>
      <label>Persona <select id="act-persona"><option value="">Todos</option></select></label>
      <label>Tipo <select id="act-tipo">${opciones(TIPOS)}</select></label>
      <div><button type="submit" class="principal" id="act-ver">Ver</button></div></form></section>
    <div id="act-resultado"></div>`;
  const form = $('#form-actividad', raiz);
  const caja = $('#act-resultado', raiz);
  const vivo = () => raiz.contains(caja);

  datos(sb.from('personas_equipo').select('mail, nombre').order('nombre')).then((ps) => {
    if (vivo()) $('#act-persona', raiz).insertAdjacentHTML('beforeend', opciones(ps.map((p) => [p.mail, p.nombre || p.mail])));
  }).catch(() => {});

  async function ver() {
    caja.innerHTML = '<p>Cargando…</p>';
    try {
      const filas = await datos(sb.rpc('actividad', {
        p_desde: $('#act-desde', raiz).value, p_hasta: $('#act-hasta', raiz).value,
        p_persona: $('#act-persona', raiz).value || null, p_tipo: $('#act-tipo', raiz).value || null, p_limite: LIMITE,
      }));
      if (!vivo()) return;
      const hayMas = filas.length > LIMITE;
      const lista = filas.slice(0, LIMITE);
      caja.innerHTML = `<p id="act-total"><b>${lista.length}</b> ${lista.length === 1 ? 'movimiento' : 'movimientos'}</p>
        ${hayMas ? '<p class="aviso-inline">Hay más movimientos de los que se muestran: acortá el rango de fechas.</p>' : ''}
        ${lista.length ? `<table class="tabla" id="act-tabla"><thead><tr><th>Cuándo</th><th>Quién</th><th>Venta</th><th>Qué pasó</th><th>Motivo</th></tr></thead><tbody>
        ${lista.map((e) => {
          const t = textoMovimiento(e);
          const venta = e.venta_id ? `<a href="#/venta?id=${e.venta_id}">${esc(e.codigo || '')}</a>` : e.codigo ? esc(e.codigo) : '—';
          return `<tr data-quien="${esc(e.quien || '')}"><td>${esc(fechaHoraAR(e.cuando))}</td><td>${esc(e.quien_nombre || e.quien || '—')}</td><td>${venta}${e.cliente ? ` <small>${esc(e.cliente)}</small>` : ''}</td>
            <td>${esc(t.titulo)}${t.lineas.filter(Boolean).map((l) => `<br><small>${esc(l)}</small>`).join('')}</td><td>${esc(t.motivo || '')}</td></tr>`;
        }).join('')}</tbody></table>` : '<p class="ayuda">No hay movimientos con esos filtros.</p>'}`;
    } catch (e) {
      if (vivo()) caja.innerHTML = '';
      errorVisible(e);
    }
  }
  form.addEventListener('submit', (ev) => { ev.preventDefault(); ver(); });
  await ver();
}
