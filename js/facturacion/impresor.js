// js/facturacion/impresor.js
// Abre ventana de impresión con formato de ticket térmico 80mm

import { generarHTMLTicket } from './constructor-ticket.js';
import { generarQRDataURL } from './generador-qr.js';

const CSS_TICKET = `
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: 'Courier New', Courier, monospace;
  font-size: 11pt;
  width: 100mm;
  margin: 0 auto;
  padding: 3mm;
  background: white;
  color: black;
}
.t-logo { text-align: center; margin: 4px 0; }
.t-logo img { max-width: 90mm; max-height: 24mm; }
.t-line {
  white-space: pre;
  line-height: 1.3;
  font-size: 11pt;
  letter-spacing: 0;
}
.t-center { text-align: center; }
.t-bold { font-weight: bold; }
.t-qr { text-align: center; margin: 6px 0; }
.t-qr img { width: 35mm; height: 35mm; image-rendering: pixelated; }
.ticket-sep { page-break-after: always; }
`;

export async function imprimirTicketIndividual(ticket) {
  const qrDataURL = await generarQRDataURL('https://gruposibru.facturadorenlinea.com/', 128);
  const contenido = generarHTMLTicket(ticket, qrDataURL);

  const win = window.open('', '_blank', 'width=380,height=700');
  if (!win) {
    alert('Permite ventanas emergentes para imprimir');
    return;
  }

  win.document.write(`<!DOCTYPE html><html><head><title>Ticket ${ticket.folio_fuera_de_linea}</title>
<style>${CSS_TICKET}</style></head><body>${contenido}</body></html>`);
  win.document.close();

  await esperarCarga(win);
  win.focus();
  win.print();
}

export async function imprimirLote(tickets) {
  if (tickets.length === 0) {
    alert('No hay tickets seleccionados para imprimir');
    return;
  }

  let cuerpo = '';
  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    const qrDataURL = await generarQRDataURL('https://gruposibru.facturadorenlinea.com/', 128);
    const contenido = generarHTMLTicket(t, qrDataURL);
    cuerpo += `<div class="${i < tickets.length - 1 ? 'ticket-sep' : ''}">${contenido}</div>`;
  }

  const win = window.open('', '_blank', 'width=380,height=700');
  if (!win) {
    alert('Permite ventanas emergentes para imprimir');
    return;
  }

  win.document.write(`<!DOCTYPE html><html><head><title>Lote de Tickets (${tickets.length})</title>
<style>${CSS_TICKET}</style></head><body>${cuerpo}</body></html>`);
  win.document.close();

  await esperarCarga(win);
  win.focus();
  win.print();
}

function esperarCarga(win) {
  return new Promise(resolve => {
    let intentos = 0;
    const check = setInterval(() => {
      intentos++;
      const imgs = win.document.querySelectorAll('img');
      const todasListas = Array.from(imgs).every(img => img.complete);
      if (todasListas || intentos > 20) {
        clearInterval(check);
        resolve();
      }
    }, 100);
  });
}
