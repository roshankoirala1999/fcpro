/* ==========================================================================
   Toolkit Pro — Image to Text
   Pages are cleaned in js/workers/page-worker.js, read by Tesseract (its own
   workers, several pages at once) and shown next to the picture for checking.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { showToast, detectFileType, isImageType, escapeHtml } = FCPro.utils;
  const ui = FCPro.ui;

  const here = new URL('./', document.currentScript?.src || global.location.href).href;
  const LANGS = { both: ['nep', 'eng'], nep: ['nep'], eng: ['eng'] };
  const SURE = 65;               // words the reader is less sure about get a mark
  const MAX_PIXELS = 26e6;
  const A4 = { w: 595.28, h: 841.89 };
  const OLD_FONTS = /preeti|kantipur|sagarmatha|himali|ganess|aakriti|navjeevan|pcs ?nepali|shangrila/i;

  /* ---- Text repairs (never hidden: anything guessed is marked) --------------- */
  const DEVA = /[\u0900-\u097F]/;
  const MATRA = '\u093E-\u094C\u0962\u0963', SIGN = '\u0900-\u0903';

  /** Puts vowel signs in the only order Nepali allows. Returns the word and whether to double-check it. */
  function tidyWord(raw) {
    let t = String(raw).normalize('NFC'), doubt = false;
    if (!DEVA.test(t)) return { text: t, doubt };
    t = t.replace(/\|/g, '।')
      .replace(/ाे/g, 'ो').replace(/ाै/g, 'ौ').replace(/अा/g, 'आ').replace(/आे|अो/g, 'ओ').replace(/आै|अौ/g, 'औ').replace(/एे/g, 'ऐ')
      .replace(new RegExp(`([${SIGN}])([${MATRA}])`, 'g'), '$2$1')
      .replace(new RegExp(`([${MATRA}${SIGN}\u094D])\\1+`, 'g'), '$1');
    const eyelash = t.replace(/([\u0900-\u097F])-(?=य)/g, '$1र्\u200D'); // गर्‍यो is often read as ग-यो
    if (eyelash !== t) { t = eyelash; doubt = true; }
    if (new RegExp(`^[${MATRA}${SIGN}\u094D]|[${MATRA}][${MATRA}]|\u094D[${MATRA}${SIGN}]|[\u0904-\u0914][\u093E-\u094D]`).test(t)) doubt = true;
    return { text: t, doubt };
  }

  /** Whether a line runs on into the next one, or the writer started a new line. */
  const runsOn = (line, next, left, right) => next && line.x + line.w >= right - (right - left) * 0.1 && !/^(\(?[0-9०-९a-zक-ञ]{1,3}[.)]|[-•*])/.test(next.words[0]?.text || '');

  function toParagraphs(groups) {
    const out = [];
    for (const lines of groups) {
      const left = Math.min(...lines.map(l => l.x)), right = Math.max(...lines.map(l => l.x + l.w));
      let open = null;
      lines.forEach((l, i) => {
        if (!open) out.push(open = []);
        open.push(...l.words);
        if (!runsOn(l, lines[i + 1], left, right)) open = null;
      });
    }
    return out;
  }

  /* ---- Page cleaning ------------------------------------------------------------ */
  let cleaner = null, seq = 0;
  const jobs = new Map();
  function clean(image, options) {
    if (!cleaner) {
      try { cleaner = new Worker(`${here}workers/page-worker.js`); } catch (_) { return Promise.reject(new Error('Open this page over http or https.')); }
      cleaner.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); if (data.error) j?.reject(new Error(data.error)); else j?.resolve(data.result); };
      cleaner.onerror = () => { jobs.forEach(j => j.reject(new Error('Could not start.'))); jobs.clear(); cleaner = null; };
    }
    return new Promise((resolve, reject) => { const id = ++seq; jobs.set(id, { resolve, reject }); cleaner.postMessage({ id, image, options }, [image]); });
  }

  /* ---- Reading --------------------------------------------------------------------- */
  let readers = [], readerLang = '';
  const stopReaders = () => { readers.forEach(r => r.then(w => w.terminate()).catch(() => {})); readers = []; readerLang = ''; };
  function reader(i, lang, onProgress) {
    if (readerLang !== lang) { stopReaders(); readerLang = lang; }
    readers[i] = readers[i] || (async () => {
      if (!global.Tesseract) throw new Error('Could not load. Check your connection.');
      const w = await global.Tesseract.createWorker(LANGS[lang], 1, { logger: m => { if (/loading language/.test(m.status)) onProgress?.(m.progress); }, errorHandler: () => {} });
      await w.setParameters({ user_defined_dpi: '300' });
      return w;
    })();
    readers[i].catch(() => { readers[i] = null; });
    return readers[i];
  }
  const readerCount = pages => Math.max(1, Math.min(pages, (navigator.deviceMemory || 4) < 4 ? 1 : 4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

  /** One cleaned picture to paragraphs of words placed on the picture shown. */
  async function recognise(worker, page) {
    const { data } = await worker.recognize(page.read, {}, { text: false, blocks: true });
    const k = 1 / page.scale, words = [], groups = [];
    for (const block of data.blocks || []) for (const para of block.paragraphs) {
      const lines = [];
      for (const line of para.lines) {
        // Specks: lone marks, and scraps right at the edge of the paper
        const atEdge = b => b.x0 * k < page.w * 0.02 || b.x1 * k > page.w * 0.98 || b.y0 * k < page.h * 0.01 || b.y1 * k > page.h * 0.99;
        const kept = line.words.filter(w => w.text.trim() && !(w.confidence < 50 && /^[|।.,'"`~_\-–—:;]+$/.test(w.text)) && !(w.text.length < 3 && atEdge(w.bbox) && (w.confidence < 75 || /^[|।]+$/.test(w.text))));
        while (kept.length && /^[|।]$/.test(kept[0].text)) kept.shift(); // no line starts with a full stop
        if (!kept.length) continue;
        lines.push({
          x: line.bbox.x0 * k, w: (line.bbox.x1 - line.bbox.x0) * k,
          words: kept.map(w => {
            const fixed = tidyWord(w.text), b = w.bbox;
            const word = { text: fixed.text, confidence: w.confidence, low: fixed.doubt || w.confidence < SURE, x: b.x0 * k, y: b.y0 * k, w: (b.x1 - b.x0) * k, h: (b.y1 - b.y0) * k, rowY: line.bbox.y0 * k, rowH: (line.bbox.y1 - line.bbox.y0) * k };
            words.push(word);
            return word;
          })
        });
      }
      if (lines.length) groups.push(lines);
    }
    const letters = words.reduce((n, w) => n + w.text.length, 0);
    const sure = letters ? words.reduce((n, w) => n + w.confidence * w.text.length, 0) / letters : 0;
    return { words, paragraphs: toParagraphs(groups), sure, letters };
  }

  /** Real text already inside a PDF page, or null when the page has to be read as a picture. */
  async function pdfText(page, viewport) {
    const { items } = await page.getTextContent();
    const parts = [];
    let letters = 0, bad = 0;
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      let name = '';
      try { name = page.commonObjs.get(it.fontName)?.name || ''; } catch (_) {}
      if (OLD_FONTS.test(name)) return null; // Preeti-style letters come out right only from the picture
      letters += it.str.replace(/\s/g, '').length;
      bad += (it.str.match(/[\u0000-\u0008\uFFFD\uE000-\uF8FF]/g) || []).length;
      const m = global.pdfjsLib.Util.transform(viewport.transform, it.transform);
      if (Math.abs(m[1]) > Math.abs(m[0])) continue; // sideways notes
      const h = Math.hypot(m[2], m[3]);
      parts.push({ text: it.str, x: m[4], y: m[5] - h * 0.8, w: it.width * viewport.scale, h });
    }
    if (letters < 25 || bad > letters * 0.02) return null;
    parts.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const p of parts) {
      const row = rows.find(r => Math.abs(r.y - p.y) < Math.max(r.h, p.h) * 0.5);
      if (row) row.parts.push(p); else rows.push({ y: p.y, h: p.h, parts: [p] });
    }
    const words = [], groups = [];
    let last = null;
    for (const row of rows) {
      row.parts.sort((a, b) => a.x - b.x);
      const line = { words: [], h: row.h, y: row.y };
      let open = null, end = -1e9;
      for (const p of row.parts) {
        const step = p.w / p.text.length;
        if (p.x - end > p.h * 0.17) open = null;
        [...p.text.matchAll(/\s+|\S+/g)].forEach(({ 0: t, index }) => {
          if (!t.trim()) { open = null; return; }
          const x = p.x + index * step, w = t.length * step;
          if (open) { open.text += t; open.w = x + w - open.x; return; }
          open = { text: t, confidence: 100, low: false, x, y: p.y, w, h: p.h * 1.15 };
          line.words.push(open); words.push(open);
        });
        end = p.x + p.w;
      }
      if (!line.words.length) continue;
      line.words.forEach(w => { w.text = w.text.normalize('NFC'); });
      const first = line.words[0], tail = line.words[line.words.length - 1];
      line.x = first.x; line.w = tail.x + tail.w - first.x;
      if (last && line.y - last.y < last.h * 2 && Math.abs(line.h - last.h) < last.h * 0.25) groups[groups.length - 1].push(line); else groups.push([line]);
      last = line;
    }
    return { words, paragraphs: toParagraphs(groups), sure: 100, letters };
  }

  /* ---- Searchable PDF ---------------------------------------------------------------- */
  // A font whose letters have no shape: 500 units wide, used only for the invisible text layer
  const BLANK_FONT = 'AAEAAAAKAIAAAwAgT1MvMkT/RHgAAAEoAAAAYGNtYXAADABzAAABkAAAADRnbHlmAAAAAAAAAcwAAAABaGVhZF8WQOAAAACsAAAANmhoZWEDIgEuAAAA5AAAACRobXR4AfQAAAAAAYgAAAAGbG9jYQAAAAAAAAHEAAAABm1heHAAAwACAAABCAAAACBuYW1lIKZT3wAAAdAAAAB7cG9zdAADAAAAAAJMAAAAIAABAAAAAQAAEdDnPV8PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwACAAAAAAAAAAEAAAMg/zgAAAH0AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwH0AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAIAMgAAAAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAB9AAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAIP//AAAAIP///+EAAQAAAAAAAAAAAAAAAAAAAAAAAAAEADYAAQAAAAAAAQAQAAAAAQAAAAAAAgAHABAAAwABBAkAAQAgABcAAwABBAkAAgAOADdUb29sa2l0R2x5cGhsZXNzUmVndWxhcgBUAG8AbwBsAGsAaQB0AEcAbAB5AHAAaABsAGUAcwBzAFIAZQBnAHUAbABhAHIAAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

  function blankFont(doc) {
    const { PDFName, PDFString } = global.PDFLib, ctx = doc.context;
    const bytes = Uint8Array.from(atob(BLANK_FONT), c => c.charCodeAt(0));
    const file = ctx.register(ctx.flateStream(bytes, { Length1: bytes.length }));
    const everyGlyph = new Uint8Array(131072);
    for (let i = 1; i < everyGlyph.length; i += 2) everyGlyph[i] = 1;
    const name = PDFName.of('ToolkitGlyphless');
    const descriptor = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: [0, -200, 500, 800], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 800, StemV: 80, FontFile2: file }));
    const inner = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: descriptor, DW: 500, CIDToGIDMap: ctx.register(ctx.flateStream(everyGlyph)) }));
    const ranges = Array.from({ length: 256 }, (_, i) => { const p = i.toString(16).padStart(2, '0').toUpperCase(); return `<${p}00> <${p}FF> <${p}00>`; });
    let map = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (let i = 0; i < 256; i += 100) { const part = ranges.slice(i, i + 100); map += `${part.length} beginbfrange\n${part.join('\n')}\nendbfrange\n`; }
    map += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
    return ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [inner], ToUnicode: ctx.register(ctx.flateStream(map)) }));
  }

  /** Lays each word, invisible, exactly over its picture. place() maps picture points to page points. */
  function addTextLayer(pdfPage, fontRef, words, place) {
    const L = global.PDFLib, op = [];
    const key = pdfPage.node.newFontDictionary('TkText', fontRef);
    op.push(L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible));
    for (const w of words) {
      if (!w.text) continue;
      const y = w.rowY ?? w.y, h = w.rowH ?? w.h, base = y + h * 0.78; // one baseline per line keeps the copying order right
      const [x0, y0] = place(w.x, base), [x1, y1] = place(w.x + w.w, base), [x2, y2] = place(w.x, base - h);
      const long = Math.hypot(x1 - x0, y1 - y0), size = Math.max(1, Math.min(Math.hypot(x2 - x0, y2 - y0) * 0.95, long / w.text.length * 4)), text = `${w.text} `;
      // A slight tilt is followed word by word; readers scramble the order of slanted text
      let angle = Math.atan2(y1 - y0, x1 - x0);
      const straight = Math.round(angle / (Math.PI / 2)) * Math.PI / 2;
      if (Math.abs(angle - straight) < 0.12) angle = straight;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const hex = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('');
      op.push(L.setFontAndSize(key, size), L.setCharacterSqueeze(long / (w.text.length * 0.5 * size) * 100), L.setTextMatrix(cos, sin, -sin, cos, x0, y0), L.showText(L.PDFHexString.of(hex)));
    }
    op.push(L.endText(), L.popGraphicsState());
    pdfPage.pushOperators(...op);
  }

  const invert = ([a, b, c, d, e, f]) => { const k = a * d - b * c; return (x, y) => [(d * (x - e) - c * (y - f)) / k, (a * (y - f) - b * (x - e)) / k]; };

  /** Straightened-picture point back to the picture shown (they differ only for tilted PDF scans). */
  const tilt = page => {
    const cos = Math.cos(page.angle || 0), sin = Math.sin(page.angle || 0), cx = page.w / 2, cy = page.h / 2;
    return (x, y) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
  };

  async function searchablePdf(pages) {
    const { PDFDocument } = global.PDFLib;
    const files = [...new Set(pages.map(p => p.file))];
    const whole = files.length === 1 && pages[0].pdfIndex !== undefined;
    const load = async file => FCPro.pdfEngine.loadPdfLibDoc(file);
    const doc = whole ? await load(files[0]) : await PDFDocument.create();
    const sources = new Map();
    const font = blankFont(doc);
    for (const p of pages) {
      const straight = tilt(p);
      let target, place;
      if (p.pdfIndex !== undefined) {
        if (whole) target = doc.getPage(p.pdfIndex);
        else {
          if (!sources.has(p.file)) sources.set(p.file, await load(p.file));
          const [copy] = await doc.copyPages(sources.get(p.file), [p.pdfIndex]);
          target = doc.addPage(copy);
        }
        if (p.native) continue;
        const back = invert(p.transform);
        place = (x, y) => back(...straight(x, y));
      } else {
        const image = await doc.embedJpg(await p.view.arrayBuffer());
        const box = p.w > p.h ? { w: A4.h, h: A4.w } : A4, k = Math.min(box.w / p.w, box.h / p.h), w = p.w * k, h = p.h * k;
        target = doc.addPage([w, h]);
        target.drawImage(image, { x: 0, y: 0, width: w, height: h });
        place = (x, y) => { const [a, b] = straight(x, y); return [a * k, h - b * k]; };
      }
      addTextLayer(target, font, p.words.map((w, i) => ({ ...w, text: p.wordText(i) })), place);
    }
    return new Blob([await doc.save()], { type: 'application/pdf' });
  }

  /** Reads one page picture (a canvas) for other tools: words placed on that picture. */
  async function readPicture(canvas, lang = 'both', onProgress) {
    const page = await clean(await createImageBitmap(canvas), { photo: false });
    const worker = await reader(0, lang, onProgress);
    const { words } = await recognise(worker, page), straight = tilt(page);
    return words.map(w => {
      const [cx, cy] = straight(w.x + w.w / 2, w.rowY + w.rowH / 2);
      return { text: w.text, x: cx - w.w / 2, y: cy - w.rowH / 2, w: w.w, h: w.rowH };
    });
  }

  FCPro.ocr = { tidyWord, searchablePdf, addTextLayer, blankFont, readPicture, stopReaders };

  /* ---- Screen ------------------------------------------------------------------------- */
  function mountOcr(root, { initialFiles = [], onChainTool }) {
    let pages = [], at = 0, lang = 'both', run = 0, done = 0, alive = true;
    const urls = [];

    root.innerHTML = `
      <div class="workspace-layout">
        <div class="ws-main-card" id="oc-main"></div>
        <div class="ws-panel-card">
          <div class="field"><label class="field-label" for="oc-lang">Language</label>
            <select class="select" id="oc-lang"><option value="both">Nepali + English</option><option value="nep">Nepali</option><option value="eng">English</option></select></div>
          <div class="row-2">
            <button type="button" class="btn btn-secondary" data-ocx="copy" disabled>Copy</button>
            <button type="button" class="btn btn-secondary" data-ocx="txt" disabled>TXT</button>
          </div>
          <div class="row-2 np-gap">
            <button type="button" class="btn btn-primary" data-ocx="docx" disabled>DOCX</button>
            <button type="button" class="btn btn-primary" data-ocx="pdf" disabled>PDF</button>
          </div>
        </div>
      </div>
      <div id="oc-results"></div>
    `;
    const q = sel => root.querySelector(sel);
    const main = q('#oc-main');
    const buttons = () => root.querySelectorAll('[data-ocx]');
    const enable = () => buttons().forEach(b => { b.disabled = !(pages.length && done === pages.length); });

    function reset() {
      run++;
      urls.splice(0).forEach(URL.revokeObjectURL);
      pages = []; at = done = 0;
      q('#oc-results').innerHTML = '';
      ui.renderDropZone(main, { title: 'Drop images or PDFs', desc: 'JPG · PNG · WEBP · PDF', accept: 'image/*,.pdf', multiple: true, id: 'oc-drop' }, openFiles);
      enable();
    }

    async function openFiles(files) {
      const good = [...files].filter(f => isImageType(detectFileType(f)) || detectFileType(f) === 'pdf');
      if (good.length < files.length) showToast('Images and PDFs only.', 'warning');
      if (!good.length) return;
      reset();
      const mine = run;
      ui.createProgressTracker(main).update(0, 1, 'Opening');
      try {
        const list = [];
        for (const file of good) {
          if (detectFileType(file) === 'pdf') {
            const doc = await FCPro.pdfEngine.loadPdfJsDoc(file);
            for (let i = 0; i < doc.numPages; i++) list.push({ file, pdfIndex: i, doc });
          } else list.push({ file });
        }
        if (mine !== run) return;
        pages = list;
        await readAll();
      } catch (err) { if (mine === run && alive) { reset(); showToast(/password/i.test(err.message) ? 'This PDF is locked.' : err.message || 'Could not open this file.', 'error'); } }
    }

    /** Loads, cleans and reads the pages, a few at a time; the first one is shown as soon as it is ready. */
    async function readAll() {
      const mine = ++run, progress = ui.createProgressTracker(main);
      done = 0; enable();
      pages.forEach(p => { p.ready = false; });
      let next = 0, shown = false, model = 0;
      const tell = () => { if (!shown) progress.update(model < 1 && !done ? model * 0.5 : done + 0.5, model < 1 && !done ? 1 : pages.length, model < 1 && !done ? 'Loading model' : `Reading ${done + 1} / ${pages.length}`); };
      tell();
      const lane = async i => {
        for (;;) {
          const n = next++;
          if (n >= pages.length || mine !== run) return;
          const page = pages[n];
          await prepare(page);
          if (mine !== run) return;
          if (!page.native) {
            const worker = await reader(i, lang, p => { model = Math.max(model, p); tell(); });
            model = 1; tell();
            if (mine !== run) return;
            let result = await recognise(worker, page);
            if ((result.sure < 55 || result.letters < 12) && !page.turned) result = await tryTurns(worker, page, result);
            page.words = result.words; page.paragraphs = result.paragraphs;
          }
          if (mine !== run) return;
          fillEditor(page);
          page.ready = true;
          done++;
          if (pages[at] === page) { shown = true; show(); } else if (shown) pager();
          tell();
        }
      };
      await Promise.all(Array.from({ length: readerCount(pages.length) }, (_, i) => lane(i)));
      if (mine === run && alive) { enable(); pager(); if (!pages.some(p => p.words.length)) showToast('No text found.', 'warning'); }
    }

    async function prepare(page) {
      if (page.view) return;
      let bitmap;
      if (page.pdfIndex !== undefined) {
        const pdf = await page.doc.getPage(page.pdfIndex + 1), one = pdf.getViewport({ scale: 1 });
        const scale = Math.min(300 / 72, Math.sqrt(MAX_PIXELS / (one.width * one.height)));
        const viewport = pdf.getViewport({ scale }), canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pdf.render({ canvasContext: ctx, viewport }).promise;
        const text = await pdfText(pdf, viewport);
        page.transform = viewport.transform;
        if (text) {
          page.view = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
          Object.assign(page, text, { native: true, w: canvas.width, h: canvas.height, angle: 0 });
          canvas.width = canvas.height = 1;
          return;
        }
        bitmap = await createImageBitmap(canvas);
        canvas.width = canvas.height = 1;
        pdf.cleanup();
      } else {
        try { bitmap = await createImageBitmap(page.file, { imageOrientation: 'from-image' }); } catch (_) { throw new Error('Could not open this image.'); }
        if (bitmap.width * bitmap.height > MAX_PIXELS) {
          const k = Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height));
          bitmap = await createImageBitmap(bitmap, { resizeWidth: Math.floor(bitmap.width * k), resizeHeight: Math.floor(bitmap.height * k), resizeQuality: 'high' });
        }
      }
      Object.assign(page, await clean(bitmap, { photo: page.pdfIndex === undefined }));
    }

    /** Sideways or upside-down pages read badly, so the other three directions are tried once. */
    async function tryTurns(worker, page, first) {
      page.turned = true;
      if (page.pdfIndex !== undefined) return first;
      let best = first, look = null;
      for (const quarters of [1, 3, 2]) {
        const image = await createImageBitmap(page.view), turned = await clean(image, { photo: false, quarters });
        const result = await recognise(worker, { ...page, ...turned });
        if (result.sure * Math.min(60, result.letters) > best.sure * Math.min(60, best.letters) * 1.15) { best = result; look = turned; }
        if (best !== first && best.sure > 80) break;
      }
      if (look) Object.assign(page, look);
      return best;
    }

    /* ---- Text on the right ---- */
    function fillEditor(page) {
      const box = document.createElement('div');
      box.className = 'oc-text';
      box.contentEditable = 'true';
      box.spellcheck = false;
      box.setAttribute('role', 'textbox');
      box.setAttribute('aria-multiline', 'true');
      box.setAttribute('aria-label', 'Text');
      const order = new Map(page.words.map((w, n) => [w, n]));
      for (const para of page.paragraphs) {
        const p = document.createElement('p');
        para.forEach((w, i) => {
          if (i) p.append(' ');
          const s = document.createElement('span');
          s.dataset.w = order.get(w);
          if (w.low) s.className = 'low';
          s.textContent = w.text;
          p.append(s);
        });
        box.append(p);
      }
      if (!box.childNodes.length) box.append(document.createElement('p'));
      box.addEventListener('click', () => {
        const node = getSelection().anchorNode, span = (node?.nodeType === 3 ? node.parentNode : node)?.closest?.('[data-w]');
        if (span && box.contains(span)) select(Number(span.dataset.w), false);
      });
      box.addEventListener('input', () => { // a word that was corrected no longer needs its mark
        const node = getSelection().anchorNode, span = node?.parentNode?.closest?.('.low');
        if (span && box.contains(span) && span.textContent.trim() !== page.words[span.dataset.w]?.text) span.classList.remove('low');
      });
      box.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
      page.box = box;
      page.wordText = n => { const s = box.querySelector(`[data-w="${n}"]`); return s ? s.textContent.replace(/\s+/g, ' ').trim() : ''; };
    }

    /** The edited text: one array of lines per paragraph. */
    function paragraphsOf(page) {
      const out = [];
      const walk = (node, into) => node.childNodes.forEach(n => {
        if (n.nodeType === 3) into[into.length - 1] += n.data;
        else if (n.nodeName === 'BR') into.push('');
        else if (/^(P|DIV)$/.test(n.nodeName)) { const lines = ['']; out.push(lines); walk(n, lines); }
        else walk(n, into);
      });
      const loose = [''];
      walk(page.box, loose);
      if (loose.join('').trim()) out.unshift(loose);
      return out.map(lines => lines.map(l => l.replace(/[ \u00A0]+/g, ' ').trim())).map(l => (l.length > 1 && !l[l.length - 1] ? l.slice(0, -1) : l)).filter(l => l.join('').trim());
    }
    const textOf = page => paragraphsOf(page).map(l => l.join('\n')).join('\n');

    /* ---- Page view ---- */
    function show() {
      const page = pages[at];
      if (!page.url) { page.url = URL.createObjectURL(page.view); urls.push(page.url); }
      main.innerHTML = `
        <div class="file-pill-bar"><div class="toolbar-group"><strong>${escapeHtml(page.file.name)}</strong></div>
          <div class="toolbar-group"><span class="toolbar-group" id="oc-pager"></span><button type="button" class="btn btn-secondary btn-xs" id="oc-clear">Clear</button></div></div>
        <div class="oc-split"><div class="oc-view"><div class="oc-page"><img alt="Page ${at + 1}"><div class="oc-mark hidden" id="oc-mark"></div></div></div><div class="oc-side"></div></div>`;
      main.querySelector('img').src = page.url;
      q('.oc-side').append(page.box);
      q('#oc-clear').addEventListener('click', reset);
      q('.oc-page').addEventListener('click', e => {
        const r = q('.oc-page').getBoundingClientRect();
        const cos = Math.cos(-(page.angle || 0)), sin = Math.sin(-(page.angle || 0));
        const dx = (e.clientX - r.left) / r.width * page.w - page.w / 2, dy = (e.clientY - r.top) / r.height * page.h - page.h / 2;
        const x = dx * cos - dy * sin + page.w / 2, y = dx * sin + dy * cos + page.h / 2;
        const hit = page.words.findIndex(w => x >= w.x - 3 && x <= w.x + w.w + 3 && y >= w.y - 3 && y <= w.y + w.h + 3);
        if (hit >= 0) select(hit, true);
      });
      pager();
    }
    function pager() {
      const host = q('#oc-pager');
      if (!host) return;
      const busy = done < pages.length;
      host.innerHTML = pages.length > 1 ? `<button type="button" class="btn btn-secondary btn-xs" data-go="-1" aria-label="Previous page" ${at === 0 ? 'disabled' : ''}>‹</button><span class="fmt-chip">${at + 1} / ${pages.length}</span><button type="button" class="btn btn-secondary btn-xs" data-go="1" aria-label="Next page" ${at === pages.length - 1 || !pages[at + 1].ready ? 'disabled' : ''}>›</button>${busy ? '<span class="spinner dark"></span>' : ''}` : '';
      host.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { at += Number(b.dataset.go); show(); }));
    }
    function select(n, scroll) {
      const page = pages[at], w = page.words[n], mark = q('#oc-mark');
      page.box.querySelector('.on')?.classList.remove('on');
      if (!w || !mark) return;
      const [cx, cy] = tilt(page)(w.x + w.w / 2, w.y + w.h / 2);
      Object.assign(mark.style, { left: `${cx / page.w * 100}%`, top: `${cy / page.h * 100}%`, width: `${(w.w + 6) / page.w * 100}%`, height: `${(w.h + 6) / page.h * 100}%`, transform: `translate(-50%, -50%) rotate(${page.angle || 0}rad)` });
      mark.classList.remove('hidden');
      const span = page.box.querySelector(`[data-w="${n}"]`);
      span?.classList.add('on');
      const into = (host, el) => { if (!el) return; const a = host.getBoundingClientRect(), b = el.getBoundingClientRect(); if (b.top < a.top || b.bottom > a.bottom) host.scrollTop += b.top - a.top - a.height / 2; };
      into(scroll ? page.box : q('.oc-view'), scroll ? span : mark);
    }

    /* ---- Saving ---- */
    async function toDocx() {
      const { Document, Packer, Paragraph, TextRun } = global.docx;
      const font = { ascii: 'Nirmala UI', hAnsi: 'Nirmala UI', cs: 'Nirmala UI', eastAsia: 'Nirmala UI' };
      const children = pages.flatMap((page, n) => {
        const paras = paragraphsOf(page);
        return (paras.length ? paras : [['']]).map((lines, i) => new Paragraph({
          pageBreakBefore: n > 0 && i === 0, spacing: { after: 120 },
          children: lines.map((t, l) => new TextRun({ text: t, font, size: 22, sizeComplexScript: 22, ...(l ? { break: 1 } : {}) }))
        }));
      });
      return Packer.toBlob(new Document({ sections: [{ children }] }));
    }
    buttons().forEach(b => b.addEventListener('click', async () => {
      const kind = b.dataset.ocx, all = pages.map(textOf).join('\n\n');
      if (kind === 'copy') {
        try { await navigator.clipboard.writeText(all); showToast('Copied', 'success', 1600); } catch (_) { showToast('Copy failed.', 'error'); }
        return;
      }
      buttons().forEach(x => { x.disabled = true; });
      try {
        const blob = kind === 'txt' ? new Blob([all], { type: 'text/plain;charset=utf-8' }) : kind === 'docx' ? await toDocx() : await searchablePdf(pages);
        ui.renderResultsCenter(q('#oc-results'), { headline: 'Text', outputs: [{ originalName: pages[0].file.name, ext: kind, blob, ...(kind === 'txt' ? { textContent: all } : {}) }], defaultSuffix: kind === 'pdf' ? '_searchable' : '_text', onChainTool });
      } catch (err) { showToast(err.message || 'Could not save.', 'error'); }
      enable();
    }));
    q('#oc-lang').addEventListener('change', async e => {
      lang = e.target.value;
      if (!pages.length) return;
      const mine = run + 1;
      q('#oc-results').innerHTML = '';
      try { await readAll(); } catch (err) { if (alive && mine === run) { reset(); showToast(err.message, 'error'); } }
    });

    reset();
    if (initialFiles.length) openFiles(initialFiles);
    return () => { alive = false; run++; urls.forEach(URL.revokeObjectURL); stopReaders(); cleaner?.terminate(); cleaner = null; jobs.clear(); };
  }

  FCPro.extraTools = { ...(FCPro.extraTools || {}), 'ocr-text': mountOcr };
})(window);
