// js/facturacion/main-facturacion.js
import { procesarArchivoExcel } from './importador.js';
import { validarDuplicados } from './validador.js';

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
document.getElementById('btn-imprimir-desde-modal').addEventListener('click', () => {
  const folioSat = document.getElementById('det-folio-sat').textContent;
  document.getElementById('modal-ver-detalle').classList.add('hidden');
  imprimirFactura(folioSat);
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

  document.getElementById('btn-cerrar-duplicados').addEventListener('click', () => {
    document.getElementById('modal-duplicados').classList.add('hidden');
  });

  document.getElementById('btn-actualizar').addEventListener('click', () => procesarDuplicados('actualizar'));
  document.getElementById('btn-ignorar').addEventListener('click', () => procesarDuplicados('ignorar'));
  document.getElementById('btn-rechazar').addEventListener('click', () => procesarDuplicados('rechazar'));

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

function asignarFolios() {
  // Obtener solo los tickets seleccionados que estén pendientes
  const pendientesSeleccionados = facturas.filter(f => {
    const ticketId = `${f.numero_factura}_${f.ticket_microsip}`;
    return ticketsSeleccionados.has(ticketId) && !f.folio_fuera_de_linea;
  });

  if (pendientesSeleccionados.length === 0) {
    if (ticketsSeleccionados.size === 0) {
      alert('Selecciona al menos un ticket pendiente de folio');
    } else {
      alert('Los tickets seleccionados ya tienen folio asignado');
    }
    return;
  }

  if (!confirm(`Se asignaran folios a ${pendientesSeleccionados.length} ticket(s) seleccionado(s) en orden cronologico. Continuar?`)) return;

  // Ordenar cronológicamente
  pendientesSeleccionados.sort((a, b) => new Date(a.fecha_factura) - new Date(b.fecha_factura));

  // Asignar folios
  pendientesSeleccionados.forEach(f => {
    f.folio_fuera_de_linea = `${serieActiva}${String(siguienteNumero).padStart(4, '0')}`;
    siguienteNumero++;
  });

  localStorage.setItem(`serie_${serieActiva}_numero`, siguienteNumero);
  document.getElementById('siguiente-folio').textContent = `${serieActiva}${String(siguienteNumero).padStart(4, '0')}`;

  guardarFacturas();
  renderizarTabla();
  actualizarKPIs();
  aplicarFiltros();

  alert(`Folios asignados: ${pendientesSeleccionados.length} ticket(s)`);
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

window.imprimirFactura = (numeroFactura) => {
  alert('Impresion de ticket en desarrollo - Sprint 3');
};
