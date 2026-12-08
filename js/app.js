/* Corrector de simulacros IEN UNI – lógica de la página. */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const L = 'ABCDE';
  const CURSOS = ['Razonamiento Matemático', 'Razonamiento Verbal', 'Humanidades', 'Aritmética', 'Álgebra', 'Geometría', 'Trigonometría', 'Física', 'Química'];
  let DATA = null, TPL = null;
  const RES = []; // resultados por hoja
  let seq = 0;

  // ---------- utilidades
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function md(s) {
    return String(s).split(/(\$[^$]+\$)/g).map(part => {
      if (part.length > 2 && part[0] === '$' && part[part.length - 1] === '$') {
        try { return katex.renderToString(part.slice(1, -1), { throwOnError: false, strict: false }); } catch (e) { return esc(part); }
      }
      return esc(part).replace(/\n/g, '<br>');
    }).join('');
  }
  const fmt = v => (Math.round(v * 100) / 100).toString().replace('.', ',');
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  // ---------- 1. desbloqueo
  async function unlock(pwd) {
    const enc = await (await fetch('data/examenes.enc.json', { cache: 'no-store' })).json();
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function doUnlock(pwd, silent) {
    const msg = $('#accesoMsg'); msg.textContent = silent ? '' : 'Verificando…';
    try {
      DATA = await unlock(pwd);
      TPL = await (await fetch('plantilla.json')).json();
      sessionStorage.setItem('ienpwd', pwd);
      $('#acceso').classList.add('hidden'); $('#carga').classList.remove('hidden');
    } catch (e) { msg.textContent = silent ? '' : 'Clave incorrecta.'; sessionStorage.removeItem('ienpwd'); }
  }
  $('#fAcceso').addEventListener('submit', e => { e.preventDefault(); doUnlock($('#pwd').value); });
  if (sessionStorage.getItem('ienpwd')) doUnlock(sessionStorage.getItem('ienpwd'), true);

  // ---------- 2. carga y lectura
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handleFiles(Array.from(e.dataTransfer.files)));
  $('#files').addEventListener('change', e => { const fl = Array.from(e.target.files); e.target.value = ''; handleFiles(fl); });

  const MAXW = 1700;
  function canvasFrom(src, w, h) {
    const sc = Math.min(1, MAXW / w), cv = document.createElement('canvas');
    cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(src, 0, 0, cv.width, cv.height); return cv;
  }
  let pdfjs = null;
  async function pagesFromPdf(file) {
    if (!pdfjs) {
      pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    }
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise, out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p), vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: MAXW / vp0.width });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      out.push({ cv, name: `${file.name} (pág. ${p})` });
    }
    return out;
  }
  async function handleFiles(list) {
    const cola = $('#cola');
    for (const file of list) {
      const line = document.createElement('div'); line.textContent = `⏳ Leyendo ${file.name}…`; cola.prepend(line);
      try {
        let pages;
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) pages = await pagesFromPdf(file);
        else { const bmp = await createImageBitmap(file); pages = [{ cv: canvasFrom(bmp, bmp.width, bmp.height), name: file.name }]; }
        const msgs = [];
        for (const pg of pages) {
          await new Promise(r => setTimeout(r, 0));
          const r = processCanvas(pg.cv, pg.name);
          msgs.push(r.ok ? `✅ ${pg.name}: leída (código ${r.codigo || '—'})` : `❌ ${pg.name}: ${r.error}`);
        }
        line.innerHTML = msgs.map(esc).join('<br>');
      } catch (e) { console.error(e); line.textContent = `❌ ${file.name}: no se pudo abrir el archivo (${e.message}).`; }
    }
    renderResumen();
  }

  function processCanvas(cv, name) {
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const g = OMR.toGray(img.data, cv.width, cv.height);
    let r = OMR.readSheet(g, cv.width, cv.height, TPL);
    let rot = false;
    if (r.ok && looksUpsideDown(r)) {
      const g2 = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) g2[i] = g[g.length - 1 - i];
      const r2 = OMR.readSheet(g2, cv.width, cv.height, TPL);
      if (r2.ok && !looksUpsideDown(r2)) { r = r2; rot = true; }
    }
    if (!r.ok) return r;
    // miniatura para la vista de verificación
    const tw = 640, ts = tw / cv.width, th = Math.round(cv.height * ts), tc = document.createElement('canvas');
    tc.width = tw; tc.height = th; const tctx = tc.getContext('2d');
    if (rot) { tctx.translate(tw, th); tctx.rotate(Math.PI); }
    tctx.drawImage(cv, 0, 0, tw, th); if (rot) tctx.setTransform(1, 0, 0, 1, 0, 0);
    const res = {
      id: ++seq, archivo: name, nombre: '', codigo: r.code, examen: $('#examen').value,
      lectura: r.answers.map(a => ({ marca: a.marca, estado: a.estado, norm: a.norm })),
      manual: {}, thumb: tc.toDataURL('image/jpeg', 0.8), ts, T: r.T, s: r.s
    };
    RES.push(res); renderDetalle(res);
    return { ok: true, codigo: r.code };
  }
  // Hoja de cabeza: se detecta por la densidad de tinta en una zona que debería estar casi vacía.
  function looksUpsideDown(r) { return r.invertida; }

  // ---------- 3. calificación
  function reglas() {
    return { C: +$('#ptC').value, I: +$('#ptI').value, B: +$('#ptB').value, mult: $('#rMult').value, debil: $('#rDebil').value };
  }
  function evaluar(res) {
    const R = reglas(), ex = DATA[res.examen], out = [];
    let c = 0, i = 0, b = 0, an = 0, pts = 0;
    ex.preguntas.forEach((q, k) => {
      const lec = res.lectura[k], man = res.manual[k];
      const marca = man !== undefined ? man : lec.marca;
      const estadoLec = man !== undefined ? (man.length > 1 ? 'multiple' : man ? 'ok' : 'blanco') : lec.estado;
      let estado, p, motivo, aviso = '';
      if (estadoLec === 'multiple') {
        estado = 'anulada'; p = R.mult === 'inc' ? R.I : R.B; an++;
        motivo = `Marcaste más de una alternativa (${marca.split('').join(' y ')}). La lectora anula la pregunta` +
          (R.mult === 'inc' ? ` y se cuenta como incorrecta: ${fmt(R.I)} puntos.` : `; no suma ni descuenta.`) + ` La respuesta correcta era ${q.clave}.`;
      } else if (estadoLec === 'debil' && R.debil === 'blank') {
        estado = 'blanco'; p = R.B; b++;
        motivo = `Hay una marca muy tenue en ${marca}. Una lectora óptica no la detecta: se considera EN BLANCO.`;
        aviso = marca === q.clave ? `Tu marca tenue era la correcta: perdiste ${fmt(R.C - R.B)} puntos por no rellenar bien el óvalo.` : 'Rellena el óvalo completamente con lápiz 2B.';
      } else if (!marca) {
        estado = 'blanco'; p = R.B; b++;
        motivo = `Sin marca: no suma ni descuenta. La respuesta correcta era ${q.clave}.`;
      } else if (marca === q.clave) {
        estado = 'correcta'; p = R.C; c++;
        motivo = `Correcta: +${fmt(R.C)} puntos.`;
      } else {
        estado = 'incorrecta'; p = R.I; i++;
        motivo = `Marcaste ${marca}, pero la respuesta correcta es ${q.clave}. Descuento por respuesta incorrecta: ${fmt(R.I)} puntos.`;
      }
      if (estadoLec === 'borron') aviso = `Se detectó un rastro mal borrado en otra alternativa. Una lectora oficial podría leerlo como doble marca y anular la pregunta: borra por completo.`;
      if (estadoLec === 'debil' && R.debil !== 'blank') aviso = 'Marca tenue: se leyó, pero una lectora oficial podría no detectarla.';
      if (man !== undefined) aviso = (aviso ? aviso + ' ' : '') + '(Lectura corregida manualmente por el docente.)';
      pts += p; out.push({ q, k, marca, estadoLec, estado, p, motivo, aviso });
    });
    const max = ex.preguntas.length * R.C;
    return { items: out, c, i, b, an, pts, max, nota: Math.max(0, pts) / max * 20 };
  }

  // ---------- 4. vista de resultados
  function renderResumen() {
    $('#resumen').classList.toggle('hidden', !RES.length);
    const tb = $('#tResumen tbody'); tb.innerHTML = '';
    RES.forEach((res, idx) => {
      const e = evaluar(res), tr = document.createElement('tr');
      tr.innerHTML = `<td>${idx + 1}</td><td>${esc(res.nombre || res.archivo)}</td><td>${esc(res.codigo || '—')}</td><td>${res.examen}</td>
        <td class="num">${e.c}</td><td class="num">${e.i}</td><td class="num">${e.b}</td><td class="num">${e.an}</td>
        <td class="num"><b>${fmt(e.pts)}</b></td><td class="num">${fmt(e.nota)}</td><td><a href="#det${res.id}">ver</a></td>`;
      tb.appendChild(tr);
    });
  }

  function dibujarHoja(cv, res, ev) {
    const img = new Image();
    img.onload = () => {
      cv.width = img.width; cv.height = img.height; const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
      const col = { correcta: '#1e7b3c', incorrecta: '#b3261e', anulada: '#b3261e', blanco: '#8a5a00' };
      const r = TPL.r_preg * res.s * res.ts * 1.15;
      ev.items.forEach(it => {
        const row = TPL.preguntas[it.k];
        // clave: anillo verde
        const [kx, ky] = res.T(...row[L.indexOf(it.q.clave)]);
        ctx.lineWidth = 2; ctx.strokeStyle = '#1e7b3c'; ctx.beginPath(); ctx.arc(kx * res.ts, ky * res.ts, r, 0, 7); ctx.stroke();
        // marcas leídas
        for (const m of (it.marca || '')) {
          const [x, y] = res.T(...row[L.indexOf(m)]);
          ctx.strokeStyle = col[it.estado]; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x * res.ts, y * res.ts, r * 1.35, 0, 7); ctx.stroke();
        }
        if (!it.marca && it.estado === 'blanco') {
          const [x, y] = res.T(...row[0]); ctx.fillStyle = '#8a5a00'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('·', x * res.ts - r * 3, y * res.ts + 3);
        }
      });
    };
    img.src = res.thumb;
  }

  function renderDetalle(res) {
    let card = $(`#det${res.id}`);
    if (!card) { card = document.createElement('section'); card.className = 'card det'; card.id = `det${res.id}`; $('#detalle').appendChild(card); }
    const ev = evaluar(res), ex = DATA[res.examen];
    const porCurso = CURSOS.map(cu => {
      const its = ev.items.filter(it => it.q.curso === cu);
      const s = k => its.filter(it => it.estado === k).length;
      return { cu, n: its.length, c: s('correcta'), i: s('incorrecta'), b: s('blanco'), a: s('anulada'), p: its.reduce((t, it) => t + it.p, 0) };
    }).filter(x => x.n);
    const R = reglas();
    card.innerHTML = `
      <div class="res-head">
        <div>
          <h2>${esc(ex.titulo)}</h2>
          <div class="row alumno noprint"><label>Alumno: <input type="text" class="nom" value="${esc(res.nombre)}" placeholder="Nombre y apellidos"></label>
            <label>Código: <input type="text" class="cod" value="${esc(res.codigo)}" style="width:120px"></label>
            <label>Examen: <select class="exs"><option value="1" ${res.examen === '1' ? 'selected' : ''}>1</option><option value="2" ${res.examen === '2' ? 'selected' : ''}>2</option></select></label></div>
          <p class="meta">Alumno: <b>${esc(res.nombre || '—')}</b> · Código: <b>${esc(res.codigo || '—')}</b> · Archivo: ${esc(res.archivo)}</p>
          <div class="big">
            <div class="tile puntaje"><div class="v">${fmt(ev.pts)}</div><div class="l">puntaje / ${ev.max}</div></div>
            <div class="tile"><div class="v">${fmt(ev.nota)}</div><div class="l">nota vigesimal</div></div>
            <div class="tile"><div class="v" style="color:var(--ok)">${ev.c}</div><div class="l">correctas</div></div>
            <div class="tile"><div class="v" style="color:var(--bad)">${ev.i}</div><div class="l">incorrectas</div></div>
            <div class="tile"><div class="v">${ev.b}</div><div class="l">en blanco</div></div>
            <div class="tile"><div class="v" style="color:var(--bad)">${ev.an}</div><div class="l">anuladas (doble marca)</div></div>
          </div>
          <div class="calc">Cálculo: ${ev.c} × (${fmt(R.C)}) + ${ev.i} × (${fmt(R.I)})${ev.an ? ` + ${ev.an} anuladas × (${fmt(R.mult === 'inc' ? R.I : R.B)})` : ''} + ${ev.b} × (${fmt(R.B)}) = <b>${fmt(ev.pts)}</b> puntos.
            Descuentos totales: <b>${fmt(ev.items.filter(it => it.p < 0).reduce((t, it) => t + it.p, 0))}</b> puntos
            (${ev.items.filter(it => it.p < 0).length} preguntas).</div>
        </div>
        <div class="scan"><canvas></canvas>
          <div class="leyenda"><i style="border:2px solid #1e7b3c"></i>clave <i style="background:#1e7b3c"></i>correcta <i style="background:#b3261e"></i>incorrecta/anulada</div></div>
      </div>
      <h3>Resultado por curso</h3>
      <div class="tabla-scroll"><table><thead><tr><th>Curso</th><th class="num">Preg.</th><th class="num">Correctas</th><th class="num">Incorrectas</th><th class="num">Blanco</th><th class="num">Anuladas</th><th class="num">Puntos</th><th>Aciertos</th></tr></thead><tbody>
        ${porCurso.map(x => `<tr><td>${x.cu}</td><td class="num">${x.n}</td><td class="num">${x.c}</td><td class="num">${x.i}</td><td class="num">${x.b}</td><td class="num">${x.a}</td><td class="num">${fmt(x.p)}</td>
        <td><div class="row"><div class="bar"><span style="width:${(x.c / x.n * 100).toFixed(0)}%"></span></div>${(x.c / x.n * 100).toFixed(0)}%</div></td></tr>`).join('')}
      </tbody></table></div>
      <h3>Corrección pregunta por pregunta</h3>
      <div class="row filtros noprint">
        <button data-f="todas" class="on">Todas</button><button data-f="mal">Con descuento</button><button data-f="blanco">En blanco</button><button data-f="aviso">Con aviso</button>
        <button class="sec abrir">Ver todas las soluciones</button><button class="sec imprimir">Imprimir / PDF</button>
      </div>
      <div class="tabla-scroll"><table class="preg"><thead><tr><th>N.º</th><th>Curso · tema</th><th>Marcó</th><th>Clave</th><th>Estado</th><th class="num">Puntos</th><th>Motivo</th></tr></thead><tbody>
        ${ev.items.map(it => `
        <tr class="q" data-k="${it.k}" data-e="${it.estado}" data-a="${it.aviso ? 1 : 0}" data-p="${it.p}">
          <td><b>${it.q.n}</b></td><td>${esc(it.q.curso)}<br><span class="meta">${esc(it.q.tema)}</span></td>
          <td><select class="fix noprint" data-k="${it.k}" title="Corregir la lectura">
              ${['', 'A', 'B', 'C', 'D', 'E'].map(o => `<option value="${o}" ${o === it.marca && it.estadoLec !== 'multiple' ? 'selected' : ''}>${o || '—'}</option>`).join('')}
              ${it.estadoLec === 'multiple' ? `<option selected value="${it.marca}">${it.marca}</option>` : ''}
            </select></td>
          <td><b>${it.q.clave}</b></td><td><span class="est ${it.estado}">${it.estado}</span></td>
          <td class="num pts ${it.p < 0 ? 'neg' : it.p > 0 ? 'pos' : ''}">${it.p > 0 ? '+' : ''}${fmt(it.p)}</td>
          <td class="motivo">${esc(it.motivo)}${it.aviso ? `<span class="warn">⚠ ${esc(it.aviso)}</span>` : ''}</td>
        </tr>
        <tr class="sol hidden" data-k="${it.k}"><td></td><td colspan="6"><div class="box">
          <p class="meta">${esc(it.q.tema)} · ${esc(it.q.subtema)} · Dificultad ${it.q.dif}/5 · ${esc(it.q.patron)}</p>
          <p class="enun">${md(it.q.enun)}</p>${it.q.fig ? `<img src="${it.q.fig}" alt="Figura de la pregunta ${it.q.n}">` : ''}
          <div class="ops">${it.q.ops.map((o, j) => `<span class="${L[j] === it.q.clave ? 'k' : (it.marca || '').includes(L[j]) ? 'm' : ''}">${L[j]}) ${md(o)}</span>`).join('')}</div>
          <b>Solución:</b><ol>${it.q.sol.map(s => `<li>${md(s)}</li>`).join('')}</ol>
        </div></td></tr>`).join('')}
      </tbody></table></div>`;
    dibujarHoja($('canvas', card), res, ev);
    // eventos
    $('.nom', card).addEventListener('change', e => { res.nombre = e.target.value; renderDetalle(res); renderResumen(); });
    $('.cod', card).addEventListener('change', e => { res.codigo = e.target.value; renderDetalle(res); renderResumen(); });
    $('.exs', card).addEventListener('change', e => { res.examen = e.target.value; renderDetalle(res); renderResumen(); });
    card.querySelectorAll('select.fix').forEach(sel => {
      sel.addEventListener('click', e => e.stopPropagation());
      sel.addEventListener('change', e => { res.manual[+sel.dataset.k] = sel.value; renderDetalle(res); renderResumen(); });
    });
    card.querySelectorAll('tr.q').forEach(tr => tr.addEventListener('click', () => {
      tr.classList.toggle('sel'); $(`tr.sol[data-k="${tr.dataset.k}"]`, card).classList.toggle('hidden');
    }));
    card.querySelectorAll('.filtros button[data-f]').forEach(btn => btn.addEventListener('click', () => {
      card.querySelectorAll('.filtros button[data-f]').forEach(b => b.classList.toggle('on', b === btn));
      const f = btn.dataset.f;
      card.querySelectorAll('tr.q').forEach(tr => {
        const show = f === 'todas' || (f === 'mal' && +tr.dataset.p < 0) || (f === 'blanco' && tr.dataset.e === 'blanco') || (f === 'aviso' && tr.dataset.a === '1');
        tr.classList.toggle('hidden', !show);
        if (!show) $(`tr.sol[data-k="${tr.dataset.k}"]`, card).classList.add('hidden');
      });
    }));
    $('.abrir', card).addEventListener('click', () => card.querySelectorAll('tr.sol').forEach(t => {
      if (!$(`tr.q[data-k="${t.dataset.k}"]`, card).classList.contains('hidden')) t.classList.remove('hidden');
    }));
    $('.imprimir', card).addEventListener('click', () => {
      document.querySelectorAll('.card.det').forEach(c => c.classList.toggle('imprimir', c === card));
      window.print();
    });
  }

  // recalcular todo al cambiar reglas
  ['#ptC', '#ptI', '#ptB', '#rMult', '#rDebil'].forEach(s => $(s).addEventListener('change', () => { RES.forEach(renderDetalle); renderResumen(); }));
  $('#limpiar').addEventListener('click', () => { RES.length = 0; $('#detalle').innerHTML = ''; $('#cola').innerHTML = ''; renderResumen(); });
  $('#csv').addEventListener('click', () => {
    const rows = [['alumno', 'codigo', 'archivo', 'examen', 'correctas', 'incorrectas', 'en_blanco', 'anuladas', 'puntaje', 'nota_20', 'respuestas']];
    RES.forEach(res => { const e = evaluar(res);
      rows.push([res.nombre, res.codigo, res.archivo, res.examen, e.c, e.i, e.b, e.an, e.pts, e.nota.toFixed(2), e.items.map(it => it.marca || '-').join(' ')]); });
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'resultados_simulacro.csv'; a.click();
  });
})();
