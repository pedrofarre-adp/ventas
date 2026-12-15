// Ayudas de pantalla.
import { esc, mensajeError } from './util.js';

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

let temporizador;
/** Mensaje arriba de la pantalla. tipo: 'ok' | 'error' | 'aviso'. */
export function aviso(texto, tipo = 'ok') {
  const caja = $('#aviso');
  caja.className = `aviso ${tipo}`;
  caja.textContent = texto;
  caja.hidden = false;
  clearTimeout(temporizador);
  if (tipo !== 'error') temporizador = setTimeout(() => (caja.hidden = true), 6000);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function errorVisible(e) {
  console.error(e);
  aviso(mensajeError(e), 'error');
}

export function cerrarAviso() {
  $('#aviso').hidden = true;
}

/** Ejecuta una acción deshabilitando el botón mientras trabaja, y muestra el error si falla. */
export async function conBoton(boton, accion) {
  const texto = boton.textContent;
  boton.disabled = true;
  boton.textContent = 'Guardando…';
  try {
    return await accion();
  } catch (e) {
    errorVisible(e);
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Opciones <option> de una lista de [valor, texto]. */
export function opciones(lista, elegido = '') {
  return lista.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(elegido) ? ' selected' : ''}>${esc(t)}</option>`).join('');
}

export function insignia(texto, clase = '') {
  return `<span class="insignia ${clase}">${esc(texto)}</span>`;
}

export const ESTADOS = { activa: ['Activa', ''], pagada: ['Pagada', 'ok'], caida: ['Caída', 'mal'], reembolsada: ['Reembolsada', 'aviso'] };
export const MEDIOS = ['Stripe', 'Transferencia USD', 'Transferencia USDT', 'Paypal'];
