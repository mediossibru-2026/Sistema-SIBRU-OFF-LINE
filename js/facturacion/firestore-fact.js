// js/facturacion/firestore-fact.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  increment,
  query,
  where,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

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

function ticketId(t) {
  return `${t.numero_factura}_${t.ticket_microsip}`;
}

const CACHE_KEY = 'facturacion_cache_tickets';
const CACHE_TS_KEY = 'facturacion_cache_ts';

export async function obtenerTickets(forzar = false) {
  const base = getDb();

  // Leer del caché si existe y no se fuerza refresh
  if (!forzar) {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          console.log(`Cache: ${parsed.length} tickets cargados desde localStorage`);
          return parsed;
        }
      } catch (e) {
        console.warn('Cache corrupto, refrescando de Firestore');
      }
    }
  }

  // Fetch real desde Firestore
  const snap = await getDocs(collection(base, TICKETS));
  const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  // Guardar en caché
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    localStorage.setItem(CACHE_TS_KEY, new Date().toISOString());
    console.log(`Cache: ${data.length} tickets guardados`);
  } catch (e) {
    console.warn('No se pudo guardar el cache (localStorage lleno)');
  }

  return data;
}

export function invalidarCache() {
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(CACHE_TS_KEY);
  console.log('Cache invalidado');
}

export function obtenerTimestampCache() {
  return localStorage.getItem(CACHE_TS_KEY) || null;
}

export async function guardarTicketsLote(tickets, onProgress) {
  const base = getDb();
  let escritos = 0;
  const total = tickets.length;
  for (let i = 0; i < tickets.length; i += 450) {
    const chunk = tickets.slice(i, i + 450);
    const batch = writeBatch(base);
    chunk.forEach((t) => {
      batch.set(doc(base, TICKETS, ticketId(t)), {
        numero_factura: t.numero_factura,
        ticket_microsip: t.ticket_microsip,
        cliente: t.cliente,
        fecha_factura: t.fecha_factura,
        cajero: t.cajero || "",
        caja: t.caja || "CAJA01",
        productos: t.productos,
        formas_pago: t.formas_pago,
        forma_pago: t.forma_pago,
        subtotal: t.subtotal,
        iva: t.iva,
        total: t.total,
        kilos_totales: t.kilos_totales,
        folio_fuera_de_linea: t.folio_fuera_de_linea || null,
        estado: t.estado || "pendiente_folio",
        fecha_importacion: t.fecha_importacion || new Date().toISOString(),
        fecha_asignacion_folio: t.fecha_asignacion_folio || null
      });
    });
    await batch.commit();
    escritos += chunk.length;
    if (onProgress) onProgress(escritos, total);
  }
  return escritos;
}

export async function actualizarTickets(tickets) {
  const base = getDb();
  for (let i = 0; i < tickets.length; i += 450) {
    const chunk = tickets.slice(i, i + 450);
    const batch = writeBatch(base);
    chunk.forEach((t) => {
      batch.update(doc(base, TICKETS, ticketId(t)), {
        folio_fuera_de_linea: t.folio_fuera_de_linea,
        estado: "facturado",
        fecha_asignacion_folio: t.fecha_asignacion_folio
      });
    });
    await batch.commit();
  }
}

export async function reservarRangoFolios(serie, cantidad) {
  const base = getDb();
  const ref = doc(base, CONFIG, "series");
  return await runTransaction(base, async (tx) => {
    const snap = await tx.get(ref);
    const actual = snap.exists() && snap.data()[serie] ? snap.data()[serie] : 1;
    tx.set(ref, { [serie]: actual + cantidad }, { merge: true });
    return actual;
  });
}

export async function obtenerSeries() {
  const snap = await getDoc(doc(getDb(), CONFIG, "series"));
  if (!snap.exists()) return {};
  return snap.data();
}

export async function setSerie(serie, numero) {
  const base = getDb();
  const ref = doc(base, CONFIG, "series");
  const data = {};
  data[serie] = numero;
  await setDoc(ref, data, { merge: true });
}

export async function registrarAuditoria(lote) {
  await setDoc(doc(collection(getDb(), AUDITORIA)), lote);
}

export async function obtenerAuditoria() {
  const snap = await getDocs(collection(getDb(), AUDITORIA));
  return snap.docs.map((d) => d.data());
}

export async function borrarTickets(onProgress) {
  const base = getDb();
  const snap = await getDocs(collection(base, TICKETS));
  const docs = snap.docs;
  const total = docs.length;
  let procesados = 0;
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(base);
    docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(450, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function borrarAuditoria(onProgress) {
  const base = getDb();
  const snap = await getDocs(collection(base, AUDITORIA));
  const docs = snap.docs;
  const total = docs.length;
  let procesados = 0;
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(base);
    docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
    await batch.commit();
    procesados += Math.min(450, total - procesados);
    if (onProgress) onProgress(procesados, total);
  }
}

export async function resetearSeries() {
  const base = getDb();
  await deleteDoc(doc(base, CONFIG, "series"));
}
const IMPORTACIONES = 'facturacion_importaciones';

export async function registrarImportacion(datos) {
  await setDoc(doc(collection(getDb(), IMPORTACIONES)), {
    ...datos,
    fecha: new Date().toISOString()
  });
}

export async function obtenerImportaciones() {
  const snap = await getDocs(collection(getDb(), IMPORTACIONES));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
