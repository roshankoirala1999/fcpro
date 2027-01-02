/* ==========================================================================
   Toolkit Pro — PDF text editing: typing on the page
   The PDF stays a locked background. While "Edit text" is on, every paragraph
   of the page can be opened and typed in; the page is redrawn around it.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const T = FCPro.pdfText;
  const { showToast } = FCPro.utils;
  const here = new URL('./', document.currentScript?.src || global.location.href).href;
  const TESSERACT = { src: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js', integrity: 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM' };
  const NEPALI_FONTS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700&family=Noto+Serif+Devanagari:wght@400;700&display=swap';
  const READ_AHEAD = 30;     // pages looked at for letters the document's fonts can draw
  const LETTERS = /[\u0590-\u109F]/;

  const loading = new Map();
  /** Loads a script once, only when a document needs it. */
  function need(src, integrity) {
    if (!loading.has(src)) {
      loading.set(src, new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        if (integrity) { el.integrity = integrity; el.crossOrigin = 'anonymous'; }
        el.onload = resolve;
        el.onerror = () => { loading.delete(src); el.remove(); reject(new Error('Could not load. Check your connection.')); };
        document.head.append(el);
      }));
    }
    return loading.get(src);
  }
  const nepaliWords = () => (FCPro.nepaliData?.words ? Promise.resolve() : need(`${here}data/nepali-words.js`));
  let nepaliFonts = null;
  /** Nepali letters need their font before they are measured. Without a connection the device's own font is used. */
  function loadNepaliFonts() {
    nepaliFonts = nepaliFonts || new Promise(resolve => {
      const el = document.createElement('link');
      el.rel = 'stylesheet'; el.href = NEPALI_FONTS;
      el.onload = async () => { try { await Promise.all(['400', '700'].flatMap(w => ['Sans', 'Serif'].map(f => document.fonts.load(`${w} 20px "Noto ${f} Devanagari"`, 'कि')))); } catch (_) {} resolve(); };
      el.onerror = resolve;
      document.head.append(el);
    });
    return Promise.race([nepaliFonts, new Promise(r => setTimeout(r, 4000))]);
  }
  const rgba = (hex, a) => `rgba(${[1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(',')},${a})`;

  function create({ state, stackEl, baseCanvas, overlayCanvas, paintBase, redrawOverlay, commitHistory, setTool, notify }) {
    const pages = new Map();   // page number -> model
    const letters = new Map(); // what each font of the document can draw
    let on = false, busy = '', open = null, hoverId = null, picking = null, boxes = [], ahead = false, run = 0, alive = true;
    let romanized = true, roman = '';

    const editor = document.createElement('div');
    editor.className = 'pdf-text-editor hidden';
    editor.spellcheck = false;
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('aria-multiline', 'true');
    editor.setAttribute('aria-label', 'Edit PDF text');
    editor.contentEditable = 'true';
    try { editor.contentEditable = 'plaintext-only'; } catch (_) { /* older browsers keep "true" */ }
    stackEl.append(editor);

    const model = () => pages.get(state.currentPage);
    const editsOf = number => state.edits[number] || {};
    const block = id => model()?.blocks.find(b => b.id === id);

    function tell() {
      const page = model();
      notify({
        on, busy, languages: on && page ? page.languages : [], empty: Boolean(on && !busy && page && !page.blocks.length),
        open: Boolean(open), style: open ? styleNow() : null, edited: Object.values(state.edits).reduce((n, e) => n + Object.keys(e).length, 0),
        canReset: Boolean(open && (editsOf(state.currentPage)[open.id] || open.dirty)), nepali: Boolean(page && /Nepali/.test((open ? T.languages(open.block.text) : page.languages).join())), romanized, picking: Boolean(picking)
      });
    }

    /* ---- The page behind ---- */
    const commandsOf = page => [...page._intentStates.values()].map(s => s.operatorList).find(l => l?.lastChunk);

    /** Draws the page with its edits. Called by the editor for every repaint. */
    async function draw(pdfPage, number, render, ctx, k) {
      const page = pages.get(number);
      const edits = live(number), hide = open && number === state.currentPage ? open.id : null;
      if (!page) { await render(); return; }
      const plan = T.plan(page, edits, hide);
      if (number === state.currentPage) boxes = plan.boxes;
      if (page.ops) T.applyToCommands(page, page.ops, plan);
      await render();
      const used = commandsOf(pdfPage);
      if (used && used !== page.ops) { page.ops = used; T.applyToCommands(page, used, plan); await render(); } // PDF.js had let go of its commands
      let clean = null;
      if (page.scan) { clean = document.createElement('canvas'); clean.width = ctx.canvas.width; clean.height = ctx.canvas.height; clean.getContext('2d', { willReadFrequently: true }).drawImage(ctx.canvas, 0, 0); }
      T.drawRest(ctx, plan, k, clean || ctx.canvas);
    }
    /** Edits of a page including the paragraph being typed in, so the text below moves while typing. */
    const live = number => (open && number === state.currentPage ? { ...editsOf(number), [open.id]: { runs: open.runs, align: open.align } } : editsOf(number));

    /* ---- Scanning ---- */
    async function scan() {
      const number = state.currentPage, mine = ++run;
      if (pages.has(number) && !pages.get(number).unread) { await paintBase(); readAhead(); return; }
      busy = 'Scanning'; tell();
      try {
        const pdfPage = await state.pdfDoc.getPage(number);
        await paintBase();
        const ops = commandsOf(pdfPage) || await pdfPage.getOperatorList();
        const page = pages.get(number) || T.readPage(pdfPage, ops, letters);
        page.ops = ops;
        if (page.unread) T.addReadWords(page, await pictureWords(pdfPage, page, mine));
        if (page.broken) { await nepaliWords().catch(() => {}); T.repairPage(page, FCPro.nepaliData?.words); }
        if (page.broken) { try { T.repairPage(page, (await pictureWords(pdfPage, page, mine)).map(w => w.text).join(' ')); } catch (_) { /* the squares stay, the letters on paper are untouched */ } }
        if (page.languages.some(l => l === 'Nepali' || l === 'Hindi')) { await loadNepaliFonts(); if (romanized) nepaliWords().catch(() => {}); }
        if (!alive) return;
        pages.set(number, page);
        if (mine !== run) return;
        boxes = T.plan(page, editsOf(number)).boxes;
      } catch (err) { if (mine === run && alive) { showToast(err.message || 'Could not read this page.', 'error'); } }
      if (mine !== run || !alive) return;
      busy = '';
      tell(); redrawOverlay();
      if (on && model() && !model().blocks.length) showToast('No text found on this page.', 'warning');
      readAhead();
    }

    async function pictureWords(pdfPage, page, mine) {
      await need(TESSERACT.src, TESSERACT.integrity);
      const scale = Math.min(300 / 72, Math.sqrt(1.4e7 / (page.w * page.h))), viewport = pdfPage.getViewport({ scale }), c = document.createElement('canvas');
      c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
      await pdfPage.render({ canvasContext: ctx, viewport }).promise;
      const say = t => { if (mine === run && busy !== t) { busy = t; tell(); } };
      say('Reading page');
      const words = await FCPro.ocr.readPicture(c, 'both', () => say('Loading reader'));
      return words.map(w => ({ text: w.text, x: w.x / scale, y: w.y / scale, w: w.w / scale, h: w.h / scale, color: T.inkColor(ctx, w.x, w.y, w.w, w.h) }));
    }

    /** Collects letters from the other pages, so typed words can use the document's own fonts. */
    async function readAhead() {
      if (ahead) return;
      ahead = true;
      try {
        for (let n = 1; n <= Math.min(state.totalPages, READ_AHEAD) && alive; n++) {
          if (pages.has(n)) continue;
          const p = await state.pdfDoc.getPage(n), ops = await p.getOperatorList();
          T.learn(T.walk(ops, p.getViewport({ scale: 1 }).transform, name => { try { return p.commonObjs.get(name); } catch (_) { return null; } }).shows, letters);
          await new Promise(r => setTimeout(r));
        }
      } catch (_) { /* only an improvement, never needed */ }
    }

    /* ---- Typing ---- */
    const fontOf = r => {
      const style = model().styles[r.s], own = !r.fam && r.b === style.b && r.i === style.i && style.font && !style.old && !LETTERS.test(r.t);
      return own ? { fontFamily: `"${style.font}", ${T.FAMILIES[r.kind]}`, fontWeight: '400', fontStyle: 'normal' } : { fontFamily: T.FAMILIES[r.fam || r.kind], fontWeight: r.b ? '700' : '400', fontStyle: r.i ? 'italic' : 'normal' };
    };
    function fill(runs) {
      editor.replaceChildren(...runs.map(r => {
        const el = document.createElement('span');
        el.run = r;
        el.textContent = r.t;
        Object.assign(el.style, { ...fontOf(r), fontSize: `${r.size * state.zoom}px`, color: rgba(r.color, r.op), textDecoration: r.u ? 'underline' : 'none' });
        return el;
      }));
    }
    /** What is in the editor now, as runs. New text takes the look of the text it was typed into. */
    function read() {
      const runs = [];
      let last = open.runs[0] || open.block.runs[0];
      const visit = (node, run) => {
        for (const n of node.childNodes) {
          if (n.nodeType === 3) { if (n.data) { last = run || last; runs.push({ ...last, t: n.data.replace(/\u00A0/g, ' ').replace(/\r/g, '') }); } } else if (n.nodeName === 'BR') runs.push({ ...(run || last), t: '\n' });
          else { if (n.nodeName === 'DIV' && runs.length) runs.push({ ...last, t: '\n' }); visit(n, n.run || run); }
        }
      };
      visit(editor, null);
      const tail = runs[runs.length - 1];
      if (tail?.t.endsWith('\n')) tail.t = tail.t.slice(0, -1); // browsers keep one extra break at the end
      return T.joinRuns(runs);
    }
    const lengthOf = node => (node.nodeType === 3 ? node.data.length : node.nodeName === 'BR' ? 1 : [...node.childNodes].reduce((n, c) => n + lengthOf(c), 0));
    function offsetOf(node, at) {
      let n = node.nodeType === 3 ? at : [...node.childNodes].slice(0, at).reduce((k, c) => k + lengthOf(c), 0);
      for (let el = node; el !== editor; el = el.parentNode) for (let s = el.previousSibling; s; s = s.previousSibling) n += lengthOf(s);
      return n;
    }
    function remember() {
      const s = global.getSelection();
      if (!open || !s.rangeCount || !editor.contains(s.anchorNode) || !editor.contains(s.focusNode)) return;
      const a = offsetOf(s.anchorNode, s.anchorOffset), b = offsetOf(s.focusNode, s.focusOffset);
      const next = [Math.min(a, b), Math.max(a, b)];
      if (next[0] === open.range[0] && next[1] === open.range[1]) return;
      open.range = next;
      tell();
    }
    function select([from, to]) {
      const point = at => {
        let left = at;
        const texts = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let node = null, n;
        while ((n = texts.nextNode())) { node = n; if (left <= n.data.length) return [n, left]; left -= n.data.length; }
        return node ? [node, node.data.length] : [editor, 0];
      };
      global.getSelection().setBaseAndExtent(...point(from), ...point(to));
    }
    /** Where a click on the page lands in the text. */
    function caretAt(x, y) {
      const p = document.caretPositionFromPoint?.(x, y), r = !p && document.caretRangeFromPoint?.(x, y);
      const node = p?.offsetNode || r?.startContainer, at = p?.offset ?? r?.startOffset;
      return node && editor.contains(node) ? offsetOf(node, at) : lengthOf(editor);
    }

    /** The same for a paragraph as printed, where the letters sit exactly where the PDF put them. */
    function wordAt(b, { clientX, clientY }) {
      const r = overlayCanvas.getBoundingClientRect(), x = (clientX - r.left) / state.zoom, y = (clientY - r.top) / state.zoom - (boxes.find(o => o.id === b.id)?.dy || 0);
      const line = b.lines.reduce((m, l) => (Math.abs(l.y - l.size * 0.3 - y) < Math.abs(m.y - m.size * 0.3 - y) ? l : m));
      let at = 0, best = null;
      b.words.forEach((w, i) => {
        if (i && !w.glue) at++;
        if (line.words.includes(w)) {
          const far = Math.max(w.x - x, x - w.x - w.w, 0);
          if (!best || far < best.far) best = { far, at: at + Math.round(Math.max(0, Math.min(1, (x - w.x) / w.w)) * w.t.length) };
        }
        at += w.t.length;
      });
      return best?.at ?? null;
    }

    function place() {
      const { block: b } = open, z = state.zoom, box = boxes.find(x => x.id === b.id), dy = box?.dy || 0;
      const align = open.align || b.align, slack = align === 'left' || align === 'justify' ? b.size * 0.06 : 0;
      Object.assign(editor.style, {
        left: `${b.left * z}px`, width: `${(b.right - b.left + slack) * z + 1}px`, textAlign: align, textIndent: `${b.first * z}px`,
        fontSize: `${b.size * z}px`, lineHeight: `${b.leading / b.size}`, top: '0px', caretColor: open.runs[0]?.color || '#000'
      });
      // Line the browser's first baseline up with the page's
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0;text-indent:0';
      editor.prepend(probe);
      const base = probe.getBoundingClientRect().bottom - editor.getBoundingClientRect().top;
      probe.remove();
      editor.style.top = `${(b.y + dy) * z - base}px`;
    }

    function start(id, event) {
      close();
      const b = block(id);
      if (!b) return;
      const runs = (editsOf(state.currentPage)[id] || b).runs.map(r => ({ ...r }));
      open = { id, block: b, runs, align: editsOf(state.currentPage)[id]?.align || null, range: [0, 0], dirty: false, bottom: null };
      fill(runs);
      editor.classList.remove('hidden');
      place();
      editor.focus({ preventScroll: true });
      const at = event ? (editsOf(state.currentPage)[id] ? null : wordAt(b, event)) ?? caretAt(event.clientX, event.clientY) : lengthOf(editor);
      select([at, at]);
      open.range = [at, at];
      roman = '';
      open.bottom = bottom();
      paintBase();
      redrawOverlay(); tell();
    }
    const bottom = () => T.layout(open.block, { runs: open.runs, align: open.align }, model()).lines.length + open.runs.reduce((n, r) => Math.max(n, r.size), 0) / 1000;

    function typed() {
      open.runs = read(); open.dirty = true;
      if (!editor.firstChild) open.runs = [];
      const now = bottom();
      if (now !== open.bottom) { open.bottom = now; paintBase().then(redrawOverlay); } // the lines below make room
      remember();
      tell();
    }

    const plain = runs => JSON.stringify(T.joinRuns(runs));
    function close() {
      if (!open) return;
      const { id, block: b, align } = open, number = state.currentPage, runs = open.runs;
      const before = JSON.stringify(state.edits);
      const mine = { ...editsOf(number) };
      if (plain(runs) === plain(b.runs) && (!align || align === b.align)) delete mine[id]; else mine[id] = { runs: runs.map(r => ({ ...r })), ...(align ? { align } : {}) };
      state.edits = { ...state.edits, [number]: mine };
      if (!Object.keys(mine).length) delete state.edits[number];
      open = null; picking = null;
      paintBase().then(() => { if (!open) { editor.classList.add('hidden'); editor.replaceChildren(); } redrawOverlay(); });
      if (before !== JSON.stringify(state.edits)) commitHistory();
      tell();
    }

    /* ---- Look of the text ---- */
    function styleNow() {
      const [from, to] = open.range;
      let at = 0;
      const list = open.runs.length ? open.runs : open.block.runs;
      for (const r of list) { at += r.t.length; if (from < at || (from === to && from <= at)) return r; }
      return list[list.length - 1];
    }
    /** Changes the chosen words, or the whole paragraph when nothing is selected. */
    function restyle(patch) {
      if (!open) return;
      const [from, to] = open.range, all = from === to, runs = [];
      let at = 0;
      for (const r of open.runs) {
        const a = all ? 0 : Math.max(0, Math.min(r.t.length, from - at)), z = all ? r.t.length : Math.max(0, Math.min(r.t.length, to - at));
        at += r.t.length;
        if (z <= a) { runs.push(r); continue; }
        runs.push({ ...r, t: r.t.slice(0, a) }, { ...r, ...patch, t: r.t.slice(a, z) }, { ...r, t: r.t.slice(z) });
      }
      open.runs = T.joinRuns(runs);
      open.dirty = true;
      const had = document.activeElement === editor;
      fill(open.runs);
      place();
      if (had) select(open.range);
      const now = bottom();
      if (now !== open.bottom) { open.bottom = now; paintBase(); }
      tell();
    }

    /* ---- Nepali typed with English letters ---- */
    editor.addEventListener('beforeinput', e => {
      if (e.inputType === 'insertText' && /^[A-Za-z]$/.test(e.data || '')) { roman += e.data; return; }
      const ends = (e.inputType === 'insertText' && /^[\s.,!?;:)]$/.test(e.data || '')) || /insert(LineBreak|Paragraph)/.test(e.inputType);
      const word = roman;
      if (e.inputType === 'deleteContentBackward') { roman = roman.slice(0, -1); return; }
      roman = '';
      if (!ends || !word || !romanized || !FCPro.nepaliData?.words || !/Nepali/.test(T.languages(open.block.text).join())) return;
      const s = global.getSelection(), node = s.anchorNode;
      if (!s.isCollapsed || node?.nodeType !== 3 || !node.data.slice(0, s.anchorOffset).endsWith(word)) return;
      const nepali = FCPro.nepaliText.romanizedToUnicode(word), from = s.anchorOffset - word.length;
      node.replaceData(from, word.length, nepali);
      s.collapse(node, from + nepali.length);
    });
    editor.addEventListener('input', typed);
    editor.addEventListener('pointerdown', () => { roman = ''; });
    editor.addEventListener('keydown', e => {
      e.stopPropagation();
      const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (/^(arrow|home|end|page)/.test(key)) roman = '';
      if (key === 'escape') { e.preventDefault(); close(); } else if (mod && 'biu'.includes(key) && key.length === 1) { e.preventDefault(); restyle({ [key]: !styleNow()[key] }); }
    });
    editor.addEventListener('paste', e => {
      e.preventDefault(); roman = '';
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r/g, ''));
    });
    document.addEventListener('selectionchange', remember);

    /* ---- Mouse on the page ---- */
    const hit = pt => {
      const x = pt.px / state.zoom, y = pt.py / state.zoom;
      return boxes.filter(b => !b.gone && x > b.x - 4 && x < b.x + b.w + 4 && y > b.y - 2 && y < b.y + b.h + 2).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    };
    function press(pt, event) {
      if (picking) {
        const r = baseCanvas.width / Math.max(1, overlayCanvas.width), [red, green, blue] = baseCanvas.getContext('2d').getImageData(Math.floor(pt.px * r), Math.floor(pt.py * r), 1, 1).data;
        const use = picking; picking = null;
        editor.classList.remove('picking');
        use(`#${[red, green, blue].map(v => v.toString(16).padStart(2, '0')).join('')}`);
        overlayCanvas.style.cursor = 'default';
        tell();
        return true;
      }
      if (!on) return false;
      const b = !busy && hit(pt), touch = event.touches?.[0] || event;
      if (b) start(b.id, touch); else close();
      return true;
    }
    function hover(pt) {
      if (picking) { overlayCanvas.style.cursor = 'crosshair'; return true; }
      if (!on) return false;
      const b = hit(pt);
      overlayCanvas.style.cursor = b ? 'text' : 'default';
      if ((b?.id || null) !== hoverId) { hoverId = b?.id || null; redrawOverlay(); }
      return true;
    }
    function outline(ctx) {
      if (!on || busy) return;
      const z = state.zoom;
      ctx.save();
      for (const b of boxes) {
        if (b.gone || b.id === open?.id) continue;
        const near = b.id === hoverId;
        ctx.strokeStyle = near ? '#2563eb' : 'rgba(37, 99, 235, 0.42)';
        ctx.lineWidth = near ? 1.5 : 1;
        ctx.setLineDash(near ? [] : [3, 3]);
        if (near) { ctx.fillStyle = 'rgba(37, 99, 235, 0.07)'; ctx.fillRect((b.x - 2) * z, b.y * z, (b.w + 4) * z, b.h * z); }
        ctx.strokeRect((b.x - 2) * z, b.y * z, (b.w + 4) * z, b.h * z);
      }
      ctx.restore();
    }

    return {
      draw, press, hover, outline, close, restyle,
      active: () => on,
      isOpen: () => Boolean(open),
      model,
      start,
      async begin() { setTool('edittext'); state.selectedId = null; on = true; await scan(); },
      stop() { if (!on) return; close(); on = false; busy = ''; run++; hoverId = null; picking = null; tell(); redrawOverlay(); },
      changed() { redrawOverlay(); tell(); },
      async beforePage() { boxes = []; },
      async afterPage() { if (on) await scan(); },
      reset() {
        if (!open) return;
        open.runs = open.block.runs.map(r => ({ ...r })); open.align = null;
        close();
      },
      pick(use) { picking = picking ? null : use; editor.classList.toggle('picking', Boolean(picking)); tell(); },
      setRomanized(v) { romanized = v; if (v) nepaliWords().catch(() => {}); tell(); },
      focus() { if (open) { editor.focus({ preventScroll: true }); select(open.range); } },
      async save(file, onProgress) {
        close();
        const todo = {};
        for (const [n, edits] of Object.entries(state.edits)) if (pages.has(Number(n))) todo[n] = { page: pages.get(Number(n)), edits };
        if (!Object.keys(todo).length) return file;
        const { blob, covered } = await T.save(file, todo, onProgress);
        if (covered.length) showToast(`Page ${covered.join(', ')}: the old text is covered, not removed.`, 'warning', 6000);
        return blob;
      },
      destroy() { alive = false; run++; document.removeEventListener('selectionchange', remember); editor.remove(); FCPro.ocr?.stopReaders?.(); }
    };
  }

  FCPro.textEditor = { create };
})(window);
