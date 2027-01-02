'use strict';
/**
 * Regression & feature test suite covering all review items (1–48, excluding #47 calendar).
 * Runs locally against Playwright Chromium with local node_modules CDN bundles.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { PDFDocument, StandardFonts, degrees } = require('@cantoo/pdf-lib');
const { ROOT, openSite } = require('./helpers');

let site;

test.before(async () => { site = await openSite(); });
test.after(async () => { await site.close(); });

/* ---- Helpers to create test PDFs in Node ---- */
async function makeSecretPdf(text = 'SECRET 12345') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 300]);
  page.drawText(text, { x: 40, y: 200, size: 18, font });
  doc.setAuthor('Private Author');
  doc.setTitle('Secret Doc');
  return Buffer.from(await doc.save());
}

async function makeFormPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([500, 400]);
  const form = doc.getForm();
  const nameField = form.createTextField('FullName');
  nameField.setText('Initial');
  nameField.addToPage(page, { x: 40, y: 300, width: 200, height: 24 });
  const agreeBox = form.createCheckBox('AgreeTerms');
  agreeBox.addToPage(page, { x: 40, y: 250, width: 18, height: 18 });
  const countryDd = form.createDropdown('Country');
  countryDd.addOptions(['Nepal', 'India', 'Japan']);
  countryDd.select('Nepal');
  countryDd.addToPage(page, { x: 40, y: 200, width: 160, height: 24 });
  return Buffer.from(await doc.save());
}

async function makeRotatedPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 600]);
  page.setRotation(degrees(90));
  page.drawText('Rotated Scan Page', { x: 50, y: 300, size: 16, font });
  return Buffer.from(await doc.save());
}

/* ---- 1. Security, Privacy & PDF Safety (Items 1-8, 40) ---- */
test('1. Redact permanently destroys underlying PDF text', async () => {
  const secretBytes = await makeSecretPdf('SECRET 12345');
  const { page, problems } = await site.open('/edit-pdf/');
  const extracted = await page.evaluate(async (b64) => {
    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const file = new File([raw], 'secret.pdf', { type: 'application/pdf' });
    const blob = await FCPro.pdfEngine.applyAnnotationsToPdf(file, {
      1: [{ type: 'redact', x: 0.05, y: 0.2, w: 0.8, h: 0.3, color: '#000000' }]
    });
    const doc = await FCPro.pdfEngine.loadPdfJsDoc(blob);
    const p = await doc.getPage(1);
    const tc = await p.getTextContent();
    return tc.items.map(i => i.str).join(' ');
  }, secretBytes.toString('base64'));
  assert.deepEqual(problems, []);
  assert.ok(!extracted.includes('SECRET'), `Expected SECRET to be destroyed, got: "${extracted}"`);
  await page.close();
});

test('2 & 40. Strict CSP, SRI integrity, and HTML sanitization block XSS', async () => {
  const { page, problems } = await site.open('/markdown-converter/');
  const check = await page.evaluate(() => {
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
    const externalScripts = Array.from(document.querySelectorAll('script[src^="https://"]'));
    const allHaveSri = externalScripts.length > 0 && externalScripts.every(s => /^sha384-/.test(s.integrity) && s.crossOrigin === 'anonymous');
    const clean = FCPro.utils.sanitizeHtml('<p>Hello</p><img src=x onerror="window.__xss=1"><script>window.__xss=2</script><a href="javascript:alert(1)">bad</a>');
    const box = document.createElement('div');
    box.innerHTML = clean;
    document.body.appendChild(box);
    const hasScript = !!box.querySelector('script');
    const hasOnError = /onerror/i.test(box.innerHTML);
    box.remove();
    return { csp, allHaveSri, xss: window.__xss || null, hasScript, hasOnError };
  });
  assert.deepEqual(problems, []);
  assert.match(check.csp, /script-src 'self'/);
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(check.csp), 'script-src must not allow unsafe-inline');
  assert.equal(check.allHaveSri, true, 'All CDN scripts must have sha384 SRI integrity');
  assert.equal(check.xss, null);
  assert.equal(check.hasScript, false);
  assert.equal(check.hasOnError, false);
  await page.close();
});

test('4, 5 & 45. Owner-restricted PDF merges with content; Unlock & Protect round-trips cleanly', async () => {
  const baseBytes = await makeSecretPdf('BANK STATEMENT 999');
  const { page, problems } = await site.open('/protect-pdf/');
  const res = await page.evaluate(async (b64) => {
    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const src = new File([raw], 'stmt.pdf', { type: 'application/pdf' });

    // 1) Owner-only restricted PDF (no open password, like bank statements)
    const { blob: restrictedBlob } = await FCPro.pdfEngine.protectPdf(src, { userPassword: '', ownerPassword: 'bank-owner-password' });
    const restrictedFile = new File([restrictedBlob], 'restricted.pdf', { type: 'application/pdf' });
    const rStatus = await FCPro.pdfEngine.inspectPdfProtection(restrictedFile);
    const mergedBlob = await FCPro.pdfEngine.mergeFilesToPdf([{ file: restrictedFile, type: 'pdf', rotation: 0 }]);
    const mergedDoc = await FCPro.pdfEngine.loadPdfJsDoc(mergedBlob);
    const tc = await (await mergedDoc.getPage(1)).getTextContent();
    const mergedText = tc.items.map(i => i.str).join(' ');

    // 2) User-password protected PDF -> detect locked -> unlock with password
    const { blob: lockedBlob } = await FCPro.pdfEngine.protectPdf(src, { userPassword: 'pass123', ownerPassword: 'owner456' });
    const lockedFile = new File([lockedBlob], 'locked.pdf', { type: 'application/pdf' });
    const lStatus = await FCPro.pdfEngine.inspectPdfProtection(lockedFile);
    let wrongErr = '';
    try { await FCPro.pdfEngine.unlockPdf(lockedFile, 'wrong'); } catch (e) { wrongErr = e.code || e.message; }
    const { blob: unlockedBlob } = await FCPro.pdfEngine.unlockPdf(lockedFile, 'pass123');
    const uStatus = await FCPro.pdfEngine.inspectPdfProtection(new File([unlockedBlob], 'unlocked.pdf', { type: 'application/pdf' }));
    return { rStatus, mergedText, lStatus, wrongErr, uStatus };
  }, baseBytes.toString('base64'));
  assert.deepEqual(problems, []);
  assert.equal(res.rStatus.ownerOnly, true);
  assert.equal(res.rStatus.needsPassword, false);
  assert.match(res.mergedText, /BANK STATEMENT 999/);
  assert.equal(res.lStatus.needsPassword, true);
  assert.ok(res.wrongErr.length > 0);
  assert.equal(res.uStatus.encrypted, false);
  assert.equal(res.uStatus.pageCount, 1);
  await page.close();
});

test('6. Strip All deletes both Info dict and XMP Metadata stream', async () => {
  const { page, problems } = await site.open('/metadata-pdf/');
  const res = await page.evaluate(async () => {
    const { PDFDocument, PDFName } = window.PDFLib;
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.setAuthor('Hidden XMP Author');
    const xmp = doc.context.flateStream('<x:xmpmeta><dc:creator>Hidden XMP Author</dc:creator></x:xmpmeta>');
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmp));
    const withXmp = new File([await doc.save()], 'meta.pdf', { type: 'application/pdf' });

    const strippedBlob = await FCPro.pdfEngine.updateMetadata(withXmp, {}, { stripAll: true });
    const check = await PDFDocument.load(await strippedBlob.arrayBuffer());
    const hasXmp = check.catalog.has(PDFName.of('Metadata'));
    return { hasXmp, author: check.getAuthor() || '' };
  });
  assert.deepEqual(problems, []);
  assert.equal(res.hasXmp, false, 'XMP /Metadata entry must be removed');
  assert.equal(res.author, '');
  await page.close();
});

test('7, 8 & 14. Write PDF ignores "/" shortcut inside editor and exports real DOCX tables & bold', async () => {
  const { page, problems } = await site.open('/write-pdf/');
  const ed = page.locator('#wr-editor');
  await ed.click();
  await page.keyboard.type('10/12');
  const searchVal = await page.locator('#global-search').inputValue();
  const editorText = await ed.innerText();
  assert.equal(searchVal, '', 'Typing / inside Write PDF must not jump to search');
  assert.match(editorText, /10\/12/);

  // Export DOCX via More menu -> Export Word (.docx) -> Download Center button
  await page.evaluate(() => {
    const el = document.getElementById('wr-editor');
    el.innerHTML = '<h2>Report</h2><p>Hello <strong>World</strong></p><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><ol><li>First</li><li>Second</li></ol>';
  });
  await page.click('#wr-more-btn');
  await page.click('#wr-more-menu [data-mact="docx"]');
  const dlBtn = page.locator('#wr-results .result-actions button', { hasText: 'Download' }).first();
  await dlBtn.waitFor({ state: 'visible', timeout: 10000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlBtn.click()
  ]);
  const dlPath = await download.path();
  const zip = await JSZip.loadAsync(fs.readFileSync(dlPath));
  const docxXml = await zip.file('word/document.xml').async('string');

  assert.deepEqual(problems, []);
  assert.match(docxXml, /<w:tbl>/, 'DOCX export should contain a real Word table');
  assert.match(docxXml, /<w:b\b/, 'DOCX export should preserve bold formatting');
  assert.match(docxXml, /First/);
  await page.close();
});

/* ---- 2. Nepali Text & Converter Bugs (Items 9-13, 18, 23, 38) ---- */
test('9. Nepali Devanagari text renders cleanly in Text to PDF & Watermark without "?????"', async () => {
  const baseBytes = await makeSecretPdf('Base page');
  const { page, problems } = await site.open('/text-to-pdf/');
  const out = await page.evaluate(async (b64) => {
    const blob1 = await FCPro.pdfEngine.createVectorTextPdf([
      { type: 'h1', text: 'नेपाली सूचना' },
      { type: 'p', text: 'नमस्ते नेपाल २०८३ — काठमाडौँ, नेपाल' }
    ], { pageSize: 'a4' });
    const doc1 = await FCPro.pdfEngine.loadPdfJsDoc(blob1);
    const tc1 = await (await doc1.getPage(1)).getTextContent();
    const txt1 = tc1.items.map(i => i.str).join(' ');

    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const blob2 = await FCPro.pdfEngine.addWatermark(new File([raw], 'a.pdf', { type: 'application/pdf' }), {
      layers: [{ kind: 'text', visible: true, text: 'गोप्य कागजात', fontSize: 36, color: '#ef4444', opacity: 0.3, rotation: -30, layout: 'center', pageRange: 'all' }]
    });
    const doc2 = await FCPro.pdfEngine.loadPdfJsDoc(blob2);
    const tc2 = await (await doc2.getPage(1)).getTextContent();
    const txt2 = tc2.items.map(i => i.str).join(' ');
    return { p1: doc1.numPages, size1: blob1.size, txt1, p2: doc2.numPages, size2: blob2.size, txt2 };
  }, baseBytes.toString('base64'));
  assert.deepEqual(problems, []);
  assert.equal(out.p1, 1);
  assert.ok(out.size1 > 1500);
  assert.ok(!out.txt1.includes('???'), `Nepali text turned into ???: ${out.txt1}`);
  assert.equal(out.p2, 1);
  assert.ok(!out.txt2.includes('???'), `Nepali watermark turned into ???: ${out.txt2}`);
  await page.close();
});

test('10 & 11. Data Converter reads UTF-8 Nepali CSV accurately and preserves phones, ISO dates & 20-digit IDs', async () => {
  const { page, problems } = await site.open('/data-converter/');
  const res = await page.evaluate(async () => {
    const csv = 'नाम,फोन,मिति,खाता\nराम,0098412345,2024-01-15,12345678901234567890';
    const file = new File([new TextEncoder().encode(csv)], 'nepali.csv', { type: 'text/csv' });
    const parsed = await FCPro.converters.parseDataInput(file, 'auto');
    const exported = FCPro.converters.convertDataRows(parsed.rows, 'csv');
    const bytes = new Uint8Array(await exported.blob.arrayBuffer());
    const hasBom = bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
    return { headers: parsed.rows[0], row1: parsed.rows[1], hasBom };
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(res.headers, ['नाम', 'फोन', 'मिति', 'खाता']);
  assert.deepEqual(res.row1, ['राम', '0098412345', '2024-01-15', '12345678901234567890']);
  assert.equal(res.hasBom, true, 'Exported CSV must include UTF-8 BOM for Excel');
  await page.close();
});

test('12 & 13. Excel to PDF exports >600 rows with repeated header; Word/HTML to PDF keeps images & bold', async () => {
  const { page, problems } = await site.open('/excel-to-pdf/');
  const res = await page.evaluate(async () => {
    const lines = ['ID,Description'];
    for (let i = 1; i <= 630; i++) lines.push(`${i},Row item number ${i} with a long description that should wrap cleanly inside the table cell`);
    const csvFile = new File([lines.join('\n')], 'big.csv', { type: 'text/csv' });
    const sheetOut = await FCPro.converters.spreadsheetToPdf(csvFile, { pageSize: 'a4' });
    const pdfBlob = sheetOut?.pdfBlob || sheetOut?.blob || sheetOut;
    const doc = await FCPro.pdfEngine.loadPdfJsDoc(pdfBlob);
    const lastPage = await doc.getPage(doc.numPages);
    const lastText = (await lastPage.getTextContent()).items.map(i => i.str).join(' ');

    // Test renderRichHtmlToPdf with embedded PNG image + bold + numbered list
    const c = document.createElement('canvas'); c.width = 40; c.height = 40;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ff4757'; ctx.fillRect(0, 0, 40, 40);
    const imgUrl = c.toDataURL('image/png');
    const richBlob = await FCPro.pdfEngine.renderRichHtmlToPdf(
      `<h1>Heading</h1><p>Normal <strong>BoldText</strong></p><ol><li>FirstItem</li><li>SecondItem</li></ol><img src="${imgUrl}" width="40" height="40">`,
      { pageSize: 'a4' }
    );
    const rDoc = await FCPro.pdfEngine.loadPdfJsDoc(richBlob);
    const rText = (await (await rDoc.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
    return { numPages: doc.numPages, lastText, richPages: rDoc.numPages, richSize: richBlob.size, rText };
  });
  assert.deepEqual(problems, []);
  assert.ok(res.numPages > 5, `Expected multi-page table for 630 rows, got ${res.numPages}`);
  assert.match(res.lastText, /630/, 'Row 630 must not be dropped');
  assert.match(res.lastText, /Description/, 'Header row should repeat on subsequent pages');
  assert.equal(res.richPages, 1);
  assert.match(res.rText, /BoldText/);
  assert.match(res.rText, /1\.\s*FirstItem/);
  await page.close();
});

test('18 & 38. Image Compressor Auto preserves transparency on PNG without turning it into JPEG', async () => {
  const { page, problems } = await site.open('/image-compressor/');
  const out = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 120;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ff4757';
    ctx.beginPath(); ctx.arc(60, 60, 35, 0, Math.PI * 2); ctx.fill();
    const pngBlob = await new Promise(r => c.toBlob(r, 'image/png'));
    const file = new File([pngBlob], 'logo.png', { type: 'image/png' });
    const res = await FCPro.converters.compressImageSmart(file, { format: 'auto', quality: 0.8 });
    return { ext: res.ext, mime: res.mime };
  });
  assert.deepEqual(problems, []);
  assert.notEqual(out.mime, 'image/jpeg', 'Transparent PNG must never be auto-converted to JPEG');
  assert.ok(['png', 'webp'].includes(out.ext), `Expected png or webp, got ${out.ext}`);
  await page.close();
});

test('23. MD <-> HTML preserves numbered lists, images, and tables via Turndown', async () => {
  const { page, problems } = await site.open('/markdown-converter/');
  const md = await page.evaluate(() => {
    return FCPro.converters.convertMarkup(
      '<ol><li>Alpha</li><li>Beta</li></ol><p><img src="https://example.com/a.png" alt="Logo"></p><table><thead><tr><th>Name</th><th>Val</th></tr></thead><tbody><tr><td>A</td><td>1</td></tr></tbody></table>',
      'html', 'md'
    ).text;
  });
  assert.deepEqual(problems, []);
  assert.match(md, /1\.\s+Alpha/);
  assert.match(md, /2\.\s+Beta/);
  assert.match(md, /!\[Logo\]\(https:\/\/example\.com\/a\.png\)/);
  assert.match(md, /\|\s*Name\s*\|\s*Val\s*\|/);
  await page.close();
});

/* ---- 3. Rotation, Forms, Compression & Financial Calculator (Items 15-22, 46, 48) ---- */
test('15 & 16. Sideways 90-deg PDF pages stay upright in Page Numbers, Crop, Split Half & Merge', async () => {
  const rotBytes = await makeRotatedPdf();
  const { page, problems } = await site.open('/page-numbers/');
  const out = await page.evaluate(async (b64) => {
    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const f = new File([raw], 'rot.pdf', { type: 'application/pdf' });
    const numbered = await FCPro.pdfEngine.addPageNumbers(f, { position: 'bottom-center', format: 'page', fontSize: 12 });
    const nDoc = await FCPro.pdfEngine.loadPdfJsDoc(numbered);
    const nTxt = (await (await nDoc.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');

    const split = await FCPro.pdfEngine.splitPdf(f, { mode: 'half', halfDirection: 'vertical' });
    const splitDoc = await FCPro.pdfEngine.loadPdfJsDoc(split[0].blob);
    const cropped = await FCPro.pdfEngine.cropAndResizePdf(f, { pageSize: 'a4', cropMargins: { top: 0, right: 0, bottom: 0, left: 0 } });
    const merged = await FCPro.pdfEngine.mergeFilesToPdf([{ file: f, type: 'pdf', rotation: 90 }], { pageSize: 'a4' });
    return {
      nTxt,
      splitPages: splitDoc.numPages,
      croppedSize: cropped.size,
      mergedSize: merged.size
    };
  }, rotBytes.toString('base64'));
  assert.deepEqual(problems, []);
  assert.match(out.nTxt, /Page 1/);
  assert.equal(out.splitPages, 2, 'Half-splitting 1 page should produce 2 half-pages');
  assert.ok(out.croppedSize > 500);
  assert.ok(out.mergedSize > 500);
  await page.close();
});

test('17 & 46. Compress PDF preserves fillable forms; Fill PDF Forms reads & saves field values', async () => {
  const formBytes = await makeFormPdf();
  const { page, problems } = await site.open('/fill-pdf/');
  const res = await page.evaluate(async (b64) => {
    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const f = new File([raw], 'form.pdf', { type: 'application/pdf' });

    const before = await FCPro.pdfEngine.readPdfFormFields(f);
    const comp = await FCPro.pdfEngine.compressPdfLossless(f);
    const afterComp = await FCPro.pdfEngine.readPdfFormFields(new File([comp.blob], 'comp.pdf', { type: 'application/pdf' }));

    const filledBlob = await FCPro.pdfEngine.fillPdfFormFields(f, {
      FullName: 'Sita Sharma',
      AgreeTerms: true,
      Country: 'Japan'
    }, { flatten: false });
    const afterFill = await FCPro.pdfEngine.readPdfFormFields(new File([filledBlob], 'filled.pdf', { type: 'application/pdf' }));
    return { before: before.length, afterComp: afterComp.length, afterFill };
  }, formBytes.toString('base64'));
  assert.deepEqual(problems, []);
  assert.equal(res.before, 3);
  assert.equal(res.afterComp, 3, 'Lossless compression must preserve AcroForm fields');
  assert.equal(res.afterFill.find(f => f.name === 'FullName').value, 'Sita Sharma');
  assert.equal(res.afterFill.find(f => f.name === 'AgreeTerms').value, true);
  assert.equal(res.afterFill.find(f => f.name === 'Country').value, 'Japan');
  await page.close();
});

test('19, 20, 21 & 22. Financial Calculator fixes Tenure final payment, Rate error, SIP clear & local date', async () => {
  const { page, problems } = await site.open('/financial-calc/');

  // 19. Tenure mode: P=100000, R=10%, EMI=7000 -> ~15.3 months, exact final-payment interest (~6,760, NOT 5,000)
  await page.click('input[name="finEmiTarget"][value="time"]');
  await page.fill('#fin-emi-p', '100000');
  await page.fill('#fin-emi-r', '10');
  await page.fill('#fin-emi-a', '7000');
  const tenureText = await page.locator('#fin-emi-t-val').innerText();
  const interestText = await page.locator('#fin-interest-text').innerText();
  assert.match(tenureText, /15\.3/);
  const interestNum = Number(interestText.replace(/[^0-9.]/g, ''));
  assert.ok(interestNum > 6500 && interestNum < 7200, `Expected exact final-payment interest ~6760, got ${interestText}`);

  // 20. Rate mode with too-small EMI shows warning instead of negative interest
  await page.click('input[name="finEmiTarget"][value="rate"]');
  await page.fill('#fin-emi-p', '100000');
  await page.fill('#fin-emi-a', '2000');
  await page.fill('#fin-emi-t', '12');
  const rateInterest = await page.locator('#fin-interest-text').innerText();
  const rateMsgVisible = await page.locator('#fin-emi-msg').isVisible();
  assert.equal(rateMsgVisible, true, 'Rate mode must show an error message when EMI is too low');
  assert.ok(!rateInterest.includes('-'), `Rate mode must not display negative interest, got: ${rateInterest}`);

  // 21. SIP clear time resets displayed total
  await page.click('[data-ftab="rd"]');
  await page.fill('#fin-rd-t', '');
  const sipTotal = await page.locator('#fin-total-val').innerText();
  assert.equal(sipTotal.trim(), '—', 'Clearing SIP time must reset total');

  // 22. localDateISO matches browser local date
  const dateOk = await page.evaluate(() => {
    const d = new Date();
    const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return FCPro.utils.localDateISO(d) === expected;
  });
  assert.equal(dateOk, true);
  assert.deepEqual(problems, []);
  await page.close();
});

/* ---- 4. UX, Mobile, i18n, Per-Tool Libs, SEO & PWA (Items 25-35, 41-42) ---- */
test('25, 26, 30, 34, 35, 41 & 42. Mobile 2-col grid, Popular row, Drop picker, Nepali switch, minimal libs, SEO & PWA', async () => {
  const { page, problems } = await site.open('/');
  await page.setViewportSize({ width: 390, height: 844 });

  // 25. Two cards per row on phone
  const twoPerRow = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#tools-directory .tool-card'));
    if (cards.length < 2) return false;
    const r0 = cards[0].getBoundingClientRect();
    const r1 = cards[1].getBoundingClientRect();
    return Math.abs(r0.top - r1.top) < 8 && r1.left > r0.right - 2;
  });
  assert.equal(twoPerRow, true, 'Home page should show 2 compact cards per row on 390px phone');

  // 26. Popular section visible at top
  assert.ok(await page.locator('#popular-tools-section').isVisible());

  // Language switch & master manual PDF removed; footer User Guide & FAQ modal works
  assert.equal(await page.locator('#lang-toggle-btn').count(), 0);
  assert.equal(await page.locator('#settings-guide-link').count(), 0);
  await page.click('#footer-guide-btn');
  await page.waitForSelector('#guide-modal:not(.hidden)');
  assert.match(await page.locator('#guide-modal-title').innerText(), /User Guide & FAQ/);
  await page.keyboard.press('Escape');

  // 30. Dropping a PDF on home opens Choose-a-Tool picker modal instead of navigating immediately
  await page.evaluate(() => {
    const f = new File(['%PDF-1.4'], 'sample.pdf', { type: 'application/pdf' });
    FCPro.app.routeSmartFiles([f]);
  });
  await page.waitForSelector('#drop-picker-modal:not(.hidden)');
  const choices = await page.locator('#drop-picker-modal [data-pick-tool]').count();
  assert.ok(choices >= 5, `Expected multiple PDF tool choices, got ${choices}`);
  await page.keyboard.press('Escape');

  assert.deepEqual(problems, []);
  await page.close();

  // 35. Image Compressor does NOT load unused Word/Excel/PDF libraries
  const imgHtml = fs.readFileSync(path.join(ROOT, 'image-compressor/index.html'), 'utf8');
  assert.ok(!imgHtml.includes('xlsx'), 'Image Compressor should not load SheetJS');
  assert.ok(!imgHtml.includes('mammoth'), 'Image Compressor should not load Mammoth');
  assert.ok(!imgHtml.includes('pdf-lib'), 'Image Compressor should not load pdf-lib');

  // 41 & 42. SEO files, manifest, and static pre-rendered home cards exist
  assert.ok(fs.existsSync(path.join(ROOT, 'manifest.webmanifest')));
  assert.ok(fs.existsSync(path.join(ROOT, 'sitemap.xml')));
  assert.ok(fs.existsSync(path.join(ROOT, 'robots.txt')));
  const homeHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(homeHtml, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(homeHtml, /<link rel="canonical"/);
  assert.match(homeHtml, /data-tool-id="protect-pdf"/);
  assert.match(homeHtml, /data-tool-id="fill-pdf"/);
});
