// js/facturacion/importador.js

// Mapeo flexible de columnas: acepta variaciones con espacios, mayúsculas, etc.
const COLUMN_ALIASES = {
  fecha: ['fecha', 'fecha factura', 'fechafactura', 'date'],
  factura: ['factura', 'folio', 'numero factura', 'factura sat', 'numero_de_factura'],
  cliente: ['cliente', 'nombre cliente', 'razon social', 'cliente nombre'],
  producto: ['producto', 'descripcion', 'nombre producto', 'articulo'],
  cantidad: ['cantidad', 'cant', 'qty'],
  precio: ['precio', 'precio unitario', 'precio unit', 'unit price'],
  subtotal: ['subtotal', 'importe sin iva'],
  iva: ['iva', 'impuesto'],
  total: ['total', 'importe total', 'total factura'],
  cajero: ['cajero', 'vendedor', 'atencion'],
  forma_pago: ['forma de pago', 'forma de pago', 'formadepago', 'forma pago', 'metodo de pago', 'pago'],
  ticket_microsip: ['ticket microsip', 'ticket', 'folio microsip', 'ticket micro sip', 'ticketmicrosip']
};

// Normaliza un string para comparacion: sin espacios extra, minusculas, sin acentos
function normalize(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')  // quitar acentos
    .replace(/\s+/g, ' ')              // colapsar espacios multiples
    .trim();
}

// Busca el indice de columna que coincida con alguna variante
function findColumnIndex(headers, targetKey) {
  const aliases = COLUMN_ALIASES[targetKey];
  if (!aliases) return -1;

  for (let i = 0; i < headers.length; i++) {
    const normalizedHeader = normalize(headers[i]);
    if (aliases.some(alias => normalizedHeader === normalize(alias))) {
      return i;
    }
  }

  // Segundo intento: busqueda parcial (el header contiene el alias)
  for (let i = 0; i < headers.length; i++) {
    const normalizedHeader = normalize(headers[i]);
    if (normalizedHeader && aliases.some(alias => normalizedHeader.includes(normalize(alias)))) {
      return i;
    }
  }

  return -1;
}

export async function procesarArchivoExcel(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });

        console.log(`Hojas encontradas: ${workbook.SheetNames.join(', ')}`);

        // Buscar la hoja correcta: la que tenga columna "Cliente" y "Factura"
        let bestSheet = null;
        let bestScore = 0;

        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

          if (rows.length === 0) continue;

          // Buscar fila de encabezados en las primeras 5 filas
          let headerRow = null;
          let headerRowIndex = -1;

          for (let i = 0; i < Math.min(5, rows.length); i++) {
            const normalizedRow = rows[i].map(c => normalize(c));
            const hasFactura = normalizedRow.some(c => c.includes('factura'));
            const hasCliente = normalizedRow.some(c => c.includes('cliente'));
            const hasFecha = normalizedRow.some(c => c === 'fecha');

            if (hasFactura && hasFecha) {
              headerRow = rows[i];
              headerRowIndex = i;
              break;
            }
          }

          if (!headerRow) continue;

          // Contar cuantas columnas requeridas encuentra
          let score = 0;
          Object.keys(COLUMN_ALIASES).forEach(key => {
            if (findColumnIndex(headerRow, key) !== -1) score++;
          });

          // Bonus si tiene columna Cliente (estructura nueva)
          if (findColumnIndex(headerRow, 'cliente') !== -1) score += 10;

          console.log(`Hoja "${sheetName}": score ${score}, encabezados en fila ${headerRowIndex + 1}`);

          if (score > bestScore) {
            bestScore = score;
            bestSheet = { rows, headerRow, headerRowIndex, name: sheetName };
          }
        }

        if (!bestSheet) {
          reject(new Error('No se encontro una hoja con encabezados validos. Verifica que el archivo tenga columnas: Fecha, Factura, Cliente, Producto, Cantidad, Precio, Subtotal, Total, Cajero, Forma de pago, Ticket Microsip'));
          return;
        }

        console.log(`Usando hoja: "${bestSheet.name}" (score: ${bestScore})`);

        // Mapear indices de columnas requeridas
        const columnMap = {};
        const missingColumns = [];
        const requiredColumns = ['fecha', 'factura', 'cliente', 'producto', 'cantidad', 'precio', 'subtotal', 'total', 'cajero', 'forma_pago', 'ticket_microsip'];

        requiredColumns.forEach(key => {
          const idx = findColumnIndex(bestSheet.headerRow, key);
          if (idx === -1) {
            missingColumns.push(key);
          } else {
            columnMap[key] = idx;
          }
        });

        // IVA es opcional
        const ivaIdx = findColumnIndex(bestSheet.headerRow, 'iva');
        if (ivaIdx !== -1) columnMap.iva = ivaIdx;

        if (missingColumns.length > 0) {
          reject(new Error(`Columnas faltantes: ${missingColumns.join(', ')}`));
          return;
        }

        console.log('Mapeo de columnas:', columnMap);

        // Procesar filas de datos (despues de la fila de encabezados)
        const dataRows = [];
        for (let i = bestSheet.headerRowIndex + 1; i < bestSheet.rows.length; i++) {
          const row = bestSheet.rows[i];

          // Saltar filas vacias
          if (!row || row.every(c => String(c).trim() === '')) continue;

          // Saltar filas que sean sub-encabezados (ej: "Sergio" en primera columna)
          const firstCell = normalize(row[0]);
          if (firstCell && !firstCell.match(/^\d{2}\/\d{3}\/\d{4}$/) && !firstCell.match(/^\d{2}\/\d{2}\/\d{4}$/)) {
            // Verificar si es una fecha valida o un sub-encabezado
            const fechaCell = row[columnMap.fecha];
            if (!fechaCell || String(fechaCell).trim() === '') continue;
          }

          // Saltar filas donde la columna Fecha este vacia
          if (!row[columnMap.fecha] || String(row[columnMap.fecha]).trim() === '') continue;

          dataRows.push(row);
        }

        console.log(`Filas de datos validas: ${dataRows.length}`);

        if (dataRows.length === 0) {
          reject(new Error('No se encontraron filas de datos validas'));
          return;
        }

        // Convertir a objetos con claves normalizadas
        const jsonData = dataRows.map(row => {
          const obj = {};
          Object.keys(columnMap).forEach(key => {
            obj[key] = row[columnMap[key]];
          });
          return obj;
        });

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
    const factura = String(row.factura || '').trim();
    const ticket = String(row.ticket_microsip || '').trim();

    if (!factura || !ticket) {
      console.warn('Fila sin Factura o Ticket Microsip:', row);
      return;
    }

    const key = `${factura}_${ticket}`;

    if (!grupos[key]) {
      grupos[key] = {
        numero_factura: factura,
        ticket_microsip: ticket,
        cliente: String(row.cliente || 'Público en general').trim(),
        fecha_factura: parsearFecha(row.fecha),
        cajero: String(row.cajero || '').trim(),
        productos: [],
        formas_pago: new Set(),
        subtotal: 0,
        iva: 0,
        total: 0
      };
    }

    const cantidad = parsearNumero(row.cantidad);
    const precio = parsearNumero(row.precio);
    const subtotal = parsearNumero(row.subtotal);
    const iva = parsearNumero(row.iva);
    const total = parsearNumero(row.total);

    grupos[key].productos.push({
      nombre: String(row.producto || '').trim(),
      cantidad: cantidad,
      precio: precio,
      subtotal: subtotal,
      iva: iva
    });

    const formaPago = String(row.forma_pago || '').trim();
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

// Parsea numeros con formato mexicano: "1,320.00" o "1.320,00" o "1320.00"
function parsearNumero(valor) {
  if (valor === null || valor === undefined || valor === '') return 0;
  if (typeof valor === 'number') return valor;

  let str = String(valor).trim();
  if (!str) return 0;

  // Quitar simbolo de pesos
  str = str.replace(/\$/g, '');

  // Detectar formato: si tiene coma y punto, el ultimo es decimal
  if (str.includes(',') && str.includes('.')) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Formato europeo: 1.320,00
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato mexicano: 1,320.00
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    // Solo coma: podria ser decimal (39,07) o miles (1,320)
    // Si hay mas de un digito despues de la coma, es miles
    const parts = str.split(',');
    if (parts[1] && parts[1].length === 3 && parts.length === 2) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(',', '.');
    }
  }

  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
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
      'ene': 0, 'feb': 1, 'mar': 2, 'abr': 3, 'may': 4, 'jun': 5,
      'jul': 6, 'ago': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dic': 11,
      'jan': 0, 'february': 1, 'march': 2, 'april': 3, 'june': 5,
      'july': 6, 'august': 7, 'september': 8, 'october': 9, 'november': 10, 'december': 11
    };

    const parts = fecha.split('/');
    if (parts.length === 3) {
      const day = parseInt(parts[0]);
      const monthStr = parts[1].toLowerCase();
      const year = parseInt(parts[2]);
      const month = meses[monthStr] !== undefined ? meses[monthStr] : parseInt(monthStr) - 1;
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
    'PAPA', 'HUEVO', 'ADEREZO', 'QUESO', 'TILAPIA'
  ];
  return productosEnKilos.some(p => nombreUpper.includes(p));
}
