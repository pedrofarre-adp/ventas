// Venta nueva por pasos, dentro de "Cargar" (plan 007). Las secciones aparecen en orden a medida que se completan:
// 1 cliente · 2 qué compró y en cuántas cuotas · 3 precio · 4 lo que pagó hoy · 5 plan de cuotas · 6 notas · 7 resumen.
// Sin lo que pagó hoy no hay venta (lo exige también la base).
import { sb, datos, estado, esAdmin, miMail, subirComprobante } from '../api.js';
import { $, $$, aviso, conBoton, debounce, opciones, MEDIOS } from '../ui.js';
import { esc, usd, aCentavos, fechaCorta, hoyAR, repartirCuotas, sumaCentavos, planCuotas, sugerirPagoHoy, problemasPagoHoy, pideFechaProxima, pideRecurrencia, cuotasPermitidas, diasDeRecurrencia, RECURRENCIA_POR_DEFECTO } from '../util.js';


/**
 * Dibuja el formulario en `raiz`.
 * opts.cliente: cliente que ya existe {id, nombre, mail, telefono}; o opts.mailNuevo: mail de un cliente que no está.
 * opts.alGuardar(r): se llama con lo que devuelve crear_venta. opts.alVolver(): botón "cambiar de cliente".
 */
export async function formularioVenta(raiz, opts) {
  const hoy = hoyAR();
  const nuevo = !opts.cliente;
  const st = {
    producto: 'cuenta_individual', rango: '', cuentas: [{ nombre: '', rango: '' }], modalidad: 'fundador',
    plazo: estado.plazos[0]?.nombre ?? 'Trimestral', nCuotas: 1, interes: '', fee: '', sim: null,
    precioFinal: '', precioManual: false,
    esSena: false, pagoHoy: '', pagoManual: false, fechaResto: '', fechaProxima: '', recurrencia: { ...RECURRENCIA_POR_DEFECTO },
    auto: true, cuotas: [], closer: miMail(), telOtro: null,
  };
  let personas = [];
  if (esAdmin()) personas = await datos(sb.from('personas_equipo').select('mail, nombre').eq('activo', true).order('nombre'));
  const rangos = estado.rangos.map((r) => [r, r]);

  raiz.innerHTML = `
  <form id="form-venta" autocomplete="off" novalidate>
    <section class="tarjeta" data-paso="1"><h2>1. Cliente</h2>
      ${nuevo ? `
        <p>Cliente nuevo: <b id="cli-mail-fijo">${esc(opts.mailNuevo)}</b> <button type="button" class="enlace" id="cli-volver">cambiar mail</button></p>
        <div class="grilla">
          <label>Nombre completo <input id="cli-nombre" type="text"></label>
          <label>Teléfono (con código de país) <input id="cli-tel" type="tel" placeholder="Ej: 5491155550000"></label>
        </div>
        <p id="funnelup-estado" class="ayuda" role="status" hidden></p>
        <div id="tel-otro"></div>`
      : `<p><b>${esc(opts.cliente.nombre)}</b> · ${esc(opts.cliente.mail || 'sin mail')} · ${esc(opts.cliente.telefono || 'sin teléfono')}
           <button type="button" class="enlace" id="cli-volver">cambiar de cliente</button></p>`}
      ${esAdmin() ? `<label>Closer de la venta <select id="closer">${opciones(personas.map((p) => [p.mail, p.nombre]), st.closer)}</select></label>` : ''}
    </section>

    <section class="tarjeta" data-paso="2" hidden><h2>2. Qué compró</h2>
      <div class="grilla">
        <label>Producto <select id="producto">${opciones([['cuenta_individual', 'Cuenta individual'], ['plan_agencia', 'Plan Agencia']])}</select></label>
        <label id="bloque-individual">Facturación mensual del cliente
          <select id="rango"><option value="">Elegí un rango…</option>${opciones(rangos)}</select></label>
      </div>
      <div id="bloque-agencia" hidden>
        <p class="ayuda">Cada cuenta de la agencia se tarifa por la facturación de <b>ese</b> cliente. El descuento se calcula solo.</p>
        <div id="cuentas"></div>
        <button type="button" id="agregar-cuenta" class="secundario">+ Agregar cuenta</button>
      </div>
      <div class="grilla">
        <label>Modalidad <select id="modalidad"></select></label>
        <label id="bloque-plazo">Plazo <select id="plazo">${opciones(estado.plazos.map((p) => [p.nombre, `${p.nombre} (${p.meses} meses)`]))}</select></label>
        <label>¿En cuántas cuotas en total? <small>(incluye la de hoy)</small> <select id="n-cuotas"></select></label>
        <p class="ayuda" id="ayuda-n-cuotas" hidden></p>
        <label id="bloque-interes">Interés por pagar en cuotas (%) <input id="interes" type="number" min="0" max="100" step="0.01" placeholder="0"></label>
        <label id="bloque-fee">Fee de implementación (USD) <input id="fee" type="number" min="0" step="1"></label>
      </div>
    </section>

    <section class="tarjeta" data-paso="3" hidden><h2>3. Precio</h2>
      <div id="desglose" class="desglose">Completá los datos de arriba para ver el precio esperado.</div>
      <div id="avisos-precio"></div>
      <label>Precio final de la venta (USD) <input id="precio-final" type="number" min="0" step="0.01"></label>
      <p class="ayuda" id="ayuda-precio"></p>
    </section>

    <section class="tarjeta" data-paso="4" hidden><h2>4. Lo que pagó hoy</h2>
      <p>¿Lo que pagó hoy es una seña?</p>
      <label class="check"><input type="radio" name="es-sena" id="sena-no" value="no" checked> No: pagó la 1ª cuota completa</label>
      <label class="check"><input type="radio" name="es-sena" id="sena-si" value="si"> Sí: es una seña (una parte de la 1ª cuota, que congela el precio)</label>
      <div class="grilla">
        <label>¿Cuánto pagó hoy? (USD) <input id="pago-monto" type="number" min="0" step="0.01"></label>
        <label>Medio de pago <select id="pago-medio">${opciones(MEDIOS.map((m) => [m, m]))}</select></label>
        <label>Comprobante (imagen o PDF) <input id="pago-archivo" type="file" accept="image/*,application/pdf"></label>
      </div>
      <p class="ayuda" id="ayuda-pago"></p>
      <div id="bloque-resto" class="callout sena" hidden>
        <b>🟡 Es una seña: la 1ª cuota todavía no está completa</b>
        <p id="resto-detalle" class="ayuda"></p>
        <label>¿Qué día paga el resto de la 1ª cuota? <input id="fecha-resto" type="date" min="${hoy}"></label>
      </div>
      <div id="bloque-proxima" class="callout proxima" hidden>
        <b>📅 La 1ª cuota está paga: falta fijar las que siguen</b>
        <label>¿Qué día vence la próxima cuota? <input id="fecha-proxima" type="date" min="${hoy}"></label>
      </div>
      <div id="bloque-recurrencia" class="callout recurrencia" hidden>
        <b>🔁 ¿Cada cuánto paga las cuotas que siguen?</b>
        <p class="ayuda">Lo que hayan pactado: no siempre es mensual.</p>
        <label>Una cuota cada
          <span class="par">
            <input id="rec-cada" type="number" min="1" max="365" step="1" value="${RECURRENCIA_POR_DEFECTO.cada}">
            <select id="rec-unidad">${opciones([['semanas', 'semanas'], ['dias', 'días']], RECURRENCIA_POR_DEFECTO.unidad)}</select>
          </span>
        </label>
        <p class="ayuda" id="ayuda-recurrencia"></p>
      </div>
    </section>

    <section class="tarjeta" data-paso="5" hidden><h2>5. Plan de cuotas</h2>
      <label class="check"><input type="checkbox" id="auto" checked> Calcular las cuotas solas</label>
      <p class="ayuda" id="ayuda-cuotas"></p>
      <table class="tabla" id="tabla-cuotas"><thead><tr><th>Cuota</th><th>Monto (USD)</th><th>Vence</th></tr></thead><tbody></tbody></table>
      <p id="suma-cuotas" class="suma"></p>
    </section>

    <section class="tarjeta" data-paso="6" hidden><h2>6. Notas</h2>
      <label>Notas para el equipo (opcional: contexto, acuerdos, lo que Customer Success tiene que saber) <textarea id="notas" rows="3"></textarea></label>
    </section>

    <section class="tarjeta" data-paso="7" hidden><h2>7. Resumen</h2>
      <div id="resumen"></div>
    </section>

    <div id="problemas" class="problemas" hidden></div>
    <button type="submit" id="guardar" class="principal">Guardar venta</button>
  </form>`;

  $('#cli-volver').addEventListener('click', () => opts.alVolver?.());
  $('#closer')?.addEventListener('change', (e) => { st.closer = e.target.value; });

  // ------------------------------------------------------------------ cliente nuevo: teléfono repetido
  if (nuevo) {
    $('#cli-nombre').addEventListener('input', refrescar);
    const revisarTel = debounce(async () => {
      const dig = $('#cli-tel').value.replace(/\D/g, '');
      st.telOtro = null;
      if (dig.length >= 8) {
        try {
          const filas = await datos(sb.from('clientes').select('nombre, mail, telefono').ilike('telefono', `%${dig.slice(-8)}%`).limit(5));
          st.telOtro = filas.find((c) => (c.telefono || '').replace(/\D/g, '').endsWith(dig.slice(-8))) ?? null;
        } catch (e) { /* solo es un aviso: si falla la consulta no se frena la venta */ }
      }
      $('#tel-otro').innerHTML = st.telOtro ? `<p class="aviso-inline" id="aviso-tel">Este teléfono es de ${esc(st.telOtro.nombre)} (${esc(st.telOtro.mail || 'sin mail')}): ¿es la misma persona?
        Si es así, volvé y buscalo por ese mail. Si no, podés seguir.</p>` : '';
    }, 300);
    $('#cli-tel').addEventListener('input', () => { refrescar(); revisarTel(); });
    traerDeFunnelUp();
  }

  /** Plan 010: trae nombre y teléfono de FunnelUp (solo lectura). Completa únicamente lo que está vacío y avisa que hay que chequearlo. */
  async function traerDeFunnelUp() {
    const aviso = $('#funnelup-estado');
    const decir = (texto) => { aviso.textContent = texto; aviso.hidden = !texto; };
    decir('Buscando a este cliente en FunnelUp…');
    try {
      const { data, error } = await sb.functions.invoke('buscar-cliente', { body: { mail: opts.mailNuevo } });
      if (error || !data || data.error) throw new Error('sin respuesta');
      if (!data.encontrado) return decir('No lo encontré en FunnelUp con ese mail: cargá el nombre y el teléfono a mano.');
      const traidos = [];
      const nombre = $('#cli-nombre'), tel = $('#cli-tel');
      if (data.nombre && !nombre.value.trim()) { nombre.value = data.nombre; traidos.push('nombre'); }
      const dig = String(data.telefono || '').replace(/\D/g, '');
      if (dig.length >= 8 && !tel.value.trim()) { tel.value = dig; traidos.push('teléfono'); }
      if (traidos.length) { nombre.dispatchEvent(new Event('input')); tel.dispatchEvent(new Event('input')); }
      decir(traidos.length ? `Traído de FunnelUp (${traidos.join(' y ')}): chequealo antes de seguir.` : 'Lo encontré en FunnelUp, pero no tiene nombre ni teléfono para traer: cargalos a mano.');
    } catch (e) {
      decir('No pude consultar FunnelUp ahora: cargá el nombre y el teléfono a mano.');
    }
  }

  // ------------------------------------------------------------------ producto y modalidad
  function dibujarCuentas() {
    $('#cuentas').innerHTML = st.cuentas.map((c, i) => `
      <div class="grilla fila-cuenta" data-i="${i}">
        <label>Cuenta ${i + 1} (nombre del cliente de la agencia) <input class="c-nombre" type="text" value="${esc(c.nombre)}"></label>
        <label>Facturación mensual <select class="c-rango"><option value="">Elegí…</option>${opciones(rangos, c.rango)}</select></label>
        ${st.cuentas.length > 1 ? '<button type="button" class="quitar secundario">Quitar</button>' : ''}
      </div>`).join('');
    $$('.fila-cuenta').forEach((f) => {
      const i = Number(f.dataset.i);
      $('.c-nombre', f).addEventListener('input', (e) => { st.cuentas[i].nombre = e.target.value; refrescar(); });
      $('.c-rango', f).addEventListener('change', (e) => { st.cuentas[i].rango = e.target.value; cambioPrecio(); });
      $('.quitar', f)?.addEventListener('click', () => { st.cuentas.splice(i, 1); dibujarCuentas(); cambioPrecio(); });
    });
  }
  $('#agregar-cuenta').addEventListener('click', () => { st.cuentas.push({ nombre: '', rango: '' }); dibujarCuentas(); refrescar(); });

  $('#producto').addEventListener('change', (e) => {
    st.producto = e.target.value;
    if (st.producto === 'plan_agencia') st.modalidad = 'fundador';
    if (!cuotasPermitidasAhora().includes(st.nCuotas)) st.nCuotas = 1;
    reiniciarPrecio();
  });
  $('#rango').addEventListener('change', (e) => { st.rango = e.target.value; cambioPrecio(); });
  $('#modalidad').addEventListener('change', (e) => { st.modalidad = e.target.value; st.nCuotas = 1; reiniciarPrecio(); });
  $('#plazo').addEventListener('change', (e) => { st.plazo = e.target.value; if (!cuotasPermitidasAhora().includes(st.nCuotas)) st.nCuotas = 1; cambioPrecio(); });
  $('#n-cuotas').addEventListener('change', (e) => { st.nCuotas = Number(e.target.value); cambioPrecio(); });
  $('#interes').addEventListener('input', (e) => { st.interes = e.target.value; cambioPrecio(); });
  $('#fee').addEventListener('input', (e) => { st.fee = e.target.value; cambioPrecio(); });

  // ------------------------------------------------------------------ precio
  let secuencia = 0;
  // Días entre cuotas: con más de 2 cuotas, lo que pactó el closer; con 2, un mes (solo se usa la fecha que eligió).
  const cada = () => (pideRecurrencia(st.nCuotas) ? diasDeRecurrencia(st.recurrencia) : 30);
  const cuotasPermitidasAhora = () => cuotasPermitidas({ producto: st.producto, modalidad: st.modalidad });
  const interesVigente = () => (st.modalidad === 'fundador' && st.nCuotas > 1 && st.interes !== '' ? Number(st.interes) : null);
  const plazoVenta = () => (st.modalidad === 'mensual' ? 'Mensual' : (st.modalidad === 'custom' ? null : st.plazo));
  const simular = debounce(async () => {
    const mi = ++secuencia;
    const individual = st.producto === 'cuenta_individual';
    const p = {
      producto: st.producto, modalidad: st.modalidad, plazo: plazoVenta(),
      rango_facturacion: individual ? st.rango : null, cuentas: individual ? [] : st.cuentas.map((c) => ({ rango_facturacion: c.rango })),
      interes_pct: interesVigente(), fee_implementacion: st.modalidad === 'mensual' && st.fee !== '' ? Number(st.fee) : null, fecha: hoy,
    };
    try {
      const r = await datos(sb.rpc('simular_venta', { p }));
      if (mi !== secuencia) return; // llegó una respuesta más nueva
      st.sim = r;
      if (!st.precioManual) fijarPrecio(r.precio_esperado ?? '');
      pintarDesglose();
      refrescar();
    } catch (e) { aviso(e.message, 'error'); }
  }, 200);

  function cambioPrecio() { st.sim = null; refrescar(); simular(); }
  function reiniciarPrecio() { st.precioManual = false; fijarPrecio(''); cambioPrecio(); }
  function fijarPrecio(v) {
    st.precioFinal = v === '' || v === null ? '' : String(v);
    $('#precio-final').value = st.precioFinal;
    rehacerCuotas();
  }
  $('#precio-final').addEventListener('input', (e) => { st.precioManual = e.target.value !== ''; st.precioFinal = e.target.value; rehacerCuotas(); });

  function pintarDesglose() {
    const r = st.sim;
    const caja = $('#desglose');
    if (!r || (r.precio_esperado === null && !r.tarifas.length)) { caja.textContent = 'Completá los datos de arriba para ver el precio esperado.'; $('#avisos-precio').innerHTML = ''; return; }
    const filas = [];
    r.tarifas.forEach((t) => filas.push(`<tr><td>Facturación ${esc(t.rango_facturacion)}</td><td>${t.tarifa_mes === null ? 'sin tarifa' : usd(t.tarifa_mes) + ' / mes'}</td></tr>`));
    if (r.base !== null) filas.push(`<tr><td>${usd(r.subtotal_mensual)} × ${r.meses} meses</td><td>${usd(r.base)}</td></tr>`);
    if (r.base !== null && r.con_interes !== r.base) filas.push(`<tr><td>Interés ${Number(interesVigente())}%</td><td>+ ${usd(r.con_interes - r.base)}</td></tr>`);
    if (r.nivel_agencia) filas.push(`<tr><td>Descuento ${esc(r.nivel_agencia)} (${r.descuento_pct}%)</td><td>− ${usd(r.descuento_monto)}</td></tr>`);
    if (st.modalidad === 'mensual' && r.precio_esperado !== null) filas.push(`<tr><td>Fee de implementación</td><td>${usd(st.fee)}</td></tr>`);
    filas.push(`<tr class="total"><td>Precio esperado</td><td id="precio-esperado">${r.precio_esperado === null ? 'a mano' : usd(r.precio_esperado)}</td></tr>`);
    caja.innerHTML = `<table class="tabla">${filas.join('')}</table>`;
    $('#avisos-precio').innerHTML = r.avisos.map((a) => `<p class="aviso-inline">${esc(a)}</p>`).join('');
  }

  // ------------------------------------------------------------------ lo que pagó hoy
  $$('input[name="es-sena"]').forEach((r) => r.addEventListener('change', () => {
    st.esSena = $('#sena-si').checked;
    st.pagoManual = false; // sin seña vuelve a sugerir la 1ª cuota; con seña el monto lo escribe el closer
    if (st.esSena) { st.pagoHoy = ''; $('#pago-monto').value = ''; }
    rehacerCuotas();
  }));
  $('#pago-monto').addEventListener('input', (e) => { st.pagoHoy = e.target.value; st.pagoManual = e.target.value !== ''; rehacerCuotas(false); });
  $('#fecha-resto').addEventListener('input', (e) => { st.fechaResto = e.target.value; rehacerCuotas(); });
  $('#fecha-proxima').addEventListener('input', (e) => { st.fechaProxima = e.target.value; rehacerCuotas(false); });
  $('#rec-cada').addEventListener('input', (e) => { st.recurrencia = { ...st.recurrencia, cada: e.target.value }; rehacerCuotas(false); });
  $('#rec-unidad').addEventListener('change', (e) => { st.recurrencia = { ...st.recurrencia, unidad: e.target.value }; rehacerCuotas(false); });
  ['pago-medio', 'pago-archivo'].forEach((id) => $('#' + id).addEventListener('input', refrescar));

  // ------------------------------------------------------------------ plan de cuotas
  /** Recalcula el plan. sugerir=false cuando el closer está escribiendo el monto (no se lo pisamos). */
  function rehacerCuotas(sugerir = true) {
    if (sugerir && !st.esSena && !st.pagoManual) {
      st.pagoHoy = aCentavos(st.precioFinal) > 0 ? String(sugerirPagoHoy(st.precioFinal, st.nCuotas)) : '';
      $('#pago-monto').value = st.pagoHoy;
    }
    if (st.auto) st.cuotas = planCuotas({ precio: st.precioFinal, n: st.nCuotas, pagoHoy: st.pagoHoy, esSena: st.esSena, fechaResto: st.fechaResto, fechaProxima: st.fechaProxima, nCuotas: st.nCuotas, hoy, cada: cada() });
    else ajustarManual();
    dibujarCuotas();
    refrescar();
  }

  /** A mano: tantas filas como cuotas; sin seña, la 1ª es lo de hoy. */
  function ajustarManual() {
    const base = repartirCuotas(st.precioFinal, st.nCuotas, st.esSena && st.fechaResto ? st.fechaResto : hoy, cada());
    while (st.cuotas.length < st.nCuotas) st.cuotas.push({ ...(base[st.cuotas.length] ?? { monto: '', vencimiento: '' }) });
    st.cuotas.length = st.nCuotas;
    if (!st.esSena && st.cuotas[0]) st.cuotas[0] = { monto: st.pagoHoy, vencimiento: hoy };
    if (!st.esSena && pideFechaProxima(st.nCuotas) && st.fechaProxima && st.cuotas[1]) st.cuotas[1].vencimiento = st.fechaProxima;
  }

  $('#auto').addEventListener('change', (e) => { st.auto = e.target.checked; rehacerCuotas(false); });

  function dibujarCuotas() {
    const fija1 = !st.esSena; // sin seña la 1ª cuota es lo que pagó hoy, con fecha de hoy
    $('#tabla-cuotas tbody').innerHTML = st.cuotas.map((c, i) => {
      const bloqueada = st.auto || (i === 0 && fija1);
      return `<tr data-i="${i}"><td>${i + 1}${i === 0 ? ` <small>${st.esSena ? '(seña + resto)' : '(hoy)'}</small>` : ''}</td>
        <td>${bloqueada ? `<span class="q-monto-txt">${usd(c.monto)}</span>` : `<input class="q-monto" type="number" min="0" step="0.01" value="${esc(c.monto)}">`}</td>
        <td>${bloqueada ? `<span class="q-fecha-txt">${fechaCorta(c.vencimiento)}</span>` : `<input class="q-fecha" type="date" value="${esc(c.vencimiento)}">`}</td></tr>`;
    }).join('') || '<tr><td colspan="3" class="ayuda">Completá el precio y lo que pagó hoy para ver las cuotas.</td></tr>';
    $$('#tabla-cuotas tbody tr[data-i]').forEach((tr) => {
      const i = Number(tr.dataset.i);
      $('.q-monto', tr)?.addEventListener('input', (e) => { st.cuotas[i].monto = e.target.value; refrescar(); });
      $('.q-fecha', tr)?.addEventListener('input', (e) => { st.cuotas[i].vencimiento = e.target.value; refrescar(); });
    });
  }

  // ------------------------------------------------------------------ estado de la pantalla
  /** Qué falta, agrupado por paso: el formulario muestra un paso cuando los anteriores están completos. */
  function faltantes() {
    const f = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    if (nuevo && !$('#cli-nombre').value.trim()) f[1].push('Falta el nombre del cliente.');
    if (nuevo && $('#cli-tel').value.replace(/\D/g, '').length < 8) f[1].push('Falta el teléfono del cliente (con código de país).');
    if (st.producto === 'cuenta_individual' && !st.rango) f[2].push('Elegí la facturación mensual del cliente.');
    if (st.producto === 'plan_agencia' && st.cuentas.some((c) => !c.nombre.trim() || !c.rango)) f[2].push('Cada cuenta de la agencia necesita nombre y facturación.');
    if (st.modalidad === 'mensual' && !(Number(st.fee) > 0)) f[2].push('Falta el fee de implementación.');
    if (aCentavos(st.precioFinal) <= 0) f[3].push('Falta el precio final.');
    const pago = problemasPagoHoy({ precio: st.precioFinal, pagoHoy: st.pagoHoy, esSena: st.esSena, fechaResto: st.fechaResto, fechaProxima: st.fechaProxima, nCuotas: st.nCuotas, recurrencia: st.recurrencia, hoy, cuotas: [] });
    f[4].push(...pago);
    if (!$('#pago-archivo').files.length) f[4].push('Falta el comprobante de lo que pagó hoy.');
    if (!pago.length) {
      if (!st.cuotas.length) f[5].push(st.nCuotas > 1 && !st.esSena ? 'Si quedan más cuotas, lo que pagó hoy tiene que ser menos que el precio.' : 'Falta armar las cuotas.');
      else f[5].push(...problemasPagoHoy({ precio: st.precioFinal, pagoHoy: st.pagoHoy, esSena: st.esSena, fechaResto: st.fechaResto, fechaProxima: st.fechaProxima, nCuotas: st.nCuotas, recurrencia: st.recurrencia, hoy, cuotas: st.cuotas }));
    }
    return f;
  }
  const problemas = () => Object.values(faltantes()).flat();

  function refrescar() {
    const individual = st.producto === 'cuenta_individual';
    $('#bloque-individual').hidden = !individual;
    $('#bloque-agencia').hidden = individual;
    const mods = individual ? [['fundador', 'Fundador (por meses)'], ['mensual', 'Mensual (un solo mes)'], ['custom', 'Precio custom (+1.6M u otro)']] : [['fundador', 'Fundador (por meses)']];
    const selMod = $('#modalidad');
    if (selMod.dataset.prod !== st.producto) { selMod.innerHTML = opciones(mods, st.modalidad); selMod.dataset.prod = st.producto; }
    // Plazo: con Fundador se elige; con Mensual figura fijo en "Mensual (1 mes)"; con precio custom no corresponde
    const selPl = $('#plazo');
    const modoPlazo = st.modalidad === 'mensual' ? 'mensual' : 'fundador';
    if (selPl.dataset.modo !== modoPlazo) {
      selPl.innerHTML = modoPlazo === 'mensual' ? opciones([['Mensual', 'Mensual (1 mes)']], 'Mensual') : opciones(estado.plazos.map((p) => [p.nombre, `${p.nombre} (${p.meses} meses)`]), st.plazo);
      selPl.disabled = modoPlazo === 'mensual';
      selPl.dataset.modo = modoPlazo;
    }
    $('#bloque-plazo').hidden = st.modalidad === 'custom';
    $('#bloque-interes').hidden = !(st.modalidad === 'fundador' && st.nCuotas > 1);
    $('#bloque-fee').hidden = st.modalidad !== 'mensual';
    // cuántas cuotas se pueden elegir (plan 010: Plan Agencia también en 6, 9 o 12 mensuales si el plazo coincide)
    const permitidas = cuotasPermitidasAhora();
    const selN = $('#n-cuotas');
    if (!permitidas.includes(st.nCuotas)) st.nCuotas = 1;
    if (selN.dataset.opciones !== permitidas.join(',')) {
      selN.innerHTML = opciones(permitidas.map((k) => [k, k === 1 ? '1 (pago único)' : `${k} cuotas`]), st.nCuotas);
      selN.dataset.opciones = permitidas.join(',');
    }
    const agencia = st.producto === 'plan_agencia';
    $('#ayuda-n-cuotas').hidden = !agencia;
    $('#ayuda-n-cuotas').textContent = agencia
      ? 'Una agencia puede pagar en hasta 12 cuotas: se compromete al plazo y paga de a poco. Abajo elegís cada cuánto.' : '';
    // precio
    const e = st.sim?.precio_esperado;
    const final = aCentavos(st.precioFinal);
    $('#ayuda-precio').textContent = e == null ? (st.modalidad === 'custom' || st.sim ? 'Este precio lo cargás a mano: la venta queda "a verificar".' : '')
      : (final > 0 && final !== aCentavos(e) ? `Ojo: el precio final no coincide con el esperado (${usd(e)}). La venta va a quedar "a verificar".` : 'Coincide con el precio esperado.');
    // lo de hoy
    $('#bloque-resto').hidden = !st.esSena;
    const c1 = aCentavos(repartirCuotas(st.precioFinal, st.nCuotas, hoy, cada())[0]?.monto ?? 0);
    const falta = c1 - aCentavos(st.pagoHoy);
    $('#resto-detalle').textContent = c1 > 0 && aCentavos(st.pagoHoy) > 0 && falta > 0
      ? `La 1ª cuota es de ${usd(c1 / 100)}: pagó ${usd(aCentavos(st.pagoHoy) / 100)} y falta cobrar ${usd(falta / 100)}. Ese resto vence el día que elijas abajo.`
      : 'Cargá abajo cuánto pagó hoy (menos que la 1ª cuota) y el día en que paga el resto.';
    $('#bloque-proxima').hidden = st.esSena || !pideFechaProxima(st.nCuotas);
    $('#bloque-recurrencia').hidden = !pideRecurrencia(st.nCuotas);
    const dias = diasDeRecurrencia(st.recurrencia);
    $('#ayuda-recurrencia').textContent = dias
      ? `Queda una cuota cada ${dias} ${dias === 1 ? 'día' : 'días'}. Después podés corregir cualquier fecha a mano.`
      : 'Poné cada cuántos días o semanas paga (entre 1 día y 1 año).';
    $('#ayuda-pago').textContent = st.esSena
      ? 'La seña es menor que la 1ª cuota. La 1ª cuota vence el día que paga el resto, y la seña comisiona cuando esa cuota queda completa.'
      : (st.nCuotas === 1 ? 'Pago único: lo de hoy es el precio entero.' : `Lo de hoy es la cuota 1 completa. El resto (${usd(Math.max(final - aCentavos(st.pagoHoy), 0) / 100)}) se reparte en las otras ${st.nCuotas - 1} cuota(s).`);
    // cuotas
    $('#ayuda-cuotas').textContent = st.auto
      ? (st.esSena ? `Partes iguales cada ${cada()} días desde que paga el resto de la 1ª cuota.` : `La 1ª es lo de hoy; lo que falta va en partes iguales, una cada ${cada()} días.`)
      : 'Cargá cada cuota con su monto y su fecha. La suma tiene que dar el precio final.';
    const suma = sumaCentavos(st.cuotas);
    $('#suma-cuotas').textContent = st.cuotas.length ? `Suma de las cuotas: ${usd(suma / 100)} · Precio final: ${usd(final / 100)}` : '';
    $('#suma-cuotas').className = 'suma ' + (st.cuotas.length && suma === final ? 'ok' : 'mal');
    // pasos visibles: cada uno aparece cuando los anteriores están completos
    const f = faltantes();
    let visible = true;
    for (let paso = 1; paso <= 7; paso++) {
      $(`[data-paso="${paso}"]`).hidden = !visible;
      if (f[paso]?.length) visible = false;
    }
    $('#resumen').innerHTML = resumen();
    const p = problemas();
    const caja = $('#problemas');
    caja.hidden = !p.length;
    caja.innerHTML = p.length ? '<b>Para poder guardar:</b><ul>' + p.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
    $('#guardar').disabled = p.length > 0;
  }

  function resumen() {
    const nombre = nuevo ? $('#cli-nombre').value.trim() : opts.cliente.nombre;
    const que = st.producto === 'plan_agencia' ? `Plan Agencia (${st.cuentas.length} cuenta${st.cuentas.length > 1 ? 's' : ''})` : `Cuenta individual ${st.rango}`;
    const plazo = plazoVenta() ?? 'precio custom';
    return `<p><b>${esc(nombre)}</b> compró <b>${esc(que)}</b> · ${esc(plazo)} · <b>${usd(st.precioFinal)}</b></p>
      <p>Hoy pagó <b>${usd(st.pagoHoy)}</b>${st.esSena ? ' (seña)' : ''} por ${esc($('#pago-medio').value)}.</p>
      <ul>${st.cuotas.map((c, i) => `<li>Cuota ${i + 1}: ${usd(c.monto)} · vence ${fechaCorta(c.vencimiento)}</li>`).join('')}</ul>`;
  }

  // ------------------------------------------------------------------ guardar
  $('#form-venta').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (problemas().length) return;
    await conBoton($('#guardar'), async () => {
      const individual = st.producto === 'cuenta_individual';
      const payload = {
        producto: st.producto, modalidad: st.modalidad, plazo: plazoVenta(),
        rango_facturacion: individual ? st.rango : null,
        cuentas: individual ? [] : st.cuentas.map((c) => ({ nombre_cuenta: c.nombre.trim(), rango_facturacion: c.rango })),
        interes_pct: interesVigente(), fee_implementacion: st.modalidad === 'mensual' ? Number(st.fee) : null,
        precio_final: Number(st.precioFinal), cuotas: st.cuotas.map((c) => ({ monto: Number(c.monto), vencimiento: c.vencimiento })),
        notas: $('#notas').value, closer_mail: esAdmin() ? st.closer : undefined,
        pago_hoy: {
          monto: Number(st.pagoHoy), medio: $('#pago-medio').value, fecha: hoy, es_sena: st.esSena,
          comprobante_path: await subirComprobante($('#pago-archivo').files[0]),
        },
      };
      if (nuevo) payload.cliente = { nombre: $('#cli-nombre').value, mail: opts.mailNuevo, telefono: $('#cli-tel').value };
      else payload.cliente_id = opts.cliente.id;
      const r = await datos(sb.rpc('crear_venta', { p: payload }));
      const closerMail = payload.closer_mail ?? miMail();
      opts.alGuardar?.(r, {
        cliente: nuevo ? $('#cli-nombre').value.trim() : opts.cliente.nombre, total: payload.precio_final, pagoHoy: payload.pago_hoy.monto,
        esSena: st.esSena, closerMail, closerNombre: personas.find((x) => x.mail === closerMail)?.nombre ?? estado.persona.nombre,
      });
    });
  });

  dibujarCuentas();
  rehacerCuotas();
}
