// Pantalla "Cobranza": cuotas vencidas y de los próximos 7 días, con botones de novedad.
// El closer ve las suyas; el admin ve todas y aprueba o rechaza los cambios de fecha (en "Verificar").
import { sb, datos, miMail } from '../api.js';
import { $, $$, aviso, conBoton, errorVisible, insignia } from '../ui.js';
import { esc, usd, fechaCorta, hoyAR, mesesDeCuotas, nombreMes, filtrarProximas, totalPendiente, totalesPorMes } from '../util.js';

const NOVEDADES = {
  cambio_fecha: 'Cambia la fecha',
  sin_contacto: 'No lo puedo contactar',
  no_sigue: 'No quiere seguir pagando',
  pago: 'Pagó',
};

export async function cobranza(raiz) {
  raiz.innerHTML = `<h1>Cobranza</h1>
    <div class="pestanas"><button type="button" class="secundario" id="tab-hoy" aria-pressed="true">Vencidas y de la semana</button>
    <button type="button" class="secundario" id="tab-prox" aria-pressed="false">Próximas</button></div>
    <div id="contenido">Cargando…</div>`;
  $('#tab-prox').addEventListener('click', () => { $('#tab-hoy').setAttribute('aria-pressed', 'false'); $('#tab-prox').setAttribute('aria-pressed', 'true'); proximasCuotas(raiz); });
  $('#tab-hoy').addEventListener('click', () => cobranza(raiz));
  const filas = await datos(sb.from('cobranza').select('*').order('vencimiento'));
  const vencidas = filas.filter((f) => f.situacion === 'vencida');
  const proximas = filas.filter((f) => f.situacion !== 'vencida');
  const tabla = (lista) => lista.length ? `<table class="tabla"><thead><tr><th>Venta</th><th>Cliente</th><th>Closer</th><th>Cuota</th><th>Falta</th><th>Vence</th><th>Última novedad</th><th>Novedad</th></tr></thead><tbody>
    ${lista.map((f) => `<tr data-cuota="${f.cuota_id}" data-venta="${f.venta_id}" data-codigo="${esc(f.codigo)}">
      <td><a href="#/venta?id=${f.venta_id}"><b>${esc(f.codigo)}</b></a></td><td>${esc(f.cliente)}<br><small>${esc(f.cliente_mail || '')}</small></td><td>${esc(f.closer || f.closer_mail)}</td>
      <td>${f.cuota_numero}/${f.total_cuotas}</td><td>${usd(f.monto_pendiente)}</td>
      <td>${fechaCorta(f.vencimiento)}${f.dias_atraso > 0 ? `<br>${insignia(`hace ${f.dias_atraso} días`, f.caida ? 'mal' : 'aviso')}` : ''}</td>
      <td>${f.ultima_novedad_tipo ? `${esc(NOVEDADES[f.ultima_novedad_tipo])}${f.ultima_novedad_nota ? `: ${esc(f.ultima_novedad_nota)}` : ''} <small>(${esc(f.ultima_novedad_estado)})</small>` : '—'}
        ${f.fecha_propuesta_pendiente ? `<br><small>Propone el ${fechaCorta(f.fecha_propuesta_pendiente)}, pendiente de aprobar</small>` : ''}</td>
      <td class="acciones"><a class="boton chico principal" href="#/cargar?venta=${f.venta_id}">Pagó</a>
        <button type="button" class="chico secundario nov" data-tipo="cambio_fecha">Cambia la fecha</button>
        <button type="button" class="chico secundario nov" data-tipo="sin_contacto">No lo puedo contactar</button>
        <button type="button" class="chico peligro nov" data-tipo="no_sigue">No quiere seguir pagando</button></td></tr>`).join('')}</tbody></table>` : '<p class="ayuda">Nada por acá.</p>';
  $('#contenido').innerHTML = `
    <section class="tarjeta"><h2>Vencidas (${vencidas.length})</h2><div id="vencidas">${tabla(vencidas)}</div></section>
    <section class="tarjeta"><h2>Vencen en los próximos 7 días (${proximas.length})</h2><div id="proximas">${tabla(proximas)}</div></section>
    <div id="dialogo" class="dialogo" hidden></div>`;
  $$('.nov').forEach((b) => b.addEventListener('click', () => abrirDialogo(b.closest('tr'), b.dataset.tipo, raiz)));
}

function abrirDialogo(tr, tipo, raiz) {
  const d = $('#dialogo');
  d.hidden = false;
  d.innerHTML = `<form id="form-novedad" class="tarjeta"><h2>${esc(NOVEDADES[tipo])} · ${esc(tr.dataset.codigo)}</h2>
    ${tipo === 'cambio_fecha' ? `<label>Nueva fecha propuesta <input type="date" id="nov-fecha" min="${hoyAR()}"></label>
      <p class="ayuda">Queda pendiente hasta que Pedro la apruebe. Hasta entonces la cuota sigue con su fecha.</p>` : ''}
    ${tipo === 'no_sigue' ? '<p class="aviso-inline">La venta pasa a “caída” y sale el aviso de cliente caído en Slack. Confirmá que el cliente dijo que no sigue.</p>' : ''}
    <label>Nota ${tipo === 'cambio_fecha' ? '(opcional)' : '(qué pasó)'} <input type="text" id="nov-nota"></label>
    <button type="submit" class="principal" id="nov-guardar">Guardar novedad</button>
    <button type="button" class="secundario" id="nov-cancelar">Cancelar</button></form>`;
  $('#nov-cancelar').addEventListener('click', () => (d.hidden = true));
  $('#form-novedad').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fecha = $('#nov-fecha')?.value;
    const nota = $('#nov-nota').value.trim();
    if (tipo === 'cambio_fecha' && !fecha) return aviso('Elegí la fecha nueva.', 'error');
    if (tipo !== 'cambio_fecha' && !nota) return aviso('Contá en una línea qué pasó.', 'error');
    await conBoton($('#nov-guardar'), async () => {
      await datos(sb.from('novedades_cuota').insert({
        cuota_id: Number(tr.dataset.cuota), tipo, fecha_propuesta: tipo === 'cambio_fecha' ? fecha : null, nota: nota || null, cargada_por: miMail(),
      }));
      aviso(tipo === 'no_sigue' ? `La venta ${tr.dataset.codigo} pasó a caída.` : 'Novedad guardada.');
      await cobranza(raiz);
    });
  });
  d.scrollIntoView({ behavior: 'smooth' });
}

// Pestaña "Próximas": todas las cuotas que todavía no vencieron, con filtro por mes y por closer.
// Lee la vista cuotas_estado (el closer solo ve las suyas por RLS) y cruza nombres de cliente y closer.
async function proximasCuotas(raiz) {
  const c = $('#contenido');
  c.textContent = 'Cargando…';
  const [cuotas, clientes, personas] = await Promise.all([
    datos(sb.from('cuotas_estado').select('*').eq('pagada', false).eq('estado_venta', 'activa').order('vencimiento')),
    datos(sb.from('clientes').select('id, nombre, mail')),
    datos(sb.from('personas_equipo').select('mail, nombre')),
  ]);
  const cli = new Map(clientes.map((x) => [x.id, x]));
  const per = new Map(personas.map((x) => [x.mail, x.nombre]));
  const hoy = hoyAR();
  const todas = filtrarProximas(cuotas, { hoy });
  const meses = mesesDeCuotas(todas);
  const closers = [...new Set(todas.map((f) => f.closer_mail))].sort();
  c.innerHTML = `<section class="tarjeta"><h2>Próximas cuotas</h2>
    <div class="filtros"><label>Mes <select id="f-mes"><option value="">Todos</option>${meses.map((m) => `<option value="${m}">${esc(nombreMes(m))}</option>`).join('')}</select></label>
    <label>Closer <select id="f-closer"><option value="">Todos</option>${closers.map((m) => `<option value="${esc(m)}">${esc(per.get(m) || m)}</option>`).join('')}</select></label></div>
    <p id="prox-total" class="ayuda"></p><div id="prox-lista"></div></section>`;
  const pintar = () => {
    const lista = filtrarProximas(cuotas, { hoy, mes: $('#f-mes').value, closer: $('#f-closer').value });
    $('#prox-total').innerHTML = `<b>${lista.length}</b> cuotas · a cobrar <b id="prox-suma">${usd(totalPendiente(lista))}</b>`
      + (!$('#f-mes').value && lista.length ? ' · ' + totalesPorMes(lista).map((m) => `${esc(nombreMes(m.mes))}: ${usd(m.total)}`).join(' · ') : '');
    $('#prox-lista').innerHTML = lista.length ? `<table class="tabla"><thead><tr><th>Vence</th><th>Venta</th><th>Cliente</th><th>Closer</th><th>Cuota</th><th>Falta</th></tr></thead><tbody>
      ${lista.map((f) => `<tr data-cuota="${f.cuota_id}"><td>${fechaCorta(f.vencimiento)}</td><td><a href="#/venta?id=${f.venta_id}"><b>${esc(f.codigo)}</b></a></td>
        <td>${esc(cli.get(f.cliente_id)?.nombre || '')}</td><td>${esc(per.get(f.closer_mail) || f.closer_mail)}</td><td>${f.numero}/${f.total_cuotas}</td><td>${usd(f.pendiente)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="ayuda">No hay cuotas próximas con ese filtro.</p>';
  };
  $('#f-mes').addEventListener('change', pintar);
  $('#f-closer').addEventListener('change', pintar);
  pintar();
}
