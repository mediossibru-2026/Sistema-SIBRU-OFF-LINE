// js/facturacion/constructor-ticket.js
// Construye el ticket en formato exacto de 80mm (32 caracteres por línea)

const ANCHO = 32;
const LOGO_URL = 'https://res.cloudinary.com/sdhnyr5e/image/upload/v1793814011/Retrato_Google_con_Sonrisa.png';
const URL_FACTURACION = 'https://gruposibru.facturadorenlinea.com/';

// Formato de número con separador de miles: 10075.5 -> "10,075.50"
function fmt(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function construirTicket(ticket) {
  const lineas = [];

  // Logo
  lineas.push({ tipo: 'logo' });

  // Encabezado empresa (en negritas)
  lineas.push({ tipo: 'bold-center', texto: '*** GRUPO SIBRÜ***' });
  lineas.push({ tipo: 'bold-center', texto: 'Av. Morelos SN Local 1,Centro' });
  lineas.push({ tipo: 'bold-center', texto: 'Urbano, Cuautitlán Izcalli' });
  lineas.push({ tipo: 'bold-center', texto: 'TEL: 554206 0029 Y 554987 8203' });
  lineas.push({ tipo: 'bold-center', texto: '*** VENTA DE MOSTRADOR ***' });

  // Fecha y folio
  const fecha = new Date(ticket.fecha_factura);
  const fechaStr = `${String(fecha.getDate()).padStart(2,'0')}/${String(fecha.getMonth()+1).padStart(2,'0')}/${fecha.getFullYear()}`;
  const folio = ticket.folio_fuera_de_linea || 'SIN_FOLIO';
  lineas.push({ tipo: 'left', texto: `Fecha:${fechaStr} Folio:${folio}` });
  lineas.push({ tipo: 'left', texto: `Factura SAT: ${ticket.numero_factura}` });

  // Separador
  lineas.push({ tipo: 'separator' });

  // Caja, cajero, cliente
  const caja = ticket.caja || 'CAJA01';
  const cajero = ticket.cajero || '—';
  const cliente = (ticket.cliente || 'Público en general').toUpperCase();
  const cajaCorta = String(caja).length > 10 ? String(caja).substring(0, 8) + '..' : caja;
  const cajeroCorto = String(cajero).length > 12 ? String(cajero).substring(0, 10) + '..' : cajero;
  lineas.push({ tipo: 'left', texto: padRight(`Caja: ${cajaCorta}`, 16) + padRight(`Cajero: ${cajeroCorto}`, 16) });
  const clienteTrunc = cliente.length > 28 ? cliente.substring(0, 26) + '..' : cliente;
  lineas.push({ tipo: 'left', texto: `Cliente: ${clienteTrunc}` });

  // Separador
  lineas.push({ tipo: 'separator' });

  // Encabezados de productos: 7 + 11 + 7 + 7 = 32
  lineas.push({ tipo: 'left', texto: padRight('CANT.', 7) + padRight('DESCRIP.', 11) + padRight('PRECIO', 7) + padLeft('IMPORTE', 7) });

  // Productos en 2 líneas cada uno
  ticket.productos.forEach(p => {
    const nombre = truncar(p.nombre, 18);
    const importe = fmt(p.subtotal);
    const cantidad = p.cantidad.toFixed(4);
    const precio = fmt(p.precio);

    // Línea 1: nombre + importe
    lineas.push({ tipo: 'left', texto: padRight(nombre, 18) + padLeft(importe, 14) });
    // Línea 2: cantidad + precio
    lineas.push({ tipo: 'left', texto: '  ' + padRight(cantidad, 14) + padLeft(precio, 16) });
  });

  // Kilos totales (solo si aplica)
  if (ticket.kilos_totales && ticket.kilos_totales > 0) {
    lineas.push({ tipo: 'left', texto: '' });
    lineas.push({ tipo: 'bold', texto: padRight('KILOS TOTALES:', 20) + padLeft(fmt(ticket.kilos_totales), 12) });
  }

  // Separador
  lineas.push({ tipo: 'separator' });

  // Total
  lineas.push({ tipo: 'left', texto: padLeft('TOTAL', 20) + padLeft('$' + fmt(ticket.total), 12) });

  // Formas de pago
  lineas.push({ tipo: 'center', texto: '--FORMA DE COBRO--' });

  const formasPago = agruparPorFormaPago(ticket);
  Object.entries(formasPago).forEach(([fp, monto]) => {
    lineas.push({ tipo: 'left', texto: padRight(fp, 16) + padLeft(fmt(monto), 16) });
  });

  // QR
  lineas.push({ tipo: 'center', texto: 'Genere la factura de su compra aqui:' });
  lineas.push({ tipo: 'qr', url: URL_FACTURACION });

  // Footer
  lineas.push({ tipo: 'center', texto: '***4uevolution.com Ver 02.08.26***' });

  return lineas;
}

function agruparPorFormaPago(ticket) {
  const grupos = {};

  ticket.productos.forEach(p => {
    const fp = p.forma_pago || ticket.forma_pago || 'Efectivo';
    if (!grupos[fp]) grupos[fp] = 0;
    grupos[fp] += p.subtotal;
  });

  return grupos;
}

function truncar(str, maxLen) {
  if (str.length <= maxLen) return str;
  return str.substring(0, maxLen - 2) + '..';
}

function padRight(str, len) {
  return String(str).padEnd(len, ' ');
}

function padLeft(str, len) {
  return String(str).padStart(len, ' ');
}

export function generarHTMLTicket(ticket, qrDataURL) {
  const lineas = construirTicket(ticket);
  let html = '';

  lineas.forEach(l => {
    switch (l.tipo) {
      case 'logo':
        html += `<div class="t-logo"><img src="${LOGO_URL}" alt="SIBRÜ"></div>`;
        break;
      case 'bold-center':
        html += `<div class="t-line t-center t-bold">${escaparHTML(l.texto)}</div>`;
        break;
      case 'left':
        html += `<div class="t-line">${escaparHTML(l.texto)}</div>`;
        break;
      case 'bold':
        html += `<div class="t-line t-bold">${escaparHTML(l.texto)}</div>`;
        break;
      case 'separator':
        html += `<div class="t-line">--------------------------------</div>`;
        break;
      case 'qr':
        html += `<div class="t-qr"><img src="${qrDataURL}" alt="QR"></div>`;
        break;
    }
  });

  return html;
}

function escaparHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
