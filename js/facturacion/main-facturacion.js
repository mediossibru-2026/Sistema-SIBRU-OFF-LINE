// js/facturacion/main-facturacion.js
import { procesarArchivoExcel } from './importador.js';
import { imprimirTicketIndividual, imprimirLote } from './impresor.js';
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
  reservarRangoFolios, obtenerSeries, registrarAuditoria, setSerie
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

// Paginación
let paginaActual = 1;
const TICKETS_POR_PAGINA = 50;
let datosFiltrados = [];

// Toggle foliados
let mostrarFoliados = false;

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
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  document.getElementById('btn-importar').addEventListener('click',
    () => document.getElementById('file-import').click());

  document.getElementById('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await importarArchivo(file);
    e.target.value = '';
  });

  document.getElementById('btn-asignar-folios').addEventListener('click', asignarFolios);
  document.getElementById('btn-exportar-csv').addEventListener('click', exportarCSV);
  document.getElementById('btn-exportar-pdf').addEventListener('click', exportarPDF);
  document.getElementById('btn-cambiar-serie').addEventListener('click', cambiarSerie);

  ['filter-fecha-desde','filter-fecha-hasta','filter-cliente','filter-forma-pago'].forEach(id =>
    document.getElementById(id).addEventListener('change', () => { paginaActual = 1; aplicarFiltros(); }));
  ['filter-folio-fuera','filter-folio-sat'].forEach(id =>
    document.getElementById(id).addEventListener('input', () => { paginaActual = 1; aplicarFiltros(); }));

  const btnLimpiar = document.createElement('button');
  btnLimpiar.className = 'btn-limpiar';
  btnLimpiar.textContent = 'Limpiar filtros';
  btnLimpiar.addEventListener('click', () => { paginaActual = 1; limpiarFiltros(); });
  document.querySelector('.filters-panel').appendChild(btnLimpiar);

  const btnImprimirLote = document.createElement('button');
  btnImprimirLote.className = 'btn-imprimir-lote';
  btnImprimirLote.textContent = 'Imprimir seleccionados';
  btnImprimirLote.addEventListener('click', imprimirSeleccionados);
  document.querySelector('.filters-panel').appendChild(btnImprimirLote);

  document.getElementById('btn-quitar-seleccion').addEventListener('click', quitarSeleccion);

  document.getElementById('select-all').addEventListener('change', (e) => {
    document.querySelectorAll('.ticket-checkbox').forEach(cb => {
      cb.checked = e.target.checked;
      if (e.target.checked) {
        ticketsSeleccionados.add(cb.dataset.ticketId);
        cb.closest('tr').classList.add('selected');
      } else {
        ticketsSeleccionados.delete(cb.dataset.ticketId);
        cb.closest('tr').classList.remove('selected');
      }
    });
    actualizarContadorSeleccionados();
  });

  // Toggle foliados
  document.getElementById('toggle-foliados').addEventListener('change', (e) => {
    mostrarFoliados = e.target.checked;
    paginaActual = 1;
    renderizarTabla(datosFiltrados);
  });

  // Paginación
  document.getElementById('btn-prev').addEventListener('click', () => {
    if (paginaActual > 1) { paginaActual--; renderizarTabla(datosFiltrados); }
  });
  document.getElementById('btn-next').addEventListener('click', () => {
    const totalPages = Math.ceil(datosFiltrados.length / TICKETS_POR_PAGINA);
    if (paginaActual < totalPages) { paginaActual++; renderizarTabla(datosFiltrados); }
  });

  document.getElementById('btn-cerrar-duplicados').addEventListener('click',
    () => document.getElementById('modal-duplicados').classList.add('hidden'));
  document.getElementById('btn-actualizar').addEventListener('click', () => procesarDuplicados('actualizar'));
  document.getElementById('btn-ignorar').addEventListener('click', () => procesarDuplicados('ignorar'));
  document.getElementById('btn-rechazar').addEventListener('click', () => procesarDuplicados('rechazar'));

  document.getElementById('btn-cerrar-validacion').addEventListener('click',
    () => document.getElementById('modal-validacion').classList.add('hidden'));
  document.getElementById('btn-cancelar-validacion').addEventListener('click',
    () => document.getElementById('modal-validacion').classList.add('hidden'));
  document.getElementById('btn-continuar-validacion').addEventListener('click', () => {
    document.getElementById('modal-validacion').classList.add('hidden');
    mostrarConfirmacion();
  });

  document.getElementById('btn-cerrar-confirmacion').addEventListener('click',
    () => document.getElementById('modal-confirmacion').classList.add('hidden'));
  document.getElementById('btn-cancelar-confirmacion').addEventListener('click',
    () => document.getElementById('modal-confirmacion').classList.add('hidden'));
  document.getElementById('btn-ejecutar-asignacion').addEventListener('click', async () => {
    if (confirm('Esta accion no se puede deshacer. ¿Confirmar asignacion de folios?')) {
      await ejecutarAsignacion();
    }
  });

  document.getElementById('btn-cerrar-resultado').addEventListener('click',
    () => document.getElementById('modal-resultado').classList.add('hidden'));
  document.getElementById('btn-cerrar-resultado-footer').addEventListener('click',
    () => document.getElementById('modal-resultado').classList.add('hidden'));

  document.getElementById('btn-cerrar-ver').addEventListener('click',
    () => document.getElementById('modal-ver-detalle').classList.add('hidden'));
  document.getElementById('btn-cerrar-ver-footer').addEventListener('click',
    () => document.getElementById('modal-ver-detalle').classList.add('hidden'));
  document.getElementById('btn-imprimir-desde-modal').addEventListener('click', async () => {
    document.getElementById('modal-ver-detalle').classList.add('hidden');
    if (window._ticketActual) await imprimirTicketIndividual(window._ticketActual);
  });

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
  document.getElementById('btn-generar-reporte').addEventListener('click', generarReporte);
  document.getElementById('btn-limpiar-rep').addEventListener('click', limpiarFiltrosReporte);
  document.getElementById('btn-exp-csv').addEventListener('click', () => exportarReporteCSV(reporteActual));
  document.getElementById('btn-exp-pdf').addEventListener('click', () => exportarReportePDF(reporteActual));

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
    facturas = await obtenerTickets();
    aplicarFiltros();
    actualizarKPIs();
    actualizarFiltroClientes();
  } catch (e) {
    console.error('Error al cargar de Firestore:', e);
    alert('No se pudo cargar desde Firestore: ' + e.message);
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
      document.getElementById('spinner-texto').textContent = 'Guardando en Firestore...';
      document.getElementById('spinner-sub').textContent = `0 de ${nuevas.length}`;

      await guardarTicketsLote(nuevas, (p, t) => {
        document.getElementById('spinner-texto').textContent = 'Guardando en Firestore...';
        document.getElementById('spinner-sub').textContent = `${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')} tickets`;
      });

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
      <div class="spinner-texto" id="spinner-texto">Guardando en Firestore...</div>
      <div class="spinner-sub" id="spinner-sub">0 de ${aGuardar.length}</div>
    `;
    document.body.appendChild(ov);

    await guardarTicketsLote(aGuardar, (p, t) => {
      document.getElementById('spinner-sub').textContent = `${p.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')} tickets`;
    });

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
  const cl = document.getElementById('filter-cliente').value;
  const fp = document.getElementById('filter-forma-pago').value;

  datosFiltrados = facturas.filter(f => {
    if (fd && new Date(f.fecha_factura) < new Date(fd)) return false;
    if (fh && new Date(f.fecha_factura) > new Date(fh + 'T23:59:59')) return false;
    if (ff && f.folio_fuera_de_linea && !f.folio_fuera_de_linea.toLowerCase().includes(ff)) return false;
    if (fs && !f.numero_factura.toLowerCase().includes(fs)) return false;
    if (cl && f.cliente !== cl) return false;
    if (fp && f.forma_pago !== fp) return false;
    // Por defecto, ocultar foliados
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

  // Paginación
  const totalPages = Math.max(1, Math.ceil(mostrar.length / TICKETS_POR_PAGINA));
  if (paginaActual > totalPages) paginaActual = totalPages;
  const inicio = (paginaActual - 1) * TICKETS_POR_PAGINA;
  const fin = inicio + TICKETS_POR_PAGINA;
  const pagina = mostrar.slice(inicio, fin);

  // Actualizar controles de paginación
  document.getElementById('btn-prev').disabled = paginaActual <= 1;
  document.getElementById('btn-next').disabled = paginaActual >= totalPages;
  document.getElementById('pagination-info').textContent = `Pagina ${paginaActual} de ${totalPages}`;

  if (pagina.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:40px;color:#888">No hay tickets que coincidan con los filtros.</td></tr>`;
    count.textContent = `Mostrando 0 de ${mostrar.length}`;
    actualizarTotales(mostrar);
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
}

function actualizarSelectAll() {
  const cbs = document.querySelectorAll('.ticket-checkbox');
  document.getElementById('select-all').checked = cbs.length > 0 && Array.from(cbs).every(c => c.checked);
}

function actualizarContadorSeleccionados() {
  const n = ticketsSeleccionados.size;
  document.getElementById('selected-count').textContent = `${n} seleccionado${n !== 1 ? 's' : ''}`;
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
  const sel = document.getElementById('filter-cliente');
  const clientes = [...new Set(facturas.map(f => f.cliente))].sort();
  sel.innerHTML = '<option value="">Todos los clientes</option>' + clientes.map(c => `<option value="${c}">${c}</option>`).join('');
  const rep = document.getElementById('rep-cliente');
  if (rep) rep.innerHTML = '<option value="">Todos</option>' + clientes.map(c => `<option value="${c}">${c}</option>`).join('');
}

function quitarSeleccion() {
  ticketsSeleccionados.clear();
  document.querySelectorAll('.ticket-checkbox').forEach(cb => { cb.checked = false; cb.closest('tr').classList.remove('selected'); });
  document.getElementById('select-all').checked = false;
  actualizarContadorSeleccionados();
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
  v.push(sinCliente.length ? { tipo:'error', icono:'X', mensaje:`${sinCliente.length} ticket(s) sin cliente` } : { tipo:'ok', icono:'OK', mensaje:'Todos los tickets tienen cliente' });
  const sinFP = tickets.filter(t => !t.forma_pago);
  v.push(sinFP.length ? { tipo:'error', icono:'X', mensaje:`${sinFP.length} ticket(s) sin forma de pago` } : { tipo:'ok', icono:'OK', mensaje:'Todos tienen forma de pago' });
  const cero = tickets.filter(t => !t.total || t.total <= 0);
  v.push(cero.length ? { tipo:'warn', icono:'!', mensaje:`${cero.length} ticket(s) con monto $0.00` } : { tipo:'ok', icono:'OK', mensaje:'Todos con monto mayor a cero' });
  const sinFecha = tickets.filter(t => !t.fecha_factura || isNaN(new Date(t.fecha_factura).getTime()));
  v.push(sinFecha.length ? { tipo:'warn', icono:'!', mensaje:`${sinFecha.length} ticket(s) sin fecha valida` } : { tipo:'ok', icono:'OK', mensaje:'Todos con fecha valida' });
  const sats = tickets.map(t => t.numero_factura);
  const dupSat = [...new Set(sats.filter((s,i)=>sats.indexOf(s)!==i))];
  v.push(dupSat.length ? { tipo:'warn', icono:'!', mensaje:`Folios SAT repetidos: ${dupSat.join(', ')}` } : { tipo:'ok', icono:'OK', mensaje:'Sin folios SAT duplicados' });
  const inconsist = tickets.filter(t => { const s = t.productos.reduce((a,p)=>a+(p.subtotal||0),0); return Math.abs(s-t.total)>0.02; });
  v.push(inconsist.length ? { tipo:'warn', icono:'!', mensaje:`${inconsist.length} ticket(s) con inconsistencia productos vs total` } : { tipo:'ok', icono:'OK', mensaje:'Montos consistentes' });

  const monto = tickets.reduce((s,t)=>s+(t.total||0),0);
  const fechas = tickets.map(t=>new Date(t.fecha_factura)).filter(d=>!isNaN(d.getTime()));
  const fmin = fechas.length?new Date(Math.min(...fechas)):null;
  const fmax = fechas.length?new Date(Math.max(...fechas)):null;
  document.getElementById('val-total').textContent = tickets.length.toLocaleString('es-MX');
  document.getElementById('val-monto').textContent = formatMoneda(monto);
  document.getElementById('val-rango').textContent = fmin && fmax ? `${fmin.toLocaleDateString('es-MX')} — ${fmax.toLocaleDateString('es-MX')}` : 'Sin fechas validas';

  const claves = [...new Set(tickets.map(t => claveSerie(t.fecha_factura)))].sort();
  document.getElementById('val-serie').textContent = claves.join(', ');

  document.getElementById('validaciones-list').innerHTML = v.map(x=>`<div class="validacion-item ${x.tipo}"><span class="validacion-icon">${x.icono}</span><span>${x.mensaje}</span></div>`).join('');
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

async function cambiarSerie() {
  const clave = claveActual();
  const series = await obtenerSeries();
  const actual = series[clave] || 1;
  const entrada = prompt(
    `Ajustar contador de ${clave}.\nProximo folio actual: ${formatoFolio(clave, actual)}\n\nIngresa el numero del proximo folio:`,
    String(actual)
  );
  if (entrada === null) return;
  const numero = parseInt(entrada);
  if (isNaN(numero) || numero < 1) { alert('Numero invalido'); return; }
  await setSerie(clave, numero);
  await cargarConfiguracion();
  alert(`Contador de ${clave} ajustado. Proximo folio: ${formatoFolio(clave, numero)}`);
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

function exportarPDF() { alert('Exportacion a PDF de tickets en desarrollo'); }

async function imprimirSeleccionados() {
  const sel = facturas.filter(f => ticketsSeleccionados.has(ticketKey(f)) && f.folio_fuera_de_linea);
  if (sel.length === 0) { alert('Selecciona tickets que ya tengan folio asignado'); return; }
  await imprimirLote(sel);
}

window.verFactura = (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;
  window._ticketActual = f;
  document.getElementById('det-folio-sat').textContent = f.numero_factura;
  document.getElementById('det-folio-fuera').textContent = f.folio_fuera_de_linea || 'Por asignar';
  document.getElementById('det-cliente').textContent = f.cliente;
  document.getElementById('det-fecha').textContent = new Date(f.fecha_factura).toLocaleDateString('es-MX');
  document.getElementById('det-cajero').textContent = f.cajero || '—';
  document.getElementById('det-forma-pago').textContent = f.forma_pago || '—';
  // Ticket Microsip OCULTO (no se muestra en el modal)
  document.getElementById('det-kilos').textContent = f.kilos_totales ? `${f.kilos_totales.toFixed(2)} KG` : '—';
  document.getElementById('det-total').textContent = formatMoneda(f.total);
  document.getElementById('det-productos-body').innerHTML = (f.productos||[]).map(p =>
    `<tr><td>${p.nombre}</td><td>${p.cantidad.toFixed(4)}</td><td>${formatMoneda(p.precio)}</td><td><strong>${formatMoneda(p.subtotal)}</strong></td></tr>`
  ).join('') || '<tr><td colspan="4" style="text-align:center;color:#888">Sin productos</td></tr>';
  document.getElementById('modal-ver-detalle').classList.remove('hidden');
};

window.imprimirFactura = async (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;
  if (!f.folio_fuera_de_linea) { alert('Asigna folio antes de imprimir.'); return; }
  await imprimirTicketIndividual(f);
};
