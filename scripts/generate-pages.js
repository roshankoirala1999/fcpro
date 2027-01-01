#!/usr/bin/env node
/**
 * Toolkit Pro — Multi-Page Clean URL Static Generator
 * Generates root index.html + one dedicated <tool-id>/index.html page per catalog tool,
 * plus sw.js, sitemap.xml, and robots.txt.
 * Uses per-tool minimal CDN scripts with pinned jsDelivr versions, SHA-384 SRI integrity,
 * strict Content Security Policy, PWA manifest, SEO metadata, tool guidance, and footer.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SITE_ORIGIN = 'https://roshankoirala1999.github.io/toolkitnp';
const APP_VERSION = 'v2.4';

// Load catalog directly from js/catalog.js so it stays the single source of truth
const catalogSrc = fs.readFileSync(path.join(ROOT, 'js/catalog.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(catalogSrc, sandbox);
const { ICONS, TOOLS, CATEGORIES } = sandbox.window.FCPro.catalog;

const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ff4757'/%3E%3Cstop offset='55%25' stop-color='%23ff7f50'/%3E%3Cstop offset='100%25' stop-color='%23f59e0b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='16' fill='url(%23g)'/%3E%3Cg transform='translate(14 14) scale(1.5)' fill='none' stroke='%23fff' stroke-width='2.3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'/%3E%3C/g%3E%3C/svg%3E";

// Strict Content Security Policy: blocks inline scripts and untrusted origins (Item 2)
const CSP_CONTENT = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval' blob:",
  "worker-src 'self' https://cdn.jsdelivr.net blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com https://fonts.gstatic.com https://huggingface.co https://*.hf.co data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

// Pinned jsDelivr bundles with verified SHA-384 Subresource Integrity hashes (Item 40)
const CDN = {
  pdfLib:    { url: 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js',                  integrity: 'sha384-BcRbGROz3cx4LSKcOw2L5YxAxiJPWIEmXRMrYbXu87aSiU5uMQ4qB9v8FEjrBhhq' },
  pdfJs:     { url: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',                        integrity: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e' },
  jszip:     { url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',                              integrity: 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG' },
  sortable:  { url: 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.0/Sortable.min.js',                           integrity: 'sha384-eeLEhtwdMwD3X9y+8P3Cn7Idl/M+w8H4uZqkgD/2eJVkWIN1yKzEj6XegJ9dL3q0' },
  mammoth:   { url: 'https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js',                       integrity: 'sha384-bQoq4ieEm8Csj50AInBmWbAeEP4t5EXnDZS9LUXf3XyBh09kWLkOpaMb7BxarpIL' },
  xlsx:      { url: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',                           integrity: 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw' },
  marked:    { url: 'https://cdn.jsdelivr.net/npm/marked@4.3.0/marked.min.js',                                  integrity: 'sha384-QsSpx6a0USazT7nK7w8qXDgpSAPhFsb2XtpoLFQ5+X2yFN6hvCKnwEzN8M5FWaJb' },
  docx:      { url: 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js',                               integrity: 'sha384-4xaIisuLEy2lo2HkB2C4rEf7v8jbTb2kuogX6TkuEt9feTWKBSFSOzsqNNbV+sKh' },
  chartJs:   { url: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js',                            integrity: 'sha384-FcQlsUOd0TJjROrBxhJdUhXTUgNJQxTMcxZe6nHbaEfFL1zjQ+bq/uRoBQxb0KMo' },
  jsPdf:     { url: 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js',                           integrity: 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3' },
  autoTbl:   { url: 'https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js',    integrity: 'sha384-A77YsHWitrPuAj8E0AuB033EXzymUxIajnWKPzrrzqFoYYSCEpFennDUjMG2R1L3' },
  dompurify: { url: 'https://cdn.jsdelivr.net/npm/dompurify@3.5.3/dist/purify.min.js',                          integrity: 'sha384-yHtod8D4v/CSCd0FWEpU98w8EQ1K35trvRgcKcVv7bvcUR+2ucCDcgCTM/VNKUoU' },
  turndown:  { url: 'https://cdn.jsdelivr.net/npm/turndown@7.2.5/dist/turndown.js',                             integrity: 'sha384-HeSizhYqpEWYZr7f0vP+Ux9mam1bC3OSwAq6gkZO6AGz0joM/J4qAqVgjwdgawrf' },
  zxing:     { url: 'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/iife/reader/index.js',                  integrity: 'sha384-4bgR7L4gLLFj4JAqkIitb1UdvY6YljSWi2e40joYsNNWINRFTKQuWvMBMVIeFOgh' },
  tess:      { url: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js',                    integrity: 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM' }
};

const PDF_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

function escapeAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const usedScripts = new Set(['js/theme-init.js']);

function renderCdnTag(lib) {
  return `  <script src="${lib.url}" integrity="${lib.integrity}" crossorigin="anonymous" defer></script>`;
}

// Per-tool minimal library lists so lightweight tools never download unused engines (Item 35)
function getToolScripts(toolId, base) {
  const cdns = [];
  const locals = ['js/utils.js', 'js/catalog.js'];

  if (toolId === 'date-converter') {
    locals.push('js/tools-utilities.js', 'js/app.js');
  } else if (toolId === 'financial-calc') {
    cdns.push(CDN.chartJs, CDN.jsPdf, CDN.autoTbl);
    locals.push('js/tools-utilities.js', 'js/app.js');
  } else if (toolId === 'nepali-unicode') {
    cdns.push(CDN.jszip, CDN.docx);
    locals.push('js/ui-widgets.js', 'js/data/nepali-words.js', 'js/nepali-text.js', 'js/tools-nepali.js', 'js/app.js');
  } else if (toolId === 'qr-studio') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.zxing);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/vendor/qrcodegen.js', 'js/tools-qr.js', 'js/app.js');
  } else if (toolId === 'nepal-calculator') {
    cdns.push(CDN.jsPdf, CDN.autoTbl);
    locals.push('js/data/nepal-tax.js', 'js/tools-nepal-calc.js', 'js/app.js');
  } else if (toolId === 'background-remover') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-cutout.js', 'js/app.js');
  } else if (toolId === 'ocr-text') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.docx, CDN.tess);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-ocr.js', 'js/app.js');
  } else if (toolId === 'compare-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-compare.js', 'js/app.js');
  } else if (toolId === 'write-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.mammoth, CDN.marked, CDN.docx, CDN.dompurify);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-writer.js', 'js/app.js');
  } else if (toolId === 'protect-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-protect.js', 'js/app.js');
  } else if (toolId === 'fill-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-forms.js', 'js/app.js');
  } else if (toolId === 'resize-image' || toolId === 'image-compressor' || toolId === 'image-converter' || toolId === 'zip-utility') {
    cdns.push(CDN.jszip);
    locals.push('js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'markdown-converter') {
    cdns.push(CDN.marked, CDN.dompurify, CDN.turndown);
    locals.push('js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'data-converter') {
    cdns.push(CDN.xlsx);
    locals.push('js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'docx-to-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.mammoth, CDN.dompurify);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'excel-to-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.xlsx);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'text-to-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.marked, CDN.dompurify);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'pdf-to-docx') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.docx);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-pdf.js', 'js/app.js');
  } else if (toolId === 'edit-pdf' || toolId === 'sign-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.sortable);
    locals.push('js/pdf-engine.js', 'js/visual-editor.js', 'js/ui-widgets.js', 'js/tools-pdf.js', 'js/app.js');
  } else {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.sortable);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-pdf.js', 'js/app.js');
  }

  locals.forEach(src => usedScripts.add(src));
  return [
    ...cdns.map(renderCdnTag),
    ...(cdns.length ? [''] : []),
    ...locals.map(src => `  <script src="${base}${src}" defer></script>`)
  ].join('\n');
}

function renderHeader(base, isTool) {
  const homeHref = isTool ? '../' : './';
  return `  <header class="app-header">
    <div class="container header-inner">
      <a href="${homeHref}" class="brand" id="brand-home" aria-label="Toolkit Pro Home">
        <span class="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-name">Toolkit Pro</span>
        </span>
      </a>

      <div class="header-search-wrap">
        <span class="header-search-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </span>
        <input type="search" id="global-search" class="header-search" placeholder="Search tools…" autocomplete="off" aria-label="Search tools">
        <span class="search-kbd">Ctrl+K</span>
        <div id="search-dropdown" class="search-dropdown hidden" role="listbox"></div>
      </div>

      <div class="header-actions">
        <button type="button" class="lang-toggle-btn" id="lang-toggle-btn" aria-label="Switch language" title="English / नेपाली">नेपाली</button>

        <div class="settings-wrap" id="settings-wrap">
          <button type="button" class="settings-btn" id="settings-btn" aria-haspopup="true" aria-expanded="false" aria-label="Settings" title="Settings">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
            <span data-i18n="settings">Settings</span>
          </button>

          <div id="settings-popover" class="settings-popover hidden" role="menu" aria-label="Application Settings">
            <div class="settings-head" data-i18n="settings">Settings</div>

            <button type="button" class="settings-row" id="settings-theme-toggle" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon" id="settings-theme-icon"></span>
                <span>
                  <span class="settings-row-title" data-i18n="appearance">Appearance</span>
                  <span class="settings-row-sub" id="settings-theme-label">Day mode</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-theme-pill">Light</span>
            </button>

            <button type="button" class="settings-row" id="settings-lang-toggle" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="language">Language</span>
                  <span class="settings-row-sub" data-i18n="languageSub">Switch English / नेपाली</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-lang-pill">EN</span>
            </button>

            <button type="button" class="settings-row" id="settings-offline-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="offlineTitle">Offline Ready</span>
                  <span class="settings-row-sub" data-i18n="offlineSub">Make everything available offline</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-offline-pill">Save All</span>
            </button>

            <button type="button" class="settings-row hidden" id="settings-install-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="installTitle">Install App</span>
                  <span class="settings-row-sub" data-i18n="installSub">Add Toolkit Pro to home screen</span>
                </span>
              </span>
              <span class="settings-pill">Install</span>
            </button>

            <a href="${base}assets/Toolkit-Pro-Guide.pdf" download="Toolkit-Pro-User-Guide.pdf" class="settings-row" id="settings-guide-link" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="manual">User Manual (PDF)</span>
                  <span class="settings-row-sub" data-i18n="manualSub">Guide for every tool</span>
                </span>
              </span>
              <span class="settings-pill">PDF</span>
            </a>

            <button type="button" class="settings-row" id="settings-motion-toggle" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="animations">Animations</span>
                  <span class="settings-row-sub" id="settings-motion-label">Smooth motion on</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-motion-pill">On</span>
            </button>

            <button type="button" class="settings-row" id="open-privacy-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="privacy">Privacy Policy</span>
                  <span class="settings-row-sub" data-i18n="privacySub">Zero data collection</span>
                </span>
              </span>
              <span class="settings-pill">Info</span>
            </button>

            <button type="button" class="settings-row" id="open-suggestion-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title" data-i18n="suggestion">Suggestion</span>
                  <span class="settings-row-sub" data-i18n="suggestionSub">Send feedback via WhatsApp</span>
                </span>
              </span>
              <span class="settings-pill">Send</span>
            </button>

            <div class="settings-divider"></div>

            <button type="button" class="dev-trigger-btn" id="open-developer-btn" role="menuitem">
              <span data-i18n="developer">Developer</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </header>`;
}

function renderFooter(base) {
  return `  <footer class="app-footer">
    <div class="container footer-inner">
      <div class="footer-brand">
        <strong>Toolkit Pro</strong>
        <span>·</span>
        <span data-i18n="deviceTrust">Files stay on your device — 100% private</span>
        <span class="footer-version">${APP_VERSION}</span>
      </div>
      <nav class="footer-links" aria-label="Footer">
        <button type="button" class="footer-link" id="footer-privacy-btn" data-i18n="footerPrivacy">Privacy</button>
        <a href="${base}assets/Toolkit-Pro-Guide.pdf" download="Toolkit-Pro-User-Guide.pdf" class="footer-link" data-i18n="footerManual">User Manual</a>
        <button type="button" class="footer-link" id="footer-suggestion-btn" data-i18n="footerSuggestion">Suggestion</button>
        <button type="button" class="footer-link" id="footer-developer-btn" data-i18n="footerDeveloper">Contact</button>
      </nav>
    </div>
  </footer>`;
}

function renderSharedModals() {
  return `  <div id="preview-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="preview-modal-title">
    <div class="modal-box">
      <header class="modal-header">
        <h2 id="preview-modal-title" style="font-size:1rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Preview</h2>
        <button type="button" class="btn btn-secondary btn-xs" id="preview-modal-close" aria-label="Close">✕</button>
      </header>
      <div id="preview-modal-body" class="modal-body center"></div>
      <footer class="modal-footer">
        <button type="button" class="btn btn-success btn-sm" id="preview-modal-download">Download</button>
      </footer>
    </div>
  </div>

  <!-- Privacy Policy & Disclaimer Modal -->
  <div id="privacy-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="privacy-modal-title">
    <div class="modal-box policy-modal-box">
      <header class="modal-header">
        <h2 id="privacy-modal-title" style="font-size:1.05rem;font-weight:800;">Privacy Policy &amp; Disclaimer</h2>
        <button type="button" class="dev-close-btn" id="privacy-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body policy-body">
        <div class="policy-highlight">
          <strong>100% Local &amp; Private:</strong> Your files, inputs, and calculations stay strictly on your device. Nothing is uploaded, tracked, or collected.
        </div>

        <div class="policy-section">
          <h3>No Data Collection</h3>
          <p>Toolkit Pro operates entirely inside your browser. Every PDF edit, compression, file conversion, date lookup, and financial calculation executes locally in device memory—no files, text, or personal information are ever transmitted to, stored on, or shared with any server.</p>
        </div>

        <div class="policy-section">
          <h3>Local Device Preferences</h3>
          <p>Only lightweight interface preferences (such as Day/Night theme, language, animation preference, and calculator slider limits) and short-lived tool handoff files are stored locally in your browser (<code>localStorage</code> and <code>IndexedDB</code>). You can clear them anytime from your browser settings.</p>
        </div>

        <div class="policy-section">
          <h3>Independent Utility &amp; Verification Notice</h3>
          <p>Toolkit Pro is an independent everyday productivity utility created to simplify document workflows, conversions, and routine calculations. It is <strong>not</strong> an official government, banking, tax, or legal service. Always verify important dates, financial schedules, or official filing positions with the relevant authority or a qualified professional.</p>
        </div>

        <div class="policy-section">
          <h3>Third-Party Open-Source Libraries</h3>
          <p>Open-source client-side libraries (PDF, spreadsheet, and charting engines) are loaded from jsDelivr with cryptographic Subresource Integrity (SRI) checks solely to run code locally inside your browser. No document contents or personal data are sent to third-party services.</p>
        </div>

        <div class="policy-section">
          <h3>No Warranty</h3>
          <p>All tools are provided "as is" for convenience and general productivity. Please retain backups of original documents before applying irreversible edits such as redactions or compression.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- Suggestion Modal -->
  <div id="suggestion-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="suggestion-modal-title">
    <div class="modal-box dev-modal-box">
      <header class="modal-header">
        <h2 id="suggestion-modal-title" style="font-size:1.05rem;font-weight:800;">Suggestion</h2>
        <button type="button" class="dev-close-btn" id="suggestion-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body">
        <div class="field" style="margin-bottom:14px;">
          <label class="field-label" for="suggestion-input">Your Message</label>
          <textarea id="suggestion-input" class="textarea suggestion-textarea" rows="5" placeholder="Write your suggestion, feature idea, or feedback…"></textarea>
        </div>
        <button type="button" class="btn btn-wa btn-lg btn-block" id="suggestion-send-btn">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          <span>Send to Developer</span>
        </button>
      </div>
    </div>
  </div>

  <!-- Developer Popup Modal -->
  <div id="developer-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="developer-modal-title">
    <div class="modal-box dev-modal-box">
      <header class="modal-header">
        <h2 id="developer-modal-title" style="font-size:1.05rem;font-weight:800;">Developer</h2>
        <button type="button" class="dev-close-btn" id="developer-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body">
        <div class="dev-hero">
          <div class="dev-avatar" aria-hidden="true">RK</div>
          <div>
            <div class="dev-credit">Designed &amp; engineered by <strong>RK</strong></div>
            <div class="dev-tagline">Toolkit Pro · Independent Client-Side Suite</div>
          </div>
        </div>

        <div class="dev-contact-title">Contact</div>
        <div class="dev-contact-list">
          <a href="https://wa.me/roshankoirala" target="_blank" rel="noopener noreferrer" class="dev-contact-link">
            <span class="dev-contact-icon wa">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            </span>
            <span class="dev-contact-meta">
              <span class="dev-contact-v">WhatsApp</span>
            </span>
          </a>
        </div>
      </div>
    </div>
  </div>

  <div id="toast-stack" class="toast-stack" aria-live="polite"></div>`;
}

// Static pre-rendered directory cards for SEO crawlers without JS (Item 41)
function renderStaticHomeDirectory() {
  return CATEGORIES.map(cat => {
    const catTools = TOOLS.filter(t => t.category === cat.id);
    if (!catTools.length) return '';
    return `        <section class="tool-section">
          <div class="tool-section-header">
            <span class="section-pill" style="background:${cat.grad};"></span>
            <h2 class="tool-section-title">${escapeAttr(cat.label)}</h2>
          </div>
          <div class="tools-grid">
${catTools.map(t => `            <a class="tool-card cat-${t.category}" href="${t.id}/" data-tool-id="${t.id}">
              <div class="tool-card-top">
                <div class="tool-icon">${ICONS[t.icon] || ICONS.organize}</div>
                ${t.badge ? `<span class="tool-badge">${escapeAttr(t.badge)}</span>` : ''}
              </div>
              <div class="tool-title">${escapeAttr(t.title)}</div>
              <div class="tool-desc">${escapeAttr(t.desc)}</div>
              <div class="tool-formats">${t.formats.map(f => `<span class="fmt-chip">${escapeAttr(f)}</span>`).join('')}</div>
            </a>`).join('\n')}
          </div>
        </section>`;
  }).filter(Boolean).join('\n');
}

// Short 3-step guide + FAQs for tool pages (Item 29; intentionally omitted on date-converter to keep it untouched)
function renderToolGuidance(tool) {
  if (tool.id === 'date-converter') return '';
  const isFileTool = Boolean(tool.accept);
  const step1 = isFileTool
    ? `Drop or choose your ${tool.formats.slice(0, 2).join(' / ')} file${tool.multiple ? 's' : ''} above.`
    : `Enter your numbers or text directly in the ${tool.title} workspace above.`;
  const step2 = `Adjust options and check the instant live preview right inside your browser.`;
  const step3 = isFileTool
    ? `Download your finished file or send it directly into another Toolkit Pro tool.`
    : `Copy the calculated result or export a clean PDF summary in one click.`;

  return `      <section class="tool-guide-section" aria-label="How to use ${escapeAttr(tool.title)}">
        <div class="tool-guide-head">
          <h2 class="tool-guide-title">How to use ${escapeAttr(tool.title)}</h2>
          <span class="tool-trust-bar" style="margin-top:0;"><span class="tool-trust-dot" aria-hidden="true"></span><span data-i18n="deviceTrust">Files stay on your device — 100% private</span></span>
        </div>
        <div class="tool-steps-grid">
          <div class="tool-step-card"><span class="tool-step-num">1</span><div class="tool-step-text">${escapeAttr(step1)}</div></div>
          <div class="tool-step-card"><span class="tool-step-num">2</span><div class="tool-step-text">${escapeAttr(step2)}</div></div>
          <div class="tool-step-card"><span class="tool-step-num">3</span><div class="tool-step-text">${escapeAttr(step3)}</div></div>
        </div>
        <div class="tool-faq-list">
          <details class="tool-faq-item">
            <summary>Are my files uploaded to a server?</summary>
            <p>No. ${escapeAttr(tool.title)} runs 100% inside your browser using local memory. Your files and inputs never leave your device.</p>
          </details>
          <details class="tool-faq-item">
            <summary>Does ${escapeAttr(tool.title)} work offline and on mobile?</summary>
            <p>Yes. After opening this page once, it is cached locally on your device. You can also save every tool at once via Settings → Offline Ready.</p>
          </details>
        </div>
      </section>`;
}

function buildHomeHtml() {
  const canonical = `${SITE_ORIGIN}/`;
  const desc = `Toolkit Pro by RK — ${TOOLS.length} free, private, 100% client-side PDF, image, Nepali, data, and finance tools running offline in your browser.`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeAttr(CSP_CONTENT)}">
  <title>Toolkit Pro — PDF &amp; File Studio</title>
  <meta name="description" content="${escapeAttr(desc)}">
  <meta name="theme-color" content="#ff4757">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Toolkit Pro — PDF &amp; File Studio">
  <meta property="og:description" content="${escapeAttr(desc)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${SITE_ORIGIN}/assets/icon-512.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="Toolkit Pro — PDF &amp; File Studio">
  <meta name="twitter:description" content="${escapeAttr(desc)}">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="assets/icon-192.png">
  <link rel="icon" type="image/svg+xml" href="${FAVICON}">
  <script src="js/theme-init.js"></script>

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">

  <link rel="stylesheet" href="css/tokens.css">
  <link rel="stylesheet" href="css/styles.css">

  <script src="js/utils.js" defer></script>
  <script src="js/catalog.js" defer></script>
  <script src="js/app.js" defer></script>
</head>
<body data-base="./">
  <div class="scroll-progress-bar" id="scroll-progress-bar" aria-hidden="true"></div>

${renderHeader('', false)}

  <main>
    <div id="home-view" class="container view-animate">
      <section class="home-hero">
        <div class="hero-backdrop" aria-hidden="true"></div>
        <h1 class="hero-title" data-i18n="heroTitle">PDF &amp; File Studio</h1>

        <label class="quick-drop-bar" id="home-quick-drop" for="home-quick-input">
          <div class="quick-drop-left">
            <span class="quick-drop-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
            </span>
            <span class="quick-drop-title" data-i18n="quickDrop">Drop any file to open instantly</span>
          </div>
          <span class="btn btn-secondary btn-sm" style="pointer-events:none;border-radius:999px;" data-i18n="browse">Browse</span>
          <input id="home-quick-input" type="file" class="sr-only" multiple>
        </label>
      </section>

      <nav class="category-tabs" id="category-tabs" aria-label="Categories"></nav>
      <div id="tools-directory">
${renderStaticHomeDirectory()}
      </div>
    </div>
  </main>

${renderFooter('')}

${renderSharedModals()}
</body>
</html>
`;
}

function buildToolHtml(tool) {
  const cat = CATEGORIES.find(c => c.id === tool.category) || CATEGORIES[0];
  const needsScriptFonts = tool.id === 'sign-pdf' || tool.id === 'write-pdf';
  const fontsUrl = needsScriptFonts
    ? 'https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=Dancing+Script:wght@700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap'
    : 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap';
  const canonical = `${SITE_ORIGIN}/${tool.id}/`;
  const desc = `${tool.title} — ${tool.desc}. 100% private browser-based tool by Toolkit Pro.`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeAttr(CSP_CONTENT)}">
  <title>${escapeAttr(tool.title)} — Toolkit Pro</title>
  <meta name="description" content="${escapeAttr(desc)}">
  <meta name="theme-color" content="${escapeAttr(cat.color)}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeAttr(tool.title)} — Toolkit Pro">
  <meta property="og:description" content="${escapeAttr(desc)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${SITE_ORIGIN}/assets/icon-512.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeAttr(tool.title)} — Toolkit Pro">
  <meta name="twitter:description" content="${escapeAttr(desc)}">
  <link rel="manifest" href="../manifest.webmanifest">
  <link rel="apple-touch-icon" href="../assets/icon-192.png">
  <link rel="icon" type="image/svg+xml" href="${FAVICON}">
  <script src="../js/theme-init.js"></script>

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="${fontsUrl}" rel="stylesheet">

  <link rel="stylesheet" href="../css/tokens.css">
  <link rel="stylesheet" href="../css/styles.css">

${getToolScripts(tool.id, '../')}
</head>
<body data-base="../" data-tool="${escapeAttr(tool.id)}">
  <div class="scroll-progress-bar" id="scroll-progress-bar" aria-hidden="true"></div>

${renderHeader('../', true)}

  <main>
    <div id="workspace-view" class="workspace-view container cat-${escapeAttr(tool.category)} view-animate">
      <div class="workspace-header">
        <div class="workspace-header-left">
          <a href="../" class="back-btn" id="ws-back-btn">← <span data-i18n="allTools">All Tools</span></a>
          <span class="ws-tool-icon" id="ws-icon" aria-hidden="true"></span>
          <div style="min-width:0;">
            <h1 class="ws-title" id="ws-title">${escapeAttr(tool.title)}</h1>
            <p class="ws-subtitle" id="ws-subtitle">${escapeAttr(tool.desc)}</p>
          </div>
        </div>
        <div class="workspace-header-right">
          <span class="tool-badge" id="ws-cat-badge">${escapeAttr(cat.label)}</span>
          <button type="button" class="start-new-btn" id="ws-start-new" title="Erase uploaded files &amp; start fresh">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>
            <span data-i18n="startNew">Start New</span>
          </button>
        </div>
      </div>
      <div id="ws-mount"></div>
${renderToolGuidance(tool)}
    </div>
  </main>

${renderFooter('../')}

${renderSharedModals()}
</body>
</html>
`;
}

// Write Home page
fs.writeFileSync(path.join(ROOT, 'index.html'), buildHomeHtml(), 'utf8');

// Write dedicated HTML page for every single tool
for (const tool of TOOLS) {
  const dir = path.join(ROOT, tool.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), buildToolHtml(tool), 'utf8');
}

// Write sitemap.xml & robots.txt (Item 41)
const sitemapUrls = [
  `${SITE_ORIGIN}/`,
  ...TOOLS.map(t => `${SITE_ORIGIN}/${t.id}/`)
];
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`;
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemapXml, 'utf8');
fs.writeFileSync(path.join(ROOT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`, 'utf8');

// Offline support: core shell on install, gradual page/lib caching on visit, full save via Settings
const workers = fs.readdirSync(path.join(ROOT, 'js/workers')).filter(f => f.endsWith('.js')).sort().map(f => `js/workers/${f}`);
const coreFiles = ['./', 'css/tokens.css', 'css/styles.css', 'js/theme-init.js', 'js/utils.js', 'js/catalog.js', 'js/app.js', 'manifest.webmanifest', 'assets/icon-192.png'];
const ownFiles = ['./', 'manifest.webmanifest', 'assets/icon-192.png', 'assets/icon-512.png', 'css/tokens.css', 'css/styles.css', ...[...usedScripts].sort(), ...workers, ...TOOLS.map(t => `${t.id}/`)];
const libraries = [...Object.values(CDN).map(c => c.url), PDF_WORKER_URL];
const swSource = fs.readFileSync(path.join(__dirname, 'sw-template.js'), 'utf8');
const version = crypto.createHash('sha256').update(swSource + coreFiles + ownFiles + libraries).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(ROOT, 'sw.js'), swSource
  .replace('__VERSION__', version)
  .replace('__CORE__', JSON.stringify(coreFiles, null, 2))
  .replace('__OWN__', JSON.stringify(ownFiles, null, 2))
  .replace('__LIBRARIES__', JSON.stringify(libraries, null, 2)), 'utf8');

console.log(`Generated index.html + ${TOOLS.length} dedicated tool pages + sitemap.xml + robots.txt + sw.js`);
