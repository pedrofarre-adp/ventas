// Cobro de una venta, dentro de "Cargar" (plan 007): qué cuota(s) paga, medio, fecha y comprobante.
// Solo el closer de la venta o un admin pueden cargarlo (lo exige la base; la pantalla lo avisa antes).
import { sb, datos, esAdmin, miMail, subirComprobante } from '../api.js';
import { $, $$, aviso, conBoton, opciones, MEDIOS } from '../ui.js';
import { esc, usd, aCentavos, fechaCorta, hoyAR } from '../util.js';

export const puedeCobrar = (venta) => esAdmin() || venta.closer_mail === miMail();

/**
 * Dibuja el formulario de cobro de la venta `ventaId` en `caja`.
 * opts.alGuardar(r): con lo que devuelve crear_cobro. opts.alVolver(): botón "volver".
 */
export async function formularioCobro(caja, ventaId, opts = {}) {
  const hoy = hoyAR();
  const [v] = await datos(sb.from('saldo_ventas').select('*').eq('venta_id', ventaId));
  if (!v) throw new Error('No encontré esa venta.');
  const cuotas = await datos(sb.from('cuotas_estado').select('*').eq('venta_id', ventaId).order('numero'));
  const pend = cuotas.filter((c) => !c.pagada);
  const cabecera = `<section class="tarjeta">
      <h2>Cobro de <span id="cobro-codigo">${esc(v.codigo)}</span> · ${esc(v.cliente)}</h2>
      <p>Precio ${usd(v.precio_final)} · cobrado ${usd(v.cobrado)} · falta ${usd(v.pendiente)} · estado <b>${esc(v.estado)}</b></p>
      ${v.estado === 'caida' ? '<p class="aviso-inline">Esta venta figura como caída. Si el cliente pagó, cargá el cobro igual y avisale a Pedro.</p>' : ''}
      ${opts.alVolver ? '<button type="button" class="enlace" id="cobro-volver">← volver</button>' : ''}
    </section>`;
  if (!puedeCobrar(v)) {
    caja.innerHTML = cabecera + `<p class="aviso-inline" id="cobro-ajeno">Esta venta es de ${esc(v.closer_mail)}: el cobro lo carga ese closer, Pedro o Lucas.</p>`;
    $('#cobro-volver', caja)?.addEventListener('click', () => opts.alVolver());
    return;
  }
  caja.innerHTML = cabecera + `
    <form id="form-cobro" autocomplete="off" novalidate>
      <section class="tarjeta">
        <h2>¿Qué cuota paga?</h2>
        ${pend.length ? `<table class="tabla"><thead><tr><th></th><th>Cuota</th><th>Vence</th><th>Falta</th><th>Monto de este cobro (USD)</th></tr></thead><tbody>
          ${pend.map((c, i) => `<tr data-n="${c.numero}"><td><input type="checkbox" class="sel"${i === 0 ? ' checked' : ''}></td>
            <td>${c.numero}/${c.total_cuotas}</td><td>${fechaCorta(c.vencimiento)}</td><td>${usd(c.pendiente)}</td>
            <td><input type="number" class="monto" min="0" step="0.01" value="${c.pendiente}"${i === 0 ? '' : ' disabled'}></td></tr>`).join('')}</tbody></table>`
          : '<p>Esta venta no tiene cuotas pendientes.</p>'}
        <p class="ayuda">Ya viene marcada la próxima cuota. Si el cliente paga solo una parte, o dos cuotas juntas, el sistema lo permite pero lo marca “a verificar”.</p>
      </section>
      <section class="tarjeta">
        <h2>Pago</h2>
        <div class="grilla">
          <label>Medio de pago <select id="medio">${opciones(MEDIOS.map((m) => [m, m]))}</select></label>
          <label>Fecha del cobro <input id="fecha" type="date" value="${hoy}"></label>
          <label>Comprobante (imagen o PDF) <input id="archivo" type="file" accept="image/*,application/pdf"></label>
        </div>
        <label>Nota (opcional) <input id="nota" type="text"></label>
        <p class="suma" id="total-cobro"></p>
      </section>
      <div id="problemas" class="problemas" hidden></div>
      <button type="submit" class="principal" id="guardar">Guardar cobro</button>
    </form>`;
  $('#cobro-volver', caja)?.addEventListener('click', () => opts.alVolver());
  $$('tbody tr', caja).forEach((tr) => {
    $('.sel', tr).addEventListener('change', (e) => { $('.monto', tr).disabled = !e.target.checked; refrescar(); });
    $('.monto', tr).addEventListener('input', refrescar);
  });
  ['medio', 'fecha', 'archivo'].forEach((id) => $('#' + id, caja).addEventListener('input', refrescar));

  const reparto = () => $$('#form-cobro tbody tr', caja).filter((tr) => $('.sel', tr).checked)
    .map((tr) => ({ numero: Number(tr.dataset.n), monto: Number($('.monto', tr).value), max: cuotas.find((c) => c.numero === Number(tr.dataset.n)).pendiente }));

  function problemas() {
    const p = [];
    const r = reparto();
    if (!r.length) p.push('Marcá la cuota que paga este cobro.');
    if (r.some((x) => !(x.monto > 0))) p.push('Cada cuota marcada necesita un monto.');
    if (r.some((x) => aCentavos(x.monto) > aCentavos(x.max))) p.push('Un monto es mayor a lo que falta de esa cuota. No está previsto cobrar de más.');
    if (!$('#fecha', caja).value) p.push('Falta la fecha.');
    if (!$('#archivo', caja).files.length) p.push('Falta el comprobante (es obligatorio, también para Stripe).');
    return p;
  }

  function refrescar() {
    const r = reparto();
    $('#total-cobro', caja).textContent = r.length ? `Total del cobro: ${usd(r.reduce((s, x) => s + aCentavos(x.monto), 0) / 100)}` : '';
    const p = problemas();
    const box = $('#problemas', caja);
    box.hidden = !p.length;
    box.innerHTML = p.length ? '<b>Para poder guardar:</b><ul>' + p.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
    $('#guardar', caja).disabled = p.length > 0;
  }

  $('#form-cobro', caja).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (problemas().length) return;
    await conBoton($('#guardar', caja), async () => {
      const ruta = await subirComprobante($('#archivo', caja).files[0]);
      const r = await datos(sb.rpc('crear_cobro', { p: {
        venta_id: v.venta_id, medio: $('#medio', caja).value, fecha: $('#fecha', caja).value, comprobante_path: ruta,
        nota: $('#nota', caja).value, reparto: reparto().map(({ numero, monto }) => ({ numero, monto })),
      } }));
      opts.alGuardar?.(r);
    });
  });
  refrescar();
}
