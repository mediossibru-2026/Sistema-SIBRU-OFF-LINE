// js/facturacion/configuracion.js
import { obtenerSeries, setSerie, obtenerAuditoria, borrarTickets, borrarAuditoria, guardarTicketsLote } from './firestore-fact.js';

const SERIES_MENSUALES = {
  EN:'Enero', FE:'Febrero', MR:'Marzo', AB:'Abril', MY:'Mayo', JN:'Junio',
  JL:'Julio', AG:'Agosto', SP:'Septiembre', OC:'Octubre', NV:'Noviembre', DC:'Diciembre'
};
let facturasCache = [];
let seriesCache = {};

function fmt(n) { return '$' + Number(n||0).toLocaleString('es-MX', {minimumFractionDigits:2, maximumFractionDigits:2}); }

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
  tbody.innerHTML = Object.entries(SERIES_MENSUALES).map(([serie, mes]) => {
    const siguiente = seriesCache[serie] || 1;
    return `<tr>
      <td>${mes}</td>
      <td><strong style="color:#1b5e20;font-family:monospace">${serie}</strong></td>
      <td><input type="number" min="1" value="${siguiente}" data-serie="${serie}" class="input-serie"></td>
      <td class="num">${(siguiente-1).toLocaleString('es-MX')}</td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('.input-serie').forEach(inp => {
    inp.addEventListener('change', async (e) => {
      const serie = e.target.dataset.serie;
      const val = parseInt(e.target.value);
      if (isNaN(val) || val < 1) { e.target.value = seriesCache[serie] || 1; return; }
      if (!confirm(`Cambiar contador de ${serie} a ${val}? Próximo folio: ${serie}${String(val).padStart(4,'0')}`)) { e.target.value = seriesCache[serie] || 1; return; }
      await setSerie(serie, val);
      seriesCache[serie] = val;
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

export function setupConfiguracion() {
  document.getElementById('btn-exportar-json').addEventListener('click', () => {
    const data = { version:2, exportado:new Date().toISOString(), facturas:facturasCache, series:seriesCache };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'}));
    a.download = `respaldo_facturacion_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    alert('Respaldo exportado');
  });

  document.getElementById('btn-importar-json').addEventListener('click',
    () => document.getElementById('file-json').click());

  document.getElementById('file-json').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!Array.isArray(data.facturas)) throw new Error('Archivo no válido');
        if (!confirm(`Restaurar ${data.facturas.length} tickets a Firestore? Se sobrescriben los existentes.`)) return;
        await guardarTicketsLote(data.facturas);
        alert('Datos restaurados. Recargando...'); location.reload();
      } catch (err) { alert('Error al restaurar: ' + err.message); }
    };
    reader.readAsText(file); e.target.value = '';
  });

  document.getElementById('btn-limpiar-todo').addEventListener('click', async () => {
    if (!confirm('ADVERTENCIA: Se borrarán TODOS los tickets y folios de Firestore. NO se puede deshacer.')) return;
    if (!confirm('Confirmación final: ¿Borrar definitivamente?')) return;
    await borrarTickets();
    await borrarAuditoria();
    alert('Datos borrados de Firestore. Recargando...'); location.reload();
  });
}
