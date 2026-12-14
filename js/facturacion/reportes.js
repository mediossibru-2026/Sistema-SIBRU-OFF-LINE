// js/facturacion/reportes.js
// Generación de los 4 reportes del módulo de facturación

const MESES = {
  2: 'Febrero', 3: 'Marzo', 4: 'Abril', 5: 'Mayo', 6: 'Junio',
  7: 'Julio', 8: 'Agosto', 9: 'Septiembre', 10: 'Octubre',
  11: 'Noviembre', 12: 'Diciembre'
};

export function aplicarFiltrosReporte(facturas, filtros) {
  return facturas.filter(f => {
    const fecha = new Date(f.fecha_factura);
    const mes = fecha.getMonth() + 1;

    if (filtros.mes && mes !== parseInt(filtros.mes)) return false;
    if (filtros.fechaDesde && fecha < new Date(filtros.fechaDesde)) return false;
    if (filtros.fechaHasta && fecha > new Date(filtros.fechaHasta + 'T23:59:59')) return false;
    if (filtros.cliente && !String(f.cliente).toLowerCase().includes(String(filtros.cliente).toLowerCase())) return false;
    if (filtros.formaPago && f.forma_pago !== filtros.formaPago) return false;
    if (filtros.estado) {
      const esFacturado = !!f.folio_fuera_de_linea;
      if (filtros.estado === 'facturado' && !esFacturado) return false;
      if (filtros.estado === 'pendiente' && esFacturado) return false;
    }
    if (filtros.folioSat && !f.numero_factura.toLowerCase().includes(filtros.folioSat.toLowerCase())) return false;

    return true;
  });
}

export function generarReporteFormaPago(facturas) {
  const grupos = {};

  facturas.forEach(f => {
    const fp = f.forma_pago || 'Sin definir';
    if (!grupos[fp]) grupos[fp] = { forma_pago: fp, count: 0, monto: 0 };
    grupos[fp].count++;
    grupos[fp].monto += f.total || 0;
  });

  const filas = Object.values(grupos).sort((a, b) => b.monto - a.monto);
  const totalMonto = filas.reduce((s, g) => s + g.monto, 0);
  const totalCount = filas.reduce((s, g) => s + g.count, 0);

  return {
    tipo: 'forma_pago',
    titulo: 'Totales por Forma de Pago',
    columnas: ['Forma de Pago', 'Tickets', 'Monto', '% del Total'],
    filas: filas.map(g => [
      g.forma_pago,
      g.count,
      g.monto,
      totalMonto > 0 ? (g.monto / totalMonto * 100).toFixed(1) + '%' : '0%'
    ]),
    totales: ['TOTAL', totalCount, totalMonto, '100%'],
    kpis: [
      { label: 'Formas de pago', value: filas.length },
      { label: 'Tickets', value: totalCount },
      { label: 'Monto total', value: totalMonto },
      { label: 'Promedio', value: totalCount > 0 ? totalMonto / totalCount : 0 }
    ]
  };
}

export function generarReporteCliente(facturas) {
  const grupos = {};

  facturas.forEach(f => {
    const cliente = f.cliente || 'Sin cliente';
    if (!grupos[cliente]) grupos[cliente] = { cliente, count: 0, monto: 0, facturas: new Set() };
    grupos[cliente].count++;
    grupos[cliente].monto += f.total || 0;
    grupos[cliente].facturas.add(f.numero_factura);
  });

  const filas = Object.values(grupos).sort((a, b) => b.monto - a.monto);
  const totalMonto = filas.reduce((s, g) => s + g.monto, 0);
  const totalCount = filas.reduce((s, g) => s + g.count, 0);

  return {
    tipo: 'cliente',
    titulo: 'Totales por Cliente',
    columnas: ['Cliente', 'Tickets', 'Facturas SAT', 'Monto', '% del Total'],
    filas: filas.map(g => [
      g.cliente,
      g.count,
      g.facturas.size,
      g.monto,
      totalMonto > 0 ? (g.monto / totalMonto * 100).toFixed(1) + '%' : '0%'
    ]),
    totales: ['TOTAL', totalCount, filas.reduce((s, g) => s + g.facturas.size, 0), totalMonto, '100%'],
    kpis: [
      { label: 'Clientes', value: filas.length },
      { label: 'Tickets', value: totalCount },
      { label: 'Monto total', value: totalMonto },
      { label: 'Ticket promedio', value: totalCount > 0 ? totalMonto / totalCount : 0 }
    ]
  };
}

export function generarReporteFacturaSAT(facturas) {
  const grupos = {};

  facturas.forEach(f => {
    const sat = f.numero_factura || 'SIN_FOLIO';
    if (!grupos[sat]) {
      grupos[sat] = {
        folio_sat: sat,
        cliente: f.cliente,
        fecha: f.fecha_factura,
        tickets: [],
        folios_fuera: [],
        monto: 0,
        formas_pago: new Set()
      };
    }
    grupos[sat].tickets.push({
      folio_fuera: f.folio_fuera_de_linea || 'Pendiente',
      ticket_microsip: f.ticket_microsip,
      monto: f.total || 0,
      forma_pago: f.forma_pago
    });
    if (f.folio_fuera_de_linea) grupos[sat].folios_fuera.push(f.folio_fuera_de_linea);
    grupos[sat].monto += f.total || 0;
    if (f.forma_pago) grupos[sat].formas_pago.add(f.forma_pago);
  });

  const filas = Object.values(grupos).sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  const totalMonto = filas.reduce((s, g) => s + g.monto, 0);
  const totalTickets = filas.reduce((s, g) => s + g.tickets.length, 0);

  return {
    tipo: 'factura_sat',
    titulo: 'Totales por Factura SAT',
    columnas: ['Folio SAT', 'Cliente', 'Fecha', 'Tickets', 'Folios Fuera de Línea', 'Monto'],
    filas: filas.map(g => [
      g.folio_sat,
      g.cliente,
      new Date(g.fecha).toLocaleDateString('es-MX'),
      g.tickets.length,
      g.folios_fuera.length > 0 ? g.folios_fuera.join(', ') : 'Pendiente',
      g.monto
    ]),
    totales: ['TOTAL', '', '', totalTickets, '', totalMonto],
    kpis: [
      { label: 'Facturas SAT', value: filas.length },
      { label: 'Tickets', value: totalTickets },
      { label: 'Monto total', value: totalMonto },
      { label: 'Promedio por factura', value: filas.length > 0 ? totalMonto / filas.length : 0 }
    ],
    detalle: filas
  };
}

export function generarReporteDetalle(facturas) {
  const filas = facturas.map(f => ({
    folio_fuera: f.folio_fuera_de_linea || 'Pendiente',
    folio_sat: f.numero_factura,
    ticket_microsip: f.ticket_microsip,
    cliente: f.cliente,
    fecha: f.fecha_factura,
    forma_pago: f.forma_pago,
    cajero: f.cajero,
    productos: f.productos.length,
    total: f.total || 0
  }));

  const totalMonto = filas.reduce((s, f) => s + f.total, 0);

  return {
    tipo: 'detalle',
    titulo: 'Tickets Detallados',
    columnas: ['Folio Fuera de Línea', 'Folio SAT', 'Ticket Microsip', 'Cliente', 'Fecha', 'Forma Pago', 'Cajero', 'Productos', 'Total'],
    filas: filas.map(f => [
      f.folio_fuera,
      f.folio_sat,
      f.ticket_microsip,
      f.cliente,
      new Date(f.fecha).toLocaleDateString('es-MX'),
      f.forma_pago,
      f.cajero,
      f.productos,
      f.total
    ]),
    totales: ['TOTAL', '', '', '', '', '', '', filas.reduce((s, f) => s + f.productos, 0), totalMonto],
    kpis: [
      { label: 'Tickets', value: filas.length },
      { label: 'Monto total', value: totalMonto },
      { label: 'Productos', value: filas.reduce((s, f) => s + f.productos, 0) },
      { label: 'Ticket promedio', value: filas.length > 0 ? totalMonto / filas.length : 0 }
    ]
  };
}

export function renderizarReporte(reporte) {
  const contenedor = document.getElementById('reporte-contenido');

  // KPIs
  const kpisHTML = `
    <div class="reporte-kpi-grid">
      ${reporte.kpis.map(k => `
        <div class="reporte-kpi">
          <div class="label">${k.label}</div>
          <div class="value">${typeof k.value === 'number' ? (k.value.toLocaleString('es-MX', { maximumFractionDigits: 2 }) + (k.label.includes('Monto') || k.label.includes('Promedio') ? '' : '')) : k.value}</div>
        </div>
      `).join('')}
    </div>
  `;

  // Tabla
  let tablaHTML = '<table class="reporte-tabla"><thead><tr>';
  reporte.columnas.forEach(c => tablaHTML += `<th>${c}</th>`);
  tablaHTML += '</tr></thead><tbody>';

  if (reporte.tipo === 'factura_sat') {
    // Renderizado especial con filas expandibles
    reporte.detalle.forEach((g, idx) => {
      tablaHTML += `
        <tr class="factura-row" data-idx="${idx}">
          <td><strong>${g.folio_sat}</strong></td>
          <td>${g.cliente}</td>
          <td>${new Date(g.fecha).toLocaleDateString('es-MX')}</td>
          <td class="num">${g.tickets.length}</td>
          <td>${g.folios_fuera.length > 0 ? g.folios_fuera.join(', ') : '<em>Pendiente</em>'}</td>
          <td class="num"><strong>${fmtMoneda(g.monto)}</strong></td>
        </tr>
        <tr class="detalle-factura" id="detalle-${idx}">
          <td colspan="6">
            ${g.tickets.map(t => `
              <div style="padding:4px 0;border-bottom:1px solid #f0f0f0">
                <span class="ticket-chip">${t.folio_fuera}</span>
                <span>${t.ticket_microsip}</span>
                <span style="float:right;font-family:monospace">${fmtMoneda(t.monto)}</span>
                <span style="float:right;margin-right:12px;color:#666">${t.forma_pago}</span>
              </div>
            `).join('')}
          </td>
        </tr>
      `;
    });
  } else {
    reporte.filas.forEach(f => {
      tablaHTML += '<tr>';
      f.forEach((c, i) => {
        const esNumero = typeof c === 'number';
        const esMonto = i === f.length - 1 && (reporte.tipo === 'forma_pago' || reporte.tipo === 'cliente' || reporte.tipo === 'detalle');
        if (esMonto && esNumero) {
          tablaHTML += `<td class="num"><strong>${fmtMoneda(c)}</strong></td>`;
        } else if (esNumero) {
          tablaHTML += `<td class="num">${c.toLocaleString('es-MX')}</td>`;
        } else {
          tablaHTML += `<td>${c}</td>`;
        }
      });
      tablaHTML += '</tr>';
    });
  }

  tablaHTML += '</tbody><tfoot><tr>';
  reporte.totales.forEach((t, i) => {
    const esMonto = i === reporte.totales.length - 1 && typeof t === 'number';
    if (esMonto) {
      tablaHTML += `<td class="num">${fmtMoneda(t)}</td>`;
    } else if (typeof t === 'number') {
      tablaHTML += `<td class="num">${t.toLocaleString('es-MX')}</td>`;
    } else {
      tablaHTML += `<td>${t}</td>`;
    }
  });
  tablaHTML += '</tr></tfoot></table>';

  contenedor.innerHTML = kpisHTML + tablaHTML;

  // Event listeners para filas expandibles
  if (reporte.tipo === 'factura_sat') {
    contenedor.querySelectorAll('.factura-row').forEach(row => {
      row.addEventListener('click', () => {
        const idx = row.dataset.idx;
        const detalle = document.getElementById(`detalle-${idx}`);
        detalle.classList.toggle('expandido');
      });
    });
  }
}

function fmtMoneda(n) {
  if (n === null || n === undefined || isNaN(n)) return '$0.00';
  return '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function exportarReporteCSV(reporte) {
  if (!reporte || !reporte.filas) {
    alert('No hay reporte para exportar. Genera un reporte primero.');
    return;
  }

  const headers = reporte.columnas;
  const rows = reporte.filas.map(f => f.map(c => {
    if (typeof c === 'number') {
      return reporte.tipo === 'detalle' && c === f[f.length - 1] ? c.toFixed(2) : c;
    }
    return `"${String(c).replace(/"/g, '""')}"`;
  }));

  const totalRow = reporte.totales.map(t => {
    if (typeof t === 'number') return t.toFixed(2);
    return `"${t}"`;
  });

  const csv = [headers, ...rows, totalRow].map(row => row.join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reporte_${reporte.tipo}_${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportarReportePDF(reporte) {
  if (!reporte || !reporte.filas) {
    alert('No hay reporte para exportar. Genera un reporte primero.');
    return;
  }

  // Generar HTML imprimible
  let html = `<!DOCTYPE html><html><head><title>${reporte.titulo}</title>
<style>
  body { font-family: Arial, sans-serif; padding: 20px; font-size: 11px; }
  h1 { color: #1b5e20; font-size: 18px; margin-bottom: 4px; }
  .fecha { color: #666; font-size: 11px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th { background: #2e7d32; color: white; padding: 8px; text-align: left; font-size: 10px; }
  td { padding: 6px 8px; border-bottom: 1px solid #e0e0e0; }
  tr:nth-child(even) { background: #f9fbf9; }
  tfoot td { background: #f5f7f5; font-weight: bold; border-top: 2px solid #2e7d32; }
  .num { text-align: right; font-family: 'Courier New', monospace; }
  .kpi { display: inline-block; margin-right: 24px; margin-bottom: 12px; }
  .kpi-label { font-size: 10px; color: #666; text-transform: uppercase; }
  .kpi-value { font-size: 16px; font-weight: bold; color: #1b5e20; font-family: 'Courier New', monospace; }
</style></head><body>
<h1>${reporte.titulo}</h1>
<div class="fecha">Generado: ${new Date().toLocaleString('es-MX')}</div>
<div>
  ${reporte.kpis.map(k => `
    <div class="kpi">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value">${typeof k.value === 'number' ? (k.label.includes('Monto') || k.label.includes('Promedio') ? '$' + k.value.toLocaleString('es-MX', {minimumFractionDigits:2, maximumFractionDigits:2}) : k.value.toLocaleString('es-MX')) : k.value}</div>
    </div>
  `).join('')}
</div>
<table>
<thead><tr>${reporte.columnas.map(c => `<th>${c}</th>`).join('')}</tr></thead>
<tbody>
${reporte.filas.map(f => `<tr>${f.map((c, i) => {
  const esMonto = i === f.length - 1 && (reporte.tipo === 'forma_pago' || reporte.tipo === 'cliente' || reporte.tipo === 'detalle');
  if (esMonto && typeof c === 'number') return `<td class="num">$${c.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>`;
  if (typeof c === 'number') return `<td class="num">${c.toLocaleString('es-MX')}</td>`;
  return `<td>${c}</td>`;
}).join('')}</tr>`).join('')}
</tbody>
<tfoot><tr>${reporte.totales.map((t, i) => {
  const esMonto = i === reporte.totales.length - 1 && typeof t === 'number';
  if (esMonto) return `<td class="num">$${t.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>`;
  if (typeof t === 'number') return `<td class="num">${t.toLocaleString('es-MX')}</td>`;
  return `<td>${t}</td>`;
}).join('')}</tr></tfoot>
</table>
</body></html>`;

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    alert('Permite ventanas emergentes para exportar PDF');
    return;
  }
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 300);
}
