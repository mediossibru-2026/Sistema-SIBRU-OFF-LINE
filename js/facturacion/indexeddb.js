// js/facturacion/indexeddb.js
// Capa de IndexedDB con Dexie.js — fuente principal de datos

const db = new Dexie('sibru_facturacion');

db.version(1).stores({
  tickets: 'id, numero_factura, ticket_microsip, cliente, fecha_factura, folio_fuera_de_linea, estado, fecha_modificacion',
  series: 'clave',
  auditoria: '++id, fecha, serie',
  importaciones: '++id, fecha, archivo',
  sync: 'key'
});

// ============ TICKETS ============

export async function obtenerTicketsDB() {
  return await db.tickets.toArray();
}

export async function guardarTicketsDB(tickets) {
  const ahora = new Date().toISOString();
  const docs = tickets.map(t => ({
    ...t,
    id: `${t.numero_factura}_${t.ticket_microsip}`,
    fecha_modificacion: t.fecha_modificacion || ahora
  }));
  await db.tickets.bulkPut(docs);
  return docs.length;
}

export async function actualizarTicketsDB(tickets) {
  const ahora = new Date().toISOString();
  const updates = tickets.map(t => ({
    ...t,
    id: `${t.numero_factura}_${t.ticket_microsip}`,
    fecha_modificacion: ahora
  }));
  await db.tickets.bulkPut(updates);
}

export async function obtenerTicketDB(id) {
  return await db.tickets.get(id);
}

export async function borrarTicketsDB() {
  await db.tickets.clear();
}

// ============ SERIES ============

export async function obtenerSeriesDB() {
  const todas = await db.series.toArray();
  const obj = {};
  todas.forEach(s => { obj[s.clave] = s.valor; });
  return obj;
}

export async function setSerieDB(clave, valor) {
  await db.series.put({ clave, valor });
}

export async function resetearSeriesDB() {
  await db.series.clear();
}

// ============ AUDITORÍA ============

export async function registrarAuditoriaDB(lote) {
  await db.auditoria.add({ ...lote, fecha_registro: new Date().toISOString() });
}

export async function obtenerAuditoriaDB() {
  return await db.auditoria.toArray();
}

export async function borrarAuditoriaDB() {
  await db.auditoria.clear();
}

// ============ IMPORTACIONES ============

export async function registrarImportacionDB(datos) {
  await db.importaciones.add({ ...datos, fecha_registro: new Date().toISOString() });
}

export async function obtenerImportacionesDB() {
  return await db.importaciones.toArray();
}

// ============ SYNC ============

export async function obtenerLastSync() {
  const row = await db.sync.get('last');
  return row ? row.valor : null;
}

export async function setLastSync(timestamp) {
  await db.sync.put({ key: 'last', valor: timestamp });
}

export async function obtenerTicketsModificadosDesde(timestamp) {
  return await db.tickets
    .where('fecha_modificacion')
    .above(timestamp)
    .toArray();
}

// ============ UTILIDADES ============

export async function contarTicketsDB() {
  return await db.tickets.count();
}

export async function limpiarTodoDB() {
  await db.tickets.clear();
  await db.series.clear();
  await db.auditoria.clear();
  await db.importaciones.clear();
  await db.sync.clear();
}
