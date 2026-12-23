// js/facturacion/configuracion.js
import { obtenerSeries, setSerie, obtenerAuditoria, borrarTickets, borrarAuditoria, borrarImportaciones, guardarTicketsLote, resetearSeries } from './firestore-fact.js';

const MESES = { EN:'Enero', FE:'Febrero', MR:'Marzo', AB:'Abril', MY:'Mayo', JN:'Junio', JL:'Julio', AG:'Agosto', SP:'Septiembre', OC:'Octubre', NV:'Noviembre', DC:'Diciembre' };
const MES_ORDEN = { EN:1, FE:2, MR:3, AB:4, MY:5, JN:6, JL:7, AG:8, SP:9, OC:10, NV:11, DC:12 };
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

function calcularMontoSerie(clave) {
  const [serie, anio] = clave.split('-');
  const prefijo = `${serie}${String(anio).slice(-2)}-`;
  return facturasCache
    .filter(f => f.folio_fuera_de_linea && f.folio_fuera_de_linea.startsWith(prefijo))
    .reduce((sum, f) => sum + (f.total || 0), 0);
}

function renderizarSeries() {
  const tbody = document.getElementById('series-body');
  if (!tbody) return;
  const claves = Object.keys(seriesCache).sort((a,b) => {
    const [sa, ya] = a.split('-'); const [sb, yb] = b.split('-');
    if (ya !== yb) return ya.localeCompare(yb);
    return (MES_ORDEN[sa] || 0) - (MES_ORDEN[sb] || 0);
  });
  if (claves.length === 0) {
  tbody.innerHTML = `
    <tr style="background:#f5f7f5;font-weight:600">
      <td>MES</td><td>AÑO</td><td>SERIE</td><td>SIGUIENTE</td><td>ASIGNADOS</td><td style="text-align:right">TOTAL</td>
    </tr>
  ` + claves.map(clave => {
    const [serie, anio] = clave.split('-');
    const siguiente = seriesCache[clave] || 1;
    const asignados = siguiente - 1;
    const monto = calcularMontoSerie(clave);
    return `<tr>
      <td>${MESES[serie] || serie}</td>
      <td>${anio}</td>
      <td><strong style="color:#1b5e20;font-family:monospace">${serie}</strong></td>
      <td><input type="number" min="1" value="${siguiente}" data-clave="${clave}" class="input-serie" readonly style="cursor:pointer;background:#f5f5f5" title="Clic para editar (requiere confirmación)"></td>
      <td class="num">${asignados.toLocaleString('es-MX')}</td>
      <td class="num" style="font-weight:600">${fmt(monto)}</td>
    </tr>`;
  }).join('');
  
  tbody.querySelectorAll('.input-serie').forEach(inp => {
    // [FIX 1] Clic para activar edición con confirmación
    inp.addEventListener('click', async (e) => {
      if (!inp.readOnly) return; // ya está en modo edición
      
      const clave = inp.dataset.clave;
      const valActual = seriesCache[clave] || 1;
      const proximo = formatoFolio(clave, valActual);
      
      const palabra = prompt(
        `AJUSTE DE SERIE (uso exclusivo para correcciones).\n\nSerie: ${clave}\nPróximo folio actual: ${proximo}\n\nPara habilitar la edición escribe: AJUSTAR`
      );
      
      if (!palabra || palabra.trim().toUpperCase() !== 'AJUSTAR') {
        return; // canceló o palabra incorrecta
      }
      
      // Habilitar edición temporalmente
      inp.readOnly = false;
      inp.style.background = '#fff';
      inp.focus();
      inp.select();
      
      // Al perder el focus o presionar Enter, validar y bloquear de nuevo
      const validarYBloquear = async () => {
        const nuevoVal = parseInt(inp.value);
        if (isNaN(nuevoVal) || nuevoVal < 1 || nuevoVal === valActual) {
          inp.value = valActual;
        } else {
          await setSerie(clave, nuevoVal);
          seriesCache[clave] = nuevoVal;
          alert(`Contador de ${clave} ajustado a ${nuevoVal}.`);
        }
        inp.readOnly = true;
        inp.style.background = '#f5f5f5';
        inp.removeEventListener('blur', validarYBloquear);
        inp.removeEventListener('keydown', handleEnter);
        renderizarSeries();
      };
      
      const handleEnter = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inp.blur(); // dispara validarYBloquear
        }
      };
      
      inp.addEventListener('blur', validarYBloquear);
      inp.addEventListener('keydown', handleEnter);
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

  const listaCompleta = Object.entries(mapa).sort((a, b) => b[1].monto - a[1].monto);
  window._clientesLista = listaCompleta;

  const dl = document.getElementById('clientes-datalist-cfg');
  if (dl) dl.innerHTML = listaCompleta.map(([c]) => `<option value="${c}">`).join('');

  const total = listaCompleta.length;
  const mostrar = listaCompleta.slice(0, 10);

  tbody.innerHTML = mostrar.map(([c, d]) => `<tr><td>${c}</td><td class="num">${d.count}</td><td class="num">${fmt(d.monto)}</td></tr>`).join('')
    || '<tr><td colspan="3" style="text-align:center;color:#888;padding:20px">Sin clientes</td></tr>';

  const nota = document.getElementById('clientes-nota');
  if (nota) nota.textContent = `Mostrando 10 de ${total} clientes. Usa el buscador para encontrar otros.`;

  const buscador = document.getElementById('cfg-buscar-cliente');
  if (buscador) {
    buscador.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      const lista = window._clientesLista || [];
      const filtrados = q ? lista.filter(([c]) => c.toLowerCase().includes(q)) : lista.slice(0, 10);
      tbody.innerHTML = filtrados.map(([c, d]) => `<tr><td>${c}</td><td class="num">${d.count}</td><td class="num">${fmt(d.monto)}</td></tr>`).join('')
        || '<tr><td colspan="3" style="text-align:center;color:#888;padding:20px">Sin resultados</td></tr>';
      const n = document.getElementById('clientes-nota');
      if (n) {
        if (q) n.textContent = `${filtrados.length} cliente(s) encontrado(s)`;
        else n.textContent = `Mostrando 10 de ${lista.length} clientes. Usa el buscador para encontrar otros.`;
      }
    };
  }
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

function on(id, event, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, fn);
  else console.warn(`Configuracion: elemento no encontrado: ${id}`);
}

export function setupConfiguracion() {
  on('btn-exportar-json', 'click', () => {
    const data = { version:2, exportado:new Date().toISOString(), facturas:facturasCache, series:seriesCache };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'}));
    a.download = `respaldo_facturacion_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    alert('Respaldo exportado');
  });

  on('btn-importar-json', 'click', () => {
    const fileInput = document.getElementById('file-json');
    if (fileInput) fileInput.click();
  });

  on('file-json', 'change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!Array.isArray(data.facturas)) throw new Error('Archivo no valido');
        if (!confirm(`Restaurar ${data.facturas.length} tickets a Firestore? Se sobrescriben los existentes.`)) return;
        mostrarSpinner('Restaurando respaldo...', 'Escribiendo en Firestore');
        await guardarTicketsLote(data.facturas);
        ocultarSpinner();
        alert('Datos restaurados. Recargando...'); location.reload();
      } catch (err) { ocultarSpinner(); alert('Error al restaurar: ' + err.message); }
    };
    reader.readAsText(file); e.target.value = '';
  });

  on('btn-limpiar-auditoria', 'click', async () => {
    if (!confirm('¿Borrar solo el registro de auditoria? Los tickets y series se conservan.')) return;
    mostrarSpinner('Borrando auditoria...', '');
    await borrarAuditoria((p, t) => actualizarSpinner('Borrando auditoria...', `${p} de ${t} registros`));
    ocultarSpinner();
    alert('Auditoria borrada.');
    await renderizarConfiguracion(facturasCache);
  });

  on('btn-limpiar-todo', 'click', async () => {
    const palabra = prompt('Para borrar TODO (tickets, folios, series, auditoria e importaciones) escribe la palabra: BORRAR TODO');
    if (!palabra || palabra.trim().toUpperCase() !== 'BORRAR TODO') {
      alert('Confirmacion cancelada. No se escribio la palabra exacta.');
      return;
    }
    mostrarSpinner('Borrando...', 'Preparando');
    await borrarTickets((p, t) => actualizarSpinner('Borrando tickets...', `${p} de ${t}`));
    actualizarSpinner('Borrando auditoria...', '');
    await borrarAuditoria((p, t) => actualizarSpinner('Borrando auditoria...', `${p} de ${t}`));
    actualizarSpinner('Borrando importaciones...', '');
    await borrarImportaciones((p, t) => actualizarSpinner('Borrando importaciones...', `${p} de ${t}`));
    actualizarSpinner('Reiniciando series...', '');
    await resetearSeries();
    ocultarSpinner();
    alert('Datos borrados de Firestore. Recargando...');
    location.reload();
  });
}
