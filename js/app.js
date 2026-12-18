// Arranque: sesión, menú y router por hash (#/cargar, #/cargar?venta=3, #/venta?id=3, …).
import { iniciarSesion, entrarConGoogle, salir, estado, esAdmin } from './api.js';
import { $, aviso, errorVisible, cerrarAviso } from './ui.js';
import { esc } from './util.js';
import { cargar } from './pantallas/cargar.js';
import { misVentas, detalleVenta } from './pantallas/mis-ventas.js';
import { cobranza } from './pantallas/cobranza.js';
import { verificar } from './pantallas/verificar.js';
import { actividad } from './pantallas/actividad.js';

const RUTAS = {
  '/cargar': { texto: 'Cargar', f: cargar },
  '/mis-ventas': { texto: 'Ventas', f: misVentas },
  '/cobranza': { texto: 'Cobranza', f: cobranza },
  '/verificar': { texto: 'Verificar', f: verificar, admin: true },
  '/actividad': { texto: 'Actividad', f: actividad, admin: true },
  '/venta': { f: detalleVenta },
  // Direcciones viejas (antes del plan 007): llevan a "Cargar".
  '/nueva-venta': { f: cargar },
  '/cobro': { f: cargar },
};

function ruta() {
  const h = window.location.hash.replace(/^#/, '') || '/cargar';
  const [path, q = ''] = h.split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(q)) };
}

async function pintar() {
  const { path, params } = ruta();
  const r = RUTAS[path] ?? RUTAS['/cargar'];
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('activa', a.getAttribute('href') === '#' + path));
  cerrarAviso();
  const app = $('#app');
  try {
    if (r.admin && !esAdmin()) { app.innerHTML = '<p>Esta pantalla es solo para Pedro y Lucas.</p>'; return; }
    await r.f(app, params);
  } catch (e) { errorVisible(e); }
}

function menu() {
  const nav = $('#nav');
  nav.hidden = false;
  nav.innerHTML = Object.entries(RUTAS).filter(([, r]) => r.texto && (!r.admin || esAdmin()))
    .map(([p, r]) => `<a href="#${p}">${esc(r.texto)}</a>`).join('');
  // Tocar la pantalla en la que ya estás la empieza de nuevo (si no, el navegador no avisa ningún cambio).
  nav.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.getAttribute('href') === window.location.hash) { e.preventDefault(); pintar(); }
  });
  $('#quien').innerHTML = `${esc(estado.persona.nombre)} <button type="button" id="salir" class="chico">Salir</button>`;
  $('#salir').addEventListener('click', async () => { await salir(); window.location.hash = ''; window.location.reload(); });
}

async function main() {
  let r;
  try { r = await iniciarSesion(); } catch (e) { errorVisible(e); return; }
  const app = $('#app');
  if (r === 'sin_sesion') {
    app.innerHTML = `<div class="centro tarjeta"><h1>Ventas AdPulze</h1><p>Entrá con tu cuenta @adpulze.io.</p>
      <button type="button" class="principal" id="entrar">Entrar con Google</button></div>`;
    $('#entrar').addEventListener('click', () => entrarConGoogle());
    return;
  }
  if (r === 'no_autorizado') {
    app.innerHTML = `<div class="centro tarjeta"><h1>Sin acceso</h1><p>Tu mail (${esc(estado.sesion.user.email)}) no está en la lista del equipo.
      Pedile a Pedro que te agregue.</p><button type="button" id="salir2">Salir</button></div>`;
    $('#salir2').addEventListener('click', async () => { await salir(); window.location.reload(); });
    return;
  }
  menu();
  window.addEventListener('hashchange', pintar);
  await pintar();
}
main();
