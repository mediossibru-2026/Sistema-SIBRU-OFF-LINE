// js/facturacion/validador.js

export function validarDuplicados(nuevasFacturas, facturasExistentes) {
  const duplicados = [];

  nuevasFacturas.forEach(nueva => {
    const existe = facturasExistentes.find(
      f => f.numero_factura === nueva.numero_factura &&
           f.ticket_microsip === nueva.ticket_microsip
    );

    if (existe) {
      duplicados.push(nueva);
    }
  });

  return duplicados;
}

export function validarMontos(factura) {
  const errores = [];

  const sumaSubtotales = factura.productos.reduce((sum, p) => sum + p.subtotal, 0);
  const diferenciaSubtotal = Math.abs(sumaSubtotales - factura.subtotal);

  if (diferenciaSubtotal > 0.01) {
    errores.push({
      tipo: 'SUBTOTAL',
      mensaje: `La suma de subtotales ($${sumaSubtotales.toFixed(2)}) no coincide con el subtotal general ($${factura.subtotal.toFixed(2)})`,
      diferencia: diferenciaSubtotal
    });
  }

  return errores;
}

export function validarFormasPago(factura) {
  const errores = [];
  if (!factura.formas_pago || factura.formas_pago.length === 0) {
    errores.push({
      tipo: 'FORMA_PAGO',
      mensaje: 'La factura no tiene forma de pago asignada'
    });
  }
  return errores;
}

export function validarCliente(factura) {
  const errores = [];
  if (!factura.cliente || factura.cliente.trim() === '') {
    errores.push({
      tipo: 'CLIENTE',
      mensaje: 'La factura no tiene cliente asignado'
    });
  }
  return errores;
}

export function validarFacturaCompleta(factura) {
  return [
    ...validarMontos(factura),
    ...validarFormasPago(factura),
    ...validarCliente(factura)
  ];
}
