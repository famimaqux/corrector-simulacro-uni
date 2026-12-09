/* Lectora óptica (OMR) para la Hoja de Respuestas del Simulacro IEN UNI.
 * Funciona sobre una imagen en escala de grises (Uint8Array, w x h).
 * Pasos: umbral de Otsu -> 4 marcas de alineación -> homografía -> lectura de óvalos. */
(function (root) {
  'use strict';

  function toGray(rgba, w, h) {
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return g;
  }

  function otsu(g) {
    const hist = new Float64Array(256);
    for (let i = 0; i < g.length; i++) hist[g[i]]++;
    const total = g.length; let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; thr = t; }
    }
    return thr;
  }

  // Imagen integral de píxeles oscuros (para sumar cajas en O(1)).
  function integral(g, w, h, thr) {
    const I = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x] < thr ? 1 : 0; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    return I;
  }
  function boxSum(I, w, h, x0, y0, x1, y1) {
    x0 = Math.max(0, Math.min(w, Math.round(x0))); x1 = Math.max(0, Math.min(w, Math.round(x1)));
    y0 = Math.max(0, Math.min(h, Math.round(y0))); y1 = Math.max(0, Math.min(h, Math.round(y1)));
    if (x1 <= x0 || y1 <= y0) return [0, 0];
    const W = w + 1;
    return [I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0], (x1 - x0) * (y1 - y0)];
  }
  // Puntaje de "cuadrado negro" centrado en (cx,cy) de lado sd: interior lleno y anillo exterior claro.
  function squareScore(I, w, h, cx, cy, sd) {
    const a = sd * 0.4, [din, nin] = boxSum(I, w, h, cx - a, cy - a, cx + a, cy + a);
    const b = sd * 0.62, c = sd * 0.95;
    const [dout, nout] = boxSum(I, w, h, cx - c, cy - c, cx + c, cy + c), [dmid, nmid] = boxSum(I, w, h, cx - b, cy - b, cx + b, cy + b);
    const ring = (dout - dmid) / Math.max(1, nout - nmid);
    return din / Math.max(1, nin) - 1.5 * ring;
  }

  function findMarks(g, w, h, thr, tpl, I) {
    I = I || integral(g, w, h, thr);
    const base = tpl.marca_lado / tpl.page.w * w;
    const rx = Math.round(w * 0.3), ry = Math.round(h * 0.22);
    const corners = [[0, 0, rx, ry, 0, 0], [w - rx, 0, w, ry, w, 0], [0, h - ry, rx, h, 0, h], [w - rx, h - ry, w, h, w, h]];
    const res = [];
    for (const [x0, y0, x1, y1, ccx, ccy] of corners) {
      let best = null;
      for (const f of [1.05, 0.9, 0.75, 0.62, 0.5, 0.4]) {
        const sd = base * f, st = Math.max(1, Math.floor(sd / 5));
        for (let y = y0 + sd; y < y1 - sd; y += st) for (let x = x0 + sd; x < x1 - sd; x += st) {
          const sc = squareScore(I, w, h, x, y, sd);
          if (sc < 0.8) continue;
          // preferencia leve por lo más cercano a la esquina de la imagen
          const val = sc - 0.15 * Math.hypot(x - ccx, y - ccy) / Math.hypot(rx, ry);
          if (!best || val > best.val) best = { x, y, sd, val };
        }
      }
      if (!best) return null;
      // refinamiento: centroide de píxeles oscuros dentro de la caja
      let sx = 0, sy = 0, n = 0; const r = best.sd * 0.6;
      for (let y = Math.floor(best.y - r); y <= best.y + r; y++) for (let x = Math.floor(best.x - r); x <= best.x + r; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || g[y * w + x] >= thr) continue; sx += x; sy += y; n++;
      }
      res.push(n ? { x: sx / n, y: sy / n, sd: best.sd } : best);
    }
    return res; // TL, TR, BL, BR
  }

  // Homografía que lleva src[i] -> dst[i] (4 puntos). Devuelve función (x,y)->[x',y'].
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    // Gauss con pivoteo
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c];
      }
    }
    const m = b.map((v, i) => v / A[i][i]);
    return (x, y) => { const d = m[6] * x + m[7] * y + 1; return [(m[0] * x + m[1] * y + m[2]) / d, (m[3] * x + m[4] * y + m[5]) / d]; };
  }

  // Oscuridad media (0 = papel, 1 = tinta) dentro de un círculo; continua, para detectar trazos débiles y borrones.
  // El nivel de papel se estima localmente (percentil 90 alrededor del óvalo) para tolerar sombras.
  function darkness(g, w, h, lv, cx, cy, rad, local) {
    let paper = lv.paper, ink = lv.ink;
    if (local) {
      const R = rad * 2.6, hist = new Uint32Array(256); let tot = 0;
      for (let y = Math.floor(cy - R); y <= cy + R; y += 2) for (let x = Math.floor(cx - R); x <= cx + R; x += 2) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue; hist[g[y * w + x]]++; tot++;
      }
      let acc = 0; for (let t = 255; t >= 0; t--) { acc += hist[t]; if (acc >= tot * 0.12) { paper = t; break; } }
      ink = lv.ink * paper / lv.paper;
    }
    let n = 0, d = 0; const r2 = rad * rad, span = Math.max(25, paper - ink);
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy > r2) continue;
      n++; d += Math.min(1, Math.max(0, (paper - g[y * w + x]) / span));
    }
    return n ? d / n : 0;
  }
  function levels(g, w, h, marks) {
    // tinta: nivel dentro de las marcas negras; papel: percentil 90 de la imagen
    const hist = new Uint32Array(256); for (let i = 0; i < g.length; i += 7) hist[g[i]]++;
    let tot = 0; for (const v of hist) tot += v;
    let acc = 0, paper = 255; for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= tot * 0.9) { paper = t; break; } }
    let ink = 0, n = 0;
    for (const m of marks) { const r = (m.sd || 10) * 0.25; for (let y = Math.round(m.y - r); y <= m.y + r; y++) for (let x = Math.round(m.x - r); x <= m.x + r; x++) { ink += g[y * w + x]; n++; } }
    return { paper, ink: n ? ink / n : 40 };
  }

  const MARCA = 0.45, DUDA = 0.10;
  // Umbrales adaptativos: con lápiz gris las marcas quedan en 0,2–0,5 (no en 0,8 como con relleno negro).
  // Se toma el nivel típico de las marcas de la propia hoja y el umbral se fija en una fracción de él.
  function umbrales(maxPorFila) {
    const m = maxPorFila.filter(v => v >= 0.12).sort((a, b) => a - b);
    const nivel = m.length >= 5 ? m[Math.floor(m.length / 2)] : 1;
    const marca = Math.min(MARCA, Math.max(0.13, nivel * 0.4));
    const duda = Math.min(DUDA, Math.max(0.08, marca * 0.5));
    return { marca, duda, nivel };
  }
  function decide(vals, base, U) {
    U = U || { marca: MARCA, duda: DUDA };
    const norm = vals.map(v => Math.max(0, (v - base) / Math.max(0.05, 1 - base)));
    const idx = norm.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const marked = idx.filter(([v]) => v >= U.marca).map(([, i]) => i);
    if (marked.length > 1) return { marca: marked.map(i => 'ABCDE'[i]).sort().join(''), estado: 'multiple', norm };
    if (marked.length === 1) {
      // segunda marca "media": posible borrón o marca doble mal borrada
      const second = idx[1][0];
      return { marca: 'ABCDE'[marked[0]], estado: second >= U.duda ? 'borron' : 'ok', norm };
    }
    if (idx[0][0] >= U.duda) return { marca: 'ABCDE'[idx[0][1]], estado: 'debil', norm };
    return { marca: '', estado: 'blanco', norm };
  }

  /** Lee una hoja. g: gris, w,h; tpl: plantilla.json. */
  function readSheet(g, w, h, tpl) {
    const thr = Math.min(otsu(g), 170);
    const marks = findMarks(g, w, h, thr, tpl);
    if (!marks) return { ok: false, error: 'No se encontraron las 4 marcas negras de las esquinas. Escanee la hoja completa, derecha y sin recortar los bordes.' };
    const T = homography(tpl.marcas, marks.map(m => [m.x, m.y]));
    // escala (px por pt) para radios
    const [ax, ay] = T(0, 0), [bx, by] = T(100, 0);
    const s = Math.hypot(bx - ax, by - ay) / 100;
    // verificación de orientación/escala: las marcas deben formar un rectángulo coherente
    const dTop = Math.hypot(marks[1].x - marks[0].x, marks[1].y - marks[0].y), dLeft = Math.hypot(marks[2].x - marks[0].x, marks[2].y - marks[0].y);
    const ratio = dLeft / dTop, expRatio = (tpl.marcas[2][1] - tpl.marcas[0][1]) / (tpl.marcas[1][0] - tpl.marcas[0][0]);
    if (Math.abs(ratio - expRatio) / expRatio > 0.12) return { ok: false, error: 'Las marcas detectadas no forman el rectángulo esperado (¿hoja girada, doblada o recortada?).' };
    const rq = tpl.r_preg * s * 0.62, rc = tpl.r_codigo * s * 0.62;
    const lv = levels(g, w, h, marks);
    const raw = tpl.preguntas.map(row => row.map(([x, y]) => { const [u, v] = T(x, y); return darkness(g, w, h, lv, u, v, rq, true); }));
    const flat = raw.flat().slice().sort((a, b) => a - b);
    const base = flat[Math.floor(flat.length * 0.5)]; // la mayoría de óvalos están vacíos
    const nrm = v => Math.max(0, (v - base) / Math.max(0.05, 1 - base));
    const U = umbrales(raw.map(vals => Math.max(...vals.map(nrm))));
    const answers = raw.map(vals => Object.assign({ raw: vals }, decide(vals, base, U)));
    // código
    const craw = tpl.codigo.map(col => col.map(([x, y]) => { const [u, v] = T(x, y); return darkness(g, w, h, lv, u, v, rc, true); }));
    const cflat = craw.flat().slice().sort((a, b) => a - b), cbase = cflat[Math.floor(cflat.length * 0.5)];
    const cnorm = craw.map(col => col.map(v => Math.max(0, (v - cbase) / Math.max(0.05, 1 - cbase))));
    const UC = umbrales(cnorm.map(col => Math.max(...col)));
    const codigoCols = cnorm.map(norm => {
      const ord = norm.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
      const cnt = norm.filter(v => v >= UC.marca).length;
      if (cnt === 1) return { d: String(ord[0][1]), estado: 'ok' };
      if (cnt > 1) return { d: '?', estado: 'multiple' };
      // marca tenue pero claramente dominante en la columna
      if (ord[0][0] >= UC.duda && ord[0][0] >= 3 * ord[1][0]) return { d: String(ord[0][1]), estado: 'debil' };
      return { d: '_', estado: 'blanco' };
    });
    const code = codigoCols.map(c => c.d).join('').replace(/_+$/, '');
    // orientación: zona casi vacía (derecha del código, bajo las instrucciones) vs. su simétrica (filas de respuestas)
    const dens = (x0, y0, x1, y1) => { let t = 0, n = 0;
      for (let y = y0; y <= y1; y += 4) for (let x = x0; x <= x1; x += 4) { const [u, v] = T(x, y); t += darkness(g, w, h, lv, u, v, 1.2); n++; }
      return t / n; };
    const PW = tpl.page.w, PH = tpl.page.h;
    const dA = dens(300, 252, 545, 300), dB = dens(PW - 545, PH - 300, PW - 300, PH - 252);
    const invertida = dA > dB * 1.5 + 0.01;
    return { ok: true, thr, lv, marks, T, s, answers, code, codigoCols, umbral: U, base, invertida, dA, dB };
  }

  const api = { toGray, otsu, integral, findMarks, homography, readSheet, darkness, decide, umbrales, MARCA, DUDA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OMR = api;
})(this);
