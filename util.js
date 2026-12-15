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
