// Pantalla "Verificar" (solo admin): cobros por verificar, ventas "a verificar", cambios de fecha por aprobar
// y una corrección de datos con motivo (queda registrada en correcciones).
import { sb, datos, miMail, urlComprobante } from '../api.js';
import { $, $$, aviso, conBoton, errorVisible, insignia, opciones } from '../ui.js';
import { esc, usd } from '../util.js';
import { resumenCambios } from './correccion.js';

const TITULOS = { cobro: 'Cobro por verificar', venta: 'Venta marcada “a verificar”', cambio_fecha: 'Cambio de fecha por aprobar' };

// Campos que se pueden corregir desde acá. Los montos de cuotas y el precio final no están: mover plata entre
// cuotas necesita cambiar varias filas a la vez y se hace con Claude/SQL, no desde esta pantalla.
const CORREGIBLES = {
  clientes: { etiqueta: 'Cliente', campos: { nombre: 'Nombre', mail: 'Mail', telefono: 'Teléfono' } },
  ventas: { etiqueta: 'Venta', campos: { notas: 'Notas', closer_mail: 'Closer (mail)', estado: 'Estado (activa, caida, reembolsada)', a_verificar: 'A verificar (true/false)' } },
  cuotas: { etiqueta: 'Cuota', campos: { vencimiento: 'Vencimiento (AAAA-MM-DD)' } },
  cobros: { etiqueta: 'Cobro', campos: { fecha: 'Fecha (AAAA-MM-DD)', medio: 'Medio de pago', nota: 'Nota' } },
};

export async function verificar(raiz) {
  raiz.innerHTML = '<h1>Verificar</h1><div id="pendientes">Cargando…</div><div id="correcciones-closers"></div><div id="corregir"></div>';
  const cajaPend = $('#pendientes', raiz);
  // Si mientras se esperaba a la base el usuario se fue a otra pantalla (o esta se volvió a dibujar), no se sigue.
  const sigueEnPantalla = () => raiz.contains(cajaPend);
  const filas = await datos(sb.from('pendientes_verificar').select('*').order('cargado_en'));
  if (!sigueEnPantalla()) return;
  cajaPend.innerHTML = filas.length ? filas.map((f) => `
    <section class="tarjeta pendiente" data-tipo="${f.tipo}" data-id="${f.registro_id}">
      <h2>${esc(TITULOS[f.tipo])} · <b>${esc(f.codigo)}</b> · ${esc(f.cliente)}</h2>
      <p>Closer ${esc(f.closer_mail)} · ${usd(f.monto)} · ${esc(f.detalle || '')}</p>
      <div class="acciones">
        ${f.comprobante_path ? `<button type="button" class="secundario ver" data-ruta="${esc(f.comprobante_path)}">Ver comprobante</button>` : ''}
        <button type="button" class="principal aprobar">${f.tipo === 'venta' ? 'Marcar como revisada' : 'Aprobar'}</button>
        ${f.tipo === 'venta' ? '' : '<button type="button" class="peligro rechazar">Rechazar</button>'}
      </div>
      <div class="motivo" hidden><label>Motivo <input type="text" class="motivo-texto"></label>
        <button type="button" class="principal confirmar">Confirmar</button> <button type="button" class="secundario cancelar">Cancelar</button></div>
    </section>`).join('') : '<section class="tarjeta"><p id="sin-pendientes">No hay nada pendiente de verificar. 🎉</p></section>';

  $$('.pendiente').forEach((s) => {
    const tipo = s.dataset.tipo;
    const id = Number(s.dataset.id);
    let accion = null;
    const caja = $('.motivo', s);
    $('.ver', s)?.addEventListener('click', async (e) => {
      try { window.open(await urlComprobante(e.target.dataset.ruta), '_blank', 'noopener'); } catch (err) { errorVisible(err); }
    });
    const pedirMotivo = (a) => { accion = a; caja.hidden = false; $('.motivo-texto', s).focus(); };
    $('.aprobar', s).addEventListener('click', async (e) => {
      if (tipo === 'venta') return pedirMotivo('revisada');       // sacar la marca es una corrección: pide motivo
      await conBoton(e.target, () => resolver(tipo, id, 'aprobar', ''));
    });
    $('.rechazar', s)?.addEventListener('click', () => pedirMotivo('rechazar'));
    $('.cancelar', s).addEventListener('click', () => (caja.hidden = true));
    $('.confirmar', s).addEventListener('click', async (e) => {
      const motivo = $('.motivo-texto', s).value.trim();
      if (!motivo) return aviso('Escribí el motivo.', 'error');
      await conBoton(e.target, () => resolver(tipo, id, accion, motivo));
    });
  });

  async function resolver(tipo, id, accion, motivo) {
    if (tipo === 'cobro') {
      const cambios = accion === 'aprobar'
        ? { verificacion: 'aprobado', verificado_por: miMail(), verificado_en: new Date().toISOString() }
        : { verificacion: 'rechazado', verificado_por: miMail(), verificado_en: new Date().toISOString(), motivo_verificacion: motivo };
      await datos(sb.from('cobros').update(cambios).eq('id', id));
    } else if (tipo === 'cambio_fecha') {
      await datos(sb.from('novedades_cuota').update({ estado: accion === 'aprobar' ? 'aprobada' : 'rechazada', resuelta_por: miMail(), resuelta_en: new Date().toISOString() }).eq('id', id));
    } else {
      await datos(sb.from('ventas').update({ a_verificar: false, motivo_cambio: motivo }).eq('id', id));
    }
    aviso(accion === 'rechazar' ? 'Rechazado. Deja de contar y el tracker lo recalcula.' : 'Listo.');
    await verificar(raiz);
  }

  // ---------------------------------------------------------------- correcciones de los closers (plan 009)
  const cors = await datos(sb.from('correcciones_pedidas').select('*, ventas(codigo, clientes(nombre))')
    .or('estado.eq.pendiente,and(estado.eq.aplicada,visto.eq.false)').order('creada_en'));
  if (!sigueEnPantalla()) return;
  $('#correcciones-closers').innerHTML = cors.length ? cors.map((c) => `
    <section class="tarjeta corr" data-id="${c.id}" data-estado="${c.estado}">
      <h2>${c.estado === 'pendiente' ? 'Corrección pedida' : 'Corrección hecha'} · <b>${esc(c.ventas?.codigo || '')}</b> · ${esc(c.ventas?.clientes?.nombre || '')}</h2>
      <p>${esc(c.hecha_por)}${c.estado === 'pendiente' ? ' pide' : ' corrigió'}: ${esc(resumenCambios(c.cambios, c.antes))}</p>
      <p>Motivo: «${esc(c.motivo)}»</p>
      <div class="acciones">
        ${c.estado === 'pendiente' ? '<button type="button" class="principal cor-aprobar">Aprobar y aplicar</button> <button type="button" class="peligro cor-rechazar">Rechazar</button>'
          : '<button type="button" class="principal cor-visto">Visto</button>'}
        <a class="boton secundario chico" href="#/venta?id=${c.venta_id}">Ver la venta</a>
      </div></section>`).join('') : '';
  $$('.corr').forEach((s) => {
    const id = Number(s.dataset.id);
    const llamar = (e, fn, args, ok) => conBoton(e.target, async () => {
      try { await datos(sb.rpc(fn, args)); } catch (err) { return errorVisible(err); }
      aviso(ok); await verificar(raiz);
    });
    $('.cor-visto', s)?.addEventListener('click', (e) => llamar(e, 'marcar_correccion_vista', { p_id: id }, 'Listo.'));
    $('.cor-aprobar', s)?.addEventListener('click', (e) => llamar(e, 'resolver_correccion', { p_id: id, p_aprobar: true }, 'Corrección aplicada.'));
    $('.cor-rechazar', s)?.addEventListener('click', (e) => llamar(e, 'resolver_correccion', { p_id: id, p_aprobar: false }, 'Pedido rechazado: no cambió nada.'));
  });

  // ---------------------------------------------------------------- corrección con motivo
  $('#corregir').innerHTML = `<section class="tarjeta"><h2>Corregir un dato</h2>
    <p class="ayuda">Queda registrado quién, cuándo, el valor anterior, el nuevo y el motivo. Para corregir precio, cuotas o intereses de una venta usá “Corregir un dato” en el detalle de la venta.</p>
    <form id="form-corregir" class="grilla">
      <label>Qué <select id="cor-tabla">${opciones(Object.entries(CORREGIBLES).map(([k, v]) => [k, v.etiqueta]))}</select></label>
      <label>N.º interno (id) <input id="cor-id" type="number" min="1"></label>
      <label>Campo <select id="cor-campo"></select></label>
      <label>Valor nuevo <input id="cor-valor" type="text"></label>
      <label>Motivo <input id="cor-motivo" type="text"></label>
      <button type="submit" class="principal" id="cor-guardar">Guardar corrección</button>
    </form>
    <p class="ayuda">Tip: el id de una venta se ve en la URL del detalle (<code>#/venta?id=…</code>).</p></section>`;
  const llenarCampos = () => { $('#cor-campo').innerHTML = opciones(Object.entries(CORREGIBLES[$('#cor-tabla').value].campos)); };
  $('#cor-tabla').addEventListener('change', llenarCampos);
  llenarCampos();
  $('#form-corregir').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const tabla = $('#cor-tabla').value;
    const campo = $('#cor-campo').value;
    const motivo = $('#cor-motivo').value.trim();
    const id = Number($('#cor-id').value);
    if (!id || !motivo) return aviso('Falta el id o el motivo.', 'error');
    let valor = $('#cor-valor').value;
    if (campo === 'a_verificar') valor = valor.trim().toLowerCase() === 'true';
    else if (valor.trim() === '') valor = null;
    await conBoton($('#cor-guardar'), async () => {
      const r = await datos(sb.from(tabla).update({ [campo]: valor, motivo_cambio: motivo }).eq('id', id).select('id'));
      if (!r.length) throw new Error('No encontré ese registro.');
      aviso('Corrección guardada y registrada.');
      $('#cor-valor').value = '';
      $('#cor-motivo').value = '';
    });
  });
}
