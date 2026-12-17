// Funciones puras (sin pantalla ni red) del formulario de ventas. Tienen pruebas en app/web/test/util.test.mjs.

/** "12.34" → 1234 (centavos enteros, para no arrastrar errores de decimales). */
export function aCentavos(x) {
  const n = typeof x === 'number' ? x : parseFloat(String(x ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function deCentavos(c) {
  return Math.round(c) / 100;
}

/** Suma n días a una fecha 'AAAA-MM-DD' (sin usar la hora local, para que no salte de día). */
export function sumarDias(iso, dias) {
  const [a, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
}

/** Fecha de hoy en Argentina, 'AAAA-MM-DD'. */
export function hoyAR(ahora = new Date()) {
  return ahora.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

/**
 * Propone el calendario de cuotas: partes iguales, la primera en la fecha de venta y las demás cada 30 días.
 * Los centavos que sobran van a la última cuota. La suma siempre da exactamente el total.
 */
export function repartirCuotas(total, n, desde, cada = 30) {
  const cents = aCentavos(total);
  if (!(n >= 1) || cents <= 0) return [];
  const base = Math.floor(cents / n);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = i === n - 1 ? cents - base * (n - 1) : base;
    out.push({ monto: deCentavos(c), vencimiento: sumarDias(desde, cada * i) });
  }
  return out;
}

/**
 * Plan de cuotas de una venta nueva a partir de lo que pagó hoy (plan 007, R3 y R4). n incluye la cuota de hoy.
 * - Sin seña: la cuota 1 es lo que pagó hoy, con fecha de hoy; el resto del precio se reparte en las n-1 cuotas
 *   que siguen, cada 30 días desde hoy. Con 1 sola cuota, la cuota es el precio entero.
 * - Con seña: el precio entero se reparte en n cuotas desde la fecha en que paga el resto de la 1ª cuota.
 * Devuelve [] si todavía no se puede calcular (falta el precio, la fecha del resto, o lo de hoy no cierra).
 */

/**
 * Plan 010: cuántas cuotas se pueden elegir. Plan Agencia y precio custom: de 1 a 12 (las agencias suelen
 * comprometerse a un plazo y pagar mes a mes). Cuenta individual Fundador o Mensual: de 1 a 3. La base exige lo mismo.
 */
export function cuotasPermitidas({ producto, modalidad }) {
  if (modalidad === 'custom' || producto === 'plan_agencia') return Array.from({ length: 12 }, (_, i) => i + 1);
  return [1, 2, 3];
}

/** Desde 2 cuotas, la fecha de la próxima cuota la elige el closer (no se calcula sola). */
export const pideFechaProxima = (n) => n >= 2;

/** Con más de 2 cuotas se pregunta cada cuánto se pactó el pago, porque no siempre es mensual (plan 010). */
export const pideRecurrencia = (n) => n > 2;

/** Lo que se propone por defecto: una cuota cada 4 semanas. */
export const RECURRENCIA_POR_DEFECTO = { cada: 4, unidad: 'semanas' };

/** Días entre cuotas según lo pactado: {cada: 4, unidad: 'semanas'} → 28; {cada: 30, unidad: 'dias'} → 30. 0 si no es válido. */
export function diasDeRecurrencia({ cada, unidad } = {}) {
  const n = Number(cada);
  if (!Number.isFinite(n) || n < 1 || n > 365) return 0;
  const dias = Math.round(n * (unidad === 'semanas' ? 7 : 1));
  return dias >= 1 && dias <= 365 ? dias : 0;
}

export function planCuotas({ precio, n, pagoHoy, esSena, fechaResto, fechaProxima = '', hoy, cada = 30 }) {
  const total = aCentavos(precio);
  const hoyC = aCentavos(pagoHoy);
  if (!(n >= 1) || total <= 0) return [];
  if (esSena) return fechaResto ? repartirCuotas(precio, n, fechaResto, cada) : [];
  if (n === 1) return [{ monto: deCentavos(total), vencimiento: hoy }];
  if (hoyC <= 0 || hoyC >= total) return [];
  if (!fechaProxima) return [];            // desde 2 cuotas, la fecha de la próxima la elige el closer (plan 008)
  if (!(cada >= 1)) return [];             // con más de 2 cuotas, cada cuánto se repite lo elige el closer (plan 010)
  const desde = fechaProxima;
  return [{ monto: deCentavos(hoyC), vencimiento: hoy }, ...repartirCuotas(deCentavos(total - hoyC), n - 1, desde, cada)];
}

/** Lo que se le sugiere al closer como "pagó hoy" sin seña: la 1ª de n partes iguales (822 en 2 → 411). */
export function sugerirPagoHoy(precio, n) {
  return repartirCuotas(precio, n, '2000-01-01')[0]?.monto ?? '';
}

/**
 * Qué falta o no cierra en lo que pagó hoy y el plan de cuotas (las mismas reglas que exige la base).
 * Devuelve una lista de textos para el closer; vacía si está todo bien.
 */
export function problemasPagoHoy({ precio, pagoHoy, esSena, fechaResto, fechaProxima = '', nCuotas = 1, hoy, cuotas, recurrencia = RECURRENCIA_POR_DEFECTO }) {
  const p = [];
  const total = aCentavos(precio);
  const hoyC = aCentavos(pagoHoy);
  if (hoyC <= 0) p.push('Falta cuánto pagó hoy.');
  if (esSena && !fechaResto) p.push('Falta la fecha en que paga el resto de la 1ª cuota.');
  if (esSena && fechaResto && fechaResto <= hoy) p.push('La fecha del resto de la 1ª cuota tiene que ser después de hoy.');
  if (!esSena && pideFechaProxima(nCuotas) && hoyC > 0 && hoyC < total) {
    if (!fechaProxima) p.push('Falta la fecha de la próxima cuota.');
    else if (fechaProxima <= hoy) p.push('La fecha de la próxima cuota tiene que ser después de hoy.');
  }
  if (pideRecurrencia(nCuotas) && !diasDeRecurrencia(recurrencia)) {
    p.push('Falta cada cuánto paga las cuotas (entre 1 día y 1 año).');
  }
  if (!cuotas.length) return p;
  if (cuotas.some((c) => aCentavos(c.monto) <= 0 || !c.vencimiento)) { p.push('Todas las cuotas necesitan monto y fecha.'); return p; }
  if (total > 0 && sumaCentavos(cuotas) !== total) p.push('Las cuotas no suman el precio final.');
  const c1 = aCentavos(cuotas[0].monto);
  if (hoyC > 0 && esSena && hoyC >= c1) p.push('La seña tiene que ser menor que la 1ª cuota. Si pagó la cuota entera, no es seña: destildá "es una seña".');
  if (hoyC > 0 && !esSena && hoyC !== c1) p.push('Lo que pagó hoy tiene que ser la 1ª cuota completa. Si es solo una parte, marcalo como seña.');
  if (!esSena && cuotas[0].vencimiento !== hoy) p.push('Si pagó la 1ª cuota hoy, la 1ª cuota vence hoy.');
  if (esSena && cuotas[0].vencimiento <= hoy) p.push('Con seña, la 1ª cuota vence el día que paga el resto (después de hoy).');
  return p;
}

/** "V-0042", "v-42" o "v42" → "V-0042"; cualquier otra cosa → null. */
export function normalizarCodigo(s) {
  const m = String(s ?? '').trim().match(/^v-?\s*(\d{1,6})$/i);
  return m ? 'V-' + m[1].padStart(4, '0') : null;
}

/** Mail en minúsculas y sin espacios (como lo guarda la base). '' si no parece un mail. */
export function normalizarMail(s) {
  const m = String(s ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m) ? m : '';
}

export function sumaCentavos(cuotas) {
  return cuotas.reduce((s, c) => s + aCentavos(c.monto), 0);
}

/** 1234.5 → "$1.234,50" (formato argentino, en dólares). */
export function usd(x) {
  if (x === null || x === undefined || x === '') return '—';
  const n = Number(x);
  return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

/** '2026-12-15' → '15/12/2026'. */
export function fechaCorta(iso) {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** Texto seguro para meter en HTML. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Saca los caracteres que rompen un filtro de búsqueda de PostgREST (, ( ) * % y comodines). */
export function limpiarBusqueda(s) {
  return String(s ?? '').replace(/[,()*%\\:]/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Tamaño final de una imagen: el lado mayor no pasa de `max` px. */
export function escalar(ancho, alto, max = 1600) {
  const k = Math.min(1, max / Math.max(ancho, alto));
  return { ancho: Math.round(ancho * k), alto: Math.round(alto * k) };
}

/** Traduce un error de la base o de la red a algo que se entienda. */
export function mensajeError(e) {
  const msg = (e && (e.message || e.error_description)) || String(e);
  if (e && (e.code === '42501' || /row-level security|permission denied/i.test(msg))) {
    return 'No tenés permiso para hacer esto (por ejemplo, cargar algo a nombre de otro closer).';
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'No hay conexión con el servidor. Probá de nuevo en un rato.';
  return msg;
}

// ---------------------------------------------------------------- Cobranza, pestaña "Próximas" (plan 008, P5)

/** Meses ('AAAA-MM') que tienen cuotas, de menor a mayor. */
export function mesesDeCuotas(filas) {
  return [...new Set(filas.map((f) => String(f.vencimiento).slice(0, 7)))].sort();
}

/** 'AAAA-MM' → 'diciembre 2026'. */
export function nombreMes(ym) {
  const [a, m] = ym.split('-').map(Number);
  const n = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][m - 1];
  return `${n} ${a}`;
}

/** Cuotas que todavía no vencieron (vencimiento >= hoy), filtradas por mes ('AAAA-MM') y closer (mail); '' = todos. Más cercanas primero. */
export function filtrarProximas(filas, { hoy, mes = '', closer = '' }) {
  return filas
    .filter((f) => f.vencimiento >= hoy && (!mes || String(f.vencimiento).slice(0, 7) === mes) && (!closer || f.closer_mail === closer))
    .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento) || a.codigo.localeCompare(b.codigo) || a.numero - b.numero);
}

/** Lo que falta cobrar en total (en centavos enteros, sin errores de decimales). */
export function totalPendiente(filas) {
  return filas.reduce((s, f) => s + aCentavos(f.pendiente), 0) / 100;
}

/** Total a cobrar por mes: [{ mes: '2027-01', cuotas: 3, total: 411 }, …] de menor a mayor. */
export function totalesPorMes(filas) {
  const por = new Map();
  for (const f of filas) {
    const m = String(f.vencimiento).slice(0, 7);
    const x = por.get(m) ?? { mes: m, cuotas: 0, cents: 0 };
    x.cuotas += 1; x.cents += aCentavos(f.pendiente); por.set(m, x);
  }
  return [...por.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((x) => ({ mes: x.mes, cuotas: x.cuotas, total: x.cents / 100 }));
}

// ---------------------------------------------------------------- Correcciones de datos (plan 009)

/** Horas que le quedan al closer para corregir directo (0 si ya pasó el plazo). */
export function horasRestantes(creadoEn, ahora = Date.now(), limite = 12) {
  return Math.max(0, limite - (ahora - new Date(creadoEn).getTime()) / 3600000);
}

/** "Quedan 3 h 20 min" / "Quedan 45 min". */
export function textoRestante(h) {
  const min = Math.round(h * 60);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

/** De lo que escribió el closer, deja solo lo que cambió respecto de lo guardado. Números y fechas se comparan como valores. */
export function cambiosDeCorreccion(actual, nuevo) {
  const out = {};
  for (const [k, v] of Object.entries(nuevo)) {
    const a = actual[k];
    const n = typeof v === 'string' ? v.trim() : v;
    if (/(monto|precio_final|interes_pct|fee_implementacion|cantidad_cuotas)$/.test(k)) {
      if (n === '' || n == null) { if (a != null && a !== '' && (k === 'interes_pct' || k === 'fee_implementacion')) out[k] = ''; continue; }
      if (aCentavos(n) !== aCentavos(a ?? 0)) out[k] = Number(n);
    } else if ((n ?? '') !== (a ?? '')) out[k] = n;
  }
  return out;
}
