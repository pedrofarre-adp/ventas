// Acceso a Supabase: cliente, sesión, datos de configuración y comprobantes.
import { mensajeError, escalar } from './util.js';

const cfg = window.ADPULZE_CONFIG;

export const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
  db: { schema: 'ventas' },
  auth: { flowType: 'pkce', storageKey: 'adpulze-ventas-auth', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
});

/** Estado compartido de la sesión: quién entró y la configuración de precios. */
export const estado = { sesion: null, persona: null, rangos: [], plazos: [], config: {} };

export const esAdmin = () => estado.persona?.rol === 'admin';
export const miMail = () => estado.persona?.mail ?? '';

/** Espera una consulta de supabase-js y devuelve los datos, o lanza un error con mensaje claro. */
export async function datos(consulta) {
  const { data, error } = await consulta;
  if (error) {
    const e = new Error(mensajeError(error));
    e.original = error;
    throw e;
  }
  return data;
}

export function entrarConGoogle() {
  return sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + window.location.pathname, queryParams: { hd: cfg.DOMINIO, prompt: 'select_account' } },
  });
}

export const salir = () => sb.auth.signOut();

/** Carga la persona (por mail) y la configuración de precios. Devuelve false si el mail no es del equipo. */
export async function iniciarSesion() {
  const { data } = await sb.auth.getSession();
  estado.sesion = data.session;
  if (!estado.sesion) return 'sin_sesion';
  const mail = (estado.sesion.user.email || '').toLowerCase();
  const filas = await datos(sb.from('personas_equipo').select('*').eq('mail', mail).eq('activo', true));
  if (!filas.length) return 'no_autorizado';
  estado.persona = filas[0];
  const [tarifas, config] = await Promise.all([
    datos(sb.from('tarifas').select('rango_facturacion, orden, vigente_desde').order('orden')),
    datos(sb.from('config_ventas').select('clave, valor')),
  ]);
  estado.rangos = [...new Map(tarifas.map((t) => [t.rango_facturacion, t.orden])).keys()];
  estado.config = Object.fromEntries(config.map((c) => [c.clave, Number(c.valor)]));
  estado.plazos = Object.keys(estado.config).filter((k) => k.startsWith('meses_') && k !== 'meses_Mensual').map((k) => ({ nombre: k.slice(6), meses: estado.config[k] }))
    .sort((a, b) => a.meses - b.meses);
  return 'ok';
}

// ---------------------------------------------------------------------------
// Comprobantes (Supabase Storage, bucket privado "comprobantes")
// ---------------------------------------------------------------------------

const TIPOS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const MAX_PDF = 5 * 1024 * 1024;

/** Reduce una imagen a ~150 KB: lado mayor 1600 px y JPEG. Los PDF se suben tal cual (hasta 5 MB). */
export async function comprimirComprobante(archivo) {
  if (!TIPOS[archivo.type]) throw new Error('El comprobante tiene que ser una imagen (JPG, PNG, WEBP) o un PDF.');
  if (archivo.type === 'application/pdf') {
    if (archivo.size > MAX_PDF) throw new Error('El PDF pesa más de 5 MB. Sacale una captura o comprimilo.');
    return { blob: archivo, tipo: archivo.type, ext: 'pdf' };
  }
  const bmp = await createImageBitmap(archivo);
  const { ancho, alto } = escalar(bmp.width, bmp.height, 1600);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ancho, alto);
  ctx.drawImage(bmp, 0, 0, ancho, alto);
  const blob = await new Promise((res) => lienzo.toBlob(res, 'image/jpeg', 0.72));
  if (blob && blob.size < archivo.size) return { blob, tipo: 'image/jpeg', ext: 'jpg' };
  return { blob: archivo, tipo: archivo.type, ext: TIPOS[archivo.type] };
}

/** Comprime y sube un comprobante. Devuelve la ruta que se guarda en el cobro. */
export async function subirComprobante(archivo) {
  const { blob, tipo, ext } = await comprimirComprobante(archivo);
  const hoy = new Date().toISOString().slice(0, 7);
  const ruta = `${hoy}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('comprobantes').upload(ruta, blob, { contentType: tipo, upsert: false });
  if (error) throw new Error('No se pudo subir el comprobante: ' + mensajeError(error));
  return ruta;
}

export async function urlComprobante(ruta) {
  const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(ruta, 300);
  if (error) throw new Error('No se pudo abrir el comprobante: ' + mensajeError(error));
  return data.signedUrl;
}
