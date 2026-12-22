// js/caja-auth.js — autenticación 100% offline de CAJERAS + sync a Firestore
import { db } from './db.js';
import { firebaseConfig } from './config.js';

const INTENTOS_MAX = 3;
const BLOQUEO_MS = 2 * 60 * 1000; // 2 minutos
const SESION_KEY = 'sibru_sesion_activa';

function hex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function sha256(texto) {
  const data = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return hex(digest);
}
function generarSalt() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return hex(a);
}
async function calcularHash(pin, salt) {
  return await sha256(salt + ':' + pin);
}

// ---- sesión ----
export function getSesion() {
  try { return JSON.parse(sessionStorage.getItem(SESION_KEY)); }
  catch { return null; }
}
export function haySesionActiva() {
  const s = getSesion();
  if (!s) return false;
  if (s.expiraEn && Date.now() > s.expiraEn) { cerrarSesion(); return false; }
  return true;
}
async function abrirSesion(cajero) {
  const sesion = {
    usuarioId: cajero.usuarioId,
    nombre: cajero.nombre,
    loginAt: new Date().toISOString(),
    expiraEn: Date.now() + 8 * 60 * 60 * 1000,
    sesionId: 'ses_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)
  };
  sessionStorage.setItem(SESION_KEY, JSON.stringify(sesion));
  await db.sesiones.add({
    usuarioId: sesion.usuarioId,
    loginAt: sesion.loginAt,
    logoutAt: null,
    estado: 'activa',
    sesionId: sesion.sesionId
  });
}
export async function cerrarSesion() {
  const s = getSesion();
  if (s) {
    const id = await db.sesiones.where('sesionId').equals(s.sesionId).primaryKeys();
    if (id[0]) await db.sesiones.update(id[0], { logoutAt: new Date().toISOString(), estado: 'cerrada' });
  }
  sessionStorage.removeItem(SESION_KEY);
}

// ---- login ----
export async function login(nombre, pin) {
  const cajero = await db.cajeros.where('nombre').equalsIgnoreCase(nombre).first();
  if (!cajero) return { ok: false, msg: 'Cajero no registrado' };
  if (!cajero.activo) return { ok: false, msg: 'Cuenta desactivada' };
  if (cajero.bloqueadoHasta && Date.now() < cajero.bloqueadoHasta) {
    const min = Math.ceil((cajero.bloqueadoHasta - Date.now()) / 60000);
    return { ok: false, msg: `Bloqueado. Espera ${min} min` };
  }
  const hash = await calcularHash(pin, cajero.salt);
  if (hash === cajero.pinHash) {
    if (cajero.intentosFallidos) await db.cajeros.update(cajero.usuarioId, { intentosFallidos: 0, bloqueadoHasta: null });
    await abrirSesion(cajero);
    return { ok: true };
  }
  const nuevos = (cajero.intentosFallidos || 0) + 1;
  const upd = { intentosFallidos: nuevos };
  if (nuevos >= INTENTOS_MAX) { upd.bloqueadoHasta = Date.now() + BLOQUEO_MS; upd.intentosFallidos = 0; }
  await db.cajeros.update(cajero.usuarioId, upd);
  const rest = INTENTOS_MAX - nuevos;
  return { ok: false, msg: rest > 0 ? `PIN incorrecto. Quedan ${rest} intentos` : 'Cuenta bloqueada 2 min' };
}

// ---- Firestore helpers para cajeros ----
let firestoreRef = null;
async function getFirestore() {
  if (firestoreRef) return firestoreRef;
  const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js');
  const { getFirestore } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js');
  const app = initializeApp(firebaseConfig);
  firestoreRef = getFirestore(app);
  return firestoreRef;
}

export async function sincronizarCajerosAFirestore() {
  try {
    const firestore = await getFirestore();
    const { doc, setDoc } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js');
    const cajeros = await db.cajeros.toArray();
    for (const c of cajeros) {
      await setDoc(doc(firestore, 'config_cajeros', c.usuarioId), c);
    }
    console.log(`✅ ${cajeros.length} cajeros sincronizados a Firestore`);
  } catch (error) {
    console.error('❌ Error al sincronizar cajeros:', error);
  }
}

export async function descargarCajerosDesdeFirestore() {
  try {
    const firestore = await getFirestore();
    const { collection, getDocs } = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js');
    const snapshot = await getDocs(collection(firestore, 'config_cajeros'));
    const cajerosRemotos = snapshot.docs.map(doc => doc.data());
    const cajerosLocales = await db.cajeros.toArray();
    const idsLocales = new Set(cajerosLocales.map(c => c.usuarioId));
    let nuevos = 0;
    for (const c of cajerosRemotos) {
      if (!idsLocales.has(c.usuarioId)) {
        await db.cajeros.add(c);
        nuevos++;
      }
    }
    if (nuevos > 0) console.log(`✅ ${nuevos} cajeros descargados desde Firestore`);
    else console.log('ℹ️ Cajeros locales actualizados');
  } catch (error) {
    console.error('❌ Error al descargar cajeros:', error);
  }
}

// ---- alta (desde panel admin) ----
export async function crearCajero(nombre, pin1, pin2) {
  if (!nombre || !nombre.trim()) return { ok: false, msg: 'Nombre requerido' };
  if (pin1 !== pin2) return { ok: false, msg: 'Los PIN no coinciden' };
  if (!/^\d{6}$/.test(pin1)) return { ok: false, msg: 'El PIN debe ser 6 dígitos numéricos' };
  const existe = await db.cajeros.where('nombre').equalsIgnoreCase(nombre.trim()).first();
  if (existe) return { ok: false, msg: 'Ya existe un cajero con ese nombre' };
  const salt = generarSalt();
  const pinHash = await calcularHash(pin1, salt);
  const usuarioId = 'caj_' + nombre.trim().toLowerCase().replace(/\s+/g, '_') + '_' + Date.now().toString(36);
  await db.cajeros.add({
    usuarioId, nombre: nombre.trim(), salt, pinHash,
    activo: true, intentosFallidos: 0, bloqueadoHasta: null,
    creadoPor: 'admin', creadoEn: new Date().toISOString()
  });
  // Sincronizar a Firestore para que otras PCs lo tengan
  await sincronizarCajerosAFirestore();
  return { ok: true, usuarioId };
}

// ---- reset PIN (admin) ----
export async function resetearPin(usuarioId, pin1, pin2) {
  if (pin1 !== pin2) return { ok: false, msg: 'Los PIN no coinciden' };
  if (!/^\d{6}$/.test(pin1)) return { ok: false, msg: 'El PIN debe ser 6 dígitos numéricos' };
  const salt = generarSalt();
  const pinHash = await calcularHash(pin1, salt);
  await db.cajeros.update(usuarioId, { salt, pinHash, intentosFallidos: 0, bloqueadoHasta: null });
  await sincronizarCajerosAFirestore();
  return { ok: true };
}

// ---- cambio PIN (cajera, valida anterior) ----
export async function cambiarPin(usuarioId, pinActual, pinNuevo, pinConfirmar) {
  const c = await db.cajeros.get(usuarioId);
  if (!c) return { ok: false, msg: 'Usuario no encontrado' };
  const hashActual = await calcularHash(pinActual, c.salt);
  if (hashActual !== c.pinHash) return { ok: false, msg: 'PIN actual incorrecto' };
  if (pinNuevo !== pinConfirmar) return { ok: false, msg: 'La confirmación no coincide' };
  if (!/^\d{6}$/.test(pinNuevo)) return { ok: false, msg: 'El PIN debe ser 6 dígitos numéricos' };
  return resetearPin(usuarioId, pinNuevo, pinConfirmar);
}

export async function setActivo(usuarioId, activo) {
  await db.cajeros.update(usuarioId, { activo });
  await sincronizarCajerosAFirestore();
  return { ok: true };
}
export async function listarCajeros() {
  return db.cajeros.toArray();
}
