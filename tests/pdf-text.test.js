'use strict';
/** Editing the text of a PDF, and taking the paper away from a signature. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const L = require('pdf-lib');
const { openSite, makeSamples } = require('./helpers');

let site, samples, page, problems;
const samePlace = (a, b) => { assert.equal(a.font, b.font); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.3, `${a.x},${a.y} is not ${b.x},${b.y}`); };
before(async () => {
  site = await openSite();
  samples = await makeSamples(site.browser);
  ({ page, problems } = await site.open('/edit-pdf/'));
  await page.evaluate(() => {
    const T = FCPro.pdfText;
    const draw = async p => { const v = p.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; };
    window.read = async (b64, n = 1) => {
      const file = typeof b64 === 'string' ? new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'a.pdf', { type: 'application/pdf' }) : b64;
      const doc = await FCPro.pdfEngine.loadPdfJsDoc(file), p = await doc.getPage(n);
      await draw(p);
      return { file, model: T.readPage(p, [...p._intentStates.values()][0].operatorList, new Map()) };
    };
    window.texts = m => m.blocks.map(b => b.text);
    window.spots = m => Object.fromEntries(m.blocks.flatMap(b => b.words.map(w => [w.t, { x: Math.round(w.x * 10) / 10, y: Math.round(w.y * 10) / 10, font: m.styles[w.parts[0].s].font && m.font(m.styles[w.parts[0].s].font).name }])));
    /** Replaces text in one paragraph, saves, and reads the saved file again. */
    window.change = async (b64, from, to, { n = 1, patch } = {}) => {
      const { file, model } = await window.read(b64, n), b = model.blocks.find(x => x.text.includes(from));
      const runs = b.runs.map(r => ({ ...r, ...patch, t: r.t.replace(from, to) }));
      const { blob, covered } = await T.save(file, { [n]: { page: model, edits: { [b.id]: { runs } } } });
      const again = await window.read(blob, n);
      return { covered, before: spots(model), after: spots(again.model), texts: texts(again.model), blob, model: again.model };
    };
    window.raw = async blob => { // everything readable in the saved file, unpacked
      const doc = await PDFLib.PDFDocument.load(await blob.arrayBuffer());
      return doc.context.enumerateIndirectObjects().map(([, o]) => { try { return o.contents ? new TextDecoder('latin1').decode(PDFLib.decodePDFRawStream(o).decode()) : ''; } catch (_) { return ''; } }).join('\n');
    };
  });
});
after(async () => { assert.deepEqual(problems, []); await site.close(); });

async function pdf(draw) {
  const doc = await L.PDFDocument.create(), font = await doc.embedFont(L.StandardFonts.Helvetica);
  await draw(doc, font);
  return Buffer.from(await doc.save({ useObjectStreams: false })).toString('base64');
}
const raw = (doc, p, font, text) => { p.node.setFontDictionary(L.PDFName.of('F1'), font.ref); p.node.set(L.PDFName.of('Contents'), doc.context.register(doc.context.stream(text))); };
const b64 = b => Buffer.from(b).toString('base64');

test('a longer paragraph wraps again, pushes the next one down, and the old text leaves the file', async () => {
  const file = await pdf((doc, font) => {
    const p = doc.addPage([400, 400]);
    ['Alpha SECRETWORD gamma delta epsilon zeta eta theta iota', 'kappa lambda mu nu xi omicron pi rho sigma tau upsilon', 'phi chi psi omega.'].forEach((t, i) => p.drawText(t, { x: 40, y: 340 - i * 14, size: 11, font }));
    p.drawText('The next paragraph.', { x: 40, y: 284, size: 11, font });
  });
  const r = await page.evaluate(async f => {
    const a = await change(f, 'SECRETWORD', 'several new words that need far more room than before, and then a few others again');
    return { ...a, blob: 0, model: 0, raw: await raw(a.blob) };
  }, file);
  assert.deepEqual(r.covered, []);
  assert.match(r.texts[0], /^Alpha several new words .* again gamma delta .* omega\.$/);
  assert.ok(Math.abs(r.after.Alpha.x - r.before.Alpha.x) < 0.3);
  assert.ok(Math.abs(r.after['paragraph.'].x - r.before['paragraph.'].x) < 0.3);
  assert.ok(r.after['paragraph.'].y > r.before['paragraph.'].y + 13, 'the next paragraph makes room');
  assert.ok(r.after['gamma'].y > r.before['gamma'].y, 'text after the new words moves on');
  assert.ok(!r.raw.includes('SECRETWORD') && !r.raw.includes(Buffer.from('SECRETWORD').toString('hex').toUpperCase()) && !r.raw.includes(Buffer.from('SECRETWORD').toString('hex')), 'the old word is not in the file any more');
});

test('every way of writing text in a PDF is understood, and neighbours keep their place', async () => {
  const file = await pdf((doc, font) => {
    const p = doc.addPage([400, 300]);
    raw(doc, p, font, 'q BT /F1 12 Tf 20 TL 1 0 0 1 40 250 Tm [(Fi) -20 (rst) -2600 (next)] TJ (Second \\(line\\)) \' 2 0.5 (Third line) " 0 Tw 0 Tc T* <466f75727468> Tj ( same) Tj ET Q BT /F1 12 Tf 200 100 Td (Apart) Tj ET');
  });
  for (const [from, to] of [['First', 'Changed'], ['(line)', 'row'], ['Third', 'Other'], ['Fourth', 'Word']]) {
    const r = await page.evaluate(async ([f, a, b]) => { const x = await change(f, a, b); return { ...x, blob: 0, model: 0 }; }, [file, from, to]);
    assert.deepEqual(r.covered, []);
    assert.ok(r.texts.some(t => t.includes(to)) && !r.texts.some(t => t.includes(from)), `${from} became ${to}: ${r.texts}`);
    for (const w of ['next', 'Apart']) samePlace(r.after[w], r.before[w]);
  }
});

test('a stretched paragraph breaks where it did before', async () => {
  const maker = await site.browser.newPage();
  await maker.setContent(`<style>body{font:13px 'Liberation Serif',serif}p{text-align:justify}</style><p>${'Words change from line to line. A good editor has to keep that look when somebody adds or removes a few. AVAWAY To, '.repeat(5)}</p>`);
  const file = b64(await maker.pdf({ format: 'A5' }));
  await maker.close();
  const r = await page.evaluate(async f => {
    const { model } = await read(f), b = model.blocks[0], out = FCPro.pdfText.layout(b, { runs: b.runs }, model);
    return { align: b.align, was: b.lines.map(l => l.words.length), now: out.lines.map(l => l.items.length) };
  }, file);
  assert.equal(r.align, 'justify');
  assert.deepEqual(r.now, r.was);
});

test('a form used twice, and on two pages, changes only where it was edited', async () => {
  const file = await pdf((doc, font) => {
    const form = doc.context.register(doc.context.stream('BT /F1 12 Tf 10 10 Td (Shared words) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 40], Resources: { Font: { F1: font.ref } } }));
    for (let i = 0; i < 2; i++) {
      const p = doc.addPage([400, 300]);
      raw(doc, p, font, 'q 1 0 0 1 20 200 cm /X1 Do Q q 1 0 0 1 20 60 cm /X1 Do Q');
      p.node.setXObject(L.PDFName.of('X1'), form);
    }
  });
  const r = await page.evaluate(async f => { const a = await change(f, 'Shared', 'Single'); return { covered: a.covered, texts: a.texts, other: texts((await read(a.blob, 2)).model) }; }, file);
  assert.deepEqual(r.covered, []);
  assert.deepEqual(r.texts, ['Single words', 'Shared words']);
  assert.deepEqual(r.other, ['Shared words', 'Shared words']);
});

test('turned pages, moved page boxes and underlines are edited in place', async () => {
  for (const name of ['rotated', 'offset']) {
    const r = await page.evaluate(async f => { const a = await change(f, 'shown', 'printed'); return { ...a, blob: 0, model: 0 }; }, b64(samples[name]));
    assert.deepEqual(r.covered, []);
    assert.ok(r.texts.includes('The mean is printed below.'), `${name}: ${r.texts}`);
    samePlace(r.after.The, r.before.The);
  }
  const u = await page.evaluate(async f => {
    const a = await change(f, 'office', 'very long office'), b = a.model.blocks.find(x => x.text.includes('office'));
    return { lines: b.runs.filter(x => x.u).map(x => x.t).join(''), held: b.rules.length };
  }, b64(samples.underlined));
  assert.equal(u.lines, 'very long office rules');
});

test('new letters come from the PDF’s own font when it has them', async () => {
  const r = await page.evaluate(async f => { const a = await change(f, 'People', 'Groups'); return { ...a, blob: 0, model: 0 }; }, b64(samples.merged));
  assert.equal(r.after.Groups.font, 'Helvetica', 'the sample has no capital G');
  const s = await page.evaluate(async f => { const a = await change(f, 'People', 'Maple'); return { ...a, blob: 0, model: 0 }; }, b64(samples.merged));
  assert.equal(s.after.Maple.font, s.before.People.font);
});

test('color, opacity and size reach the saved PDF', async () => {
  const r = await page.evaluate(async f => {
    const a = await change(f, 'End of list.', 'End of list.', { patch: { color: '#0a8f3c', op: 0.5, size: 20 } }), m = a.model, w = m.blocks.flatMap(b => b.words).find(x => x.t === 'End'), s = m.styles[w.parts[0].s];
    return { color: s.color, op: s.op, size: Math.round(s.size) };
  }, b64(samples.merged));
  assert.deepEqual(r, { color: '#0a8f3c', op: 0.5, size: 20 });
});

test('Nepali: language, missing letters, Preeti fonts, and saved words that can be searched', async () => {
  await page.addScriptTag({ url: `${site.base}/js/data/nepali-words.js` });
  const r = await page.evaluate(async f => {
    const { model } = await read(f);
    FCPro.pdfText.repairPage(model, FCPro.nepaliData.words);
    const a = await change(f, 'सामान्य', 'राम्रो');
    const doc = await FCPro.pdfEngine.loadPdfJsDoc(a.blob), tc = await (await doc.getPage(1)).getTextContent();
    return { languages: model.languages, title: model.blocks[0].text, covered: a.covered, found: tc.items.map(i => i.str).join('') };
  }, b64(samples.nepali));
  assert.deepEqual(r.languages, ['Nepali']);
  assert.equal(r.title, 'नेपाली प्रतिवेदन');
  assert.deepEqual(r.covered, []);
  assert.match(r.found, /राम्रो/);

  const old = await pdf((doc) => {
    const p = doc.addPage([300, 200]), ref = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Preeti', Encoding: 'WinAnsiEncoding' }));
    raw(doc, p, { ref }, 'BT /F1 14 Tf 40 150 Td (g]kfn ;/sf/) Tj ET');
  });
  const t = await page.evaluate(async f => { const { model } = await read(f); return [texts(model), model.languages]; }, old);
  assert.deepEqual(t, [['नेपाल सरकार'], ['Nepali']]);
  assert.deepEqual(await page.evaluate(() => [FCPro.pdfText.languages('यह एक किताब है और वह घर में है'), FCPro.pdfText.languages('Hello world')]), [['Hindi'], ['English']]);
});

test('on the page: scan, click, type, undo, and a background that cannot be deleted', async () => {
  await page.setInputFiles('#ws-main input[type=file]', { name: 'list.pdf', mimeType: 'application/pdf', buffer: samples.merged });
  await page.waitForFunction(() => !document.querySelector('#te-start').disabled);
  assert.equal(await page.locator('.layer-base').count(), 1);
  assert.equal(await page.locator('.layer-base [data-la=del]').count(), 0);
  await page.click('#te-start');
  await page.waitForFunction(() => FCPro._activeEditor.text.model() && document.querySelector('#te-start-label').textContent === 'Done');
  assert.equal(await page.textContent('#te-langs'), 'English');
  const spot = await page.evaluate(() => {
    const ed = FCPro._activeEditor, w = ed.text.model().blocks.flatMap(b => b.words).find(x => x.t === 'People'), r = document.querySelector('#editor-overlay-canvas').getBoundingClientRect();
    return [r.left + (w.x + w.w) * ed.state.zoom, r.top + (w.y - 3) * ed.state.zoom];
  });
  await page.mouse.click(...spot);
  await page.keyboard.type(' nicely');
  await page.keyboard.press('Escape');
  const text = () => page.evaluate(() => Object.values(FCPro._activeEditor.state.edits[1] || {}).map(e => e.runs.map(r => r.t).join('')).join());
  assert.equal(await text(), 'People nicely grouped by office.');
  await page.click('#ed-undo');
  assert.equal(await text(), '');
  await page.click('#ed-redo');
  await page.click('#ed-clear-page');
  assert.equal(await text(), 'People nicely grouped by office.', 'clearing layers leaves the PDF alone');
  const saved = await page.evaluate(async () => texts((await read(await FCPro._activeEditor.exportPdf())).model));
  assert.ok(saved.includes('People nicely grouped by office.'), saved.join('|'));
});

test('a scanned page is read and can be edited', { timeout: 120000 }, async () => {
  await page.click('#ed-change');
  await page.setInputFiles('#ws-main input[type=file]', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: samples.scan });
  await page.waitForFunction(() => !document.querySelector('#te-start').disabled);
  await page.click('#te-start');
  await page.waitForFunction(() => FCPro._activeEditor.text.model()?.blocks.length, null, { timeout: 100000 });
  const r = await page.evaluate(async () => {
    const t = FCPro._activeEditor.text, m = t.model();
    const b = m.blocks.find(x => x.text.includes('only')), { blob } = await FCPro.pdfText.save(new File([await (await FCPro._activeEditor.exportPdf()).arrayBuffer()], 'a.pdf'), { 1: { page: m, edits: { [b.id]: { runs: [{ ...b.runs[0], t: b.text.replace('only', 'simply') }] } } } });
    return { texts: texts(m), saved: texts((await read(blob)).model).join(' ') };
  });
  assert.deepEqual(r.texts, ['Scanned letter', 'This is only a picture.']);
  assert.match(r.saved, /simply/);
});

test('a signature photo loses its paper and keeps its ink, in both apps', async () => {
  const r = await page.evaluate(() => {
    const w = 300, h = 150, c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#9b9482'); g.addColorStop(1, '#f2ecd8');
    x.fillStyle = g; x.fillRect(0, 0, w, h); x.strokeStyle = '#1c2a78'; x.lineWidth = 5; x.beginPath(); x.moveTo(60, 100); x.lineTo(120, 40); x.lineTo(160, 110); x.lineTo(240, 50); x.stroke();
    const { data, box } = FCPro.signature.cutInk(x.getImageData(0, 0, w, h)), at = (px, py) => Array.from(data.subarray((py * w + px) * 4, (py * w + px) * 4 + 4));
    return { corner: at(5, 5)[3], light: at(290, 140)[3], ink: at(90, 70), box };
  });
  assert.equal(r.corner, 0); assert.equal(r.light, 0);
  assert.ok(r.ink[3] > 240 && Math.abs(r.ink[0] - 28) < 25 && Math.abs(r.ink[2] - 120) < 25, `ink ${r.ink}`);
  assert.ok(r.box.x > 40 && r.box.w < 220);

  const photo = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 150; const x = c.getContext('2d'); x.fillStyle = '#d8d0bc'; x.fillRect(0, 0, 300, 150); x.lineWidth = 6; x.strokeStyle = '#102060'; x.beginPath(); x.moveTo(40, 110); x.lineTo(150, 30); x.lineTo(260, 110); x.stroke(); return c.toDataURL('image/png').split(',')[1]; });
  const sign = await site.open('/sign-pdf/');
  await sign.page.setInputFiles('#ws-main input[type=file]', { name: 'a.pdf', mimeType: 'application/pdf', buffer: samples.merged });
  await sign.page.waitForFunction(() => !document.querySelector('#ed-save').disabled);
  for (const [p, count] of [[sign.page, 1], [page, 1]]) {
    if (p === page) await p.click('#sign-details summary');
    await p.click('[data-sigtab=upload]');
    await p.setInputFiles('#sig-upload-input', { name: 's.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
    await p.waitForFunction(n => FCPro._activeEditor.getTotalCount() === n, count);
    const corner = () => p.evaluate(async () => { const a = FCPro._activeEditor.getSelected(), b = await createImageBitmap(await (await fetch(a.dataUrl)).blob()), c = new OffscreenCanvas(b.width, b.height), x = c.getContext('2d'); x.drawImage(b, 0, 0); return x.getImageData(1, 1, 1, 1).data[3]; });
    assert.equal(await corner(), 0, 'paper is gone');
    await p.click('#ctx-cut');
    await p.waitForFunction(() => FCPro._activeEditor.getSelected().cut === false);
    assert.equal(await corner(), 255, 'paper is back');
  }
  assert.deepEqual(sign.problems, []);
  await sign.page.close();
});
