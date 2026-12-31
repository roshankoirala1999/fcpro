#!/usr/bin/env node
'use strict';
/**
 * Generates assets/Toolkit-Pro-Guide.pdf from js/catalog.js (tool list, categories, colors)
 * and scripts/manual-content.js (text), so the manual can't drift from the app.
 * Needs the dev dependency pdf-lib: run `npm ci` once, then `npm run manual`.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PDFDocument, PDFName, PDFString, StandardFonts, rgb } = require('pdf-lib');
const content = require('./manual-content.js');

const ROOT = path.resolve(__dirname, '..');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/catalog.js'), 'utf8'), sandbox);
const { TOOLS, CATEGORIES } = sandbox.window.FCPro.catalog;

const SECTION_TITLES = {
  organize: 'Organize PDF', optimize: 'Optimize PDF', edit: 'Edit & Sign PDF', 'to-pdf': 'Convert To PDF',
  'from-pdf': 'Convert From PDF', media: 'Media & Data', utilities: 'Utilities'
};
const DEVELOPER = 'RK';
const WHATSAPP_URL = 'https://wa.me/roshankoirala';

const W = 595.28, H = 841.89, MARGIN = 44, INNER = W - MARGIN * 2, BOTTOM = 62;

const hex = h => rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
const tint = h => rgb(...[1, 3, 5].map(i => 1 - (1 - parseInt(h.slice(i, i + 2), 16) / 255) * 0.08));
const INK = hex('#0f172a'), BODY = hex('#1e293b'), MUTED = hex('#475569'), LINE = hex('#e2e8f0'), BLUE = hex('#2563eb'), WHITE = rgb(1, 1, 1);

async function main() {
  const sections = CATEGORIES
    .filter(c => SECTION_TITLES[c.id])
    .map(c => ({ ...c, title: SECTION_TITLES[c.id], tools: TOOLS.filter(t => t.category === c.id) }));
  const count = TOOLS.length;
  const listed = sections.reduce((n, s) => n + s.tools.length, 0);
  if (listed !== count) throw new Error(`Only ${listed} of ${count} tools belong to a manual section.`);
  for (const t of TOOLS) if (!content.tools[t.id]) throw new Error(`scripts/manual-content.js has no text for "${t.id}".`);

  const doc = await PDFDocument.create();
  doc.setTitle('Toolkit Pro — Complete User Manual');
  doc.setSubject(`Complete guide explaining the working and practical uses of all ${count} Toolkit Pro tools`);
  doc.setAuthor(DEVELOPER);
  doc.setCreator('Toolkit Pro');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);

  let page, y;
  const text = (str, x, ty, size, font = regular, color = BODY) => page.drawText(str, { x, y: ty, size, font, color });
  const rect = (x, ry, width, height, color, border) =>
    page.drawRectangle({ x, y: ry, width, height, color, ...(border ? { borderColor: LINE, borderWidth: 0.8 } : {}) });
  const wrap = (str, size, width) => {
    const lines = [''];
    for (const word of str.split(' ')) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (regular.widthOfTextAtSize(next, size) <= width) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    return lines;
  };
  const link = (x, ly, width, height, url) => {
    const ref = doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [x, ly, x + width, ly + height], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) }
    }));
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (annots) annots.push(ref);
    else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
  };
  const newPage = () => {
    page = doc.addPage([W, H]);
    text(`Toolkit Pro — User Manual (All ${count} Tools)`, MARGIN, H - 31, 8.5, bold, MUTED);
    page.drawLine({ start: { x: MARGIN, y: H - 39 }, end: { x: W - MARGIN, y: H - 39 }, thickness: 0.8, color: LINE });
    y = H - 60;
  };
  const sectionBar = (title, right, color) => {
    rect(MARGIN, y - 28, INNER, 28, color);
    text(title, MARGIN + 12, y - 18, 11, bold, WHITE);
    if (right) text(right, W - MARGIN - 12 - bold.widthOfTextAtSize(right, 9), y - 18, 9, bold, WHITE);
    y -= 42;
  };

  // Cover
  page = doc.addPage([W, H]);
  rect(0, H - 235, W, 235, INK);
  ['#ff4757', '#f59e0b', '#10b981', '#2563eb'].forEach((c, i) => rect((W / 4) * i, H - 235, W / 4, 6, hex(c)));
  rect(MARGIN, H - 72, 146, 24, hex('#ff4757'));
  text('COMPLETE USER MANUAL', 54, H - 64, 9, bold, WHITE);
  text('Toolkit Pro', MARGIN, H - 128, 38, bold, WHITE);
  text(`${count}-in-1 Browser PDF Studio, File Converter & Utility Suite`, MARGIN, H - 158, 13.5, regular, hex('#cbd5e1'));
  text('100% Client-Side  |  Zero Uploads  |  Live Layers  |  Visual Crop  |  AD/BS & Finance', MARGIN, H - 186, 9.5, mono, hex('#94a3b8'));
  text(`Designed & engineered by ${DEVELOPER}`, MARGIN, H - 212, 9.5, regular, hex('#e2e8f0'));

  y = H - 275;
  text('Quick Start & App Navigation', MARGIN, y, 15, bold, INK);
  y -= 12;
  for (const [title, body] of content.quickStart) {
    const lines = wrap(body.replace('{count}', count), 9, INNER - 28);
    const h = 26 + lines.length * 11;
    rect(MARGIN, y - h, INNER, h, hex('#f8fafc'), true);
    rect(MARGIN, y - h, 4, h, BLUE);
    text(title, MARGIN + 14, y - 15, 10, bold, INK);
    lines.forEach((l, i) => text(l, MARGIN + 14, y - 28 - i * 11, 9, regular, MUTED));
    y -= h + 7;
  }
  y -= 18;
  text(`Tool Directory (${count} Tools Across ${sections.length} Categories)`, MARGIN, y, 14, bold, INK);
  y -= 12;
  sections.forEach((s, i) => {
    rect(MARGIN, y - 21, INNER, 21, tint(s.color));
    rect(MARGIN, y - 21, 5, 21, hex(s.color));
    text(`${i + 1}. ${s.title}`, MARGIN + 12, y - 14, 9.5, bold, hex(s.color));
    const names = s.tools.map(t => content.tools[t.id].name.replace(/ \(.*/, '')).join(', ');
    const room = INNER - 148 - 10;
    text(names, MARGIN + 148, y - 14, Math.min(8.5, 8.5 * room / regular.widthOfTextAtSize(names, 8.5)));
    y -= 25;
  });

  // Tools
  newPage();
  const TEXT_W = INNER - 80;
  sections.forEach((s, i) => {
    s.tools.forEach((tool, k) => {
      const t = content.tools[tool.id];
      const working = wrap(t.working, 9.1, TEXT_W), uses = wrap(t.uses, 9.1, TEXT_W);
      const h = 40 + (working.length + uses.length) * 12.6 + 4;
      if (y - h - (k === 0 ? 42 : 0) < BOTTOM) newPage();
      if (k === 0) sectionBar(`${i + 1}. ${s.title.toUpperCase()}`, `${s.tools.length} Tools`, hex(s.color));
      const top = y;
      rect(MARGIN, top - h, INNER, h, WHITE, true);
      rect(MARGIN + 4, top - 22, INNER - 4, 22, tint(s.color));
      rect(MARGIN, top - h, 4, h, hex(s.color));
      text(t.name, 57, top - 15, 10.5, bold, INK);
      text('Working:', 57, top - 35, 8.8, bold, hex(s.color));
      working.forEach((l, n) => text(l, 110, top - 35 - n * 12.6, 9.1));
      const uy = top - 35 - working.length * 12.6 - 4;
      text('Uses:', 57, uy, 8.8, bold, INK);
      uses.forEach((l, n) => text(l, 110, uy - n * 12.6, 9.1, regular, MUTED));
      y = top - h - 10;
    });
    y -= 2;
  });

  // Shortcuts and developer
  if (y - 42 - content.shortcuts.length * 14.5 - 60 < BOTTOM) newPage();
  sectionBar('KEYBOARD SHORTCUTS & DEVELOPER INFO', '', INK);
  for (const [keys, action] of content.shortcuts) {
    text(keys, MARGIN + 10, y, 9, mono, BLUE);
    text(action, MARGIN + 168, y, 9);
    y -= 14.5;
  }
  y -= 4;
  rect(MARGIN, y - 46, INNER, 46, hex('#f8fafc'), true);
  text(`Designed & engineered by ${DEVELOPER}`, MARGIN + 14, y - 19, 10, bold, INK);
  text('Contact on WhatsApp', MARGIN + 14, y - 35, 9, regular, BLUE);
  link(MARGIN + 14, y - 38, regular.widthOfTextAtSize('Contact on WhatsApp', 9), 13, WHATSAPP_URL);

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    p.drawLine({ start: { x: MARGIN, y: 44 }, end: { x: W - MARGIN, y: 44 }, thickness: 0.8, color: LINE });
    text(`Toolkit Pro · 100% Client-Side Studio · ${DEVELOPER}`, MARGIN, 31, 8, regular, MUTED);
    const n = `Page ${i + 1} of ${pages.length}`;
    text(n, W - MARGIN - bold.widthOfTextAtSize(n, 8), 31, 8, bold, MUTED);
  });

  const out = path.join(ROOT, 'assets/Toolkit-Pro-Guide.pdf');
  fs.writeFileSync(out, await doc.save());
  console.log(`Wrote ${path.relative(ROOT, out)}: ${count} tools, ${pages.length} pages.`);
}

main().catch(err => { console.error(err.message); process.exit(1); });
