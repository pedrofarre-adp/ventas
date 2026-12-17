// Página de gracias al guardar una venta (plan 008, P2 y P3): felicita al closer con una gráfica que sube.
// Sobria: fondo claro y los colores del sistema. Respeta "reducir movimiento". Los botones están desde el primer momento.
import { sb } from '../api.js';
import { $ } from '../ui.js';
import { esc, usd, hoyAR } from '../util.js';

const CURVA = 'M0,250 L60,236 L110,242 L170,208 L220,216 L280,176 L330,184 L390,138 L440,146 L500,92 L560,60 L590,34';

/** Cuántas ventas lleva el closer en el mes (incluida la recién cargada). null si no se pudo saber. */
async function ventasDelMes(closerMail) {
  try {
    const desde = hoyAR().slice(0, 7) + '-01';
    const { count, error } = await sb.from('ventas').select('id', { count: 'exact', head: true })
      .eq('closer_mail', closerMail).eq('tipo', 'nueva').gte('vendida_en', desde);
    return error ? null : count;
  } catch { return null; }
}

/**
 * Dibuja la página en `caja`.
 * r: lo que devuelve crear_venta. info: { cliente, total, pagoHoy, esSena, closerNombre, closerMail }.
 * acciones: { alOtra() } — el botón "Ver la venta" es un enlace al detalle.
 */
export async function paginaGracias(caja, r, info, acciones) {
  const primerNombre = esc(String(info.closerNombre || '').trim().split(/\s+/)[0] || '');
  caja.hidden = false;
  caja.innerHTML = `
  <section class="tarjeta exito gracias" role="status">
    <h1 class="g-titulo">¡Felicitaciones${primerNombre ? ', ' + primerNombre : ''}!</h1>
    <p class="g-sub">Vendiste y cargaste la venta <b id="codigo-venta">${esc(r.codigo)}</b>.</p>
    <div class="g-grafica">
      <svg viewBox="0 0 600 280" aria-hidden="true">
        <defs>
          <linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#F43900" stop-opacity="0.28"/><stop offset="100%" stop-color="#F43900" stop-opacity="0"/>
          </linearGradient>
          <clipPath id="gClip"><rect class="g-clip" x="0" y="0" width="0" height="280"/></clipPath>
        </defs>
        <g class="g-rejilla"><line x1="0" y1="56" x2="600" y2="56"/><line x1="0" y1="112" x2="600" y2="112"/><line x1="0" y1="168" x2="600" y2="168"/><line x1="0" y1="224" x2="600" y2="224"/></g>
        <path class="g-area" clip-path="url(#gClip)" d="${CURVA} L590,280 L0,280 Z"/>
        <path class="g-linea" d="${CURVA}"/>
      </svg>
      <div class="g-punto"><span class="g-aro"></span></div>
      <div class="g-pildora">+1 venta</div>
      <div class="g-confeti"></div>
    </div>
    <p class="g-mes" id="gracias-mes" aria-live="polite">&nbsp;</p>
    <div class="g-detalle">
      <div><small>Cliente</small><b>${esc(info.cliente)}</b></div>
      <div><small>Cash collected</small><b>${usd(info.pagoHoy)}${info.esSena ? ' (seña)' : ''}</b></div>
      <div><small>Total de la venta</small><b>${usd(info.total)}</b></div>
    </div>
    ${r.a_verificar ? `<p class="aviso-inline">Quedó marcada “a verificar”: ${esc(r.motivo_a_verificar)}. Pedro o Lucas la van a revisar.</p>` : ''}
    ${r.nivel_agencia ? `<p>Nivel de agencia: <b>${esc(r.nivel_agencia)}</b> (${r.descuento_pct}% de descuento).</p>` : ''}
    <p class="g-botones"><a class="boton secundario" id="ver-venta" href="#/venta?id=${r.id}">Ver la venta</a>
      <button type="button" class="principal" id="cargar-otra">Cargar otra venta</button></p>
  </section>`;
  $('#cargar-otra', caja).addEventListener('click', () => acciones.alOtra());

  const raiz = $('.gracias', caja);
  const linea = $('.g-linea', raiz), clip = $('.g-clip', raiz), punto = $('.g-punto', raiz), pildora = $('.g-pildora', raiz), confeti = $('.g-confeti', raiz);
  const largo = linea.getTotalLength();
  const ponerPunto = (pt) => { punto.style.left = (pt.x / 600 * 100) + '%'; punto.style.top = (pt.y / 280 * 100) + '%'; };
  const terminar = () => {
    linea.style.strokeDasharray = 'none'; clip.setAttribute('width', 600);
    ponerPunto(linea.getPointAtLength(largo)); punto.style.opacity = 1; punto.classList.add('listo'); pildora.classList.add('visible');
  };
  const confetiYa = () => {
    const fin = linea.getPointAtLength(largo);
    ['#F43900', '#1d4ed8', '#0f172a'].forEach((color, c) => {
      for (let i = 0; i < 10; i++) {
        const b = document.createElement('span');
        b.className = 'g-trozo'; b.style.left = (fin.x / 600 * 100) + '%'; b.style.top = (fin.y / 280 * 100) + '%'; b.style.background = color;
        if ((i + c) % 2) b.style.borderRadius = '50%';
        confeti.appendChild(b);
        const ang = Math.random() * Math.PI * 2, dist = 50 + Math.random() * 110;
        b.animate?.([{ transform: 'translate(0,0) rotate(0)', opacity: 1 },
          { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist - 30 + 80}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }],
        { duration: 1100 + Math.random() * 600, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
      }
    });
  };

  // El conteo del mes llega mientras corre la gráfica; se muestra cuando termina.
  const conteo = ventasDelMes(info.closerMail);
  const mostrarMes = async () => {
    const n = await conteo;
    $('#gracias-mes', raiz).textContent = n ? (n === 1 ? 'Es tu primera venta del mes. ¡Bien arrancado!' : `Es tu venta número ${n} del mes. A seguir empujando.`) : 'A seguir empujando.';
    $('#gracias-mes', raiz).classList.add('visible');
  };

  const sinMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (sinMovimiento) { terminar(); await mostrarMes(); return; }
  linea.style.strokeDasharray = largo; linea.style.strokeDashoffset = largo;
  const DURACION = 2200; let t0 = null;
  const suave = (p) => (p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  punto.style.opacity = 1;
  const cuadro = (ts) => {
    if (!raiz.isConnected) return;               // si el closer ya siguió, se corta
    if (t0 === null) t0 = ts;
    const p = Math.min((ts - t0) / DURACION, 1), e = suave(p);
    linea.style.strokeDashoffset = largo * (1 - e);
    const pt = linea.getPointAtLength(largo * e);
    clip.setAttribute('width', pt.x); ponerPunto(pt);
    if (p < 1) requestAnimationFrame(cuadro);
    else { terminar(); confetiYa(); mostrarMes(); }
  };
  requestAnimationFrame(cuadro);
}
