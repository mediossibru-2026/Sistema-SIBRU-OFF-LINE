// js/facturacion/importador.js

export async function procesarArchivoExcel(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

        console.log(`Leidas ${jsonData.length} filas del Excel`);

        if (jsonData.length === 0) {
          reject(new Error('El archivo esta vacio'));
          return;
        }

        // Validar columnas requeridas
        const columnasRequeridas = ['Fecha', 'Factura', 'Cliente', 'Producto', 'Cantidad', 'Precio', 'Subtotal', 'Total', 'Cajero', 'Forma de pago', 'Ticket Microsip'];
        const columnasExistentes = Object.keys(jsonData[0]);
        const faltantes = columnasRequeridas.filter(c => !columnasExistentes.includes(c));

        if (faltantes.length > 0) {
          reject(new Error(`Columnas faltantes: ${faltantes.join(', ')}`));
          return;
        }

        const agrupadas = agruparPorFactura(jsonData);
        console.log(`Agrupadas en ${agrupadas.length} tickets unicos`);

        resolve(agrupadas);
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = () => reject(new Error('Error al leer el archivo'));
    reader.readAsArrayBuffer(file);
  });
}

function agruparPorFactura(rows) {
  const grupos = {};

  rows.forEach(row => {
    const factura = String(row['Factura'] || '').trim();
    const ticket = String(row['Ticket Microsip'] || '').trim();
    const key = `${factura}_${ticket}`;

    if (!factura || !ticket) {
      console.warn('Fila sin Factura o Ticket Microsip:', row);
      return;
    }

    if (!grupos[key]) {
      grupos[key] = {
        numero_factura: factura,
        ticket_microsip: ticket,
        cliente: String(row['Cliente'] || 'Publico en general').trim(),
        fecha_factura: parsearFecha(row['Fecha']),
        cajero: String(row['Cajero'] || '').trim(),
        productos: [],
        formas_pago: new Set(),
        subtotal: 0,
        iva: 0,
        total: 0
      };
    }

    const cantidad = parseFloat(String(row['Cantidad'] || '0').replace(/,/g, '')) || 0;
    const precio = parseFloat(String(row['Precio'] || '0').replace(/,/g, '')) || 0;
    const subtotal = parseFloat(String(row['Subtotal'] || '0').replace(/,/g, '')) || 0;
    const iva = parseFloat(String(row['IVA'] || '0').replace(/,/g, '')) || 0;
    const total = parseFloat(String(row['Total'] || '0').replace(/,/g, '')) || 0;

    const producto = {
      nombre: String(row['Producto'] || '').trim(),
      cantidad: cantidad,
      precio: precio,
      subtotal: subtotal,
      iva: iva
    };

    grupos[key].productos.push(producto);

    const formaPago = String(row['Forma de pago'] || '').trim();
    if (formaPago) grupos[key].formas_pago.add(formaPago);

    grupos[key].subtotal += subtotal;
    grupos[key].iva += iva;
    grupos[key].total += total;
  });

  return Object.values(grupos).map(g => {
    const kilosTotales = g.productos
      .filter(p => esProductoEnKilos(p.nombre))
      .reduce((sum, p) => sum + p.cantidad, 0);

    return {
      numero_factura: g.numero_factura,
      ticket_microsip: g.ticket_microsip,
      cliente: g.cliente,
      fecha_factura: g.fecha_factura,
      cajero: g.cajero,
      productos: g.productos,
      formas_pago: Array.from(g.formas_pago),
      forma_pago: Array.from(g.formas_pago)[0] || 'Efectivo',
      subtotal: parseFloat(g.subtotal.toFixed(2)),
      iva: parseFloat(g.iva.toFixed(2)),
      total: parseFloat(g.total.toFixed(2)),
      kilos_totales: kilosTotales > 0 ? parseFloat(kilosTotales.toFixed(2)) : null,
      folio_fuera_de_linea: null,
      estado: 'pendiente_folio',
      fecha_importacion: new Date().toISOString()
    };
  });
}

function parsearFecha(fecha) {
  if (!fecha) return new Date().toISOString();

  if (fecha instanceof Date) {
    return fecha.toISOString();
  }

  if (typeof fecha === 'number') {
    const excelDate = new Date((fecha - 25569) * 86400 * 1000);
    return excelDate.toISOString();
  }

  if (typeof fecha === 'string') {
    const meses = {
      'Ene': 0, 'Feb': 1, 'Mar': 2, 'Abr': 3, 'May': 4, 'Jun': 5,
      'Jul': 6, 'Ago': 7, 'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dic': 11,
      'Jan': 0, 'Feb': 1, 'Mar': 2, 'Apr': 3, 'May': 4, 'Jun': 5,
      'Jul': 6, 'Aug': 7, 'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dec': 11
    };

    const parts = fecha.split('/');
    if (parts.length === 3) {
      const day = parseInt(parts[0]);
      const month = meses[parts[1]] !== undefined ? meses[parts[1]] : parseInt(parts[1]) - 1;
      const year = parseInt(parts[2]);
      return new Date(year, month, day).toISOString();
    }
  }

  return new Date().toISOString();
}

function esProductoEnKilos(nombre) {
  const nombreUpper = nombre.toUpperCase();
  const productosEnKilos = [
    'PECHUGA', 'MUSLO', 'PIERNA', 'ALA', 'POLLO', 'RTC',
    'BONELESS', 'PULPA', 'HIGADO', 'MOLLEJA', 'GALLINA',
    'PASTOR', 'LONGANIZA', 'SALMON', 'ATUN', 'CAMARON',
    'PAPA', 'HUEVO'
  ];
  return productosEnKilos.some(p => nombreUpper.includes(p));
}
