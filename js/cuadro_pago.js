// Cuadro con los detalles del pago de una venta (plan 010, D6): plan, tier, cómo se armó el precio, lo que pagó hoy y las cuotas.
// Función pura, sin imports: la usa la web (detalle de la venta) y la función de Slack. Hay UNA copia en app/functions/aviso-slack/cuadro_pago.mjs
// y una prueba comprueba que son idénticas (Supabase despliega la función sola, sin la carpeta de la web).
// Los montos y las fechas se escriben con los formateadores que le pasa quien llama (así cada lugar usa su estilo).

const MODALIDAD = { fundador: 'Fundador', mensual: 'Mensual', custom: 'Custom' };
const redondear = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

/**
 * venta: fila de ventas (producto, modalidad, plazo, meses, rango_facturacion, nivel_agencia, descuento_pct, precio_esperado,
 *        interes_pct, fee_implementacion, precio_final, cantidad_cuotas).
 * cuentas: [{ nombre_cuenta, rango_facturacion, tarifa_mes }] (solo Plan Agencia).
 * tarifaMes: tarifa por mes de la cuenta individual (la de la tabla de tarifas vigente el día de la venta) o null si es custom o no se sabe.
 * cobros: [{ id, monto, medio, es_sena, fecha }] (el primero, por id, es lo que pagó el día de la carga).
 * cuotas: [{ numero, monto, vencimiento, pagada, cobrado }].
 * formato: { usd: (n) => '$1.234', fecha: (iso) => '15/12' }.
 * Devuelve { plan, tier, cuentas: [texto], precio: [[etiqueta, valor]], diferencia: texto|null, hoy: [[etiqueta, valor]], cuotas: [{ numero, monto, vence, estado }] }.
 */
export function cuadroPago({ venta, cuentas = /** @type {any[]} */ ([]), tarifaMes = /** @type {number | null} */ (null), cobros = /** @type {any[]} */ ([]), cuotas = /** @type {any[]} */ ([]), formato }) {
  const { usd, fecha } = formato;
  const agencia = venta.producto === 'plan_agencia';
  const meses = venta.meses == null ? null : Number(venta.meses);
  const plazo = venta.plazo ? `${venta.plazo}${meses ? ` (${meses} ${meses === 1 ? 'mes' : 'meses'})` : ''}` : null;
  const plan = [agencia ? 'Plan Agencia' : 'Cuenta individual', MODALIDAD[venta.modalidad] ?? venta.modalidad, plazo].filter(Boolean).join(' · ');

  const nivel = agencia
    ? [venta.nivel_agencia || 'Sin nivel', `${cuentas.length} ${cuentas.length === 1 ? 'cuenta' : 'cuentas'}`,
      Number(venta.descuento_pct) > 0 ? `${Number(venta.descuento_pct)}% de descuento` : null].filter(Boolean).join(' · ')
    : (venta.rango_facturacion ? `Facturación ${venta.rango_facturacion}` : 'Precio custom (sin tramo)');
  const detalleCuentas = cuentas.map((c) => `${c.nombre_cuenta} · ${c.rango_facturacion}${c.tarifa_mes != null ? ` · ${usd(c.tarifa_mes)} / mes` : ''}`);

  // Cómo se armó el precio (misma cuenta que hace la base: tarifa × meses × (1 + interés) × (1 − descuento); Mensual: tarifa + fee)
  const precio = [];
  const tarifaTotal = agencia ? (cuentas.some((c) => c.tarifa_mes == null) ? null : cuentas.reduce((s, c) => s + Number(c.tarifa_mes), 0)) : (tarifaMes == null ? null : Number(tarifaMes));
  const interes = Number(venta.interes_pct) > 0 ? Number(venta.interes_pct) : 0;
  const desc = agencia && Number(venta.descuento_pct) > 0 ? Number(venta.descuento_pct) : 0;
  if (venta.modalidad === 'fundador' && tarifaTotal != null && meses) {
    const base = redondear(tarifaTotal * meses);
    precio.push([`${usd(tarifaTotal)} por mes × ${meses} meses`, usd(base)]);
    let corriente = base;
    if (interes) { const m = redondear(base * interes / 100); precio.push([`Interés por cuotas ${interes}%`, `+ ${usd(m)}`]); corriente = redondear(corriente + m); }
    if (desc) { const m = redondear(corriente * desc / 100); precio.push([`Descuento de agencia ${desc}%`, `− ${usd(m)}`]); }
  } else if (venta.modalidad === 'mensual' && tarifaTotal != null) {
    precio.push([`Tarifa del mes`, usd(tarifaTotal)]);
    if (venta.fee_implementacion != null) precio.push([`Fee de implementación`, `+ ${usd(venta.fee_implementacion)}`]);
  } else if (venta.fee_implementacion != null) {
    precio.push([`Fee de implementación`, usd(venta.fee_implementacion)]);
  }
  precio.push(['Precio final', usd(venta.precio_final)]);
  const esperado = venta.precio_esperado == null ? null : Number(venta.precio_esperado);
  const diferencia = esperado != null && Math.abs(esperado - Number(venta.precio_final)) > 0.01
    ? `El precio esperado era ${usd(esperado)}: la venta quedó "a verificar".` : null;

  const primero = [...cobros].sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0))[0];
  const hoy = primero ? [
    ['Pagó el día de la carga', `${usd(primero.monto)}${primero.es_sena ? ' (seña)' : ''}`],
    ['Medio de pago', primero.medio || '—'],
  ] : [];

  const lista = [...cuotas].sort((a, b) => a.numero - b.numero).map((c) => ({
    numero: c.numero, monto: usd(c.monto), vence: fecha(c.vencimiento),
    estado: c.pagada ? 'Pagada' : Number(c.cobrado) > 0 ? 'Parcial' : 'Pendiente',
  }));
  return { plan, tier: nivel, cuentas: detalleCuentas, precio, diferencia, hoy, cuotas: lista };
}
