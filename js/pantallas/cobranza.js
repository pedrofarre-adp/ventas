// Pantalla "Cobranza": cuotas vencidas y de los próximos 7 días, con botones de novedad.
// El closer ve las suyas; el admin ve todas y aprueba o rechaza los cambios de fecha (en "Verificar").
import { sb, datos, miMail } from '../api.js';
import { $, $$, aviso, conBoton, errorVisible, insignia } from '../ui.js';
import { esc, usd, fechaCorta, hoyAR } from '../util.js';

const NOVEDADES = {
  cambio_fecha: 'Cambia la fecha',
  sin_contacto: 'No lo puedo contactar',
  no_sigue: 'No quiere seguir pagando',
  pago: 'Pagó',
};

export async function cobranza(raiz) {
  raiz.innerHTML = '<h1>Cobranza</h1><div id="contenido">Cargando…</div>';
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
