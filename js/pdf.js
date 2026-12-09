/* Generador de PDF en el navegador: arma páginas A4 con bloques HTML (incluye fórmulas KaTeX e imágenes),
 * las rasteriza con html2canvas y las une con jsPDF. Nada se sube a ningún servidor. */
(function (root) {
  'use strict';
  const LIBS = [
    ['jspdf', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'],
    ['html2canvas', 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js']
  ];
  const loadScript = src => new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar ' + src)); document.head.appendChild(s);
  });
  async function libs() { for (const [g, src] of LIBS) if (!root[g]) await loadScript(src); }

  // A4 en mm: márgenes 12 mm a los lados, 16 arriba (encabezado) y 14 abajo (pie).
  const PW = 210, PH = 297, ML = 12, MT = 16, MB = 14, CW = PW - 2 * ML, CH = PH - MT - MB;
  const WPX = 720, HPX = Math.floor(WPX * CH / CW); // ancho de maquetación en px y alto útil equivalente

  function toast() {
    let t = document.getElementById('pdfToast');
    if (!t) { t = document.createElement('div'); t.id = 'pdfToast'; document.body.appendChild(t); }
    return t;
  }
  const waitImgs = el => Promise.all(Array.from(el.querySelectorAll('img')).map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));

  /** blocks: [{html, newPage?}] · opts: {title, filename} */
  async function build(blocks, opts) {
    const t = toast(); t.textContent = 'Preparando PDF…'; t.classList.add('on');
    try {
      await libs();
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const stage = document.createElement('div'); stage.id = 'pdfstage'; stage.style.width = WPX + 'px'; document.body.appendChild(stage);
      const pages = []; const newPage = () => { const p = document.createElement('div'); p.className = 'ppage'; stage.appendChild(p); pages.push(p); return p; };
      let page = newPage();
      for (const b of blocks) {
        if (b.newPage && page.childElementCount) page = newPage();
        const el = document.createElement('div'); el.className = 'pblock'; el.innerHTML = b.html; page.appendChild(el);
        await waitImgs(el);
        if (page.offsetHeight > HPX && page.childElementCount > 1) { page.removeChild(el); page = newPage(); page.appendChild(el); }
      }
      const { jsPDF } = root.jspdf, pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      let first = true;
      for (let i = 0; i < pages.length; i++) {
        t.textContent = `Generando PDF… página ${i + 1} de ${pages.length}`;
        const pg = pages[i];
        const cv = await root.html2canvas(pg, {
          scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
          ignoreElements: el => document.body.contains(el) && el !== document.body && !el.contains(pg) && !pg.contains(el)
        });
        const pxPerMm = cv.width / CW, sliceH = Math.floor(CH * pxPerMm);
        for (let y = 0; y < cv.height; y += sliceH) {
          const h = Math.min(sliceH, cv.height - y);
          const part = document.createElement('canvas'); part.width = cv.width; part.height = h;
          part.getContext('2d').drawImage(cv, 0, y, cv.width, h, 0, 0, cv.width, h);
          if (!first) pdf.addPage(); first = false;
          pdf.addImage(part.toDataURL('image/jpeg', 0.9), 'JPEG', ML, MT, CW, h / pxPerMm);
        }
      }
      const n = pdf.getNumberOfPages();
      for (let i = 1; i <= n; i++) {
        pdf.setPage(i); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(90);
        pdf.text(opts.title || '', ML, 10); pdf.text('Simulacro IEN UNI 2027-1 · material de práctica', PW - ML, 10, { align: 'right' });
        pdf.setDrawColor(180); pdf.line(ML, 11.5, PW - ML, 11.5);
        pdf.text(`Página ${i} de ${n}`, PW / 2, PH - 7, { align: 'center' });
      }
      pdf.save(opts.filename || 'documento.pdf');
      stage.remove();
      t.textContent = '✅ PDF descargado'; setTimeout(() => t.classList.remove('on'), 2500);
    } catch (e) {
      console.error(e); t.textContent = '❌ No se pudo generar el PDF: ' + e.message; setTimeout(() => t.classList.remove('on'), 6000);
      const st = document.getElementById('pdfstage'); if (st) st.remove();
    }
  }
  root.PDFX = { build };
})(window);
