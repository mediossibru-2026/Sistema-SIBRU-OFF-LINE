const fs = require('fs');
const admin = require('firebase-admin');

// Inicializar Firebase Admin
const serviceAccount = require('./serviceAccountKey.json'); // descargar desde Firebase Console
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();

// Leer el respaldo
const data = JSON.parse(fs.readFileSync('respaldo_facturacion_2026-12-17.json', 'utf8'));

// Subir en lotes de 500
async function subir() {
  const tickets = data.facturas;
  const total = tickets.length;
  
  for (let i = 0; i < total; i += 500) {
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
    console.log(`Subidos ${Math.min(i + 500, total)} de ${total}`);
  }
  
  console.log('¡Completado!');
}

subir().catch(console.error);
