// Textos del historial de una venta y de la pantalla "Actividad" (plan 012). Funciones puras: sin red ni pantalla.
// Devuelven texto SIN HTML; quien arma la pantalla escapa con esc(). Pruebas en app/web/test/historial.test.mjs.
import { usd, fechaCorta } from './util.js';

export const ETIQUETAS_CAMPOS = {
  precio_final: 'Precio final', cantidad_cuotas: 'Cantidad de cuotas', estado: 'Estado', notas: 'Notas de la carga',
  closer_mail: 'Closer', a_verificar: 'A verificar', interes_pct: 'Interés %', fee_implementacion: 'Fee de implementación',
  plazo: 'Plazo', meses: 'Meses', rango_facturacion: 'Facturación', monto: 'Monto', vencimiento: 'Vencimiento', fecha: 'Fecha',
  medio: 'Medio de pago', nota: 'Nota', nombre: 'Nombre', mail: 'Mail', telefono: 'Teléfono', valor: 'Valor', rol: 'Rol',
  activo: 'Activo', fundador_mes: 'Tarifa Fundador por mes', mensual_mes: 'Tarifa Mensual',
};
const MONTOS = new Set(['precio_final', 'monto', 'fee_implementacion', 'fundador_mes', 'mensual_mes']);
const ESTADOS = { activa: 'activa', caida: 'caída', reembolsada: 'reembolsada' };
const PRODUCTOS = { cuenta_individual: 'Cuenta individual', plan_agencia: 'Plan Agencia' };
const MODALIDADES = { fundador: 'Fundador', mensual: 'Mensual', custom: 'Precio custom' };
const TIPOS_NOVEDAD = { pago: 'Pagó', cambio_fecha: 'Cambia la fecha', sin_contacto: 'No se pudo contactar', no_sigue: 'No quiere seguir pagando' };
const TABLAS = { cuotas: 'cuota', cobros: 'cobro', cobro_cuotas: 'reparto de cobro', novedades_cuota: 'novedad', notas_venta: 'nota',
  venta_cuentas: 'cuenta', reembolsos: 'reembolso', ventas: 'venta', clientes: 'cliente', tarifas: 'tarifa', config_ventas: 'ajuste',
  niveles_agencia: 'nivel de Agencia', personas_equipo: 'persona del equipo' };

export const etiquetaCampo = (c) => ETIQUETAS_CAMPOS[c] ?? c;

/** Valor de un campo para mostrar: fechas dd/mm/aaaa, sí/no, montos con $, estados en castellano. */
export function valorCampo(campo, valor) {
  if (valor === null || valor === undefined || valor === '') return '(vacío)';
  const s = String(valor);
  if (campo === 'estado') return ESTADOS[s] ?? s;
  if (s === 'true') return 'sí';
  if (s === 'false') return 'no';
  if (MONTOS.has(campo) && s !== '' && Number.isFinite(Number(s))) return usd(s);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return fechaCorta(s);
  return s;
}

/** '2026-12-15T13:05:00Z' → '15/12/2026 10:05' (hora de Argentina). */
export function fechaHoraAR(iso) {
  if (!iso) return '—';
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return '—';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(f).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

const cuotasTexto = (n) => (Array.isArray(n) && n.length ? ` · ${n.length > 1 ? 'cuotas' : 'cuota'} ${n.join(', ')}` : '');
const sinPunto = (m) => String(m ?? '').replace(/^Corrección:\s*/, '');

/** Quién hizo el movimiento: nombre, o el mail si no hay nombre. */
export const nombreDe = (ev) => ev.quien_nombre || ev.quien || 'El sistema';

/** Una sola línea por cambio de campo: "Precio final $411 → $822". */
function lineaCambio(c) {
  const parte = c.tabla && c.tabla !== 'ventas' && TABLAS[c.tabla] ? `${c.tabla === 'cuotas' && c.numero ? `Cuota ${c.numero}: ` : `${TABLAS[c.tabla][0].toUpperCase()}${TABLAS[c.tabla].slice(1)}: `}` : '';
  return `${parte}${etiquetaCampo(c.campo)} ${valorCampo(c.campo, c.antes)} → ${valorCampo(c.campo, c.despues)}`;
}

function filaTexto(d) {
  const f = d.fila || {};
  if (d.tabla === 'cuotas') return `la cuota ${d.numero ?? f.numero ?? ''} (${usd(f.monto)}${f.vencimiento ? `, vencía ${fechaCorta(f.vencimiento)}` : ''})`.replace('  ', ' ');
  if (d.tabla === 'ventas') return `la venta ${f.codigo ?? ''}`.trim();
  if (d.tabla === 'cobros') return `el cobro de ${usd(f.monto)}`;
  if (d.tabla === 'novedades_cuota') return 'una novedad';
  return `${TABLAS[d.tabla] ? `un registro de ${TABLAS[d.tabla]}` : 'un registro'}`;
}

/** { titulo, lineas, motivo } de un movimiento. Un tipo desconocido da un texto genérico y nunca falla. */
export function textoMovimiento(ev) {
  const q = nombreDe(ev);
  const d = ev.datos || {};
  try {
    switch (ev.tipo) {
      case 'venta_cargada': {
        const que = [PRODUCTOS[d.producto] ?? d.producto, MODALIDADES[d.modalidad] ?? d.modalidad, d.plazo].filter(Boolean).join(' ');
        const plata = d.precio_final != null ? ` · ${usd(d.precio_final)} en ${d.cantidad_cuotas} ${Number(d.cantidad_cuotas) === 1 ? 'cuota' : 'cuotas'}` : '';
        return { titulo: d.migrada ? `${q} cargó la venta (migrada del tracker anterior)` : `${q} cargó la venta`, lineas: [`${que}${plata}`], motivo: null };
      }
      case 'cobro_cargado':
        return { titulo: `${q} cargó un cobro de ${usd(d.monto)}${d.medio ? ` (${d.medio})` : ''}${d.es_sena ? ' · seña' : ''}${cuotasTexto(d.cuotas)}`, lineas: [], motivo: null };
      case 'cobro_verificado':
        return { titulo: `${q} ${d.verificacion === 'rechazado' ? 'rechazó' : 'aprobó'} el cobro de ${usd(d.monto)}`, lineas: [], motivo: d.motivo || null };
      case 'novedad':
        return { titulo: `${q} cargó una novedad en la cuota ${d.numero}: ${TIPOS_NOVEDAD[d.tipo] ?? d.tipo}`,
          lineas: d.fecha_propuesta ? [`Fecha propuesta: ${fechaCorta(d.fecha_propuesta)}`] : [], motivo: d.nota || null };
      case 'novedad_resuelta':
        return { titulo: `${q} ${d.estado === 'rechazada' ? 'rechazó' : 'aprobó'} la novedad de la cuota ${d.numero} (${TIPOS_NOVEDAD[d.tipo] ?? d.tipo})`, lineas: [], motivo: null };
      case 'correccion_pedida': {
        const cam = Object.entries(d.cambios || {}).map(([k, v]) => `${ETIQUETAS_CAMPOS[k] ?? k.replace(/^cliente_/, 'cliente ')}: ${v === '' ? '(vacío)' : v}`);
        return { titulo: `${q} pidió una corrección${d.estado === 'pendiente' ? ' (esperando a Pedro)' : ''}`, lineas: cam, motivo: d.motivo || null };
      }
      case 'correccion_resuelta':
        return { titulo: `${q} ${d.estado === 'rechazada' ? 'rechazó' : 'aprobó'} la corrección pedida`, lineas: [], motivo: d.nota || null };
      case 'nota':
        return { titulo: `${q} anotó`, lineas: [d.texto ?? ''], motivo: null };
      case 'reembolso':
        return { titulo: `${q} registró un reembolso de ${usd(d.monto)}${d.fecha ? ` (${fechaCorta(d.fecha)})` : ''}`, lineas: d.culpa_closer ? ['Por culpa del closer'] : [], motivo: d.motivo || null };
      case 'cambio': {
        const cs = d.cambios || [];
        const caida = cs.length === 1 && cs[0].campo === 'estado' && cs[0].despues === 'caida';
        if (caida) return { titulo: `${q} marcó la venta como caída`, lineas: [], motivo: sinPunto(d.motivo) || null };
        return { titulo: `${q} corrigió`, lineas: cs.map(lineaCambio), motivo: sinPunto(d.motivo) || null };
      }
      case 'borrado':
        return { titulo: `${q} borró ${filaTexto(d)}`, lineas: [], motivo: sinPunto(d.motivo) || null };
      case 'alta':
        return { titulo: `${q} agregó ${d.tabla === 'cuotas' ? `la cuota ${d.numero ?? d.fila?.numero ?? ''} (${usd(d.fila?.monto)}${d.fila?.vencimiento ? `, vence ${fechaCorta(d.fila.vencimiento)}` : ''})` : (TABLAS[d.tabla] ? `un registro de ${TABLAS[d.tabla]}` : 'un registro')}`,
          lineas: [], motivo: sinPunto(d.motivo) || null };
      default:
        return { titulo: `Movimiento: ${ev.tipo}`, lineas: [], motivo: null };
    }
  } catch {
    return { titulo: `Movimiento: ${ev.tipo}`, lineas: [], motivo: null };
  }
}
