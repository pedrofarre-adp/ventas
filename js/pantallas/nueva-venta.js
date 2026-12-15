// Pantalla "Nueva venta": cliente, producto, precio esperado, cuotas y seña opcional.
import { sb, datos, estado, esAdmin, miMail, subirComprobante } from '../api.js';
import { $, $$, aviso, conBoton, debounce, opciones, MEDIOS } from '../ui.js';
import { esc, usd, aCentavos, repartirCuotas, sumaCentavos, hoyAR, limpiarBusqueda } from '../util.js';

const MAX_CUOTAS_FIJAS = 3; // Fundador y Mensual: 1 a 3 cuotas. Precio custom: hasta 12.

export async function nuevaVenta(raiz) {
  const hoy = hoyAR();
  const st = {
    cliente: null, clienteNuevo: false, producto: 'cuenta_individual', rango: '',
    cuentas: [{ nombre: '', rango: '' }], modalidad: 'fundador', plazo: estado.plazos[0]?.nombre ?? 'Trimestral',
    nCuotas: 1, interes: '', fee: '', sim: null, precioFinal: '', precioManual: false, cuotas: [],
    sena: false, closer: miMail(),
  };
  let personas = [];
  if (esAdmin()) personas = await datos(sb.from('personas_equipo').select('mail, nombre').eq('activo', true).order('nombre'));
  const rangos = estado.rangos.map((r) => [r, r]);

  raiz.innerHTML = `
  <h1>Nueva venta</h1>
  <form id="form-venta" autocomplete="off" novalidate>
    ${esAdmin() ? `<section class="tarjeta"><h2>Closer de la venta</h2>
      <label>Closer <select id="closer">${opciones(personas.map((p) => [p.mail, p.nombre]), st.closer)}</select></label></section>` : ''}

    <section class="tarjeta"><h2>1. Cliente</h2>
      <div id="cli-busqueda">
        <label>Buscar por nombre, mail o teléfono <input id="cli-buscar" type="search" placeholder="Ej: Juan, juan@mail.com o 1155550000"></label>
        <div id="cli-resultados" class="lista"></div>
      </div>
      <div id="cli-elegido" class="elegido" hidden></div>
      <p><button type="button" id="cli-nuevo-btn" class="enlace">+ Es un cliente nuevo</button></p>
      <div id="cli-form" hidden class="grilla">
        <label>Nombre completo <input id="cli-nombre" type="text"></label>
        <label>Mail <input id="cli-mail" type="email"></label>
        <label>Teléfono <input id="cli-tel" type="tel"></label>
      </div>
    </section>

    <section class="tarjeta"><h2>2. Qué compra</h2>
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
        <label>En cuántas cuotas <select id="n-cuotas"></select></label>
        <label id="bloque-interes">Interés por pagar en cuotas (%) <input id="interes" type="number" min="0" max="100" step="0.01" placeholder="0"></label>
        <label id="bloque-fee">Fee de implementación (USD) <input id="fee" type="number" min="0" step="1"></label>
      </div>
    </section>

    <section class="tarjeta"><h2>3. Precio</h2>
      <div id="desglose" class="desglose">Completá los datos de arriba para ver el precio esperado.</div>
      <div id="avisos-precio"></div>
      <label>Precio final de la venta (USD) <input id="precio-final" type="number" min="0" step="0.01"></label>
      <p class="ayuda" id="ayuda-precio"></p>
    </section>

    <section class="tarjeta"><h2>4. Cuotas</h2>
      <p class="ayuda">Partes iguales cada 30 días desde hoy. Podés cambiar montos y fechas: la suma tiene que dar el precio final.</p>
      <table class="tabla" id="tabla-cuotas"><thead><tr><th>Cuota</th><th>Monto (USD)</th><th>Vence</th></tr></thead><tbody></tbody></table>
      <p id="suma-cuotas" class="suma"></p>
      <button type="button" id="repartir" class="secundario">Repartir en partes iguales</button>
    </section>

    <section class="tarjeta"><h2>5. Seña (opcional)</h2>
      <label class="check"><input type="checkbox" id="sena-check"> Esta venta arranca con una seña</label>
      <p class="ayuda">La seña congela el precio: es el primer cobro de la venta y se aplica a la primera cuota. No se reembolsa.</p>
      <div id="sena-bloque" hidden class="grilla">
        <label>Monto de la seña (USD) <input id="sena-monto" type="number" min="0" step="0.01"></label>
        <label>Medio de pago <select id="sena-medio">${opciones(MEDIOS.map((m) => [m, m]))}</select></label>
        <label>Comprobante (imagen o PDF) <input id="sena-archivo" type="file" accept="image/*,application/pdf"></label>
      </div>
    </section>

    <section class="tarjeta"><h2>6. Notas</h2>
      <label>Notas (opcional) <textarea id="notas" rows="2"></textarea></label>
    </section>

    <div id="problemas" class="problemas" hidden></div>
    <button type="submit" id="guardar" class="principal">Guardar venta</button>
  </form>
  <div id="exito" hidden></div>`;

  // ------------------------------------------------------------------ cliente
  const buscarClientes = debounce(async () => {
    const t = limpiarBusqueda($('#cli-buscar').value);
    const caja = $('#cli-resultados');
    if (t.length < 2) { caja.innerHTML = ''; return; }
    try {
      const filas = await datos(sb.from('clientes').select('id, nombre, mail, telefono')
        .or(`nombre.ilike.%${t}%,mail.ilike.%${t}%,telefono.ilike.%${t}%`).order('nombre').limit(8));
      caja.innerHTML = filas.length
        ? filas.map((c) => `<button type="button" class="fila-lista" data-id="${c.id}">${esc(c.nombre)} <small>${esc(c.mail || '')} ${esc(c.telefono || '')}</small></button>`).join('')
        : '<p class="ayuda">No hay coincidencias. Podés crear el cliente nuevo.</p>';
      $$('.fila-lista', caja).forEach((b) => b.addEventListener('click', () => {
        st.cliente = filas.find((c) => String(c.id) === b.dataset.id);
        st.clienteNuevo = false;
        refrescar();
      }));
    } catch (e) { aviso(e.message, 'error'); }
  });
  $('#cli-buscar').addEventListener('input', buscarClientes);
  $('#cli-nuevo-btn').addEventListener('click', () => { st.clienteNuevo = !st.clienteNuevo; st.cliente = null; refrescar(); });
  ['cli-nombre', 'cli-mail', 'cli-tel'].forEach((id) => $('#' + id).addEventListener('input', refrescar));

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
    reiniciarPrecio();
  });
  $('#rango').addEventListener('change', (e) => { st.rango = e.target.value; cambioPrecio(); });
  $('#modalidad').addEventListener('change', (e) => { st.modalidad = e.target.value; st.nCuotas = 1; reiniciarPrecio(); });
  $('#plazo').addEventListener('change', (e) => { st.plazo = e.target.value; cambioPrecio(); });
  $('#n-cuotas').addEventListener('change', (e) => { st.nCuotas = Number(e.target.value); cambioPrecio(); });
  $('#interes').addEventListener('input', (e) => { st.interes = e.target.value; cambioPrecio(); });
  $('#fee').addEventListener('input', (e) => { st.fee = e.target.value; cambioPrecio(); });
  $('#closer')?.addEventListener('change', (e) => { st.closer = e.target.value; });

  // ------------------------------------------------------------------ precio y cuotas
  let secuencia = 0;
  const simular = debounce(async () => {
    const mi = ++secuencia;
    const individual = st.producto === 'cuenta_individual';
    const p = {
      producto: st.producto, modalidad: st.modalidad, plazo: st.modalidad === 'mensual' ? 'Mensual' : (st.modalidad === 'custom' ? null : st.plazo),
      rango_facturacion: individual ? st.rango : null, cuentas: individual ? [] : st.cuentas.map((c) => ({ rango_facturacion: c.rango })),
      interes_pct: interesVigente(), fee_implementacion: st.modalidad === 'mensual' && st.fee !== '' ? Number(st.fee) : null, fecha: hoy,
    };
    try {
      const r = await datos(sb.rpc('simular_venta', { p }));
      if (mi !== secuencia) return; // llegó una respuesta más nueva
      st.sim = r;
      if (!st.precioManual && r.precio_esperado !== null) fijarPrecio(r.precio_esperado);
      else if (!st.precioManual) fijarPrecio('');
      pintarDesglose();
      refrescar();
    } catch (e) { aviso(e.message, 'error'); }
  }, 200);

  const interesVigente = () => (st.modalidad === 'fundador' && st.nCuotas > 1 && st.interes !== '' ? Number(st.interes) : null);

  function cambioPrecio() { st.sim = null; refrescar(); simular(); }
  function reiniciarPrecio() { st.precioManual = false; st.precioFinal = ''; $('#precio-final').value = ''; st.cuotas = []; dibujarCuotas(); cambioPrecio(); }

  function fijarPrecio(v) {
    st.precioFinal = v === '' ? '' : String(v);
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

  function rehacerCuotas() {
    st.cuotas = repartirCuotas(st.precioFinal, st.nCuotas, hoy);
    dibujarCuotas();
    refrescar();
  }
  $('#repartir').addEventListener('click', rehacerCuotas);

  function dibujarCuotas() {
    $('#tabla-cuotas tbody').innerHTML = st.cuotas.map((c, i) => `
      <tr data-i="${i}"><td>${i + 1}</td>
        <td><input class="q-monto" type="number" min="0" step="0.01" value="${c.monto}"></td>
        <td><input class="q-fecha" type="date" value="${c.vencimiento}"></td></tr>`).join('');
    $$('#tabla-cuotas tbody tr').forEach((tr) => {
      const i = Number(tr.dataset.i);
      $('.q-monto', tr).addEventListener('input', (e) => { st.cuotas[i].monto = e.target.value; refrescar(); });
      $('.q-fecha', tr).addEventListener('input', (e) => { st.cuotas[i].vencimiento = e.target.value; refrescar(); });
    });
  }

  // ------------------------------------------------------------------ seña
  $('#sena-check').addEventListener('change', (e) => { st.sena = e.target.checked; refrescar(); });
  ['sena-monto', 'sena-medio', 'sena-archivo'].forEach((id) => $('#' + id).addEventListener('input', refrescar));

  // ------------------------------------------------------------------ estado de la pantalla
  function problemas() {
    const p = [];
    if (!st.cliente && !st.clienteNuevo) p.push('Elegí un cliente o creá uno nuevo.');
    if (st.clienteNuevo && !$('#cli-nombre').value.trim()) p.push('Falta el nombre del cliente nuevo.');
    if (st.producto === 'cuenta_individual' && !st.rango) p.push('Elegí la facturación mensual del cliente.');
    if (st.producto === 'plan_agencia' && st.cuentas.some((c) => !c.nombre.trim() || !c.rango)) p.push('Cada cuenta de la agencia necesita nombre y facturación.');
    if (st.modalidad === 'mensual' && !(Number(st.fee) > 0)) p.push('Falta el fee de implementación.');
    const final = aCentavos(st.precioFinal);
    if (final <= 0) p.push('Falta el precio final.');
    if (st.cuotas.some((c) => aCentavos(c.monto) <= 0 || !c.vencimiento)) p.push('Todas las cuotas necesitan monto y fecha de vencimiento.');
    else if (final > 0 && sumaCentavos(st.cuotas) !== final) p.push('Las cuotas no suman el precio final.');
    if (st.sena) {
      const m = aCentavos($('#sena-monto').value);
      if (m <= 0) p.push('Falta el monto de la seña.');
      else if (st.cuotas[0] && m > aCentavos(st.cuotas[0].monto)) p.push('La seña no puede ser mayor que la primera cuota.');
      if (!$('#sena-archivo').files.length) p.push('Falta el comprobante de la seña.');
    }
    return p;
  }

  function refrescar() {
    const individual = st.producto === 'cuenta_individual';
    $('#bloque-individual').hidden = !individual;
    $('#bloque-agencia').hidden = individual;
    // modalidades disponibles
    const mods = individual ? [['fundador', 'Fundador (por meses)'], ['mensual', 'Mensual (un solo mes)'], ['custom', 'Precio custom (+1.6M u otro)']] : [['fundador', 'Fundador (por meses)']];
    const selMod = $('#modalidad');
    if (selMod.dataset.prod !== st.producto) { selMod.innerHTML = opciones(mods, st.modalidad); selMod.dataset.prod = st.producto; }
    $('#bloque-plazo').hidden = st.modalidad !== 'fundador';
    $('#bloque-interes').hidden = !(st.modalidad === 'fundador' && st.nCuotas > 1);
    $('#bloque-fee').hidden = st.modalidad !== 'mensual';
    // cantidad de cuotas
    const max = st.modalidad === 'custom' ? 12 : MAX_CUOTAS_FIJAS;
    const selN = $('#n-cuotas');
    if (selN.dataset.max !== String(max)) {
      selN.innerHTML = opciones(Array.from({ length: max }, (_, i) => [i + 1, i === 0 ? '1 (pago único)' : `${i + 1} cuotas`]), st.nCuotas);
      selN.dataset.max = String(max);
    }
    if (st.nCuotas > max) st.nCuotas = max;
    // cliente
    $('#cli-elegido').hidden = !st.cliente;
    $('#cli-elegido').innerHTML = st.cliente ? `<b>${esc(st.cliente.nombre)}</b> <small>${esc(st.cliente.mail || '')} ${esc(st.cliente.telefono || '')}</small> <button type="button" class="enlace" id="cli-cambiar">cambiar</button>` : '';
    $('#cli-cambiar')?.addEventListener('click', () => { st.cliente = null; refrescar(); });
    $('#cli-busqueda').hidden = !!st.cliente || st.clienteNuevo;
    $('#cli-form').hidden = !st.clienteNuevo;
    $('#cli-nuevo-btn').textContent = st.clienteNuevo ? '← Buscar un cliente existente' : '+ Es un cliente nuevo';
    $('#sena-bloque').hidden = !st.sena;
    // precio
    const e = st.sim?.precio_esperado;
    const final = aCentavos(st.precioFinal);
    $('#ayuda-precio').textContent = e == null ? (st.modalidad === 'custom' || st.sim ? 'Este precio lo cargás a mano: la venta queda "a verificar".' : '')
      : (final > 0 && final !== aCentavos(e) ? `Ojo: el precio final no coincide con el esperado (${usd(e)}). La venta va a quedar "a verificar".` : 'Coincide con el precio esperado.');
    // cuotas
    const suma = sumaCentavos(st.cuotas);
    $('#suma-cuotas').textContent = st.cuotas.length ? `Suma de las cuotas: ${usd(suma / 100)} · Precio final: ${usd(final / 100)}` : '';
    $('#suma-cuotas').className = 'suma ' + (st.cuotas.length && suma === final ? 'ok' : 'mal');
    // botón
    const p = problemas();
    const caja = $('#problemas');
    caja.hidden = !p.length;
    caja.innerHTML = p.length ? '<b>Para poder guardar:</b><ul>' + p.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
    $('#guardar').disabled = p.length > 0;
  }

  // ------------------------------------------------------------------ guardar
  $('#form-venta').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (problemas().length) return;
    await conBoton($('#guardar'), async () => {
      const individual = st.producto === 'cuenta_individual';
      const payload = {
        producto: st.producto, modalidad: st.modalidad,
        plazo: st.modalidad === 'mensual' ? 'Mensual' : (st.modalidad === 'custom' ? null : st.plazo),
        rango_facturacion: individual ? st.rango : null,
        cuentas: individual ? [] : st.cuentas.map((c) => ({ nombre_cuenta: c.nombre.trim(), rango_facturacion: c.rango })),
        interes_pct: interesVigente(), fee_implementacion: st.modalidad === 'mensual' ? Number(st.fee) : null,
        precio_final: Number(st.precioFinal), cuotas: st.cuotas.map((c) => ({ monto: Number(c.monto), vencimiento: c.vencimiento })),
        notas: $('#notas').value, closer_mail: esAdmin() ? st.closer : undefined,
      };
      if (st.cliente) payload.cliente_id = st.cliente.id;
      else payload.cliente = { nombre: $('#cli-nombre').value, mail: $('#cli-mail').value, telefono: $('#cli-tel').value };
      if (st.sena) {
        payload.sena = {
          monto: Number($('#sena-monto').value), medio: $('#sena-medio').value, fecha: hoy,
          comprobante_path: await subirComprobante($('#sena-archivo').files[0]),
        };
      }
      const r = await datos(sb.rpc('crear_venta', { p: payload }));
      exito(r);
    });
  });

  function exito(r) {
    $('#form-venta').hidden = true;
    const ex = $('#exito');
    ex.hidden = false;
    ex.innerHTML = `<section class="tarjeta exito"><h1>Venta guardada: <span id="codigo-venta">${esc(r.codigo)}</span></h1>
      <p>Con este código se busca al cliente en Slack y en todo el sistema.</p>
      ${r.a_verificar ? `<p class="aviso-inline">Quedó marcada “a verificar”: ${esc(r.motivo_a_verificar)}. Pedro o Lucas la van a revisar.</p>` : ''}
      ${r.nivel_agencia ? `<p>Nivel de agencia: <b>${esc(r.nivel_agencia)}</b> (${r.descuento_pct}% de descuento).</p>` : ''}
      <p><a class="boton principal" href="#/cobro?venta=${r.id}">Cargar un cobro de esta venta</a>
         <a class="boton secundario" href="#/nueva-venta" id="otra-venta">Cargar otra venta</a></p></section>`;
    $('#otra-venta').addEventListener('click', (e) => { e.preventDefault(); nuevaVenta(raiz); });
    aviso(`Venta ${r.codigo} guardada.`);
  }

  dibujarCuentas();
  refrescar();
}
