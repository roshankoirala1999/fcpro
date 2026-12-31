'use strict';
/** Checks that need no browser: date tables, generated pages, README and manual. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { PDFDocument } = require('pdf-lib');

const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

const context = { window: {} };
vm.createContext(context);
for (const file of ['js/utils.js', 'js/catalog.js', 'js/tools-utilities.js']) vm.runInContext(read(file), context, { filename: file });
const { dates, catalog } = context.window.FCPro;
const { adToBs, bsToAd, BS_MONTH_DAYS } = dates;
const ymd = d => [d.year, d.month, d.day].join('-');

test('BS table covers 1980 to 2090 with full years', () => {
  for (let year = 1980; year <= 2090; year++) {
    const months = BS_MONTH_DAYS[year];
    assert.equal(months?.length, 12, `${year} should have 12 months`);
    for (const days of months) assert.ok(days >= 29 && days <= 32, `${year} has a ${days}-day month`);
    const total = months.reduce((a, b) => a + b, 0);
    assert.ok(total === 365 || total === 366, `${year} has ${total} days`);
  }
});

test('known Nepali new year dates convert both ways', () => {
  const newYears = { 2000: '1943-4-14', 2070: '2013-4-14', 2077: '2020-4-13', 2080: '2023-4-14', 2081: '2024-4-13', 2082: '2025-4-14' };
  for (const [bsYear, ad] of Object.entries(newYears)) {
    assert.equal(ymd(bsToAd(Number(bsYear), 1, 1)), ad);
    assert.equal(ymd(adToBs(...ad.split('-').map(Number))), `${bsYear}-1-1`);
  }
});

test('every supported day survives AD to BS and back', () => {
  let previous = null;
  for (let t = Date.UTC(1923, 3, 13); ; t += 86400000) {
    const d = new Date(t);
    let bs;
    try { bs = adToBs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); } catch (_) { break; }
    assert.equal(bsToAd(bs.year, bs.month, bs.day).adUtc, t);
    previous = bs;
  }
  assert.equal(ymd(previous), `2090-12-${BS_MONTH_DAYS[2090][11]}`);
});

test('impossible dates are rejected', () => {
  assert.throws(() => adToBs(2023, 2, 29));
  assert.throws(() => adToBs(1923, 4, 12));
  assert.throws(() => bsToAd(2091, 1, 1));
  assert.throws(() => bsToAd(2080, 13, 1));
  assert.throws(() => bsToAd(2080, 1, 32));
});

test('tool pages match the catalog', () => {
  // Generate into a copy and compare, so the check never changes the working folder
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'toolkit-pages-'));
  try {
    for (const dir of ['js', 'scripts']) fs.cpSync(path.join(ROOT, dir), path.join(copy, dir), { recursive: true });
    execFileSync(process.execPath, [path.join(copy, 'scripts/generate-pages.js')]);
    for (const file of ['index.html', ...catalog.TOOLS.map(t => `${t.id}/index.html`)]) {
      assert.equal(read(file), fs.readFileSync(path.join(copy, file), 'utf8'), `${file} is out of date: run "npm run pages"`);
    }
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

test('README and manual name the current number of tools', async () => {
  const count = catalog.TOOLS.length;
  for (const [, n] of read('README.md').matchAll(/\b(\d+)\s+(?:dedicated\s+)?tools?\b/gi)) assert.equal(Number(n), count);

  const manual = await PDFDocument.load(fs.readFileSync(path.join(ROOT, 'assets/Toolkit-Pro-Guide.pdf')), { updateMetadata: false });
  assert.match(manual.getSubject(), new RegExp(`all ${count} `), 'run "npm run manual"');
  assert.equal(manual.getAuthor(), 'RK');
  const text = require('../scripts/manual-content.js').tools;
  assert.deepEqual(Object.keys(text).sort(), Array.from(catalog.TOOLS, t => t.id).sort());
});
