/* Corrector de simulacros UNI 2027-1 (IEN y examen ordinario) – lógica de la página. */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const L = 'ABCDE';
  const CURSOS = ['Razonamiento Matemático', 'Razonamiento Verbal', 'Humanidades', 'Aritmética', 'Álgebra', 'Geometría', 'Trigonometría', 'Física', 'Química'];
  const DUDOSAS = ['debil', 'borron', 'multiple'];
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
  const hoy = () => new Date().toLocaleDateString('es-PE', { day: '2-digit', month: 'long', year: 'numeric' });
  const slug = s => String(s || 'alumno').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'alumno';
  const examenes = () => Object.keys(DATA || {}).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  // probabilidad proyectada (0-100) a partir de la etiqueta de patrón: "Casi fija (prob. proyectada 62 %)"
  const prob = q => { const m = /(\d+)\s*%/.exec(q.patron || ''); return m ? +m[1] : 0; };
  const esFija = q => /casi fija/i.test(q.patron || '');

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
      $('#acceso').classList.add('hidden'); $('#carga').classList.remove('hidden'); $('#banco').classList.remove('hidden');
      const opts = examenes().map(k => `<option value="${k}">${esc(tituloCorto(k))}</option>`).join('');
      $('#examen').innerHTML = opts; $('#examen').value = examenes().slice(-1)[0];
      $('#bancoEx').innerHTML = opts + '<option value="todos">Todos los exámenes</option>';
    } catch (e) { console.error(e); msg.textContent = silent ? '' : 'Clave incorrecta.'; sessionStorage.removeItem('ienpwd'); }
  }
  const tituloCorto = k => DATA[k].corto ? `${k} – ${DATA[k].corto}` : `Examen ${k} – ` + (DATA[k].titulo.split('–')[1] || '').trim().toLowerCase().replace(/^./, c => c.toUpperCase());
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
          msgs.push(r.ok ? `✅ ${pg.name}: leída (código ${r.codigo || '—'})${r.dudas ? ` · ${r.dudas} lectura(s) dudosa(s) por validar` : ''}` : `❌ ${pg.name}: ${r.error}`);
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
    if (r.ok && r.invertida) {
      const g2 = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) g2[i] = g[g.length - 1 - i];
      const r2 = OMR.readSheet(g2, cv.width, cv.height, TPL);
      if (r2.ok && !r2.invertida) { r = r2; rot = true; }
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
      manual: {}, valida: {}, aprueba: {}, filtro: 'todas',
      thumb: tc.toDataURL('image/jpeg', 0.8), ts, T: r.T, s: r.s
    };
    RES.push(res); renderDetalle(res);
    return { ok: true, codigo: r.code, dudas: res.lectura.filter(l => DUDOSAS.includes(l.estado)).length };
  }

  // ---------- 3. calificación
  function reglas() {
    return { C: +$('#ptC').value, I: +$('#ptI').value, B: +$('#ptB').value, mult: $('#rMult').value, debil: $('#rDebil').value };
  }
  // Lectura que se usa para calificar: corrección manual > validación del docente > lectora.
  function lecturaEfectiva(res, k) {
    const lec = res.lectura[k], man = res.manual[k];
    if (man !== undefined) return { marca: man, estado: man.length > 1 ? 'multiple' : man ? 'ok' : 'blanco', fuente: 'manual' };
    if (res.valida[k] && lec.marca && lec.estado !== 'multiple') return { marca: lec.marca, estado: 'ok', fuente: 'validada' };
    return { marca: lec.marca, estado: lec.estado, fuente: 'lectora' };
  }
  function evaluar(res) {
    const R = reglas(), ex = DATA[res.examen], out = [];
    let c = 0, i = 0, b = 0, an = 0, pts = 0;
    ex.preguntas.forEach((q, k) => {
      const lec = res.lectura[k], ef = lecturaEfectiva(res, k), marca = ef.marca, estadoLec = ef.estado;
      const dudosa = ef.fuente === 'lectora' && DUDOSAS.includes(lec.estado);
      let estado, p, motivo, aviso = '';
      if (res.aprueba[k]) {
        estado = 'correcta'; p = R.C; c++;
        motivo = `Aprobada por el docente: se suma como correcta (+${fmt(R.C)}). Lectura: ${marca || 'sin marca'}; clave ${q.clave}.`;
      } else if (estadoLec === 'multiple') {
        estado = 'anulada'; p = R.mult === 'inc' ? R.I : R.B; an++;
        motivo = `Se leyó más de una alternativa (${marca.split('').join(' y ')}). La lectora anula la pregunta` +
          (R.mult === 'inc' ? ` y se cuenta como incorrecta: ${fmt(R.I)} puntos.` : `; no suma ni descuenta.`) + ` La respuesta correcta era ${q.clave}.`;
        if (dudosa) aviso = 'Si una de las marcas es un borrón, pulse «Contar» en la alternativa que el alumno quiso marcar.';
      } else if (estadoLec === 'debil' && R.debil === 'blank') {
        estado = 'blanco'; p = R.B; b++;
        motivo = `Marca tenue en ${marca}: no se contó automáticamente porque una lectora oficial podría no detectarla.`;
        aviso = `Si la marca es intencional, pulse «Validar» para contarla` + (marca === q.clave ? ` (es la correcta: sumaría +${fmt(R.C)}).` : ` (no es la clave ${q.clave}: contaría ${fmt(R.I)}).`);
      } else if (!marca) {
        estado = 'blanco'; p = R.B; b++;
        motivo = `Sin marca: no suma ni descuenta. La respuesta correcta era ${q.clave}.`;
      } else if (marca === q.clave) {
        estado = 'correcta'; p = R.C; c++;
        motivo = `Correcta: +${fmt(R.C)} puntos.`;
      } else {
        estado = 'incorrecta'; p = R.I; i++;
        motivo = `Marcó ${marca}, pero la respuesta correcta es ${q.clave}. Descuento por respuesta incorrecta: ${fmt(R.I)} puntos.`;
      }
      if (estadoLec === 'borron' && dudosa) aviso = 'Se detectó un rastro mal borrado en otra alternativa: se contó la marca más oscura. Pulse «Validar» si es correcto.';
      if (estadoLec === 'debil' && R.debil !== 'blank' && dudosa) aviso = 'Marca tenue: se leyó, pero una lectora oficial podría no detectarla.';
      if (ef.fuente === 'validada') aviso = 'Lectura validada por el docente.';
      if (ef.fuente === 'manual') aviso = 'Lectura corregida manualmente por el docente.';
      pts += p; out.push({ q, k, marca, estadoLec, lecEstado: lec.estado, fuente: ef.fuente, dudosa, aprobada: !!res.aprueba[k], estado, p, motivo, aviso });
    });
    const max = ex.preguntas.length * R.C;
    return { items: out, c, i, b, an, pts, max, nota: Math.max(0, pts) / max * 20, dudas: out.filter(it => it.dudosa).length };
  }
  const esError = it => it.estado === 'incorrecta' || it.estado === 'anulada';
  const paraRefuerzo = it => esError(it) || it.estado === 'blanco';

  // ---------- 4. vista de resultados
  function renderResumen() {
    $('#resumen').classList.toggle('hidden', !RES.length);
    const tb = $('#tResumen tbody'); tb.innerHTML = '';
    RES.forEach((res, idx) => {
      const e = evaluar(res), tr = document.createElement('tr');
      tr.innerHTML = `<td>${idx + 1}</td><td>${esc(res.nombre || res.archivo)}</td><td>${esc(res.codigo || '—')}</td><td>${res.examen}</td>
        <td class="num">${e.c}</td><td class="num">${e.i}</td><td class="num">${e.b}</td><td class="num">${e.an}</td>
        <td class="num"><b>${fmt(e.pts)}</b></td><td class="num">${fmt(e.nota)}</td>
        <td>${e.dudas ? `<span class="est aviso">${e.dudas} por validar</span>` : '<span class="meta">—</span>'}</td><td><a href="#det${res.id}">ver</a></td>`;
      tb.appendChild(tr);
    });
    renderOrdinario();
  }

  // Resultado combinado del examen ordinario: une las 3 pruebas (AA y Humanidades, Matemática, Física y Química)
  // de un mismo alumno (por código, o por nombre si no hay código) dentro del mismo simulacro.
  function renderOrdinario() {
    const box = $('#combinado'); if (!box) return;
    const grupos = new Map();
    RES.forEach(res => {
      const ex = DATA[res.examen]; if (!ex || !ex.ordinario) return;
      const quien = (res.codigo || res.nombre || res.archivo || '').trim();
      const id = ex.grupo + '|' + quien;
      const g = grupos.get(id) || { grupo: ex.grupo, quien, nombre: res.nombre, pr: {} };
      g.pr[ex.prueba] = evaluar(res); if (res.nombre) g.nombre = res.nombre; grupos.set(id, g);
    });
    if (!grupos.size) { box.innerHTML = ''; return; }
    const nom = { 1: 'P1 · AA y Hum.', 2: 'P2 · Matemática', 3: 'P3 · Fís. y Quím.' };
    const filas = [...grupos.values()].map(g => {
      const ps = [1, 2, 3].map(p => g.pr[p]);
      const hechas = ps.filter(Boolean), pts = hechas.reduce((s, e) => s + e.pts, 0), max = hechas.reduce((s, e) => s + e.max, 0);
      const prom = hechas.length ? hechas.reduce((s, e) => s + e.nota, 0) / hechas.length : 0;
      return `<tr><td>${esc(g.grupo)}</td><td>${esc(g.nombre || g.quien || '—')}</td>${ps.map(e => `<td class="num">${e ? fmt(e.nota) : '<span class="meta">falta</span>'}</td>`).join('')}
        <td class="num"><b>${fmt(pts)}</b> / ${max}</td><td class="num"><b>${fmt(prom)}</b></td><td>${hechas.length === 3 ? 'completo' : `${hechas.length} de 3 pruebas`}</td></tr>`;
    }).join('');
    box.innerHTML = `<h3>Examen ordinario: resultado de las 3 pruebas</h3>
      <div class="tabla-scroll"><table><thead><tr><th>Simulacro</th><th>Alumno</th>${[1, 2, 3].map(p => `<th>${nom[p]} (/20)</th>`).join('')}<th>Puntaje total</th><th>Promedio /20</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table></div>
      <p class="nota">Se juntan las hojas del mismo alumno (por código; si no hay código, por nombre). El promedio da el mismo peso a cada prueba: la ponderación oficial de la UNI por prueba no pudo verificarse.</p>`;
  }

  function dibujarHoja(cv, res, ev, done) {
    const img = new Image();
    img.onload = () => {
      cv.width = img.width; cv.height = img.height; const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
      const col = { correcta: '#1e7b3c', incorrecta: '#b3261e', anulada: '#b3261e', blanco: '#8a5a00' };
      const r = TPL.r_preg * res.s * res.ts * 1.15;
      ev.items.forEach(it => {
        const row = TPL.preguntas[it.k];
        const [kx, ky] = res.T(...row[L.indexOf(it.q.clave)]);
        ctx.lineWidth = 2; ctx.strokeStyle = '#1e7b3c'; ctx.beginPath(); ctx.arc(kx * res.ts, ky * res.ts, r, 0, 7); ctx.stroke();
        for (const m of (it.marca || '')) {
          const [x, y] = res.T(...row[L.indexOf(m)]);
          ctx.strokeStyle = it.dudosa ? '#e08a00' : col[it.estado]; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x * res.ts, y * res.ts, r * 1.35, 0, 7); ctx.stroke();
        }
      });
      if (done) done();
    };
    img.src = res.thumb;
  }

  function botonesAccion(it) {
    const b = [];
    if (it.dudosa) {
      if (it.estadoLec === 'multiple') it.marca.split('').forEach(m => b.push(`<button class="mini ok" data-act="contar" data-v="${m}" data-k="${it.k}">Contar ${m}</button>`));
      else b.push(`<button class="mini ok" data-act="validar" data-k="${it.k}">✔ Validar ${it.marca}</button>`);
      b.push(`<button class="mini" data-act="blanco" data-k="${it.k}">Dejar en blanco</button>`);
    }
    if (it.fuente !== 'lectora') b.push(`<button class="mini" data-act="deshacer" data-k="${it.k}" title="Volver a la lectura automática">↺ Deshacer</button>`);
    if (it.aprobada) b.push(`<button class="mini" data-act="desaprobar" data-k="${it.k}">↺ Quitar aprobación</button>`);
    else if (it.estado !== 'correcta') b.push(`<button class="mini sec" data-act="aprobar" data-k="${it.k}" title="El docente da la pregunta por correcta y se suma al total">★ Aprobar</button>`);
    return b.join(' ');
  }

  function solucionHTML(it) {
    const q = it.q;
    return `<p class="meta">${esc(q.tema)} · ${esc(q.subtema)} · Dificultad ${q.dif}/5 · ${esc(q.patron)}</p>
      <p class="enun">${md(q.enun)}</p>${q.fig ? `<img src="${q.fig}" alt="Figura de la pregunta ${q.n}">` : ''}
      <div class="ops">${q.ops.map((o, j) => `<span class="${L[j] === q.clave ? 'k' : (it.marca || '').includes(L[j]) ? 'm' : ''}">${L[j]}) ${md(o)}</span>`).join('')}</div>
      <b>Solución:</b><ol>${q.sol.map(s => `<li>${md(s)}</li>`).join('')}</ol>`;
  }

  function renderDetalle(res) {
    let card = $(`#det${res.id}`);
    if (!card) { card = document.createElement('section'); card.className = 'card det'; card.id = `det${res.id}`; $('#detalle').appendChild(card); bindCard(card, res); }
    const ev = evaluar(res), ex = DATA[res.examen];
    const porCurso = resumenCursos(ev);
    const R = reglas(), dudas = ev.items.filter(it => it.dudosa);
    const nErr = ev.items.filter(esError).length, nRef = ev.items.filter(paraRefuerzo).length;
    card.innerHTML = `
      <div class="res-head">
        <div>
          <h2>${esc(ex.titulo)}</h2>
          <div class="row alumno noprint"><label>Alumno: <input type="text" class="nom" value="${esc(res.nombre)}" placeholder="Nombre y apellidos"></label>
            <label>Código: <input type="text" class="cod" value="${esc(res.codigo)}" style="width:120px"></label>
            <label>Examen: <select class="exs">${examenes().map(k => `<option value="${k}" ${res.examen === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>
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
            (${ev.items.filter(it => it.p < 0).length} preguntas).${ev.items.some(it => it.aprobada) ? ` Incluye ${ev.items.filter(it => it.aprobada).length} pregunta(s) aprobada(s) por el docente.` : ''}</div>
        </div>
        <div class="scan"><canvas></canvas>
          <div class="leyenda"><i style="border:2px solid #1e7b3c"></i>clave <i style="background:#1e7b3c"></i>correcta <i style="background:#b3261e"></i>incorrecta <i style="background:#e08a00"></i>por validar</div></div>
      </div>
      ${dudas.length ? `<div class="dudas noprint">
        <div class="row between"><b>⚠ ${dudas.length} lectura(s) dudosa(s) sin confirmar.</b>
          <button class="ok" data-act="validarTodas">✔ Validar todas (${dudas.filter(it => it.estadoLec !== 'multiple').length})</button></div>
        <p class="nota">Son marcas tenues (lápiz claro o sin rellenar del todo), rastros de borrado o dobles marcas. Revise la imagen y confirme cada una: al validarla se cuenta para el total.</p>
        <table class="tdudas"><tbody>${dudas.map(it => `<tr><td><b>${it.q.n}</b></td>
          <td>${it.estadoLec === 'multiple' ? `Doble marca: ${it.marca.split('').join(' y ')}` : it.estadoLec === 'debil' ? `Marca tenue en <b>${it.marca}</b>` : `Marca <b>${it.marca}</b> con rastro de borrón`}
            <span class="meta">· clave ${it.q.clave} · ahora: ${it.estado} (${it.p > 0 ? '+' : ''}${fmt(it.p)})</span></td>
          <td class="acc">${botonesAccion(it)}</td></tr>`).join('')}</tbody></table>
      </div>` : ''}
      <div class="row descargas noprint">
        <button data-act="pdfRes">📄 Resultados (PDF)</button>
        <button data-act="pdfErr" ${nErr || ev.b ? '' : 'disabled'}>📄 Errores con solución (PDF)</button>
        <button data-act="pdfRef" ${nRef ? '' : 'disabled'}>📝 Nuevo examen con sus errores (PDF)</button>
        <button data-act="practicar" class="sec" ${nRef ? '' : 'disabled'}>▶ Practicar sus errores en línea</button>
      </div>
      <h3>Resultado por curso</h3>
      <div class="tabla-scroll"><table><thead><tr><th>Curso</th><th class="num">Preg.</th><th class="num">Correctas</th><th class="num">Incorrectas</th><th class="num">Blanco</th><th class="num">Anuladas</th><th class="num">Puntos</th><th>Aciertos</th></tr></thead><tbody>
        ${porCurso.map(x => `<tr><td>${x.cu}</td><td class="num">${x.n}</td><td class="num">${x.c}</td><td class="num">${x.i}</td><td class="num">${x.b}</td><td class="num">${x.a}</td><td class="num">${fmt(x.p)}</td>
        <td><div class="row"><div class="bar"><span style="width:${(x.c / x.n * 100).toFixed(0)}%"></span></div>${(x.c / x.n * 100).toFixed(0)}%</div></td></tr>`).join('')}
      </tbody></table></div>
      <h3>Corrección pregunta por pregunta</h3>
      <div class="row filtros noprint">
        ${[['todas', 'Todas'], ['errores', `Errores con solución (${nErr})`], ['blanco', `En blanco (${ev.b})`], ['dudas', `Por validar (${dudas.length})`], ['aviso', 'Con aviso']]
          .map(([f, t]) => `<button data-f="${f}" class="${res.filtro === f ? 'on' : ''}">${t}</button>`).join('')}
        <button class="sec" data-act="abrir">Ver todas las soluciones</button><button class="sec" data-act="imprimir">Imprimir</button>
      </div>
      <p class="nota noprint">Haga clic en una fila para desplegar el enunciado y la solución paso a paso.</p>
      <div class="tabla-scroll"><table class="preg"><thead><tr><th>N.º</th><th>Curso · tema</th><th>Marcó</th><th>Clave</th><th>Estado</th><th class="num">Puntos</th><th>Motivo</th><th class="noprint">Acción</th></tr></thead><tbody>
        ${ev.items.map(it => `
        <tr class="q ${it.dudosa ? 'duda' : ''}" data-k="${it.k}" data-e="${it.estado}" data-a="${it.aviso ? 1 : 0}" data-d="${it.dudosa ? 1 : 0}">
          <td><b>${it.q.n}</b></td><td>${esc(it.q.curso)}<br><span class="meta">${esc(it.q.tema)}</span></td>
          <td><select class="fix noprint" data-k="${it.k}" title="Corregir la lectura">
              ${['', 'A', 'B', 'C', 'D', 'E'].map(o => `<option value="${o}" ${o === it.marca && it.estadoLec !== 'multiple' ? 'selected' : ''}>${o || '—'}</option>`).join('')}
              ${it.estadoLec === 'multiple' ? `<option selected value="${it.marca}">${it.marca}</option>` : ''}
            </select><span class="onlyprint">${it.marca || '—'}</span></td>
          <td><b>${it.q.clave}</b></td><td><span class="est ${it.estado}">${it.estado}</span>${it.aprobada ? ' <span class="est aprob">★ aprobada</span>' : ''}</td>
          <td class="num pts ${it.p < 0 ? 'neg' : it.p > 0 ? 'pos' : ''}">${it.p > 0 ? '+' : ''}${fmt(it.p)}</td>
          <td class="motivo">${esc(it.motivo)}${it.aviso ? `<span class="warn">⚠ ${esc(it.aviso)}</span>` : ''}</td>
          <td class="acc noprint">${botonesAccion(it)}</td>
        </tr>
        <tr class="sol hidden" data-k="${it.k}"><td></td><td colspan="7"><div class="box">${solucionHTML(it)}</div></td></tr>`).join('')}
      </tbody></table></div>`;
    dibujarHoja($('canvas', card), res, ev);
    aplicarFiltro(card, res.filtro);
  }

  function aplicarFiltro(card, f) {
    $$('tr.q', card).forEach(tr => {
      const e = tr.dataset.e;
      const show = f === 'todas' || (f === 'errores' && (e === 'incorrecta' || e === 'anulada')) || (f === 'blanco' && e === 'blanco') ||
        (f === 'dudas' && tr.dataset.d === '1') || (f === 'aviso' && tr.dataset.a === '1');
      tr.classList.toggle('hidden', !show);
      const sol = $(`tr.sol[data-k="${tr.dataset.k}"]`, card);
      // en el filtro de errores la solución se muestra desplegada
      sol.classList.toggle('hidden', !(show && (f === 'errores' || tr.classList.contains('sel'))));
    });
  }

  function actualizar(res) { renderDetalle(res); renderResumen(); }

  // Eventos de cada tarjeta (delegados: la tarjeta se vuelve a dibujar en cada cambio)
  function bindCard(card, res) {
    card.addEventListener('change', e => {
      const t = e.target;
      if (t.classList.contains('nom')) { res.nombre = t.value; actualizar(res); }
      else if (t.classList.contains('cod')) { res.codigo = t.value; actualizar(res); }
      else if (t.classList.contains('exs')) { res.examen = t.value; res.aprueba = {}; actualizar(res); }
      else if (t.classList.contains('fix')) { const k = +t.dataset.k; res.manual[k] = t.value; delete res.valida[k]; actualizar(res); }
    });
    card.addEventListener('click', e => {
      if (e.target.closest('select, input')) return;
      const btn = e.target.closest('button');
      if (btn) {
        e.stopPropagation();
        if (btn.dataset.f) { res.filtro = btn.dataset.f; $$('.filtros button[data-f]', card).forEach(b => b.classList.toggle('on', b === btn)); aplicarFiltro(card, res.filtro); return; }
        accion(res, card, btn.dataset.act, btn.dataset.k !== undefined ? +btn.dataset.k : null, btn.dataset.v);
        return;
      }
      const tr = e.target.closest('tr.q');
      if (tr) { tr.classList.toggle('sel'); $(`tr.sol[data-k="${tr.dataset.k}"]`, card).classList.toggle('hidden'); }
    });
  }

  function accion(res, card, act, k, v) {
    switch (act) {
      case 'validar': res.valida[k] = true; delete res.manual[k]; break;
      case 'contar': res.manual[k] = v; break;
      case 'blanco': res.manual[k] = ''; break;
      case 'deshacer': delete res.manual[k]; delete res.valida[k]; break;
      case 'aprobar': res.aprueba[k] = true; break;
      case 'desaprobar': delete res.aprueba[k]; break;
      case 'validarTodas':
        res.lectura.forEach((l, i) => { if (res.manual[i] === undefined && (l.estado === 'debil' || l.estado === 'borron')) res.valida[i] = true; });
        break;
      case 'abrir':
        $$('tr.sol', card).forEach(t => { if (!$(`tr.q[data-k="${t.dataset.k}"]`, card).classList.contains('hidden')) t.classList.remove('hidden'); });
        return;
      case 'imprimir':
        $$('.card.det').forEach(c => c.classList.toggle('imprimir', c === card)); window.print(); return;
      case 'pdfRes': return pdfResultados(res, card);
      case 'pdfErr': return pdfErrores(res);
      case 'pdfRef': return pdfRefuerzo(refuerzoAlumno(res), `Examen de refuerzo – ${res.nombre || res.codigo || 'alumno'}`, `refuerzo_${slug(res.nombre || res.codigo)}.pdf`);
      case 'practicar': return abrirPractica(refuerzoAlumno(res), `Práctica de errores – ${res.nombre || res.codigo || 'alumno'}`);
      default: return;
    }
    actualizar(res);
  }

  function resumenCursos(ev) {
    return CURSOS.map(cu => {
      const its = ev.items.filter(it => it.q.curso === cu);
      const s = k => its.filter(it => it.estado === k).length;
      return { cu, n: its.length, c: s('correcta'), i: s('incorrecta'), b: s('blanco'), a: s('anulada'), p: its.reduce((t, it) => t + it.p, 0) };
    }).filter(x => x.n);
  }

  // ---------- 5. PDF
  const cab = (titulo, sub) => `<div class="p-cab"><div class="p-t">${esc(titulo)}</div>${sub ? `<div class="p-s">${sub}</div>` : ''}</div>`;
  function bloquePregunta(q, o = {}) {
    const marca = o.marca || '';
    const ops = q.ops.map((op, j) => {
      const cls = o.clave && L[j] === q.clave ? 'k' : (o.clave && marca.includes(L[j]) ? 'm' : '');
      return `<span class="${cls}"><b>${L[j]})</b> ${md(op)}</span>`;
    }).join('');
    return `<div class="pq">
      <div class="pq-h"><b class="pq-n">${o.num || q.n}.</b> <span class="pq-meta">${esc(q.curso)} · ${esc(q.tema)}${o.origen ? ` · ${esc(o.origen)}` : ''}${o.meta !== false ? ` · Dif. ${q.dif}/5 · ${esc(q.patron)}` : ''}</span></div>
      <div class="pq-enun">${md(q.enun)}</div>
      ${q.fig ? `<img class="pq-fig" src="${q.fig}" alt="">` : ''}
      <div class="pq-ops">${ops}</div>
      ${o.resultado ? `<div class="pq-res">${o.resultado}</div>` : ''}
      ${o.sol ? `<div class="pq-sol"><b>Solución (clave ${q.clave}):</b><ol>${q.sol.map(s => `<li>${md(s)}</li>`).join('')}</ol></div>` : ''}
    </div>`;
  }
  const datosAlumno = res => `Alumno: <b>${esc(res.nombre || '—')}</b> · Código: <b>${esc(res.codigo || '—')}</b> · ${esc(DATA[res.examen].titulo)} · ${hoy()}`;

  async function pdfResultados(res, card) {
    const ev = evaluar(res), R = reglas();
    const cv = $('canvas', card); let hoja = '';
    try { hoja = cv && cv.width ? `<img class="p-hoja" src="${cv.toDataURL('image/jpeg', 0.85)}">` : ''; } catch (e) { hoja = ''; }
    const tiles = [['Puntaje', `${fmt(ev.pts)} / ${ev.max}`], ['Nota', `${fmt(ev.nota)} / 20`], ['Correctas', ev.c], ['Incorrectas', ev.i], ['En blanco', ev.b], ['Anuladas', ev.an]];
    const blocks = [{ html: cab('Informe de resultados', datosAlumno(res)) +
      `<div class="p-flex"><div class="p-tiles">${tiles.map(([l, v]) => `<div class="p-tile"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('')}
        <p class="p-calc">Cálculo: ${ev.c} × (${fmt(R.C)}) + ${ev.i} × (${fmt(R.I)})${ev.an ? ` + ${ev.an} × (${fmt(R.mult === 'inc' ? R.I : R.B)})` : ''} + ${ev.b} × (${fmt(R.B)}) = <b>${fmt(ev.pts)}</b> puntos.</p>
        ${ev.items.some(it => it.aprobada || it.fuente !== 'lectora') ? `<p class="p-calc">Revisión del docente: ${ev.items.filter(it => it.fuente === 'validada').length} lectura(s) validada(s), ${ev.items.filter(it => it.fuente === 'manual').length} corregida(s) a mano y ${ev.items.filter(it => it.aprobada).length} pregunta(s) aprobada(s).</p>` : ''}
        ${ev.dudas ? `<p class="p-calc warn">Quedan ${ev.dudas} lectura(s) dudosa(s) sin validar.</p>` : ''}
      </div>${hoja}</div>` }];
    blocks.push({ html: `<h3>Resultado por curso</h3><table class="pt"><thead><tr><th>Curso</th><th>Preg.</th><th>Correctas</th><th>Incorrectas</th><th>Blanco</th><th>Anuladas</th><th>Puntos</th><th>Aciertos</th></tr></thead><tbody>
      ${resumenCursos(ev).map(x => `<tr><td>${x.cu}</td><td>${x.n}</td><td>${x.c}</td><td>${x.i}</td><td>${x.b}</td><td>${x.a}</td><td>${fmt(x.p)}</td><td>${(x.c / x.n * 100).toFixed(0)} %</td></tr>`).join('')}</tbody></table>` });
    for (let s = 0; s < ev.items.length; s += 20) {
      blocks.push({ html: `${s === 0 ? '<h3>Detalle por pregunta</h3>' : ''}<table class="pt"><thead><tr><th>N.º</th><th>Curso · tema</th><th>Marcó</th><th>Clave</th><th>Estado</th><th>Puntos</th></tr></thead><tbody>
        ${ev.items.slice(s, s + 20).map(it => `<tr class="e-${it.estado}"><td>${it.q.n}</td><td>${esc(it.q.curso)} · ${esc(it.q.tema)}</td><td>${it.marca || '—'}</td><td>${it.q.clave}</td>
          <td>${it.estado}${it.aprobada ? ' ★' : ''}${it.fuente === 'validada' ? ' (validada)' : it.fuente === 'manual' ? ' (corregida)' : ''}</td><td>${it.p > 0 ? '+' : ''}${fmt(it.p)}</td></tr>`).join('')}</tbody></table>` });
    }
    await PDFX.build(blocks, { title: `Resultados – ${res.nombre || res.codigo || res.archivo}`, filename: `resultados_${slug(res.nombre || res.codigo)}_examen${res.examen}.pdf` });
  }

  async function pdfErrores(res) {
    const ev = evaluar(res), err = ev.items.filter(esError), bl = ev.items.filter(it => it.estado === 'blanco');
    const blocks = [{ html: cab('Errores con su solución', datosAlumno(res)) +
      `<p class="p-calc">${err.length} pregunta(s) incorrecta(s) o anulada(s) y ${bl.length} en blanco. En verde, la alternativa correcta; tachada en rojo, la que marcó.</p>` }];
    const res2 = it => `Marcó: <b>${it.marca || '—'}</b> · Correcta: <b>${it.q.clave}</b> · ${it.estado} (${it.p > 0 ? '+' : ''}${fmt(it.p)} puntos)`;
    if (err.length) blocks.push({ html: '<h3>Respuestas incorrectas o anuladas</h3>' });
    err.forEach(it => blocks.push({ html: bloquePregunta(it.q, { marca: it.marca, clave: true, sol: true, resultado: res2(it) }) }));
    if (bl.length) blocks.push({ html: '<h3>Preguntas en blanco</h3>' });
    bl.forEach(it => blocks.push({ html: bloquePregunta(it.q, { marca: it.marca, clave: true, sol: true, resultado: res2(it) }) }));
    await PDFX.build(blocks, { title: `Errores con solución – ${res.nombre || res.codigo || res.archivo}`, filename: `errores_${slug(res.nombre || res.codigo)}_examen${res.examen}.pdf` });
  }

  // Preguntas para un nuevo examen: incorrectas, anuladas y en blanco; ordenadas por curso como en el examen.
  function refuerzoAlumno(res) {
    const ev = evaluar(res);
    return ev.items.filter(paraRefuerzo).map(it => ({ q: it.q, ex: res.examen, fallos: 1 }));
  }
  function refuerzoGrupo() {
    const map = new Map();
    RES.forEach(res => evaluar(res).items.filter(paraRefuerzo).forEach(it => {
      const id = res.examen + '-' + it.q.n, o = map.get(id) || { q: it.q, ex: res.examen, fallos: 0 }; o.fallos++; map.set(id, o);
    }));
    return Array.from(map.values()).sort((a, b) => b.fallos - a.fallos || a.ex.localeCompare(b.ex) || a.q.n - b.q.n);
  }

  async function pdfRefuerzo(lista, titulo, filename, conConteo) {
    if (!lista.length) return;
    const blocks = [{ html: cab(titulo, `${lista.length} preguntas · ${hoy()}`) +
      `<p class="p-calc">Examen generado con las preguntas que se respondieron mal, se anularon o se dejaron en blanco. Resuélvalo sin mirar la clave; la clave y las soluciones están al final.${conConteo ? ' El número entre corchetes indica cuántos alumnos fallaron la pregunta.' : ''}</p>` }];
    lista.forEach((x, i) => blocks.push({ html: bloquePregunta(x.q, { num: i + 1, meta: false, origen: `Examen ${x.ex}, preg. ${x.q.n}${conConteo ? ` [${x.fallos}]` : ''}` }) }));
    blocks.push({ newPage: true, html: `<h3>Clave de respuestas</h3><table class="pt clave"><tbody>${chunk(lista, 10).map((fila, f) =>
      `<tr>${fila.map((x, j) => `<th>${f * 10 + j + 1}</th>`).join('')}</tr><tr>${fila.map(x => `<td>${x.q.clave}</td>`).join('')}</tr>`).join('')}</tbody></table>` });
    blocks.push({ html: '<h3>Soluciones</h3>' });
    lista.forEach((x, i) => blocks.push({ html: `<div class="pq"><div class="pq-h"><b class="pq-n">${i + 1}.</b> <span class="pq-meta">Clave ${x.q.clave}) ${md(x.q.ops[L.indexOf(x.q.clave)])} · ${esc(x.q.tema)} – ${esc(x.q.subtema)}</span></div>
      <div class="pq-sol"><ol>${x.q.sol.map(s => `<li>${md(s)}</li>`).join('')}</ol></div></div>` }));
    await PDFX.build(blocks, { title: titulo, filename });
  }
  const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

  async function pdfGrupo() {
    const blocks = [{ html: cab('Resultados del grupo', `${RES.length} hoja(s) · ${hoy()}`) +
      `<table class="pt"><thead><tr><th>#</th><th>Alumno</th><th>Código</th><th>Examen</th><th>Correctas</th><th>Incorrectas</th><th>Blanco</th><th>Anuladas</th><th>Puntaje</th><th>Nota</th></tr></thead><tbody>
      ${RES.map((res, i) => { const e = evaluar(res); return `<tr><td>${i + 1}</td><td>${esc(res.nombre || res.archivo)}</td><td>${esc(res.codigo || '—')}</td><td>${res.examen}</td><td>${e.c}</td><td>${e.i}</td><td>${e.b}</td><td>${e.an}</td><td><b>${fmt(e.pts)}</b></td><td>${fmt(e.nota)}</td></tr>`; }).join('')}
      </tbody></table>` }];
    const top = refuerzoGrupo().slice(0, 25);
    if (top.length) blocks.push({ html: `<h3>Preguntas más falladas (incorrectas, anuladas o en blanco)</h3><table class="pt"><thead><tr><th>Examen</th><th>Preg.</th><th>Curso · tema</th><th>Clave</th><th>Alumnos que fallaron</th></tr></thead><tbody>
      ${top.map(x => `<tr><td>${x.ex}</td><td>${x.q.n}</td><td>${esc(x.q.curso)} · ${esc(x.q.tema)}</td><td>${x.q.clave}</td><td>${x.fallos} de ${RES.filter(r => r.examen === x.ex).length}</td></tr>`).join('')}</tbody></table>` });
    await PDFX.build(blocks, { title: 'Resultados del grupo', filename: 'resultados_grupo.pdf' });
  }

  // Banco de preguntas ordenado de las "casi fijas" (mayor probabilidad proyectada) hacia abajo.
  async function pdfBanco() {
    const sel = $('#bancoEx').value, conSol = $('#bancoSol').checked;
    const ks = sel === 'todos' ? examenes() : [sel];
    const lista = [];
    ks.forEach(k => DATA[k].preguntas.forEach(q => lista.push({ q, ex: k })));
    lista.sort((a, b) => (esFija(b.q) - esFija(a.q)) || prob(b.q) - prob(a.q) || b.q.dif - a.q.dif || a.ex.localeCompare(b.ex) || a.q.n - b.q.n);
    const titulo = `Preguntas ordenadas por probabilidad – ${sel === 'todos' ? 'todos los exámenes' : 'Examen ' + sel}`;
    const blocks = [{ html: cab(titulo, `${lista.length} preguntas · ${hoy()}`) +
      `<p class="p-calc">Orden: primero las preguntas de temas <b>casi fijos</b> (presentes en al menos el 70 % de los procesos analizados) y luego el resto, de mayor a menor probabilidad proyectada de aparición (en el IEN para los Exámenes 1-5 y en el examen ordinario para los simulacros «O»). ${conSol ? 'Cada pregunta incluye su clave y solución.' : 'La clave está al final.'}</p>` }];
    let grupo = '';
    lista.forEach((x, i) => {
      const g = esFija(x.q) ? 'Temas casi fijos' : prob(x.q) >= 30 ? 'Temas proyectados (probabilidad ≥ 30 %)' : 'Temas complementarios';
      if (g !== grupo) { grupo = g; blocks.push({ html: `<h3>${g}</h3>` }); }
      blocks.push({ html: bloquePregunta(x.q, { num: i + 1, origen: `Examen ${x.ex}, preg. ${x.q.n}`, clave: conSol, sol: conSol }) });
    });
    if (!conSol) blocks.push({ newPage: true, html: `<h3>Clave de respuestas</h3><table class="pt clave"><tbody>${chunk(lista, 10).map((fila, f) =>
      `<tr>${fila.map((x, j) => `<th>${f * 10 + j + 1}</th>`).join('')}</tr><tr>${fila.map(x => `<td>${x.q.clave}</td>`).join('')}</tr>`).join('')}</tbody></table>` });
    await PDFX.build(blocks, { title: titulo, filename: `preguntas_por_probabilidad_${sel}.pdf` });
  }

  // ---------- 6. práctica en línea con las preguntas falladas
  let PRACT = null;
  function abrirPractica(lista, titulo) {
    if (!lista.length) return;
    PRACT = { lista, titulo, resp: {}, calificado: false };
    renderPractica();
    $('#practica').classList.remove('hidden'); $('#practica').scrollIntoView({ behavior: 'smooth' });
  }
  function renderPractica() {
    const box = $('#practica'), P = PRACT, R = reglas();
    let pts = 0, c = 0, i = 0, b = 0;
    if (P.calificado) P.lista.forEach((x, n) => { const r = P.resp[n]; if (!r) { b++; pts += R.B; } else if (r === x.q.clave) { c++; pts += R.C; } else { i++; pts += R.I; } });
    box.innerHTML = `<div class="row between"><h2>${esc(P.titulo)}</h2><button class="sec" data-pact="cerrar">Cerrar</button></div>
      <p class="nota">${P.lista.length} preguntas. Elija una alternativa en cada una y pulse «Calificar». Las preguntas en blanco no descuentan.</p>
      ${P.calificado ? `<div class="calc">Resultado: <b>${c}</b> correctas, <b>${i}</b> incorrectas, <b>${b}</b> en blanco · Puntaje: <b>${fmt(pts)}</b> de ${P.lista.length * R.C}.</div>` : ''}
      ${P.lista.map((x, n) => {
        const r = P.resp[n], q = x.q, est = !P.calificado ? '' : !r ? 'blanco' : r === q.clave ? 'correcta' : 'incorrecta';
        return `<div class="pr-q ${est}"><div class="meta">${n + 1}. ${esc(q.curso)} · ${esc(q.tema)} · Examen ${x.ex}, preg. ${q.n}</div>
          <div class="enun">${md(q.enun)}</div>${q.fig ? `<img src="${q.fig}" alt="">` : ''}
          <div class="pr-ops">${q.ops.map((o, j) => `<label class="${P.calificado && L[j] === q.clave ? 'k' : P.calificado && r === L[j] ? 'm' : ''}">
            <input type="radio" name="pr${n}" value="${L[j]}" ${r === L[j] ? 'checked' : ''} ${P.calificado ? 'disabled' : ''}> ${L[j]}) ${md(o)}</label>`).join('')}</div>
          ${P.calificado ? `<div class="pr-sol"><span class="est ${est}">${est}</span> Clave: <b>${q.clave}</b><ol>${q.sol.map(s => `<li>${md(s)}</li>`).join('')}</ol></div>` : ''}
        </div>`;
      }).join('')}
      <div class="row">${P.calificado ? '<button data-pact="otra">↺ Intentar de nuevo (orden aleatorio)</button>' : '<button data-pact="calificar">Calificar</button>'}
        <button class="sec" data-pact="pdf">📝 Descargar como PDF</button></div>`;
  }
  $('#practica').addEventListener('change', e => { const m = /^pr(\d+)$/.exec(e.target.name || ''); if (m) PRACT.resp[+m[1]] = e.target.value; });
  $('#practica').addEventListener('click', e => {
    const b = e.target.closest('button[data-pact]'); if (!b) return;
    const a = b.dataset.pact;
    if (a === 'cerrar') { $('#practica').classList.add('hidden'); return; }
    if (a === 'calificar') { PRACT.calificado = true; renderPractica(); $('#practica').scrollIntoView({ behavior: 'smooth' }); return; }
    if (a === 'otra') { PRACT.lista.sort(() => Math.random() - 0.5); PRACT.resp = {}; PRACT.calificado = false; renderPractica(); return; }
    if (a === 'pdf') pdfRefuerzo(PRACT.lista, PRACT.titulo, `${slug(PRACT.titulo)}.pdf`);
  });

  // ---------- 7. acciones generales
  ['#ptC', '#ptI', '#ptB', '#rMult', '#rDebil'].forEach(s => $(s).addEventListener('change', () => { RES.forEach(renderDetalle); renderResumen(); }));
  $('#limpiar').addEventListener('click', () => { RES.length = 0; $('#detalle').innerHTML = ''; $('#cola').innerHTML = ''; $('#practica').classList.add('hidden'); renderResumen(); });
  $('#pdfGrupo').addEventListener('click', pdfGrupo);
  $('#refGrupo').addEventListener('click', () => pdfRefuerzo(refuerzoGrupo(), 'Examen de refuerzo del grupo', 'refuerzo_grupo.pdf', true));
  $('#practGrupo').addEventListener('click', () => abrirPractica(refuerzoGrupo(), 'Práctica con los errores del grupo'));
  $('#bancoPdf').addEventListener('click', pdfBanco);
  $('#csv').addEventListener('click', () => {
    const rows = [['alumno', 'codigo', 'archivo', 'examen', 'correctas', 'incorrectas', 'en_blanco', 'anuladas', 'puntaje', 'nota_20', 'por_validar', 'respuestas']];
    RES.forEach(res => { const e = evaluar(res);
      rows.push([res.nombre, res.codigo, res.archivo, res.examen, e.c, e.i, e.b, e.an, e.pts, e.nota.toFixed(2), e.dudas, e.items.map(it => it.marca || '-').join(' ')]); });
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'resultados_simulacro.csv'; a.click();
  });
})();
