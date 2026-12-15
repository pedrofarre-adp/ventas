// Pantalla "Cargar" (plan 007, R1): todo empieza por el mail del cliente (o un código V-0042).
// a) el cliente tiene una venta que debe → tarjeta con lo pactado y "Cargar un cobro de esta venta";
// b) el cliente existe y no debe → sus ventas y "Cargar una venta nueva";
// c) el mail no está → venta nueva con ese mail.
import { sb, datos } from '../api.js';
import { $, $$, aviso, errorVisible, insignia, ESTADOS } from '../ui.js';
import { esc, usd, fechaCorta, normalizarCodigo, normalizarMail } from '../util.js';
import { formularioVenta } from './nueva-venta.js';
import { formularioCobro, puedeCobrar } from './cobro.js';

const debe = (v) => (v.estado === 'activa' || v.estado === 'caida') && Number(v.pendiente) > 0;

export async function cargar(raiz, params = {}) {
  raiz.innerHTML = `
  <h1>Cargar</h1>
  <section class="tarjeta" id="paso-mail">
    <form id="form-buscar" autocomplete="off" novalidate>
      <label>Mail del cliente <small>(o código de venta, ej. V-0042)</small>
        <input id="buscar-mail" type="text" inputmode="email" placeholder="cliente@mail.com"></label>
      <p><button type="submit" class="principal" id="buscar">Buscar</button></p>
    </form>
    <p class="ayuda">Empezá siempre por el mail del cliente: el sistema te dice si ya tiene una venta, cuánto debe y qué corresponde cargar.</p>
  </section>
  <div id="resultado"></div>
  <div id="exito" hidden></div>`;

  const res = $('#resultado');
  const volver = () => { $('#exito').hidden = true; $('#paso-mail').hidden = false; res.innerHTML = ''; $('#buscar-mail').focus(); };

  $('#form-buscar').addEventListener('submit', (ev) => { ev.preventDefault(); buscar($('#buscar-mail').value).catch(errorVisible); });

  async function buscar(texto) {
    const codigo = normalizarCodigo(texto);
    if (codigo) {
      const filas = await datos(sb.from('ventas').select('id, clientes(id, nombre, mail, telefono)').eq('codigo', codigo));
      if (!filas.length) { aviso(`No encontré la venta ${codigo}.`, 'aviso'); return; }
      return mostrarCliente(filas[0].clientes);
    }
    const mail = normalizarMail(texto);
    if (!mail) { aviso('Escribí el mail completo del cliente (ej: juan@mail.com) o un código de venta (V-0042).', 'aviso'); return; }
    const [cli] = await datos(sb.from('clientes').select('id, nombre, mail, telefono').eq('mail', mail));
    if (cli) return mostrarCliente(cli);
    // c) mail nuevo
    res.innerHTML = `<p class="ayuda" id="caso-nuevo">No hay ningún cliente con <b>${esc(mail)}</b>. Revisá que esté bien escrito: con este mail se lo busca en FunnelUp. Si está bien, cargá la venta.</p><div id="venta"></div>`;
    await formularioVenta($('#venta'), { mailNuevo: mail, alVolver: volver, alGuardar: ventaGuardada });
  }

  async function mostrarCliente(cli) {
    const ids = (await datos(sb.from('ventas').select('id').eq('cliente_id', cli.id))).map((x) => x.id);
    const ventas = ids.length ? await datos(sb.from('saldo_ventas').select('*').in('venta_id', ids).order('vendida_en', { ascending: false })) : [];
    const deben = ventas.filter(debe);
    const otras = ventas.filter((v) => !debe(v));
    const cab = `<section class="tarjeta"><h2 id="cliente-nombre">${esc(cli.nombre)}</h2>
      <p>${esc(cli.mail || 'sin mail')} · ${esc(cli.telefono || 'sin teléfono')}</p></section>`;
    const tarjetaDeuda = (v) => `<section class="tarjeta venta-debe" data-id="${v.venta_id}">
        <h2><a href="#/venta?id=${v.venta_id}">${esc(v.codigo)}</a> · debe ${usd(v.pendiente)} ${v.estado === 'caida' ? insignia('caída', 'mal') : ''}</h2>
        <p>Pactado: <b>${usd(v.precio_final)}</b> en ${v.cantidad_cuotas} cuota${v.cantidad_cuotas > 1 ? 's' : ''} · cobrado <b>${usd(v.cobrado)}</b> · closer ${esc(v.closer_mail)}</p>
        <p>Próxima: cuota ${v.proxima_cuota}/${v.cantidad_cuotas} de <b>${usd(v.proxima_cuota_pendiente)}</b> · vence ${fechaCorta(v.proximo_vencimiento)}</p>
        ${puedeCobrar(v) ? '<button type="button" class="principal cobrar">Cargar un cobro de esta venta</button>'
          : `<p class="ayuda cobro-ajeno">Es una venta de ${esc(v.closer_mail)}: el cobro lo carga ese closer, Pedro o Lucas.</p>`}
      </section>`;
    const listaOtras = otras.length ? `<section class="tarjeta"><h2>Ventas anteriores</h2><ul>${otras.map((v) => {
      const [txt, cls] = ESTADOS[v.estado] ?? [v.estado, ''];
      return `<li><a href="#/venta?id=${v.venta_id}">${esc(v.codigo)}</a> · ${fechaCorta(v.vendida_en)} · ${usd(v.precio_final)} ${insignia(txt, cls)}</li>`;
    }).join('')}</ul></section>` : '';
    res.innerHTML = cab + (deben.length
      ? `<div id="caso-debe">${deben.map(tarjetaDeuda).join('')}</div>${listaOtras}
         <p><button type="button" class="secundario" id="otra-venta">Es otra venta nueva para este cliente</button></p>`
      : `<div id="caso-existe">${listaOtras || '<p class="ayuda">Este cliente no tiene ventas cargadas.</p>'}
         <p><button type="button" class="principal" id="otra-venta">Cargar una venta nueva</button></p></div>`)
      + '<div id="trabajo"></div>';
    $$('.venta-debe .cobrar', res).forEach((b) => b.addEventListener('click', () => abrirCobro(Number(b.closest('.venta-debe').dataset.id)).catch(errorVisible)));
    $('#otra-venta').addEventListener('click', async () => {
      const t = $('#trabajo');
      t.innerHTML = (deben.length ? `<p class="aviso-inline" id="aviso-deuda">Ojo: este cliente todavía debe ${usd(deben.reduce((s, v) => s + Number(v.pendiente), 0))}
        (${deben.map((v) => esc(v.codigo)).join(', ')}). Cargá una venta nueva solo si compró algo más (por ejemplo, otra cuenta).</p>` : '') + '<div id="venta"></div>';
      $('#otra-venta').hidden = true;
      await formularioVenta($('#venta'), { cliente: cli, alVolver: volver, alGuardar: ventaGuardada }).catch(errorVisible);
    });
  }

  async function abrirCobro(id) {
    $('#paso-mail').hidden = true;
    res.innerHTML = '<div id="cobro"></div>';
    await formularioCobro($('#cobro'), id, { alVolver: volver, alGuardar: cobroGuardado });
  }

  function ventaGuardada(r) {
    $('#paso-mail').hidden = true;
    res.innerHTML = '';
    const ex = $('#exito');
    ex.hidden = false;
    ex.innerHTML = `<section class="tarjeta exito"><h1>Venta guardada: <span id="codigo-venta">${esc(r.codigo)}</span></h1>
      <p>Con este código se busca al cliente en Slack y en todo el sistema. Lo que pagó hoy ya quedó cargado como cobro.</p>
      ${r.a_verificar ? `<p class="aviso-inline">Quedó marcada “a verificar”: ${esc(r.motivo_a_verificar)}. Pedro o Lucas la van a revisar.</p>` : ''}
      ${r.nivel_agencia ? `<p>Nivel de agencia: <b>${esc(r.nivel_agencia)}</b> (${r.descuento_pct}% de descuento).</p>` : ''}
      <p><a class="boton secundario" href="#/venta?id=${r.id}">Ver la venta</a> <button type="button" class="principal" id="cargar-otra">Cargar otra cosa</button></p></section>`;
    $('#cargar-otra').addEventListener('click', () => { $('#buscar-mail').value = ''; volver(); });
    aviso(`Venta ${r.codigo} guardada.`);
  }

  function cobroGuardado(r) {
    res.innerHTML = '';
    const ex = $('#exito');
    ex.hidden = false;
    ex.innerHTML = `<section class="tarjeta exito"><h1>Cobro guardado: ${usd(r.monto)} de <span id="exito-codigo">${esc(r.venta_codigo)}</span></h1>
      <p>Queda “a verificar” hasta que Pedro o Lucas lo aprueben. Cuenta desde ahora para las métricas.</p>
      ${r.alerta ? `<p class="aviso-inline">Marca del sistema: ${esc(r.alerta)}</p>` : ''}
      <p><button type="button" class="principal" id="cargar-otra">Cargar otra cosa</button> <a class="boton secundario" href="#/mis-ventas">Ir a Ventas</a></p></section>`;
    $('#cargar-otra').addEventListener('click', () => { $('#buscar-mail').value = ''; volver(); });
    aviso('Cobro guardado.');
  }

  // Atajos: #/cargar?venta=12 abre el cobro (desde Cobranza o el detalle); #/cargar?mail=x busca directo.
  if (params.venta) await abrirCobro(Number(params.venta));
  else if (params.mail) { $('#buscar-mail').value = params.mail; await buscar(params.mail); }
}
