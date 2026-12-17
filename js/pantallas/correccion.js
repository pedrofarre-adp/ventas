// "Corregir un dato" en el detalle de la venta (plan 009).
// Dentro de las primeras 12 horas el closer corrige directo (y a Pedro le queda un aviso en "Verificar");
// pasado ese plazo pide la corrección y Pedro la aprueba. Pedro y Lucas corrigen siempre.
import { sb, datos, esAdmin, miMail, estado } from '../api.js';
import { $, $$, aviso, conBoton, errorVisible, insignia } from '../ui.js';
import { esc, fechaCorta, horasRestantes, textoRestante, cambiosDeCorreccion } from '../util.js';

export const ETIQUETAS = {
  precio_final: 'Precio final', cantidad_cuotas: 'Cantidad de cuotas', interes_pct: 'Interés %', fee_implementacion: 'Fee de implementación',
  notas: 'Notas', cliente_nombre: 'Nombre del cliente', cliente_telefono: 'Teléfono del cliente', plazo: 'Plazo', rango_facturacion: 'Facturación',
  otro: 'Pedido',
};
export const etiqueta = (k) => ETIQUETAS[k] ?? (/^cuota_(\d+)_(monto|vencimiento)$/.test(k)
  ? `Cuota ${k.split('_')[1]}: ${k.endsWith('monto') ? 'monto' : 'vencimiento'}` : k);

const ESTADOS_PEDIDO = { pendiente: ['esperando a Pedro', 'aviso'], aplicada: ['aplicada', 'ok'], aprobada: ['aprobada', 'ok'], rechazada: ['rechazada', 'mal'] };

/** Resumen "Precio final: 411 → 441 · Notas: …" de una corrección. */
export function resumenCambios(cambios, antes = null) {
  return Object.entries(cambios).map(([k, v]) => `${etiqueta(k)}: ${antes && k in antes && antes[k] != null ? `${antes[k]} → ` : ''}${v === '' ? '(vacío)' : v}`).join(' · ');
}

export async function seccionCorreccion(caja, ventaId, recargar) {
  const [[v], cuotas, pedidas] = await Promise.all([
    datos(sb.from('ventas').select('id, codigo, creado_en, estado, closer_mail, precio_final, cantidad_cuotas, interes_pct, fee_implementacion, notas, modalidad, clientes(nombre, telefono)').eq('id', ventaId)),
    datos(sb.from('cuotas').select('numero, monto, vencimiento').eq('venta_id', ventaId).order('numero')),
    datos(sb.from('correcciones_pedidas').select('*').eq('venta_id', ventaId).order('creada_en', { ascending: false })),
  ]);
  if (!v) return;
  const admin = esAdmin();
  const mia = v.closer_mail === miMail();
  const limite = estado.config.horas_correccion_directa ?? 12;
  const quedan = horasRestantes(v.creado_en, Date.now(), limite);
  const directo = admin || (mia && quedan > 0);
  const puede = admin || (mia && v.estado === 'activa');
  const historial = pedidas.length ? `<h3>Correcciones de esta venta</h3><ul id="historial-correcciones">${pedidas.map((p) => {
    const [t, c] = ESTADOS_PEDIDO[p.estado];
    return `<li>${fechaCorta(p.creada_en)} · ${esc(p.hecha_por)} · ${esc(resumenCambios(p.cambios, p.antes))} · «${esc(p.motivo)}» ${insignia(t, c)}${p.nota_resolucion ? ` <small>${esc(p.nota_resolucion)}</small>` : ''}</li>`;
  }).join('')}</ul>` : '';
  if (!puede && !historial) return;

  const actual = { precio_final: v.precio_final, cantidad_cuotas: v.cantidad_cuotas, interes_pct: v.interes_pct, fee_implementacion: v.fee_implementacion, notas: v.notas, cliente_nombre: v.clientes?.nombre, cliente_telefono: v.clientes?.telefono };
  for (const c of cuotas) { actual[`cuota_${c.numero}_monto`] = c.monto; actual[`cuota_${c.numero}_vencimiento`] = c.vencimiento; }
  const campo = (k, tipo = 'text', extra = '') => `<label>${esc(etiqueta(k))} <input data-campo="${k}" type="${tipo}" ${extra} value="${esc(actual[k] ?? '')}"></label>`;

  caja.innerHTML = `<section class="tarjeta" id="correccion"><h2>Corregir un dato</h2>
    ${puede ? `
    <p class="ayuda" id="correccion-estado">${admin ? 'Como admin corregís directo, siempre.'
      : directo ? `Podés corregirla directamente por <b>${esc(textoRestante(quedan))}</b> más. A Pedro le queda el aviso en “Verificar”.`
      : `Pasaron más de ${limite} horas desde la carga: tu corrección se pide y la aprueba Pedro.`}</p>
    <details id="correccion-abrir"><summary>Corregir o pedir corrección</summary>
    <form id="form-correccion">
      <div class="grilla">${campo('precio_final', 'number', 'step="0.01" min="0"')}${campo('cantidad_cuotas', 'number', 'step="1" min="1" max="12"')}
        ${v.modalidad === 'fundador' ? campo('interes_pct', 'number', 'step="0.01" min="0"') : ''}${v.modalidad === 'mensual' ? campo('fee_implementacion', 'number', 'step="0.01" min="0"') : ''}
        ${campo('cliente_nombre')}${campo('cliente_telefono')}${campo('notas')}</div>
      <p class="ayuda">Si cambiás el precio o la cantidad de cuotas, las cuotas 2 en adelante se rehacen solas (la 1ª queda como está). Si preferís, escribí las cuotas a mano: tienen que sumar el precio final.</p>
      <table class="tabla"><thead><tr><th>Cuota</th><th>Monto</th><th>Vence</th></tr></thead><tbody>
        ${cuotas.map((c) => `<tr><td>${c.numero}</td><td><input data-campo="cuota_${c.numero}_monto" type="number" step="0.01" min="0" value="${esc(c.monto)}"></td>
          <td><input data-campo="cuota_${c.numero}_vencimiento" type="date" value="${esc(c.vencimiento ?? '')}"></td></tr>`).join('')}</tbody></table>
      ${directo ? '' : '<label>Otro pedido (si lo que querés corregir no está arriba) <input id="cor-otro" type="text"></label>'}
      <label>Motivo (obligatorio) <input id="cor-motivo" type="text"></label>
      <button type="submit" class="principal" id="cor-enviar">${directo ? 'Guardar la corrección' : 'Pedir la corrección'}</button>
    </form></details>` : ''}
    ${historial}</section>`;
  if (!puede) return;

  $('#form-correccion').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nuevo = Object.fromEntries($$('[data-campo]', caja).map((i) => [i.dataset.campo, i.value]));
    const cambios = cambiosDeCorreccion(actual, nuevo);
    const otro = $('#cor-otro')?.value.trim();
    if (otro) cambios.otro = otro;
    const motivo = $('#cor-motivo').value.trim();
    if (!Object.keys(cambios).length) return aviso('No cambiaste ningún dato.', 'error');
    if (!motivo) return aviso('Contá en una línea por qué corregís.', 'error');
    await conBoton($('#cor-enviar'), async () => {
      try {
        await datos(sb.rpc(directo ? 'corregir_venta' : 'pedir_correccion', { p_venta: ventaId, p_cambios: cambios, p_motivo: motivo }));
      } catch (e) { return errorVisible(e); }
      aviso(directo ? 'Corrección guardada. Pedro la ve en “Verificar”.' : 'Pedido enviado. Pedro lo aprueba o lo rechaza en “Verificar”.');
      await recargar();
    });
  });
}
