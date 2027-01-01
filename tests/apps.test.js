'use strict';
/** Browser checks for Nepali Unicode, QR Studio, Background Remover, Image to Text and offline use. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { openSite } = require('./helpers.js');

const sample = name => path.join(__dirname, 'samples', name);
let site;
test.before(async () => { site = await openSite(); });
test.after(() => site?.close());

/** Opens a tool and keeps every file it offers for download. */
async function openTool(id) {
  const { page, problems } = await site.open(`/${id}/`);
  await page.evaluate(() => {
    window.saved = [];
    const show = FCPro.ui.renderResultsCenter;
    FCPro.ui.renderResultsCenter = (host, opts) => { window.saved.push(...opts.outputs); return show(host, opts); };
  });
  const files = async count => {
    await page.waitForFunction(n => window.saved.length >= n, count, { timeout: 60000 });
    const list = await page.evaluate(async () => Promise.all(window.saved.splice(0).map(async o => {
      const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(o.blob); });
      return { name: o.originalName, data: url.slice(url.indexOf(',') + 1) };
    })));
    return list.map(f => ({ name: f.name, data: Buffer.from(f.data, 'base64') }));
  };
  return { page, problems, files };
}

/** Share of wrong letters (edit distance over length). */
function errorRate(expected, actual) {
  const clean = s => [...s.normalize('NFC').replace(/[\u200c\u200d]/g, '').replace(/\s+/g, ' ').trim()];
  const a = clean(expected), b = clean(actual);
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  a.forEach((ch, i) => { const next = [i + 1]; b.forEach((d, j) => next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (ch !== d)))); row = next; });
  return row[b.length] / a.length;
}

test('Nepali Unicode converts only the Preeti parts of a Word file', async () => {
  const { page, problems, files } = await openTool('nepali-unicode');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const run = (font, text) => `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>${run('Preeti', 'g]kfn ;/sf/')}${run('Arial', ' Office file')}</w:p></w:body></w:document>`);
  await page.setInputFiles('#np-file', { name: 'old.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
  await page.waitForFunction(() => /नेपाल/.test(document.querySelector('#np-out').value));
  await page.evaluate(() => document.querySelector('[data-ndl="docx"]').click());
  const [out] = await files(1);
  const xml = await (await JSZip.loadAsync(out.data)).file('word/document.xml').async('string');
  assert.match(xml, /नेपाल सरकार/);
  assert.match(xml, / Office file/);
  assert.match(xml, /Arial/);
  assert.equal((xml.match(/<w:b\/>/g) || []).length, 2, 'bold stays');
  assert.deepEqual(problems, []);
  await page.close();
});

test('QR Studio: 200 codes of every type read back exactly', async () => {
  const { page, problems } = await openTool('qr-studio');
  const result = await page.evaluate(async () => {
    const { TYPES, checkedDesign, drawCanvas, readZxing } = FCPro.qrStudio;
    const logo = document.createElement('canvas'); logo.width = 120; logo.height = 80;
    const lx = logo.getContext('2d'); lx.fillStyle = '#e11d48'; lx.fillRect(0, 0, 120, 80); lx.fillStyle = '#fff'; lx.font = '50px sans-serif'; lx.fillText('TK', 24, 58);
    const odd = ['a;b,c:d"e\\f', 'नेपाल घर', 'P@ss;word,"1"', 'emoji 😀', 'plain'];
    const make = i => {
      const t = odd[i % odd.length];
      return [
        ['link', { url: `example.com/${i}?q=${encodeURIComponent(t)}` }], ['text', { text: `${t} ${'x'.repeat(i)}` }],
        ['wifi', { ssid: t, password: `${t}${i}`, security: 'WPA', hidden: i % 2 === 0 }], ['contact', { name: t, phone: '+977 98-0000 0000', company: t, email: 'a@example.com' }],
        ['whatsapp', { phone: '+977 9800000000', message: t }], ['email', { to: 'a@example.com', subject: t, body: `${t}\nline` }], ['phone', { phone: `98000000${i}` }]
      ][i % 7];
    };
    const failed = [], wifi = TYPES.wifi.build({ ssid: 'a;b', password: 'c:d', security: 'WPA' });
    for (let i = 0; i < 200; i++) {
      const [type, values] = make(i), text = TYPES[type].build(values);
      const opts = { shape: ['square', 'rounded', 'dots'][i % 3], front: ['#0b1220', '#7c2d12', '#1d4ed8'][i % 3], back: '#ffffff', logo: i % 10 === 0 ? { image: logo, width: 120, height: 80, dataUrl: logo.toDataURL() } : null };
      try {
        const c = drawCanvas(await checkedDesign(text, opts), 300);
        const got = await readZxing(c.getContext('2d').getImageData(0, 0, 300, 300), true);
        if (got !== text) failed.push([i, type, got]);
      } catch (err) { failed.push([i, type, err.message]); }
    }
    return { failed, wifi };
  });
  assert.deepEqual(result.failed, []);
  assert.equal(result.wifi, 'WIFI:T:WPA;S:a\\;b;P:c\\:d;;');
  assert.deepEqual(problems, []);
  await page.close();
});

test('Background Remover cuts out a person and lays out a passport sheet', async () => {
  const { page, problems, files } = await openTool('background-remover');
  await page.setInputFiles('#co-drop', sample('portrait.jpg'));
  await page.waitForSelector('#co-canvas', { timeout: 60000 });
  await page.click('[data-cdl="png"]');
  const [cut] = await files(1);
  const look = await page.evaluate(async b64 => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const at = (px, py) => x.getImageData(px, py, 1, 1).data[3];
    return { w: img.width, h: img.height, face: at(450, 250), chest: at(400, 700), wall: at(700, 120), flag: at(60, 60) };
  }, cut.data.toString('base64'));
  assert.deepEqual(look, { w: 1024, h: 1024, face: 255, chest: 255, wall: 0, flag: 0 });

  await page.click('[data-ctab="id"]');
  await page.waitForSelector('#co-one-canvas', { timeout: 60000 });
  await page.click('[data-cid="jpg"]');
  const [sheet, one] = await files(2);
  const size = await page.evaluate(async list => Promise.all(list.map(async b => { const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b}`)).blob()); return [i.width, i.height]; })), [sheet, one].map(f => f.data.toString('base64')));
  assert.deepEqual(size, [[1800, 1200], [413, 531]]);
  assert.equal(sheet.data.readUInt16BE(14), 300, '1800 dots at 300 DPI print as 6 inches');
  await page.click('[data-cid="pdf"]');
  const [pdf] = await files(1);
  const { width, height } = (await PDFDocument.load(pdf.data)).getPage(0).getSize();
  assert.deepEqual([width, height], [432, 288], '6 × 4 inches');
  await page.click('[data-csize="loksewa"]');
  await page.click('[data-cid="jpg"]');
  assert.ok((await files(1))[0].data.length <= 50 * 1024);
  const counts = await page.evaluate(() => ['passport', 'auto', 'two'].map(id => FCPro.cutout.sheetPlaces(FCPro.cutout.PRESETS[id]).filter(p => p.x >= 0 && p.y >= 0 && p.x + FCPro.cutout.PRESETS[id].w <= 1800 && p.y + FCPro.cutout.PRESETS[id].h <= 1200).length));
  assert.deepEqual(counts, [8, 15, 6]);
  assert.deepEqual(problems, []);
  await page.close();
});

const PHOTO = 'नागरिकता सिफारिस सम्बन्धमा प्रस्तुत विषयमा यस वडा नम्बर ७ मा स्थायी बसोबास गर्ने श्री रामबहादुर कार्कीले नेपाली नागरिकताको प्रमाणपत्र प्राप्त गर्नका लागि सिफारिस गरिदिनुहुन भनी दिनुभएको निवेदन उपर छानबिन गर्दा निजको व्यहोरा मनासिब देखिएको हुँदा आवश्यक कारबाहीका लागि सिफारिस साथ अनुरोध गरिन्छ। निजको जन्म मिति २०५८ साल असार १२ गते भएको र हालसम्म नागरिकताको प्रमाणपत्र नलिएको व्यहोरा प्रमाणित गरिन्छ। यस कार्यालयको अभिलेख अनुसार निजको बाबुको नाम हरिबहादुर कार्की र आमाको नाम सीता कार्की रहेको छ।';
const SCAN = 'सार्वजनिक सूचना यस कार्यालयको आर्थिक वर्ष २०८२/८३ को स्वीकृत वार्षिक कार्यक्रम अनुसार कम्प्युटर, प्रिन्टर तथा फर्निचर खरिद गर्नुपर्ने भएकाले इच्छुक आपूर्तिकर्ताले यो सूचना प्रकाशित भएको मितिले १५ दिनभित्र सिलबन्दी दरभाउपत्र पेश गर्नुहुन सूचित गरिन्छ। दरभाउपत्र फारामको मूल्य रु. १,००० (एक हजार रुपैयाँ) लाग्नेछ र उक्त रकम फिर्ता हुने छैन। थप जानकारीका लागि कार्यालय समयमा ०१-४२११५५५ मा सम्पर्क गर्न सकिनेछ।';

test('Image to Text reads a Nepali photo and a scan, and saves a searchable PDF', async () => {
  const { page, problems, files } = await openTool('ocr-text');
  const read = async file => {
    await page.setInputFiles('#oc-drop', file);
    await page.waitForFunction(() => document.querySelector('.oc-text') && !document.querySelector('[data-ocx="pdf"]').disabled, null, { timeout: 90000 });
    await page.click('[data-ocx="txt"]');
    return (await files(1))[0].data.toString('utf8');
  };
  const photo = errorRate(PHOTO, await read(sample('nepali-photo.jpg')));
  assert.ok(photo < 0.1, `photo: ${(photo * 100).toFixed(1)}% wrong`);

  // A corrected word reaches the PDF, and the PDF's text can be read back in order
  await page.evaluate(() => { document.querySelector('.oc-text [data-w="0"]').textContent = 'परीक्षण'; });
  await page.click('[data-ocx="pdf"]');
  const [pdf] = await files(1);
  const text = await page.evaluate(async b64 => {
    const doc = await pdfjsLib.getDocument({ data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }).promise;
    return (await (await doc.getPage(1)).getTextContent()).items.map(i => i.str).join('');
  }, pdf.data.toString('base64'));
  assert.match(text, /^परीक्षण /);
  assert.ok(errorRate(PHOTO, text) < 0.12);
  await page.click('[data-ocx="docx"]');
  const xml = await (await JSZip.loadAsync((await files(1))[0].data)).file('word/document.xml').async('string');
  assert.match(xml, /परीक्षण/);
  assert.match(xml, /Nirmala UI/);

  await page.click('#oc-clear');
  const scan = errorRate(SCAN, await read(sample('nepali-scan.jpg')));
  assert.ok(scan < 0.05, `scan: ${(scan * 100).toFixed(1)}% wrong`);
  assert.deepEqual(problems, []);
  await page.close();
});

test('Image to Text puts vowel signs in the right order and marks guesses', async () => {
  const { page } = await openTool('ocr-text');
  const out = await page.evaluate(() => ['काे', 'गंा', 'अाज', 'ग-यो', 'नेपाल', 'e-mail'].map(w => FCPro.ocr.tidyWord(w)));
  assert.deepEqual(out, [{ text: 'को', doubt: false }, { text: 'गां', doubt: false }, { text: 'आज', doubt: false }, { text: 'गर्‍यो', doubt: true }, { text: 'नेपाल', doubt: false }, { text: 'e-mail', doubt: false }]);
  await page.close();
});

test('gradual offline caching and Settings Save All work without internet', async () => {
  const own = await openSite({ offline: true });
  try {
    const { page } = await own.open('/');
    await page.evaluate(() => new Promise(done => { const look = () => (navigator.serviceWorker.controller ? done() : setTimeout(look, 100)); look(); }));
    // Trigger "Make everything available offline" via Settings
    await page.click('#settings-btn');
    await page.click('#settings-offline-btn');
    await page.waitForFunction(() => document.getElementById('settings-offline-pill')?.textContent?.trim() === 'Saved', { timeout: 25000 });
    own.stopServer();
    for (const id of ['date-converter', 'nepal-calculator', 'nepali-unicode']) {
      await page.goto(`${own.base}/${id}/`, { waitUntil: 'load' });
      await page.waitForSelector('.ws-main-card, .workspace-layout, .fin-top-bar, input', { timeout: 10000 });
      assert.ok(await page.locator('#ws-start-new').isVisible());
    }
  } finally { await own.browser.close(); }
});
