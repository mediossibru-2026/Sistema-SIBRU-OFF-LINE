// js/facturacion/configuracion.js

const SERIES_MENSUALES = {
  EN: 'Enero', FE: 'Febrero', MR: 'Marzo', AB: 'Abril',
  MY: 'Mayo', JN: 'Junio', JL: 'Julio', AG: 'Agosto',
  SP: 'Septiembre', OC: 'Octubre', NV: 'Noviembre', DC: 'Diciembre'
};

export function renderizarConfiguracion(facturas) {
  renderizarSeries();
  renderizarClientes(facturas);
  renderizarAuditoria();
}

function renderizarSeries() {
  const tbody = document.getElementById('series-body');
  if (!tbody) return;

  let html = '';
  Object.entries(SERIES_MENSUALES).forEach(([serie, mes]) => {
    const siguiente = parseInt(localStorage.getItem(`serie_${serie}_numero`) || '1');
    const asignados = siguiente - 1;
    html += `
      <tr>
        <td>${mes}</td>
        <td><strong style="color:#1b5e20;font-family:monospace">${serie}</strong></td>
        <td><input type="number" min="1" value="${siguiente}" data-serie="${serie}" class="input-serie"></td>
        <td class="num">${asignados.toLocaleString('es-MX')}</td>
      </tr>
    `;
  });
  tbody.innerHTML = html;

  tbody.querySelectorAll('.input-serie').forEach(input => {
    input.addEventListener('change', (e) => {
      const serie = e.target.dataset.serie;
      const valor = parseInt(e.target.value);
      if (isNaN(valor) || valor < 1) {
        alert('Valor inválido');
        e.target.value = localStorage.getItem(`serie_${serie}_numero`) || '1';
        return;
      }
      if (!confirm(`Cambiar contador de ${serie} a ${valor}? El próximo folio será ${serie}${String(valor).padStart(4,'0')}`)) {
        e.target.value = localStorage.getItem(`serie_${serie}_numero`) || '1';
        return;
      }
      localStorage.setItem(`serie_${serie}_numero`, valor);
      renderizarSeries();
    });
  });
}

function renderizarClientes(facturas) {
  const tbody = document.getElementById('clientes-body');
  if (!tbody) return;

  const mapa = {};
  facturas.forEach(f => {
    const c = f.cliente || 'Sin cliente';
    if (!mapa[c]) mapa[c] = { count: 0, monto: 0 };
    mapa[c].count++;
    mapa[c].monto += f.total || 0;
  });

  const lista = Object.entries(mapa).sort((a, b) => b[1].monto - a[1].monto);

  tbody.innerHTML = lista.map(([cliente, datos]) => `
    <tr>
      <td>${cliente}</td>
      <td class="num">${datos.count}</td>
      <td class="num">$${datos.monto.toLocaleString('es-MX', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
    </tr>
  `).join('') || '<tr><td colspan="3" style="text-align:center;color:#888;padding:20px">Sin clientes</td></tr>';

  // Filtro de búsqueda
  const buscador = document.getElementById('cfg-buscar-cliente');
  if (buscador) {
    buscador.oninput = (e) => {
      const q = e.target.value.toLowerCase();
      tbody.querySelectorAll('tr').forEach(tr => {
        const txt = tr.textContent.toLowerCase();
        tr.style.display = txt.includes(q) ? '' : 'none';
      });
    };
  }
}

function renderizarAuditoria() {
  const cont = document.getElementById('auditoria-body');
  if (!cont) return;

  const auditoria = JSON.parse(localStorage.getItem('auditoria_folios') || '[]');

  if (auditoria.length === 0) {
    cont.innerHTML = '<div class="auditoria-vacio">No hay asignaciones registradas.</div>';
    return;
  }

  // Más recientes primero
  const orden = [...auditoria].reverse();

  cont.innerHTML = orden.map(a => `
    <div class="auditoria-item">
      <div class="auditoria-item-header">
        <span class="auditoria-rango">${a.folioInicial} — ${a.folioFinal}</span>
        <span class="auditoria-fecha">${new Date(a.fecha).toLocaleString('es-MX')}</span>
      </div>
      <div class="auditoria-detalle">
        <span><strong>${a.cantidad}</strong> tickets</span>
        <span>Serie <strong>${a.serie}</strong></span>
        <span>Monto <strong>$${a.montoTotal.toLocaleString('es-MX', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</strong></span>
        <span>Usuario <strong>${a.usuario}</strong></span>
      </div>
    </div>
  `).join('');
}

export function setupConfiguracion(facturas, onAfterClear) {
  // Exportar JSON
  document.getElementById('btn-exportar-json').addEventListener('click', () => {
    const data = {
      version: 1,
      exportado: new Date().toISOString(),
      facturas: facturas,
      series: {},
      auditoria: JSON.parse(localStorage.getItem('auditoria_folios') || '[]')
    };
    Object.keys(SERIES_MENSUALES).forEach(s => {
      data.series[s] = localStorage.getItem(`serie_${s}_numero`) || '1';
    });

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_facturacion_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    alert('Respaldo exportado correctamente');
  });

  // Importar JSON
  document.getElementById('btn-importar-json').addEventListener('click', () => {
    document.getElementById('file-json').click();
  });

  document.getElementById('file-json').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.facturas || !Array.isArray(data.facturas)) {
          throw new Error('Archivo no válido');
        }
        if (!confirm(`Restaurar ${data.facturas.length} tickets? Se reemplazarán los datos actuales.`)) return;

        localStorage.setItem('facturas', JSON.stringify(data.facturas));
        Object.entries(data.series || {}).forEach(([s, n]) => {
          localStorage.setItem(`serie_${s}_numero`, n);
        });
        if (data.auditoria) {
          localStorage.setItem('auditoria_folios', JSON.stringify(data.auditoria));
        }
        alert('Datos restaurados. Recargando...');
        location.reload();
      } catch (err) {
        alert('Error al restaurar: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // Borrar todo (doble confirmación)
  document.getElementById('btn-limpiar-todo').addEventListener('click', () => {
    if (!confirm('ADVERTENCIA: Se borrarán TODOS los tickets, folios asignados y auditoría. Esta acción NO se puede deshacer. Continuar?')) return;
    if (!confirm('Confirmación final: ¿Borrar definitivamente todos los datos?')) return;

    localStorage.removeItem('facturas');
    localStorage.removeItem('auditoria_folios');
    Object.keys(SERIES_MENSUALES).forEach(s => localStorage.removeItem(`serie_${s}_numero`));
    alert('Datos borrados. Recargando...');
    location.reload();
  });
}
