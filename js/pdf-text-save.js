/* ==========================================================================
   Toolkit Pro — PDF text editing: saving
   Rewrites the page's own content: edited letters are taken out of the file
   (not covered) and the new text is written in their place, with the PDF's
   own fonts wherever they have the letters.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const T = FCPro.pdfText;

  const isSpace = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const isDelimiter = c => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
  const num = v => (Math.abs(v) < 1e-6 ? '0' : String(Math.round(v * 1e5) / 1e5));
  const hexByte = b => b.toString(16).padStart(2, '0');
  const hexBytes = bytes => Array.from(bytes, hexByte).join('');

  function joinBytes(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  /* ---- Reading a content stream --------------------------------------------- */

  /** Calls onOp(name, operands, start, end) for each operator. Strings arrive as bytes. */
  function readContent(b, onOp) {
    let i = 0, args = [], start = -1;
    const n = b.length;
    const value = () => {
      while (i < n) {
        const c = b[i];
        if (isSpace(c)) { i++; continue; }
        if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
        break;
      }
      if (i >= n) return null;
      const from = i, c = b[i];
      if (c === 40) { // (string)
        const out = [];
        let depth = 1; i++;
        while (i < n && depth) {
          let d = b[i++];
          if (d === 92) {
            d = b[i++];
            const esc = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[d];
            if (esc !== undefined) out.push(esc);
            else if (d >= 48 && d <= 55) { let v = d - 48; for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + b[i++] - 48; out.push(v & 255); } else if (d === 13) { if (b[i] === 10) i++; } else if (d !== 10) out.push(d);
          } else if (d === 40) { depth++; out.push(d); } else if (d === 41) { if (--depth) out.push(d); } else if (d === 13) { if (b[i] === 10) i++; out.push(10); } else out.push(d);
        }
        return { from, str: Uint8Array.from(out) };
      }
      if (c === 60 && b[i + 1] !== 60) { // <hex>
        i++;
        let hex = '';
        while (i < n && b[i] !== 62) { const ch = String.fromCharCode(b[i++]); if (/[0-9a-f]/i.test(ch)) hex += ch; }
        i++;
        if (hex.length % 2) hex += '0';
        return { from, str: Uint8Array.from(hex.match(/../g) || [], h => parseInt(h, 16)) };
      }
      if (c === 91) { i++; const list = []; for (;;) { const v = value(); if (!v || v.close) break; list.push(v); } return { from, list }; }
      if (c === 60) { i += 2; const at = i; for (;;) { const v = value(); if (!v || v.closeDict) break; } return { from, dict: String.fromCharCode(...b.subarray(at, Math.min(i, at + 4000))) }; }
      if (c === 62 && b[i + 1] === 62) { i += 2; return { from, closeDict: true }; }
      if (c === 93) { i++; return { from, close: true }; }
      if (c === 47) {
        i++;
        let s = '';
        while (i < n && !isSpace(b[i]) && !isDelimiter(b[i])) s += String.fromCharCode(b[i++]);
        return { from, name: s.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) };
      }
      if (isDelimiter(c)) { i++; return { from, junk: true }; }
      let s = '';
      while (i < n && !isSpace(b[i]) && !isDelimiter(b[i])) s += String.fromCharCode(b[i++]);
      return /^[+\-.\d]/.test(s) ? { from, num: parseFloat(s) || 0 } : { from, word: s };
    };
    for (;;) {
      const v = value();
      if (!v) return;
      if (start < 0) start = v.from;
      if (v.word === undefined) { args.push(v); continue; }
      if (v.word === 'true' || v.word === 'false' || v.word === 'null') { args.push(v); continue; }
      if (v.word === 'BI') {
        // Picture data inside the stream: skip to EI
        while (i < n) { const w = value(); if (!w || w.word === 'ID') break; }
        i++;
        for (; i < n; i++) {
          if (b[i] !== 69 || b[i + 1] !== 73 || !isSpace(b[i - 1]) || (i + 2 < n && !isSpace(b[i + 2]))) continue;
          let plain = true;
          for (let k = i + 2; k < Math.min(n, i + 14); k++) if (b[k] > 126 || (b[k] < 32 && !isSpace(b[k]))) { plain = false; break; }
          if (plain) { i += 2; break; }
        }
        args = []; start = -1;
        continue;
      }
      onOp(v.word, args, start, i);
      args = []; start = -1;
    }
  }

  /* ---- Matching the file with what PDF.js read ------------------------------------ */

  /** Finds every text command of a page, also inside the forms it uses, in drawing order. */
  function mapContent(doc, bytes, resources, shared = { shows: [], paints: [], depth: 0 }, font = null) {
    const { PDFName, PDFDict, PDFRawStream, decodePDFRawStream } = global.PDFLib;
    const node = { bytes, resources, items: [], open: 0 };
    const part = (kind, name) => { const d = resources?.lookup(PDFName.of(kind)); return d instanceof PDFDict ? { raw: d.get(PDFName.of(name)), value: d.lookup(PDFName.of(name)) } : {}; };
    const stack = [], marks = [];
    let path = -1;
    readContent(bytes, (op, args, start, end) => {
      if (/^(m|re)$/.test(op) && path < 0) path = start;
      if (/^(f|F|f\*|S|s|B|B\*|b|b\*|n)$/.test(op)) {
        if (op !== 'n') { const p = { kind: 'paint', start, end, path: path < 0 ? null : bytes.subarray(path, start), op }; node.items.push(p); shared.paints.push(p); }
        path = -1;
      } else if (op === 'q') { stack.push(font); node.open++; } else if (op === 'Q') { if (stack.length) { font = stack.pop(); node.open--; } } else if (op === 'Tf') font = part('Font', args[0]?.name).raw || font;
      else if (op === 'gs') {
        const f = part('ExtGState', args[0]?.name).value?.lookup?.(PDFName.of('Font'));
        if (f?.get) font = f.get(0);
      } else if (op === 'BDC' || op === 'BMC') {
        const m = { start, end, hidden: /ActualText/.test(args[1]?.dict || ''), tag: args[0]?.name };
        if (args[1]?.name && part('Properties', args[1].name).value?.get?.(PDFName.of('ActualText'))) m.hidden = true;
        marks.push(m); if (m.hidden) node.items.push({ kind: 'mark', ...m, mark: m });
      } else if (op === 'EMC') marks.pop();
      else if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') {
        if (!font) return;
        const body = args[args.length - 1], list = body?.list ? body.list.filter(v => v.str || v.num !== undefined) : body?.str ? [body] : [];
        const show = { kind: 'show', op, start, end, list, font, args, marks: marks.filter(m => m.hidden) };
        node.items.push(show); shared.shows.push(show);
      } else if (op === 'Do') {
        const x = part('XObject', args[0]?.name), dict = x.value?.dict;
        if (!(x.value instanceof PDFRawStream) || dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Form') || shared.depth > 12) return;
        shared.depth++;
        const own = dict.lookup(PDFName.of('Resources'));
        const inner = mapContent(doc, decodePDFRawStream(x.value).decode(), own instanceof PDFDict ? own : resources, shared, font);
        shared.depth--;
        node.items.push({ kind: 'form', start, end, name: args[0].name, stream: x.value, node: inner });
      }
    });
    return node;
  }

  /** Bytes used for one letter in each command, or null when the two readings disagree. */
  function agree(shows, seen) {
    if (shows.length !== seen.length) return false;
    return shows.every((s, i) => {
      const bytes = s.list.reduce((n, v) => n + (v.str ? v.str.length : 0), 0), letters = seen[i].letters.length;
      if (!letters) { s.step = 1; return true; }
      s.step = bytes / letters;
      return Number.isInteger(s.step) && s.step >= 1 && s.step <= 4;
    });
  }

  /** The same text command without some of its letters; what stays keeps its place. */
  function without(show, seen, gone) {
    const out = [];
    let n = 0, keep = '';
    const flush = () => { if (keep) out.push(`<${keep}>`); keep = ''; };
    for (const v of show.list) {
      if (v.num !== undefined) { flush(); out.push(num(v.num)); continue; }
      for (let k = 0; k < v.str.length; k += show.step, n++) {
        if (gone.has(n)) { flush(); out.push(num(-seen.letters[n].adv * 1000)); } else keep += hexBytes(v.str.subarray(k, k + show.step));
      }
    }
    flush();
    const before = show.op === "'" ? 'T* ' : show.op === '"' ? `${num(show.args[0]?.num || 0)} Tw ${num(show.args[1]?.num || 0)} Tc T* ` : '';
    return ascii(`${before}[${out.join(' ')}] TJ`);
  }

  /** New bytes of a content stream, or null when nothing in it changed. */
  function rewrite(doc, node, changes) {
    const { PDFName, PDFDict } = global.PDFLib, ctx = doc.context;
    const parts = [], marks = new Set();
    const edits = [];
    const uses = new Map();
    for (const item of node.items) {
      if (item.kind === 'show' && changes.has(item)) { const c = changes.get(item); edits.push({ item, bytes: without(item, c.seen, c.gone) }); item.marks.forEach(m => marks.add(m)); }
      if (item.kind === 'paint' && changes.has(item)) edits.push({ item, bytes: ascii('n') });
      if (item.kind === 'form') {
        const made = rewrite(doc, item.node, changes);
        if (!uses.has(item.name)) uses.set(item.name, { all: 0, changed: 0 });
        uses.get(item.name).all++;
        if (!made) continue;
        uses.get(item.name).changed++;
        const dict = item.stream.dict.clone(ctx);
        ['Filter', 'DecodeParms', 'Length'].forEach(k => dict.delete(PDFName.of(k)));
        const entries = Object.fromEntries(dict.entries().map(([k, v]) => [k.decodeText?.() ?? k.asString().slice(1), v]));
        const stream = ctx.flateStream(made.bytes, entries);
        if (made.resources) stream.dict.set(PDFName.of('Resources'), made.resources);
        edits.push({ item, form: ctx.register(stream) });
      }
    }
    if (!edits.length) return null;
    for (const item of node.items) if (item.kind === 'mark' && marks.has(item.mark)) edits.push({ item, bytes: ascii(`/${item.tag || 'Span'} BMC`) });
    let resources = null;
    const forms = edits.filter(e => e.form);
    if (forms.length) {
      // Own copy of the list of forms, so other pages that share it are left alone
      resources = (node.resources || ctx.obj({})).clone(ctx);
      const list = resources.lookup(PDFName.of('XObject'), PDFDict).clone(ctx);
      resources.set(PDFName.of('XObject'), list);
      for (const e of forms) {
        let name = e.item.name;
        const use = uses.get(name);
        if (use.all > 1) { let k = 0; do name = `${e.item.name}e${k++}`; while (list.has(PDFName.of(name))); }
        list.set(PDFName.of(name), e.form);
        e.bytes = ascii(`/${PDFName.of(name).asString().slice(1)} Do`);
      }
      for (const [name, use] of uses) if (use.all > 1 && use.changed === use.all) list.delete(PDFName.of(name));
    }
    edits.sort((a, b) => a.item.start - b.item.start);
    let at = 0;
    for (const e of edits) { parts.push(node.bytes.subarray(at, e.item.start), e.bytes); at = e.item.end; }
    parts.push(node.bytes.subarray(at));
    return { bytes: joinBytes(parts), resources };
  }

  /* ---- Writing the new text ------------------------------------------------------------ */
  const latin = t => !FCPro.utils.hasNonWinAnsi(t) && !/[\u0000-\u001F\u007F-\u009F]/.test(t);

  /** A word drawn by the browser, which knows how to join Nepali letters. */
  async function wordPicture(q) {
    const k = Math.min(8, 1400 / Math.max(1, q.w), 600 / q.run.size), pad = q.run.size * 0.25;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil((q.w + pad * 2) * k)); c.height = Math.max(2, Math.ceil(q.run.size * 1.75 * k));
    const ctx = c.getContext('2d');
    ctx.font = T.cssFont(q.run, q.run.size * k);
    ctx.fillStyle = q.run.color;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(q.text, pad * k, q.run.size * 1.2 * k);
    return { bytes: await pngBytes(c), x: q.x - pad, y: q.y + c.height / k - q.run.size * 1.2, w: c.width / k, h: c.height / k };
  }
  const pngBytes = canvas => new Promise((res, rej) => canvas.toBlob(b => (b ? b.arrayBuffer().then(a => res(new Uint8Array(a)), rej) : rej(new Error('Could not draw the text.'))), 'image/png'));

  /** Drops everything nothing points to any more, so the old text is really gone from the file. */
  function sweep(doc) {
    const { PDFRef, PDFDict, PDFArray } = global.PDFLib, ctx = doc.context, seen = new Set();
    const todo = Object.values(ctx.trailerInfo).filter(Boolean);
    while (todo.length) {
      const v = todo.pop();
      if (v instanceof PDFRef) { if (!seen.has(v.tag)) { seen.add(v.tag); const o = ctx.lookup(v); if (o) todo.push(o); } } else if (v instanceof PDFDict) { for (const [, x] of v.entries()) todo.push(x); } else if (v instanceof PDFArray) { for (const x of v.asArray()) todo.push(x); } else if (v?.dict instanceof PDFDict) todo.push(v.dict);
    }
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
  }

  /**
   * pages: { pageNumber: { page, edits } } from js/pdf-text.js.
   * Returns { blob, covered } where covered lists pages whose old text could only be covered.
   */
  async function save(file, pages, onProgress) {
    const L = global.PDFLib, { PDFName, PDFDict, PDFArray } = L;
    const doc = await FCPro.pdfEngine.loadPdfLibDoc(file), ctx = doc.context;
    const covered = [], standard = new Map();
    let pictures = null, blank = null;
    const keys = Object.keys(pages).filter(k => Object.keys(pages[k].edits).length);
    for (let at = 0; at < keys.length; at++) {
      const number = Number(keys[at]), { page, edits } = pages[number];
      onProgress?.(at + 1, keys.length, `Page ${number}…`);
      const plan = T.plan(page, edits), leaf = doc.getPage(number - 1).node;
      const inherited = leaf.Resources() || ctx.obj({});
      const contents = leaf.Contents(), streams = contents instanceof PDFArray ? contents.asArray().map(r => ctx.lookup(r)) : contents ? [contents] : [];
      const old = joinBytes(streams.filter(Boolean).flatMap(s => [s instanceof L.PDFRawStream ? L.decodePDFRawStream(s).decode() : s.getUnencodedContents?.() || new Uint8Array(0), ascii('\n')]));
      const shared = { shows: [], paints: [], depth: 0 }, map = mapContent(doc, old, inherited, shared);
      const matched = agree(shared.shows, page.shows);
      const painted = matched && shared.paints.length === page.paints.length;
      const fonts = new Map(); // PDF.js font name -> { raw, step, key }
      let body = old, resources = inherited;
      if (matched) {
        shared.shows.forEach((s, i) => { if (!fonts.has(page.shows[i].font) && page.shows[i].letters.length) fonts.set(page.shows[i].font, { raw: s.font, step: s.step }); });
        const changes = new Map();
        shared.shows.forEach((s, i) => { const gone = plan.gone.get(page.shows[i]); if (gone) changes.set(s, { seen: page.shows[i], gone }); });
        if (painted) plan.unpaint.forEach(p => changes.set(shared.paints[p.n], true));
        const made = rewrite(doc, map, changes);
        if (made) { body = made.bytes; resources = made.resources || inherited; }
      } else covered.push(number);

      // New text goes on top, in page coordinates
      resources = resources.clone(ctx);
      const own = kind => { const d = resources.lookup(PDFName.of(kind)), copy = d instanceof PDFDict ? d.clone(ctx) : ctx.obj({}); resources.set(PDFName.of(kind), copy); return copy; };
      const list = { Font: own('Font'), XObject: own('XObject'), ExtGState: own('ExtGState') };
      const fresh = (kind, prefix, value) => { let k = 0; while (list[kind].has(PDFName.of(`${prefix}${k}`))) k++; list[kind].set(PDFName.of(`${prefix}${k}`), value); return `/${prefix}${k}`; };
      const back = T.invert(page.V), out = [], states = new Map(), stdKeys = new Map();
      const matrix = (a, b, c, d, x, y) => T.mul(back, [a, b, c, d, x, y]).map(num).join(' ');
      const color = hex => `${[1, 3, 5].map(k => num(parseInt(hex.slice(k, k + 2), 16) / 255)).join(' ')} rg`;
      const clear = op => { const k = num(op); if (!states.has(k)) states.set(k, fresh('ExtGState', 'TkG', ctx.obj({ Type: 'ExtGState', ca: op, BM: 'Normal' }))); return `${states.get(k)} gs`; };
      const picture = (ref, x, y, w, h) => `q ${matrix(w, 0, 0, -h, x, y)} cm ${fresh('XObject', 'TkI', ref)} Do Q`;
      const getStandard = async run => {
        const fam = run.fam || run.kind, name = { sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'], serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'], mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'] }[fam][(run.b ? 1 : 0) + (run.i ? 2 : 0)];
        if (!standard.has(name)) standard.set(name, await doc.embedFont(L.StandardFonts[name]));
        if (!stdKeys.has(name)) stdKeys.set(name, fresh('Font', 'TkS', standard.get(name).ref));
        return { font: standard.get(name), key: stdKeys.get(name) };
      };

      let clean = null;
      const scale = 4;
      const original = async () => {
        if (clean) return clean;
        pictures = pictures || await FCPro.pdfEngine.loadPdfJsDoc(file);
        clean = (await FCPro.pdfEngine.renderPdfPageToCanvas(pictures, number, { scale: Math.min(scale, Math.sqrt(3e7 / (page.w * page.h))), background: '#FFFFFF' })).canvas;
        return clean;
      };
      const patches = plan.patches.slice();
      if (!matched) for (const b of plan.boxes) { const blk = b.block; if (edits[b.id] || b.dy) patches.push({ x: blk.x1 - 1, y: blk.y - blk.size, w: blk.x2 - blk.x1 + 2, h: blk.bottom - blk.y + blk.size * 1.3 }); }
      for (const r of patches) {
        const pic = await original(), k = pic.width / page.w;
        out.push(`${clear(1)} ${color(T.paperColor(pic.getContext('2d'), r.x * k, r.y * k, r.w * k, r.h * k))} q ${matrix(1, 0, 0, 1, 0, 0)} cm ${[r.x, r.y, r.w, r.h].map(num).join(' ')} re f Q`);
      }
      if (painted) for (const { paint, dy } of plan.marks) {
        const src = shared.paints[paint.n];
        if (src.path) out.push(`${clear(paint.op)} ${color(paint.color || '#000000')} q ${T.mul(back, T.mul([1, 0, 0, 1, 0, dy], paint.ctm)).map(num).join(' ')} cm`, src.path, `${src.op} Q`);
      }
      const hidden = [];
      for (const q of plan.pieces) {
        const style = `${clear(q.run.op)} ${color(q.run.color)}`;
        if (q.kind === 'g' && fonts.has(q.font)) {
          const f = fonts.get(q.font);
          f.key = f.key || fresh('Font', 'TkF', f.raw);
          const text = T.spaced(q.letters, l => `<${l.g.originalCharCode.toString(16).padStart(f.step * 2, '0').slice(-f.step * 2)}>`).map(v => (typeof v === 'number' ? num(v) : v)).join(' ').replace(/> </g, '');
          out.push(`${style} BT ${f.key} ${num(q.run.size)} Tf ${matrix(q.hs, 0, q.skew, -1, q.x, q.y)} Tm [${text}] TJ ET`);
        } else if (q.kind === 'g' || q.kind === 't') {
          const text = q.text ?? q.letters.map(l => l.g.unicode).join('');
          if (latin(text)) {
            const { font, key } = await getStandard(q.run), natural = font.widthOfTextAtSize(text, q.run.size) || q.w, squeeze = Math.max(0.7, Math.min(1.4, q.w / natural));
            out.push(`${style} BT ${key} ${num(q.run.size)} Tf ${matrix(squeeze, 0, 0, -1, q.x, q.y)} Tm ${font.encodeText(text).toString()} Tj ET`);
          } else {
            const p = await wordPicture({ ...q, text });
            out.push(`${clear(q.run.op)} ${picture((await doc.embedPng(p.bytes)).ref, p.x, p.y, p.w, p.h)}`);
            hidden.push({ text, x: q.x, y: q.y - q.run.size * 0.78, w: q.w, h: q.run.size });
          }
        } else if (q.kind === 'u') out.push(`${style} q ${matrix(1, 0, 0, 1, 0, 0)} cm ${[q.x, q.y, q.w, q.h].map(num).join(' ')} re f Q`);
        else if (q.kind === 'c') {
          const pic = await original(), k = pic.width / page.w, c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(q.crop.w * k)); c.height = Math.max(1, Math.round(q.crop.h * k));
          c.getContext('2d').drawImage(pic, q.crop.x * k, q.crop.y * k, q.crop.w * k, q.crop.h * k, 0, 0, c.width, c.height);
          out.push(`${clear(1)} ${picture((await doc.embedPng(await pngBytes(c))).ref, q.x + q.left, q.y + q.top + q.crop.h, q.crop.w, q.crop.h)}`);
        }
      }
      const stream = ctx.register(ctx.flateStream(joinBytes([ascii('q\n'), body, ascii(`\n${'Q '.repeat(1 + Math.max(0, map.open))}\nq\n`), ...out.flatMap(o => [typeof o === 'string' ? ascii(o) : o, ascii('\n')]), ascii('Q\n')])));
      leaf.set(PDFName.of('Contents'), ctx.obj([stream]));
      leaf.set(PDFName.of('Resources'), resources);
      if (hidden.length && FCPro.ocr?.addTextLayer) {
        // Keeps words drawn as pictures searchable and copyable
        blank = blank || FCPro.ocr.blankFont(doc);
        FCPro.ocr.addTextLayer(doc.getPage(number - 1), blank, hidden, (x, y) => [back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]]);
      }
    }
    await doc.flush();
    sweep(doc);
    await pictures?.destroy?.();
    return { blob: new Blob([await doc.save()], { type: 'application/pdf' }), covered };
  }

  FCPro.pdfText.save = save;
  FCPro.pdfText.readContent = readContent;
})(window);
