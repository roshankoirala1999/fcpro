/* ==========================================================================
   Toolkit Pro — Background Remover & ID photo sheets
   The mask work runs in js/workers/cutout-worker.js; this file is the screen,
   the touch-up brush and the ID photo cropping.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { showToast, detectFileType, isImageType, escapeHtml } = FCPro.utils;
  const ui = FCPro.ui;

  const here = new URL('./', document.currentScript?.src || global.location.href).href;
  const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
  const PREVIEW = 1400;                 // longest side of the picture on screen
  const MAX_PIXELS = 40e6;
  const DPI = 300;
  const SHEET = { w: 1800, h: 1200 };   // 6 × 4 in at 300 DPI

  /* head = chin to top of hair as a share of the photo height; top = space above the hair */
  const PRESETS = {
    passport: { label: 'Passport', size: '35 × 45 mm', w: 413, h: 531, head: 0.74, top: 0.1, cols: 4, rows: 2 },
    auto: { label: 'Auto', size: '25 × 30 mm', w: 295, h: 354, head: 0.72, top: 0.11, cols: 5, rows: 3 },
    two: { label: '2 × 2 in', size: '2 × 2 in', w: 600, h: 600, head: 0.6, top: 0.13, cols: 3, rows: 2 },
    dv: { label: 'US DV', size: '600 × 600 px', w: 600, h: 600, head: 0.6, top: 0.13, maxKB: 240, original: true },
    loksewa: { label: 'Loksewa', size: '350 × 450 px', w: 350, h: 450, head: 0.7, top: 0.1, maxKB: 50 }
  };
  const BLUE = '#2f6fd6';

  /* ---- Pure helpers (also used by the tests) -------------------------------- */

  /** Where each copy sits on the sheet, centred, with even gaps for scissors. */
  function sheetPlaces(preset) {
    const { w, h, cols, rows } = preset;
    const gap = (total, size, n) => Math.min(24, Math.max(0, Math.floor((total - size * n) / (n + 1))));
    const gx = gap(SHEET.w, w, cols), gy = gap(SHEET.h, h, rows);
    const x0 = Math.round((SHEET.w - cols * w - (cols - 1) * gx) / 2), y0 = Math.round((SHEET.h - rows * h - (rows - 1) * gy) / 2);
    return Array.from({ length: cols * rows }, (_, i) => ({ x: x0 + (i % cols) * (w + gx), y: y0 + Math.floor(i / cols) * (h + gy) }));
  }

  /** Writes the print size into a JPEG, so 1800 dots print as 6 inches. */
  async function withDpi(blob, dpi = DPI) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const jfif = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 10)) === 'JFIF';
    if (jfif) {
      bytes.set([1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255], 13);
      return new Blob([bytes], { type: 'image/jpeg' });
    }
    const head = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
    return new Blob([head, bytes.subarray(2)], { type: 'image/jpeg' });
  }

  const toBlob = (canvas, type, quality) => new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('This photo is too large for this device.'))), type, quality));

  /** Best-looking JPEG at or under a file size. */
  async function jpegUnder(canvas, maxKB) {
    let blob = await toBlob(canvas, 'image/jpeg', 0.95);
    if (!maxKB || blob.size <= maxKB * 1024 - 64) return withDpi(blob);
    let lo = 0.3, hi = 0.95, best = null;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      blob = await toBlob(canvas, 'image/jpeg', mid);
      if (blob.size <= maxKB * 1024 - 64) { best = blob; lo = mid; } else hi = mid;
    }
    return withDpi(best || await toBlob(canvas, 'image/jpeg', 0.3));
  }

  /**
   * Turns face points (in photo pixels) and the subject mask into a crop:
   * a centre, a scale and an angle. Throws when the photo cannot give a proper one.
   */
  function facePose(points, mask, photo) {
    const p = i => ({ x: points[i].x * photo.w, y: points[i].y * photo.h });
    const eyeA = p(33), eyeB = p(263), chin = p(152), sideA = p(234), sideB = p(454);
    const angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
    const spot = { x: (eyeA.x + eyeB.x) / 2, y: (eyeA.y + eyeB.y) / 2 };
    const faceW = Math.hypot(sideB.x - sideA.x, sideB.y - sideA.y);
    const measure = turn => { // everything along the head's own up direction
      const cos = Math.cos(turn), sin = Math.sin(turn);
      const across = (x, y) => (x - spot.x) * cos + (y - spot.y) * sin, down = (x, y) => -(x - spot.x) * sin + (y - spot.y) * cos;
      const chinY = down(chin.x, chin.y), middle = (across(sideA.x, sideA.y) + across(sideB.x, sideB.y)) / 2;
      let top = down(p(10).x, p(10).y), cut = false;
      const rows = new Map(), step = photo.h / mask.h;
      for (let my = 0; my < mask.h; my++) {
        for (let mx = 0; mx < mask.w; mx++) {
          if (mask.mask[my * mask.w + mx] < 128) continue;
          const x = (mx + 0.5) * photo.w / mask.w, y = (my + 0.5) * photo.h / mask.h;
          const a = across(x, y), d = down(x, y);
          if (d > 0 || Math.abs(a - middle) > faceW * 0.6) continue;
          const row = Math.round(d / step);
          rows.set(row, (rows.get(row) || 0) + 1);
          if (my === 0) cut = true;
        }
      }
      // Climb from the eyes while the head is still there, so things above it do not count
      const wide = faceW * 0.12 / (photo.w / mask.w);
      let row = -1;
      while (rows.get(row) >= wide || rows.get(row - 1) >= wide) row--;
      top = Math.min(top, row * step);
      return { top, chin: chinY, middle, cut };
    };
    return { spot, angle, level: measure(angle), straight: measure(0) };
  }

  /** The crop for one preset: photo pixels per output pixel plus the photo point shown at the centre. */
  function cropFor(pose, preset, photo, adjust = { zoom: 1, dx: 0, dy: 0 }) {
    const turn = preset.original ? 0 : pose.angle, m = preset.original ? pose.straight : pose.level;
    if (m.cut) throw new Error('The top of the head is cut off.');
    const headPx = m.chin - m.top, scale = headPx / (preset.head * preset.h) / adjust.zoom;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const a = m.middle - adjust.dx * scale;
    const d = (m.top + m.chin) / 2 + (0.5 - preset.top - preset.head / 2) * preset.h * scale - adjust.dy * scale;
    const crop = { turn, scale, x: pose.spot.x + a * cos - d * sin, y: pose.spot.y + a * sin + d * cos };
    const corner = (u, v) => { const s = u * preset.w * scale / 2, t = v * preset.h * scale / 2; return { x: crop.x + s * cos - t * sin, y: crop.y + s * sin + t * cos }; };
    const corners = [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)];
    const slack = photo.h * 0.01;
    // New backgrounds can fill the sides, but never the shoulders
    crop.short = corners.slice(2).some(c => c.y > photo.h + slack) || (preset.original && corners.some(c => c.x < -slack || c.y < -slack || c.x > photo.w + slack));
    crop.blurry = scale < 0.4;
    return crop;
  }

  FCPro.cutout = { PRESETS, SHEET, sheetPlaces, withDpi, jpegUnder, facePose, cropFor };

  /* ---- Worker --------------------------------------------------------------- */
  let worker = null, seq = 0;
  const jobs = new Map();
  function call(message, transfer = [], onProgress) {
    if (!worker) {
      try { worker = new Worker(`${here}workers/cutout-worker.js`); } catch (_) { return Promise.reject(new Error('Open this page over http or https.')); }
      worker.onmessage = ({ data }) => {
        const job = jobs.get(data.id);
        if (!job) return;
        if (data.progress !== undefined) return job.onProgress?.(data.progress);
        jobs.delete(data.id);
        if (data.error) job.reject(new Error(data.error)); else job.resolve(data.result);
      };
      worker.onerror = () => { jobs.forEach(j => j.reject(new Error('Could not start. Check your connection.'))); jobs.clear(); worker = null; };
    }
    return new Promise((resolve, reject) => {
      const id = ++seq;
      jobs.set(id, { resolve, reject, onProgress });
      worker.postMessage({ ...message, id }, transfer);
    });
  }
  const stopWorker = () => { worker?.terminate(); worker = null; jobs.clear(); };

  let landmarker = null;
  async function findFace(canvas) {
    landmarker = landmarker || (async () => {
      const { FaceLandmarker, FilesetResolver } = await import(`${VISION}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
      return FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('../models/face-landmarker.task', here).href, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 2 });
    })();
    landmarker.catch(() => { landmarker = null; });
    return (await landmarker).detect(canvas).faceLandmarks;
  }

  async function hdReady() {
    try { return Boolean((await navigator.gpu?.requestAdapter())?.features.has('shader-f16')); } catch (_) { return false; }
  }

  /* ---- Screen ------------------------------------------------------------------ */
  function mountCutout(root, { initialFiles = [], onChainTool }) {
    let photo = null;          // { file, image, w, h, view:{w,h}, original, mask }
    let cut = null;            // on-screen cut-out before brush strokes
    let tab = 'cut', back = 'none', color = '#f1f5f9', backImage = null, softness = 50;
    let brush = null, strokes = [], brushSize = 40, model = 'fast', busy = false, alive = true, run = 0;
    let preset = 'passport', pose = null, adjust = { zoom: 1, dx: 0, dy: 0 }, idBack = 'white';

    root.innerHTML = `
      <div class="fin-top-bar">
        <div class="fin-nav-pills" role="tablist">
          <button type="button" class="fin-nav-item active" data-ctab="cut">Cutout</button>
          <button type="button" class="fin-nav-item" data-ctab="id">ID Photo</button>
        </div>
      </div>
      <div class="workspace-layout">
        <div class="ws-main-card" id="co-main"></div>
        <div class="ws-panel-card">
          <div data-section="cut">
            <div class="field"><span class="field-label">Background</span>
              <div class="quick-chips">${[['none', 'Transparent'], ['white', 'White'], ['blue', 'Blue'], ['custom', 'Custom'], ['image', 'Image']].map(([id, l]) => `<button type="button" class="qchip ${id === back ? 'active' : ''}" data-cback="${id}">${l}</button>`).join('')}</div>
              <input type="color" class="input qr-color co-color hidden" id="co-color" value="${color}" aria-label="Background color">
              <input type="file" class="sr-only" id="co-image" accept="image/*" aria-label="Background image"></div>
            <div class="field"><label class="field-label" for="co-soft"><span>Edge softness</span><span class="range-value" id="co-soft-v">50</span></label><input type="range" class="range" id="co-soft" min="0" max="100" value="50"></div>
            <div class="field"><span class="field-label">Brush</span>
              <div class="seg-group">
                <button type="button" class="seg-btn active" data-cbrush="">Off</button><button type="button" class="seg-btn" data-cbrush="erase">Erase</button><button type="button" class="seg-btn" data-cbrush="restore">Restore</button>
              </div>
              <div id="co-brush" class="co-brush hidden">
                <input type="range" class="range" id="co-size" min="6" max="160" value="40" aria-label="Brush size">
                <button type="button" class="btn btn-secondary btn-xs" id="co-undo" disabled>Undo</button>
              </div></div>
            <details class="tool-settings hidden" id="co-settings"><summary>⚙ Settings</summary>
              <div class="tool-settings-body"><div class="field"><span class="field-label">Quality</span>
                <div class="seg-group"><button type="button" class="seg-btn active" data-cmodel="fast">Fast</button><button type="button" class="seg-btn" data-cmodel="hd">HD</button></div></div></div>
            </details>
            <div class="row-2">
              <button type="button" class="btn btn-primary" data-cdl="png" disabled>PNG</button>
              <button type="button" class="btn btn-primary" data-cdl="jpg" disabled>JPG</button>
            </div>
          </div>
          <div data-section="id" class="hidden">
            <div class="field"><span class="field-label">Size</span>
              <div class="quick-chips">${Object.entries(PRESETS).map(([id, p]) => `<button type="button" class="qchip ${id === preset ? 'active' : ''}" data-csize="${id}">${p.label}</button>`).join('')}</div></div>
            <div class="field" id="co-idback"><span class="field-label">Background</span>
              <div class="seg-group">${[['white', 'White'], ['blue', 'Blue'], ['original', 'Original']].map(([id, l]) => `<button type="button" class="seg-btn ${id === idBack ? 'active' : ''}" data-cidback="${id}">${l}</button>`).join('')}</div></div>
            <div class="field"><label class="field-label" for="co-zoom"><span>Zoom</span><span class="range-value" id="co-zoom-v">100%</span></label><input type="range" class="range" id="co-zoom" min="80" max="130" value="100"></div>
            <div class="row-2">
              <button type="button" class="btn btn-primary" data-cid="jpg" disabled>JPG</button>
              <button type="button" class="btn btn-primary" data-cid="pdf" disabled>PDF</button>
            </div>
          </div>
        </div>
      </div>
      <div id="co-results"></div>
    `;
    const q = sel => root.querySelector(sel);
    const all = sel => root.querySelectorAll(sel);
    const main = q('#co-main');

    const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; return [c, ctx]; };
    const paintColor = id => (id === 'white' ? '#ffffff' : id === 'blue' ? BLUE : color);

    /* Brush strokes are kept as shares of the photo, so they replay at any size */
    function applyStroke(ctx, stroke, W, H) {
      const trace = c => {
        c.lineCap = c.lineJoin = 'round';
        c.lineWidth = stroke.size * W;
        c.filter = `blur(${Math.max(0.5, stroke.size * W * 0.04)}px)`;
        c.beginPath();
        stroke.points.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H)));
        if (stroke.points.length === 1) c.lineTo(stroke.points[0][0] * W + 0.01, stroke.points[0][1] * H);
        c.stroke();
        c.filter = 'none';
      };
      if (stroke.mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        trace(ctx);
      } else {
        const [layer, lx] = makeCanvas(W, H);
        trace(lx);
        lx.globalCompositeOperation = 'source-in';
        lx.drawImage(photo.image, 0, 0, W, H);
        ctx.drawImage(layer, 0, 0);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const touched = (base, W, H) => {
      const [c, ctx] = makeCanvas(W, H);
      ctx.drawImage(base, 0, 0, W, H);
      strokes.forEach(s => applyStroke(ctx, s, W, H));
      return c;
    };

    function paintBack(ctx, W, H, id) {
      if (id === 'none') return;
      if (id === 'image' && backImage) {
        const k = Math.max(W / backImage.width, H / backImage.height), w = backImage.width * k, h = backImage.height * k;
        ctx.drawImage(backImage, (W - w) / 2, (H - h) / 2, w, h);
      } else if (id !== 'image') { ctx.fillStyle = paintColor(id); ctx.fillRect(0, 0, W, H); }
    }

    /* ---- Opening a photo ---- */
    function reset() {
      run++;
      photo = cut = pose = null; strokes = []; busy = false;
      q('#co-results').innerHTML = '';
      ui.renderDropZone(main, { title: 'Drop a photo', desc: 'JPG · PNG · WEBP', accept: 'image/*', id: 'co-drop' }, files => openFile(files[0]));
      enable();
    }
    function enable() {
      const on = Boolean(cut) && !busy;
      all('[data-cdl]').forEach(b => { b.disabled = !on; });
      all('[data-cid]').forEach(b => { b.disabled = !on || !pose || Boolean(pose.error); });
      q('#co-undo').disabled = !strokes.length;
    }

    async function openFile(file) {
      if (!file) return;
      if (!isImageType(detectFileType(file))) return showToast('Images only.', 'warning');
      reset();
      const mine = run;
      try {
        let image;
        try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { throw new Error('Could not open this image.'); }
        if (image.width * image.height > MAX_PIXELS) {
          const k = Math.sqrt(MAX_PIXELS / (image.width * image.height));
          image = await createImageBitmap(image, { resizeWidth: Math.floor(image.width * k), resizeHeight: Math.floor(image.height * k), resizeQuality: 'high' });
        }
        if (mine !== run) return;
        const k = Math.min(1, PREVIEW / Math.max(image.width, image.height));
        const view = { w: Math.max(1, Math.round(image.width * k)), h: Math.max(1, Math.round(image.height * k)) };
        const [original, ctx] = makeCanvas(view.w, view.h);
        ctx.drawImage(image, 0, 0, view.w, view.h);
        photo = { file, image, w: image.width, h: image.height, view, original };
        await compute();
      } catch (err) { if (mine === run) { reset(); showToast(err.message, 'error'); } }
    }

    async function compute() {
      const mine = ++run;
      busy = true; enable();
      const progress = ui.createProgressTracker(main);
      progress.update(0, 1, 'Loading model');
      const send = await createImageBitmap(photo.image);
      const mask = await call({ task: 'open', model, image: send }, [send], p => { if (mine === run) progress.update(p, 1, p >= 1 ? 'Removing background' : 'Loading model'); });
      if (mine !== run || !alive) return;
      photo.mask = mask;
      pose = null;
      await rerender();
      if (mine !== run || !alive) return;
      busy = false;
      await show();
    }
    const rerender = async () => { cut = await call({ task: 'render', w: photo.view.w, h: photo.view.h, softness }); };

    /* ---- Cutout tab ---- */
    let layer = null; // cut-out with strokes, at preview size
    const bar = () => `<div class="file-pill-bar"><div class="toolbar-group"><strong>${escapeHtml(photo.file.name)}</strong></div>
      <div class="toolbar-group"><label class="btn btn-secondary btn-xs" for="co-new">Replace</label><input type="file" class="sr-only" id="co-new" accept="image/*"><button type="button" class="btn btn-secondary btn-xs" id="co-clear">Clear</button></div></div>`;
    const bindBar = () => {
      q('#co-new').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; openFile(f); });
      q('#co-clear').addEventListener('click', reset);
    };

    async function show() {
      if (!photo || busy) return;
      if (tab === 'id') return showId();
      main.innerHTML = `${bar()}
        <div class="compare-box"><div class="compare-inner co-inner">
          <div id="co-before"></div>
          <div class="compare-after-wrap co-after" id="co-after"></div>
          <div class="compare-handle" id="co-handle"></div>
          <span class="compare-label left">Before</span><span class="compare-label right">After</span>
          <input type="range" class="compare-range" id="co-slider" min="0" max="100" value="50" aria-label="Compare">
          <div class="co-paint hidden" id="co-paint"><div class="co-cursor hidden" id="co-cursor"></div></div>
        </div></div>`;
      bindBar();
      q('#co-before').append(photo.original);
      const [c] = makeCanvas(photo.view.w, photo.view.h);
      c.id = 'co-canvas';
      q('#co-after').append(c);
      q('#co-slider').addEventListener('input', e => split(e.target.value));
      layer = touched(cut, photo.view.w, photo.view.h);
      paint();
      bindBrush();
      setBrush(brush);
      enable();
    }
    const split = v => { q('#co-after').style.clipPath = `inset(0 0 0 ${v}%)`; q('#co-handle').style.left = `${v}%`; };
    function paint() {
      const c = q('#co-canvas');
      if (!c || !layer) return;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      paintBack(ctx, c.width, c.height, back);
      ctx.drawImage(layer, 0, 0);
      q('#co-after').classList.toggle('co-checks', back === 'none' || (back === 'image' && !backImage));
    }

    function setBrush(mode) {
      brush = mode || null;
      all('[data-cbrush]').forEach(b => b.classList.toggle('active', b.dataset.cbrush === (brush || '')));
      q('#co-brush').classList.toggle('hidden', !brush);
      if (!q('#co-paint')) return;
      q('#co-paint').classList.toggle('hidden', !brush);
      q('#co-slider').classList.toggle('hidden', Boolean(brush));
      q('#co-handle').classList.toggle('hidden', Boolean(brush));
      all('.compare-label').forEach(l => l.classList.toggle('hidden', Boolean(brush)));
      split(brush ? 0 : q('#co-slider').value);
    }
    function bindBrush() {
      const pad = q('#co-paint'), cursor = q('#co-cursor');
      let stroke = null, before = null, queued = false;
      const spot = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width]; };
      const follow = e => {
        const [x, y] = spot(e);
        cursor.classList.remove('hidden');
        Object.assign(cursor.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${brushSize}px`, height: `${brushSize}px` });
      };
      const redraw = () => {
        queued = false;
        if (!stroke) return;
        const ctx = layer.getContext('2d');
        ctx.clearRect(0, 0, layer.width, layer.height);
        ctx.drawImage(before, 0, 0);
        applyStroke(ctx, stroke, layer.width, layer.height);
        paint();
      };
      pad.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.preventDefault();
        pad.setPointerCapture(e.pointerId);
        const [x, y, w] = spot(e);
        stroke = { mode: brush, size: brushSize / w, points: [[x, y]] };
        const [copy, cx] = makeCanvas(layer.width, layer.height);
        cx.drawImage(layer, 0, 0);
        before = copy;
        follow(e); redraw();
      });
      pad.addEventListener('pointermove', e => {
        follow(e);
        if (!stroke) return;
        const [x, y] = spot(e);
        stroke.points.push([x, y]);
        if (!queued) { queued = true; requestAnimationFrame(redraw); }
      });
      const finish = () => { if (!stroke) return; redraw(); strokes.push(stroke); stroke = before = null; enable(); };
      pad.addEventListener('pointerup', finish);
      pad.addEventListener('pointercancel', finish);
      pad.addEventListener('pointerleave', () => { if (!stroke) cursor.classList.add('hidden'); });
    }

    /** Full-size cut-out with the same softness and brush strokes. */
    async function fullCut() {
      const base = await call({ task: 'render', w: photo.w, h: photo.h, softness });
      const c = touched(base, photo.w, photo.h);
      base.close?.();
      return c;
    }
    const working = async (button, job) => {
      const label = button.textContent;
      busy = true; enable(); button.innerHTML = '<span class="spinner"></span>';
      try { await job(); } catch (err) { showToast(err.message || 'Could not save.', 'error'); }
      button.textContent = label; busy = false; enable();
    };
    all('[data-cdl]').forEach(b => b.addEventListener('click', () => working(b, async () => {
      const ext = b.dataset.cdl, layerFull = await fullCut();
      const [out, ctx] = makeCanvas(photo.w, photo.h);
      paintBack(ctx, photo.w, photo.h, ext === 'jpg' && back === 'none' ? 'white' : back);
      ctx.drawImage(layerFull, 0, 0);
      const blob = await toBlob(out, ext === 'png' ? 'image/png' : 'image/jpeg', 0.95);
      ui.renderResultsCenter(q('#co-results'), { headline: 'Cutout', outputs: [{ originalName: photo.file.name, ext, blob, note: `${photo.w} × ${photo.h}` }], defaultSuffix: '_cutout', onChainTool });
    })));

    /* ---- ID photo tab ---- */
    async function showId() {
      const p = PRESETS[preset];
      q('#co-idback').classList.toggle('hidden', Boolean(p.original));
      if (!photo || busy) return;
      if (!pose) {
        busy = true; enable();
        const mine = run;
        ui.createProgressTracker(main).update(1, 2, 'Finding face');
        try {
          const faces = await findFace(photo.original);
          if (!faces.length) throw new Error('No face found.');
          if (faces.length > 1) throw new Error('More than one face found.');
          pose = facePose(faces[0], photo.mask, photo);
        } catch (err) { pose = { error: /fetch|import|load/i.test(err.message) ? 'Could not load. Check your connection.' : err.message }; }
        if (mine !== run || !alive) return;
        busy = false;
        if (tab !== 'id') return show();
      }
      main.innerHTML = `${bar()}<div class="qr-error hidden" id="co-iderr" role="alert"></div>
        <div class="co-id"><figure><div id="co-one"></div><figcaption>${p.size}</figcaption></figure>
        ${p.cols ? `<figure class="co-sheet"><div id="co-sheet"></div><figcaption>4 × 6 in · ${p.cols * p.rows}</figcaption></figure>` : ''}</div>`;
      bindBar();
      const one = document.createElement('canvas');
      one.id = 'co-one-canvas';
      one.width = p.w; one.height = p.h;
      q('#co-one').append(one);
      if (p.cols) { const s = document.createElement('canvas'); s.width = SHEET.w; s.height = SHEET.h; s.id = 'co-sheet-canvas'; q('#co-sheet').append(s); }
      let last = null;
      one.addEventListener('pointerdown', e => { last = [e.clientX, e.clientY]; one.setPointerCapture(e.pointerId); });
      one.addEventListener('pointermove', e => {
        if (!last) return;
        const k = p.w / one.getBoundingClientRect().width;
        adjust.dx += (e.clientX - last[0]) * k; adjust.dy += (e.clientY - last[1]) * k;
        last = [e.clientX, e.clientY];
        requestAnimationFrame(drawId);
      });
      ['pointerup', 'pointercancel'].forEach(t => one.addEventListener(t, () => { last = null; }));
      layer = touched(cut, photo.view.w, photo.view.h);
      drawId();
    }

    /** Draws one ID photo from a cut-out (or the untouched photo) of any size. */
    function drawPhoto(canvas, source, crop, p, scaleOfSource) {
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const plain = p.original || idBack === 'original';
      ctx.fillStyle = plain ? '#ffffff' : paintColor(idBack);
      ctx.fillRect(0, 0, p.w, p.h);
      const put = (img, k) => {
        ctx.setTransform(1, 0, 0, 1, p.w / 2, p.h / 2);
        ctx.rotate(-crop.turn);
        ctx.scale(k / crop.scale, k / crop.scale);
        ctx.drawImage(img, -crop.x / k, -crop.y / k);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      put(source, scaleOfSource);
    }
    function drawSheet(canvas, one, p) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, SHEET.w, SHEET.h);
      ctx.strokeStyle = '#b8bec8';
      ctx.lineWidth = 1;
      const places = sheetPlaces(p);
      places.forEach(({ x, y }) => ctx.drawImage(one, x, y, p.w, p.h));
      places.forEach(({ x, y }) => ctx.strokeRect(x - 0.5, y - 0.5, p.w + 1, p.h + 1)); // cut line, just outside the photo
    }

    function drawId() {
      const p = PRESETS[preset], one = q('#co-one-canvas');
      if (!one || !pose) return;
      let problem = pose.error || '', usable = !problem;
      if (!problem) {
        try {
          const crop = cropFor(pose, p, photo, adjust), plain = p.original || idBack === 'original';
          drawPhoto(one, plain ? photo.original : layer, crop, p, photo.w / photo.view.w);
          if (p.cols) drawSheet(q('#co-sheet-canvas'), one, p);
          if (crop.short) { problem = 'Too close. Use a photo with more space around.'; usable = false; }
          else if (crop.blurry) problem = 'This photo is too small.';
        } catch (err) { problem = err.message; usable = false; }
      }
      q('#co-iderr').textContent = problem;
      q('#co-iderr').classList.toggle('hidden', !problem);
      q('.co-id').classList.toggle('hidden', Boolean(pose.error));
      enable();
      if (!usable) all('[data-cid]').forEach(b => { b.disabled = true; });
    }

    /** Shrinks in halves first, so a 12-megapixel face stays sharp at 413 pixels. */
    function shrinkFor(source, scale) {
      let k = 1, img = source;
      while (scale / k > 2) {
        const [c, ctx] = makeCanvas(Math.ceil(img.width / 2), Math.ceil(img.height / 2));
        ctx.drawImage(img, 0, 0, img.width / 2, img.height / 2);
        img = c; k *= 2;
      }
      return [img, k];
    }
    all('[data-cid]').forEach(b => b.addEventListener('click', () => working(b, async () => {
      const p = PRESETS[preset], crop = cropFor(pose, p, photo, adjust), plain = p.original || idBack === 'original';
      const [source, k] = shrinkFor(plain ? photo.image : await fullCut(), crop.scale);
      const [one] = makeCanvas(p.w, p.h);
      drawPhoto(one, source, crop, p, k);
      const outputs = [], name = `${preset === 'two' ? '2x2' : preset}-photo`;
      const photoJpg = await jpegUnder(one, p.maxKB);
      let sheet = null;
      if (p.cols) { sheet = makeCanvas(SHEET.w, SHEET.h)[0]; drawSheet(sheet, one, p); }
      if (b.dataset.cid === 'jpg') {
        if (sheet) outputs.push({ originalName: `${name}-sheet.jpg`, ext: 'jpg', blob: await jpegUnder(sheet), note: '4 × 6 in' });
        outputs.push({ originalName: `${name}.jpg`, ext: 'jpg', blob: photoJpg, note: p.size });
      } else {
        const doc = await global.PDFLib.PDFDocument.create();
        const [w, h] = (sheet ? [SHEET.w, SHEET.h] : [p.w, p.h]).map(v => v * 72 / DPI);
        const image = await doc.embedJpg(await (sheet ? await jpegUnder(sheet) : photoJpg).arrayBuffer());
        doc.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
        outputs.push({ originalName: `${name}${sheet ? '-sheet' : ''}.pdf`, ext: 'pdf', blob: new Blob([await doc.save()], { type: 'application/pdf' }), note: sheet ? '4 × 6 in' : p.size });
      }
      ui.renderResultsCenter(q('#co-results'), { headline: 'ID Photo', outputs, onChainTool });
    })));

    /* ---- Controls ---- */
    const pick = (name, apply) => all(`[data-${name}]`).forEach(b => b.addEventListener('click', () => apply(b.dataset[name], () => all(`[data-${name}]`).forEach(x => x.classList.toggle('active', x === b)))));
    pick('ctab', id => {
      tab = id;
      all('[data-ctab]').forEach(b => b.classList.toggle('active', b.dataset.ctab === id));
      q('.fin-nav-pills').classList.toggle('rd-active', id === 'id');
      all('[data-section]').forEach(s => s.classList.toggle('hidden', s.dataset.section !== id));
      q('#co-results').innerHTML = '';
      show();
    });
    pick('cback', (id, mark) => {
      if (id === 'image') return q('#co-image').click();
      back = id; mark();
      q('#co-color').classList.toggle('hidden', id !== 'custom');
      paint();
    });
    q('#co-image').addEventListener('change', async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try { backImage = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { return showToast('Could not open this image.', 'error'); }
      back = 'image';
      all('[data-cback]').forEach(b => b.classList.toggle('active', b.dataset.cback === 'image'));
      q('#co-color').classList.add('hidden');
      paint();
    });
    q('#co-color').addEventListener('input', e => { color = e.target.value; paint(); });
    pick('cbrush', id => setBrush(id));
    q('#co-size').addEventListener('input', e => { brushSize = Number(e.target.value); });
    q('#co-undo').addEventListener('click', () => { strokes.pop(); layer = touched(cut, photo.view.w, photo.view.h); paint(); enable(); });
    let softTimer = 0;
    q('#co-soft').addEventListener('input', e => {
      softness = Number(e.target.value);
      q('#co-soft-v').textContent = softness;
      clearTimeout(softTimer);
      softTimer = setTimeout(async () => {
        if (!photo || busy || !cut) return;
        await rerender();
        if (!photo || !cut) return;
        layer = touched(cut, photo.view.w, photo.view.h);
        paint();
      }, 80);
    });
    pick('cmodel', async (id, mark) => {
      if (busy || id === model) return;
      const previous = model;
      model = id; mark();
      if (!photo) return;
      try { await compute(); } catch (err) {
        showToast(err.message, 'error');
        model = previous;
        all('[data-cmodel]').forEach(b => b.classList.toggle('active', b.dataset.cmodel === previous));
        busy = false;
        if (cut) show(); else reset();
      }
    });
    pick('csize', (id, mark) => { preset = id; mark(); resetAdjust(); showId(); });
    pick('cidback', (id, mark) => { idBack = id; mark(); drawId(); });
    const resetAdjust = () => { adjust = { zoom: 1, dx: 0, dy: 0 }; q('#co-zoom').value = 100; q('#co-zoom-v').textContent = '100%'; };
    q('#co-zoom').addEventListener('input', e => { adjust.zoom = e.target.value / 100; q('#co-zoom-v').textContent = `${e.target.value}%`; drawId(); });

    hdReady().then(ok => { if (ok && alive) q('#co-settings').classList.remove('hidden'); });
    reset();
    if (initialFiles.length) openFile(initialFiles[0]);
    return () => { alive = false; run++; stopWorker(); };
  }

  FCPro.extraTools = { ...(FCPro.extraTools || {}), 'background-remover': mountCutout };
})(window);
