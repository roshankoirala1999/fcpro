/* ==========================================================================
   Toolkit Pro — PDF text editing: reading a page and laying text out again
   - Reads every letter of a page with its font, size and color, and groups
     letters into words, lines and paragraphs.
   - Lays an edited paragraph out again the way a word processor does. Words
     that were not touched keep their own letters from the PDF's own fonts.
   - Previews the result by changing the page's drawing commands, so the
     screen shows the page itself and not a cover on top of it.
   Saving is in js/pdf-text-save.js.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});

  const OLD_FONTS = /preeti|kantipur|sagarmatha|himali|ganess|aakriti|navjeevan|pcs ?nepali|shangrila/i;
  const DEVA = /[\u0900-\u097F]/;
  const CJK = /[\u3040-\u30FF\u3400-\u9FFF\uF900-\uFAFF]/;
  // Scripts whose letters join or change shape: one letter cannot simply be placed after another
  const JOINED = /[\u0590-\u109F\u1780-\u17FF\u200B-\u200F]/;
  const LIST_START = /^([•▪◦●○■–—*-]|\(?(\d{1,3}|[०-९]{1,3}|[a-zA-Zक-ह])[.)।])$/;

  /* ---- Matrices ------------------------------------------------------------- */
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
  ];
  const invert = ([a, b, c, d, e, f]) => {
    const k = a * d - b * c;
    return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
  };
  const same = (m, n) => m.every((v, i) => Math.abs(v - n[i]) < 1e-4);
  const median = list => { const s = list.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

  /* ---- Fonts on screen --------------------------------------------------------- */
  const FAMILIES = {
    sans: 'Helvetica, Arial, "Liberation Sans", "Noto Sans Devanagari", sans-serif',
    serif: '"Times New Roman", Times, "Liberation Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", serif',
    mono: '"Courier New", Courier, "Liberation Mono", "Noto Sans Devanagari", monospace'
  };
  const cssFont = (run, size) => `${run.i ? 'italic ' : ''}${run.b ? '700' : '400'} ${size}px ${FAMILIES[run.fam || run.kind] || FAMILIES.sans}`;
  let measurer = null;
  /** Width in em, so one measurement serves every size. */
  function textEm(text, run) {
    measurer = measurer || document.createElement('canvas').getContext('2d');
    measurer.font = cssFont(run, 100);
    return measurer.measureText(text).width / 100;
  }

  /* ---- Language ------------------------------------------------------------------ */
  const HINDI = /(^|\s)(है|हैं|में|और|से|यह|नहीं|था|थे|की|के|का|लिए)(?=[\s।,]|$)/g;
  const NEPALI = /(छ|छन्|हो|गर्न|भएको|लाई|हरू|हरु|को|मा|ले|पनि|यो)(?=[\s।,]|$)/g;
  const SCRIPTS = [
    ['English', /[A-Za-z\u00C0-\u024F]/g], ['Devanagari', /[\u0900-\u097F]/g], ['Bengali', /[\u0980-\u09FF]/g], ['Arabic', /[\u0600-\u06FF]/g],
    ['Japanese', /[\u3040-\u30FF]/g], ['Chinese', /[\u4E00-\u9FFF]/g], ['Korean', /[\uAC00-\uD7AF]/g], ['Cyrillic', /[\u0400-\u04FF]/g], ['Greek', /[\u0370-\u03FF]/g], ['Tamil', /[\u0B80-\u0BFF]/g]
  ];
  /** Languages found in a text, the most used first. */
  function languages(text) {
    const count = SCRIPTS.map(([name, re]) => [name, (String(text).match(re) || []).length]);
    const total = count.reduce((n, c) => n + c[1], 0);
    return count.filter(c => c[1] >= Math.max(1, total * 0.03)).sort((a, b) => b[1] - a[1]).map(([name]) => {
      if (name !== 'Devanagari') return name;
      return (text.match(HINDI) || []).length > (text.match(NEPALI) || []).length ? 'Hindi' : 'Nepali';
    });
  }

  /** Outer box of a path command: its points, with curves counted by their handles. */
  function extent([kinds, c]) {
    const O = global.pdfjsLib.OPS, X = [], Y = [];
    let k = 0;
    for (const fn of kinds) {
      if (fn === O.rectangle) { X.push(c[k], c[k] + c[k + 2]); Y.push(c[k + 1], c[k + 1] + c[k + 3]); k += 4; continue; }
      const pairs = fn === O.curveTo ? 3 : fn === O.curveTo2 || fn === O.curveTo3 ? 2 : fn === O.closePath ? 0 : 1;
      for (let i = 0; i < pairs; i++) { X.push(c[k++]); Y.push(c[k++]); }
    }
    const low = l => l.reduce((a, b) => Math.min(a, b), Infinity), high = l => l.reduce((a, b) => Math.max(a, b), -Infinity);
    return X.length ? [low(X), low(Y), high(X), high(Y)] : null;
  }

  /* ---- Reading the drawing commands ------------------------------------------------ */

  /** Follows the page's drawing commands and returns every text command with its letters' places. */
  function walk(ops, V, getFont) {
    const O = global.pdfjsLib.OPS;
    const shows = [], paints = [], images = [], stack = [];
    const PAINT = new Map([[O.fill, 'f'], [O.eoFill, 'f*'], [O.stroke, 'S'], [O.closeStroke, 's'], [O.fillStroke, 'B'], [O.eoFillStroke, 'B*'], [O.closeFillStroke, 'b'], [O.closeEOFillStroke, 'b*']]);
    let path = null;
    const spread = (x0, y0, x1, y1) => { const p = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [s.ctm[0] * x + s.ctm[2] * y + s.ctm[4], s.ctm[1] * x + s.ctm[3] * y + s.ctm[5]]); const X = p.map(q => q[0]), Y = p.map(q => q[1]); return { x1: Math.min(...X), x2: Math.max(...X), y1: Math.min(...Y), y2: Math.max(...Y) }; };
    let s = { ctm: V.slice(), tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lx: 0, ly: 0, font: null, size: 0, tc: 0, tw: 0, th: 1, lead: 0, rise: 0, mode: 0, color: '#000000', op: 1 };
    let skip = 0; // inside an annotation or a mask: not part of the page's own text
    const push = () => stack.push({ ...s }), pop = () => { if (stack.length) s = stack.pop(); };
    const move = (x, y) => { s.x = s.lx += x; s.y = s.ly += y; };
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], a = ops.argsArray[i];
      if (fn === O.beginAnnotation) { skip++; push(); continue; }
      if (fn === O.endAnnotation) { skip--; pop(); continue; }
      if (fn === O.beginGroup) { push(); if (a[0]?.smask) skip++; continue; }
      if (fn === O.endGroup) { if (a[0]?.smask) skip--; pop(); continue; }
      if (PAINT.has(fn)) {
        if (!skip) paints.push({ n: paints.length, kind: PAINT.get(fn), fn, at: path?.at, args: path?.args, plain: path?.count === 1 && !path.clip, box: path?.box, ctm: s.ctm, color: s.color, op: s.op });
        path = null;
        continue;
      }
      switch (fn) {
        case O.constructPath: {
          const m = extent(a), box = m && spread(...m);
          if (path) { path.count++; if (box) path.box = { x1: Math.min(path.box.x1, box.x1), x2: Math.max(path.box.x2, box.x2), y1: Math.min(path.box.y1, box.y1), y2: Math.max(path.box.y2, box.y2) }; } else path = { at: i, args: a, box, count: 1 };
          break;
        }
        case O.clip: case O.eoClip: if (path) path.clip = true; break;
        case O.endPath: path = null; break;
        case O.paintImageXObject: case O.paintInlineImageXObject: case O.paintImageMaskXObject: if (!skip) images.push(spread(0, 0, 1, 1)); break;
        case O.save: push(); break;
        case O.restore: pop(); break;
        case O.transform: s.ctm = mul(s.ctm, a); break;
        case O.paintFormXObjectBegin: push(); if (a[0]) s.ctm = mul(s.ctm, a[0]); break;
        case O.paintFormXObjectEnd: pop(); break;
        case O.beginText: s.tm = [1, 0, 0, 1, 0, 0]; s.x = s.y = s.lx = s.ly = 0; break;
        case O.setCharSpacing: s.tc = a[0]; break;
        case O.setWordSpacing: s.tw = a[0]; break;
        case O.setHScale: s.th = a[0] / 100; break;
        case O.setLeading: s.lead = a[0]; break;
        case O.setTextRise: s.rise = a[0]; break;
        case O.setTextRenderingMode: s.mode = a[0]; break;
        case O.setFont: s.font = a[0]; s.size = a[1]; break;
        case O.setTextMatrix: s.tm = Array.from(a); s.x = s.y = s.lx = s.ly = 0; break;
        case O.moveText: move(a[0], a[1]); break;
        case O.setLeadingMoveText: s.lead = -a[1]; move(a[0], a[1]); break;
        case O.nextLine: move(0, -s.lead); break;
        case O.setFillRGBColor: s.color = `#${hex2(a[0])}${hex2(a[1])}${hex2(a[2])}`; break;
        case O.setFillColorN: case O.shadingFill: if (fn === O.setFillColorN) s.color = null; break;
        case O.setGState: for (const [k, v] of a[0]) { if (k === 'ca') s.op = v; else if (k === 'Font') [s.font, s.size] = v; } break;
        case O.showText: {
          if (skip) break;
          const font = getFont(s.font) || {}, show = { i, font: s.font, size: s.size, letters: [], glyphs: a[0], usable: !font.vertical && s.size > 0 };
          const wide = (font.fontMatrix || [0.001])[0];
          const base = mul(s.ctm, s.tm);
          let off = 0, n = 0;
          for (const g of a[0]) {
            if (typeof g === 'number') { off -= g / 1000 * s.size; continue; }
            if (!g) continue;
            const adv = s.size ? (g.width * wide * s.size + s.tc + (g.isSpace ? s.tw : 0)) / s.size : 0;
            const px = s.x + off * s.th, py = s.y + s.rise;
            show.letters.push({ show, n: n++, g, adv, w: g.width * wide, x: base[0] * px + base[2] * py + base[4], y: base[1] * px + base[3] * py + base[5] });
            off += adv * s.size;
          }
          show.m = [base[0] * s.size * s.th, base[1] * s.size * s.th, base[2] * s.size, base[3] * s.size]; // one em, on the page
          show.color = s.color; show.op = s.op; show.mode = s.mode;
          s.x += off * s.th;
          shows.push(show);
          break;
        }
        default:
      }
    }
    return { shows, paints, images, end: s.ctm };
  }

  const tidy = str => FCPro.pdfEngine.cleanPdfText(String(str || '').replace(/[\uFB00-\uFB06]/g, c => c.normalize('NFKC')).replace(/\u00A0/g, ' '));

  /** Nepali fonts often store the short i sign before its letter, in the order it is drawn. */
  const fixOrder = t => (/(^|[^\u0915-\u0939\u093C\u0958-\u095F])\u093F(?=[\u0915-\u0939\u0958-\u095F])/.test(t)
    ? t.replace(/\u093F((?:[\u0915-\u0939\u0958-\u095F]\u093C?\u094D)*[\u0915-\u0939\u0958-\u095F]\u093C?)/g, '$1\u093F') : t);

  /* ---- Letters to words ---------------------------------------------------------------- */
  function buildWords(shows, page, invisible) {
    const words = [], styles = page.styles, keys = new Map();
    const styleOf = show => {
      const size = Math.hypot(show.m[2], show.m[3]), hs = Math.hypot(show.m[0], show.m[1]) / size;
      const color = show.color || '#0f172a', key = [show.font, size.toFixed(2), hs.toFixed(3), (show.m[2] / size).toFixed(2), color, show.op].join('|');
      if (!keys.has(key)) {
        const f = page.font(show.font) || {}, tag = `${f.name || ''} ${show.font || ''}`;
        keys.set(key, styles.length);
        styles.push({
          font: show.font, size, hs, skew: show.m[2] / size, color, op: show.op,
          kind: f.fallbackName === 'monospace' || /courier|mono|consol/i.test(tag) ? 'mono' : f.fallbackName === 'serif' || /times|georgia|serif|cambria|garamond|roman|cmr|minion/i.test(tag) && !/sans/i.test(tag) ? 'serif' : 'sans',
          b: Boolean(f.bold || f.black) || /bold|black|heavy|demi|cmbx/i.test(tag), i: Boolean(f.italic) || /italic|oblique|cmti/i.test(tag), old: OLD_FONTS.test(tag)
        });
      }
      return keys.get(key);
    };
    let cur = null;
    const close = () => { if (cur) { cur.w = cur.end - cur.x; words.push(cur); } cur = null; };
    let last = null;
    for (const show of shows) {
      if (!show.usable || (show.mode === 3 || show.mode === 7) !== invisible) continue;
      const size = Math.hypot(show.m[2], show.m[3]);
      // Only level text that reads left to right
      if (!(show.m[0] > 0) || Math.abs(show.m[1]) > show.m[0] * 0.02 || show.m[3] > 0 || size < 1.5) continue;
      const s = styleOf(show);
      for (const l of show.letters) {
        const text = tidy(l.g.unicode);
        if (!text.trim()) { if (cur) cur.spaces.push(l); else last?.spaces.push(l); last = cur || last; close(); continue; }
        if (cur) {
          const gap = l.x - cur.end, lastLetter = cur.last;
          const near = !lastLetter.w && DEVA.test(lastLetter.g.unicode) ? size : size * 0.17;
          if (gap > near || l.x < cur.x - size * 0.5 || Math.abs(l.y - cur.y) > size * 0.12 || CJK.test(text) || CJK.test(lastLetter.g.unicode) || (/[-\u2010]$/.test(lastLetter.g.unicode) && cur.letters > 1)) {
            const glue = Math.abs(gap) <= near && Math.abs(l.y - cur.y) <= size * 0.5;
            last = cur; close();
            cur = { glue, x: l.x, y: l.y, end: l.x, parts: [], spaces: [], letters: 0 };
          }
        }
        if (!cur) cur = { glue: false, x: l.x, y: l.y, end: l.x, parts: [], spaces: [], letters: 0 };
        let part = cur.parts[cur.parts.length - 1];
        if (!part || part.s !== s) { part = { s, t: '', letters: [], dx: l.x - cur.x }; cur.parts.push(part); }
        part.t += text;
        part.letters.push({ show, n: l.n, g: l.g, w: l.w, at: (l.x - cur.x - part.dx) / (size * styles[s].hs) });
        cur.end = Math.max(cur.end, l.x + l.w * size * styles[s].hs);
        cur.last = l; cur.letters++;
      }
    }
    close();
    for (const w of words) {
      const convert = FCPro.nepaliText?.preetiToUnicode;
      if (convert && w.parts.every(p => styles[p.s].old)) {
        // Old Nepali fonts hide Nepali behind English letters
        if (w.parts.length === 1) w.parts[0].t = convert(w.parts[0].t);
        else { const whole = convert(w.parts.map(p => p.t).join('')); w.parts.forEach((p, i) => { p.t = i ? '' : whole; }); }
      }
      if (w.parts.length === 1) w.parts[0].t = fixOrder(w.parts[0].t);
      w.t = w.parts.map(p => p.t).join('');
      w.size = Math.max(...w.parts.map(p => styles[p.s].size));
    }
    return words.filter(w => w.t);
  }

  /**
   * Many Nepali PDFs do not say which letters some joined shapes stand for. The missing
   * part is looked up in the Nepali word list, and what one word teaches helps the others.
   */
  function repair(words, list) {
    const MARK = '\u25A1';
    const broken = words.filter(w => w.parts.length === 1 && w.t.includes(MARK) && DEVA.test(w.t));
    if (!list || !broken.length) return false;
    const votes = new Map(), SYL = '(?:[\u0915-\u0939\u0958-\u095F]\u093C?\u094D)*[\u0915-\u0939\u0958-\u095F]\u093C?';
    const keyOf = (w, n) => { const l = w.parts[0].letters.filter(x => tidy(x.g.unicode).includes(MARK))[n]; return l ? `${l.show?.font}|${l.g.originalCharCode}` : ''; };
    const core = t => t.replace(/^[^\u0900-\u097F\u25A1]+|[^\u0900-\u097F\u25A1]+$|।/g, '');
    for (const w of broken) {
      const t = core(w.t), holes = t.split(MARK).length - 1;
      if (holes > 2) continue;
      // Each hole is either letters in place, or a short i drawn before its letter
      for (let form = 0; form < 2 ** holes; form++) {
        let n = 0, rest = t, source = '';
        const kinds = [];
        while (rest) {
          const at = rest.indexOf(MARK);
          if (at < 0) { source += rest; break; }
          source += rest.slice(0, at); rest = rest.slice(at + 1);
          if (form >> n & 1) { const m = rest.match(new RegExp(`^${SYL}`)); if (!m) { source = ''; break; } source += `${m[0]}\u093F`; rest = rest.slice(m[0].length); kinds.push('i'); } else { source += '([\u0900-\u097F]{1,5})'; kinds.push('x'); }
          n++;
        }
        if (!source) continue;
        const hit = new RegExp(`(?:^| )${source}(?= |$)`).exec(list) || (t.length > 4 && new RegExp(`(?:^| )${source}(?=[\u0900-\u097F])`).exec(list));
        if (!hit) continue;
        let g = 1;
        kinds.forEach((kind, i) => { const key = keyOf(w, i), value = kind === 'i' ? 'i' : hit[g++], m = votes.get(key) || votes.set(key, new Map()).get(key); m.set(value, (m.get(value) || 0) + (kind === 'i' ? 1.5 : 1) * (1 + t.length / 4)); });
      }
    }
    let fixed = false;
    for (const w of broken) {
      let n = 0, t = w.t, ok = true;
      const holes = t.split(MARK).length - 1;
      for (; n < holes; n++) {
        const m = votes.get(keyOf(w, n));
        if (!m) { ok = false; break; }
        const value = [...m].sort((a, b) => b[1] - a[1])[0][0];
        t = value === 'i' ? t.replace(new RegExp(`${MARK}(${SYL})`), '$1\u093F') : t.replace(MARK, value);
      }
      if (ok && !t.includes(MARK)) { w.t = w.parts[0].t = t; fixed = true; }
    }
    return fixed;
  }

  /* ---- Words to lines to paragraphs ------------------------------------------------------- */
  function buildBlocks(words, page, rules) {
    const rows = [];
    for (const w of words.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows.slice(-4).find(r => Math.abs(r.y - w.y) < 0.4 * Math.max(r.size, w.size));
      if (!row) rows.push({ y: w.y, size: w.size, words: [w] });
      else { row.words.push(w); if (w.size > row.size) { row.size = w.size; row.y = w.y; } }
    }
    const segs = [];
    rows.forEach((row, r) => {
      row.words.sort((a, b) => a.x - b.x);
      let seg = null;
      const open = w => { seg = { row: r, words: [w], x1: w.x, x2: w.x + w.w }; segs.push(seg); };
      for (const w of row.words) {
        if (!seg) { open(w); continue; }
        const size = Math.max(w.size, seg.words[seg.words.length - 1].size);
        const split = w.x - seg.x2 > size * 1.6 || rules.v.some(v => v.x > seg.x2 - 1 && v.x < w.x + 1 && v.y1 < w.y && v.y2 > w.y - size * 0.6);
        if (split) open(w); else { seg.words.push(w); seg.x2 = Math.max(seg.x2, w.x + w.w); }
      }
    });
    for (const s of segs) {
      const main = s.words.reduce((a, b) => (b.size > a.size ? b : a));
      s.size = main.size; s.y = main.y;
      s.words.forEach(w => { w.dy = w.y - s.y; });
      s.words[0].glue = false;
      s.bold = s.words.every(w => w.parts.every(p => page.styles[p.s].b));
      const inRow = segs.filter(o => o.row === s.row && o !== s);
      s.next = Math.min(Infinity, ...inRow.filter(o => o.x1 > s.x2).map(o => o.x1));
      const walls = rules.v.filter(v => v.y1 < s.y && v.y2 > s.y - s.size * 0.6);
      s.wallR = Math.min(Infinity, ...walls.filter(v => v.x >= s.x2 - 1).map(v => v.x));
      s.wallL = Math.max(-Infinity, ...walls.filter(v => v.x <= s.x1 + 1).map(v => v.x));
    }
    const pageRight = segs.length ? Math.max(...segs.map(s => s.x2)) : page.w, pageLeft = segs.length ? Math.min(...segs.map(s => s.x1)) : 0;
    const columnRight = s => Math.min(s.wallR - 2, Math.max(s.x2, ...segs.filter(o => Math.abs(o.x1 - s.x1) < s.size * 0.5 && (o.next < Infinity) === (s.next < Infinity) && Math.abs(o.y - s.y) < s.size * 22 && o.size < s.size * 1.1).map(o => o.x2)));
    const ruleBetween = (y1, y2, x1, x2) => rules.h.some(h => h.y > y1 && h.y < y2 && h.x1 < x2 && h.x2 > x1);

    const blocks = [];
    for (const s of segs) {
      let best = null;
      for (const b of blocks) {
        const l = b.lines[b.lines.length - 1], step = s.y - l.y;
        if (step <= s.size * 0.5 || step > s.size * 2.1 || l.x2 < s.x1 || l.x1 > s.x2) continue;
        if (!best || l.y > best.lines[best.lines.length - 1].y) best = b;
      }
      const fits = b => {
        const l = b.lines[b.lines.length - 1], step = s.y - l.y, one = b.lines.length === 1;
        if (Math.abs(s.size - b.size) > b.size * 0.08 || s.bold !== b.bold || LIST_START.test(s.words[0].t)) return false;
        if (!one && Math.abs(step - b.leading) > s.size * 0.18) return false;
        if (ruleBetween(l.y + s.size * 0.3, s.y - s.size * 0.75, s.x1, s.x2)) return false;
        if (s.next < l.x2) return false; // the row splits into cells under this line
        const shift = s.x1 - b.left, bullet = LIST_START.test(l.words[0].t);
        const level = Math.abs(shift) < s.size * 0.4, indented = one && shift < 0 && -shift < s.size * 4.5, hanging = one && bullet && shift > 0 && shift < s.size * 3.5;
        if (!level && !indented && !hanging) return false;
        const right = one ? Math.max(l.x2, s.x2, Math.min(columnRight(s), columnRight(l))) : Math.max(s.x2, b.right), cell = s.wallR < Infinity;
        const room = (cell ? s.wallR - 2 : right) - l.x2;
        if (!cell && right - Math.min(b.left, s.x1) < s.size * 17) return false; // narrow columns are usually lists of labels
        const first = s.words[0], tail = s.words[1]?.glue ? s.words[1].w : 0;
        // A sentence that plainly carries on
        if (!cell && /^[a-z]/.test(first.t) && !/[.:;!?]$/.test(l.words[l.words.length - 1].t) && room < (right - b.left) * 0.3) return true;
        return room < first.w + tail + s.size * 0.3 + (cell ? s.size * 0.6 : 0);
      };
      if (best && fits(best)) {
        if (best.lines.length === 1) { best.leading = s.y - best.lines[0].y; best.first = best.lines[0].x1 - s.x1; best.left = s.x1; }
        best.lines.push(s);
        best.right = Math.max(best.right, s.x2, Math.min(columnRight(s), columnRight(best.lines[0]), pageRight));
      } else blocks.push({ id: `b${blocks.length}`, lines: [s], left: s.x1, first: 0, right: s.x2, size: s.size, bold: s.bold, leading: s.size * 1.22 });
    }

    const singles = blocks.filter(b => b.lines.length === 1);
    const shares = (b, pick) => singles.filter(o => o !== b && Math.abs(pick(o) - pick(b)) < 1 && Math.abs(o.lines[0].y - b.lines[0].y) < 260).length;
    for (const b of blocks) {
      const l = b.lines[0], many = b.lines.length > 1;
      b.words = b.lines.flatMap((line, n) => line.words.map(w => Object.assign(w, { line: n })));
      b.y = l.y;
      b.align = 'left';
      if (many) {
        const body = b.lines.slice(0, -1), ends = body.map(x => x.x2);
        const gaps = body.map(x => lineGap(x)).filter(Boolean);
        if (body.length > 1 && Math.max(...ends) - Math.min(...ends) < 1.5 && Math.max(...gaps) - Math.min(...gaps) > b.size * 0.03) { b.align = 'justify'; b.right = Math.max(...ends); }
        b.space = b.align === 'justify' ? Math.min(...gaps) / b.size : (median(gaps) || b.size * 0.27) / b.size;
      } else {
        b.space = Math.min(0.6, (lineGap(l) || b.size * 0.27) / b.size);
        const cl = l.wallL > -Infinity && l.wallR < Infinity ? l.wallL : pageLeft, cr = l.wallL > -Infinity && l.wallR < Infinity ? l.wallR : pageRight;
        const mid = (l.x1 + l.x2) / 2, left = shares(b, o => o.left), right = shares(b, o => o.right), centre = shares(b, o => (o.left + o.right) / 2);
        if (l.x1 - cl > b.size && (Math.abs(mid - (cl + cr) / 2) < 1.5 || Math.abs(mid - page.w / 2) < 1.5) && left <= centre) b.align = 'center';
        else if (right > left && right > centre && l.x1 - cl > b.size) b.align = 'right';
        const limit = Math.min(l.next - b.size * 0.6, l.wallR - 2, Math.max(pageRight, l.x2));
        b.mid = mid; b.end = l.x2;
        b.right = Math.max(l.x2, limit);
        if (b.align === 'center') { const half = Math.max(mid - l.x1, Math.min(mid - Math.max(pageLeft, l.wallL + 2), b.right - mid)); b.left = mid - half; b.right = mid + half; }
        if (b.align === 'right') { b.left = Math.min(l.x1, Math.max(pageLeft, l.wallL + 2)); b.right = l.x2; }
      }
      b.space = Math.max(0.12, b.space);
      b.bottom = b.lines[b.lines.length - 1].y;
      b.x1 = Math.min(...b.lines.map(x => x.x1)); b.x2 = Math.max(...b.lines.map(x => x.x2));
    }
    attach(blocks, page);
    link(blocks, ruleBetween);
    return blocks;
  }

  /** Underlines belong to their words, bullets to their paragraph; other drawings hold a paragraph in place. */
  function attach(blocks, page) {
    const used = new Set();
    for (const b of blocks) { b.rules = []; b.marks = []; b.held = false; }
    for (const p of page.paints) {
      if (!p.box || !p.plain || !/^[fS]/.test(p.kind)) continue;
      const { x1, x2, y1, y2 } = p.box, mid = (y1 + y2) / 2;
      for (const b of blocks) {
        const line = b.lines.find(l => mid > l.y && mid < l.y + b.size * 0.32);
        if (line && y2 - y1 < b.size * 0.16 && x1 > line.x1 - b.size * 0.3 && x2 < line.x2 + b.size * 0.3) {
          const words = line.words.filter(w => Math.min(w.x + w.w, x2) - Math.max(w.x, x1) > w.w * 0.5);
          if (words.length) { words.forEach(w => { w.u = true; }); b.rules.push(p); used.add(p); break; }
        }
        const first = b.lines[0];
        if (p.kind[0] === 'f' && x2 - x1 < b.size * 1.2 && y2 - y1 < b.size * 1.2 && mid > first.y - b.size && mid < first.y + b.size * 0.1 && x2 <= first.x1 + 1 && first.x1 - x2 < b.size * 3) { b.marks.push(p); used.add(p); break; }
      }
    }
    const others = page.paints.filter(p => p.box && !used.has(p)).map(p => p.box).concat(page.images);
    for (const b of blocks) {
      const x1 = b.x1 - b.size * 2, x2 = b.x2 + 2, y1 = b.y - b.size * 0.8, y2 = b.bottom + b.size * 0.3;
      b.held = !page.scan && others.some(o => o.x1 < x2 && o.x2 > x1 && o.y1 < y2 && o.y2 > y1 && !(o.x1 <= b.x1 && o.x2 >= b.x2 && o.y2 - o.y1 > page.h * 0.5));
      b.runs = toRuns(b, page);
      b.text = b.runs.map(r => r.t).join('');
    }
  }

  const lineGap = line => { const g = []; line.words.forEach((w, i) => { const p = line.words[i - 1]; if (p && !w.glue) g.push(w.x - p.x - p.w); }); return median(g.filter(v => v > 0)); };

  /** Which paragraphs follow which, so they can make room for each other. */
  function link(blocks, ruleBetween) {
    for (const b of blocks) {
      b.after = [];
      for (const a of blocks) {
        const gap = b.y - b.size - a.bottom;
        if (a === b || a.bottom >= b.y - b.size * 0.5 || gap > Math.max(a.leading, b.leading) * 1.9) continue;
        if (Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) < Math.min(a.x2 - a.x1, b.x2 - b.x1) * 0.15) continue;
        if (ruleBetween(a.bottom + a.size * 0.3, b.y - b.size * 0.75, Math.max(a.x1, b.x1), Math.min(a.x2, b.x2))) continue;
        b.after.push(a);
      }
    }
  }

  const runFrom = (style, s) => ({ s, size: style.size, color: style.color, op: style.op, b: style.b, i: style.i, u: false, fam: '', kind: style.kind });
  const sameRun = (a, b) => ['s', 'size', 'color', 'op', 'b', 'i', 'u', 'fam'].every(k => a[k] === b[k]);
  function joinRuns(runs) {
    const out = [];
    for (const r of runs) { const p = out[out.length - 1]; if (!r.t) continue; if (p && sameRun(p, r)) p.t += r.t; else out.push({ ...r }); }
    return out;
  }
  function toRuns(b, page) {
    const runs = [];
    b.words.forEach((w, i) => w.parts.forEach((p, k) => {
      if (i && !k && !w.glue) runs.push({ ...(runs[runs.length - 1]), t: ' ', u: Boolean(w.u && b.words[i - 1].u) });
      if (p.t) runs.push({ ...runFrom(page.styles[p.s], p.s), u: Boolean(w.u), t: p.t });
    }));
    return joinRuns(runs);
  }

  /* ---- Opening a page --------------------------------------------------------------------------- */

  /**
   * Model of one page. `letters` is shared by all pages: it remembers which letters
   * each of the document's fonts can draw, for newly typed words.
   */
  function readPage(pdfPage, ops, letters) {
    const view = pdfPage.getViewport({ scale: 1 }), pdfjsLib = global.pdfjsLib;
    const font = name => { try { return pdfPage.commonObjs.get(name); } catch (_) { return null; } };
    const page = { V: view.transform, w: view.width, h: view.height, styles: [], font, letters, scan: false };
    const { shows, paints, images, end } = walk(ops, page.V, font);
    page.shows = shows; page.paints = paints; page.images = images; page.end = end; page.count = ops.fnArray.length;
    learn(shows, letters);
    const lines = FCPro.pdfEngine.extractVectorPrimitives(ops, pdfjsLib, page.w, page.h, page.V);
    const rules = { h: lines.hLines.concat(lines.fills.flatMap(f => [{ y: f.y1, x1: f.x1, x2: f.x2 }, { y: f.y2, x1: f.x1, x2: f.x2 }])), v: lines.vLines };
    page.rules = rules;
    let words = buildWords(shows, page, false);
    const count = list => list.reduce((n, w) => n + w.t.length, 0);
    if (lines.imageShare > 0.4 && count(words) < 25) {
      // A scan. If it already carries hidden searchable text, use that; otherwise it has to be read
      const hidden = buildWords(shows, page, true);
      page.scan = true;
      if (count(hidden) >= 25) words = words.concat(hidden.map(asPicture)); else page.unread = true;
    }
    setWords(page, words);
    page.broken = words.some(w => w.t.includes('\u25A1') && DEVA.test(w.t));
    return page;
  }
  /** list: Nepali words apart by spaces, from js/data/nepali-words.js or read from a picture of the page. */
  function repairPage(page, list) {
    const words = page.blocks.flatMap(b => b.words);
    if (repair(words, list)) setWords(page, words);
    page.broken = words.some(w => w.t.includes('\u25A1') && DEVA.test(w.t));
  }
  function setWords(page, words) {
    page.blocks = buildBlocks(words, page, page.rules);
    page.languages = languages(page.blocks.map(b => b.text).join(' '));
  }
  const asPicture = w => Object.assign(w, { crop: { x: w.x, y: w.y - w.size * 0.92, w: w.w, h: w.size * 1.22 } });

  /** Adds the words an OCR reader found on a scanned page. Places are in page units. */
  function addReadWords(page, found) {
    const words = found.filter(w => w.text.trim()).map(w => {
      const size = Math.round(w.h * 0.9 * 2) / 2, y = w.y + w.h * 0.78;
      const key = page.styles.findIndex(s => !s.font && Math.abs(s.size - size) < size * 0.16);
      const s = key >= 0 ? key : page.styles.push({ font: null, size, hs: 1, skew: 0, color: w.color || '#111111', op: 1, kind: 'sans', b: false, i: false }) - 1;
      return { t: w.text, glue: false, x: w.x, y, w: w.w, end: w.x + w.w, size: page.styles[s].size, spaces: [], parts: [{ s, t: w.text, letters: [], dx: 0 }], crop: { x: w.x - 0.5, y: w.y - w.h * 0.06, w: w.w + 1, h: w.h * 1.12 } };
    });
    // Serif or not, and the real size: the font whose letter widths agree best with the picture
    page.styles.forEach((style, s) => {
      const mine = style.font ? [] : words.filter(w => w.parts[0].s === s && w.t.length > 1);
      if (!mine.length) return;
      const tries = ['sans', 'serif'].map(kind => { const sizes = mine.map(w => w.w / textEm(w.t, { kind })), size = median(sizes); return { kind, size, off: median(sizes.map(v => Math.abs(v / size - 1))) + Math.abs(size / style.size - 1) * 0.1 }; });
      const pick = tries[1].off < tries[0].off ? tries[1] : tries[0];
      style.kind = pick.kind;
      if (Math.abs(pick.size / style.size - 1) < 0.3) { style.size = Math.round(pick.size * 10) / 10; words.forEach(w => { if (w.parts[0].s === s) w.size = style.size; }); }
    });
    page.unread = false;
    setWords(page, words);
  }

  function learn(shows, letters) {
    for (const { font, letters: list } of shows) {
      if (!letters.has(font)) letters.set(font, new Map());
      const known = letters.get(font);
      for (const { g, w } of list) if (w > 0 && g.unicode && !known.has(g.unicode) && (g.isInFont || g.isInFont === undefined)) known.set(g.unicode, { g, w });
    }
  }

  /* ---- Laying a paragraph out again ---------------------------------------------------------------- */
  const CUT = new RegExp(`[^\\S\\n]+|\\n|${CJK.source}|(?:(?!${CJK.source})\\S)+`, 'g');

  /** Runs to words, spaces and line breaks. */
  function tokens(runs) {
    const text = runs.map(r => r.t).join(''), out = [];
    let r = 0, start = 0;
    const partsOf = (from, to) => {
      const parts = [];
      let k = r, at = start;
      while (k < runs.length && at < to) {
        const a = Math.max(from, at), z = Math.min(to, at + runs[k].t.length);
        if (z > a) parts.push({ run: runs[k], t: text.slice(a, z) });
        at += runs[k].t.length; k++;
      }
      while (r < runs.length && start + runs[r].t.length <= to) { start += runs[r].t.length; r++; }
      return parts;
    };
    let glue = false;
    for (const m of text.matchAll(CUT)) {
      const piece = m[0];
      if (piece === '\n') { out.push({ br: true, run: partsOf(m.index, m.index + 1)[0].run }); glue = false; continue; }
      if (!piece.trim()) { out.push({ sp: piece.length, run: partsOf(m.index, m.index + piece.length)[0].run }); glue = false; continue; }
      // A word may break after a hyphen
      let from = 0;
      for (const cut of [...piece.matchAll(/(?<=.[-\u2010])(?=.)/g)].map(c => c.index).concat(piece.length)) {
        out.push({ t: piece.slice(from, cut), glue, parts: partsOf(m.index + from, m.index + cut) });
        from = cut; glue = true;
      }
    }
    return out;
  }

  /** Pairs the words that are still the same as before (longest common sequence). */
  function pair(before, after) {
    const match = new Map();
    let a = 0, b = before.length, c = 0, d = after.length;
    while (a < b && c < d && before[a].t === after[c].t) { match.set(after[c], before[a]); a++; c++; }
    while (b > a && d > c && before[b - 1].t === after[d - 1].t) { b--; d--; match.set(after[d], before[b]); }
    const n = b - a, m = d - c;
    if (!n || !m || n * m > 2e6) return match;
    const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = before[a + i].t === after[c + j].t ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (before[a + i].t === after[c + j].t) { match.set(after[c + j], before[a + i]); i++; j++; } else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++;
    }
    return match;
  }

  /** How one word will be drawn: [{ kind: 'g' | 't' | 'c', dx, w, ... }] with its width. */
  function shape(token, old, page) {
    const pieces = [];
    const own = (run, style) => !run.fam && run.b === style.b && run.i === style.i;
    if (old && old.crop) {
      const run = token.parts[0].run, style = page.styles[run.s];
      if (token.parts.every(p => p.run.size === style.size && p.run.color === style.color && p.run.op === style.op && own(p.run, style))) {
        return { w: old.w, dy: old.dy, pieces: [{ kind: 'c', dx: 0, w: old.w, crop: old.crop, top: old.crop.y - old.y, left: old.crop.x - old.x, run }] };
      }
    } else if (old && (old.parts.length === token.parts.length || token.parts.length === 1)) {
      const runs = old.parts.map((p, i) => token.parts.length === 1 ? token.parts[0].run : token.parts[i].run);
      const fits = old.parts.every((p, i) => own(runs[i], page.styles[p.s]) && (token.parts.length === 1 ? token.parts[0].run.s === p.s : token.parts[i].t === p.t && runs[i].s === p.s));
      if (fits) {
        let k = 1;
        old.parts.forEach((p, i) => { const st = page.styles[p.s]; k = runs[i].size / st.size; pieces.push({ kind: 'g', dx: p.dx * k, run: runs[i], font: st.font, hs: st.hs, skew: st.skew, letters: p.letters }); });
        pieces.forEach((p, i) => { p.w = (i + 1 < pieces.length ? pieces[i + 1].dx : old.w * k) - p.dx; });
        return { w: old.w * k, dy: old.dy * k, pieces };
      }
    }
    let x = 0;
    for (const { run, t } of token.parts) {
      const st = page.styles[run.s], known = own(run, st) && !st.old && st.font && !JOINED.test(t) ? page.letters.get(st.font) : null;
      const chars = known && Array.from(t).map(c => known.get(c));
      if (chars && chars.every(Boolean)) {
        let at = 0;
        const letters = chars.map(c => { const l = { g: c.g, w: c.w, at }; at += c.w; return l; }), w = at * run.size * st.hs;
        pieces.push({ kind: 'g', dx: x, w, run, font: st.font, hs: st.hs, skew: st.skew, letters });
        x += w;
      } else {
        const w = textEm(t, run) * run.size;
        pieces.push({ kind: 't', dx: x, w, run, text: t });
        x += w;
      }
    }
    return { w: x, dy: old ? old.dy : 0, pieces };
  }

  /** Lines and pieces of a paragraph for these runs. Coordinates are page units from the top left. */
  function layout(block, edit, page) {
    const align = edit.align || block.align, list = tokens(edit.runs), match = pair(block.words, list.filter(t => t.t));
    const wide = block.right - block.left + Math.max(0.4, block.size * 0.04);
    const index = new Map(block.words.map((w, i) => [w, i]));
    const lines = [];
    let line = null, space = 0, spaceRun = null, prev = null;
    const open = hard => { line = { items: [], w: 0, hard, x: lines.length ? 0 : block.first }; lines.push(line); space = 0; prev = null; };
    open(true);
    for (const t of list) {
      if (t.br) { line.last = true; line.run = t.run; open(true); continue; }
      if (t.sp) { space = t.sp; spaceRun = t.run; continue; }
      const old = match.get(t), word = { ...shape(t, old, page), token: t, old };
      let gap = 0;
      if (space && line.items.length) {
        gap = space * block.space * (spaceRun.size || block.size);
        const n = old ? index.get(old) : -1;
        // Between two untouched neighbours keep the exact gap of the original
        if (space === 1 && old && prev?.old && index.get(prev.old) === n - 1 && prev.old.line === old.line) {
          const was = old.x - prev.old.x - prev.old.w, scale = spaceRun.size / page.styles[old.parts[0].s].size;
          // A stretched line keeps only what kerning took from this gap
          gap = align !== 'justify' ? was * scale : Math.max(0, gap + (was - (lineGap(block.lines[old.line]) || was)) * scale);
        }
      }
      if (line.items.length && line.x + line.w + gap + word.w > wide) { open(false); gap = 0; }
      // Too long even for a line of its own: break between letters
      if (word.w > Math.max(wide - line.x, block.size * 14) && t.parts.length === 1 && Array.from(t.t).length > 1 && !JOINED.test(t.t)) {
        let chunk = '';
        for (const c of Array.from(t.t)) {
          const next = shape({ parts: [{ run: t.parts[0].run, t: chunk + c }] }, null, page);
          if (chunk && next.w > wide - line.x) { line.items.push({ ...shape({ parts: [{ run: t.parts[0].run, t: chunk }] }, null, page), dx: 0 }); line.w = wide; open(false); chunk = c; } else chunk += c;
        }
        const rest = { ...shape({ parts: [{ run: t.parts[0].run, t: chunk }] }, null, page), dx: 0 };
        line.items.push(rest); line.w = rest.w; prev = rest; space = 0;
        continue;
      }
      word.dx = line.w + gap; word.gap = gap;
      line.items.push(word);
      line.w = word.dx + word.w; prev = word; space = 0;
    }
    line.last = true;

    const pieces = [];
    let y = block.y;
    lines.forEach((l, n) => {
      const size = Math.max(0, ...l.items.flatMap(w => w.pieces.map(p => p.run.size))) || l.run?.size || block.size;
      if (n) y += block.leading * size / block.size;
      l.y = y;
      const first = l.items[0]?.old, tail = l.items[l.items.length - 1]?.old;
      const before = first && tail && first.line === tail.line ? block.lines[first.line] : null;
      const untouched = before && before.words.length === l.items.length && l.items.every((w, i) => w.old === before.words[i] && w.w === w.old.w) && align === block.align;
      let x0 = block.left + l.x, stretch = 0;
      if (align === 'center') x0 = (block.mid ?? (block.left + block.right) / 2) - l.w / 2;
      else if (align === 'right') x0 = (block.end ?? block.right) - l.w;
      else if (align === 'justify' && !l.last) { const gaps = l.items.filter(w => w.gap).length; if (gaps) stretch = (block.right - x0 - l.w) / gaps; }
      let extra = 0;
      for (const w of l.items) {
        if (w.gap) extra += stretch;
        const x = untouched ? w.old.x : x0 + w.dx + extra;
        for (const p of w.pieces) pieces.push({ ...p, x: x + p.dx, y: y + (w.dy || 0) });
      }
      l.x1 = untouched ? before.x1 : x0; l.x2 = untouched ? before.x2 : x0 + l.w + extra;
      underline(l, pieces);
    });
    return { pieces, lines, bottom: lines[lines.length - 1].y, empty: !lines.some(l => l.items.length) };
  }
  function underline(line, pieces) {
    const mine = pieces.filter(p => p.y >= line.y - 1 && !p.line && p.run?.u && p.kind !== 'u' && Math.abs(p.y - line.y) < p.run.size);
    let open = null;
    for (const p of mine.filter(q => !q.done)) {
      p.done = true;
      if (open && open.run.color === p.run.color && open.run.size === p.run.size && p.x - open.x - open.w < p.run.size) open.w = p.x + p.w - open.x;
      else { open = { kind: 'u', x: p.x, y: line.y + p.run.size * 0.12, w: p.w, h: Math.max(0.5, p.run.size * 0.055), run: p.run }; pieces.push(open); }
    }
  }

  /* ---- The whole page after the edits ------------------------------------------------------------------ */

  /**
   * edits: { blockId: { runs, align } }. hide: a paragraph being typed in right now (drawn by the browser).
   * Returns what to take away from the page and what to draw instead.
   */
  function plan(page, edits, hide = null) {
    const grow = new Map(), shift = new Map(), made = new Map(), boxes = [];
    const order = page.blocks.slice().sort((a, b) => a.y - b.y);
    for (const b of order) {
      const from = b.after.map(a => shift.get(a) + grow.get(a));
      const e = edits[b.id];
      shift.set(b, from.length && !b.held ? Math.max(...from) : 0);
      if (e) {
        const l = layout(b, e, page);
        made.set(b, l);
        grow.set(b, l.empty ? -(b.lines.length * b.leading) : l.bottom - b.bottom);
      } else grow.set(b, 0);
    }
    // Cells of one row stay level
    const rows = new Map();
    for (const b of order) if (b.lines.length === 1) { const r = b.lines[0].row; if (!rows.has(r)) rows.set(r, []); rows.get(r).push(b); }
    for (const list of rows.values()) { const top = Math.max(...list.map(b => shift.get(b))); if (top > 0) list.forEach(b => { if (!b.held) shift.set(b, top); }); }

    const pieces = [], gone = new Map(), patches = [], unpaint = new Set(), marks = [];
    for (const b of order) {
      const dy = shift.get(b), e = edits[b.id], l = made.get(b);
      const box = l && !l.empty
        ? { x: Math.min(...l.lines.filter(i => i.items.length).map(i => i.x1)), x2: Math.max(...l.lines.filter(i => i.items.length).map(i => i.x2)), y: b.y, bottom: l.bottom }
        : { x: b.x1, x2: b.x2, y: b.y, bottom: b.bottom };
      boxes.push({ id: b.id, block: b, dy, gone: Boolean(l?.empty), x: box.x, y: box.y + dy - b.size * 0.95, w: box.x2 - box.x, h: box.bottom - box.y + b.size * 1.25 });
      if (!e && !dy && hide !== b.id) continue;
      for (const w of b.words) {
        for (const letter of w.parts.flatMap(p => p.letters).concat(w.spaces)) { const s = letter.show; if (!s) continue; if (!gone.has(s)) gone.set(s, new Set()); gone.get(s).add(letter.n); }
      }
      b.rules.forEach(p => unpaint.add(p));
      if (dy || l?.empty) b.marks.forEach(p => { unpaint.add(p); if (!l?.empty) marks.push({ paint: p, dy }); });
      if (b.words.some(w => w.crop)) b.lines.forEach(line => { const c = line.words.filter(w => w.crop).map(w => w.crop); if (c.length) { const x = Math.min(...c.map(r => r.x)), y = Math.min(...c.map(r => r.y)); patches.push({ x, y, w: Math.max(...c.map(r => r.x + r.w)) - x, h: Math.max(...c.map(r => r.y + r.h)) - y }); } });
      if (hide === b.id || l?.empty) continue;
      const list = l ? l.pieces : b.words.flatMap(w => {
        const run = s => ({ ...runFrom(page.styles[s], s) });
        if (w.crop) return [{ kind: 'c', x: w.x, y: w.y, w: w.w, crop: w.crop, top: w.crop.y - w.y, left: w.crop.x - w.x, run: run(w.parts[0].s) }];
        const rule = w.u ? [{ kind: 'u', x: w.x, y: w.y + w.size * 0.12, w: b.words[b.words.indexOf(w) + 1]?.u && b.words[b.words.indexOf(w) + 1].line === w.line ? b.words[b.words.indexOf(w) + 1].x - w.x : w.w, h: Math.max(0.5, w.size * 0.055), run: run(w.parts[0].s) }] : [];
        return rule.concat(w.parts.map((p, i) => { const st = page.styles[p.s]; return { kind: 'g', x: w.x + p.dx, y: w.y, w: (w.parts[i + 1]?.dx ?? w.w) - p.dx, run: run(p.s), font: st.font, hs: st.hs, skew: st.skew, letters: p.letters }; }));
      });
      for (const p of list) pieces.push({ ...p, y: p.y + dy });
    }
    return { pieces, gone, patches, boxes, unpaint, marks };
  }

  /* ---- Preview --------------------------------------------------------------------------------------------- */

  /** Places letters using only numbers between them, so spacing survives in any reader. */
  function spaced(letters, make) {
    const out = [];
    let pen = 0;
    for (const l of letters) {
      const move = Math.round((pen - l.at) * 1e5) / 100;
      if (Math.abs(move) > 0.05) { out.push(move); pen = l.at; }
      out.push(make(l));
      pen += l.w;
    }
    return out;
  }

  /** Changes the page's drawing commands in place. Calling it again starts from the original. */
  function applyToCommands(page, ops, p) {
    const O = global.pdfjsLib.OPS;
    for (const s of page.shows) {
      const gone = p.gone.get(s);
      if (!gone) { ops.argsArray[s.i] = [s.glyphs]; continue; }
      let n = 0;
      ops.argsArray[s.i] = [s.glyphs.map(g => { if (typeof g === 'number' || !g) return g; const k = n++; return gone.has(k) ? -s.letters[k].adv * 1000 : g; })];
    }
    ops.fnArray.length = ops.argsArray.length = page.count;
    for (const q of page.paints) if (q.at !== undefined) ops.argsArray[q.at] = p.unpaint.has(q) ? [[], [], q.args[2]] : q.args;
    const add = (fn, ...args) => { ops.fnArray.push(fn); ops.argsArray.push(args); };
    const own = p.pieces.filter(q => q.kind === 'g'), back = invert(page.V);
    if (!own.length && !p.marks.length) return;
    add(O.save);
    if (!same(page.end, page.V)) add(O.transform, ...mul(invert(page.end), page.V));
    for (const { paint, dy } of p.marks) {
      add(O.save);
      add(O.transform, ...mul(back, mul([1, 0, 0, 1, 0, dy], paint.ctm)));
      add(O.setGState, [['ca', paint.op]]);
      add(O.setFillRGBColor, ...[1, 3, 5].map(k => parseInt((paint.color || '#000000').slice(k, k + 2), 16)));
      add(O.constructPath, ...paint.args); add(paint.fn); add(O.restore);
    }
    add(O.beginText);
    add(O.setCharSpacing, 0); add(O.setWordSpacing, 0); add(O.setHScale, 100); add(O.setTextRise, 0); add(O.setTextRenderingMode, 0);
    for (const q of own) {
      add(O.setGState, [['ca', q.run.op], ['BM', 'source-over']]);
      add(O.setFillRGBColor, ...[1, 3, 5].map(k => parseInt(q.run.color.slice(k, k + 2), 16)));
      add(O.setFont, q.font, q.run.size);
      add(O.setTextMatrix, ...mul(back, [q.hs, 0, q.skew, -1, q.x, q.y]));
      add(O.showText, spaced(q.letters, l => l.g));
    }
    add(O.endText); add(O.restore);
  }

  /** The color around a box: what a scanned page looks like without the writing. */
  function paperColor(ctx, x, y, w, h) {
    const W = ctx.canvas.width, H = ctx.canvas.height, pad = 2;
    const x0 = Math.max(0, Math.floor(x - pad)), y0 = Math.max(0, Math.floor(y - pad)), x1 = Math.min(W, Math.ceil(x + w + pad)), y1 = Math.min(H, Math.ceil(y + h + pad));
    if (x1 <= x0 || y1 <= y0) return '#ffffff';
    const { data } = ctx.getImageData(x0, y0, x1 - x0, y1 - y0), px = [], step = Math.max(1, Math.floor(data.length / 4 / 6000));
    for (let i = 0; i < data.length; i += 4 * step) px.push([data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11, data[i], data[i + 1], data[i + 2]]);
    px.sort((a, b) => a[0] - b[0]);
    // Most of a line of text is paper, so the common tone is the median of the lighter half (or darker, for light ink)
    const mid = px[px.length >> 1][0], light = mid > 110, q = px[Math.floor(px.length * (light ? 0.7 : 0.3))];
    return `#${hex2(q[1])}${hex2(q[2])}${hex2(q[3])}`;
  }
  /** The color of the writing inside a box. */
  function inkColor(ctx, x, y, w, h) {
    const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
    const { data } = ctx.getImageData(Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), W, H), px = [];
    for (let i = 0; i < data.length; i += 4) px.push([data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11, data[i], data[i + 1], data[i + 2]]);
    px.sort((a, b) => a[0] - b[0]);
    const q = px[Math.floor(px.length * (px[px.length >> 1][0] > 110 ? 0.05 : 0.95))];
    return `#${hex2(q[1])}${hex2(q[2])}${hex2(q[3])}`;
  }

  /** Draws the parts PDF.js cannot: patches, moved scan words, other fonts, underlines. `clean` is the untouched page. */
  function drawRest(ctx, p, k, clean) {
    ctx.save();
    for (const r of p.patches) { ctx.fillStyle = paperColor(clean.getContext('2d'), r.x * k, r.y * k, r.w * k, r.h * k); ctx.fillRect(r.x * k, r.y * k, r.w * k, r.h * k); }
    for (const q of p.pieces) {
      ctx.globalAlpha = q.run.op;
      ctx.fillStyle = q.run.color;
      if (q.kind === 't') {
        ctx.font = cssFont(q.run, q.run.size * k);
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(q.text, q.x * k, q.y * k);
      } else if (q.kind === 'u') ctx.fillRect(q.x * k, q.y * k, q.w * k, q.h * k);
      else if (q.kind === 'c') ctx.drawImage(clean, q.crop.x * k, q.crop.y * k, q.crop.w * k, q.crop.h * k, (q.x + q.left) * k, (q.y + q.top) * k, q.crop.w * k, q.crop.h * k);
    }
    ctx.restore();
  }

  FCPro.pdfText = { readPage, repairPage, addReadWords, learn, walk, layout, plan, applyToCommands, drawRest, spaced, joinRuns, runFrom, languages, paperColor, inkColor, cssFont, FAMILIES, mul, invert, OLD_FONTS };
})(window);
