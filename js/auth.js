// js/auth.js — Gate de contraseña maestra para la pestaña Cajeros
import { db } from './db.js';

const ADMIN_HASH_KEY = 'adminMasterHash';
const ADMIN_SALT_KEY = 'adminMasterSalt';
const ADMIN_SESSION_KEY = 'admin_auth_ok';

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
async function calcularHash(password, salt) {
  return await sha256(salt + ':' + password);
}

export function isAdminAutenticado() {
  return sessionStorage.getItem(ADMIN_SESSION_KEY) === 'true';
}

export async function hayContraseñaMaestra() {
  const h = await db.settings.get(ADMIN_HASH_KEY);
  return !!h?.value;
}

async function guardarContraseñaMaestra(password) {
  const salt = generarSalt();
  const hash = await calcularHash(password, salt);
  await db.settings.bulkPut([
    { key: ADMIN_HASH_KEY, value: hash },
    { key: ADMIN_SALT_KEY, value: salt }
  ]);
}

async function verificarContraseñaMaestra(password) {
  const h = await db.settings.get(ADMIN_HASH_KEY);
  const s = await db.settings.get(ADMIN_SALT_KEY);
  if (!h?.value || !s?.value) return false;
  const hash = await calcularHash(password, s.value);
  return hash === h.value;
}

function mostrarModalAdmin(esOnboarding) {
  return new Promise((resolve) => {
    const modal = document.getElementById('modal-admin-auth');
    const titulo = document.getElementById('admin-auth-title');
    const msg = document.getElementById('admin-auth-msg');
    const label = document.getElementById('admin-auth-label');
    const input = document.getElementById('admin-auth-password');
    const error = document.getElementById('admin-auth-error');
    const btn = document.getElementById('btn-admin-auth');

    if (esOnboarding) {
      titulo.textContent = 'Configurar acceso de administrador';
      msg.textContent = 'Define una contraseña maestra (mínimo 12 caracteres). Se usará para proteger la gestión de cajeros.';
      label.textContent = 'Nueva contraseña maestra';
    } else {
      titulo.textContent = 'Acceso restringido';
      msg.textContent = 'Ingresa la contraseña maestra para gestionar cajeros.';
      label.textContent = 'Contraseña maestra';
    }

    input.value = '';
    error.textContent = '';
    modal.classList.remove('hidden');
    input.focus();

    const handler = async () => {
      const pwd = input.value;
      if (esOnboarding) {
        if (pwd.length < 12) { error.textContent = 'Mínimo 12 caracteres'; return; }
        await guardarContraseñaMaestra(pwd);
        sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
        modal.classList.add('hidden');
        btn.removeEventListener('click', handler);
        input.removeEventListener('keydown', keyHandler);
        resolve(true);
      } else {
        const ok = await verificarContraseñaMaestra(pwd);
        if (ok) {
          sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
          modal.classList.add('hidden');
          btn.removeEventListener('click', handler);
          input.removeEventListener('keydown', keyHandler);
          resolve(true);
        } else {
          error.textContent = 'Contraseña incorrecta';
          input.value = '';
          input.focus();
        }
      }
    };
    const keyHandler = (e) => { if (e.key === 'Enter') handler(); };

    btn.addEventListener('click', handler);
    input.addEventListener('keydown', keyHandler);
  });
}

export async function solicitarAccesoAdmin() {
  if (isAdminAutenticado()) return true;
  const existe = await hayContraseñaMaestra();
  return await mostrarModalAdmin(!existe);
}

export function cerrarSesionAdmin() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
}

// Compatibilidad con el main-admin.js original
export const auth = null;
export const ADMIN_EMAILS = ['admin@gruposibru.com'];
export async function signOut() {
  cerrarSesionAdmin();
  window.location.href = 'caja.html';
}
