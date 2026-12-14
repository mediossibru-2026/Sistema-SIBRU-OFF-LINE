// js/facturacion/main-facturacion.js
import { procesarArchivoExcel } from './importador.js';
import { validarDuplicados } from './validador.js';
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

console.log('Modulo de Tickets iniciado');

const SERIES_MENSUALES = {
  0: 'EN', 1: 'FE', 2: 'MR', 3: 'AB', 4: 'MY', 5: 'JN',
  6: 'JL', 7: 'AG', 8: 'SP', 9: 'OC', 10: 'NV', 11: 'DC'
};

let facturas = [];
let serieActiva = 'EN';
let siguienteNumero = 1;
let duplicadosTemp = [];
let nuevasFacturasTemp = [];
let ticketsSeleccionados = new Set();

function formatMoneda(valor) {
  if (valor === null || valor === undefined || isNaN(valor)) return '$0.00';
  return '$' + Number(valor).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  console.log('DOM cargado');
  await cargarConfiguracion();
  setupEventListeners();
  await cargarFacturas();
});

async function cargarConfiguracion() {
  const mesActual = new Date().getMonth();
  serieActiva = SERIES_MENSUALES[mesActual];
  const stored = localStorage.getItem(`serie_${serieActiva}_numero`);
  siguienteNumero = stored ? parseInt(stored) : 1;
  document.getElementById('serie-activa').textContent = serieActiva;
  document.getElementById('siguiente-folio').textContent = `${serieActiva}${String(siguienteNumero).padStart(4, '0')}`;
  console.log(`Serie activa: ${serieActiva}, Siguiente: ${siguienteNumero}`);
}

function setupEventListeners() {
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  document.getElementById('btn-importar').addEventListener('click', () => {
    document.getElementById('file-import').click();
  });

  document.getElementById('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await importarArchivo(file);
    e.target.value = '';
  });

  document.getElementById('btn-asignar-folios').addEventListener('click', asignarFolios);
  document.getElementById('btn-exportar-csv').addEventListener('click', exportarCSV);
  document.getElementById('btn-exportar-pdf').addEventListener('click', exportarPDF);
  document.getElementById('btn-cambiar-serie').addEventListener('click', cambiarSerie);

  // Botón quitar selección
document.getElementById('btn-quitar-seleccion').addEventListener('click', quitarSeleccion);

// Modal ver detalle
document.getElementById('btn-cerrar-ver').addEventListener('click', () => {
  document.getElementById('modal-ver-detalle').classList.add('hidden');
});
document.getElementById('btn-cerrar-ver-footer').addEventListener('click', () => {
  document.getElementById('modal-ver-detalle').classList.add('hidden');
});
  document.getElementById('btn-imprimir-desde-modal').addEventListener('click', async () => {
    document.getElementById('modal-ver-detalle').classList.add('hidden');
    if (window._ticketActual) {
      await imprimirTicketIndividual(window._ticketActual);
    }
  });

  ['filter-fecha-desde', 'filter-fecha-hasta', 'filter-cliente', 'filter-forma-pago'].forEach(id => {
    document.getElementById(id).addEventListener('change', aplicarFiltros);
  });
  ['filter-folio-fuera', 'filter-folio-sat'].forEach(id => {
    document.getElementById(id).addEventListener('input', aplicarFiltros);
  });

  const btnLimpiar = document.createElement('button');
  btnLimpiar.className = 'btn-limpiar';
  btnLimpiar.textContent = 'Limpiar filtros';
  btnLimpiar.addEventListener('click', limpiarFiltros);
  document.querySelector('.filters-panel').appendChild(btnLimpiar);

    // Botón imprimir lote
  const btnImprimirLote = document.createElement('button');
  btnImprimirLote.className = 'btn-imprimir-lote';
  btnImprimirLote.textContent = 'Imprimir seleccionados';
  btnImprimirLote.addEventListener('click', imprimirSeleccionados);
  document.querySelector('.filters-panel').appendChild(btnImprimirLote);

  document.getElementById('btn-cerrar-duplicados').addEventListener('click', () => {
    document.getElementById('modal-duplicados').classList.add('hidden');
  });

  document.getElementById('btn-actualizar').addEventListener('click', () => procesarDuplicados('actualizar'));
  document.getElementById('btn-ignorar').addEventListener('click', () => procesarDuplicados('ignorar'));
  document.getElementById('btn-rechazar').addEventListener('click', () => procesarDuplicados('rechazar'));
    // Modal validación previa
  document.getElementById('btn-cerrar-validacion').addEventListener('click', () => {
    document.getElementById('modal-validacion').classList.add('hidden');
  });
  document.getElementById('btn-cancelar-validacion').addEventListener('click', () => {
    document.getElementById('modal-validacion').classList.add('hidden');
  });
  document.getElementById('btn-continuar-validacion').addEventListener('click', () => {
    document.getElementById('modal-validacion').classList.add('hidden');
    mostrarConfirmacion();
  });

  // Modal confirmación
  document.getElementById('btn-cerrar-confirmacion').addEventListener('click', () => {
    document.getElementById('modal-confirmacion').classList.add('hidden');
  });
  document.getElementById('btn-cancelar-confirmacion').addEventListener('click', () => {
    document.getElementById('modal-confirmacion').classList.add('hidden');
  });
  document.getElementById('btn-ejecutar-asignacion').addEventListener('click', () => {
    if (confirm('Esta acción no se puede deshacer. ¿Confirmar asignación de folios?')) {
      ejecutarAsignacion();
    }
  });

  // Modal resultado
  document.getElementById('btn-cerrar-resultado').addEventListener('click', () => {
    document.getElementById('modal-resultado').classList.add('hidden');
  });
  document.getElementById('btn-cerrar-resultado-footer').addEventListener('click', () => {
    document.getElementById('modal-resultado').classList.add('hidden');
  });

  // ============ REPORTES ============
  let reporteActual = null;
  let tipoReporteActual = 'forma-pago';

  // Selector de tipo de reporte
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

  // Generar reporte
  document.getElementById('btn-generar-reporte').addEventListener('click', () => {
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
      document.getElementById('reporte-contenido').innerHTML =
        '<div class="reporte-vacio">No hay datos que coincidan con los filtros seleccionados.</div>';
      reporteActual = null;
      return;
        // Configuración
  setupConfiguracion(facturas);
    }

    let reporte;
    switch (tipoReporteActual) {
      case 'forma-pago':
        reporte = generarReporteFormaPago(filtradas);
        break;
      case 'cliente':
        reporte = generarReporteCliente(filtradas);
        break;
      case 'factura-sat':
        reporte = generarReporteFacturaSAT(filtradas);
        break;
      case 'detalle':
        reporte = generarReporteDetalle(filtradas);
        break;
    }

    reporteActual = reporte;
    renderizarReporte(reporte);
  });

  // Limpiar filtros de reportes
  document.getElementById('btn-limpiar-rep').addEventListener('click', () => {
    document.getElementById('rep-mes').value = '';
    document.getElementById('rep-fecha-desde').value = '';
    document.getElementById('rep-fecha-hasta').value = '';
    document.getElementById('rep-cliente').value = '';
    document.getElementById('rep-forma-pago').value = '';
    document.getElementById('rep-estado').value = '';
    document.getElementById('rep-folio-sat').value = '';
  });

  // Exportar CSV
  document.getElementById('btn-exp-csv').addEventListener('click', () => {
    exportarReporteCSV(reporteActual);
  });

  // Exportar PDF
  document.getElementById('btn-exp-pdf').addEventListener('click', () => {
    exportarReportePDF(reporteActual);
  });
  
  // Checkbox "seleccionar todos"
  document.getElementById('select-all').addEventListener('change', (e) => {
    const checkboxes = document.querySelectorAll('.ticket-checkbox');
    checkboxes.forEach(cb => {
      cb.checked = e.target.checked;
      const ticketId = cb.dataset.ticketId;
      if (e.target.checked) {
        ticketsSeleccionados.add(ticketId);
        cb.closest('tr').classList.add('selected');
      } else {
        ticketsSeleccionados.delete(ticketId);
        cb.closest('tr').classList.remove('selected');
      }
    });
    actualizarContadorSeleccionados();
  });
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.nav-tab[data-tab="${tabName}"]`).classList.add('active');
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.getElementById(`tab-${tabName}`).classList.add('active');
}
  if (tabName === 'configuracion') {
    renderizarConfiguracion(facturas);
  }

async function importarArchivo(file) {
  console.log(`Importando: ${file.name}`);
  try {
    const nuevasFacturas = await procesarArchivoExcel(file);
    console.log(`Procesadas ${nuevasFacturas.length} facturas`);

    const duplicados = validarDuplicados(nuevasFacturas, facturas);

    if (duplicados.length > 0) {
      duplicadosTemp = duplicados;
      nuevasFacturasTemp = nuevasFacturas;
      mostrarModalDuplicados(duplicados);
    } else {
      facturas = [...facturas, ...nuevasFacturas];
      await guardarFacturas();
      await renderizarTabla();
      actualizarKPIs();
      actualizarFiltroClientes();
      document.getElementById('ultima-importacion').textContent = new Date().toLocaleString('es-MX');
    }
  } catch (error) {
    console.error('Error al importar:', error);
    alert('Error al importar: ' + error.message);
  }
}

function mostrarModalDuplicados(duplicados) {
  const modal = document.getElementById('modal-duplicados');
  document.getElementById('duplicados-count').textContent = duplicados.length;
  const list = document.getElementById('duplicados-list');
  list.innerHTML = duplicados.map(f => `
    <div class="duplicado-item">
      <strong>${f.numero_factura}</strong> - ${f.cliente} - ${formatMoneda(f.total)} - ${f.ticket_microsip}
    </div>
  `).join('');
  modal.classList.remove('hidden');
}

function procesarDuplicados(accion) {
  if (accion === 'actualizar') {
    duplicadosTemp.forEach(d => {
      const idx = facturas.findIndex(f => f.numero_factura === d.numero_factura && f.ticket_microsip === d.ticket_microsip);
      if (idx !== -1) facturas[idx] = d;
    });
    const noDuplicadas = nuevasFacturasTemp.filter(f => !duplicadosTemp.find(d => d.numero_factura === f.numero_factura && d.ticket_microsip === f.ticket_microsip));
    facturas = [...facturas, ...noDuplicadas];
  } else if (accion === 'ignorar') {
    const noDuplicadas = nuevasFacturasTemp.filter(f => !duplicadosTemp.find(d => d.numero_factura === f.numero_factura && d.ticket_microsip === f.ticket_microsip));
    facturas = [...facturas, ...noDuplicadas];
  }

  guardarFacturas();
  renderizarTabla();
  actualizarKPIs();
  actualizarFiltroClientes();
  document.getElementById('modal-duplicados').classList.add('hidden');
  document.getElementById('ultima-importacion').textContent = new Date().toLocaleString('es-MX');
}

async function cargarFacturas() {
  const stored = localStorage.getItem('facturas');
  if (stored) {
    facturas = JSON.parse(stored);
    await renderizarTabla();
    actualizarKPIs();
    actualizarFiltroClientes();
  }
}

async function guardarFacturas() {
  localStorage.setItem('facturas', JSON.stringify(facturas));
}

async function renderizarTabla(datos = null) {
  const tbody = document.getElementById('table-body');
  const count = document.getElementById('table-count');
  const datosAMostrar = datos || facturas;

  if (datosAMostrar.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:40px;color:#888">No hay tickets importados.</td></tr>`;
    count.textContent = 'Mostrando 0 de 0';
    actualizarTotales(datosAMostrar);
    return;
  }

  tbody.innerHTML = datosAMostrar.map(f => {
    const ticketId = `${f.numero_factura}_${f.ticket_microsip}`;
    const isSelected = ticketsSeleccionados.has(ticketId);
    
    return `
      <tr class="${isSelected ? 'selected' : ''}" data-ticket-id="${ticketId}">
        <td class="checkbox-col">
          <input type="checkbox" class="ticket-checkbox" data-ticket-id="${ticketId}" ${isSelected ? 'checked' : ''}>
        </td>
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
      </tr>
    `;
  }).join('');

  // Agregar event listeners a los checkboxes
  document.querySelectorAll('.ticket-checkbox').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const ticketId = cb.dataset.ticketId;
      if (e.target.checked) {
        ticketsSeleccionados.add(ticketId);
        cb.closest('tr').classList.add('selected');
      } else {
        ticketsSeleccionados.delete(ticketId);
        cb.closest('tr').classList.remove('selected');
      }
      actualizarContadorSeleccionados();
      actualizarSelectAll();
    });
  });

  count.textContent = `Mostrando ${datosAMostrar.length} de ${facturas.length}`;
  actualizarTotales(datosAMostrar);
  actualizarContadorSeleccionados();
  actualizarSelectAll();
}

function actualizarSelectAll() {
  const checkboxes = document.querySelectorAll('.ticket-checkbox');
  const selectAll = document.getElementById('select-all');
  
  if (checkboxes.length === 0) {
    selectAll.checked = false;
    return;
  }
  
  const allChecked = Array.from(checkboxes).every(cb => cb.checked);
  selectAll.checked = allChecked;
}

function actualizarContadorSeleccionados() {
  const count = ticketsSeleccionados.size;
  document.getElementById('selected-count').textContent = `${count} seleccionado${count !== 1 ? 's' : ''}`;
}

function quitarSeleccion() {
  ticketsSeleccionados.clear();
  document.querySelectorAll('.ticket-checkbox').forEach(cb => {
    cb.checked = false;
    cb.closest('tr').classList.remove('selected');
  });
  const selectAll = document.getElementById('select-all');
  if (selectAll) selectAll.checked = false;
  actualizarContadorSeleccionados();
}

function actualizarTotales(datos) {
  const totalMonto = datos.reduce((sum, f) => sum + (f.total || 0), 0);
  document.getElementById('total-monto').textContent = formatMoneda(totalMonto);
  document.getElementById('total-count').textContent = `${datos.length} ticket${datos.length !== 1 ? 's' : ''}`;
}

function actualizarKPIs() {
  const total = facturas.length;
  const pendientes = facturas.filter(f => !f.folio_fuera_de_linea).length;
  const asignados = facturas.filter(f => f.folio_fuera_de_linea).length;
  const monto = facturas.reduce((sum, f) => sum + (f.total || 0), 0);

  document.getElementById('kpi-importadas').textContent = total.toLocaleString('es-MX');
  document.getElementById('kpi-pendientes').textContent = pendientes.toLocaleString('es-MX');
  document.getElementById('kpi-asignados').textContent = asignados.toLocaleString('es-MX');
  document.getElementById('kpi-monto').textContent = formatMoneda(monto);
}

function actualizarFiltroClientes() {
  const select = document.getElementById('filter-cliente');
  const clientes = [...new Set(facturas.map(f => f.cliente))].sort();
  const valorActual = select.value;
  select.innerHTML = '<option value="">Todos los clientes</option>';
  clientes.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    select.appendChild(opt);
  });
  select.value = valorActual;
}
  // Actualizar también el filtro de clientes de reportes
  const repCliente = document.getElementById('rep-cliente');
  if (repCliente) {
    const valorActual = repCliente.value;
    repCliente.innerHTML = '<option value="">Todos</option>';
    clientes.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      repCliente.appendChild(opt);
    });
    repCliente.value = valorActual;
  }

function aplicarFiltros() {
  const fechaDesde = document.getElementById('filter-fecha-desde').value;
  const fechaHasta = document.getElementById('filter-fecha-hasta').value;
  const folioFuera = document.getElementById('filter-folio-fuera').value.toLowerCase();
  const folioSAT = document.getElementById('filter-folio-sat').value.toLowerCase();
  const cliente = document.getElementById('filter-cliente').value;
  const formaPago = document.getElementById('filter-forma-pago').value;

  const filtradas = facturas.filter(f => {
    if (fechaDesde && new Date(f.fecha_factura) < new Date(fechaDesde)) return false;
    if (fechaHasta && new Date(f.fecha_factura) > new Date(fechaHasta + 'T23:59:59')) return false;
    if (folioFuera && f.folio_fuera_de_linea && !f.folio_fuera_de_linea.toLowerCase().includes(folioFuera)) return false;
    if (folioSAT && !f.numero_factura.toLowerCase().includes(folioSAT)) return false;
    if (cliente && f.cliente !== cliente) return false;
    if (formaPago && f.forma_pago !== formaPago) return false;
    return true;
  });

  renderizarTabla(filtradas);
}

function limpiarFiltros() {
  document.getElementById('filter-fecha-desde').value = '';
  document.getElementById('filter-fecha-hasta').value = '';
  document.getElementById('filter-folio-fuera').value = '';
  document.getElementById('filter-folio-sat').value = '';
  document.getElementById('filter-cliente').value = '';
  document.getElementById('filter-forma-pago').value = '';
  renderizarTabla(facturas);
}

// Variables temporales para el flujo de asignación
let ticketsPendientesAsignacion = [];
let validacionesResultado = [];

function asignarFolios() {
  // 1. Obtener tickets seleccionados que estén pendientes
  const pendientesSeleccionados = facturas.filter(f => {
    const ticketId = `${f.numero_factura}_${f.ticket_microsip}`;
    return ticketsSeleccionados.has(ticketId) && !f.folio_fuera_de_linea;
  });

  // 2. Validaciones básicas
  if (ticketsSeleccionados.size === 0) {
    alert('Selecciona al menos un ticket pendiente de folio');
    return;
  }

  if (pendientesSeleccionados.length === 0) {
    alert('Los tickets seleccionados ya tienen folio asignado');
    return;
  }

  // 3. Ejecutar validación previa
  ejecutarValidacionPrevia(pendientesSeleccionados);
}

function ejecutarValidacionPrevia(tickets) {
  validacionesResultado = [];

  // Validación 1: Cliente
  const sinCliente = tickets.filter(t => !t.cliente || t.cliente.trim() === '');
  if (sinCliente.length > 0) {
    validacionesResultado.push({
      tipo: 'error',
      icono: 'X',
      mensaje: `${sinCliente.length} ticket(s) sin cliente asignado`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Todos los tickets tienen cliente asignado'
    });
  }

  // Validación 2: Forma de pago
  const sinFormaPago = tickets.filter(t => !t.forma_pago || t.forma_pago.trim() === '');
  if (sinFormaPago.length > 0) {
    validacionesResultado.push({
      tipo: 'error',
      icono: 'X',
      mensaje: `${sinFormaPago.length} ticket(s) sin forma de pago`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Todos los tickets tienen forma de pago'
    });
  }

  // Validación 3: Monto > 0
  const montoCero = tickets.filter(t => !t.total || t.total <= 0);
  if (montoCero.length > 0) {
    validacionesResultado.push({
      tipo: 'warn',
      icono: '!',
      mensaje: `${montoCero.length} ticket(s) con monto en $0.00`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Todos los tickets tienen monto mayor a cero'
    });
  }

  // Validación 4: Fecha válida
  const sinFecha = tickets.filter(t => !t.fecha_factura || isNaN(new Date(t.fecha_factura).getTime()));
  if (sinFecha.length > 0) {
    validacionesResultado.push({
      tipo: 'warn',
      icono: '!',
      mensaje: `${sinFecha.length} ticket(s) sin fecha válida (se usará fecha de importación)`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Todos los tickets tienen fecha válida'
    });
  }

  // Validación 5: Duplicados de Folio SAT en selección
  const foliosSAT = tickets.map(t => t.numero_factura);
  const duplicadosSAT = foliosSAT.filter((f, i) => foliosSAT.indexOf(f) !== i);
  if (duplicadosSAT.length > 0) {
    const unicosDuplicados = [...new Set(duplicadosSAT)];
    validacionesResultado.push({
      tipo: 'warn',
      icono: '!',
      mensaje: `Folios SAT repetidos en selección: ${unicosDuplicados.join(', ')}`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Sin folios SAT duplicados en la selección'
    });
  }

  // Validación 6: Consistencia de montos (productos vs total)
  const inconsistencias = tickets.filter(t => {
    if (!t.productos || t.productos.length === 0) return false;
    const sumaProductos = t.productos.reduce((s, p) => s + (p.subtotal || 0), 0);
    return Math.abs(sumaProductos - t.total) > 0.02;
  });
  if (inconsistencias.length > 0) {
    validacionesResultado.push({
      tipo: 'warn',
      icono: '!',
      mensaje: `${inconsistencias.length} ticket(s) con inconsistencia entre productos y total`
    });
  } else {
    validacionesResultado.push({
      tipo: 'ok',
      icono: 'OK',
      mensaje: 'Montos de productos consistentes con total'
    });
  }

  // Calcular resumen
  const montoTotal = tickets.reduce((s, t) => s + (t.total || 0), 0);
  const fechas = tickets.map(t => new Date(t.fecha_factura)).filter(f => !isNaN(f.getTime()));
  const fechaMin = fechas.length > 0 ? new Date(Math.min(...fechas)) : null;
  const fechaMax = fechas.length > 0 ? new Date(Math.max(...fechas)) : null;

  // Llenar modal
  document.getElementById('val-total').textContent = tickets.length.toLocaleString('es-MX');
  document.getElementById('val-monto').textContent = formatMoneda(montoTotal);
  document.getElementById('val-rango').textContent = fechaMin && fechaMax
    ? `${fechaMin.toLocaleDateString('es-MX')} — ${fechaMax.toLocaleDateString('es-MX')}`
    : 'Sin fechas válidas';
  document.getElementById('val-serie').textContent = `${serieActiva}${String(siguienteNumero).padStart(4, '0')} — ${serieActiva}${String(siguienteNumero + tickets.length - 1).padStart(4, '0')}`;

  // Renderizar validaciones
  const list = document.getElementById('validaciones-list');
  list.innerHTML = validacionesResultado.map(v => `
    <div class="validacion-item ${v.tipo}">
      <span class="validacion-icon">${v.icono}</span>
      <span>${v.mensaje}</span>
    </div>
  `).join('');

  // Mostrar alerta si hay errores
  const hayErrores = validacionesResultado.some(v => v.tipo === 'error');
  const alertBox = document.getElementById('validacion-alert');
  if (hayErrores) {
    document.getElementById('validacion-alert-msg').textContent = 'Hay errores que deben corregirse antes de asignar folios. Revisa los tickets en la tabla.';
    alertBox.classList.remove('hidden');
    document.getElementById('btn-continuar-validacion').disabled = true;
    document.getElementById('btn-continuar-validacion').style.opacity = '0.5';
  } else {
    alertBox.classList.add('hidden');
    document.getElementById('btn-continuar-validacion').disabled = false;
    document.getElementById('btn-continuar-validacion').style.opacity = '1';
  }

  // Guardar referencia para siguiente paso
  ticketsPendientesAsignacion = tickets;

  // Mostrar modal
  document.getElementById('modal-validacion').classList.remove('hidden');
}

function mostrarConfirmacion() {
  const tickets = ticketsPendientesAsignacion;

  // Ordenar cronológicamente
  tickets.sort((a, b) => {
    const fechaA = new Date(a.fecha_factura).getTime() || 0;
    const fechaB = new Date(b.fecha_factura).getTime() || 0;
    if (fechaA !== fechaB) return fechaA - fechaB;
    return a.numero_factura.localeCompare(b.numero_factura);
  });

  const preview = document.getElementById('confirmacion-preview');
  preview.innerHTML = `
    <div class="conf-row conf-row-header">
      <span>Folio Asignado</span>
      <span>Folio SAT / Cliente</span>
      <span>Fecha</span>
      <span style="text-align:right">Total</span>
    </div>
    ${tickets.map((t, idx) => {
      const folioAsignado = `${serieActiva}${String(siguienteNumero + idx).padStart(4, '0')}`;
      return `
        <div class="conf-row">
          <span class="conf-folio">${folioAsignado}</span>
          <span class="conf-cliente" title="${t.numero_factura} - ${t.cliente}">${t.numero_factura} — ${t.cliente}</span>
          <span class="conf-fecha">${new Date(t.fecha_factura).toLocaleDateString('es-MX')}</span>
          <span class="conf-monto">${formatMoneda(t.total)}</span>
        </div>
      `;
    }).join('')}
  `;

  const montoTotal = tickets.reduce((s, t) => s + (t.total || 0), 0);
  document.getElementById('conf-total').textContent = tickets.length.toLocaleString('es-MX');
  document.getElementById('conf-monto').textContent = formatMoneda(montoTotal);

  document.getElementById('modal-confirmacion').classList.remove('hidden');
}

function ejecutarAsignacion() {
  const tickets = ticketsPendientesAsignacion;
  const folioInicial = siguienteNumero;
  const folioFinal = siguienteNumero + tickets.length - 1;
  const montoTotal = tickets.reduce((s, t) => s + (t.total || 0), 0);
  const fechaEjecucion = new Date().toISOString();

  // Asignar folios
  tickets.forEach((t, idx) => {
    t.folio_fuera_de_linea = `${serieActiva}${String(siguienteNumero + idx).padStart(4, '0')}`;
    t.fecha_asignacion_folio = fechaEjecucion;
  });

  // Actualizar contador
  siguienteNumero += tickets.length;
  localStorage.setItem(`serie_${serieActiva}_numero`, siguienteNumero);
  document.getElementById('siguiente-folio').textContent = `${serieActiva}${String(siguienteNumero).padStart(4, '0')}`;

  // Guardar en localStorage
  guardarFacturas();

  // Registrar auditoría
  const auditoria = JSON.parse(localStorage.getItem('auditoria_folios') || '[]');
  auditoria.push({
    fecha: fechaEjecucion,
    serie: serieActiva,
    folioInicial: `${serieActiva}${String(folioInicial).padStart(4, '0')}`,
    folioFinal: `${serieActiva}${String(folioFinal).padStart(4, '0')}`,
    cantidad: tickets.length,
    montoTotal: montoTotal,
    usuario: 'admin@gruposibru.com',
    tickets: tickets.map(t => ({
      folioAsignado: t.folio_fuera_de_linea,
      folioSAT: t.numero_factura,
      cliente: t.cliente,
      total: t.total
    }))
  });
  localStorage.setItem('auditoria_folios', JSON.stringify(auditoria));

  // Cerrar modal de confirmación
  document.getElementById('modal-confirmacion').classList.add('hidden');

  // Mostrar resultado
  document.getElementById('resultado-msg').textContent = `Se asignaron ${tickets.length} folios correctamente en la serie ${serieActiva}.`;
  document.getElementById('resultado-detalle').innerHTML = `
    <div class="resultado-detalle-row">
      <span class="resultado-detalle-label">Serie</span>
      <span class="resultado-detalle-value">${serieActiva}</span>
    </div>
    <div class="resultado-detalle-row">
      <span class="resultado-detalle-label">Rango asignado</span>
      <span class="resultado-detalle-value">${serieActiva}${String(folioInicial).padStart(4, '0')} — ${serieActiva}${String(folioFinal).padStart(4, '0')}</span>
    </div>
    <div class="resultado-detalle-row">
      <span class="resultado-detalle-label">Cantidad</span>
      <span class="resultado-detalle-value">${tickets.length}</span>
    </div>
    <div class="resultado-detalle-row">
      <span class="resultado-detalle-label">Monto total</span>
      <span class="resultado-detalle-value">${formatMoneda(montoTotal)}</span>
    </div>
    <div class="resultado-detalle-row">
      <span class="resultado-detalle-label">Siguiente folio</span>
      <span class="resultado-detalle-value">${serieActiva}${String(siguienteNumero).padStart(4, '0')}</span>
    </div>
  `;
  document.getElementById('resultado-auditoria').innerHTML = `
    <strong>Registro de auditoría</strong>
    Fecha: ${new Date(fechaEjecucion).toLocaleString('es-MX')}<br>
    Usuario: admin@gruposibru.com<br>
    Folios asignados: ${serieActiva}${String(folioInicial).padStart(4, '0')} a ${serieActiva}${String(folioFinal).padStart(4, '0')}
  `;
  document.getElementById('modal-resultado').classList.remove('hidden');

  // Actualizar UI
  renderizarTabla();
  actualizarKPIs();
  aplicarFiltros();
}

function cambiarSerie() {
  const nuevaSerie = prompt('Ingresa la nueva serie (ej: FE, MR, AB):', serieActiva);
  if (nuevaSerie && nuevaSerie.trim().length === 2) {
    serieActiva = nuevaSerie.trim().toUpperCase();
    const stored = localStorage.getItem(`serie_${serieActiva}_numero`);
    siguienteNumero = stored ? parseInt(stored) : 1;
    document.getElementById('serie-activa').textContent = serieActiva;
    document.getElementById('siguiente-folio').textContent = `${serieActiva}${String(siguienteNumero).padStart(4, '0')}`;
    alert(`Serie cambiada a ${serieActiva}. Siguiente folio: ${serieActiva}${String(siguienteNumero).padStart(4, '0')}`);
  }
}

function exportarCSV() {
  if (facturas.length === 0) {
    alert('No hay tickets para exportar');
    return;
  }

  const headers = ['Folio Fuera de Linea', 'Folio SAT', 'Cliente', 'Fecha', 'Forma Pago', 'Total', 'Estado'];
  const rows = facturas.map(f => [
    f.folio_fuera_de_linea || '',
    f.numero_factura,
    f.cliente,
    new Date(f.fecha_factura).toLocaleDateString('es-MX'),
    f.forma_pago,
    f.total.toFixed(2),
    f.folio_fuera_de_linea ? 'Facturado' : 'Pendiente'
  ]);

  const csv = [headers, ...rows].map(row => row.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tickets_${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportarPDF() {
  alert('Exportacion a PDF en desarrollo');
}

window.verFactura = (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;

  document.getElementById('det-folio-sat').textContent = f.numero_factura;
  document.getElementById('det-folio-fuera').textContent = f.folio_fuera_de_linea || 'Por asignar';
  document.getElementById('det-cliente').textContent = f.cliente;
  document.getElementById('det-fecha').textContent = new Date(f.fecha_factura).toLocaleDateString('es-MX');
  document.getElementById('det-cajero').textContent = f.cajero || '—';
  document.getElementById('det-forma-pago').textContent = f.forma_pago || '—';
  document.getElementById('det-ticket-microsip').textContent = f.ticket_microsip || '—';
  document.getElementById('det-kilos').textContent = f.kilos_totales ? `${f.kilos_totales.toFixed(2)} KG` : '—';
  document.getElementById('det-total').textContent = formatMoneda(f.total);

  const tbody = document.getElementById('det-productos-body');
  tbody.innerHTML = '';

  if (f.productos && f.productos.length > 0) {
    f.productos.forEach(p => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${p.nombre}</td>
        <td>${p.cantidad.toFixed(4)} ${p.cantidad >= 1 && esProductoEnKilos(p.nombre) ? 'KG' : 'PZA'}</td>
        <td>${formatMoneda(p.precio)}</td>
        <td><strong>${formatMoneda(p.importe || p.subtotal)}</strong></td>
      `;
      tbody.appendChild(tr);
    });
  } else {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#888;padding:20px">Sin productos</td></tr>';
  }
  // Guardar referencia del ticket actual para impresión desde modal
  window._ticketActual = f;
  document.getElementById('modal-ver-detalle').classList.remove('hidden');
};

function esProductoEnKilos(nombre) {
  if (!nombre) return false;
  const nombreUpper = nombre.toUpperCase();
  const productosEnKilos = [
    'PECHUGA', 'MUSLO', 'PIERNA', 'ALA', 'POLLO', 'RTC',
    'BONELESS', 'PULPA', 'HIGADO', 'MOLLEJA', 'GALLINA',
    'PASTOR', 'LONGANIZA', 'SALMON', 'ATUN', 'CAMARON',
    'PAPA', 'HUEVO', 'ADEREZO', 'QUESO', 'TILAPIA'
  ];
  return productosEnKilos.some(p => nombreUpper.includes(p));
}

window.imprimirFactura = async (numeroFactura) => {
  const f = facturas.find(x => x.numero_factura === numeroFactura);
  if (!f) return;
  if (!f.folio_fuera_de_linea) {
    alert('Este ticket no tiene folio asignado. Asigna folios antes de imprimir.');
    return;
  }
  await imprimirTicketIndividual(f);
};
async function imprimirSeleccionados() {
  const seleccionados = facturas.filter(f => {
    const ticketId = `${f.numero_factura}_${f.ticket_microsip}`;
    return ticketsSeleccionados.has(ticketId) && f.folio_fuera_de_linea;
  });

  if (seleccionados.length === 0) {
    alert('Selecciona tickets que ya tengan folio asignado');
    return;
  }

  const sinFolio = ticketsSeleccionados.size - seleccionados.length;
  let msg = `Se imprimirán ${seleccionados.length} ticket(s)`;
  if (sinFolio > 0) msg += `. ${sinFolio} ticket(s) sin folio serán omitidos.`;

  if (!confirm(msg)) return;

  await imprimirLote(seleccionados);
}
