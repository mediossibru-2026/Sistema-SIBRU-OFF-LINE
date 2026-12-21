import fs from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const OFFSET = 20000; // saltar los 20,000 que ya están en Firebase

const saRaw = fs.readFileSync('./serviceAccountKey.json', 'utf8');
const serviceAccount = JSON.parse(saRaw);

initializeApp({
  credential: cert(serviceAccount)
});

const db = getFirestore();

const dataRaw = fs.readFileSync('./respaldo_facturacion.json', 'utf8');
const data = JSON.parse(dataRaw);

async function subir() {
  const tickets = data.facturas;
  const total = tickets.length;
  const pendientes = total - OFFSET;
  console.log(`Total en respaldo: ${total} | Ya en Firebase: ${OFFSET} | Por subir: ${pendientes}`);

  let subidos = 0;
  for (let i = OFFSET; i < total; i += 500) {
    const lote = tickets.slice(i, i + 500);
    const batch = db.batch();

    lote.forEach(t => {
      const id = `${t.numero_factura}_${t.ticket_microsip}`;
      const ref = db.collection('facturacion_tickets').doc(id);
      batch.set(ref, {
        numero_factura: t.numero_factura,
        ticket_microsip: t.ticket_microsip,
        cliente: t.cliente,
        fecha_factura: t.fecha_factura,
        cajero: t.cajero || '',
        caja: t.caja || 'CAJA01',
        productos: t.productos || [],
        formas_pago: t.formas_pago || {},
        forma_pago: t.forma_pago || '',
        subtotal: t.subtotal || 0,
        iva: t.iva || 0,
        total: t.total || 0,
        kilos_totales: t.kilos_totales || 0,
        folio_fuera_de_linea: t.folio_fuera_de_linea || null,
        estado: t.estado || 'pendiente_folio',
        fecha_importacion: t.fecha_importacion || null,
        fecha_asignacion_folio: t.fecha_asignacion_folio || null,
        fecha_modificacion: t.fecha_modificacion || null
      });
    });

    await batch.commit();
    subidos += lote.length;
    console.log(`Subidos ${subidos} de ${pendientes}`);
  }

  console.log('¡Completado!');
}

subir().catch(console.error);
