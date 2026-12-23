// js/facturacion/firestore-fact.js
// Capa de sincronización: IndexedDB (principal) + Firebase (respaldo con diff)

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
  obtenerLastSync, setLastSync, borrarTicketsDB, limpiarTodoDB, contarTicketsDB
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

// Límite duro de Firestore: 500 operaciones por batch
const LOTE = 500;

function normalizarTicket(t) {
  return {
    numero_factura: t.numero_factura || '',
    ticket_microsip: t.ticket_microsip || '',
    cliente: t.cliente || '',
    fecha_factura: t.fecha_factura || '',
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
  };
}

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

// ============ SINCRONIZACIÓN FIREBASE → INDEXEDDB ============

export async function sincronizarDesdeFirebase(onProgress) {
  const base = getDb();

  const snap = await getDocs(collection(base, TICKETS));
  const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  if (onProgress) onProgress(0, docs.length, 'Descargando tickets...');

  for (let i = 0; i < docs.length; i += 5000) {
    const lote = docs.slice(i, i + 5000);
    await guardarTicketsDB(lote);
    if (onProgress) onProgress(Math.min(i + 5000, docs.length), docs.length, 'Guardando en IndexedDB...');
  }

  const seriesSnap = await getDoc(doc(base, CONFIG, 'series'));
  if (seriesSnap.exists()) {
    for (const [clave, valor] of Object.entries(seriesSnap.data())) {
      await setSerieDB(clave, valor);
    }
  }

  const audSnap = await getDocs(collection(base, AUDITORIA));
  for (const d of audSnap.docs) {
    await registrarAuditoriaDB(d.data());
  }

  const impSnap = await getDocs(collection(base, IMPORTACIONES));
  for (const d of impSnap.docs) {
    await registrarImportacionDB(d.data());
  }

  await setLastSync(new Date().toISOString());

  return {
    tickets: docs.length,
    series: seriesSnap.exists() ? Object.keys(seriesSnap.data()).length : 0,
    auditoria: audSnap.size,
    importaciones: impSnap.size
  };
}

// ============ SINCRONIZACIÓN INDEXEDDB → FIREBASE (completa) ============

export async function sincronizarHaciaFirebase(onProgress) {
  const base = getDb();
  const tickets = await obtenerTicketsDB();
  const total = tickets.length;

  if (onProgress) onProgress(0, total, 'Subiendo tickets...');

  for (let i = 0; i < total; i += LOTE) {
    const lote = tickets.slice(i, i + LOTE);
    const batch = writeBatch(base);
    lote.forEach(t => {
      batch.set(doc(base, TICKETS, t.id), normalizarTicket(t));
    });
    await batch.commit();
    if (onProgress) onProgress(Math.min(i + LOTE, total), total, 'Subiendo tickets...');
  }

  const series = await obtenerSeriesDB();
  if (Object.keys(series).length > 0) {
    await setDoc(doc(base, CONFIG, 'series'), series, { merge: true });
  }

  await setLastSync(new Date().toISOString());

  return total;
}

// ============ ESCRITURAS CON DIFF (IndexedDB + Firebase inteligente) ============

export async function guardarTicketsLote(tickets, onProgress) {
  // 1. IndexedDB (siempre)
  const count = await guardarTicketsDB(tickets);

  // 2. Firestore con diff + preservación de folios
  const base = getDb();
  const total = tickets.length;
  let escritos = 0;
  let leidos = 0;

  if (onProgress) onProgress(0, total, 'Comparando con Firestore...');

  for (let i = 0; i < total; i += LOTE) {
    const lote = tickets.slice(i, i + LOTE);
    
    const refs = lote.map(t => doc(base, TICKETS, ticketId(t)));
    const snaps = await Promise.all(refs.map(ref => getDoc(ref)));
    leidos += snaps.length;
    
    const batch = writeBatch(base);
    let batchEscritos = 0;
    
    lote.forEach((t, idx) => {
      const snap = snaps[idx];
      const existe = snap.exists();
      const prev = existe ? snap.data() : {};
      const nuevo = normalizarTicket(t);

      // PRESERVAR folio/estado/fecha si el Excel no los trae
      const folioFinal = nuevo.folio_fuera_de_linea || prev.folio_fuera_de_linea || null;
      const estadoFinal = nuevo.folio_fuera_de_linea ? 'facturado' : (prev.estado || nuevo.estado);
      const fechaFinal = nuevo.fecha_asignacion_folio || prev.fecha_asignacion_folio || null;

      const combinado = { ...nuevo,
        folio_fuera_de_linea: folioFinal,
        estado: estadoFinal,
        fecha_asignacion_folio: fechaFinal
      };

      const cambio = !existe ||
        prev.folio_fuera_de_linea !== folioFinal ||
        prev.total !== nuevo.total ||
        prev.cliente !== nuevo.cliente;

      if (cambio) {
        batch.set(refs[idx], combinado);
        batchEscritos++;
        escritos++;
      }
    });
    
    if (batchEscritos > 0) {
      await batch.commit();
    }
    
    if (onProgress) onProgress(Math.min(i + LOTE, total), total, `Comparados: ${leidos}, Escritos: ${escritos}`);
  }

  console.log(`✅ Firestore diff: ${leidos} leídos, ${escritos} escritos (ahorro: ${total - escritos} escrituras)`);
  return count;
}

// ============ FUNCIONES SOLO LOCAL (para primera configuración sin tocar Firestore) ============

export async function guardarTicketsSoloLocal(tickets, onProgress) {
  const count = await guardarTicketsDB(tickets);
  if (onProgress) onProgress(count, tickets.length);
  return count;
}

export async function setSerieSoloLocal(serie, numero) {
  await setSerieDB(serie, numero);
}

// ============ ACTUALIZACIÓN DE TICKETS (folios asignados) ============

export async function actualizarTickets(tickets) {
  // 1. IndexedDB
  await actualizarTicketsDB(tickets);

  // 2. Firebase en batches de 500
  const base = getDb();
  for (let i = 0; i < tickets.length; i += LOTE) {
    const lote = tickets.slice(i, i + LOTE);
    const batch = writeBatch(base);
    lote.forEach(t => {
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
  const inicio = await runTransaction(base, async (tx) => {
    const snap = await tx.get(ref);
    const actual = snap.exists() && snap.data()[serie] ? snap.data()[serie] : 1;
    tx.set(ref, { [serie]: actual + cantidad }, { merge: true });
    return actual;
  });
  
  // Sincronizar el contador en IndexedDB para que el panel lo refleje
  await setSerieDB(serie, inicio + cantidad);
  
  return inicio;
}

export async function setSerie(serie, numero) {
  await setSerieDB(serie, numero);
  const base = getDb();
  const ref = doc(base, CONFIG, 'series');
  await setDoc(ref, { [serie]: numero }, { merge: true });
}

// ============ AUDITORÍA CON DEDUPE ============

export async function registrarAuditoria(lote) {
  // Dedupe en IndexedDB: si ya existe el mismo rango, no duplicar
  const existentes = await obtenerAuditoriaDB();
  const dup = existentes.find(a =>
    a.serie === lote.serie &&
    a.folioInicial === lote.folioInicial &&
    a.folioFinal === lote.folioFinal
  );
  if (dup) {
    console.warn('Auditoría ya registrada, omitiendo duplicado:', lote.folioInicial, '—', lote.folioFinal);
    return;
  }

  await registrarAuditoriaDB(lote);

  // docId determinístico en Firestore → setDoc es upsert, nunca duplica
  const base = getDb();
  const id = `${lote.serie}_${lote.folioInicial}_${lote.folioFinal}`;
  await setDoc(doc(base, AUDITORIA, id), lote);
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
  for (let i = 0; i < docs.length; i += LOTE) {
    const batch = writeBatch(base);
    docs.slice(i, i + LOTE).forEach(d => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(LOTE, total - procesados);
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
  for (let i = 0; i < docs.length; i += LOTE) {
    const batch = writeBatch(base);
    docs.slice(i, i + LOTE).forEach(d => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(LOTE, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function borrarImportaciones(onProgress) {
  const base = getDb();
  const snap = await getDocs(collection(base, IMPORTACIONES));
  const docs = snap.docs;
  const total = docs.length;
  let procesados = 0;
  for (let i = 0; i < docs.length; i += LOTE) {
    const batch = writeBatch(base);
    docs.slice(i, i + LOTE).forEach(d => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(LOTE, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function resetearSeries() {
  await resetearSeriesDB();
  const base = getDb();
  await deleteDoc(doc(base, CONFIG, 'series'));
}

// ============ UTILIDADES ============

export async function contarTickets() {
  return await contarTicketsDB();
}

export function invalidarCache() {
  console.log('Cache obsoleto: usando IndexedDB');
}

export function obtenerTimestampCache() {
  return null;
}
