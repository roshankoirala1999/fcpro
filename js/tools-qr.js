/* ==========================================================================
   Toolkit Pro — QR Studio (Create & Scan)
   Codes come from Nayuki's generator (js/vendor/qrcodegen.js, MIT).
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, showToast, detectFileType, isImageType, hexToRgb01 } = FCPro.utils;
  const ui = FCPro.ui;

  const ZXING_WASM = 'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/reader/zxing_reader.wasm';
  const QUIET = 4; // blank border the standard asks for, in modules
  const LOGO_START = 0.2, LOGO_STEP = 0.03, LOGO_MIN = 0.08;
  const CHECK_SIZES = [220, 480, 1024];
  const MIN_CONTRAST = 3;

  /* ---- What each type writes into the code --------------------------------- */
  const wifiEscape = s => String(s).replace(/([\\;,:"])/g, '\\$1');
  const vcardEscape = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const digits = s => String(s).replace(/[^\d]/g, '');

  const TYPES = {
    link: { label: 'Link', fields: [['url', 'Link', 'url']], build: v => (!v.url ? '' : /^[a-z][a-z\d+.-]*:/i.test(v.url) ? v.url : `https://${v.url}`) },
    text: { label: 'Text', fields: [['text', 'Text', 'textarea']], build: v => v.text },
    wifi: {
      label: 'Wi-Fi', fields: [['ssid', 'Network name'], ['password', 'Password'], ['security', 'Security', ['WPA', 'WEP', 'None']], ['hidden', 'Hidden network', 'checkbox']],
      build: v => (!v.ssid ? '' : `WIFI:T:${v.security === 'None' ? 'nopass' : v.security};S:${wifiEscape(v.ssid)};${v.security === 'None' ? '' : `P:${wifiEscape(v.password)};`}${v.hidden ? 'H:true;' : ''};`)
    },
    contact: {
      label: 'Contact', fields: [['name', 'Name'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['company', 'Company'], ['site', 'Website', 'url']],
      build: v => (!v.name ? '' : ['BEGIN:VCARD', 'VERSION:3.0', `N:;${vcardEscape(v.name)};;;`, `FN:${vcardEscape(v.name)}`,
        v.phone && `TEL;TYPE=CELL:${v.phone.replace(/[^\d+]/g, '')}`, v.email && `EMAIL:${v.email}`, v.company && `ORG:${vcardEscape(v.company)}`, v.site && `URL:${v.site}`, 'END:VCARD'].filter(Boolean).join('\n'))
    },
    whatsapp: { label: 'WhatsApp', fields: [['phone', 'Country code + number', 'tel'], ['message', 'Message', 'textarea']], build: v => (!digits(v.phone) ? '' : `https://wa.me/${digits(v.phone)}${v.message ? `?text=${encodeURIComponent(v.message)}` : ''}`) },
    email: {
      label: 'Email', fields: [['to', 'Email', 'email'], ['subject', 'Subject'], ['body', 'Message', 'textarea']],
      build: v => {
        const query = [['subject', v.subject], ['body', v.body]].filter(([, t]) => t).map(([k, t]) => `${k}=${encodeURIComponent(t)}`).join('&');
        return !v.to ? '' : `mailto:${v.to}${query ? `?${query}` : ''}`;
      }
    },
    phone: { label: 'Phone', fields: [['phone', 'Phone', 'tel']], build: v => (!v.phone ? '' : `tel:${v.phone.replace(/[^\d+]/g, '')}`) }
  };

  /* ---- Drawing: one SVG path serves the screen, PNG, SVG and PDF ------------ */
  const roundRect = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  const ring = (x, y, size, r) => { // hollow square, drawn as outer path plus a reversed inner one
    const i = x + 1, j = y + 1, s = size - 2, k = Math.max(0, r - 1);
    const inner = k ? `M${i + k} ${j}a${k} ${k} 0 0 0 ${-k} ${k}v${s - 2 * k}a${k} ${k} 0 0 0 ${k} ${k}h${s - 2 * k}a${k} ${k} 0 0 0 ${k} ${-k}v${2 * k - s}a${k} ${k} 0 0 0 ${-k} ${-k}z` : `M${i} ${j}v${s}h${s}v${-s}z`;
    return (r ? roundRect(x, y, size, size, r) : `M${x} ${y}h${size}v${size}h${-size}z`) + inner;
  };

  /** A square whose corners are round only where nothing touches them, so joined modules stay solid. */
  const softModule = (x, y, top, right, bottom, left) => {
    const r = 0.4, a = top || left ? 0 : r, b = top || right ? 0 : r, c = bottom || right ? 0 : r, e = bottom || left ? 0 : r;
    return `M${x + a} ${y}H${x + 1 - b}${b ? `a${b} ${b} 0 0 1 ${b} ${b}` : ''}V${y + 1 - c}${c ? `a${c} ${c} 0 0 1 ${-c} ${c}` : ''}H${x + e}${e ? `a${e} ${e} 0 0 1 ${-e} ${-e}` : ''}V${y + a}${a ? `a${a} ${a} 0 0 1 ${a} ${-a}` : ''}z`;
  };

  function qrPath(qr, shape, logo) {
    const n = qr.size;
    const hole = logo ? Math.ceil(n * logo.share) + 1 : 0;
    const from = (n - hole) / 2, to = (n + hole) / 2;
    const inFinder = (x, y) => (x < 7 && (y < 7 || y >= n - 7)) || (x >= n - 7 && y < 7);
    const dark = (x, y) => x >= 0 && y >= 0 && x < n && y < n && qr.getModule(x, y);
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!qr.getModule(x, y) || inFinder(x, y)) continue;
        if (hole && x + 1 > from && x < to && y + 1 > from && y < to) continue;
        const X = x + QUIET, Y = y + QUIET;
        d += shape === 'dots' ? roundRect(X + 0.05, Y + 0.05, 0.9, 0.9, 0.45) : shape === 'rounded' ? softModule(X, Y, dark(x, y - 1), dark(x + 1, y), dark(x, y + 1), dark(x - 1, y)) : `M${X} ${Y}h1v1h-1z`;
      }
    }
    for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      const X = x + QUIET, Y = y + QUIET, soft = shape !== 'square';
      d += ring(X, Y, 7, soft ? 2 : 0) + (soft ? roundRect(X + 2, Y + 2, 3, 3, shape === 'dots' ? 1.5 : 0.8) : `M${X + 2} ${Y + 2}h3v3h-3z`);
    }
    return d;
  }

  const logoBox = (total, qrSize, logo) => { // fitted inside a square, keeping its proportions
    const side = qrSize * logo.share, k = side / Math.max(logo.width, logo.height);
    return { x: (total - logo.width * k) / 2, y: (total - logo.height * k) / 2, w: logo.width * k, h: logo.height * k };
  };

  function design(text, opts) {
    const { QrCode } = global.qrcodegen;
    let qr;
    try { qr = QrCode.encodeText(text, opts.logo ? QrCode.Ecc.HIGH : QrCode.Ecc.MEDIUM); }
    catch (_) { throw new Error('Text is too long.'); }
    return { qr, total: qr.size + QUIET * 2, path: qrPath(qr, opts.shape, opts.logo), ...opts };
  }

  function drawCanvas(d, size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = d.back;
    ctx.fillRect(0, 0, size, size);
    ctx.scale(size / d.total, size / d.total);
    ctx.fillStyle = d.front;
    ctx.fill(new Path2D(d.path));
    if (d.logo) { const b = logoBox(d.total, d.qr.size, d.logo); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(d.logo.image, b.x, b.y, b.w, b.h); }
    return canvas;
  }

  function toSvg(d) {
    const b = d.logo && logoBox(d.total, d.qr.size, d.logo);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.total} ${d.total}" width="1024" height="1024">`
      + `<rect width="100%" height="100%" fill="${d.back}"/><path d="${d.path}" fill="${d.front}"/>`
      + (b ? `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" href="${d.logo.dataUrl}"/>` : '') + '</svg>';
  }

  async function toPdf(d) {
    const { PDFDocument, rgb } = global.PDFLib;
    const doc = await PDFDocument.create();
    const side = 425.2, k = side / d.total; // 15 cm
    const page = doc.addPage([side, side]);
    const color = hex => { const c = hexToRgb01(hex); return rgb(c.r, c.g, c.b); };
    page.drawRectangle({ x: 0, y: 0, width: side, height: side, color: color(d.back) });
    page.drawSvgPath(d.path, { x: 0, y: side, scale: k, color: color(d.front), borderWidth: 0 });
    if (d.logo) {
      const b = logoBox(d.total, d.qr.size, d.logo);
      page.drawImage(await doc.embedPng(d.logo.dataUrl), { x: b.x * k, y: side - (b.y + b.h) * k, width: b.w * k, height: b.h * k });
    }
    return new Blob([await doc.save()], { type: 'application/pdf' });
  }

  /* ---- Reading codes ---------------------------------------------------------- */
  let zxingReady = false;
  async function readZxing(imageData, strict = false) {
    const Z = global.ZXingWASM;
    if (!Z) throw new Error('Scanner is still loading.');
    if (!zxingReady) { Z.prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? ZXING_WASM : prefix + path) } }); zxingReady = true; }
    // The check before download skips light-on-dark codes, which many phones cannot read
    const found = await Z.readBarcodes(imageData, { formats: ['QRCode'], tryHarder: true, tryInvert: !strict, maxNumberOfSymbols: 1 });
    return found.find(f => f.isValid)?.text ?? null;
  }

  let nativeDetector;
  async function readNative(source) {
    if (nativeDetector === undefined) {
      nativeDetector = null;
      try {
        if (global.BarcodeDetector && (await global.BarcodeDetector.getSupportedFormats()).includes('qr_code')) nativeDetector = new global.BarcodeDetector({ formats: ['qr_code'] });
      } catch (_) {}
    }
    if (!nativeDetector) return null;
    try { return (await nativeDetector.detect(source))[0]?.rawValue || null; } catch (_) { return null; }
  }

  async function readAny(canvas) {
    return await readNative(canvas) || readZxing(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
  }

  const luminance = hex => {
    const { r, g, b } = hexToRgb01(hex);
    const f = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (front, back) => (luminance(back) + 0.05) / (luminance(front) + 0.05); // below 1 when inverted

  async function reads(d, text) {
    for (const size of CHECK_SIZES) {
      const c = drawCanvas(d, size);
      if (await readZxing(c.getContext('2d').getImageData(0, 0, size, size), true) !== text) return false;
    }
    return true;
  }

  /** Returns a design proven to scan, shrinking the logo when it is in the way. */
  async function checkedDesign(text, opts) {
    if (contrast(opts.front, opts.back) < MIN_CONTRAST) throw new Error('Low contrast');
    for (let share = LOGO_START; opts.logo && share >= LOGO_MIN; share -= LOGO_STEP) {
      const d = design(text, { ...opts, logo: { ...opts.logo, share } });
      if (await reads(d, text)) return d;
    }
    const plain = design(text, { ...opts, logo: null });
    if (!(await reads(plain, text))) throw new Error('This code does not scan. Try Square dots.');
    if (opts.logo) throw new Error('This logo stops the code from scanning.');
    return plain;
  }

  FCPro.qrStudio = { TYPES, checkedDesign, drawCanvas, readZxing };

  /* ---- Screen --------------------------------------------------------------------- */
  function mountQrStudio(root, { initialFiles = [], onChainTool }) {
    let type = 'link', shape = 'square', pngSize = 1024, logo = null;
    const values = { link: { url: '' }, wifi: { security: 'WPA' } };
    let stream = null, scanTimer = 0, alive = true;

    root.innerHTML = `
      <div class="fin-top-bar">
        <div class="fin-nav-pills" role="tablist">
          <button type="button" class="fin-nav-item active" data-qtab="create">Create</button>
          <button type="button" class="fin-nav-item" data-qtab="scan">Scan</button>
        </div>
      </div>
      <div data-section="create" class="workspace-layout">
        <div class="ws-main-card">
          <div class="quick-chips qr-types">${Object.entries(TYPES).map(([id, t]) => `<button type="button" class="qchip ${id === type ? 'active' : ''}" data-qtype="${id}">${t.label}</button>`).join('')}</div>
          <div class="qr-stage" id="qr-stage"></div>
          <div class="qr-error hidden" id="qr-error" role="alert"></div>
        </div>
        <div class="ws-panel-card">
          <div id="qr-fields"></div>
          <div class="row-2">
            <div class="field"><label class="field-label" for="qr-front">Color</label><input type="color" class="input qr-color" id="qr-front" value="#0b1220"></div>
            <div class="field"><label class="field-label" for="qr-back">Background</label><input type="color" class="input qr-color" id="qr-back" value="#ffffff"></div>
          </div>
          <div class="field"><span class="field-label">Dots</span>
            <div class="seg-group">${[['square', 'Square'], ['rounded', 'Rounded'], ['dots', 'Round']].map(([id, l]) => `<button type="button" class="seg-btn ${id === shape ? 'active' : ''}" data-qshape="${id}">${l}</button>`).join('')}</div></div>
          <div class="field"><span class="field-label">Logo</span>
            <div class="row-2">
              <label class="btn btn-secondary btn-sm" for="qr-logo">Choose</label>
              <button type="button" class="btn btn-secondary btn-sm" id="qr-logo-x" disabled>Remove</button>
            </div>
            <input type="file" id="qr-logo" class="sr-only" accept="image/*"></div>
          <div class="field"><span class="field-label">PNG size</span>
            <div class="seg-group">${[1024, 2048, 4096].map(s => `<button type="button" class="seg-btn ${s === pngSize ? 'active' : ''}" data-qsize="${s}">${s}</button>`).join('')}</div></div>
          <div class="row-3">
            <button type="button" class="btn btn-primary" data-qdl="png" disabled>PNG</button>
            <button type="button" class="btn btn-primary" data-qdl="svg" disabled>SVG</button>
            <button type="button" class="btn btn-primary" data-qdl="pdf" disabled>PDF</button>
          </div>
        </div>
      </div>
      <div data-section="scan" class="workspace-layout hidden">
        <div class="ws-main-card">
          <video id="qr-video" class="qr-video hidden" playsinline muted></video>
          <div id="qr-drop"></div>
        </div>
        <div class="ws-panel-card">
          <button type="button" class="btn btn-primary btn-lg btn-block" id="qr-cam">Camera</button>
          <div id="qr-found" class="hidden">
            <div class="qr-text" id="qr-text"></div>
            <div class="row-2">
              <button type="button" class="btn btn-secondary" id="qr-copy">Copy</button>
              <a class="btn btn-primary" id="qr-open" target="_blank" rel="noopener noreferrer">Open</a>
            </div>
          </div>
        </div>
      </div>
      <div id="qr-results"></div>
    `;
    const q = sel => root.querySelector(sel);
    const all = sel => root.querySelectorAll(sel);

    /* Create */
    const options = () => ({ shape, front: q('#qr-front').value, back: q('#qr-back').value, logo });
    const text = () => TYPES[type].build(values[type] || {}) || '';
    const showError = msg => { q('#qr-error').textContent = msg || ''; q('#qr-error').classList.toggle('hidden', !msg); };

    function draw() {
      const t = text();
      all('[data-qdl]').forEach(b => { b.disabled = !t; });
      showError('');
      const stage = q('#qr-stage');
      try {
        const o = options();
        const d = design(t || 'https://bit.ly/toolkitnp', { ...o, logo: logo && { ...logo, share: LOGO_START } });
        const canvas = drawCanvas(d, 720);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'QR code');
        stage.replaceChildren(canvas);
        stage.classList.toggle('is-sample', !t);
        if (contrast(o.front, o.back) < MIN_CONTRAST) showError('Low contrast');
      } catch (err) {
        stage.replaceChildren();
        all('[data-qdl]').forEach(b => { b.disabled = true; });
        showError(err.message);
      }
    }

    function renderFields() {
      const v = (values[type] = values[type] || {});
      q('#qr-fields').innerHTML = TYPES[type].fields.map(([key, label, kind = 'text']) => {
        const id = `qr-f-${key}`, value = escapeHtml(v[key] ?? '');
        if (kind === 'checkbox') return `<label class="checkbox-row field"><input type="checkbox" id="${id}" ${v[key] ? 'checked' : ''}><span>${label}</span></label>`;
        const input = Array.isArray(kind) ? `<select id="${id}" class="select">${kind.map(k => `<option ${v[key] === k ? 'selected' : ''}>${k}</option>`).join('')}</select>`
          : kind === 'textarea' ? `<textarea id="${id}" class="textarea qr-area">${value}</textarea>`
          : `<input id="${id}" class="input" type="${kind}" value="${value}" autocomplete="off">`;
        return `<div class="field"><label class="field-label" for="${id}">${label}</label>${input}</div>`;
      }).join('');
      TYPES[type].fields.forEach(([key]) => {
        const el = q(`#qr-f-${key}`);
        el.addEventListener('input', () => { v[key] = el.type === 'checkbox' ? el.checked : el.value.trim(); draw(); });
      });
      draw();
    }

    const choose = (name, apply) => all(`[data-${name}]`).forEach(b => b.addEventListener('click', () => {
      all(`[data-${name}]`).forEach(x => x.classList.toggle('active', x === b));
      apply(b.dataset[name]);
    }));
    choose('qtype', id => { type = id; renderFields(); });
    choose('qshape', id => { shape = id; draw(); });
    choose('qsize', s => { pngSize = Number(s); });
    ['#qr-front', '#qr-back'].forEach(s => q(s).addEventListener('input', draw));

    q('#qr-logo').addEventListener('change', async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const image = await loadImage(file);
        // Re-encode as PNG so every export can embed it, whatever format it came in
        const k = Math.min(1, 1024 / Math.max(image.width, image.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(image.width * k)); c.height = Math.max(1, Math.round(image.height * k));
        c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
        logo = { image: c, width: c.width, height: c.height, dataUrl: c.toDataURL('image/png') };
        q('#qr-logo-x').disabled = false;
        draw();
      } catch (_) { showToast('Could not open this image.', 'error'); }
    });
    q('#qr-logo-x').addEventListener('click', () => { logo = null; q('#qr-logo-x').disabled = true; draw(); });

    all('[data-qdl]').forEach(b => b.addEventListener('click', async () => {
      const t = text(), ext = b.dataset.qdl;
      if (!t) return;
      b.disabled = true;
      try {
        const d = await checkedDesign(t, options());
        q('#qr-stage').replaceChildren(drawCanvas(d, 720));
        showError('');
        const blob = ext === 'svg' ? new Blob([toSvg(d)], { type: 'image/svg+xml' })
          : ext === 'pdf' ? await toPdf(d)
          : await new Promise(res => drawCanvas(d, pngSize).toBlob(res, 'image/png'));
        ui.renderResultsCenter(q('#qr-results'), { headline: 'QR code', outputs: [{ originalName: `qr-${type}.${ext}`, ext, blob, ...(ext === 'png' ? { note: `${pngSize} × ${pngSize}` } : {}) }], onChainTool });
      } catch (err) { showError(err.message); }
      b.disabled = false;
    }));

    /* Scan */
    const found = value => {
      q('#qr-found').classList.remove('hidden');
      q('#qr-text').textContent = value;
      const open = q('#qr-open');
      const safe = /^(https?:\/\/|mailto:|tel:)/i.test(value);
      open.classList.toggle('hidden', !safe);
      if (safe) open.href = value; else open.removeAttribute('href');
    };
    const stopCamera = () => {
      clearTimeout(scanTimer);
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      q('#qr-video').classList.add('hidden');
      q('#qr-drop').classList.remove('hidden');
      q('#qr-cam').textContent = 'Camera';
    };
    const scanImage = async file => {
      stopCamera();
      if (!isImageType(detectFileType(file))) return showToast('Images only.', 'warning');
      try {
        const image = await loadImage(file);
        const k = Math.min(1, 2400 / Math.max(image.width, image.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(image.width * k)); c.height = Math.max(1, Math.round(image.height * k));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(image, 0, 0, c.width, c.height);
        const value = await readAny(c);
        if (value) found(value); else { q('#qr-found').classList.add('hidden'); showToast('No QR code found.', 'warning'); }
      } catch (err) { showToast(err.message || 'Could not open this image.', 'error'); }
    };
    ui.renderDropZone(q('#qr-drop'), { title: 'Drop an image', accept: 'image/*', id: 'qr-file' }, files => scanImage(files[0]));

    q('#qr-cam').addEventListener('click', async () => {
      if (stream) return stopCamera();
      if (!navigator.mediaDevices?.getUserMedia) return showToast('Camera needs HTTPS.', 'error');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
        if (!alive) return stopCamera();
        const video = q('#qr-video');
        video.srcObject = stream;
        await video.play();
        video.classList.remove('hidden');
        q('#qr-drop').classList.add('hidden');
        q('#qr-cam').textContent = 'Stop';
        const c = document.createElement('canvas');
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const tick = async () => {
          if (!stream) return;
          if (video.videoWidth) {
            c.width = video.videoWidth; c.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            const value = await readAny(c).catch(() => null);
            if (value && stream) { stopCamera(); return found(value); }
          }
          scanTimer = setTimeout(tick, 120);
        };
        tick();
      } catch (err) {
        stopCamera();
        showToast(err.name === 'NotAllowedError' ? 'Camera is blocked.' : 'No camera found.', 'error');
      }
    });
    q('#qr-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(q('#qr-text').textContent); showToast('Copied', 'success', 1600); } catch (_) { showToast('Copy failed.', 'error'); }
    });

    const setTab = tab => {
      all('[data-qtab]').forEach(b => b.classList.toggle('active', b.dataset.qtab === tab));
      q('.fin-nav-pills').classList.toggle('rd-active', tab === 'scan');
      all('[data-section]').forEach(s => s.classList.toggle('hidden', s.dataset.section !== tab));
      q('#qr-results').classList.toggle('hidden', tab !== 'create');
      if (tab !== 'scan') stopCamera();
    };
    all('[data-qtab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.qtab)));

    renderFields();
    if (initialFiles.length) { setTab('scan'); scanImage(initialFiles[0]); }
    return () => { alive = false; stopCamera(); };
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not open this image.')); };
      img.src = url;
    });
  }

  FCPro.extraTools = { ...(FCPro.extraTools || {}), 'qr-studio': mountQrStudio };
})(window);
