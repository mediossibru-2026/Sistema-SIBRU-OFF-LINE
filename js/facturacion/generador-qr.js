// js/facturacion/generador-qr.js
// Genera un código QR como dataURL usando qrcodejs

export function generarQRDataURL(texto, size = 128) {
  return new Promise((resolve, reject) => {
    try {
      const div = document.createElement('div');
      div.style.position = 'absolute';
      div.style.left = '-9999px';
      document.body.appendChild(div);

      new QRCode(div, {
        text: texto,
        width: size,
        height: size,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });

      setTimeout(() => {
        const canvas = div.querySelector('canvas');
        const img = div.querySelector('img');
        let dataURL = '';

        if (canvas) {
          dataURL = canvas.toDataURL('image/png');
        } else if (img && img.src) {
          dataURL = img.src;
        }

        document.body.removeChild(div);
        resolve(dataURL);
      }, 150);
    } catch (error) {
      document.querySelectorAll('div[style*="left:-9999px"]').forEach(d => d.remove());
      reject(error);
    }
  });
}
