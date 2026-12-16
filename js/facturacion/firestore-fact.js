// js/facturacion/firestore-fact.js
// Capa de sincronización: IndexedDB (principal) + Firestore (respaldo)

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc,
  deleteDoc, writeBatch, runTransaction
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import {
  obtenerTicketsDB, guardarTicketsDB, actualizarTicketsDB,
  obtenerSeriesDB, setSerieDB, resetearSeriesDB,
  registrarAuditoriaDB, obtenerAuditoriaDB, borrarAuditoriaDB,
  registrarImportacionDB, obtenerImportacionesDB,
  obtenerLastSync, setLastSync, borrarTicketsDB, limpiarTodoDB
} from './indexeddb.js';

const firebaseConfig = {
  apiKey: "AIzaSyCsBT0lJ5671p_EOkQbkg5ZJu4rrsmqOuk",
  authDomain: "sistema-off-line.firebaseapp.com",
  projectId: "sistema-off-line",
  storageBucket: "sistema-off-line.firebasestorage.app",
  messagingSenderId: "681964055156",
  appId: "1:681964055156:web:3feb35c8ee47f7de99ff21"
};

let db = null;
function getDb() {
  if (db) return db;
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  return db;
}

const TICKETS = "facturacion_tickets";
const CONFIG = "facturacion_config";
const AUDITORIA = "facturacion_auditoria";
const IMPORTACIONES = "facturacion_importaciones";

function ticketId(t) { return `${t.numero_factura}_${t.ticket_microsip}`; }

// ============ LECTURAS (siempre desde IndexedDB) ============

export async function obtenerTickets() {
  return await obtenerTicketsDB();
}

export async function obtenerSeries() {
  return await obtenerSeriesDB();
}

export async function obtenerAuditoria() {
  return await obtenerAuditoriaDB();
}

export async function obtenerImportaciones() {
  return await obtenerImportacionesDB();
}

// ============ PRIMERA SINCRONIZACIÓN (Firestore → IndexedDB) ============

export async function sincronizarDesdeFirestore(onProgress) {
  const base = getDb();
  const lastSync = await obtenerLastSync();
  
  // Traer todos los tickets de Firestore
  const snap = await getDocs(collection(base, TICKETS));
  const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  
  if (onProgress) onProgress(0, docs.length, 'Descargando tickets...');
  
  // Guardar en IndexedDB
  await guardarTicketsDB(docs);
  
  if (onProgress) onProgress(docs.length, docs.length, 'Tickets guardados');
  
  // Traer series
  const seriesSnap = await getDoc(doc(base, CONFIG, 'series'));
  if (seriesSnap.exists()) {
    const series = seriesSnap.data();
    for (const [clave, valor] of Object.entries(series)) {
      await setSerieDB(clave, valor);
    }
  }
  
  // Traer auditoría
  const audSnap = await getDocs(collection(base, AUDITORIA));
  for (const d of audSnap.docs) {
    await registrarAuditoriaDB(d.data());
  }
  
  // Traer importaciones
  const impSnap = await getDocs(collection(base, IMPORTACIONES));
  for (const d of impSnap.docs) {
    await registrarImportacionDB(d.data());
  }
  
  await setLastSync(new Date().toISOString());
  
  return {
    tickets: docs.length,
    series: Object.keys(seriesSnap.exists() ? seriesSnap.data() : {}).length,
    auditoria: audSnap.size,
    importaciones: impSnap.size
  };
}

// ============ SINCRONIZACIÓN INVERSA (IndexedDB → Firestore) ============

export async function sincronizarHaciaFirestore(onProgress) {
  const base = getDb();
  const tickets = await obtenerTicketsDB();
  
  if (onProgress) onProgress(0, tickets.length, 'Subiendo tickets...');
  
  // Subir en lotes de 450
  for (let i = 0; i < tickets.length; i += 450) {
    const chunk = tickets.slice(i, i + 450);
    const batch = writeBatch(base);
    chunk.forEach(t => {
      batch.set(doc(base, TICKETS, t.id), {
        numero_factura: t.numero_factura,
        ticket_microsip: t.ticket_microsip,
        cliente: t.cliente,
        fecha_factura: t.fecha_factura,
        cajero: t.cajero || '',
        caja: t.caja || 'CAJA01',
        productos: t.productos,
        formas_pago: t.formas_pago,
        forma_pago: t.forma_pago,
        subtotal: t.subtotal,
        iva: t.iva,
        total: t.total,
        kilos_totales: t.kilos_totales,
        folio_fuera_de_linea: t.folio_fuera_de_linea || null,
        estado: t.estado || 'pendiente_folio',
        fecha_importacion: t.fecha_importacion,
        fecha_asignacion_folio: t.fecha_asignacion_folio,
        fecha_modificacion: t.fecha_modificacion
      });
    });
    await batch.commit();
    if (onProgress) onProgress(Math.min(i + 450, tickets.length), tickets.length, 'Subiendo tickets...');
  }
  
  // Subir series
  const series = await obtenerSeriesDB();
  if (Object.keys(series).length > 0) {
    await setDoc(doc(base, CONFIG, 'series'), series, { merge: true });
  }
  
  await setLastSync(new Date().toISOString());
  
  return tickets.length;
}

// ============ ESCRITURAS (IndexedDB + Firestore) ============

export async function guardarTicketsLote(tickets, onProgress) {
  // 1. Guardar en IndexedDB (inmediato)
  const count = await guardarTicketsDB(tickets);
  
  // 2. Guardar en Firestore (en segundo plano, por lotes)
  const base = getDb();
  const total = tickets.length;
  for (let i = 0; i < total; i += 450) {
    const chunk = tickets.slice(i, i + 450);
    const batch = writeBatch(base);
    chunk.forEach(t => {
      batch.set(doc(base, TICKETS, ticketId(t)), {
        numero_factura: t.numero_factura,
        ticket_microsip: t.ticket_microsip,
        cliente: t.cliente,
        fecha_factura: t.fecha_factura,
        cajero: t.cajero || '',
        caja: t.caja || 'CAJA01',
        productos: t.productos,
        formas_pago: t.formas_pago,
        forma_pago: t.forma_pago,
        subtotal: t.subtotal,
        iva: t.iva,
        total: t.total,
        kilos_totales: t.kilos_totales,
        folio_fuera_de_linea: t.folio_fuera_de_linea || null,
        estado: t.estado || 'pendiente_folio',
        fecha_importacion: t.fecha_importacion || new Date().toISOString(),
        fecha_asignacion_folio: t.fecha_asignacion_folio || null,
        fecha_modificacion: new Date().toISOString()
      });
    });
    await batch.commit();
    if (onProgress) onProgress(Math.min(i + 450, total), total);
  }
  
  return count;
}

export async function actualizarTickets(tickets) {
  // 1. IndexedDB
  await actualizarTicketsDB(tickets);
  
  // 2. Firestore
  const base = getDb();
  for (let i = 0; i < tickets.length; i += 450) {
    const chunk = tickets.slice(i, i + 450);
    const batch = writeBatch(base);
    chunk.forEach(t => {
      batch.update(doc(base, TICKETS, ticketId(t)), {
        folio_fuera_de_linea: t.folio_fuera_de_linea,
        estado: 'facturado',
        fecha_asignacion_folio: t.fecha_asignacion_folio,
        fecha_modificacion: new Date().toISOString()
      });
    });
    await batch.commit();
  }
}

export async function reservarRangoFolios(serie, cantidad) {
  const base = getDb();
  const ref = doc(base, CONFIG, 'series');
  return await runTransaction(base, async (tx) => {
    const snap = await tx.get(ref);
    const actual = snap.exists() && snap.data()[serie] ? snap.data()[serie] : 1;
    tx.set(ref, { [serie]: actual + cantidad }, { merge: true });
    return actual;
  });
}

export async function setSerie(serie, numero) {
  await setSerieDB(serie, numero);
  const base = getDb();
  const ref = doc(base, CONFIG, 'series');
  await setDoc(ref, { [serie]: numero }, { merge: true });
}

export async function registrarAuditoria(lote) {
  await registrarAuditoriaDB(lote);
  const base = getDb();
  await setDoc(doc(collection(base, AUDITORIA)), lote);
}

export async function registrarImportacion(datos) {
  await registrarImportacionDB(datos);
  const base = getDb();
  await setDoc(doc(collection(base, IMPORTACIONES)), { ...datos, fecha: new Date().toISOString() });
}

// ============ BORRADOS ============

export async function borrarTickets(onProgress) {
  await borrarTicketsDB();
  const base = getDb();
  const snap = await getDocs(collection(base, TICKETS));
  const docs = snap.docs;
  const total = docs.length;
  let procesados = 0;
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(base);
    docs.slice(i, i + 450).forEach(d => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(450, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function borrarAuditoria(onProgress) {
  await borrarAuditoriaDB();
  const base = getDb();
  const snap = await getDocs(collection(base, AUDITORIA));
  const docs = snap.docs;
  const total = docs.length;
  let procesados = 0;
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(base);
    docs.slice(i, i + 450).forEach(d => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(450, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function resetearSeries() {
  await resetearSeriesDB();
  const base = getDb();
  await deleteDoc(doc(base, CONFIG, 'series'));
}

// ============ UTILIDADES ============

export function invalidarCache() {
  // Ya no aplica — IndexedDB reemplaza el caché
  console.log('Cache obsoleto: usando IndexedDB');
}

export function obtenerTimestampCache() {
  return null; // Ya no aplica
}
