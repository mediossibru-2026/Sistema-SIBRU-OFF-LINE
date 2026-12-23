// js/db.js
import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@3.2.4/dist/dexie.mjs';
import { APP_CONFIG } from './config.js';

export const db = new Dexie('SibruTicketDB');

db.version(1).stores({
  products: 'clave, nombre, linea, activo',
  tickets: 'folio, fecha, cajeroId, synced',
  syncQueue: '++id, ticketFolio, timestamp, status',
  settings: 'key'
});

db.version(2).stores({
  products: 'clave, nombre, linea, activo',
  tickets: 'folio, fecha, cajeroId, synced',
  syncQueue: '++id, ticketFolio, timestamp, status',
  settings: 'key',
  cajeros: 'usuarioId, nombre, activo'
});

db.version(3).stores({
  products: 'clave, nombre, linea, activo',
  tickets: 'folio, fecha, cajeroId, synced',
  syncQueue: '++id, ticketFolio, timestamp, status',
  settings: 'key',
  cajeros: 'usuarioId, nombre, activo',
  sesiones: '++id, usuarioId, sesionId, loginAt, logoutAt, estado'
});

// Versión 30: abre la DB en la versión actual sin migraciones
// (los stores de facturación ya existen, solo necesitamos los de caja/admin)
db.version(30).stores({
  products: 'clave, nombre, linea, activo',
  tickets: 'folio, fecha, cajeroId, synced',
  syncQueue: '++id, ticketFolio, timestamp, status',
  settings: 'key',
  cajeros: 'usuarioId, nombre, activo',
  sesiones: '++id, usuarioId, sesionId, loginAt, logoutAt, estado'
});

export async function initDB() {
  const count = await db.settings.count();
  if (count === 0) {
    await db.settings.bulkPut([
      { key: 'folioActual', value: APP_CONFIG.folioInicial - 1 },
      { key: 'formasPago', value: APP_CONFIG.formasPagoDefault },
      { key: 'logoBase64', value: null }
    ]);
  }
}

export async function cargarSeedProductos(productsArray) {
  await db.products.clear();
  await db.products.bulkPut(productsArray);
  console.log(`✅ ${productsArray.length} productos cargados en IndexedDB`);
}
