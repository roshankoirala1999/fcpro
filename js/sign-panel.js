/* ==========================================================================
   Toolkit Pro — Signatures (Sign PDF, and the Sign section of Edit PDF)
   Draw, type or upload. An uploaded photo of a signature becomes a layer and
   its paper can be taken away, leaving only the ink.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { showToast, detectFileType, isImageType } = FCPro.utils;
  const SIDE = 1400, CELL = 24;
  const STORE = 'tkp_saved_sigs_v1';

  /* ---- Ink from paper --------------------------------------------------------- */

  /**
   * Keeps the ink of a signature photo. The paper's color is estimated all over the
   * picture, so shadows and yellow paper go too; edges stay soft and lose the paper tint.
   * strength 0-100: higher removes more. Returns new pixels and the box around the ink.
   */
  function cutInk({ data, width: w, height: h }, strength = 50) {
    const out = new Uint8ClampedArray(data.length), n = w * h;
    let clear = 0;
    for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 20) clear++;
    if (clear > n / 7 * 0.15) { out.set(data); return { data: out, box: inkBox(out, w, h) }; } // already cut out

    // Paper color in each cell: the middle of its brighter half (or darker, for light ink on dark)
    const cw = Math.ceil(w / CELL), ch = Math.ceil(h / CELL), paper = new Float32Array(cw * ch * 3);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4 * 11) sum += data[i] + data[i + 1] + data[i + 2];
    const dark = sum / (data.length / 44) / 3 < 90;
    const px = [];
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      px.length = 0;
      for (let y = cy * CELL; y < Math.min(h, (cy + 1) * CELL); y += 2) for (let x = cx * CELL; x < Math.min(w, (cx + 1) * CELL); x += 2) { const i = (y * w + x) * 4; px.push([data[i] + data[i + 1] + data[i + 2], data[i], data[i + 1], data[i + 2]]); }
      px.sort((a, b) => a[0] - b[0]);
      const q = px[Math.floor((px.length - 1) * (dark ? 0.2 : 0.8))];
      paper.set([q[1], q[2], q[3]], (cy * cw + cx) * 3);
    }
    // A cell full of ink takes its color from the cells around it
    const smooth = new Float32Array(paper.length);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const near = [];
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const x = cx + i, y = cy + j; if (x >= 0 && y >= 0 && x < cw && y < ch) { const k = (y * cw + x) * 3; near.push([paper[k] + paper[k + 1] + paper[k + 2], k]); } }
      near.sort((a, b) => a[0] - b[0]);
      const k = near[Math.floor((near.length - 1) * (dark ? 0.35 : 0.65))][1];
      smooth.set([paper[k], paper[k + 1], paper[k + 2]], (cy * cw + cx) * 3);
    }
    const back = new Float32Array(3), far = new Float32Array(n);
    const paperAt = (x, y) => {
      const fx = Math.max(0, Math.min(cw - 1, (x + 0.5) / CELL - 0.5)), fy = Math.max(0, Math.min(ch - 1, (y + 0.5) / CELL - 0.5));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(cw - 1, x0 + 1), y1 = Math.min(ch - 1, y0 + 1), u = fx - x0, v = fy - y0;
      for (let c = 0; c < 3; c++) back[c] = (smooth[(y0 * cw + x0) * 3 + c] * (1 - u) + smooth[(y0 * cw + x1) * 3 + c] * u) * (1 - v) + (smooth[(y1 * cw + x0) * 3 + c] * (1 - u) + smooth[(y1 * cw + x1) * 3 + c] * u) * v;
    };
    const hist = new Uint32Array(256);
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
      paperAt(x, y);
      const i = p * 4, side = dark ? -1 : 1, scale = dark ? 255 : Math.max(60, Math.max(back[0], back[1], back[2]));
      const d = Math.max((back[0] - data[i]) * side, (back[1] - data[i + 1]) * side, (back[2] - data[i + 2]) * side, 0) / scale;
      far[p] = d; hist[Math.min(255, d * 255 | 0)]++;
    }
    // Paper grain sits near zero; ink is everything clearly above it
    let seen = 0, grain = 0;
    while (grain < 255 && (seen += hist[grain]) < n * 0.8) grain++;
    let total = 0, all = 0, left = 0, leftSum = 0, best = 0, cut = 60;
    for (let i = 0; i < 256; i++) { total += hist[i]; all += i * hist[i]; }
    for (let i = 0; i < 255; i++) {
      left += hist[i]; leftSum += i * hist[i];
      if (!left || left === total) continue;
      const d = leftSum / left - (all - leftSum) / (total - left), v = left * (total - left) * d * d;
      if (v > best) { best = v; cut = i; }
    }
    const shift = 2 ** ((strength - 50) / 28);
    const low = Math.min(200, Math.max(grain * 1.6 + 6, cut * 0.42) * shift) / 255, high = Math.min(1, low + Math.max(0.06, cut / 255 * 0.6));
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
      const t = (far[p] - low) / (high - low);
      if (t <= 0) continue;
      const a = t >= 1 ? 1 : t * t * (3 - 2 * t), i = p * 4;
      paperAt(x, y);
      for (let c = 0; c < 3; c++) out[i + c] = (data[i + c] - back[c] * (1 - a)) / a;
      out[i + 3] = a * 255;
    }
    dropSpecks(out, w, h);
    return { data: out, box: inkBox(out, w, h) };
  }

  /** Removes dust: marks far smaller than any pen stroke. */
  function dropSpecks(px, w, h) {
    const seen = new Uint8Array(w * h), least = Math.max(8, w * h * 0.00003), queue = new Int32Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || px[s * 4 + 3] < 24) continue;
      let head = 0, tail = 0;
      queue[tail++] = s; seen[s] = 1;
      while (head < tail) {
        const p = queue[head++], x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !seen[q] && px[q * 4 + 3] >= 24) { seen[q] = 1; queue[tail++] = q; }
      }
      if (tail < least) for (let i = 0; i < tail; i++) px[queue[i] * 4 + 3] = 0;
    }
  }
  function inkBox(px, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (x1 < 0) return null;
    const pad = Math.round(Math.max(w, h) * 0.012) + 2;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    return { x: x0, y: y0, w: Math.min(w, x1 + pad + 1) - x0, h: Math.min(h, y1 + pad + 1) - y0 };
  }

  /* ---- Uploaded signatures ------------------------------------------------------- */
  const sources = new Map(); // id -> { pixels, plain, made: { strength: dataUrl } }; kept out of the undo history

  async function open(blob) {
    let image;
    try { image = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { throw new Error('Could not open this image.'); }
    const k = Math.min(1, SIDE / Math.max(image.width, image.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(image.width * k)); c.height = Math.max(1, Math.round(image.height * k));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, c.width, c.height);
    const box = cutInk(ctx.getImageData(0, 0, c.width, c.height)).box || { x: 0, y: 0, w: c.width, h: c.height };
    const pixels = ctx.getImageData(box.x, box.y, box.w, box.h);
    const id = crypto.randomUUID();
    sources.set(id, { pixels, plain: toUrl(pixels.data, pixels), made: {} });
    return id;
  }
  function toUrl(data, { width, height }) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return c.toDataURL('image/png');
  }
  function picture(id, cut, strength) {
    const s = sources.get(id);
    if (!cut) return s.plain;
    return (s.made[strength] = s.made[strength] || toUrl(cutInk(s.pixels, strength).data, s.pixels));
  }

  /** Turns the paper behind a signature layer off or on, or changes how much goes. */
  async function setBackground(controller, layer, { cut, strength = layer.strength ?? 50 }, save = true) {
    let id = layer.sigId;
    if (!sources.has(id)) id = await open(await (await fetch(layer.dataUrl)).blob());
    await controller.replaceImage(layer.id, picture(id, cut, strength), { sigId: id, cut, strength }, save);
  }

  /* ---- The panel ------------------------------------------------------------------- */
  const HTML = `
    <div class="seg-group" style="margin-bottom:11px;">
      <button type="button" class="seg-btn active" data-sigtab="draw">Draw</button>
      <button type="button" class="seg-btn" data-sigtab="type">Type</button>
      <button type="button" class="seg-btn" data-sigtab="upload">Upload</button>
    </div>
    <div id="sig-tab-draw">
      <div class="sig-pad-box" style="margin-bottom:8px;"><canvas id="sig-draw-canvas"></canvas></div>
      <div class="toolbar-strip" style="margin-bottom:10px;">
        <input type="color" id="sig-ink-color" value="#0f172a" aria-label="Ink color" style="width:34px;height:28px;border:1px solid var(--border-light);border-radius:6px;padding:2px;">
        <button type="button" class="btn btn-secondary btn-xs" id="sig-clear">Clear</button>
      </div>
    </div>
    <div id="sig-tab-type" class="hidden">
      <div class="field"><input type="text" class="input" id="sig-type-text" placeholder="Your name" aria-label="Your name"></div>
      <div class="sig-type-preview-box" id="sig-type-preview-wrap" style="margin-bottom:8px;"><img id="sig-type-preview" alt="Signature preview"></div>
      <div class="row-2" style="margin-bottom:10px;">
        <select class="select" id="sig-font" aria-label="Signature font"><option value="Dancing Script">Script</option><option value="Caveat">Hand</option></select>
        <input type="color" class="input" id="sig-type-color" value="#0f172a" aria-label="Signature color" style="padding:3px;height:38px;">
      </div>
      <label class="checkbox-row"><input type="checkbox" id="sig-add-date"><span>Include date</span></label>
    </div>
    <div id="sig-tab-upload" class="hidden">
      <div class="field"><input type="file" class="input" id="sig-upload-input" accept="image/*" aria-label="Signature image"></div>
      <label class="checkbox-row" style="margin-bottom:10px;"><input type="checkbox" id="sig-cut" checked><span>Remove background</span></label>
    </div>
    <button type="button" class="btn btn-secondary btn-block" id="sig-place" style="margin-bottom:10px;">+ Place Signature</button>
    <div id="sig-saved-wrap" class="field hidden">
      <span class="field-label">Saved Signatures</span>
      <div class="sig-saved-grid" id="sig-saved-grid"></div>
    </div>`;

  /** Fills `box` with the signature tools. getController gives the editor once a PDF is open. */
  function mount(box, getController) {
    const V = FCPro.visualEditor, q = s => box.querySelector(s);
    box.innerHTML = HTML;
    let tab = 'draw', uploaded = null, pad = null;

    const saved = () => { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (_) { return []; } };
    const store = list => { try { localStorage.setItem(STORE, JSON.stringify(list.slice(0, 3))); } catch (_) { /* storage full or off */ } showSaved(); };
    const place = (url, extra = {}) => {
      const c = getController();
      if (!c) { showToast('Upload a PDF first.', 'warning'); return; }
      c.placeImageCenter(url, 0.28, { sig: true, opacity: 1, ...extra });
    };
    function showSaved() {
      const list = saved();
      q('#sig-saved-wrap').classList.toggle('hidden', !list.length);
      q('#sig-saved-grid').replaceChildren(...list.map((url, i) => {
        const item = document.createElement('div'), img = document.createElement('img'), del = document.createElement('button');
        item.className = 'sig-saved-item';
        img.src = url; img.alt = 'Saved signature';
        del.type = 'button'; del.className = 'sig-saved-del'; del.title = 'Remove'; del.textContent = '✕';
        item.append(img, del);
        item.addEventListener('click', e => { if (e.target !== del) place(url); });
        del.addEventListener('click', () => store(saved().filter((_, k) => k !== i)));
        return item;
      }));
    }
    const typed = text => V.renderTypedSignatureDataUrl(text, { font: q('#sig-font').value, color: q('#sig-type-color').value, dateLine: q('#sig-add-date').checked ? new Date().toLocaleDateString() : '' });
    const preview = () => { q('#sig-type-preview').src = typed(q('#sig-type-text').value || 'Your Name'); };

    /** The pad takes its size from the screen, so it starts when it can be seen. */
    function show() { if (!pad && q('#sig-draw-canvas').getBoundingClientRect().width) { pad = V.initSignaturePad(q('#sig-draw-canvas')); pad.setColor(q('#sig-ink-color').value); } }
    q('#sig-ink-color').addEventListener('input', e => pad?.setColor(e.target.value));
    q('#sig-clear').addEventListener('click', () => pad?.clear());
    ['#sig-type-text', '#sig-font', '#sig-type-color', '#sig-add-date'].forEach(s => q(s).addEventListener('input', preview));
    box.querySelectorAll('[data-sigtab]').forEach(btn => btn.addEventListener('click', () => {
      tab = btn.dataset.sigtab;
      box.querySelectorAll('[data-sigtab]').forEach(b => b.classList.toggle('active', b === btn));
      ['draw', 'type', 'upload'].forEach(t => q(`#sig-tab-${t}`).classList.toggle('hidden', t !== tab));
      if (tab === 'type') preview(); else if (tab === 'draw') show();
    }));

    const placeUploaded = () => {
      const cut = q('#sig-cut').checked, url = picture(uploaded, cut, 50);
      store([url, ...saved().filter(x => x !== url)]);
      place(url, { sigId: uploaded, cut, strength: 50 });
    };
    q('#sig-upload-input').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (!isImageType(detectFileType(f))) return showToast('Images only.', 'warning');
      try {
        uploaded = await open(f);
        if (getController()) placeUploaded(); // straight onto the page as a layer
      } catch (err) { uploaded = null; showToast(err.message, 'error'); }
    });
    q('#sig-place').addEventListener('click', () => {
      if (!getController()) return showToast('Upload a PDF first.', 'warning');
      if (tab === 'upload') return uploaded ? placeUploaded() : showToast('Upload an image first.', 'warning');
      if (tab === 'draw' && !pad?.hasInk()) return showToast('Draw your signature.', 'warning');
      const url = tab === 'draw' ? pad.toDataUrl() : typed(q('#sig-type-text').value || 'Signature');
      store([url, ...saved().filter(x => x !== url)]);
      place(url);
    });
    showSaved();
    show();
    return { show, destroy() { pad?.destroy(); } };
  }

  FCPro.signature = { mount, cutInk, setBackground };
})(window);
