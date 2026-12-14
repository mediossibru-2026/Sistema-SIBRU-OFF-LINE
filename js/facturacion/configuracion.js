// js/facturacion/configuracion.js
import { obtenerSeries, setSerie, obtenerAuditoria, borrarTickets, borrarAuditoria, guardarTicketsLote, resetearSeries } from './firestore-fact.js';

const MESES = { EN:'Enero', FE:'Febrero', MR:'Marzo', AB:'Abril', MY:'Mayo', JN:'Junio', JL:'Julio', AG:'Agosto', SP:'Septiembre', OC:'Octubre', NV:'Noviembre', DC:'Diciembre' };
let facturasCache = [];
let seriesCache = {};

function fmt(n) { return '$' + Number(n||0).toLocaleString('es-MX', {minimumFractionDigits:2, maximumFractionDigits:2}); }
function formatoFolio(clave, numero) {
  const [serie, anio] = clave.split('-');
  return `${serie}${String(anio).slice(-2)}-${String(numero).padStart(4,'0')}`;
}

export async function renderizarConfiguracion(facturas) {
  facturasCache = facturas;
  seriesCache = await obtenerSeries();
  renderizarSeries();
  renderizarClientes(facturas);
  await renderizarAuditoria();
}

function renderizarSeries() {
  const tbody = document.getElementById('series-body');
  if (!tbody) return;
  const claves = Object.keys(seriesCache).sort((a,b) => {
    const [sa, ya] = a.split('-'); const [sb, yb] = b.split('-');
    if (ya !== yb) return ya.localeCompare(yb);
    return sa.localeCompare(sb);
  });
  if (claves.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#888;padding:16px">Sin series creadas. Se generan al asignar folios.</td></tr>';
    return;
  }
  tbody.innerHTML = claves.map(clave => {
    const [serie, anio] = clave.split('-');
    const siguiente = seriesCache[clave] || 1;
    return `<tr>
      <td>${MESES[serie] || serie}</td>
      <td>${anio}</td>
      <td><strong style="color:#1b5e20;font-family:monospace">${serie}</strong></td>
      <td><input type="number" min="1" value="${siguiente}" data-clave="${clave}" class="input-serie"></td>
      <td class="num">${(siguiente-1).toLocaleString('es-MX')}</td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('.input-serie').forEach(inp => {
    inp.addEventListener('change', async (e) => {
      const clave = e.target.dataset.clave;
      const val = parseInt(e.target.value);
      if (isNaN(val) || val < 1) { e.target.value = seriesCache[clave] || 1; return; }
      if (!confirm(`Cambiar contador de ${clave} a ${val}? Próximo folio: ${formatoFolio(clave, val)}`)) { e.target.value = seriesCache[clave] || 1; return; }
      await setSerie(clave, val);
      seriesCache[clave] = val;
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
    if (!mapa[c]) mapa[c] = { count:0, monto:0 };
    mapa[c].count++; mapa[c].monto += f.total||0;
  });
  const lista = Object.entries(mapa).sort((a,b)=>b[1].monto-a[1].monto);
  tbody.innerHTML = lista.map(([c,d]) => `<tr><td>${c}</td><td class="num">${d.count}</td><td class="num">${fmt(d.monto)}</td></tr>`).join('')
    || '<tr><td colspan="3" style="text-align:center;color:#888;padding:20px">Sin clientes</td></tr>';
  const buscador = document.getElementById('cfg-buscar-cliente');
  if (buscador) buscador.oninput = (e) => {
    const q = e.target.value.toLowerCase();
    tbody.querySelectorAll('tr').forEach(tr => { tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none'; });
  };
}

async function renderizarAuditoria() {
  const cont = document.getElementById('auditoria-body');
  if (!cont) return;
  const aud = await obtenerAuditoria();
  if (aud.length === 0) { cont.innerHTML = '<div class="auditoria-vacio">No hay asignaciones registradas.</div>'; return; }
  cont.innerHTML = aud.sort((a,b)=>new Date(b.fecha)-new Date(a.fecha)).map(a => `
    <div class="auditoria-item">
      <div class="auditoria-item-header"><span class="auditoria-rango">${a.folioInicial} — ${a.folioFinal}</span><span class="auditoria-fecha">${new Date(a.fecha).toLocaleString('es-MX')}</span></div>
      <div class="auditoria-detalle"><span><strong>${a.cantidad}</strong> tickets</span><span>Serie <strong>${a.serie}</strong></span><span>Monto <strong>${fmt(a.montoTotal)}</strong></span><span>Usuario <strong>${a.usuario}</strong></span></div>
    </div>`).join('');
}

function mostrarSpinner(texto, sub) {
  let ov = document.getElementById('spinner-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'spinner-overlay';
    ov.className = 'spinner-overlay';
    ov.innerHTML = `<div class="spinner"></div><div class="spinner-texto" id="spinner-texto"></div><div class="spinner-sub" id="spinner-sub"></div>`;
    document.body.appendChild(ov);
  }
  document.getElementById('spinner-texto').textContent = texto;
  document.getElementById('spinner-sub').textContent = sub || '';
  ov.classList.remove('hidden');
}
function actualizarSpinner(texto, sub) {
  const t = document.getElementById('spinner-texto');
  const s = document.getElementById('spinner-sub');
  if (t) t.textContent = texto;
  if (s) s.textContent = sub || '';
}
function ocultarSpinner() {
  const ov = document.getElementById('spinner-overlay');
  if (ov) ov.classList.add('hidden');
}

export function setupConfiguracion() {
  // Exportar JSON
  const btnExport = document.getElementById('btn-exportar-json');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      const data = { version:2, exportado:new Date().toISOString(), facturas:facturasCache, series:seriesCache };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'}));
      a.download = `respaldo_facturacion_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      alert('Respaldo exportado');
    });
  }

  // Importar JSON
  const btnImport = document.getElementById('btn-importar-json');
  const fileJson = document.getElementById('file-json');
  if (btnImport && fileJson) {
    btnImport.addEventListener('click', () => fileJson.click());
    fileJson.addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!Array.isArray(data.facturas)) throw new Error('Archivo no válido');
          if (!confirm(`Restaurar ${data.facturas.length} tickets a Firestore? Se sobrescriben los existentes.`)) return;
          mostrarSpinner('Restaurando respaldo...', 'Escribiendo en Firestore');
          await guardarTicketsLote(data.facturas);
          ocultarSpinner();
          alert('Datos restaurados. Recargando...'); location.reload();
        } catch (err) { ocultarSpinner(); alert('Error al restaurar: ' + err.message); }
      };
      reader.readAsText(file); e.target.value = '';
    });
  }

  // Borrar solo auditoría (opcional)
  const btnAud = document.getElementById('btn-limpiar-auditoria');
  if (btnAud) {
    btnAud.addEventListener('click', async () => {
      if (!confirm('¿Borrar solo el registro de auditoría? Los tickets y series se conservan.')) return;
      mostrarSpinner('Borrando auditoría...', '');
      await borrarAuditoria((p, t) => actualizarSpinner('Borrando auditoría...', `${p} de ${t} registros`));
      ocultarSpinner();
      alert('Auditoría borrada.');
      await renderizarConfiguracion(facturasCache);
    });
  }

  // Borrar todo
  const btnBorrar = document.getElementById('btn-limpiar-todo');
  if (btnBorrar) {
    btnBorrar.addEventListener('click', async () => {
      const palabra = prompt('Para borrar TODO (tickets, folios, series y auditoría) escribe la palabra: BORRAR TODO');
      if (!palabra || palabra.trim().toUpperCase() !== 'BORRAR TODO') {
        alert('Confirmación cancelada. No se escribió la palabra exacta.');
        return;
      }
      mostrarSpinner('Borrando tickets...', 'Preparando');
      await borrarTickets((p, t) => actualizarSpinner('Borrando tickets...', `${p} de ${t}`));
      actualizarSpinner('Borrando auditoría...', '');
      await borrarAuditoria((p, t) => actualizarSpinner('Borrando auditoría...', `${p} de ${t}`));
      actualizarSpinner('Reiniciando series...', '');
      await resetearSeries();
      ocultarSpinner();
      alert('Datos borrados de Firestore. Recargando...');
      location.reload();
    });
  } else {
    console.warn('⚠️ btn-limpiar-todo no encontrado en el HTML');
  }
}
