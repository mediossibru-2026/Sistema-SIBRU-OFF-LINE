// js/main-admin.js
import { APP_CONFIG } from './config.js';
import { initDB, db } from './db.js';
import { cargarSeedDesdeExcel } from './seed.js';
import { renderTickets, applyTicketFilters, clearTicketFilters, getFilteredTickets, obtenerTicketsDesdeFirestore } from './admin/tickets.js';
import { renderProducts, applyProductFilters, clearProductFilters } from './admin/products.js';
import { renderCashiers, addCashier } from './admin/cashiers.js';
import { loadSettings, saveFolio, addPaymentMethod, regenerateLogo } from './admin/settings.js';
import { exportTicketsResumido, exportTicketsPDF, exportTicketsDetallePDF, exportProductosCSV } from './reports.js';
import { sincronizarAhora } from './sync.js';
import { solicitarAccesoAdmin, isAdminAutenticado, cerrarSesionAdmin } from './auth.js';

console.log('🚀 Admin: Iniciando...');

document.addEventListener('DOMContentLoaded', async () => {
  console.log('✅ DOM cargado');
  try {
    await initDB();
    document.getElementById('user-email').textContent = 'Administrador';
    console.log('✅ DB inicializada');
    setupNavigation();
    setupTicketModule();
    setupProductModule();
    setupCashierModule();
    setupSettingsModule();
    await loadAllData();
    console.log('✅ Datos cargados');
  } catch (error) {
    console.error('❌ Error en inicialización:', error);
    alert('Error al cargar el panel: ' + error.message);
  }
});

async function loadAllData() {
  try {
    await renderTickets();
    await renderProducts();
    await renderCashiers();
    await loadSettings();
    await updateKPIs();
  } catch (error) {
    console.error('❌ Error al cargar datos:', error);
  }
}

async function updateKPIs() {
  try {
    const tickets = await obtenerTicketsDesdeFirestore();
    const hoy = new Date().toDateString();
    const ticketsHoy = tickets.filter(t => new Date(t.fecha).toDateString() === hoy);
    const montoHoy = ticketsHoy.reduce((s, t) => s + (t.total || 0), 0);
    let pending = 0;
    try {
      const pendientes = await db.syncQueue.where('status').equals('pending').toArray();
      const fallidos = await db.syncQueue.where('status').equals('failed').toArray();
      pending = pendientes.length + fallidos.length;
    } catch (e) { pending = 0; }

    const kpiTotal = document.getElementById('kpi-total');
    const kpiHoy = document.getElementById('kpi-hoy');
    const kpiMonto = document.getElementById('kpi-monto');
    const kpiPending = document.getElementById('kpi-pending');
    if (kpiTotal) kpiTotal.textContent = tickets.length;
    if (kpiHoy) kpiHoy.textContent = ticketsHoy.length;
    if (kpiMonto) kpiMonto.textContent = `$${montoHoy.toFixed(2)}`;
    if (kpiPending) kpiPending.textContent = pending;
  } catch (error) {
    console.error('Error al actualizar KPIs:', error);
  }
}

function setupNavigation() {
  const tabs = document.querySelectorAll('.nav-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', async () => {
      // Gate de admin SOLO para la pestaña Cajeros
      if (tab.dataset.module === 'cashiers' && !isAdminAutenticado()) {
        const ok = await solicitarAccesoAdmin();
        if (!ok) return; // canceló o falló
      }

      document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.module').forEach(m => m.classList.add('hidden'));
      const moduleId = `module-${tab.dataset.module}`;
      const moduleEl = document.getElementById(moduleId);
      if (moduleEl) moduleEl.classList.remove('hidden');
      else console.error(`❌ No se encontró el módulo ${moduleId}`);
    });
  });
}

function setupTicketModule() {
  const btnSearch = document.getElementById('btn-search-ticket');
  const btnApply = document.getElementById('btn-apply-filters');
  const btnClear = document.getElementById('btn-clear-filters');
  const btnCsv = document.getElementById('btn-export-csv');
  const btnPdf = document.getElementById('btn-export-pdf');
  const btnDetail = document.getElementById('btn-export-detail');
  const btnSync = document.getElementById('btn-sync-now');

  if (btnSearch) btnSearch.addEventListener('click', applyTicketFilters);
  if (btnApply) btnApply.addEventListener('click', applyTicketFilters);
  if (btnClear) btnClear.addEventListener('click', async () => { clearTicketFilters(); await renderTickets(); });
  if (btnCsv) btnCsv.addEventListener('click', async () => { const t = await getFilteredTickets(); if (t.length === 0) return alert('No hay tickets para exportar'); exportTicketsResumido(t); });
  if (btnPdf) btnPdf.addEventListener('click', async () => { const t = await getFilteredTickets(); if (t.length === 0) return alert('No hay tickets para exportar'); exportTicketsPDF(t); });
  if (btnDetail) btnDetail.addEventListener('click', async () => { const t = await getFilteredTickets(); if (t.length === 0) return alert('No hay tickets para exportar'); exportTicketsDetallePDF(t); });

  if (btnSync) {
    btnSync.addEventListener('click', async () => {
      btnSync.disabled = true; btnSync.textContent = 'Sincronizando...';
      try {
        const res = await sincronizarAhora();
        await renderTickets(); await updateKPIs();
        if (res.error === 'offline') alert('Sin conexión. Los tickets se enviarán automáticamente al reconectar.');
        else if (res.fail > 0) alert(`Sincronización parcial. Éxito: ${res.ok} | Fallidos: ${res.fail}`);
        else alert(`Sincronización completada. ${res.ok} tickets enviados.`);
      } catch (e) { alert('Error: ' + e.message); }
      finally { btnSync.disabled = false; btnSync.textContent = 'Sincronizar Ahora'; }
    });
  }
}

function setupProductModule() {
  const btnSearch = document.getElementById('btn-search-product');
  const btnApply = document.getElementById('btn-apply-product-filters');
  const btnClear = document.getElementById('btn-clear-product-filters');
  const btnReload = document.getElementById('btn-reload-seed');
  const btnExport = document.getElementById('btn-export-products');

  if (btnSearch) btnSearch.addEventListener('click', applyProductFilters);
  if (btnApply) btnApply.addEventListener('click', applyProductFilters);
  if (btnClear) btnClear.addEventListener('click', async () => { clearProductFilters(); await renderProducts(); });
  if (btnReload) btnReload.addEventListener('click', async () => {
    if (confirm('¿Recargar catálogo desde articulos.xlsx? Se conservarán los precios sugeridos editados.')) {
      const n = await cargarSeedDesdeExcel();
      alert(`Catálogo recargado: ${n} productos`);
      await renderProducts();
    }
  });
  if (btnExport) btnExport.addEventListener('click', async () => { const p = await db.products.toArray(); exportProductosCSV(p); });
}

function setupCashierModule() {
  const btnAdd = document.getElementById('btn-add-cashier');
  if (btnAdd) {
    btnAdd.addEventListener('click', async () => {
      const name = document.getElementById('cashier-name').value.trim();
      if (!name) return alert('El nombre es obligatorio');
      await addCashier(name);
      document.getElementById('cashier-name').value = '';
    });
  }
}

function setupSettingsModule() {
  const btnFolio = document.getElementById('btn-save-folio');
  const btnPayment = document.getElementById('btn-add-payment');
  const btnLogo = document.getElementById('btn-regenerate-logo');
  if (btnFolio) btnFolio.addEventListener('click', saveFolio);
  if (btnPayment) btnPayment.addEventListener('click', addPaymentMethod);
  if (btnLogo) btnLogo.addEventListener('click', regenerateLogo);
}

window.toggleProduct = async (clave) => {
  const p = await db.products.get(clave);
  await db.products.update(clave, { activo: !p.activo, updatedAt: new Date().toISOString() });
  await renderProducts();
};

window.deleteProduct = async (clave) => {
  if (confirm('¿Eliminar este producto?')) { await db.products.delete(clave); await renderProducts(); }
};

window.removePayment = async (idx) => {
  const formas = (await db.settings.get('formasPago'))?.value || APP_CONFIG.formasPagoDefault;
  formas.splice(idx, 1);
  await db.settings.put({ key: 'formasPago', value: formas });
  await loadSettings();
};

document.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (e.key === 'ñ' || e.key === 'Ñ' || (e.shiftKey && e.key.toLowerCase() === 'f'))) {
    e.preventDefault(); irAFormasDePago();
  }
});

async function irAFormasDePago() {
  const tabConfig = document.querySelector('.nav-tab[data-module="settings"]');
  const moduleConfig = document.getElementById('module-settings');
  if (!tabConfig || !moduleConfig) return;
  if (moduleConfig.classList.contains('hidden')) { tabConfig.click(); await new Promise(r => setTimeout(r, 100)); }
  const inputPago = document.getElementById('new-payment');
  if (inputPago) { inputPago.focus(); inputPago.select(); inputPago.style.boxShadow = '0 0 0 3px #ffd54f'; setTimeout(() => { inputPago.style.boxShadow = ''; }, 800); }
}

// Botón Salir
document.getElementById('btn-logout')?.addEventListener('click', () => {
  cerrarSesionAdmin();
  window.location.href = 'caja.html';
});
