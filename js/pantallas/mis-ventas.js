// Pantallas "Mis ventas" (lista con saldo) y detalle de una venta.
import { sb, datos, esAdmin, miMail, urlComprobante } from '../api.js';
import { puedeCobrar } from './cobro.js';
import { seccionCorreccion } from './correccion.js';
import { $, $$, aviso, errorVisible, insignia, ESTADOS } from '../ui.js';
import { esc, usd, fechaCorta } from '../util.js';
import { cuadroPago } from '../cuadro_pago.js';
import { textoMovimiento, fechaHoraAR } from '../historial.js';

export async function misVentas(raiz) {
  raiz.innerHTML = `<h1>${esAdmin() ? 'Ventas' : 'Mis ventas'}</h1>
    ${esAdmin() ? '<label class="check"><input type="checkbox" id="solo-mias"> Mostrar solo las que cargué como closer</label>' : ''}
    <div id="lista">Cargando…</div>`;
  async function cargar() {
    let q = sb.from('saldo_ventas').select('*').order('vendida_en', { ascending: false }).limit(200);
    if (!esAdmin() || $('#solo-mias')?.checked) q = q.eq('closer_mail', miMail());
    const filas = await datos(q);
    $('#lista').innerHTML = filas.length ? `<table class="tabla" id="tabla-ventas"><thead><tr><th>Código</th><th>Cliente</th><th>Fecha</th><th>Precio</th><th>Cobrado</th><th>Falta</th><th>Próxima cuota</th><th>Estado</th></tr></thead><tbody>
      ${filas.map((v) => {
        const [txt, cls] = ESTADOS[v.estado] ?? [v.estado, ''];
        return `<tr data-id="${v.venta_id}" class="clic"><td><a href="#/venta?id=${v.venta_id}"><b>${esc(v.codigo)}</b></a></td><td>${esc(v.cliente)}</td><td>${fechaCorta(v.vendida_en)}</td>
          <td>${usd(v.precio_final)}</td><td>${usd(v.cobrado)}</td><td>${usd(v.pendiente)}</td>
          <td>${v.proxima_cuota ? `${v.proxima_cuota}/${v.cantidad_cuotas} · ${fechaCorta(v.proximo_vencimiento)}` : '—'}</td>
          <td>${insignia(txt, cls)}${v.a_verificar ? insignia('a verificar', 'aviso') : ''}</td></tr>`;
      }).join('')}</tbody></table>` : '<p>Todavía no hay ventas cargadas.</p>';
  }
  $('#solo-mias')?.addEventListener('change', () => cargar().catch((e) => aviso(e.message, 'error')));
  await cargar();
}

const LOCATION = 'LBVpoqK2dNiudZqBSgih';
/** Dirección en FunnelUp: la oportunidad si la tenemos; si no, el contacto. */
export function urlFunnelUp(vinculo) {
  if (!vinculo) return null;
  const base = `https://app.funnelup.io/v2/location/${LOCATION}`;
  return vinculo.oportunidad_id ? `${base}/opportunities/${encodeURIComponent(vinculo.oportunidad_id)}?tab=Opportunity+details`
    : `${base}/contacts/detail/${encodeURIComponent(vinculo.contacto_id)}`;
}

export async function detalleVenta(raiz, params) {
  const id = Number(params.id);
  raiz.innerHTML = '<div id="detalle">Cargando…</div>';
  const [[v], cuotas, cobros, novedades, [vinculo], [fila], cuentas, notas] = await Promise.all([
    datos(sb.from('saldo_ventas').select('*').eq('venta_id', id)),
    datos(sb.from('cuotas_estado').select('*').eq('venta_id', id).order('numero')),
    datos(sb.from('cobros').select('id, monto, fecha, medio, es_sena, verificacion, alerta, motivo_verificacion, cargado_por, comprobante_path, comprobante_url').eq('venta_id', id).order('fecha')),
    datos(sb.from('novedades_cuota').select('tipo, nota, fecha_propuesta, estado, creada_en, cuota_id').order('creada_en', { ascending: false })),
    datos(sb.from('funnelup_vinculo').select('contacto_id, oportunidad_id').eq('venta_id', id)),
    datos(sb.from('ventas').select('producto, modalidad, plazo, meses, rango_facturacion, nivel_agencia, descuento_pct, precio_esperado, interes_pct, fee_implementacion, precio_final, cantidad_cuotas, vendida_en').eq('id', id)),
    datos(sb.from('venta_cuentas').select('nombre_cuenta, rango_facturacion, tarifa_mes').eq('venta_id', id).order('id')),
    datos(sb.from('notas_venta').select('texto, escrita_por, creada_en').eq('venta_id', id).order('creada_en')),
  ]);
  if (!v) { $('#detalle').innerHTML = '<p>No encontré esa venta.</p>'; return; }
  const tarifaMes = fila ? await tarifaDeLaVenta(fila) : null;
  const cuadro = fila ? cuadroPago({ venta: fila, cuentas, tarifaMes, cobros, cuotas, formato: { usd, fecha: fechaCorta } }) : null;
  const idsCuotas = new Set(cuotas.map((c) => c.cuota_id));
  const nov = novedades.filter((n) => idsCuotas.has(n.cuota_id));
  const [txt, cls] = ESTADOS[v.estado] ?? [v.estado, ''];
  const TIPOS = { pago: 'Pagó', cambio_fecha: 'Cambia la fecha', sin_contacto: 'No se pudo contactar', no_sigue: 'No quiere seguir pagando' };
  $('#detalle').innerHTML = `
    <h1><span id="detalle-codigo">${esc(v.codigo)}</span> · ${esc(v.cliente)} ${insignia(txt, cls)}</h1>
    <section class="tarjeta"><p>${esc(v.cliente_mail || '')} · closer ${esc(v.closer_mail)} · vendida el ${fechaCorta(v.vendida_en)}</p>
      <p>Precio final <b>${usd(v.precio_final)}</b> · cobrado <b>${usd(v.cobrado)}</b> · falta <b>${usd(v.pendiente)}</b>${v.reembolsado > 0 ? ` · reembolsado ${usd(v.reembolsado)}` : ''}</p>
      ${urlFunnelUp(vinculo) ? `<p><a class="boton secundario" id="ver-oportunidad" href="${esc(urlFunnelUp(vinculo))}" target="_blank" rel="noopener">${vinculo.oportunidad_id ? 'Ver oportunidad en FunnelUp' : 'Ver contacto en FunnelUp'}</a></p>` : ''}
      ${Number(v.pendiente) > 0 && puedeCobrar(v) ? `<p><a class="boton principal" href="#/cargar?venta=${v.venta_id}">Cargar un cobro</a></p>` : ''}</section>
    ${cuadro ? htmlCuadroPago(cuadro) : ''}
    <section class="tarjeta"><h2>Cuotas</h2><table class="tabla"><thead><tr><th>Cuota</th><th>Monto</th><th>Vence</th><th>Cobrado</th><th>Estado</th></tr></thead><tbody>
      ${cuotas.map((c) => `<tr><td>${c.numero}/${c.total_cuotas}</td><td>${usd(c.monto)}</td><td>${fechaCorta(c.vencimiento)}${c.fecha_movida ? ' <small>(fecha cambiada)</small>' : ''}</td><td>${usd(c.cobrado)}</td>
        <td>${c.pagada ? insignia('pagada', 'ok') : insignia('falta ' + usd(c.pendiente), '')}</td></tr>`).join('')}</tbody></table></section>
    <section class="tarjeta"><h2>Cobros</h2>${cobros.length ? `<table class="tabla"><thead><tr><th>Fecha</th><th>Monto</th><th>Medio</th><th>Verificación</th><th>Nota del sistema</th><th>Comprobante</th></tr></thead><tbody>
      ${cobros.map((c) => `<tr><td>${fechaCorta(c.fecha)}</td><td>${usd(c.monto)}${c.es_sena ? ' (seña)' : ''}</td><td>${esc(c.medio)}</td>
        <td>${insignia(c.verificacion.replace('_', ' '), c.verificacion === 'aprobado' ? 'ok' : c.verificacion === 'rechazado' ? 'mal' : 'aviso')}${c.motivo_verificacion ? ` <small>${esc(c.motivo_verificacion)}</small>` : ''}</td>
        <td>${esc(c.alerta || '')}</td>
        <td>${htmlComprobante(c)}</td></tr>`).join('')}</tbody></table>` : '<p>Todavía no hay cobros.</p>'}</section>
    ${htmlNotas(notas, puedeAnotar(v))}
    <div id="caja-historial"></div>
    ${nov.length ? `<section class="tarjeta"><h2>Novedades</h2><ul>${nov.map((n) => `<li>${fechaCorta(n.creada_en)} · ${esc(TIPOS[n.tipo])}${n.fecha_propuesta ? ' → ' + fechaCorta(n.fecha_propuesta) : ''} (${esc(n.estado)}) ${esc(n.nota || '')}</li>`).join('')}</ul></section>` : ''}
    <div id="caja-correccion"></div>
    <p><a href="#/mis-ventas">← Volver a la lista</a></p>`;
  if (puedeAnotar(v)) cargarHistorial(raiz, $('#caja-historial'), id);   // sin esperar: el resto del detalle ya funciona
  await seccionCorreccion($('#caja-correccion'), id, () => detalleVenta(raiz, params));
  // Los comprobantes los ve todo el equipo (plan 007, R6). El enlace dura 5 minutos: se pide al hacer clic.
  $$('.ver-comprobante').forEach((b) => b.addEventListener('click', async () => {
    try { window.open(await urlComprobante(b.dataset.ruta), '_blank', 'noopener'); } catch (e) { errorVisible(e); }
  }));
  // Notas posteriores a la venta (plan 011).
  $('#form-nota')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const caja = $('#nota-texto');
    const boton = $('#guardar-nota');
    const texto = caja.value.trim();
    if (!texto) { aviso('Escribí la nota antes de guardarla.', 'error'); return; }
    boton.disabled = true;
    try {
      await datos(sb.rpc('agregar_nota', { p_venta: id, p_texto: texto }));
      caja.value = '';
      aviso('Nota guardada.', 'ok');
      await detalleVenta(raiz, params);
    } catch (e) {
      errorVisible(e);
    } finally {
      if (boton.isConnected) boton.disabled = false;
    }
  });
}

/** Un movimiento como <li> (todo el texto escapado). Lo usan el historial de la venta y la pantalla Actividad. */
export function htmlMovimiento(ev) {
  const t = textoMovimiento(ev);
  return `<small>${esc(fechaHoraAR(ev.cuando))}</small><div>${esc(t.titulo)}</div>${t.lineas.filter(Boolean).map((l) => `<div class="linea">${esc(l)}</div>`).join('')}${t.motivo ? `<div class="h-motivo"><i>Motivo: «${esc(t.motivo)}»</i></div>` : ''}`;
}

/** Tarjeta "Historial" (plan 012): todo lo que pasó con la venta, del más viejo al más nuevo. Solo lectura. */
async function cargarHistorial(raiz, caja, id) {
  try {
    const eventos = await datos(sb.rpc('historial_venta', { p_venta: id }));
    if (!raiz.contains(caja)) return;     // la persona ya se fue a otra pantalla
    caja.innerHTML = `<details class="tarjeta" id="historial"><summary>Historial de la venta (${eventos.length} ${eventos.length === 1 ? 'movimiento' : 'movimientos'})</summary>
      <ol class="historial">${eventos.map((e) => `<li>${htmlMovimiento(e)}</li>`).join('')}</ol></details>`;
  } catch {
    if (raiz.contains(caja)) caja.innerHTML = '<section class="tarjeta" id="historial"><p class="ayuda">No pude cargar el historial.</p></section>';
  }
}

/** ¿Esta persona puede dejar notas en esta venta? El closer de la venta y los admins (plan 011, Q7). */
function puedeAnotar(v) {
  return esAdmin() || v.closer_mail === miMail();
}

/**
 * La celda "Comprobante" de un cobro. Hay dos clases de comprobante:
 *  - comprobante_path: un archivo nuestro en Supabase. Se pide un enlace temporal al hacer clic.
 *  - comprobante_url: una dirección de FunnelUp (el histórico migrado). Se abre derecho, no hay archivo que pedir.
 */
export function htmlComprobante(c) {
  if (c.comprobante_path) return `<button type="button" class="chico ver-comprobante" data-ruta="${esc(c.comprobante_path)}">Ver comprobante</button>`;
  if (c.comprobante_url) return `<a class="chico boton secundario ver-comprobante-web" href="${esc(c.comprobante_url)}" target="_blank" rel="noopener">Ver en FunnelUp</a>`;
  return '—';
}

/** Las notas posteriores a la venta, de la más vieja a la más nueva, y el cuadro para agregar una. */
export function htmlNotas(notas, puede) {
  return `<section class="tarjeta" id="notas-venta"><h2>Notas de seguimiento</h2>
    ${notas.length
      ? `<ul class="notas">${notas.map((n) => `<li><small>${fechaCorta(n.creada_en)} · ${esc(n.escrita_por)}</small><p>${esc(n.texto)}</p></li>`).join('')}</ul>`
      : '<p>Todavía no hay notas de seguimiento.</p>'}
    ${puede
      ? `<form id="form-nota"><label for="nota-texto">Agregar una nota (queda con tu nombre y la fecha; después no se puede editar)</label>
           <textarea id="nota-texto" rows="3" maxlength="4000" placeholder="Ej.: pactamos la cuota 2 para el 10/1, avisó por WhatsApp."></textarea>
           <button type="submit" class="boton principal" id="guardar-nota">Guardar nota</button></form>`
      : '<p><small>Solo el closer de esta venta y los administradores pueden agregar notas.</small></p>'}
  </section>`;
}

/** Tarifa por mes del tramo de una cuenta individual, la vigente el día de la venta (null si es custom o no hay). */
async function tarifaDeLaVenta(fila) {
  if (fila.producto !== 'cuenta_individual' || !fila.rango_facturacion || !['fundador', 'mensual'].includes(fila.modalidad)) return null;
  const dia = new Date(new Date(fila.vendida_en).getTime() - 3 * 3600e3).toISOString().slice(0, 10);   // fecha en Argentina
  const filas = await datos(sb.from('tarifas').select('fundador_mes, mensual_mes, vigente_desde').eq('rango_facturacion', fila.rango_facturacion).lte('vigente_desde', dia).order('vigente_desde', { ascending: false }).limit(1));
  const t = filas[0]?.[fila.modalidad === 'fundador' ? 'fundador_mes' : 'mensual_mes'];
  return t == null ? null : Number(t);
}

/** El cuadro con los detalles del pago (plan 010): plan, tier, cómo se armó el precio y lo de hoy. Las cuotas ya están en su tarjeta, justo debajo. */
export function htmlCuadroPago(c) {
  const fila = ([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`;
  return `<section class="tarjeta" id="cuadro-pago"><h2>Detalle del pago</h2>
    <table class="tabla"><tbody>
      <tr><th>Plan</th><td>${esc(c.plan)}</td></tr>
      <tr><th>Tier</th><td>${esc(c.tier)}${c.cuentas.length ? `<br><small>${c.cuentas.map(esc).join('<br>')}</small>` : ''}</td></tr>
    </tbody></table>
    <h3>Cómo se armó el precio</h3>
    <table class="tabla"><tbody>${c.precio.map(fila).join('')}</tbody></table>
    ${c.diferencia ? `<p class="aviso-inline">${esc(c.diferencia)}</p>` : ''}
    ${c.hoy.length ? `<h3>Lo que pagó el día de la carga</h3><table class="tabla"><tbody>${c.hoy.map(fila).join('')}</tbody></table>` : ''}
</section>`;
}
