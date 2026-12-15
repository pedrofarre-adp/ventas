// Pantalla "Nuevo cobro": buscar la venta, elegir qué cuota(s) paga, medio, comprobante.
import { sb, datos, estado, esAdmin, miMail, subirComprobante } from '../api.js';
import { $, $$, aviso, conBoton, debounce, opciones, MEDIOS } from '../ui.js';
import { esc, usd, aCentavos, fechaCorta, hoyAR, limpiarBusqueda } from '../util.js';

export async function nuevoCobro(raiz, params) {
  const hoy = hoyAR();
  const st = { venta: null, cuotas: [] };

  raiz.innerHTML = `
  <h1>Nuevo cobro</h1>
  <section class="tarjeta" id="paso-venta">
    <h2>1. Venta</h2>
    <label>Buscar por código (V-0001) o por cliente
      <input id="venta-buscar" type="search" placeholder="Ej: V-0042, Juan Pérez o juan@mail.com"></label>
    <div id="venta-resultados" class="lista"></div>
    ${esAdmin() ? '' : '<p class="ayuda">Acá aparecen solo tus ventas.</p>'}
  </section>
  <div id="paso-cobro" hidden></div>
  <div id="exito" hidden></div>`;

  const buscar = debounce(async () => {
    const t = limpiarBusqueda($('#venta-buscar').value);
    const caja = $('#venta-resultados');
    if (t.length < 2) { caja.innerHTML = ''; return; }
    try {
      let q = sb.from('saldo_ventas').select('venta_id, codigo, cliente, cliente_mail, precio_final, cobrado, pendiente, estado, closer_mail')
        .or(`codigo.ilike.%${t}%,cliente.ilike.%${t}%,cliente_mail.ilike.%${t}%`).order('vendida_en', { ascending: false }).limit(8);
      if (!esAdmin()) q = q.eq('closer_mail', miMail());
      const filas = await datos(q);
      caja.innerHTML = filas.length
        ? filas.map((v) => `<button type="button" class="fila-lista" data-id="${v.venta_id}"><b>${esc(v.codigo)}</b> ${esc(v.cliente)} <small>falta cobrar ${usd(v.pendiente)} · ${esc(v.estado)}</small></button>`).join('')
        : '<p class="ayuda">No encontré ventas con eso.</p>';
      $$('.fila-lista', caja).forEach((b) => b.addEventListener('click', () => elegir(Number(b.dataset.id))));
    } catch (e) { aviso(e.message, 'error'); }
  });
  $('#venta-buscar').addEventListener('input', buscar);

  async function elegir(id) {
    try {
      const [venta] = await datos(sb.from('saldo_ventas').select('*').eq('venta_id', id));
      if (!venta) throw new Error('No encontré esa venta (o no es tuya).');
      const cuotas = await datos(sb.from('cuotas_estado').select('*').eq('venta_id', id).order('numero'));
      st.venta = venta;
      st.cuotas = cuotas;
      formulario();
    } catch (e) { aviso(e.message, 'error'); }
  }

  function formulario() {
    $('#paso-venta').hidden = true;
    const v = st.venta;
    const pend = st.cuotas.filter((c) => !c.pagada);
    const caja = $('#paso-cobro');
    caja.hidden = false;
    caja.innerHTML = `
    <section class="tarjeta">
      <h2>Venta <span id="cobro-codigo">${esc(v.codigo)}</span> · ${esc(v.cliente)}</h2>
      <p>Precio ${usd(v.precio_final)} · cobrado ${usd(v.cobrado)} · falta ${usd(v.pendiente)} · estado <b>${esc(v.estado)}</b></p>
      ${v.estado === 'caida' ? '<p class="aviso-inline">Esta venta figura como caída. Si el cliente pagó, cargá el cobro igual y avisale a Pedro.</p>' : ''}
      <button type="button" class="enlace" id="otra-venta">cambiar de venta</button>
    </section>
    <form id="form-cobro" autocomplete="off" novalidate>
      <section class="tarjeta">
        <h2>2. ¿Qué cuota paga?</h2>
        ${pend.length ? `<table class="tabla"><thead><tr><th></th><th>Cuota</th><th>Vence</th><th>Falta</th><th>Monto de este cobro (USD)</th></tr></thead><tbody>
          ${pend.map((c) => `<tr data-n="${c.numero}"><td><input type="checkbox" class="sel"></td>
            <td>${c.numero}/${c.total_cuotas}</td><td>${fechaCorta(c.vencimiento)}</td><td>${usd(c.pendiente)}</td>
            <td><input type="number" class="monto" min="0" step="0.01" value="${c.pendiente}" disabled></td></tr>`).join('')}</tbody></table>`
          : '<p>Esta venta no tiene cuotas pendientes.</p>'}
        <p class="ayuda">Si el cliente paga solo una parte de la cuota, o dos cuotas juntas, el sistema lo permite pero lo marca “a verificar”.</p>
      </section>
      <section class="tarjeta">
        <h2>3. Pago</h2>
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
    $('#otra-venta').addEventListener('click', () => { caja.hidden = true; $('#paso-venta').hidden = false; });
    $$('tbody tr', caja).forEach((tr) => {
      $('.sel', tr).addEventListener('change', (e) => { $('.monto', tr).disabled = !e.target.checked; refrescar(); });
      $('.monto', tr).addEventListener('input', refrescar);
    });
    ['medio', 'fecha', 'archivo'].forEach((id) => $('#' + id).addEventListener('input', refrescar));
    $('#form-cobro').addEventListener('submit', guardar);
    refrescar();
  }

  const reparto = () => $$('#form-cobro tbody tr').filter((tr) => $('.sel', tr).checked)
    .map((tr) => ({ numero: Number(tr.dataset.n), monto: Number($('.monto', tr).value), max: st.cuotas.find((c) => c.numero === Number(tr.dataset.n)).pendiente }));

  function problemas() {
    const p = [];
    const r = reparto();
    if (!r.length) p.push('Marcá la cuota que paga este cobro.');
    if (r.some((x) => !(x.monto > 0))) p.push('Cada cuota marcada necesita un monto.');
    if (r.some((x) => aCentavos(x.monto) > aCentavos(x.max))) p.push('Un monto es mayor a lo que falta de esa cuota. No está previsto cobrar de más.');
    if (!$('#fecha').value) p.push('Falta la fecha.');
    if (!$('#archivo').files.length) p.push('Falta el comprobante (es obligatorio, también para Stripe).');
    return p;
  }

  function refrescar() {
    const r = reparto();
    $('#total-cobro').textContent = r.length ? `Total del cobro: ${usd(r.reduce((s, x) => s + aCentavos(x.monto), 0) / 100)}` : '';
    const p = problemas();
    const caja = $('#problemas');
    caja.hidden = !p.length;
    caja.innerHTML = p.length ? '<b>Para poder guardar:</b><ul>' + p.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
    $('#guardar').disabled = p.length > 0;
  }

  async function guardar(ev) {
    ev.preventDefault();
    if (problemas().length) return;
    await conBoton($('#guardar'), async () => {
      const ruta = await subirComprobante($('#archivo').files[0]);
      const r = await datos(sb.rpc('crear_cobro', { p: {
        venta_id: st.venta.venta_id, medio: $('#medio').value, fecha: $('#fecha').value, comprobante_path: ruta,
        nota: $('#nota').value, reparto: reparto().map(({ numero, monto }) => ({ numero, monto })),
      } }));
      $('#paso-cobro').hidden = true;
      const ex = $('#exito');
      ex.hidden = false;
      ex.innerHTML = `<section class="tarjeta exito"><h1>Cobro guardado: ${usd(r.monto)} de <span id="exito-codigo">${esc(r.venta_codigo)}</span></h1>
        <p>Queda “a verificar” hasta que Pedro o Lucas lo aprueben. Cuenta desde ahora para las métricas.</p>
        ${r.alerta ? `<p class="aviso-inline">Marca del sistema: ${esc(r.alerta)}</p>` : ''}
        <p><a class="boton principal" href="#/cobro" id="otro-cobro">Cargar otro cobro</a>
           <a class="boton secundario" href="#/mis-ventas">Ir a Mis ventas</a></p></section>`;
      $('#otro-cobro').addEventListener('click', (e) => { e.preventDefault(); nuevoCobro(raiz, {}); });
      aviso('Cobro guardado.');
    });
  }

  if (params.venta) await elegir(Number(params.venta));
}
