/* ==========================================================================
   Toolkit Pro — Write PDF (Rich Browser Word Processor -> Vector PDF)
   100% Client-Side: Templates, Styles, Tables, Images, Checklists, Signatures,
   Outline, Find/Replace, Page Setup, Auto-Save Draft & Multi-Format Export
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, sanitizeHtml, localDateISO, showToast, getBaseName, hexToRgb01 } = FCPro.utils;
  const sanitizeWinAnsi = FCPro.utils.sanitizeWinAnsi || (s => String(s || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2026]/g, '...').replace(/[\u2190\u2192]/g, m => m === '\u2190' ? '<-' : '->').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?'));
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  const DRAFT_KEY = 'tkp_writer_draft_v1';
  const DRAFT_HISTORY_KEY = 'tkp_writer_history_v1';

  function loadDraftHistory() {
    try {
      const list = JSON.parse(localStorage.getItem(DRAFT_HISTORY_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (_) { return []; }
  }

  function saveDraftSnapshot(docName, html, setup) {
    const clean = sanitizeHtml(html || '');
    const tmp = document.createElement('div');
    tmp.innerHTML = clean;
    const plain = (tmp.textContent || '').trim();
    if (!plain) return;
    const history = loadDraftHistory();
    if (history[0] && history[0].html === clean) return;
    history.unshift({
      id: String(Date.now()),
      ts: Date.now(),
      docName: docName || 'Document',
      snippet: plain.slice(0, 48),
      html: clean,
      setup: setup || null
    });
    try { localStorage.setItem(DRAFT_HISTORY_KEY, JSON.stringify(history.slice(0, 5))); } catch (_) {}
  }

  const PAPER_SIZES_MM = {
    a4:     { w: 210, h: 297, label: 'A4 (210 × 297 mm)' },
    letter: { w: 215.9, h: 279.4, label: 'Letter (8.5 × 11 in)' },
    legal:  { w: 215.9, h: 355.6, label: 'Legal (8.5 × 14 in)' },
    a5:     { w: 148, h: 210, label: 'A5 (148 × 210 mm)' }
  };

  const MM_TO_PT = 72 / 25.4;

  const todayISO = () => (localDateISO ? localDateISO() : new Date().toISOString().slice(0, 10));

  const TEMPLATES = {
    blank: { name: 'Document', html: '<p><br></p>' },
    letter: {
      name: 'Business_Letter',
      html: `<p style="text-align:right;color:#475569;">${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
<p><strong>Your Name</strong><br>Your Organization<br>Kathmandu, Nepal</p>
<p><strong>Recipient Name</strong><br>Title · Company Name<br>Street Address, City</p>
<p><strong>Subject: Proposal for Upcoming Collaboration</strong></p>
<p>Dear Recipient,</p>
<p>I am writing to share our formal proposal and timeline for the upcoming project. Following our recent discussion, we have outlined the key deliverables, milestones, and expected outcomes below for your review.</p>
<ul><li>Phase 1: Requirement alignment and technical scoping</li><li>Phase 2: Implementation, quality assurance, and review</li><li>Phase 3: Final delivery and handover documentation</li></ul>
<p>Please let us know if you would like to schedule a brief call this week to finalize details. Thank you for your time and consideration.</p>
<p>Sincerely,</p>
<p><strong>Your Name</strong><br>Your Title</p>`
    },
    invoice: {
      name: 'Quotation_Invoice',
      html: `<p data-kind="title">QUOTATION / INVOICE</p>
<p data-kind="subtitle">Invoice #INV-2027-001 · Date: ${todayISO()}</p>
<table><thead><tr><th>Description</th><th>Qty</th><th>Rate (NPR)</th><th>Amount (NPR)</th></tr></thead>
<tbody>
<tr><td>UI/UX Design &amp; Prototyping</td><td>1</td><td>25,000</td><td>25,000</td></tr>
<tr><td>Web Application Development</td><td>1</td><td>55,000</td><td>55,000</td></tr>
<tr><td>QA Testing &amp; Deployment</td><td>1</td><td>15,000</td><td>15,000</td></tr>
<tr><td><strong>Total Payable</strong></td><td></td><td></td><td><strong>95,000</strong></td></tr>
</tbody></table>
<div class="wr-callout"><strong>Payment Terms:</strong> Payable within 14 days of invoice date. Please retain a copy for your records.</div>`
    },
    resume: {
      name: 'Resume_CV',
      html: `<p data-kind="title">Aarav Sharma</p>
<p data-kind="subtitle">Software Engineer · Kathmandu, Nepal · portfolio.example.com</p>
<hr>
<h2>Professional Summary</h2>
<p>Detail-oriented software engineer with 4+ years of experience building fast, reliable web applications, automated workflows, and user-centric interfaces.</p>
<h2>Experience</h2>
<h3>Senior Frontend Developer — TechNova Studio (2024 – Present)</h3>
<ul><li>Architected a client-side document suite serving 50,000+ monthly active users with zero server latency.</li><li>Reduced page load time by 48% through modular bundling and lazy asset rendering.</li></ul>
<h3>Web Developer — Himalayan Digital (2022 – 2024)</h3>
<ul><li>Delivered responsive dashboards and financial calculators for banking and retail clients.</li></ul>
<h2>Skills &amp; Education</h2>
<p><strong>Core Stack:</strong> JavaScript, TypeScript, HTML/CSS, React, Node.js, Python, SQL</p>
<p><strong>Education:</strong> Bachelor of Information Management (BIM) — First Division</p>`
    },
    minutes: {
      name: 'Meeting_Minutes',
      html: `<p data-kind="title">Meeting Minutes</p>
<p data-kind="subtitle">Weekly Product Sync · ${todayISO()}</p>
<table><thead><tr><th>Date</th><th>Facilitator</th><th>Attendees</th></tr></thead>
<tbody><tr><td>${todayISO()}</td><td>Project Lead</td><td>Design, Engineering, QA</td></tr></tbody></table>
<h2>Key Decisions</h2>
<ol><li>Finalize Q1 release checklist and freeze UI layout changes by Friday.</li><li>Adopt 100% browser-side document processing for user privacy.</li></ol>
<h2>Action Items</h2>
<ul data-type="taskList"><li><input type="checkbox" checked><span>Complete visual QA across desktop and mobile viewports</span></li><li><input type="checkbox"><span>Publish updated PDF user guide</span></li><li><input type="checkbox"><span>Prepare release summary for stakeholders</span></li></ul>`
    },
    report: {
      name: 'Project_Report',
      html: `<p data-kind="title">Annual Performance Report</p>
<p data-kind="subtitle">Executive Summary &amp; Operational Highlights</p>
<h1>1. Executive Overview</h1>
<p>This report summarizes operational performance, key milestones achieved over the reporting cycle, and strategic priorities for the coming year.</p>
<blockquote>“Clarity and simplicity turn complex workflows into everyday tools anyone can master.”</blockquote>
<h2>1.1 Key Metrics</h2>
<table><thead><tr><th>Metric</th><th>Previous Year</th><th>Current Year</th><th>Growth</th></tr></thead>
<tbody>
<tr><td>Active Users</td><td>18,400</td><td>42,800</td><td>+132%</td></tr>
<tr><td>Avg. Processing Speed</td><td>1.8 s</td><td>0.4 s</td><td>4.5× Faster</td></tr>
<tr><td>User Satisfaction</td><td>4.4 / 5</td><td>4.9 / 5</td><td>+0.5</td></tr>
</tbody></table>
<h1>2. Next Quarter Roadmap</h1>
<ul><li>Expand interactive document review and comparison capabilities.</li><li>Enhance accessibility and keyboard navigation across all workspaces.</li></ul>`
    }
  };

  /* ---- Helper: Parse CSS Color to Hex ---- */
  function cssColorToHex(str, fallback = '#0f172a') {
    if (!str || str === 'transparent' || str === 'rgba(0, 0, 0, 0)') return null;
    if (/^#[0-9a-f]{3,6}$/i.test(str.trim())) {
      const h = str.trim();
      return h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
    }
    const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return fallback;
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    const toH = n => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0');
    return `#${toH(m[1])}${toH(m[2])}${toH(m[3])}`;
  }

  function hasNonWinAnsi(str) {
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code > 255) return true;
    }
    return false;
  }

  /* ---- Helper: Render Unicode Line via 3x Retina Canvas PNG (for Nepali/Emoji fallback) ---- */
  async function renderUnicodeLinePng(text, { fontSize, bold, italic, colorHex, fontFamily }) {
    const scale = 3;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const fam = fontFamily === 'serif' ? 'Georgia, serif' : fontFamily === 'mono' ? 'monospace' : 'Inter, Arial, sans-serif';
    const fontStr = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${fontSize * scale}px ${fam}`;
    ctx.font = fontStr;
    const w = Math.max(4, Math.ceil(ctx.measureText(text).width) + 6);
    const h = Math.ceil(fontSize * 1.45 * scale);
    c.width = w;
    c.height = h;
    const ctx2 = c.getContext('2d');
    ctx2.font = fontStr;
    ctx2.fillStyle = colorHex || '#000000';
    ctx2.textBaseline = 'top';
    ctx2.fillText(text, 2, fontSize * 0.18 * scale);
    const bytes = await new Promise(res => c.toBlob(b => b.arrayBuffer().then(res), 'image/png'));
    return { bytes, wPt: w / scale, hPt: h / scale };
  }

  /* ---- Helper: Extract Styled Inline Runs from a Block Element ---- */
  function collectRuns(node, inherited, out = []) {
    if (node.nodeType === 3) {
      const txt = node.nodeValue.replace(/\u00a0/g, ' ');
      if (txt) out.push({ text: txt, ...inherited });
      return out;
    }
    if (node.nodeType !== 1) return out;
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') { out.push({ br: true }); return out; }
    if (tag === 'input' || node.classList?.contains('wr-page-break')) return out;

    const st = node.style || {};
    const next = { ...inherited };
    if (tag === 'b' || tag === 'strong' || parseInt(st.fontWeight, 10) >= 600 || st.fontWeight === 'bold') next.bold = true;
    if (tag === 'i' || tag === 'em' || st.fontStyle === 'italic') next.italic = true;
    if (tag === 'u' || (st.textDecoration || '').includes('underline')) next.underline = true;
    if (tag === 's' || tag === 'strike' || tag === 'del' || (st.textDecoration || '').includes('line-through')) next.strike = true;
    if (tag === 'sup') { next.sup = true; next.size = Math.max(6, inherited.size * 0.72); }
    if (tag === 'sub') { next.sub = true; next.size = Math.max(6, inherited.size * 0.72); }
    if (tag === 'code') { next.family = 'mono'; next.bg = next.bg || '#f1f5f9'; }
    if (tag === 'a') { next.color = '#2563eb'; next.underline = true; }
    if (tag === 'mark') { next.bg = cssColorToHex(st.backgroundColor, '#fef08a') || '#fef08a'; }
    if (st.color) { const h = cssColorToHex(st.color); if (h) next.color = h; }
    if (st.backgroundColor) { const bg = cssColorToHex(st.backgroundColor); if (bg) next.bg = bg; }
    if (st.fontSize) {
      const m = st.fontSize.match(/([\d.]+)(pt|px)/i);
      if (m) next.size = m[2].toLowerCase() === 'px' ? parseFloat(m[1]) * 0.75 : parseFloat(m[1]);
    }
    if (st.fontFamily) {
      const ff = st.fontFamily.toLowerCase();
      if (ff.includes('mono') || ff.includes('courier')) next.family = 'mono';
      else if (ff.includes('serif') || ff.includes('georgia') || ff.includes('times') || ff.includes('lora') || ff.includes('playfair')) next.family = 'serif';
      else next.family = 'sans';
    }
    if (tag === 'font') {
      if (node.getAttribute('color')) { const h = cssColorToHex(node.getAttribute('color')); if (h) next.color = h; }
      const fSize = parseInt(node.getAttribute('size'), 10);
      if (fSize >= 1 && fSize <= 7) next.size = [8, 10, 11, 13, 16, 20, 28][fSize - 1];
      const face = (node.getAttribute('face') || '').toLowerCase();
      if (face.includes('mono') || face.includes('courier')) next.family = 'mono';
      else if (face.includes('serif') || face.includes('georgia') || face.includes('times')) next.family = 'serif';
    }

    for (const child of node.childNodes) collectRuns(child, next, out);
    return out;
  }

  /* ---- High-Fidelity Client-Side Vector PDF Exporter (DOM -> pdf-lib) ---- */
  async function exportWriterToPdf(editorEl, setup, docName) {
    const { PDFDocument, StandardFonts, rgb, degrees } = global.PDFLib;
    const doc = await PDFDocument.create();
    doc.setTitle(docName || 'Document');
    doc.setCreator('Toolkit Pro — Write PDF');

    const paper = PAPER_SIZES_MM[setup.paperSize] || PAPER_SIZES_MM.a4;
    const isLand = setup.orientation === 'landscape';
    const pageW = (isLand ? paper.h : paper.w) * MM_TO_PT;
    const pageH = (isLand ? paper.w : paper.h) * MM_TO_PT;
    const margin = (setup.marginMm || 22) * MM_TO_PT;
    const contentW = Math.max(120, pageW - margin * 2);
    const topY = pageH - margin;
    const bottomY = margin + (setup.footerText || setup.pageNumbers ? 16 : 0);

    // Lazy font cache
    const fontCache = {};
    const getFont = async (family, bold, italic) => {
      const fam = family === 'serif' ? 'serif' : family === 'mono' ? 'mono' : 'sans';
      const key = `${fam}-${bold ? 1 : 0}-${italic ? 1 : 0}`;
      if (fontCache[key]) return fontCache[key];
      const map = {
        'sans-0-0': StandardFonts.Helvetica,
        'sans-1-0': StandardFonts.HelveticaBold,
        'sans-0-1': StandardFonts.HelveticaOblique,
        'sans-1-1': StandardFonts.HelveticaBoldOblique,
        'serif-0-0': StandardFonts.TimesRoman,
        'serif-1-0': StandardFonts.TimesRomanBold,
        'serif-0-1': StandardFonts.TimesRomanItalic,
        'serif-1-1': StandardFonts.TimesRomanBoldItalic,
        'mono-0-0': StandardFonts.Courier,
        'mono-1-0': StandardFonts.CourierBold,
        'mono-0-1': StandardFonts.CourierOblique,
        'mono-1-1': StandardFonts.CourierBoldOblique
      };
      fontCache[key] = await doc.embedFont(map[key] || StandardFonts.Helvetica);
      return fontCache[key];
    };

    const baseFont = await getFont('sans', false, false);
    const pages = [];
    let curPage = null;
    let cursorY = topY;

    const addNewPage = () => {
      curPage = doc.addPage([pageW, pageH]);
      pages.push(curPage);
      cursorY = topY - (setup.headerText ? 14 : 0);
      return curPage;
    };
    addNewPage();

    const ensureY = (needed) => {
      if (cursorY - needed < bottomY) addNewPage();
    };

    const defaultFamily = setup.defaultFont?.toLowerCase().includes('serif') || setup.defaultFont?.toLowerCase().includes('georgia') || setup.defaultFont?.toLowerCase().includes('times')
      ? 'serif'
      : setup.defaultFont?.toLowerCase().includes('mono') || setup.defaultFont?.toLowerCase().includes('courier')
        ? 'mono'
        : 'sans';

    const measureToken = async (tok) => {
      const f = await getFont(tok.family, tok.bold, tok.italic);
      const safe = sanitizeWinAnsi(tok.text);
      return { font: f, w: f.widthOfTextAtSize(safe, tok.size), safe };
    };

    const drawRichLines = async (runs, { x, maxW, align = 'left', lineHeight = 1.4, spaceAfter = 7, prefix = null }) => {
      // Split runs into word + space tokens
      const tokens = [];
      for (const r of runs) {
        if (r.br) { tokens.push({ br: true, size: r.size || 11 }); continue; }
        const parts = r.text.split(/(\s+)/);
        for (const p of parts) {
          if (!p) continue;
          tokens.push({ ...r, text: p });
        }
      }

      if (!tokens.length) {
        cursorY -= 11 * lineHeight;
        return;
      }

      // Wrap into visual lines
      const lines = [[]];
      let lineW = 0;
      for (const tok of tokens) {
        if (tok.br) { lines.push([]); lineW = 0; continue; }
        const m = await measureToken(tok);
        const tw = m.w;
        const isSpace = /^\s+$/.test(tok.text);
        if (lineW > 0 && lineW + tw > maxW && !isSpace) {
          lines.push([{ ...tok, _font: m.font, _w: tw, _safe: m.safe }]);
          lineW = tw;
        } else {
          if (lineW === 0 && isSpace) continue;
          lines[lines.length - 1].push({ ...tok, _font: m.font, _w: tw, _safe: m.safe });
          lineW += tw;
        }
      }

      for (let li = 0; li < lines.length; li++) {
        const ln = lines[li];
        // Trim trailing space
        while (ln.length && /^\s+$/.test(ln[ln.length - 1].text)) ln.pop();
        const maxSize = ln.reduce((mx, t) => Math.max(mx, t.size || 11), 11);
        const stepH = maxSize * lineHeight;
        ensureY(stepH);

        const totalLineW = ln.reduce((s, t) => s + t._w, 0);
        let drawX = x;
        if (align === 'center') drawX = x + Math.max(0, (maxW - totalLineW) / 2);
        else if (align === 'right') drawX = x + Math.max(0, maxW - totalLineW);

        // Optional bullet / number / checkbox prefix on first line
        if (li === 0 && prefix) {
          if (prefix.kind === 'check') {
            const bx = x - 14, by = cursorY - maxSize * 0.85, bs = 8.5;
            curPage.drawRectangle({ x: bx, y: by, width: bs, height: bs, borderColor: rgb(0.25, 0.3, 0.38), borderWidth: 0.9, color: prefix.checked ? rgb(0.05, 0.58, 0.53) : rgb(1, 1, 1) });
            if (prefix.checked) {
              curPage.drawLine({ start: { x: bx + 2, y: by + 4 }, end: { x: bx + 3.8, y: by + 2.2 }, thickness: 1.2, color: rgb(1, 1, 1) });
              curPage.drawLine({ start: { x: bx + 3.8, y: by + 2.2 }, end: { x: bx + 6.8, y: by + 6.5 }, thickness: 1.2, color: rgb(1, 1, 1) });
            }
          } else {
            curPage.drawText(sanitizeWinAnsi(prefix.text), { x: x - prefix.indent, y: cursorY - maxSize * 0.88, size: maxSize, font: baseFont, color: rgb(0.2, 0.25, 0.33) });
          }
        }

        const baseY = cursorY - maxSize * 0.88;
        // Check if entire line has non-WinAnsi chars (e.g. Nepali / Emoji) -> render crisp 3x PNG inline
        const fullLineText = ln.map(t => t.text).join('');
        if (fullLineText && hasNonWinAnsi(fullLineText)) {
          const lead = ln[0] || {};
          const png = await renderUnicodeLinePng(fullLineText, { fontSize: maxSize, bold: !!lead.bold, italic: !!lead.italic, colorHex: lead.color || '#000000', fontFamily: lead.family || 'sans' });
          const emb = await doc.embedPng(png.bytes);
          const fitScale = png.wPt > maxW ? (maxW / png.wPt) : 1;
          const dw = png.wPt * fitScale, dh = png.hPt * fitScale;
          let ux = x;
          if (align === 'center') ux = x + Math.max(0, (maxW - dw) / 2);
          else if (align === 'right') ux = x + Math.max(0, maxW - dw);
          curPage.drawImage(emb, { x: ux, y: cursorY - dh, width: dw, height: dh });
          cursorY -= stepH;
          continue;
        }

        for (const t of ln) {
          const c = hexToRgb01(t.color || '#000000');
          const yOff = t.sup ? maxSize * 0.32 : t.sub ? -maxSize * 0.22 : 0;
          if (t.bg) {
            const bc = hexToRgb01(t.bg);
            curPage.drawRectangle({ x: drawX - 1, y: baseY - t.size * 0.2, width: t._w + 2, height: t.size * 1.15, color: rgb(bc.r, bc.g, bc.b) });
          }
          curPage.drawText(t._safe, { x: drawX, y: baseY + yOff, size: t.size, font: t._font, color: rgb(c.r, c.g, c.b) });
          if (t.underline) {
            curPage.drawLine({ start: { x: drawX, y: baseY + yOff - 1.5 }, end: { x: drawX + t._w, y: baseY + yOff - 1.5 }, thickness: Math.max(0.6, t.size * 0.06), color: rgb(c.r, c.g, c.b) });
          }
          if (t.strike) {
            curPage.drawLine({ start: { x: drawX, y: baseY + yOff + t.size * 0.3 }, end: { x: drawX + t._w, y: baseY + yOff + t.size * 0.3 }, thickness: Math.max(0.6, t.size * 0.06), color: rgb(c.r, c.g, c.b) });
          }
          drawX += t._w;
        }
        cursorY -= stepH;
      }
      cursorY -= spaceAfter;
    };

    const drawImageEl = async (imgEl) => {
      try {
        const tmp = document.createElement('canvas');
        const natW = imgEl.naturalWidth || imgEl.width || 300;
        const natH = imgEl.naturalHeight || imgEl.height || 150;
        tmp.width = natW; tmp.height = natH;
        tmp.getContext('2d').drawImage(imgEl, 0, 0, natW, natH);
        const bytes = await new Promise(res => tmp.toBlob(b => b.arrayBuffer().then(res), 'image/png'));
        const emb = await doc.embedPng(bytes);
        const pct = parseFloat(imgEl.dataset.wPct || '100') / 100;
        const maxImgW = contentW * Math.max(0.15, Math.min(1, pct));
        const maxImgH = (topY - bottomY) * 0.72;
        const sc = Math.min(maxImgW / natW, maxImgH / natH, 1);
        const dw = natW * sc, dh = natH * sc;
        ensureY(dh + 10);
        const al = imgEl.dataset.align || 'left';
        let ix = margin;
        if (al === 'center') ix = margin + (contentW - dw) / 2;
        else if (al === 'right') ix = margin + contentW - dw;
        curPage.drawImage(emb, { x: ix, y: cursorY - dh, width: dw, height: dh });
        if (imgEl.dataset.frame === 'border') {
          curPage.drawRectangle({ x: ix, y: cursorY - dh, width: dw, height: dh, borderColor: rgb(0.55, 0.6, 0.68), borderWidth: 0.8 });
        }
        cursorY -= (dh + 10);
      } catch (_) {}
    };

    const drawTableEl = async (tableEl) => {
      const trs = [...tableEl.querySelectorAll('tr')];
      if (!trs.length) return;
      const colCount = Math.max(1, ...trs.map(tr => tr.children.length));
      const colW = contentW / colCount;
      const borderStyle = tableEl.dataset.borders || 'all';
      const cellPad = 5;

      for (let ri = 0; ri < trs.length; ri++) {
        const cells = [...trs[ri].children];
        const isHeader = cells.some(c => c.tagName.toLowerCase() === 'th');
        const cellLines = [];
        let maxLines = 1;

        for (let ci = 0; ci < colCount; ci++) {
          const td = cells[ci];
          const text = (td?.textContent || '').replace(/\s+/g, ' ').trim();
          const bold = isHeader || !!td?.querySelector('strong, b');
          const f = await getFont(defaultFamily, bold, false);
          const sz = isHeader ? 9.5 : 9.2;
          const words = text ? text.split(' ') : [];
          const wrapped = [];
          let cur = '';
          const avail = Math.max(20, colW - cellPad * 2);
          for (const w of words) {
            const cand = cur ? `${cur} ${w}` : w;
            if (f.widthOfTextAtSize(sanitizeWinAnsi(cand), sz) <= avail) cur = cand;
            else { if (cur) wrapped.push(cur); cur = w; }
          }
          if (cur) wrapped.push(cur);
          if (!wrapped.length) wrapped.push('');
          maxLines = Math.max(maxLines, wrapped.length);
          cellLines.push({ wrapped, font: f, sz, bold });
        }

        const rowH = maxLines * 13 + cellPad * 2;
        ensureY(rowH + 4);
        const rowTop = cursorY;
        const rowBot = cursorY - rowH;

        for (let ci = 0; ci < colCount; ci++) {
          const cx = margin + ci * colW;
          if (isHeader) {
            curPage.drawRectangle({ x: cx, y: rowBot, width: colW, height: rowH, color: rgb(0.94, 0.96, 0.98) });
          }
          if (borderStyle === 'all') {
            curPage.drawRectangle({ x: cx, y: rowBot, width: colW, height: rowH, borderColor: rgb(0.76, 0.8, 0.86), borderWidth: 0.6 });
          } else if (borderStyle === 'rows') {
            curPage.drawLine({ start: { x: cx, y: rowBot }, end: { x: cx + colW, y: rowBot }, thickness: 0.6, color: rgb(0.78, 0.82, 0.88) });
          }
          const cl = cellLines[ci];
          let ly = rowTop - cellPad - cl.sz * 0.9;
          for (const line of cl.wrapped) {
            if (line) {
              if (hasNonWinAnsi(line)) {
                const png = await renderUnicodeLinePng(line, { fontSize: cl.sz, bold: cl.bold, italic: false, colorHex: '#0f172a', fontFamily: defaultFamily });
                const emb = await doc.embedPng(png.bytes);
                const sc = Math.min(1, (colW - cellPad * 2) / png.wPt);
                curPage.drawImage(emb, { x: cx + cellPad, y: ly - cl.sz * 0.2, width: png.wPt * sc, height: png.hPt * sc });
              } else {
                curPage.drawText(sanitizeWinAnsi(line), { x: cx + cellPad, y: ly, size: cl.sz, font: cl.font, color: rgb(0.08, 0.11, 0.18) });
              }
            }
            ly -= 13;
          }
        }
        cursorY = rowBot;
      }
      cursorY -= 10;
    };

    const getAlign = (el) => {
      const a = (el.style?.textAlign || '').toLowerCase();
      if (a === 'center' || a === 'right') return a;
      return 'left';
    };

    const processNode = async (node) => {
      if (node.nodeType === 3) {
        const txt = node.nodeValue.trim();
        if (txt) await drawRichLines([{ text: txt, size: setup.baseSize || 11, family: defaultFamily, color: '#0f172a' }], { x: margin, maxW: contentW, lineHeight: setup.lineSpacing || 1.4 });
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();

      if (node.classList.contains('wr-page-break')) { addNewPage(); return; }
      if (tag === 'hr') {
        ensureY(14);
        curPage.drawLine({ start: { x: margin, y: cursorY - 6 }, end: { x: margin + contentW, y: cursorY - 6 }, thickness: 0.8, color: rgb(0.78, 0.82, 0.88) });
        cursorY -= 14;
        return;
      }
      if (tag === 'img') { await drawImageEl(node); return; }
      if (tag === 'table') { await drawTableEl(node); return; }

      if (node.classList.contains('wr-callout')) {
        const runs = collectRuns(node, { size: 10.5, family: defaultFamily, color: '#0f172a' });
        const startY = cursorY;
        const startPage = curPage;
        cursorY -= 6;
        await drawRichLines(runs, { x: margin + 12, maxW: contentW - 18, lineHeight: 1.4, spaceAfter: 4 });
        if (curPage === startPage) {
          const bh = Math.max(22, startY - cursorY + 4);
          curPage.drawRectangle({ x: margin, y: cursorY, width: 3.5, height: bh, color: rgb(0.15, 0.39, 0.92) });
        }
        cursorY -= 8;
        return;
      }

      if (tag === 'blockquote') {
        const runs = collectRuns(node, { size: 10.8, italic: true, family: defaultFamily, color: '#475569' });
        const startY = cursorY;
        const startPage = curPage;
        await drawRichLines(runs, { x: margin + 14, maxW: contentW - 18, lineHeight: 1.42, spaceAfter: 6 });
        if (curPage === startPage) {
          curPage.drawRectangle({ x: margin + 2, y: cursorY + 4, width: 3, height: Math.max(16, startY - cursorY - 2), color: rgb(0.75, 0.8, 0.86) });
        }
        return;
      }

      if (tag === 'pre') {
        const codeLines = (node.textContent || '').replace(/\r/g, '').split('\n');
        const font = await getFont('mono', false, false);
        const sz = 9.2;
        const boxH = codeLines.length * 13 + 12;
        ensureY(Math.min(boxH, 160));
        for (const cl of codeLines) {
          ensureY(14);
          curPage.drawRectangle({ x: margin, y: cursorY - 13, width: contentW, height: 14, color: rgb(0.95, 0.96, 0.98) });
          curPage.drawText(sanitizeWinAnsi(cl.slice(0, 110)), { x: margin + 8, y: cursorY - 10, size: sz, font, color: rgb(0.12, 0.16, 0.24) });
          cursorY -= 13.5;
        }
        cursorY -= 8;
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        const isTask = node.dataset.type === 'taskList';
        const items = [...node.children].filter(el => el.tagName.toLowerCase() === 'li');
        for (let idx = 0; idx < items.length; idx++) {
          const li = items[idx];
          const chk = isTask ? li.querySelector('input[type="checkbox"]') : null;
          const nestedBreak = li.querySelector('.wr-page-break');
          if (nestedBreak) {
            const runs = collectRuns(li, { size: setup.baseSize || 11, family: defaultFamily, color: '#0f172a' });
            const prefix = isTask
              ? { kind: 'check', checked: !!chk?.checked }
              : { kind: 'text', text: tag === 'ol' ? `${idx + 1}.` : '•', indent: tag === 'ol' ? 16 : 12 };
            if (runs.length) await drawRichLines(runs, { x: margin + 20, maxW: contentW - 20, lineHeight: setup.lineSpacing || 1.4, spaceAfter: 3, prefix });
            addNewPage();
            continue;
          }
          const runs = collectRuns(li, { size: setup.baseSize || 11, family: defaultFamily, color: '#0f172a' });
          const prefix = isTask
            ? { kind: 'check', checked: !!chk?.checked }
            : { kind: 'text', text: tag === 'ol' ? `${idx + 1}.` : '•', indent: tag === 'ol' ? 16 : 12 };
          await drawRichLines(runs, { x: margin + 20, maxW: contentW - 20, lineHeight: setup.lineSpacing || 1.4, spaceAfter: 3, prefix });
        }
        cursorY -= 5;
        return;
      }

      // Recurse into generic wrapper divs or any block containing nested block elements / page breaks
      if (node.querySelector('.wr-page-break, table, ul, ol, hr, h1, h2, h3, h4, blockquote, pre, .wr-callout') || (tag === 'div' && node.querySelector('p, div'))) {
        for (const child of node.childNodes) {
          await processNode(child);
        }
        return;
      }

      // Check for standalone images inside paragraphs/divs
      const childImgs = [...node.querySelectorAll(':scope > img')];
      if (childImgs.length && !node.textContent.trim()) {
        for (const im of childImgs) await drawImageEl(im);
        return;
      }

      const kind = node.dataset?.kind || '';
      let size = setup.baseSize || 11;
      let bold = false, italic = false, color = '#0f172a', spaceBefore = 0, spaceAfter = 7, align = getAlign(node);
      if (kind === 'title') { size = 24; bold = true; spaceAfter = 6; }
      else if (kind === 'subtitle') { size = 14; color = '#475569'; spaceAfter = 12; }
      else if (kind === 'caption') { size = 9; italic = true; color = '#475569'; align = 'center'; spaceAfter = 8; }
      else if (tag === 'h1') { size = 19; bold = true; spaceBefore = 10; spaceAfter = 6; }
      else if (tag === 'h2') { size = 15.5; bold = true; spaceBefore = 8; spaceAfter = 5; }
      else if (tag === 'h3') { size = 13; bold = true; spaceBefore = 6; spaceAfter = 4; }
      else if (tag === 'h4') { size = 11.5; bold = true; italic = true; spaceBefore = 5; spaceAfter = 4; }

      if (spaceBefore && cursorY < topY - 8) cursorY -= spaceBefore;
      const runs = collectRuns(node, { size, bold, italic, family: defaultFamily, color });
      await drawRichLines(runs, { x: margin, maxW: contentW, align, lineHeight: setup.lineSpacing || 1.4, spaceAfter });
      for (const im of childImgs) await drawImageEl(im);
    };

    for (const child of editorEl.childNodes) {
      await processNode(child);
    }

    // Apply Header, Footer, Page Numbers & Optional Watermark to all pages
    const total = pages.length;
    const wmFont = setup.watermark ? await getFont('sans', true, false) : null;
    for (let i = 0; i < total; i++) {
      const p = pages[i];
      if (setup.headerText) {
        const hTxt = sanitizeWinAnsi(setup.headerText);
        p.drawText(hTxt, { x: margin, y: pageH - margin * 0.58, size: 8.5, font: baseFont, color: rgb(0.42, 0.48, 0.56) });
        p.drawLine({ start: { x: margin, y: pageH - margin * 0.68 }, end: { x: pageW - margin, y: pageH - margin * 0.68 }, thickness: 0.4, color: rgb(0.86, 0.89, 0.93) });
      }
      if (setup.footerText) {
        p.drawText(sanitizeWinAnsi(setup.footerText), { x: margin, y: margin * 0.48, size: 8.5, font: baseFont, color: rgb(0.42, 0.48, 0.56) });
      }
      if (setup.pageNumbers) {
        const pn = `Page ${i + 1} of ${total}`;
        const pw = baseFont.widthOfTextAtSize(pn, 8.5);
        p.drawText(pn, { x: setup.footerText ? pageW - margin - pw : (pageW - pw) / 2, y: margin * 0.48, size: 8.5, font: baseFont, color: rgb(0.35, 0.42, 0.5) });
      }
      if (setup.watermark && wmFont) {
        const wm = sanitizeWinAnsi(setup.watermark);
        const wSz = 52;
        const ww = wmFont.widthOfTextAtSize(wm, wSz);
        p.drawText(wm, {
          x: pageW / 2 - (ww / 2) * Math.cos(Math.PI / 4),
          y: pageH / 2 - (ww / 2) * Math.sin(Math.PI / 4),
          size: wSz,
          font: wmFont,
          color: rgb(0.75, 0.78, 0.84),
          opacity: 0.24,
          rotate: degrees(42)
        });
      }
    }

    return { blob: new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' }), pageCount: total };
  }

  /* ---- Export DOCX & Markdown Helpers ---- */
  async function exportWriterToDocx(editorEl, docName) {
    if (!global.docx) throw new Error('DOCX library loading, try again.');
    const {
      Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
      Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType
    } = global.docx;

    const mapAlign = (el) => {
      const a = (el?.style?.textAlign || '').toLowerCase();
      if (a === 'center') return AlignmentType.CENTER;
      if (a === 'right') return AlignmentType.RIGHT;
      if (a === 'justify') return AlignmentType.JUSTIFIED;
      return AlignmentType.LEFT;
    };

    const runsToDocx = (runs, defaults = {}) => {
      const out = [];
      for (const r of runs) {
        if (r.br) { out.push(new TextRun({ break: 1 })); continue; }
        if (!r.text) continue;
        const hex = (r.color || defaults.color || '').replace('#', '').toUpperCase();
        const opts = {
          text: r.text,
          bold: !!(r.bold || defaults.bold),
          italics: !!(r.italic || defaults.italic),
          strike: !!r.strike
        };
        if (r.underline) opts.underline = {};
        if (r.size) opts.size = Math.round(r.size * 2);
        if (/^[0-9A-F]{6}$/.test(hex) && hex !== '0F172A' && hex !== '000000') opts.color = hex;
        if (r.family === 'mono') opts.font = 'Courier New';
        out.push(new TextRun(opts));
      }
      return out.length ? out : [new TextRun({ text: '' })];
    };

    const tableBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
    const cellBorders = { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder };
    const children = [];

    const pushNode = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const txt = node.nodeValue.trim();
        if (txt) children.push(new Paragraph({ children: [new TextRun({ text: txt })] }));
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (node.classList?.contains('wr-page-break')) {
        children.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: '' })] }));
        return;
      }
      if (tag === 'table') {
        const trs = [...node.querySelectorAll('tr')];
        if (!trs.length) return;
        const colCount = Math.max(1, ...trs.map(tr => tr.children.length));
        const colPct = Math.floor(100 / colCount);
        const rows = trs.map(tr => {
          const cells = [...tr.children];
          const isHeaderRow = cells.some(c => c.tagName.toLowerCase() === 'th');
          const rowCells = [];
          for (let ci = 0; ci < colCount; ci++) {
            const cellEl = cells[ci];
            const isTh = isHeaderRow || cellEl?.tagName?.toLowerCase() === 'th';
            const runs = cellEl ? collectRuns(cellEl, { size: 10.5, bold: isTh, family: 'sans', color: '#0f172a' }) : [];
            const cellOpts = {
              width: { size: colPct, type: WidthType.PERCENTAGE },
              borders: cellBorders,
              margins: { top: 80, bottom: 80, left: 110, right: 110 },
              children: [new Paragraph({ children: runsToDocx(runs, { bold: isTh }) })]
            };
            if (isTh) cellOpts.shading = { type: ShadingType.CLEAR, fill: 'EEF2F7', color: 'auto' };
            rowCells.push(new TableCell(cellOpts));
          }
          return new TableRow({ tableHeader: isHeaderRow, children: rowCells });
        });
        children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
        children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
        return;
      }
      if (tag === 'ul' || tag === 'ol') {
        const isTask = node.dataset?.type === 'taskList';
        const items = [...node.children].filter(c => c.tagName.toLowerCase() === 'li');
        items.forEach((li, idx) => {
          const chk = isTask ? li.querySelector('input[type="checkbox"]') : null;
          const prefix = isTask ? (chk?.checked ? '☑ ' : '☐ ') : (tag === 'ol' ? `${idx + 1}. ` : '• ');
          const runs = collectRuns(li, { size: 11, family: 'sans', color: '#0f172a' });
          children.push(new Paragraph({
            indent: { left: 360 },
            spacing: { after: 60 },
            children: [new TextRun({ text: prefix, bold: tag === 'ol' }), ...runsToDocx(runs)]
          }));
        });
        return;
      }
      if (tag === 'pre') {
        const lines = (node.textContent || '').replace(/\r/g, '').split('\n');
        lines.forEach(cl => {
          children.push(new Paragraph({
            spacing: { after: 20 },
            children: [new TextRun({ text: cl, font: 'Courier New', size: 19 })]
          }));
        });
        return;
      }
      if (tag === 'hr') {
        children.push(new Paragraph({ thematicBreak: true, children: [new TextRun({ text: '' })] }));
        return;
      }
      if (node.querySelector?.('table, ul, ol, h1, h2, h3, h4, blockquote, pre') && tag === 'div' && !node.classList.contains('wr-callout')) {
        for (const ch of node.childNodes) pushNode(ch);
        return;
      }
      const txt = (node.textContent || '').trim();
      if (!txt) return;
      const kind = node.dataset?.kind || '';
      const alignment = mapAlign(node);
      if (tag === 'h1' || kind === 'title') {
        const runs = collectRuns(node, { size: 18, bold: true, family: 'sans', color: '#0f172a' });
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment, children: runsToDocx(runs, { bold: true }) }));
      } else if (tag === 'h2' || kind === 'subtitle') {
        const runs = collectRuns(node, { size: 14, bold: tag === 'h2', family: 'sans', color: '#0f172a' });
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, alignment, children: runsToDocx(runs, { bold: tag === 'h2' }) }));
      } else if (tag === 'h3' || tag === 'h4') {
        const runs = collectRuns(node, { size: 12, bold: true, family: 'sans', color: '#0f172a' });
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, alignment, children: runsToDocx(runs, { bold: true }) }));
      } else if (tag === 'blockquote') {
        const runs = collectRuns(node, { size: 11, italic: true, family: 'sans', color: '#475569' });
        children.push(new Paragraph({ indent: { left: 420 }, alignment, children: runsToDocx(runs, { italic: true }) }));
      } else {
        const runs = collectRuns(node, { size: 11, family: 'sans', color: '#0f172a' });
        children.push(new Paragraph({ alignment, spacing: { after: 100 }, children: runsToDocx(runs) }));
      }
    };

    for (const ch of editorEl.childNodes) pushNode(ch);
    if (!children.length) children.push(new Paragraph({ text: '' }));
    const d = new Document({ title: docName || 'Document', sections: [{ children }] });
    return Packer.toBlob(d);
  }

  function exportWriterToMarkdown(editorEl) {
    const out = [];
    for (const el of editorEl.children) {
      const tag = el.tagName.toLowerCase();
      const t = (el.textContent || '').trim();
      if (el.classList.contains('wr-page-break')) { out.push('\n---\n'); continue; }
      if (tag === 'hr') { out.push('---'); continue; }
      if (tag === 'h1' || el.dataset?.kind === 'title') out.push(`# ${t}`);
      else if (tag === 'h2' || el.dataset?.kind === 'subtitle') out.push(`## ${t}`);
      else if (tag === 'h3') out.push(`### ${t}`);
      else if (tag === 'h4') out.push(`#### ${t}`);
      else if (tag === 'blockquote') out.push(`> ${t}`);
      else if (tag === 'pre') out.push(`\`\`\`\n${el.textContent}\n\`\`\``);
      else if (tag === 'ul') {
        const isTask = el.dataset.type === 'taskList';
        [...el.querySelectorAll('li')].forEach(li => {
          const chk = isTask ? (li.querySelector('input')?.checked ? '[x] ' : '[ ] ') : '';
          out.push(`- ${chk}${li.textContent.trim()}`);
        });
      } else if (tag === 'ol') {
        [...el.querySelectorAll('li')].forEach((li, i) => out.push(`${i + 1}. ${li.textContent.trim()}`));
      } else if (tag === 'table') {
        const trs = [...el.querySelectorAll('tr')];
        trs.forEach((tr, ri) => {
          const cells = [...tr.children].map(c => c.textContent.trim().replace(/\|/g, '\\|'));
          out.push(`| ${cells.join(' | ')} |`);
          if (ri === 0) out.push(`| ${cells.map(() => '---').join(' | ')} |`);
        });
      } else if (t) out.push(t);
    }
    return out.join('\n\n');
  }

  /* ---- Main Write PDF Studio Mount ---- */
  function mountWritePdf(root, { initialFiles = [], onChainTool }) {
    let setup = {
      paperSize: 'a4',
      orientation: 'portrait',
      marginMm: 22,
      defaultFont: 'Inter, Arial, sans-serif',
      baseSize: 11,
      lineSpacing: 1.4,
      headerText: '',
      footerText: '',
      pageNumbers: true,
      watermark: '',
      columns: 1
    };
    let docName = 'Document';
    let viewPages = true;
    let zoom = 1;
    let outlineOpen = false;
    let selectedImg = null;
    let activeTableCell = null;

    // Restore auto-saved draft if present (sanitized!)
    let initialHtml = TEMPLATES.blank.html;
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (saved && saved.html) {
        initialHtml = sanitizeHtml(saved.html) || TEMPLATES.blank.html;
        if (saved.docName) docName = saved.docName;
        if (saved.setup) setup = { ...setup, ...saved.setup };
      }
    } catch (_) {}

    root.innerHTML = `
      <div class="wr-shell" id="wr-shell">
        <!-- Top Action Bar -->
        <div class="wr-topbar">
          <div class="wr-group">
            <div class="wr-menu-wrap">
              <button type="button" class="wr-btn" id="wr-new-btn" title="New document or template">New ▾</button>
              <div class="wr-dropdown hidden" id="wr-new-menu">
                <button type="button" data-tpl="blank">Blank Document</button>
                <div class="wr-dd-sep"></div>
                <button type="button" data-tpl="letter">Business Letter</button>
                <button type="button" data-tpl="invoice">Invoice / Quotation</button>
                <button type="button" data-tpl="resume">Resume / CV</button>
                <button type="button" data-tpl="minutes">Meeting Minutes</button>
                <button type="button" data-tpl="report">Project Report</button>
                <div id="wr-draft-history"></div>
              </div>
            </div>
            <label class="wr-btn" title="Open DOCX, MD, HTML, TXT or PDF" style="cursor:pointer;">Open<input type="file" class="sr-only" id="wr-open-file" accept=".html,.htm,.md,.markdown,.txt,.docx,.pdf"></label>
            <button type="button" class="wr-btn" id="wr-save-html" title="Save editable HTML draft (Ctrl+S)">Save</button>
            <input type="text" class="wr-doc-name" id="wr-doc-name" value="${escapeHtml(docName)}" placeholder="Document" aria-label="Document name">
          </div>

          <div class="wr-group">
            <button type="button" class="wr-btn" id="wr-find-btn" title="Find & Replace (Ctrl+F)">Find</button>
            <button type="button" class="wr-btn" id="wr-outline-btn" title="Document Outline">Outline</button>
            <button type="button" class="wr-btn" id="wr-setup-btn" title="Page Setup">⚙ Page Setup</button>
            <button type="button" class="wr-btn" id="wr-full-btn" title="Toggle Fullscreen">⛶</button>
            <div class="wr-menu-wrap">
              <button type="button" class="wr-btn" id="wr-more-btn" title="More export options">⋯</button>
              <div class="wr-dropdown wr-dd-right hidden" id="wr-more-menu">
                <button type="button" data-mact="docx">Export Word (.docx)</button>
                <button type="button" data-mact="md">Export Markdown (.md)</button>
                <button type="button" data-mact="print">Print / Browser PDF</button>
                <div class="wr-dd-sep"></div>
                <button type="button" data-mact="clear-doc" style="color:var(--danger);">Clear Document</button>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="wr-export-pdf">Create PDF</button>
          </div>
        </div>

        <!-- Word-Processor Formatting Ribbon -->
        <div class="wr-ribbon" id="wr-ribbon">
          <div class="wr-rgroup">
            <button type="button" class="wr-ibtn" data-cmd="undo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="wr-ibtn" data-cmd="redo" title="Redo (Ctrl+Y)">↷</button>
          </div>
          <span class="wr-sep"></span>
          <div class="wr-rgroup">
            <select class="wr-select" id="wr-style" title="Paragraph style">
              <option value="p">Normal</option>
              <option value="title">Title</option>
              <option value="subtitle">Subtitle</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
              <option value="h4">Heading 4</option>
              <option value="blockquote">Quote</option>
              <option value="pre">Code</option>
              <option value="caption">Caption</option>
            </select>
            <select class="wr-select" id="wr-font" title="Font family">
              <option value="Inter, Arial, sans-serif">Sans</option>
              <option value="Georgia, 'Times New Roman', serif">Serif</option>
              <option value="'JetBrains Mono', 'Courier New', monospace">Mono</option>
              <option value="Caveat, cursive">Script</option>
            </select>
            <select class="wr-select" id="wr-size" title="Font size (pt)" style="width:62px;">
              ${[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].map(s => `<option value="${s}" ${s === 11 ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <span class="wr-sep"></span>
          <div class="wr-rgroup">
            <button type="button" class="wr-ibtn" data-cmd="bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
            <button type="button" class="wr-ibtn" data-cmd="italic" title="Italic (Ctrl+I)"><em>I</em></button>
            <button type="button" class="wr-ibtn" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
            <button type="button" class="wr-ibtn" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
            <button type="button" class="wr-ibtn" data-cmd="superscript" title="Superscript">x²</button>
            <button type="button" class="wr-ibtn" data-cmd="subscript" title="Subscript">x₂</button>
            <label class="wr-color-btn" title="Text color"><span>A</span><input type="color" id="wr-fg-col" value="#0f172a"></label>
            <label class="wr-color-btn" title="Highlight color"><span style="background:#fef08a;color:#0f172a;padding:0 3px;border-radius:3px;">H</span><input type="color" id="wr-bg-col" value="#fef08a"></label>
            <button type="button" class="wr-ibtn" data-cmd="removeFormat" title="Clear formatting">⌫</button>
          </div>
          <span class="wr-sep"></span>
          <div class="wr-rgroup">
            <button type="button" class="wr-ibtn" data-cmd="justifyLeft" title="Align left">⫤</button>
            <button type="button" class="wr-ibtn" data-cmd="justifyCenter" title="Center">≡</button>
            <button type="button" class="wr-ibtn" data-cmd="justifyRight" title="Align right">⫣</button>
            <button type="button" class="wr-ibtn" data-cmd="justifyFull" title="Justify">≣</button>
            <button type="button" class="wr-ibtn" data-cmd="outdent" title="Decrease indent">⇤</button>
            <button type="button" class="wr-ibtn" data-cmd="indent" title="Increase indent">⇥</button>
          </div>
          <span class="wr-sep"></span>
          <div class="wr-rgroup">
            <button type="button" class="wr-ibtn" data-cmd="insertUnorderedList" title="Bulleted list">•≡</button>
            <button type="button" class="wr-ibtn" data-cmd="insertOrderedList" title="Numbered list">1.</button>
            <button type="button" class="wr-ibtn" id="wr-task-btn" title="Checklist">☑</button>
          </div>
          <span class="wr-sep"></span>
          <div class="wr-rgroup">
            <button type="button" class="wr-ibtn" id="wr-link-btn" title="Insert link">🔗</button>
            <label class="wr-ibtn" title="Insert picture" style="cursor:pointer;">🖼<input type="file" class="sr-only" id="wr-img-file" accept="image/*"></label>
            <div class="wr-menu-wrap">
              <button type="button" class="wr-ibtn" id="wr-tbl-btn" title="Insert table">⊞</button>
              <div class="wr-dropdown wr-tbl-picker hidden" id="wr-tbl-menu">
                <div class="wr-tbl-lbl" id="wr-tbl-lbl">Insert Table (3 × 3)</div>
                <div class="wr-tbl-grid" id="wr-tbl-grid"></div>
              </div>
            </div>
            <div class="wr-menu-wrap">
              <button type="button" class="wr-btn" id="wr-ins-btn" title="Insert block">+ Insert ▾</button>
              <div class="wr-dropdown wr-dd-right hidden" id="wr-ins-menu">
                <button type="button" data-ins="pageBreak">Page Break</button>
                <button type="button" data-ins="hr">Horizontal Line</button>
                <button type="button" data-ins="date">Today's Date</button>
                <button type="button" data-ins="callout">Callout Box</button>
                <button type="button" data-ins="toc">Table of Contents</button>
                <button type="button" data-ins="signature">Draw Signature…</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Optional Find & Replace Strip -->
        <div class="wr-find-bar hidden" id="wr-find-bar">
          <input type="text" class="input" id="wr-find-q" placeholder="Find…" style="max-width:190px;padding:5px 9px;font-size:0.8rem;">
          <input type="text" class="input" id="wr-find-r" placeholder="Replace with…" style="max-width:190px;padding:5px 9px;font-size:0.8rem;">
          <span class="fmt-chip" id="wr-find-cnt">0 matches</span>
          <button type="button" class="btn btn-secondary btn-xs" id="wr-rep-one">Replace</button>
          <button type="button" class="btn btn-secondary btn-xs" id="wr-rep-all">Replace All</button>
          <button type="button" class="btn btn-secondary btn-xs" id="wr-find-close">✕</button>
        </div>

        <!-- Contextual Table / Image Bar -->
        <div class="wr-ctx-strip hidden" id="wr-table-bar">
          <span class="fmt-chip">Table</span>
          <button type="button" class="btn btn-secondary btn-xs" data-ta="add-row">+ Row</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ta="add-col">+ Col</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ta="del-row">− Row</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ta="del-col">− Col</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ta="borders">Borders: All</button>
          <button type="button" class="btn btn-danger btn-xs" data-ta="del-tbl">Delete Table</button>
        </div>
        <div class="wr-ctx-strip hidden" id="wr-img-bar">
          <span class="fmt-chip">Image</span>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="w25">25%</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="w50">50%</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="w75">75%</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="w100">100%</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="left">Left</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="center">Center</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="right">Right</button>
          <button type="button" class="btn btn-secondary btn-xs" data-ia="frame">Frame</button>
          <button type="button" class="btn btn-danger btn-xs" data-ia="del">Delete</button>
        </div>

        <!-- Main Workspace Body: Outline Sidebar + Paper Sheet Stage -->
        <div class="wr-body">
          <aside class="wr-outline hidden" id="wr-outline">
            <div class="wr-outline-head">Outline</div>
            <div class="wr-outline-list" id="wr-outline-list"></div>
          </aside>

          <div class="wr-canvas-bg" id="wr-canvas-bg">
            <div class="wr-sheet-scaler" id="wr-sheet-scaler">
              <div class="wr-sheet" id="wr-sheet">
                <div class="wr-sheet-header hidden" id="wr-sheet-hdr"></div>
                <div class="wr-editor" id="wr-editor" contenteditable="true" spellcheck="true" data-placeholder="Start writing…"></div>
                <div class="wr-sheet-footer hidden" id="wr-sheet-ftr"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom Status Bar -->
        <div class="wr-status">
          <span id="wr-counts">Pages: 1 · Words: 0 · Characters: 0</span>
          <span class="wr-saved-pill" id="wr-saved-lbl">Saved locally</span>
          <div class="wr-group" style="margin-left:auto;">
            <div class="seg-group" style="padding:2px;">
              <button type="button" class="seg-btn active" id="wr-v-pages" style="padding:3px 9px;font-size:0.72rem;">Pages</button>
              <button type="button" class="seg-btn" id="wr-v-cont" style="padding:3px 9px;font-size:0.72rem;">Continuous</button>
            </div>
            <select class="wr-select" id="wr-zoom" style="width:74px;" aria-label="Zoom">
              <option value="0.75">75%</option>
              <option value="1" selected>100%</option>
              <option value="1.25">125%</option>
              <option value="1.5">150%</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Page Setup Modal -->
      <div class="modal-backdrop hidden" id="wr-setup-modal" role="dialog" aria-modal="true">
        <div class="modal-box dev-modal-box">
          <header class="modal-header">
            <h2 style="font-size:1.02rem;font-weight:800;">Page Setup</h2>
            <button type="button" class="dev-close-btn" id="wr-setup-close">✕</button>
          </header>
          <div class="modal-body">
            <div class="row-2">
              <div class="field"><label class="field-label">Paper Size</label>
                <select class="select" id="wrs-size">
                  <option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option><option value="a5">A5</option>
                </select>
              </div>
              <div class="field"><label class="field-label">Orientation</label>
                <select class="select" id="wrs-orient">
                  <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                </select>
              </div>
            </div>
            <div class="row-2">
              <div class="field"><label class="field-label">Margins</label>
                <select class="select" id="wrs-margin">
                  <option value="12">Narrow (12 mm)</option><option value="22" selected>Normal (22 mm)</option><option value="30">Wide (30 mm)</option>
                </select>
              </div>
              <div class="field"><label class="field-label">Line Spacing</label>
                <select class="select" id="wrs-lh">
                  <option value="1.15">Compact (1.15)</option><option value="1.4" selected>Normal (1.4)</option><option value="1.65">Relaxed (1.65)</option><option value="2">Double (2.0)</option>
                </select>
              </div>
            </div>
            <div class="field"><label class="field-label">Header Text</label><input class="input" id="wrs-hdr" placeholder="Optional running header"></div>
            <div class="field"><label class="field-label">Footer Text</label><input class="input" id="wrs-ftr" placeholder="Optional running footer"></div>
            <div class="field"><label class="field-label">Watermark</label><input class="input" id="wrs-wm" placeholder="e.g. DRAFT or CONFIDENTIAL"></div>
            <label class="checkbox-row"><input type="checkbox" id="wrs-pnum" checked><span>Include page numbers (Page 1 of N)</span></label>
            <button type="button" class="btn btn-primary btn-block" id="wrs-apply" style="margin-top:12px;">Apply Setup</button>
          </div>
        </div>
      </div>

      <!-- Inline Draw Signature Modal -->
      <div class="modal-backdrop hidden" id="wr-sig-modal" role="dialog" aria-modal="true">
        <div class="modal-box dev-modal-box">
          <header class="modal-header">
            <h2 style="font-size:1.02rem;font-weight:800;">Draw Signature</h2>
            <button type="button" class="dev-close-btn" id="wr-sig-close">✕</button>
          </header>
          <div class="modal-body">
            <canvas id="wr-sig-pad" width="420" height="150" style="width:100%;height:150px;background:#fff;border:1.5px dashed var(--border-strong);border-radius:10px;touch-action:none;cursor:crosshair;"></canvas>
            <div class="toolbar-strip" style="margin-top:12px;margin-bottom:0;">
              <button type="button" class="btn btn-secondary btn-sm" id="wr-sig-clear">Clear</button>
              <button type="button" class="btn btn-primary btn-sm" id="wr-sig-insert">Insert Signature</button>
            </div>
          </div>
        </div>
      </div>

      <div id="wr-progress" class="mt-2"></div>
      <div id="wr-results"></div>
    `;

    const shell = root.querySelector('#wr-shell');
    const sheet = root.querySelector('#wr-sheet');
    const scaler = root.querySelector('#wr-sheet-scaler');
    const editor = root.querySelector('#wr-editor');
    const hdrPreview = root.querySelector('#wr-sheet-hdr');
    const ftrPreview = root.querySelector('#wr-sheet-ftr');
    const nameInput = root.querySelector('#wr-doc-name');
    const countsEl = root.querySelector('#wr-counts');
    const savedEl = root.querySelector('#wr-saved-lbl');
    const progressEl = root.querySelector('#wr-progress');
    const resultsEl = root.querySelector('#wr-results');

    editor.innerHTML = initialHtml;

    const closeAllMenus = () => root.querySelectorAll('.wr-dropdown').forEach(d => d.classList.add('hidden'));

    const applySheetLayout = () => {
      const p = PAPER_SIZES_MM[setup.paperSize] || PAPER_SIZES_MM.a4;
      const wMm = setup.orientation === 'landscape' ? p.h : p.w;
      const hMm = setup.orientation === 'landscape' ? p.w : p.h;
      const pxPerMm = 96 / 25.4;
      const wPx = Math.round(wMm * pxPerMm);
      const hPx = Math.round(hMm * pxPerMm);
      sheet.style.width = `${wPx}px`;
      sheet.style.minHeight = viewPages ? `${hPx}px` : '420px';
      sheet.style.padding = `${Math.round(setup.marginMm * pxPerMm)}px`;
      editor.style.fontFamily = setup.defaultFont;
      editor.style.lineHeight = String(setup.lineSpacing);
      sheet.classList.toggle('continuous', !viewPages);
      scaler.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
      scaler.style.transformOrigin = 'top center';

      hdrPreview.textContent = setup.headerText || '';
      hdrPreview.classList.toggle('hidden', !setup.headerText);
      const ftrStr = [setup.footerText, setup.pageNumbers ? 'Page 1 of N' : ''].filter(Boolean).join('   ·   ');
      ftrPreview.textContent = ftrStr;
      ftrPreview.classList.toggle('hidden', !ftrStr);
      updateCountsAndOutline();
    };

    let saveTimer = null;
    const scheduleAutoSave = () => {
      savedEl.textContent = 'Saving…';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ docName: nameInput.value || 'Document', html: editor.innerHTML, setup }));
          savedEl.textContent = 'Saved locally';
        } catch (_) { savedEl.textContent = 'Local draft full'; }
      }, 450);
    };

    const updateCountsAndOutline = () => {
      const text = (editor.innerText || '').trim();
      const words = text ? text.split(/\s+/).length : 0;
      const chars = text.length;
      const p = PAPER_SIZES_MM[setup.paperSize] || PAPER_SIZES_MM.a4;
      const hPx = Math.round((setup.orientation === 'landscape' ? p.w : p.h) * (96 / 25.4));
      const manualBreaks = editor.querySelectorAll('.wr-page-break').length;
      const estPages = Math.max(1 + manualBreaks, Math.ceil(sheet.scrollHeight / Math.max(400, hPx)));
      countsEl.textContent = `Pages: ${estPages} · Words: ${words.toLocaleString()} · Characters: ${chars.toLocaleString()}`;

      // Refresh Outline
      const ol = root.querySelector('#wr-outline-list');
      const heads = [...editor.querySelectorAll('h1, h2, h3, h4, p[data-kind="title"]')];
      if (!heads.length) {
        ol.innerHTML = '<div class="layer-empty" style="font-size:0.76rem;">Add headings to build outline</div>';
      } else {
        ol.innerHTML = heads.map((h, i) => {
          const lvl = h.dataset.kind === 'title' ? 1 : parseInt(h.tagName.slice(1), 10) || 1;
          return `<button type="button" class="wr-ol-item lvl-${lvl}" data-hi="${i}">${escapeHtml(h.textContent.trim() || '(Empty)')}</button>`;
        }).join('');
        ol.querySelectorAll('[data-hi]').forEach(b => b.addEventListener('click', () => {
          heads[parseInt(b.dataset.hi, 10)]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }));
      }
    };

    const updateContextualBars = () => {
      const sel = global.getSelection();
      const anchor = sel?.anchorNode;
      const el = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
      activeTableCell = el?.closest?.('td, th') || null;
      const tblBar = root.querySelector('#wr-table-bar');
      tblBar.classList.toggle('hidden', !activeTableCell);
      if (activeTableCell) {
        const tbl = activeTableCell.closest('table');
        const b = tbl?.dataset.borders || 'all';
        tblBar.querySelector('[data-ta="borders"]').textContent = `Borders: ${b[0].toUpperCase() + b.slice(1)}`;
      }
      root.querySelector('#wr-img-bar').classList.toggle('hidden', !selectedImg || !editor.contains(selectedImg));

      // Sync active state on B/I/U/S buttons
      ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].forEach(cmd => {
        const btn = root.querySelector(`[data-cmd="${cmd}"]`);
        if (btn) {
          try { btn.classList.toggle('active', document.queryCommandState(cmd)); } catch (_) {}
        }
      });
    };

    editor.addEventListener('input', () => { updateCountsAndOutline(); scheduleAutoSave(); });
    editor.addEventListener('keyup', updateContextualBars);
    editor.addEventListener('mouseup', updateContextualBars);
    editor.addEventListener('click', e => {
      const img = e.target.closest('img');
      selectedImg = img && editor.contains(img) ? img : null;
      editor.querySelectorAll('img.wr-img-sel').forEach(i => i.classList.remove('wr-img-sel'));
      if (selectedImg) selectedImg.classList.add('wr-img-sel');
      updateContextualBars();
    });

    // Toolbar menus
    const bindMenu = (btnSel, menuSel) => {
      root.querySelector(btnSel).addEventListener('click', e => {
        e.stopPropagation();
        const menu = root.querySelector(menuSel);
        const wasHidden = menu.classList.contains('hidden');
        closeAllMenus();
        if (wasHidden) menu.classList.remove('hidden');
      });
    };
    bindMenu('#wr-new-btn', '#wr-new-menu');
    bindMenu('#wr-more-btn', '#wr-more-menu');
    bindMenu('#wr-tbl-btn', '#wr-tbl-menu');
    bindMenu('#wr-ins-btn', '#wr-ins-menu');
    const onDocClick = (e) => { if (!e.target.closest('.wr-menu-wrap')) closeAllMenus(); };
    document.addEventListener('click', onDocClick);

    const hasWrittenContent = () => (editor.innerText || '').trim().length > 0;
    const confirmReplace = (actionLabel) => {
      if (!hasWrittenContent()) return true;
      const ok = global.confirm(`Replace your current document (${actionLabel})? A backup will be saved in New ▾ → Recent Drafts.`);
      if (ok) {
        saveDraftSnapshot(nameInput.value || docName, editor.innerHTML, setup);
        renderDraftHistoryMenu();
      }
      return ok;
    };

    const renderDraftHistoryMenu = () => {
      const host = root.querySelector('#wr-draft-history');
      if (!host) return;
      const list = loadDraftHistory();
      if (!list.length) { host.innerHTML = ''; return; }
      host.innerHTML = `<div class="wr-dd-sep"></div><div style="padding:4px 10px;font-size:0.7rem;font-weight:700;color:var(--text-tertiary);text-transform:uppercase;">Recent Drafts</div>` +
        list.map(d => `<button type="button" data-restore-draft="${escapeHtml(d.id)}" title="${escapeHtml(d.snippet)}">↺ ${escapeHtml(d.docName)}</button>`).join('');
      host.querySelectorAll('[data-restore-draft]').forEach(b => b.addEventListener('click', () => {
        const target = loadDraftHistory().find(x => x.id === b.dataset.restoreDraft);
        if (!target) return;
        if (hasWrittenContent()) saveDraftSnapshot(nameInput.value || docName, editor.innerHTML, setup);
        editor.innerHTML = sanitizeHtml(target.html) || '<p><br></p>';
        nameInput.value = target.docName || 'Document';
        docName = nameInput.value;
        if (target.setup) setup = { ...setup, ...target.setup };
        closeAllMenus();
        applySheetLayout();
        scheduleAutoSave();
        renderDraftHistoryMenu();
        showToast('Draft restored', 'success', 1800);
      }));
    };
    renderDraftHistoryMenu();

    // Templates (asks before replacing non-empty text & saves a backup snapshot)
    root.querySelectorAll('#wr-new-menu [data-tpl]').forEach(btn => btn.addEventListener('click', () => {
      const tpl = TEMPLATES[btn.dataset.tpl] || TEMPLATES.blank;
      if (!confirmReplace(`load "${tpl.name}"`)) { closeAllMenus(); return; }
      editor.innerHTML = sanitizeHtml(tpl.html);
      nameInput.value = tpl.name;
      docName = tpl.name;
      closeAllMenus();
      updateCountsAndOutline();
      scheduleAutoSave();
      editor.focus();
    }));

    // Build 6x6 table picker grid
    const tblGrid = root.querySelector('#wr-tbl-grid');
    const tblLbl = root.querySelector('#wr-tbl-lbl');
    for (let r = 1; r <= 6; r++) {
      for (let c = 1; c <= 6; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'wr-tg-cell';
        cell.dataset.r = String(r); cell.dataset.c = String(c);
        cell.addEventListener('mouseenter', () => {
          tblLbl.textContent = `Insert Table (${r} × ${c})`;
          tblGrid.querySelectorAll('.wr-tg-cell').forEach(x => x.classList.toggle('hi', +x.dataset.r <= r && +x.dataset.c <= c));
        });
        cell.addEventListener('click', () => {
          let html = '<table data-borders="all"><thead><tr>' + Array.from({ length: c }, (_, i) => `<th>Header ${i + 1}</th>`).join('') + '</tr></thead><tbody>';
          for (let ri = 1; ri < r; ri++) html += '<tr>' + Array.from({ length: c }, () => '<td>Cell</td>').join('') + '</tr>';
          html += '</tbody></table><p><br></p>';
          editor.focus();
          document.execCommand('insertHTML', false, html);
          closeAllMenus();
          updateCountsAndOutline();
          scheduleAutoSave();
        });
        tblGrid.appendChild(cell);
      }
    }

    // Standard execCommand buttons
    root.querySelectorAll('[data-cmd]').forEach(btn => btn.addEventListener('click', () => {
      editor.focus();
      document.execCommand(btn.dataset.cmd, false, null);
      updateContextualBars();
      scheduleAutoSave();
    }));

    // Paragraph style selector
    root.querySelector('#wr-style').addEventListener('change', e => {
      const v = e.target.value;
      editor.focus();
      if (['title', 'subtitle', 'caption'].includes(v)) {
        document.execCommand('formatBlock', false, 'p');
        const sel = global.getSelection();
        const block = (sel?.anchorNode?.nodeType === 1 ? sel.anchorNode : sel?.anchorNode?.parentElement)?.closest('p,h1,h2,h3,h4,blockquote,pre');
        if (block && editor.contains(block)) block.dataset.kind = v;
      } else {
        document.execCommand('formatBlock', false, v);
        const sel = global.getSelection();
        const block = (sel?.anchorNode?.nodeType === 1 ? sel.anchorNode : sel?.anchorNode?.parentElement)?.closest('p,h1,h2,h3,h4,blockquote,pre');
        if (block && editor.contains(block)) delete block.dataset.kind;
      }
      updateCountsAndOutline();
      scheduleAutoSave();
    });

    root.querySelector('#wr-font').addEventListener('change', e => {
      editor.focus();
      if (global.getSelection()?.toString()) document.execCommand('fontName', false, e.target.value);
      else { setup.defaultFont = e.target.value; applySheetLayout(); }
      scheduleAutoSave();
    });

    root.querySelector('#wr-size').addEventListener('change', e => {
      const pt = parseInt(e.target.value, 10) || 11;
      editor.focus();
      const sel = global.getSelection();
      if (sel && !sel.isCollapsed) {
        document.execCommand('insertHTML', false, `<span style="font-size:${pt}pt;">${escapeHtml(sel.toString())}</span>`);
      } else {
        setup.baseSize = pt;
        editor.style.fontSize = `${pt}pt`;
      }
      scheduleAutoSave();
    });

    root.querySelector('#wr-fg-col').addEventListener('input', e => { editor.focus(); document.execCommand('foreColor', false, e.target.value); scheduleAutoSave(); });
    root.querySelector('#wr-bg-col').addEventListener('input', e => { editor.focus(); document.execCommand('hiliteColor', false, e.target.value); scheduleAutoSave(); });

    // Checklist button
    root.querySelector('#wr-task-btn').addEventListener('click', () => {
      editor.focus();
      document.execCommand('insertHTML', false, '<ul data-type="taskList"><li><input type="checkbox"><span>Task item</span></li></ul><p><br></p>');
      scheduleAutoSave();
    });

    // Link button
    root.querySelector('#wr-link-btn').addEventListener('click', () => {
      const url = global.prompt('Enter URL (https://…):', 'https://');
      if (!url) return;
      editor.focus();
      if (global.getSelection()?.isCollapsed) {
        document.execCommand('insertHTML', false, `<a href="${escapeHtml(url)}" target="_blank">${escapeHtml(url)}</a>`);
      } else {
        document.execCommand('createLink', false, url);
      }
      scheduleAutoSave();
    });

    // Insert Image
    root.querySelector('#wr-img-file').addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        editor.focus();
        document.execCommand('insertHTML', false, `<p><img src="${reader.result}" data-w-pct="75" data-align="center" style="width:75%;display:block;margin:8px auto;"></p>`);
        scheduleAutoSave();
      };
      reader.readAsDataURL(f);
      e.target.value = '';
    });

    // Insert menu items
    root.querySelectorAll('#wr-ins-menu [data-ins]').forEach(btn => btn.addEventListener('click', () => {
      const k = btn.dataset.ins;
      closeAllMenus();
      if (k === 'signature') { openSigModal(); return; }
      editor.focus();
      if (k === 'pageBreak') {
        const pb = document.createElement('div');
        pb.className = 'wr-page-break';
        pb.contentEditable = 'false';
        pb.innerHTML = '<span>Page Break</span>';
        const afterP = document.createElement('p');
        afterP.innerHTML = '<br>';
        const sel = global.getSelection();
        let cur = sel?.anchorNode;
        while (cur && cur.parentNode !== editor) cur = cur.parentNode;
        if (cur && cur.parentNode === editor) {
          cur.after(pb);
          pb.after(afterP);
        } else {
          editor.appendChild(pb);
          editor.appendChild(afterP);
        }
        const range = document.createRange();
        range.setStart(afterP, 0);
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
      } else if (k === 'hr') document.execCommand('insertHTML', false, '<hr><p><br></p>');
      else if (k === 'date') document.execCommand('insertText', false, new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }));
      else if (k === 'callout') document.execCommand('insertHTML', false, '<div class="wr-callout"><strong>Note:</strong> Add your highlighted remark here.</div><p><br></p>');
      else if (k === 'toc') {
        const hs = [...editor.querySelectorAll('h1, h2, h3')];
        if (!hs.length) return showToast('Add Headings (H1–H3) first.', 'info');
        const list = hs.map(h => `<li>${escapeHtml(h.textContent.trim())}</li>`).join('');
        document.execCommand('insertHTML', false, `<div class="wr-callout"><strong>Table of Contents</strong><ol style="margin:4px 0 0 18px;">${list}</ol></div><p><br></p>`);
      }
      updateCountsAndOutline();
      scheduleAutoSave();
    }));

    // Table contextual actions
    root.querySelectorAll('#wr-table-bar [data-ta]').forEach(btn => btn.addEventListener('click', () => {
      if (!activeTableCell) return;
      const tr = activeTableCell.closest('tr');
      const tbl = activeTableCell.closest('table');
      const colIdx = [...tr.children].indexOf(activeTableCell);
      const act = btn.dataset.ta;
      if (act === 'add-row') {
        const nr = document.createElement('tr');
        for (let i = 0; i < tr.children.length; i++) nr.innerHTML += '<td>Cell</td>';
        tr.after(nr);
      } else if (act === 'del-row') {
        if (tbl.querySelectorAll('tr').length > 1) tr.remove();
        else tbl.remove();
      } else if (act === 'add-col') {
        tbl.querySelectorAll('tr').forEach((row, ri) => {
          const el = document.createElement(ri === 0 && row.parentElement.tagName === 'THEAD' ? 'th' : 'td');
          el.textContent = ri === 0 ? 'Column' : 'Cell';
          row.children[colIdx]?.after(el);
        });
      } else if (act === 'del-col') {
        if (tr.children.length > 1) tbl.querySelectorAll('tr').forEach(row => row.children[colIdx]?.remove());
        else tbl.remove();
      } else if (act === 'borders') {
        const cur = tbl.dataset.borders || 'all';
        tbl.dataset.borders = cur === 'all' ? 'rows' : cur === 'rows' ? 'none' : 'all';
      } else if (act === 'del-tbl') {
        tbl.remove();
        activeTableCell = null;
      }
      updateContextualBars();
      scheduleAutoSave();
    }));

    // Image contextual actions
    root.querySelectorAll('#wr-img-bar [data-ia]').forEach(btn => btn.addEventListener('click', () => {
      if (!selectedImg) return;
      const a = btn.dataset.ia;
      if (a.startsWith('w')) {
        const pct = a.slice(1);
        selectedImg.dataset.wPct = pct;
        selectedImg.style.width = `${pct}%`;
      } else if (['left', 'center', 'right'].includes(a)) {
        selectedImg.dataset.align = a;
        selectedImg.style.display = 'block';
        selectedImg.style.margin = a === 'center' ? '8px auto' : a === 'right' ? '8px 0 8px auto' : '8px auto 8px 0';
      } else if (a === 'frame') {
        selectedImg.dataset.frame = selectedImg.dataset.frame === 'border' ? '' : 'border';
      } else if (a === 'del') {
        selectedImg.remove();
        selectedImg = null;
      }
      updateContextualBars();
      scheduleAutoSave();
    }));

    // Draw Signature Modal
    const sigModal = root.querySelector('#wr-sig-modal');
    const sigPad = root.querySelector('#wr-sig-pad');
    const sigCtx = sigPad.getContext('2d');
    let sigDrawing = false;
    const openSigModal = () => {
      sigCtx.clearRect(0, 0, sigPad.width, sigPad.height);
      sigModal.classList.remove('hidden');
    };
    const sigPos = (e) => {
      const r = sigPad.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (sigPad.width / r.width), y: (e.clientY - r.top) * (sigPad.height / r.height) };
    };
    sigPad.addEventListener('pointerdown', e => {
      sigDrawing = true; sigPad.setPointerCapture(e.pointerId);
      const p = sigPos(e); sigCtx.beginPath(); sigCtx.moveTo(p.x, p.y);
      sigCtx.strokeStyle = '#0f172a'; sigCtx.lineWidth = 2.6; sigCtx.lineCap = 'round'; sigCtx.lineJoin = 'round';
    });
    sigPad.addEventListener('pointermove', e => {
      if (!sigDrawing) return;
      const p = sigPos(e); sigCtx.lineTo(p.x, p.y); sigCtx.stroke();
    });
    sigPad.addEventListener('pointerup', () => { sigDrawing = false; });
    root.querySelector('#wr-sig-clear').addEventListener('click', () => sigCtx.clearRect(0, 0, sigPad.width, sigPad.height));
    root.querySelector('#wr-sig-close').addEventListener('click', () => sigModal.classList.add('hidden'));
    root.querySelector('#wr-sig-insert').addEventListener('click', () => {
      const url = sigPad.toDataURL('image/png');
      sigModal.classList.add('hidden');
      editor.focus();
      document.execCommand('insertHTML', false, `<p><img src="${url}" data-w-pct="35" data-align="left" style="width:35%;display:block;"></p>`);
      scheduleAutoSave();
    });

    // Outline, Find/Replace, Fullscreen, View Modes, Zoom
    root.querySelector('#wr-outline-btn').addEventListener('click', () => {
      outlineOpen = !outlineOpen;
      root.querySelector('#wr-outline').classList.toggle('hidden', !outlineOpen);
      root.querySelector('#wr-outline-btn').classList.toggle('active', outlineOpen);
    });

    const findBar = root.querySelector('#wr-find-bar');
    const findQ = root.querySelector('#wr-find-q');
    const findR = root.querySelector('#wr-find-r');
    const updateFindCount = () => {
      const q = findQ.value;
      if (!q) { root.querySelector('#wr-find-cnt').textContent = '0 matches'; return; }
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      const m = (editor.innerText || '').match(rx);
      root.querySelector('#wr-find-cnt').textContent = `${m ? m.length : 0} matches`;
    };
    root.querySelector('#wr-find-btn').addEventListener('click', () => {
      findBar.classList.toggle('hidden');
      if (!findBar.classList.contains('hidden')) { findQ.focus(); updateFindCount(); }
    });
    root.querySelector('#wr-find-close').addEventListener('click', () => findBar.classList.add('hidden'));
    findQ.addEventListener('input', updateFindCount);

    const replaceInTextNodes = (all) => {
      const q = findQ.value;
      if (!q) return;
      const rep = findR.value;
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let count = 0, node;
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), all ? 'gi' : 'i');
      while ((node = walker.nextNode())) {
        if (rx.test(node.nodeValue)) {
          node.nodeValue = node.nodeValue.replace(rx, rep);
          count++;
          if (!all) break;
        }
      }
      updateFindCount();
      updateCountsAndOutline();
      scheduleAutoSave();
      showToast(count ? `Replaced ${count} occurrence${count > 1 ? 's' : ''}` : 'No matches found', count ? 'success' : 'info', 1600);
    };
    root.querySelector('#wr-rep-one').addEventListener('click', () => replaceInTextNodes(false));
    root.querySelector('#wr-rep-all').addEventListener('click', () => replaceInTextNodes(true));

    root.querySelector('#wr-full-btn').addEventListener('click', () => {
      shell.classList.toggle('fullscreen');
    });

    root.querySelector('#wr-v-pages').addEventListener('click', () => {
      viewPages = true;
      root.querySelector('#wr-v-pages').classList.add('active');
      root.querySelector('#wr-v-cont').classList.remove('active');
      applySheetLayout();
    });
    root.querySelector('#wr-v-cont').addEventListener('click', () => {
      viewPages = false;
      root.querySelector('#wr-v-cont').classList.add('active');
      root.querySelector('#wr-v-pages').classList.remove('active');
      applySheetLayout();
    });
    root.querySelector('#wr-zoom').addEventListener('change', e => {
      zoom = parseFloat(e.target.value) || 1;
      applySheetLayout();
    });

    // Page Setup Modal
    const setupModal = root.querySelector('#wr-setup-modal');
    root.querySelector('#wr-setup-btn').addEventListener('click', () => {
      root.querySelector('#wrs-size').value = setup.paperSize;
      root.querySelector('#wrs-orient').value = setup.orientation;
      root.querySelector('#wrs-margin').value = String(setup.marginMm);
      root.querySelector('#wrs-lh').value = String(setup.lineSpacing);
      root.querySelector('#wrs-hdr').value = setup.headerText;
      root.querySelector('#wrs-ftr').value = setup.footerText;
      root.querySelector('#wrs-wm').value = setup.watermark;
      root.querySelector('#wrs-pnum').checked = !!setup.pageNumbers;
      setupModal.classList.remove('hidden');
    });
    root.querySelector('#wr-setup-close').addEventListener('click', () => setupModal.classList.add('hidden'));
    root.querySelector('#wrs-apply').addEventListener('click', () => {
      setup.paperSize = root.querySelector('#wrs-size').value;
      setup.orientation = root.querySelector('#wrs-orient').value;
      setup.marginMm = parseInt(root.querySelector('#wrs-margin').value, 10) || 22;
      setup.lineSpacing = parseFloat(root.querySelector('#wrs-lh').value) || 1.4;
      setup.headerText = root.querySelector('#wrs-hdr').value.trim();
      setup.footerText = root.querySelector('#wrs-ftr').value.trim();
      setup.watermark = root.querySelector('#wrs-wm').value.trim();
      setup.pageNumbers = root.querySelector('#wrs-pnum').checked;
      setupModal.classList.add('hidden');
      applySheetLayout();
      scheduleAutoSave();
    });

    // Open File (DOCX, MD, HTML, TXT, PDF) — sanitized & confirms before replacing non-empty work
    const openFileIntoEditor = async (f, { skipConfirm = false } = {}) => {
      if (!f) return;
      if (!skipConfirm && !confirmReplace(`open "${f.name}"`)) return;
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      nameInput.value = getBaseName(f.name);
      try {
        if (ext === 'docx' && global.mammoth) {
          const res = await global.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
          editor.innerHTML = sanitizeHtml(res.value) || '<p><br></p>';
        } else if ((ext === 'md' || ext === 'markdown') && global.marked) {
          editor.innerHTML = sanitizeHtml(global.marked.parse(await f.text())) || '<p><br></p>';
        } else if (ext === 'html' || ext === 'htm') {
          const parsed = new DOMParser().parseFromString(await f.text(), 'text/html');
          const metaSetup = parsed.querySelector('meta[name="tkp-setup"]');
          if (metaSetup) { try { setup = { ...setup, ...JSON.parse(metaSetup.content) }; } catch (_) {} }
          editor.innerHTML = sanitizeHtml(parsed.body?.innerHTML || '') || '<p><br></p>';
        } else if (ext === 'pdf') {
          const pagesData = await pdf.extractTextFromPdf(f, { pageRange: 'all' });
          editor.innerHTML = pagesData.map(pg => pg.text.split(/\n+/).filter(Boolean).map(l => `<p>${escapeHtml(l)}</p>`).join('')).join('<div class="wr-page-break" contenteditable="false"><span>Page Break</span></div>') || '<p><br></p>';
        } else {
          const txt = await f.text();
          editor.innerHTML = txt.split(/\r?\n/).map(l => `<p>${l ? escapeHtml(l) : '<br>'}</p>`).join('');
        }
        applySheetLayout();
        scheduleAutoSave();
        showToast(`Opened ${f.name}`, 'success', 1800);
      } catch (err) {
        showToast(FCPro.utils.formatPdfError ? FCPro.utils.formatPdfError(err) : (err.message || 'Could not open file'), 'error');
      }
    };
    root.querySelector('#wr-open-file').addEventListener('change', e => { openFileIntoEditor(e.target.files?.[0]); e.target.value = ''; });

    // Save HTML Draft
    const saveHtmlDraft = () => {
      const nm = (nameInput.value || 'Document').trim();
      const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${escapeHtml(nm)}</title><meta name="tkp-setup" content="${escapeHtml(JSON.stringify(setup))}"></head><body>${sanitizeHtml(editor.innerHTML)}</body></html>`;
      FCPro.utils.downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${nm}.html`);
      showToast('HTML draft saved', 'success', 1600);
    };
    root.querySelector('#wr-save-html').addEventListener('click', saveHtmlDraft);

    // More Menu Exports
    root.querySelectorAll('#wr-more-menu [data-mact]').forEach(btn => btn.addEventListener('click', async () => {
      const act = btn.dataset.mact;
      closeAllMenus();
      const nm = (nameInput.value || 'Document').trim();
      try {
        if (act === 'docx') {
          const blob = await exportWriterToDocx(editor, nm);
          ui.renderResultsCenter(resultsEl, { headline: 'Word Document Ready', outputs: [{ originalName: `${nm}.docx`, ext: 'docx', blob }] });
        } else if (act === 'md') {
          const md = exportWriterToMarkdown(editor);
          ui.renderResultsCenter(resultsEl, { headline: 'Markdown Ready', outputs: [{ originalName: `${nm}.md`, ext: 'md', blob: new Blob([md], { type: 'text/markdown' }), textContent: md }] });
        } else if (act === 'print') {
          const w = global.open('', '_blank', 'width=900,height=700');
          if (!w) return showToast('Allow popups to open print view.', 'warning');
          w.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(nm)}</title><style>body{font-family:${escapeHtml(setup.defaultFont)};font-size:${setup.baseSize}pt;line-height:${setup.lineSpacing};margin:${setup.marginMm}mm;color:#0f172a;}table{border-collapse:collapse;width:100%;}th,td{border:1px solid #94a3b8;padding:6px;}th{background:#f1f5f9;}blockquote{border-left:3px solid #cbd5e1;padding-left:12px;color:#475569;}.wr-page-break{page-break-after:always;height:0;overflow:hidden;}</style></head><body>${sanitizeHtml(editor.innerHTML)}</body></html>`);
          w.document.close();
          setTimeout(() => { w.focus(); w.print(); }, 250);
        } else if (act === 'clear-doc') {
          if (!confirmReplace('clear document')) return;
          editor.innerHTML = '<p><br></p>';
          nameInput.value = 'Document';
          updateCountsAndOutline();
          scheduleAutoSave();
        }
      } catch (err) { showToast(err.message, 'error'); }
    }));

    // Create Vector PDF!
    root.querySelector('#wr-export-pdf').addEventListener('click', async () => {
      const btn = root.querySelector('#wr-export-pdf');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progressEl);
      tracker.update(1, 2, 'Building vector PDF…');
      try {
        const nm = (nameInput.value || 'Document').trim();
        const { blob, pageCount } = await exportWriterToPdf(editor, setup, nm);
        tracker.done('PDF Ready');
        setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(resultsEl, {
          headline: 'PDF Created',
          outputs: [{ originalName: `${nm}.pdf`, ext: 'pdf', blob, note: `${pageCount} page${pageCount > 1 ? 's' : ''}` }],
          onChainTool
        });
        resultsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        tracker.remove();
        showToast(err.message || 'Could not export PDF', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    nameInput.addEventListener('input', scheduleAutoSave);

    // Keyboard shortcuts (Ctrl+S, Ctrl+F)
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveHtmlDraft(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        findBar.classList.remove('hidden');
        findQ.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    // Allow Start New to confirm & archive the current letter safely
    FCPro._writerGuard = () => confirmReplace('start fresh');

    applySheetLayout();
    if (initialFiles.length) openFileIntoEditor(initialFiles[0], { skipConfirm: true });

    return () => {
      if (FCPro._writerGuard) FCPro._writerGuard = null;
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
      clearTimeout(saveTimer);
    };
  }

  FCPro.writerDrafts = { loadHistory: loadDraftHistory, saveSnapshot: saveDraftSnapshot };
  FCPro.pdfTools = Object.assign(FCPro.pdfTools || {}, {
    'write-pdf': mountWritePdf
  });
})(window);
