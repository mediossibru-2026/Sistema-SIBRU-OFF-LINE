// js/admin/cashiers.js — Gestión de cajeros con PIN (doble verificación)
import { db } from '../db.js';
import { crearCajero, resetearPin, setActivo, listarCajeros } from '../caja-auth.js';

let pinCallback = null; // callback del modal de PIN

// ---- Render ----
export async function renderCashiers() {
  const cajeros = await listarCajeros();
  const tbody = document.getElementById('cashiers-body');
  const listDiv = document.getElementById('cashiers-list');

  if (!tbody || !listDiv) return;
  tbody.innerHTML = '';
  listDiv.innerHTML = '';

  if (cajeros.length === 0) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#888;padding:20px">No hay cajeros registrados. Agrega el primero.</td></tr>';
    return;
  }

  cajeros.forEach(c => {
    const tr = document.createElement('tr');
    const estadoHtml = c.activo
      ? '<span class="status-badge status-active">Activo</span>'
      : '<span class="status-badge status-paused">Pausado</span>';
    const toggleBtn = c.activo
      ? `<button class="btn-icon danger" onclick="window.toggleCashierStatus('${c.usuarioId}')">⏸️</button>`
      : `<button class="btn-icon success" onclick="window.toggleCashierStatus('${c.usuarioId}')">▶️</button>`;
    tr.innerHTML = `
      <td>${c.nombre}</td>
      <td>${estadoHtml}</td>
      <td>
        ${toggleBtn}
        <button class="btn-icon" style="background:#1976d2;color:white;border:none;padding:5px 10px;border-radius:4px;cursor:pointer;margin-left:5px" onclick="window.resetPinCajero('${c.usuarioId}')">🔑 Reset PIN</button>
      </td>`;
    tbody.appendChild(tr);

    const div = document.createElement('div');
    div.className = 'cashier-item';
    div.innerHTML = `<strong>${c.nombre}</strong> — ${c.activo ? 'Activo' : 'Pausado'}`;
    listDiv.appendChild(div);
  });
}

// ---- Alta (abre modal de PIN) ----
export async function addCashier(nombre) {
  if (!nombre || !nombre.trim()) { alert('El nombre es obligatorio'); return; }
  const existe = (await listarCajeros()).find(c => c.nombre.toLowerCase() === nombre.trim().toLowerCase());
  if (existe) { alert('Ya existe un cajero con ese nombre'); return; }

  abrirModalPin(`Asignar PIN a ${nombre}`, async (pin) => {
    const r = await crearCajero(nombre.trim(), pin, pin);
    if (r.ok) {
      alert(`✅ Cajero "${nombre.trim()}" creado correctamente`);
      await renderCashiers();
    } else {
      alert('Error: ' + r.msg);
    }
  });
}

// ---- Toggle activo/inactivo ----
export async function toggleCashier(usuarioId) {
  const c = await db.cajeros.get(usuarioId);
  if (!c) return;
  await setActivo(usuarioId, !c.activo);
  await renderCashiers();
}

// ---- Reset PIN (abre modal de PIN) ----
export async function resetPinCajero(usuarioId) {
  const c = await db.cajeros.get(usuarioId);
  if (!c) { alert('Cajero no encontrado'); return; }
  abrirModalPin(`Nuevo PIN para ${c.nombre}`, async (pin) => {
    const r = await resetearPin(usuarioId, pin, pin);
    if (r.ok) {
      alert(`✅ PIN de "${c.nombre}" actualizado`);
    } else {
      alert('Error: ' + r.msg);
    }
  });
}

// ---- Modal de PIN (doble verificación) ----
function abrirModalPin(titulo, callback) {
  pinCallback = callback;
  document.getElementById('pin-modal-title').textContent = titulo;
  document.getElementById('pin-step-label').textContent = 'Paso 1: Ingresa tu PIN (6 dígitos)';
  document.getElementById('pin-input-1').value = '';
  document.getElementById('pin-input-2').value = '';
  document.getElementById('pin-input-2').style.display = 'none';
  document.getElementById('pin-input-1').style.display = 'block';
  document.getElementById('pin-error').textContent = '';
  document.getElementById('modal-pin-cajera').classList.remove('hidden');
  document.getElementById('pin-input-1').focus();
}

window.cerrarModalPin = function() {
  pinCallback = null;
  document.getElementById('modal-pin-cajera').classList.add('hidden');
};

function setupModalPin() {
  const btn = document.getElementById('btn-pin-confirm');
  const input1 = document.getElementById('pin-input-1');
  const input2 = document.getElementById('pin-input-2');
  const label = document.getElementById('pin-step-label');
  const error = document.getElementById('pin-error');

  btn.addEventListener('click', async () => {
    const v1 = input1.value;
    const v2 = input2.value;

    if (input2.style.display === 'none') {
      // Paso 1 → validar formato y pasar al paso 2
      if (!/^\d{6}$/.test(v1)) { error.textContent = 'El PIN debe ser 6 dígitos numéricos'; return; }
      input1.style.display = 'none';
      input2.style.display = 'block';
      label.textContent = 'Paso 2: Confirma tu PIN';
      error.textContent = '';
      input2.value = '';
      input2.focus();
    } else {
      // Paso 2 → comparar y ejecutar callback
      if (v1 !== v2) { error.textContent = 'Los PIN no coinciden. Intenta de nuevo.'; input2.value = ''; input2.focus(); return; }
      const cb = pinCallback;
      window.cerrarModalPin();
      if (cb) await cb(v1);
    }
  });

  input1.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
  input2.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
}

// Inicializar listeners del modal PIN al cargar
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('modal-pin-cajera')) setupModalPin();
});

// Exponer funciones globales para onclick en tablas
window.toggleCashierStatus = toggleCashier;
window.resetPinCajero = resetPinCajero;
