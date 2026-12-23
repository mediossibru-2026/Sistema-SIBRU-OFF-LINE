// js/facturacion/main-facturacion.js
import { procesarArchivoExcel } from './importador.js';
import { imprimirTicketIndividual, imprimirLote } from './impresor.js';
import { actualizarTicketsDB } from './indexeddb.js';
import {
  aplicarFiltrosReporte,
  generarReporteFormaPago,
  generarReporteCliente,
  generarReporteFacturaSAT,
  generarReporteDetalle,
  renderizarReporte,
  exportarReporteCSV,
  exportarReportePDF
} from './reportes.js';
import { renderizarConfiguracion, setupConfiguracion } from './configuracion.js';
import {
  obtenerTickets, guardarTicketsLote, actualizarTickets,
  reservarRangoFolios, obtenerSeries, registrarAuditoria, setSerie,
  registrarImportacion, sincronizarDesdeFirebase, sincronizarHaciaFirebase, contarTickets
} from './firestore-fact.js';

const SERIES_MENSUALES = {
  0: 'EN', 1: 'FE', 2: 'MR', 3: 'AB', 4: 'MY', 5: 'JN',
  6: 'JL', 7: 'AG', 8: 'SP', 9: 'OC', 10: 'NV', 11: 'DC'
};

let facturas = [];
let ticketsSeleccionados = new Set();
let ticketsPendientesAsignacion = [];
let nuevasFacturasTemp = [];
let duplicadosTemp = [];
let reporteActual = null;
let tipoReporteActual = 'forma-pago';

let paginaActual = 1;
const TICKETS_POR_PAGINA = 50;
let datosFiltrados = [];
let mostrarFoliados = false;
let ultimoRangoHasta = 0;

function claveSerie(fecha) {
  const d = new Date(fecha);
  const serie = SERIES_MENSUALES[d.getMonth()] || 'EN';
  return `${serie}-${d.getFullYear()}`;
}

function formatoFolio(clave, numero) {
  const [serie, anio] = clave.split('-');
  const yy = String(anio).slice(-2);
  return `${serie}${yy}-${String(numero).padStart(4, '0')}`;
}

function claveActual() {
  return claveSerie(new Date());
}

function formatMoneda(valor) {
  if (valor === null || valor === undefined || isNaN(valor)) return '$0.00';
  return '$' + Number(valor).toLocaleString('es-MX', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

function ticketKey(f) { return `${f.numero_factura}_${f.ticket_microsip}`; }

document.addEventListener('DOMContentLoaded', async () => {
  await cargarConfiguracion();
  setupEventListeners();
  await cargarFacturas();
});

async function cargarConfiguracion() {
  const series = await obtenerSeries();
  const clave = claveActual();
  const sig = series[clave] || 1;
  document.getElementById('serie-activa').textContent = clave.split('-')[0];
  document.getElementById('siguiente-folio').textContent = formatoFolio(clave, sig);
}

function setupEventListeners() {
  function on(id, event, fn) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, fn);
    else console.warn(`Elemento no encontrado: ${id}`);
  }

  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  on('btn-importar', 'click', () => document.getElementById('file-import').click());

  document.getElementById('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await importarArchivo(file);
    e.target.value = '';
  });

  on('btn-asignar-folios', 'click', asignarFolios);
  on('btn-historial', 'click', abrirHistorial);
  on('btn-exportar-csv', 'click', exportarCSV);
  on('btn-exportar-pdf', 'click', exportarPDF);
  on('btn-descargar', 'click', descargarDesdeFirebase);
  on('btn-subir', 'click', subirAFirebase);

  ['filter-fecha-desde','filter-fecha-hasta','filter-forma-pago'].forEach(id =>
    on(id, 'change', () => { paginaActual = 1; aplicarFiltros(); }));
  ['filter-folio-fuera','filter-folio-sat','filter-cliente'].forEach(id =>
    on(id, 'input', () => { paginaActual = 1; aplicarFiltros(); }));

  const btnLimpiar = document.createElement('button');
  btnLimpiar.className = 'btn-limpiar';
  btnLimpiar.textContent = 'Limpiar filtros';
  btnLimpiar.addEventListener('click', () => { paginaActual = 1; limpiarFiltros(); });
  document.querySelector('.filters-panel').appendChild(btnLimpiar);

  const rangeWrap = document.createElement('div');
  rangeWrap.style.cssText = `
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: nowrap;
    justify-content: flex-end;
    margin-top: 10px;
  `;
  rangeWrap.innerHTML = `
    <button id="btn-rango-5k" style="padding: 5px 10px; font-size: 12px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Primeros 5,000</button>
    <button id="btn-rango-sig" style="padding: 5px 10px; font-size: 12px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Siguientes 5,000</button>
    <button id="btn-rango-todos" style="padding: 5px 10px; font-size: 12px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Todos</button>
    <span style="font-size: 12px; color: #555; margin-left: 8px;">Desde:</span>
    <input type="number" id="range-from" min="1" value="1" style="width: 60px; padding: 4px 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;">
    <span style="font-size: 12px; color: #555;">Hasta:</span>
    <input type="number" id="range-to" min="1" value="5000" style="width: 60px; padding: 4px 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;">
    <button id="btn-rango-custom" style="padding: 5px 10px; font-size: 12px; background: #2e7d32; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Seleccionar rango</button>
  `;
  document.querySelector('.filters-panel').appendChild(rangeWrap);

  on('btn-rango-5k', 'click', () => seleccionarRango(1, 5000));
  on('btn-rango-sig', 'click', () => seleccionarRango(ultimoRangoHasta + 1, ultimoRangoHasta + 5000));
  on('btn-rango-custom', 'click', () => {
    const f = parseInt(document.getElementById('range-from').value) || 1;
    const t = parseInt(document.getElementById('range-to').value) || f;
    if (t < f) { alert('El rango no es válido'); return; }
    seleccionarRango(f, t);
  });
  on('btn-rango-todos', 'click', () => {
    const pendientes = datosFiltrados.filter(x => !x.folio_fuera_de_linea);
    seleccionarRango(1, pendientes.length);
  });

  const btnImprimirLote = document.createElement('button');
  btnImprimirLote.className = 'btn-imprimir-lote';
  btnImprimirLote.textContent = 'Imprimir seleccionados';
  btnImprimirLote.addEventListener('click', imprimirSeleccionados);
  document.querySelector('.filters-panel').appendChild(btnImprimirLote);

  on('btn-quitar-seleccion', 'click', quitarSeleccion);

  on('select-all', 'change', (e) => {
    if (e.target.checked) {
      datosFiltrados.forEach(f => ticketsSeleccionados.add(ticketKey(f)));
    } else {
      datosFiltrados.forEach(f => ticketsSeleccionados.delete(ticketKey(f)));
    }
    renderizarTabla(datosFiltrados);
    actualizarContadorSeleccionados();
  });

  on('toggle-foliados', 'change', (e) => {
    mostrarFoliados = e.target.checked;
    aplicarFiltros();
  });

  on('btn-prev', 'click', () => {
    if (paginaActual > 1) { paginaActual--; renderizarTabla(datosFiltrados); }
  });
  on('btn-next', 'click', () => {
    const totalPages = Math.ceil(datosFiltrados.length / TICKETS_POR_PAGINA);
    if (paginaActual < totalPages) { paginaActual++; renderizarTabla(datosFiltrados); }
  });

  on('btn-cerrar-duplicados', 'click', () => document.getElementById('modal-duplicados').classList.add('hidden'));
  on('btn-actualizar', 'click', () => procesarDuplicados('actualizar'));
  on('btn-ignorar', 'click', () => procesarDuplicados('ignorar'));
  on('btn-rechazar', 'click', () => procesarDuplicados('rechazar'));

  on('btn-cerrar-validacion', 'click', () => document.getElementById('modal-validacion').classList.add('hidden'));
  on('btn-cancelar-validacion', 'click', () => document.getElementById('modal-validacion').classList.add('hidden'));
  on('btn-continuar-validacion', 'click', () => {
    document.getElementById('modal-validacion').classList.add('hidden');
    mostrarConfirmacion();
  });

  on('btn-cerrar-confirmacion', 'click', () => document.getElementById('modal-confirmacion').classList.add('hidden'));
  on('btn-cancelar-confirmacion', 'click', () => document.getElementById('modal-confirmacion').classList.add('hidden'));
  on('btn-ejecutar-asignacion', 'click', async () => {
    if (confirm('Esta accion no se puede deshacer. ¿Confirmar asignacion de folios?')) {
      await ejecutarAsignacion();
    }
  });

  on('btn-cerrar-resultado', 'click', () => document.getElementById('modal-resultado').classList.add('hidden'));
  on('btn-cerrar-resultado-footer', 'click', () => document.getElementById('modal-resultado').classList.add('hidden'));

  on('btn-cerrar-ver', 'click', () => document.getElementById('modal-ver-detalle').classList.add('hidden'));
  on('btn-cerrar-ver-footer', 'click', () => document.getElementById('modal-ver-detalle').classList.add('hidden'));
  on('btn-imprimir-desde-modal', 'click', async () => {
    document.getElementById('modal-ver-detalle').classList.add('hidden');
    if (window._ticketActual) await imprimirTicketIndividual(window._ticketActual);
  });

  on('btn-cerrar-historial', 'click', () => document.getElementById('modal-historial').classList.add('hidden'));
  on('btn-cerrar-historial-footer', 'click', () => document.getElementById('modal-historial').classList.add('hidden'));

  document.querySelectorAll('.reporte-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.reporte-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      tipoReporteActual = btn.dataset.reporte;
      const titulos = {
        'forma-pago': 'Totales por Forma de Pago',
        'cliente': 'Totales por Cliente',
        'factura-sat': 'Totales por Factura SAT',
        'detalle': 'Tickets Detallados'
      };
      document.getElementById('reporte-titulo').textContent = titulos[tipoReporteActual];
    });
  });
  on('btn-generar-reporte', 'click', generarReporte);
  on('btn-limpiar-rep', 'click', limpiarFiltrosReporte);
  on('btn-exp-csv', 'click', () => exportarReporteCSV(reporteActual));
  on('btn-exp-pdf', 'click', () => exportarReportePDF(reporteActual));

  setupConfiguracion();
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.nav-tab[data-tab="${tabName}"]`).classList.add('active');
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.getElementById(`tab-${tabName}`).classList.add('active');
  if (tabName === 'configuracion') renderizarConfiguracion(facturas);
}

async function cargarFacturas() {
  try {
    const count = await contarTickets();
    
    if (count === 0) {
      console.log('📦 IndexedDB vacío. Buscando respaldo local...');
      
      const spinner = document.createElement('div');
      spinner.id = 'spinner-overlay';
      spinner.className = 'spinner-overlay';
      spinner.innerHTML = `
        <div class="spinner"></div>
        <div class="spinner-texto">Primera configuración...</div>
        <div class="spinner-sub" id="spinner-sub">Buscando respaldo local</div>
      `;
      document.body.appendChild(spinner);
      
      try {
        const resp = await fetch('respaldo.json');
        
        if (!resp.ok) {
          throw new Error(`No se encontró respaldo.json (HTTP ${resp.status})`);
        }
        
        document.getElementById('spinner-sub').textContent = 'Descargando respaldo...';
        const data = await resp.json();
        
        if (!Array.isArray(data.facturas)) {
          throw new Error('El archivo respaldo.json no tiene el formato esperado');
        }
        
        document.getElementById('spinner-sub').textContent = `Importando ${data.facturas.length.toLocaleString('es-MX')} tickets (solo local)...`;
        
        // ✅ IMPORTAR SOLO A INDEXEDDB (sin tocar Firestore)
        const { guardarTicketsSoloLocal, setSerieSoloLocal } = await import('./firestore-fact.js');
        
        await guardarTicketsSoloLocal(data.facturas, (p, t) => {
          document.getElementById('spinner-sub').textContent = 
            `Importando ${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')} tickets`;
        });
        
        // ✅ IMPORTAR SERIES SOLO LOCAL
        if (data.series) {
          document.getElementById('spinner-sub').textContent = 'Restaurando series (solo local)...';
          for (const [clave, valor] of Object.entries(data.series)) {
            await setSerieSoloLocal(clave, valor);
          }
        }
        
        spinner.remove();
        alert(`✅ Configuración automática completada.\n\nSe importaron ${data.facturas.length.toLocaleString('es-MX')} tickets a IndexedDB local.\n\nRecarga la página para continuar.`);
        location.reload();
        return;
        
      } catch (e) {
        spinner.remove();
        console.error('Error al cargar respaldo local:', e);
        
        const usarFirebase = confirm(
          `No se encontró respaldo.json en el servidor.\n\n` +
          `Error: ${e.message}\n\n` +
          `¿Deseas descargar los datos desde Firebase?\n` +
          `⚠️ Esto consumirá ~32,000 lecturas de tu cuota diaria.`
        );
        
        if (usarFirebase) {
          const spinner2 = document.createElement('div');
          spinner2.id = 'spinner-overlay';
          spinner2.className = 'spinner-overlay';
          spinner2.innerHTML = `
            <div class="spinner"></div>
            <div class="spinner-texto">Descargando desde Firebase...</div>
            <div class="spinner-sub" id="spinner-sub">Preparando</div>
          `;
          document.body.appendChild(spinner2);
          
          try {
            const resultado = await sincronizarDesdeFirebase((p, t, msg) => {
              document.getElementById('spinner-sub').textContent = 
                `${msg} ${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')}`;
            });
            spinner2.remove();
            alert(`Sincronización completada: ${resultado.tickets} tickets.`);
          } catch (e2) {
            spinner2.remove();
            alert('Error al descargar desde Firebase: ' + e2.message);
          }
        } else {
          alert('Configuración cancelada. Sube respaldo.json al servidor o contacta al administrador.');
        }
        return;
      }
    }
    
    facturas = await obtenerTickets();
    aplicarFiltros();
    actualizarKPIs();
    actualizarFiltroClientes();
  } catch (e) {
    console.error('Error al cargar:', e);
    alert('Error al cargar datos: ' + e.message);
  }
}
    
    // IndexedDB ya tiene datos: cargar normal
    facturas = await obtenerTickets();
    aplicarFiltros();
    actualizarKPIs();
    actualizarFiltroClientes();
  } catch (e) {
    console.error('Error al cargar:', e);
    alert('Error al cargar datos: ' + e.message);
  }
}

async function descargarDesdeFirebase() {
  if (!confirm('Descargar datos desde Firebase? Se actualizará el IndexedDB local.')) return;
  const ov = document.createElement('div');
  ov.id = 'spinner-overlay';
  ov.className = 'spinner-overlay';
  ov.innerHTML = `
    <div class="spinner"></div>
    <div class="spinner-texto">Descargando desde Firebase...</div>
    <div class="spinner-sub" id="spinner-sub">Preparando</div>
  `;
  document.body.appendChild(ov);
  try {
    const resultado = await sincronizarDesdeFirebase((p, t, msg) => {
      document.getElementById('spinner-sub').textContent = `${msg} ${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')}`;
    });
    ov.remove();
    await cargarFacturas();
    alert(`Descarga completada: ${resultado.tickets} tickets.`);
  } catch (e) {
    ov.remove();
    alert('Error al descargar: ' + e.message);
  }
}

async function subirAFirebase() {
  const pendientes = facturas.filter(f => f.dirty === true);
  if (pendientes.length === 0) {
    alert('No hay cambios pendientes de subir. Todo ya está sincronizado en Firebase.');
    return;
  }
  const total = facturas.length;
  if (!confirm(`Se subirán SOLO ${pendientes.length} tickets con cambios (de ${total.toLocaleString('es-MX')} en cache).\nCosto: ~${pendientes.length} escrituras.\n\n¿Continuar?`)) return;

  const ov = document.createElement('div');
  ov.id = 'spinner-overlay';
  ov.className = 'spinner-overlay';
  ov.innerHTML = `
    <div class="spinner"></div>
    <div class="spinner-texto">Subiendo cambios...</div>
    <div class="spinner-sub" id="spinner-sub">0 de ${pendientes.length}</div>
  `;
  document.body.appendChild(ov);
  try {
    await actualizarTickets(pendientes);
    pendientes.forEach(f => { f.dirty = false; });
    await actualizarTicketsDB(pendientes);
    ov.remove();
    alert(`${pendientes.length} tickets con cambios subidos a Firebase.`);
  } catch (e) {
    ov.remove();
    alert('Error al subir: ' + e.message);
  }
}

async function importarArchivo(file) {
  try {
    const ov = document.createElement('div');
    ov.id = 'spinner-overlay';
    ov.className = 'spinner-overlay';
    ov.innerHTML = `
      <div class="spinner"></div>
      <div class="spinner-texto" id="spinner-texto">Procesando archivo...</div>
      <div class="spinner-sub" id="spinner-sub">Leyendo ${file.name}</div>
    `;
    document.body.appendChild(ov);

    const nuevas = await procesarArchivoExcel(file);
    document.getElementById('spinner-texto').textContent = 'Agrupando tickets...';
    document.getElementById('spinner-sub').textContent = `${nuevas.length} filas procesadas`;

    const existentes = new Set(facturas.map(ticketKey));
    const duplicados = nuevas.filter(f => existentes.has(ticketKey(f)));
    nuevasFacturasTemp = nuevas;
    duplicadosTemp = duplicados;

    if (duplicados.length > 0) {
      ov.remove();
      document.getElementById('duplicados-count').textContent = duplicados.length;
      document.getElementById('duplicados-list').innerHTML = duplicados.map(f =>
        `<div class="duplicado-item"><strong>${f.numero_factura}</strong> - ${f.cliente} - ${formatMoneda(f.total)}</div>`
      ).join('');
      document.getElementById('modal-duplicados').classList.remove('hidden');
    } else {
      document.getElementById('spinner-texto').textContent = 'Guardando...';
      document.getElementById('spinner-sub').textContent = `0 de ${nuevas.length}`;

      await guardarTicketsLote(nuevas, (p, t) => {
        document.getElementById('spinner-texto').textContent = 'Guardando...';
        document.getElementById('spinner-sub').textContent = `${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')} tickets`;
      });

      await registrarImportacion({ archivo: file.name, cantidad: nuevas.length, usuario: 'admin@gruposibru.com' });

      ov.remove();
      await cargarFacturas();
      document.getElementById('ultima-importacion').textContent = new Date().toLocaleString('es-MX');
    }
  } catch (error) {
    const ov = document.getElementById('spinner-overlay');
    if (ov) ov.remove();
    console.error('Error al importar:', error);
    alert('Error al importar: ' + error.message);
  }
}

async function procesarDuplicados(accion) {
  document.getElementById('modal-duplicados').classList.add('hidden');
  if (accion === 'rechazar') return;

  let aGuardar;
  if (accion === 'ignorar') {
    const dup = new Set(duplicadosTemp.map(ticketKey));
    aGuardar = nuevasFacturasTemp.filter(f => !dup.has(ticketKey(f)));
  } else {
    aGuardar = nuevasFacturasTemp;
  }

  if (aGuardar.length > 0) {
    const ov = document.createElement('div');
    ov.id = 'spinner-overlay';
    ov.className = 'spinner-overlay';
    ov.innerHTML = `
      <div class="spinner"></div>
      <div class="spinner-texto" id="spinner-texto">Guardando...</div>
      <div class="spinner-sub" id="spinner-sub">0 de ${aGuardar.length}</div>
    `;
    document.body.appendChild(ov);

    await guardarTicketsLote(aGuardar, (p, t) => {
      document.getElementById('spinner-sub').textContent = `${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')} tickets`;
    });

    await registrarImportacion({ archivo: 're-importacion', cantidad: aGuardar.length, usuario: 'admin@gruposibru.com' });

    ov.remove();
  }

  await cargarFacturas();
  document.getElementById('ultima-importacion').textContent = new Date().toLocaleString('es-MX');
}

function aplicarFiltros() {
  const fd = document.getElementById('filter-fecha-desde').value;
  const fh = document.getElementById('filter-fecha-hasta').value;
  const ff = document.getElementById('filter-folio-fuera').value.toLowerCase();
  const fs = document.getElementById('filter-folio-sat').value.toLowerCase();
  const cl = document.getElementById('filter-cliente').value.toLowerCase();
  const fp = document.getElementById('filter-forma-pago').value;

  datosFiltrados = facturas.filter(f => {
    if (fd && new Date(f.fecha_factura) < new Date(fd)) return false;
    if (fh && new Date(f.fecha_factura) > new Date(fh + 'T23:59:59')) return false;
    if (ff && f.folio_fuera_de_linea && !f.folio_fuera_de_linea.toLowerCase().includes(ff)) return false;
    if (fs && !f.numero_factura.toLowerCase().includes(fs)) return false;
    if (cl && !String(f.cliente).toLowerCase().includes(cl)) return false;
    if (fp && f.forma_pago !== fp) return false;
    if (!mostrarFoliados && f.folio_fuera_de_linea) return false;
    return true;
  });

  paginaActual = 1;
  renderizarTabla(datosFiltrados);
}

function limpiarFiltros() {
  ['filter-fecha-desde','filter-fecha-hasta','filter-folio-fuera','filter-folio-sat','filter-cliente','filter-forma-pago']
    .forEach(id => document.getElementById(id).value = '');
  mostrarFoliados = false;
  document.getElementById('toggle-foliados').checked = false;
  paginaActual = 1;
  aplicarFiltros();
}

async function renderizarTabla(datos = null) {
  const tbody = document.getElementById('table-body');
  const count = document.getElementById('table-count');
  const mostrar = datos || datosFiltrados;

  const totalPages = Math.max(1, Math.ceil(mostrar.length / TICKETS_POR_PAGINA));
  if (paginaActual > totalPages) paginaActual = totalPages;
  const inicio = (paginaActual - 1) * TICKETS_POR_PAGINA;
  const fin = inicio + TICKETS_POR_PAGINA;
  const pagina = mostrar.slice(inicio, fin);

  document.getElementById('btn-prev').disabled = paginaActual <= 1;
  document.getElementById('btn-next').disabled = paginaActual >= totalPages;
  document.getElementById('pagination-info').textContent = `Pagina ${paginaActual} de ${totalPages}`;

  if (pagina.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:40px;color:#888">No hay tickets que coincidan con los filtros.</td></tr>`;
    count.textContent = `Mostrando 0 de ${mostrar.length}`;
    actualizarTotales(mostrar);
    actualizarSelectAll();
    return;
  }

  tbody.innerHTML = pagina.map(f => {
    const id = ticketKey(f);
    const sel = ticketsSeleccionados.has(id);
    return `<tr class="${sel ? 'selected' : ''}">
      <td class="checkbox-col"><input type="checkbox" class="ticket-checkbox" data-ticket-id="${id}" ${sel ? 'checked' : ''}></td>
      <td>${f.folio_fuera_de_linea ? `<span class="folio-fuera">${f.folio_fuera_de_linea}</span>` : '<span class="folio-pending">Por asignar</span>'}</td>
      <td><span class="folio-sat">${f.numero_factura}</span></td>
      <td class="cliente-name">${f.cliente}</td>
      <td>${new Date(f.fecha_factura).toLocaleDateString('es-MX')}</td>
      <td><span class="forma-pago">${f.forma_pago}</span></td>
      <td><strong>${formatMoneda(f.total)}</strong></td>
      <td><span class="status-badge ${f.folio_fuera_de_linea ? 'status-facturado' : 'status-pendiente'}">${f.folio_fuera_de_linea ? 'Facturado' : 'Pendiente'}</span></td>
      <td class="actions-cell">
        <button class="btn-icon" onclick="verFactura('${f.numero_factura}')">Ver</button>
        <button class="btn-icon" onclick="imprimirFactura('${f.numero_factura}')">Imprimir</button>
      </td>
    </tr>`;
  }).join('');

  document.querySelectorAll('.ticket-checkbox').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = cb.dataset.ticketId;
      if (e.target.checked) { ticketsSeleccionados.add(id); cb.closest('tr').classList.add('selected'); }
      else { ticketsSeleccionados.delete(id); cb.closest('tr').classList.remove('selected'); }
      actualizarContadorSeleccionados();
      actualizarSelectAll();
    });
  });

  count.textContent = `Mostrando ${pagina.length} de ${mostrar.length}`;
  actualizarTotales(mostrar);
  actualizarContadorSeleccionados();
  actualizarSelectAll();
}

function actualizarSelectAll() {
  const sel = document.getElementById('select-all');
  if (!sel) return;
  sel.checked = datosFiltrados.length > 0 && datosFiltrados.every(f => ticketsSeleccionados.has(ticketKey(f)));
}

function actualizarContadorSeleccionados() {
  const n = ticketsSeleccionados.size;
  const el = document.getElementById('selected-count');
  if (el) el.textContent = `${n} seleccionado${n !== 1 ? 's' : ''}`;
}

function actualizarTotales(datos) {
  const m = datos.reduce((s, f) => s + (f.total || 0), 0);
  document.getElementById('total-monto').textContent = formatMoneda(m);
  document.getElementById('total-count').textContent = `${datos.length} ticket${datos.length !== 1 ? 's' : ''}`;
}

function actualizarKPIs() {
  const pend = facturas.filter(f => !f.folio_fuera_de_linea).length;
  const asig = facturas.filter(f => f.folio_fuera_de_linea).length;
  const monto = facturas.reduce((s, f) => s + (f.total || 0), 0);
  document.getElementById('kpi-importadas').textContent = facturas.length.toLocaleString('es-MX');
  document.getElementById('kpi-pendientes').textContent = pend.toLocaleString('es-MX');
  document.getElementById('kpi-asignados').textContent = asig.toLocaleString('es-MX');
  document.getElementById('kpi-monto').textContent = formatMoneda(monto);
}

function actualizarFiltroClientes() {
  const clientes = [...new Set(facturas.map(f => f.cliente))].sort();
  const opts = clientes.map(c => `<option value="${c}">`).join('');
  const dl1 = document.getElementById('clientes-datalist');
  if (dl1) dl1.innerHTML = opts;
  const dl2 = document.getElementById('rep-clientes-datalist');
  if (dl2) dl2.innerHTML = opts;
}

function seleccionarRango(desde, hasta) {
  const pendientes = datosFiltrados.filter(f => !f.folio_fuera_de_linea);
  const slice = pendientes.slice(desde - 1, hasta);
  ticketsSeleccionados.clear();
  slice.forEach(f => ticketsSeleccionados.add(ticketKey(f)));
  ultimoRangoHasta = hasta;
  renderizarTabla(datosFiltrados);
  actualizarContadorSeleccionados();
  actualizarSelectAll();
  console.log(`Seleccionadas filas ${desde}–${hasta} de ${pendientes.length} pendientes (${slice.length} tickets)`);
}

function quitarSeleccion() {
  ticketsSeleccionados.clear();
  document.querySelectorAll('.ticket-checkbox').forEach(cb => { cb.checked = false; cb.closest('tr').classList.remove('selected'); });
  document.getElementById('select-all').checked = false;
  actualizarContadorSeleccionados();
}

async function abrirHistorial() {
  const cont = document.getElementById('historial-body');
  cont.innerHTML = '<div class="historial-vacio">Cargando...</div>';
  document.getElementById('modal-historial').classList.remove('hidden');
  try {
    const { obtenerAuditoria, obtenerImportaciones } = await import('./firestore-fact.js');
    const [aud, imp] = await Promise.all([obtenerAuditoria(), obtenerImportaciones()]);
    if (aud.length === 0 && imp.length === 0) {
      cont.innerHTML = '<div class="historial-vacio">No hay importaciones ni asignaciones registradas.</div>';
      return;
    }
    const audOrden = aud.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
    const impOrden = imp.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
    cont.innerHTML = `
      <h4 style="margin-top:16px;color:#1b5e20">Importaciones de Excel</h4>
      <table class="historial-tabla">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Archivo</th>
            <th class="num">Tickets</th>
            <th>Usuario</th>
          </tr>
        </thead>
        <tbody>
          ${impOrden.length ? impOrden.map(i => `
            <tr>
              <td>${new Date(i.fecha).toLocaleString('es-MX')}</td>
              <td>${i.archivo}</td>
              <td class="num">${i.cantidad}</td>
              <td>${i.usuario}</td>
            </tr>
          `).join('') : '<tr><td colspan="4" style="text-align:center;color:#888">Sin importaciones</td></tr>'}
        </tbody>
      </table>

      <h4 style="margin-top:24px;color:#1b5e20">Asignación de Folios</h4>
      <table class="historial-tabla">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Serie</th>
            <th>Rango de Folios</th>
            <th class="num">Tickets</th>
            <th class="num">Monto</th>
            <th>Usuario</th>
          </tr>
        </thead>
        <tbody>
          ${audOrden.length ? audOrden.map(a => `
            <tr>
              <td>${new Date(a.fecha).toLocaleString('es-MX')}</td>
              <td><strong>${a.serie}</strong></td>
              <td><span class="folio-chip">${a.folioInicial} — ${a.folioFinal}</span></td>
              <td class="num">${a.cantidad}</td>
              <td class="num">${formatMoneda(a.montoTotal)}</td>
              <td>${a.usuario}</td>
            </tr>
          `).join('') : '<tr><td colspan="6" style="text-align:center;color:#888">Sin asignaciones</td></tr>'}
        </tbody>
      </table>
    `;
  } catch (e) {
    cont.innerHTML = `<div class="historial-vacio">Error al cargar historial: ${e.message}</div>`;
  }
}

async function asignarFolios() {
  const pendientes = facturas.filter(f => ticketsSeleccionados.has(ticketKey(f)) && !f.folio_fuera_de_linea);
  if (ticketsSeleccionados.size === 0) { alert('Selecciona al menos un ticket pendiente de folio'); return; }
  if (pendientes.length === 0) { alert('Los tickets seleccionados ya tienen folio asignado'); return; }
  ejecutarValidacionPrevia(pendientes);
}

function ejecutarValidacionPrevia(tickets) {
  const v = [];

  const sinCliente = tickets.filter(t => !t.cliente || !t.cliente.trim());
  if (sinCliente.length) {
    v.push({ tipo:'error', icono:'X', mensaje:`${sinCliente.length} ticket(s) sin cliente`,
      tickets: sinCliente.map(t => ({ f:t, desc:`${t.numero_factura}/${t.ticket_microsip}` })) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Todos los tickets tienen cliente' });
  }

  const sinFP = tickets.filter(t => !t.forma_pago);
  if (sinFP.length) {
    v.push({ tipo:'error', icono:'X', mensaje:`${sinFP.length} ticket(s) sin forma de pago`,
      tickets: sinFP.map(t => ({ f:t, desc:`${t.numero_factura}/${t.ticket_microsip}` })) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Todos tienen forma de pago' });
  }

  const cero = tickets.filter(t => !t.total || t.total <= 0);
  if (cero.length) {
    v.push({ tipo:'warn', icono:'!', mensaje:`${cero.length} ticket(s) con monto $0.00`,
      tickets: cero.map(t => ({ f:t, desc:`${t.numero_factura}/${t.ticket_microsip}` })) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Todos con monto mayor a cero' });
  }

  const sinFecha = tickets.filter(t => !t.fecha_factura || isNaN(new Date(t.fecha_factura).getTime()));
  if (sinFecha.length) {
    v.push({ tipo:'warn', icono:'!', mensaje:`${sinFecha.length} ticket(s) sin fecha valida`,
      tickets: sinFecha.map(t => ({ f:t, desc:`${t.numero_factura}/${t.ticket_microsip}` })) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Todos con fecha valida' });
  }

  const foliosSATSeleccionados = [...new Set(tickets.map(t => t.numero_factura))];
  const satsConFolioPrevio = foliosSATSeleccionados.filter(sat => {
    const ticketsExistentes = facturas.filter(f =>
      f.numero_factura === sat &&
      f.folio_fuera_de_linea &&
      !tickets.includes(f)
    );
    return ticketsExistentes.length > 0;
  });

  if (satsConFolioPrevio.length) {
    const ticketsConflictivos = tickets.filter(t => satsConFolioPrevio.includes(t.numero_factura));
    v.push({ tipo:'error', icono:'X', mensaje:`${satsConFolioPrevio.length} factura(s) SAT ya tienen folios de sistema asignados: ${satsConFolioPrevio.join(', ')}`,
      tickets: ticketsConflictivos.map(t => ({ f:t, desc:`${t.numero_factura}/${t.ticket_microsip}` })) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Sin conflictos con folios SAT existentes' });
  }

  const inconsist = tickets.filter(t => {
    const s = t.productos.reduce((a,p)=>a+(p.subtotal||0)+(p.iva||0),0);
    return Math.abs(s-(t.total||0))>0.02;
  });
  if (inconsist.length) {
    v.push({ tipo:'warn', icono:'!', mensaje:`${inconsist.length} ticket(s) con inconsistencia real (no es IVA)`,
      tickets: inconsist.map(t => {
        const s = t.productos.reduce((a,p)=>a+(p.subtotal||0)+(p.iva||0),0);
        const dif = Math.abs(s-(t.total||0));
        return { f:t, desc:`${t.numero_factura}/${t.ticket_microsip} (dif ${formatMoneda(dif)})` };
      }) });
  } else {
    v.push({ tipo:'ok', icono:'OK', mensaje:'Montos consistentes (incluye IVA)' });
  }

  const monto = tickets.reduce((s,t)=>s+(t.total||0),0);
  const fechas = tickets.map(t=>new Date(t.fecha_factura)).filter(d=>!isNaN(d.getTime()));
  const fmin = fechas.length?new Date(Math.min(...fechas)):null;
  const fmax = fechas.length?new Date(Math.max(...fechas)):null;
  document.getElementById('val-total').textContent = tickets.length.toLocaleString('es-MX');
  document.getElementById('val-monto').textContent = formatMoneda(monto);
  document.getElementById('val-rango').textContent = fmin && fmax ? `${fmin.toLocaleDateString('es-MX')} — ${fmax.toLocaleDateString('es-MX')}` : 'Sin fechas validas';

  const claves = [...new Set(tickets.map(t => claveSerie(t.fecha_factura)))].sort();
  document.getElementById('val-serie').textContent = claves.join(', ');

  document.getElementById('validaciones-list').innerHTML = v.map(x=>`
    <div class="validacion-item ${x.tipo}">
      <span class="validacion-icon">${x.icono}</span>
      <div class="validacion-texto">
        <div>${x.mensaje}</div>
        ${x.tickets && x.tickets.length ? `<div class="validacion-chips">${x.tickets.map(t=>`<button class="chip-ticket" onclick="verTicketClave('${ticketKey(t.f)}')">${t.desc}</button>`).join('')}</div>` : ''}
      </div>
    </div>
  `).join('');

  const hayErr = v.some(x=>x.tipo==='error');
  const cont = document.getElementById('btn-continuar-validacion');
  cont.disabled = hayErr; cont.style.opacity = hayErr ? '0.5' : '1';
  document.getElementById('validacion-alert').classList.toggle('hidden', !hayErr);
  if (hayErr) document.getElementById('validacion-alert-msg').textContent = 'Hay errores que deben corregirse antes de asignar folios.';
  ticketsPendientesAsignacion = tickets;
  document.getElementById('modal-validacion').classList.remove('hidden');
}

async function mostrarConfirmacion() {
  const t = [...ticketsPendientesAsignacion].sort((a,b)=>new Date(a.fecha_factura)-new Date(b.fecha_factura));
  ticketsPendientesAsignacion = t;

  const series = await obtenerSeries();
  const contadores = {};
  const vista = t.map(x => {
    const clave = claveSerie(x.fecha_factura);
    if (contadores[clave] === undefined) contadores[clave] = (series[clave] || 1);
    const folio = formatoFolio(clave, contadores[clave]);
    contadores[clave]++;
    return { ticket: x, folio };
  });

  document.getElementById('confirmacion-preview').innerHTML =
    `<div class="conf-row conf-row-header"><span>Folio Asignado</span><span>Folio SAT / Cliente</span><span>Fecha</span><span style="text-align:right">Total</span></div>` +
    vista.map(({ticket, folio}) => `<div class="conf-row"><span class="conf-folio">${folio}</span><span class="conf-cliente">${ticket.numero_factura} — ${ticket.cliente}</span><span class="conf-fecha">${new Date(ticket.fecha_factura).toLocaleDateString('es-MX')}</span><span class="conf-monto">${formatMoneda(ticket.total)}</span></div>`).join('');
  document.getElementById('conf-total').textContent = t.length.toLocaleString('es-MX');
  document.getElementById('conf-monto').textContent = formatMoneda(t.reduce((s,x)=>s+(x.total||0),0));
  document.getElementById('modal-confirmacion').classList.remove('hidden');
}

async function ejecutarAsignacion() {
  const t = ticketsPendientesAsignacion;
  const monto = t.reduce((s,x)=>s+(x.total||0),0);
  const ahora = new Date().toISOString();

  try {
    const grupos = {};
    t.forEach(x => {
      const clave = claveSerie(x.fecha_factura);
      (grupos[clave] = grupos[clave] || []).push(x);
    });

    const lotesAuditoria = [];
    for (const clave of Object.keys(grupos)) {
      const items = grupos[clave];
      const inicio = await reservarRangoFolios(clave, items.length);
      items.forEach((x, i) => {
        x.folio_fuera_de_linea = formatoFolio(clave, inicio + i);
        x.fecha_asignacion_folio = ahora;
        x.estado = 'facturado';
        x.dirty = true;
      });
      lotesAuditoria.push({
        fecha: ahora, serie: clave,
        folioInicial: formatoFolio(clave, inicio),
        folioFinal: formatoFolio(clave, inicio + items.length - 1),
        cantidad: items.length,
        montoTotal: items.reduce((s,x)=>s+(x.total||0),0),
        usuario: 'admin@gruposibru.com',
        tickets: items.map(x=>({ folioAsignado:x.folio_fuera_de_linea, folioSAT:x.numero_factura, cliente:x.cliente, total:x.total }))
      });
    }

    await actualizarTickets(t);
    for (const lote of lotesAuditoria) await registrarAuditoria(lote);

    const series = await obtenerSeries();
    const clave = claveActual();
    document.getElementById('serie-activa').textContent = clave.split('-')[0];
    document.getElementById('siguiente-folio').textContent = formatoFolio(clave, series[clave] || 1);

    document.getElementById('modal-confirmacion').classList.add('hidden');
    document.getElementById('resultado-msg').textContent = `Se asignaron ${t.length} folios.`;
    document.getElementById('resultado-detalle').innerHTML = lotesAuditoria.map(l => `
      <div class="resultado-detalle-row"><span class="resultado-detalle-label">${l.serie}</span><span class="resultado-detalle-value">${l.folioInicial} — ${l.folioFinal} (${l.cantidad})</span></div>
    `).join('') + `
      <div class="resultado-detalle-row"><span class="resultado-detalle-label">Monto total</span><span class="resultado-detalle-value">${formatMoneda(monto)}</span></div>`;
    document.getElementById('resultado-auditoria').innerHTML = `<strong>Registro de auditoria</strong>Fecha: ${new Date(ahora).toLocaleString('es-MX')}<br>Usuario: admin@gruposibru.com<br>Lotes: ${lotesAuditoria.length} serie(s)/año(s)`;
    document.getElementById('modal-resultado').classList.remove('hidden');
    await cargarFacturas();
  } catch (e) {
    console.error('Error asignacion:', e);
    alert('Error al asignar folios: ' + e.message);
  }
}

function generarReporte() {
  const filtros = {
    mes: document.getElementById('rep-mes').value,
    fechaDesde: document.getElementById('rep-fecha-desde').value,
    fechaHasta: document.getElementById('rep-fecha-hasta').value,
    cliente: document.getElementById('rep-cliente').value,
    formaPago: document.getElementById('rep-forma-pago').value,
    estado: document.getElementById('rep-estado').value,
    folioSat: document.getElementById('rep-folio-sat').value
  };
  const filtradas = aplicarFiltrosReporte(facturas, filtros);
  if (filtradas.length === 0) {
    document.getElementById('reporte-contenido').innerHTML = '<div class="reporte-vacio">Sin datos que coincidan con los filtros.</div>';
    reporteActual = null; return;
  }
  const map = { 'forma-pago':generarReporteFormaPago, 'cliente':generarReporteCliente, 'factura-sat':generarReporteFacturaSAT, 'detalle':generarReporteDetalle };
  reporteActual = map[tipoReporteActual](filtradas);
  renderizarReporte(reporteActual);
}

function limpiarFiltrosReporte() {
  ['rep-mes','rep-fecha-desde','rep-fecha-hasta','rep-cliente','rep-forma-pago','rep-estado','rep-folio-sat']
    .forEach(id => document.getElementById(id).value = '');
}

function exportarCSV() {
  if (facturas.length === 0) { alert('No hay tickets para exportar'); return; }
  const headers = ['Folio Ticket','Folio SAT','Cliente','Fecha','Forma Pago','Total','Estado'];
  const rows = facturas.map(f => [f.folio_fuera_de_linea||'', f.numero_factura, f.cliente, new Date(f.fecha_factura).toLocaleDateString('es-MX'), f.forma_pago, f.total.toFixed(2), f.folio_fuera_de_linea?'Facturado':'Pendiente']);
  const csv = [headers, ...rows].map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF'+csv], { type:'text/csv;charset=utf-8;' }));
  a.download = `tickets_${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}

function exportarPDF() {
  if (facturas.length === 0) { alert('No hay tickets para exportar'); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(16);
  doc.setTextColor(27, 94, 32);
  doc.text('Reporte de Tickets - Grupo SIBRU', 14, 15);

  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.text(`Generado: ${new Date().toLocaleString('es-MX')} | ${facturas.length} tickets`, 14, 22);

  const totalMonto = facturas.reduce((s, f) => s + (f.total || 0), 0);

  doc.autoTable({
    startY: 28,
    head: [['Folio Ticket', 'Folio SAT', 'Cliente', 'Fecha', 'Forma Pago', 'Total', 'Estado']],
    body: facturas.map(f => [
      f.folio_fuera_de_linea || 'Pendiente',
      f.numero_factura,
      f.cliente,
      new Date(f.fecha_factura).toLocaleDateString('es-MX'),
      f.forma_pago,
      `$${(f.total || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      f.folio_fuera_de_linea ? 'Facturado' : 'Pendiente'
    ]),
    foot: [['', '', '', '', `Total (${facturas.length} tickets)`, `$${totalMonto.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, '']],
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [46, 125, 50], textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [245, 247, 245], textColor: 0, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 251, 249] },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 28 },
      2: { cellWidth: 60 },
      3: { cellWidth: 25 },
      4: { cellWidth: 25 },
      5: { cellWidth: 30, halign: 'right' },
      6: { cellWidth: 25 }
    }
  });

  const filename = `tickets_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(filename);
}

async function imprimirSeleccionados() {
  const sel = facturas.filter(f => ticketsSeleccionados.has(ticketKey(f)) && f.folio_fuera_de_linea);
  if (sel.length === 0) { alert('Selecciona tickets que ya tengan folio asignado'); return; }
  await imprimirLote(sel);
}

function llenarModalVer(f) {
  window._ticketActual = f;
  document.getElementById('det-folio-sat').textContent = f.numero_factura;
  document.getElementById('det-folio-fuera').textContent = f.folio_fuera_de_linea || 'Por asignar';
  document.getElementById('det-cliente').textContent = f.cliente;
  document.getElementById('det-fecha').textContent = new Date(f.fecha_factura).toLocaleDateString('es-MX');
  document.getElementById('det-cajero').textContent = f.cajero || '—';
  document.getElementById('det-forma-pago').textContent = f.forma_pago || '—';
  document.getElementById('det-kilos').textContent = f.kilos_totales ? `${f.kilos_totales.toFixed(2)} KG` : '—';
  document.getElementById('det-total').textContent = formatMoneda(f.total);
  document.getElementById('det-productos-body').innerHTML = (f.productos||[]).map(p =>
    `<tr><td>${p.nombre}</td><td>${p.cantidad.toFixed(4)}</td><td>${formatMoneda(p.precio)}</td><td><strong>${formatMoneda(p.subtotal)}</strong></td></tr>`
  ).join('') || '<tr><td colspan="4" style="text-align:center;color:#888">Sin productos</td></tr>';

  const verif = document.getElementById('det-verificacion');
  if (verif) {
    const sumaProd = (f.productos||[]).reduce((s,p)=>s+(p.subtotal||0),0);
    const sumaIva  = (f.productos||[]).reduce((s,p)=>s+(p.iva||0),0);
    const sumaConIva = sumaProd + sumaIva;
    const dif = Math.abs(sumaConIva - (f.total||0));
    if (dif > 0.01) {
      verif.classList.remove('hidden');
      verif.classList.add('error');
      verif.innerHTML = `<strong>Inconsistencia real:</strong> Subtotal ${formatMoneda(sumaProd)} + IVA ${formatMoneda(sumaIva)} = ${formatMoneda(sumaConIva)}, pero el total declarado es ${formatMoneda(f.total)}. Diferencia: ${formatMoneda(dif)}.`;
    } else {
      verif.classList.add('hidden');
      verif.classList.remove('error');
      verif.innerHTML = '';
    }
  }

  document.getElementById('modal-ver-detalle').classList.remove('hidden');
}

window.verFactura = (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;
  llenarModalVer(f);
};

window.verTicketClave = (clave) => {
  let f = facturas.find(x => ticketKey(x) === clave);
  if (!f) f = ticketsPendientesAsignacion.find(x => ticketKey(x) === clave);
  if (!f) { alert('Ticket no encontrado'); return; }
  llenarModalVer(f);
};

window.imprimirFactura = async (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;
  if (!f.folio_fuera_de_linea) { alert('Asigna folio antes de imprimir.'); return; }
  await imprimirTicketIndividual(f);
};
